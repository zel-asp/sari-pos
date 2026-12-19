import { supabase } from '@/lib/supabase';
import { NetworkMonitor } from '@/lib/offline/network-monitor';
import {
  OfflineStore,
  emitOfflineEvent,
  generateTempId,
  isNetworkError,
} from '@/lib/offline/offline-store';
import {
  type Product,
  type StockMovement,
  type MovementType,
  type StockMovementWithProduct,
} from '@/types/database';

export interface CreateProductInput {
  barcode?: string | null;
  name: string;
  category?: string;
  cost_price: number; // in centavos
  selling_price: number; // in centavos
  stock_quantity?: number;
  unit?: string;
  minimum_stock?: number;
}

export interface UpdateProductInput {
  barcode?: string | null;
  name?: string;
  category?: string;
  cost_price?: number;
  selling_price?: number;
  unit?: string;
  minimum_stock?: number;
  is_active?: number;
}

export interface AdjustStockInput {
  quantityDelta: number; // positive to add stock, negative to reduce
  reason: string;
  movementType: MovementType;
  referenceType?: 'sale' | 'manual' | 'inventory_audit' | null;
  referenceId?: string | number | null;
}

export interface ProductFilter {
  search?: string;
  category?: string;
  status?: 'active' | 'low_stock' | 'out_of_stock' | 'archived' | 'all';
  sortBy?: 'name' | 'stock' | 'price' | 'updated_at';
  sortOrder?: 'asc' | 'desc';
}

export interface RepoOptions {
  bypassOffline?: boolean;
}

function applyProductFilter(list: Product[], filter: ProductFilter = {}): Product[] {
  let results = [...list];

  if (filter.status === 'archived') {
    results = results.filter((p) => Number(p.is_active) === 0);
  } else if (filter.status === 'all') {
    // no status filter
  } else {
    results = results.filter((p) => Number(p.is_active) !== 0);
    if (filter.status === 'low_stock') {
      results = results.filter(
        (p) => p.stock_quantity > 0 && p.stock_quantity <= p.minimum_stock,
      );
    } else if (filter.status === 'out_of_stock') {
      results = results.filter((p) => p.stock_quantity <= 0);
    }
  }

  if (filter.category && filter.category !== 'All') {
    results = results.filter((p) => p.category === filter.category);
  }

  if (filter.search && filter.search.trim()) {
    const q = filter.search.trim().toLowerCase();
    results = results.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)),
    );
  }

  const dir = filter.sortOrder === 'asc' ? 1 : -1;
  results.sort((a, b) => {
    if (filter.sortBy === 'name') return a.name.localeCompare(b.name) * dir;
    if (filter.sortBy === 'stock') return (a.stock_quantity - b.stock_quantity) * dir;
    if (filter.sortBy === 'price') return (a.selling_price - b.selling_price) * dir;
    return (new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()) * dir;
  });

  return results;
}

async function upsertCachedProduct(product: Product): Promise<void> {
  const cached = await OfflineStore.getCachedProducts();
  const idx = cached.findIndex((p) => p.id === product.id);
  if (idx >= 0) cached[idx] = product;
  else cached.unshift(product);
  await OfflineStore.setCachedProducts(cached);
}

async function prependCachedStockMovement(
  movement: StockMovementWithProduct,
): Promise<void> {
  const cached = await OfflineStore.getCachedStockMovements();
  cached.unshift(movement);
  await OfflineStore.setCachedStockMovements(cached);
}

export const ProductRepository = {
  async getById(arg1: any, arg2?: number): Promise<Product | null> {
    const id = typeof arg1 === 'number' ? arg1 : arg2!;

    if (id < 0 || !NetworkMonitor.isOnline()) {
      const cached = await OfflineStore.getCachedProducts();
      return cached.find((p) => p.id === id) || null;
    }

    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      if (data) await upsertCachedProduct(data as Product);
      return data;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        const cached = await OfflineStore.getCachedProducts();
        return cached.find((p) => p.id === id) || null;
      }
      console.error('[Supabase] Error in getById:', err);
      throw err;
    }
  },

  async getByBarcode(arg1: any, arg2?: string): Promise<Product | null> {
    const barcode = (typeof arg1 === 'string' ? arg1 : arg2 || '').trim();
    if (!barcode) return null;

    if (!NetworkMonitor.isOnline()) {
      const cached = await OfflineStore.getCachedProducts();
      return (
        cached.find((p) => Number(p.is_active) !== 0 && p.barcode === barcode) || null
      );
    }

    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('barcode', barcode)
        .eq('is_active', 1)
        .maybeSingle();

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      if (data) await upsertCachedProduct(data as Product);
      return data;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        const cached = await OfflineStore.getCachedProducts();
        return (
          cached.find((p) => Number(p.is_active) !== 0 && p.barcode === barcode) || null
        );
      }
      console.error('[Supabase] Error in getByBarcode:', err);
      throw err;
    }
  },

  async isBarcodeDuplicate(
    arg1: any,
    arg2?: string | number,
    arg3?: number,
    options?: RepoOptions,
  ): Promise<boolean> {
    let barcode: string;
    let excludeProductId: number | undefined;

    if (typeof arg1 === 'string') {
      barcode = arg1.trim();
      excludeProductId = typeof arg2 === 'number' ? arg2 : undefined;
    } else {
      barcode = (typeof arg2 === 'string' ? arg2 : '').trim();
      excludeProductId = typeof arg3 === 'number' ? arg3 : undefined;
    }

    if (!barcode) return false;

    const checkLocal = async () => {
      const cached = await OfflineStore.getCachedProducts();
      return cached.some(
        (p) =>
          Number(p.is_active) !== 0 &&
          p.barcode === barcode &&
          p.id !== excludeProductId,
      );
    };

    if (!options?.bypassOffline && !NetworkMonitor.isOnline()) {
      return checkLocal();
    }

    try {
      let query = supabase
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('barcode', barcode)
        .eq('is_active', 1);

      if (excludeProductId && excludeProductId > 0) {
        query = query.neq('id', excludeProductId);
      }

      const { count, error } = await query;
      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      return (count ?? 0) > 0;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return checkLocal();
      }
      console.error('[Supabase] Error in isBarcodeDuplicate:', err);
      throw err;
    }
  },

  async isNameDuplicate(
    arg1: any,
    arg2?: string | number,
    arg3?: number,
    options?: RepoOptions,
  ): Promise<boolean> {
    let name: string;
    let excludeProductId: number | undefined;

    if (typeof arg1 === 'string') {
      name = arg1.trim();
      excludeProductId = typeof arg2 === 'number' ? arg2 : undefined;
    } else {
      name = (typeof arg2 === 'string' ? arg2 : '').trim();
      excludeProductId = typeof arg3 === 'number' ? arg3 : undefined;
    }

    if (!name) return false;

    const checkLocal = async () => {
      const cached = await OfflineStore.getCachedProducts();
      const target = name.toLowerCase();
      return cached.some(
        (p) =>
          Number(p.is_active) !== 0 &&
          p.name.trim().toLowerCase() === target &&
          p.id !== excludeProductId,
      );
    };

    if (!options?.bypassOffline && !NetworkMonitor.isOnline()) {
      return checkLocal();
    }

    try {
      let query = supabase
        .from('products')
        .select('id', { count: 'exact', head: true })
        .ilike('name', name)
        .eq('is_active', 1);

      if (excludeProductId && excludeProductId > 0) {
        query = query.neq('id', excludeProductId);
      }

      const { count, error } = await query;
      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      return (count ?? 0) > 0;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return checkLocal();
      }
      console.error('[Supabase] Error in isNameDuplicate:', err);
      throw err;
    }
  },

  async create(
    arg1: any,
    arg2?: CreateProductInput,
    options?: RepoOptions,
  ): Promise<Product> {
    const input: CreateProductInput = arg2 ? arg2 : arg1;
    const now = new Date().toISOString();
    const trimmedName = input.name.trim();
    const trimmedBarcode = input.barcode ? input.barcode.trim() : null;

    const hasDuplicateName = await ProductRepository.isNameDuplicate(
      trimmedName,
      undefined,
      undefined,
      options,
    );
    if (hasDuplicateName) {
      throw new Error(`A product with the name "${trimmedName}" already exists.`);
    }

    if (trimmedBarcode) {
      const hasDuplicateBarcode = await ProductRepository.isBarcodeDuplicate(
        trimmedBarcode,
        undefined,
        undefined,
        options,
      );
      if (hasDuplicateBarcode) {
        throw new Error(`A product with barcode "${trimmedBarcode}" already exists.`);
      }
    }

    const createOffline = async (): Promise<Product> => {
      const tempId = generateTempId();
      const stockQty = input.stock_quantity ?? 0;
      const tempProduct: Product = {
        id: tempId,
        barcode: trimmedBarcode,
        name: trimmedName,
        category: input.category?.trim() || 'General',
        cost_price: Math.round(input.cost_price),
        selling_price: Math.round(input.selling_price),
        stock_quantity: stockQty,
        unit: input.unit || 'piece',
        minimum_stock: input.minimum_stock ?? 5,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };

      await upsertCachedProduct(tempProduct);
      if (stockQty > 0) {
        await prependCachedStockMovement({
          id: generateTempId(),
          product_id: tempId,
          movement_type: 'initial',
          quantity: stockQty,
          previous_quantity: 0,
          new_quantity: stockQty,
          reason: 'Initial stock intake upon product creation',
          reference_type: 'manual',
          reference_id: null,
          created_at: now,
          product: {
            id: tempId,
            name: tempProduct.name,
            barcode: tempProduct.barcode,
            unit: tempProduct.unit,
            category: tempProduct.category,
            selling_price: tempProduct.selling_price,
            cost_price: tempProduct.cost_price,
          },
        });
      }

      await OfflineStore.enqueueAction({
        type: 'PRODUCT_CREATE',
        label: 'Add Product',
        detail: `${tempProduct.name} (${stockQty} ${tempProduct.unit})`,
        payload: { tempId, input: { ...input, name: trimmedName, barcode: trimmedBarcode } },
      });
      emitOfflineEvent('cache');
      return tempProduct;
    };

    if (!options?.bypassOffline && !NetworkMonitor.isOnline()) {
      return createOffline();
    }

    const insertData = {
      barcode: trimmedBarcode,
      name: trimmedName,
      category: input.category?.trim() || 'General',
      cost_price: Math.round(input.cost_price),
      selling_price: Math.round(input.selling_price),
      stock_quantity: input.stock_quantity ?? 0,
      unit: input.unit || 'piece',
      minimum_stock: input.minimum_stock ?? 5,
      is_active: 1,
      created_at: now,
      updated_at: now,
    };

    try {
      const { data, error } = await supabase
        .from('products')
        .insert(insertData)
        .select()
        .single();

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      if ((input.stock_quantity ?? 0) > 0) {
        await supabase.from('stock_movements').insert({
          product_id: data.id,
          movement_type: 'initial',
          quantity: input.stock_quantity,
          previous_quantity: 0,
          new_quantity: input.stock_quantity,
          reason: 'Initial stock intake upon product creation',
          reference_type: 'manual',
          created_at: now,
        });
      }

      await upsertCachedProduct(data as Product);
      return data;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return createOffline();
      }
      console.error('[Supabase] Error in create product:', err);
      throw err;
    }
  },

  async update(
    arg1: any,
    arg2?: any,
    arg3?: UpdateProductInput,
    options?: RepoOptions,
  ): Promise<Product> {
    let id: number;
    let input: UpdateProductInput;

    if (typeof arg1 === 'number') {
      id = arg1;
      input = arg2;
    } else {
      id = arg2;
      input = arg3!;
    }

    const updateFields: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (input.name !== undefined) {
      const trimmedName = input.name.trim();
      const isDupName = await ProductRepository.isNameDuplicate(
        trimmedName,
        id,
        undefined,
        options,
      );
      if (isDupName) {
        throw new Error(`A product with the name "${trimmedName}" already exists.`);
      }
      updateFields.name = trimmedName;
    }
    if (input.barcode !== undefined) {
      const trimmedBarcode = input.barcode ? input.barcode.trim() : null;
      if (trimmedBarcode) {
        const isDupBarcode = await ProductRepository.isBarcodeDuplicate(
          trimmedBarcode,
          id,
          undefined,
          options,
        );
        if (isDupBarcode) {
          throw new Error(`A product with barcode "${trimmedBarcode}" already exists.`);
        }
      }
      updateFields.barcode = trimmedBarcode;
    }
    if (input.category !== undefined) updateFields.category = input.category.trim();
    if (input.cost_price !== undefined) updateFields.cost_price = Math.round(input.cost_price);
    if (input.selling_price !== undefined)
      updateFields.selling_price = Math.round(input.selling_price);
    if (input.unit !== undefined) updateFields.unit = input.unit;
    if (input.minimum_stock !== undefined) updateFields.minimum_stock = input.minimum_stock;
    if (input.is_active !== undefined) updateFields.is_active = input.is_active;

    const updateOffline = async (): Promise<Product> => {
      const cached = await OfflineStore.getCachedProducts();
      const idx = cached.findIndex((p) => p.id === id);
      if (idx === -1) {
        throw new Error(`Product with ID ${id} not found in local cache.`);
      }
      const updated: Product = { ...cached[idx], ...updateFields };
      cached[idx] = updated;
      await OfflineStore.setCachedProducts(cached);
      await OfflineStore.enqueueAction({
        type: 'PRODUCT_UPDATE',
        label: 'Update Product',
        detail: updated.name,
        payload: { id, input },
      });
      emitOfflineEvent('cache');
      return updated;
    };

    if (!options?.bypassOffline && (id < 0 || !NetworkMonitor.isOnline())) {
      return updateOffline();
    }

    try {
      const { data, error } = await supabase
        .from('products')
        .update(updateFields)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      await upsertCachedProduct(data as Product);
      return data;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return updateOffline();
      }
      console.error('[Supabase] Error updating product:', err);
      throw err;
    }
  },

  async adjustStock(
    arg1: any,
    arg2?: any,
    arg3?: AdjustStockInput,
    options?: RepoOptions,
  ): Promise<Product> {
    let id: number;
    let input: AdjustStockInput;

    if (typeof arg1 === 'number') {
      id = arg1;
      input = arg2;
    } else {
      id = arg2;
      input = arg3!;
    }

    if (input.movementType === 'restock' && input.quantityDelta < 1) {
      throw new Error('Restock quantity must be at least 1 (minimum of 1).');
    }

    if (input.movementType === 'damage' && input.quantityDelta > -1) {
      throw new Error('Damage quantity must be at most -1 (e.g. -1, -2 to deduct stock).');
    }

    const now = new Date().toISOString();

    const adjustOffline = async (): Promise<Product> => {
      const cached = await OfflineStore.getCachedProducts();
      const idx = cached.findIndex((p) => p.id === id);
      if (idx === -1) {
        throw new Error(`Product with ID ${id} not found in local cache.`);
      }
      const current = cached[idx];
      const previousQty = current.stock_quantity;
      const newQty = previousQty + input.quantityDelta;
      if (newQty < 0) {
        throw new Error(
          `Cannot reduce stock by ${Math.abs(input.quantityDelta)}. Current stock is only ${previousQty}.`,
        );
      }
      const updated: Product = {
        ...current,
        stock_quantity: newQty,
        updated_at: now,
      };
      cached[idx] = updated;
      await OfflineStore.setCachedProducts(cached);

      await prependCachedStockMovement({
        id: generateTempId(),
        product_id: id,
        movement_type: input.movementType,
        quantity: input.quantityDelta,
        previous_quantity: previousQty,
        new_quantity: newQty,
        reason: input.reason,
        reference_type: input.referenceType ?? null,
        reference_id: input.referenceId ? String(input.referenceId) : null,
        created_at: now,
        product: {
          id: updated.id,
          name: updated.name,
          barcode: updated.barcode,
          unit: updated.unit,
          category: updated.category,
          selling_price: updated.selling_price,
          cost_price: updated.cost_price,
        },
      });

      const sign = input.quantityDelta > 0 ? '+' : '';
      await OfflineStore.enqueueAction({
        type: 'PRODUCT_ADJUST_STOCK',
        label: input.movementType === 'restock' ? 'Restock' : 'Adjust Stock',
        detail: `${updated.name} (${sign}${input.quantityDelta} ${updated.unit})`,
        payload: { id, input },
      });
      emitOfflineEvent('cache');
      return updated;
    };

    if (!options?.bypassOffline && (id < 0 || !NetworkMonitor.isOnline())) {
      return adjustOffline();
    }

    try {
      const { data: current, error: fetchErr } = await supabase
        .from('products')
        .select('*')
        .eq('id', id)
        .single();

      if (fetchErr) throw fetchErr;
      if (!current) throw new Error(`Product with ID ${id} not found.`);

      const previousQty = current.stock_quantity;
      const newQty = previousQty + input.quantityDelta;
      if (newQty < 0) {
        throw new Error(
          `Cannot reduce stock by ${Math.abs(input.quantityDelta)}. Current stock is only ${previousQty}.`,
        );
      }

      const { data: updated, error: updateErr } = await supabase
        .from('products')
        .update({
          stock_quantity: newQty,
          updated_at: now,
        })
        .eq('id', id)
        .select()
        .single();

      if (updateErr) throw updateErr;

      await supabase.from('stock_movements').insert({
        product_id: id,
        movement_type: input.movementType,
        quantity: input.quantityDelta,
        previous_quantity: previousQty,
        new_quantity: newQty,
        reason: input.reason,
        reference_type: input.referenceType ?? null,
        reference_id: input.referenceId ? String(input.referenceId) : null,
        created_at: now,
      });

      NetworkMonitor.reportNetworkSuccess();
      await upsertCachedProduct(updated as Product);
      return updated;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return adjustOffline();
      }
      throw err;
    }
  },

  async getAll(arg1?: any, arg2?: ProductFilter): Promise<Product[]> {
    const filter: ProductFilter =
      (arg2 || (arg1 && typeof arg1 === 'object' && !arg1.getAllAsync ? arg1 : {})) || {};

    const readLocal = async () => {
      const cached = await OfflineStore.getCachedProducts();
      return applyProductFilter(cached, filter);
    };

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      let query = supabase.from('products').select('*');

      if (filter.status === 'archived') {
        query = query.eq('is_active', 0);
      } else if (filter.status === 'all') {
        // no filter
      } else {
        query = query.eq('is_active', 1);
        if (filter.status === 'out_of_stock') {
          query = query.lte('stock_quantity', 0);
        }
      }

      if (filter.category && filter.category !== 'All') {
        query = query.eq('category', filter.category);
      }

      if (filter.search && filter.search.trim()) {
        const term = filter.search.trim();
        query = query.or(`name.ilike.%${term}%,barcode.ilike.%${term}%`);
      }

      const isAsc = filter.sortOrder === 'asc';
      if (filter.sortBy === 'name') {
        query = query.order('name', { ascending: isAsc });
      } else if (filter.sortBy === 'stock') {
        query = query.order('stock_quantity', { ascending: isAsc });
      } else if (filter.sortBy === 'price') {
        query = query.order('selling_price', { ascending: isAsc });
      } else {
        query = query.order('updated_at', { ascending: isAsc });
      }

      const { data, error } = await query;
      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      let results = (data as Product[]) || [];
      const isUnfiltered = !filter.search?.trim() && (!filter.category || filter.category === 'All');
      if (isUnfiltered && (!filter.status || filter.status === 'active' || filter.status === 'all')) {
        await OfflineStore.setCachedProducts(results);
      }

      if (filter.status === 'low_stock') {
        results = results.filter(
          (p) => p.stock_quantity > 0 && p.stock_quantity <= p.minimum_stock,
        );
      }

      return results;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      console.error('[Supabase] Error in getAll products:', err);
      throw err;
    }
  },

  async getCategories(_arg1?: any): Promise<string[]> {
    const readLocal = async () => {
      const cached = await OfflineStore.getCachedProducts();
      const set = new Set<string>();
      for (const item of cached) {
        if (Number(item.is_active) !== 0 && item.category) set.add(item.category);
      }
      const list = Array.from(set).sort();
      return list.length > 0 ? list : ['General'];
    };

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      const { data, error } = await supabase
        .from('products')
        .select('category')
        .eq('is_active', 1);

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const set = new Set<string>();
      for (const item of data || []) {
        if (item.category) set.add(item.category);
      }
      const list = Array.from(set).sort();
      return list.length > 0 ? list : ['General'];
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      console.error('[Supabase] Error getting categories:', err);
      return readLocal();
    }
  },

  async getLowStockCount(_arg1?: any): Promise<number> {
    const readLocal = async () => {
      const cached = await OfflineStore.getCachedProducts();
      return cached.filter(
        (p) =>
          Number(p.is_active) !== 0 &&
          p.stock_quantity > 0 &&
          p.stock_quantity <= p.minimum_stock,
      ).length;
    };

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      const { data, error } = await supabase
        .from('products')
        .select('stock_quantity, minimum_stock')
        .eq('is_active', 1);

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      return (data || []).filter(
        (p) => p.stock_quantity > 0 && p.stock_quantity <= p.minimum_stock,
      ).length;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      console.error('[Supabase] Error in getLowStockCount:', err);
      return 0;
    }
  },

  async delete(
    arg1: any,
    arg2?: any,
    arg3?: boolean,
    options?: RepoOptions,
  ): Promise<void> {
    let id: number;
    let hardDelete: boolean;

    if (typeof arg1 === 'number') {
      id = arg1;
      hardDelete = !!arg2;
    } else {
      id = arg2;
      hardDelete = !!arg3;
    }

    const archiveOffline = async () => {
      const cached = await OfflineStore.getCachedProducts();
      const idx = cached.findIndex((p) => p.id === id);
      const name = idx >= 0 ? cached[idx].name : `Product #${id}`;
      if (idx >= 0) {
        if (hardDelete) cached.splice(idx, 1);
        else cached[idx] = { ...cached[idx], is_active: 0, updated_at: new Date().toISOString() };
        await OfflineStore.setCachedProducts(cached);
      }
      await OfflineStore.enqueueAction({
        type: 'PRODUCT_ARCHIVE',
        label: 'Archive Product',
        detail: name,
        payload: { id, hardDelete },
      });
      emitOfflineEvent('cache');
    };

    if (!options?.bypassOffline && (id < 0 || !NetworkMonitor.isOnline())) {
      await archiveOffline();
      return;
    }

    try {
      if (hardDelete) {
        const { error } = await supabase.from('products').delete().eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('products')
          .update({ is_active: 0, updated_at: new Date().toISOString() })
          .eq('id', id);
        if (error) throw error;
      }
      NetworkMonitor.reportNetworkSuccess();

      const cached = await OfflineStore.getCachedProducts();
      const idx = cached.findIndex((p) => p.id === id);
      if (idx >= 0) {
        if (hardDelete) cached.splice(idx, 1);
        else cached[idx] = { ...cached[idx], is_active: 0, updated_at: new Date().toISOString() };
        await OfflineStore.setCachedProducts(cached);
      }
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        await archiveOffline();
        return;
      }
      throw err;
    }
  },

  async archive(arg1: any, arg2?: number, options?: RepoOptions): Promise<void> {
    const id = typeof arg1 === 'number' ? arg1 : arg2!;
    return this.delete(id, false, undefined, options);
  },

  async getStockMovements(arg1: any, arg2?: any, arg3?: number): Promise<StockMovement[]> {
    let productId: number;
    let limit: number;

    if (typeof arg1 === 'number') {
      productId = arg1;
      limit = typeof arg2 === 'number' ? arg2 : 50;
    } else {
      productId = arg2;
      limit = typeof arg3 === 'number' ? arg3 : 50;
    }

    const readLocal = async () => {
      const cached = await OfflineStore.getCachedStockMovements();
      return cached.filter((m) => m.product_id === productId).slice(0, limit);
    };

    if (productId < 0 || !NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      const { data, error } = await supabase
        .from('stock_movements')
        .select('*')
        .eq('product_id', productId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      return (data as StockMovement[]) || [];
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      console.error('[Supabase] Error getting stock movements:', err);
      throw err;
    }
  },
};

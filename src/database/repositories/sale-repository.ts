import { supabase } from '@/lib/supabase';
import { WalletRepository } from '@/database/repositories/wallet-repository';
import { NetworkMonitor } from '@/lib/offline/network-monitor';
import {
  OfflineStore,
  emitOfflineEvent,
  generateTempId,
  isNetworkError,
} from '@/lib/offline/offline-store';
import { formatPHP } from '@/utils/currency';
import { type Sale, type SaleItem, type PaymentMethod } from '@/types/database';

export interface CreateSaleItemInput {
  productId: number;
  quantity: number;
}

export interface CreateSaleInput {
  items: CreateSaleItemInput[];
  amountTendered: number; // Integer in centavos
  paymentMethod?: PaymentMethod;
  notes?: string;
  transactionDate?: string;
  receiptNumber?: string;
}

export interface CreateSaleResult {
  saleId: number;
  receiptNumber: string;
  totalAmount: number;
  amountTendered: number;
  changeAmount: number;
  itemsCount: number;
  transactionDate: string;
}

export interface SaleRepoOptions {
  bypassOffline?: boolean;
}

export const SaleRepository = {
  async createSale(
    arg1: any,
    arg2?: CreateSaleInput,
    options?: SaleRepoOptions,
  ): Promise<CreateSaleResult> {
    const input: CreateSaleInput = arg2 ? arg2 : arg1;
    const {
      items,
      amountTendered,
      paymentMethod = 'cash',
      notes,
      transactionDate = new Date().toISOString(),
    } = input;

    if (!items || items.length === 0) {
      throw new Error('Sale must contain at least one item.');
    }

    const receiptNumber =
      input.receiptNumber ||
      `RCP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;

    const executeOffline = async (): Promise<CreateSaleResult> => {
      const cachedProducts = await OfflineStore.getCachedProducts();
      const prodMap = new Map(cachedProducts.map((p) => [p.id, p]));

      let grandTotal = 0;
      const prepared: {
        prod: (typeof cachedProducts)[number];
        quantity: number;
        subtotal: number;
        previousStock: number;
        newStock: number;
      }[] = [];

      for (const it of items) {
        if (it.quantity <= 0) {
          throw new Error('Quantity must be greater than zero.');
        }
        const prod = prodMap.get(it.productId);
        if (!prod) {
          throw new Error(`Product with ID ${it.productId} not found in local cache.`);
        }
        if (prod.stock_quantity < it.quantity) {
          throw new Error(
            `Insufficient stock for "${prod.name}". Available: ${prod.stock_quantity}, Requested: ${it.quantity}.`,
          );
        }
        const subtotal = Math.round(it.quantity * prod.selling_price);
        grandTotal += subtotal;
        prepared.push({
          prod,
          quantity: it.quantity,
          subtotal,
          previousStock: prod.stock_quantity,
          newStock: prod.stock_quantity - it.quantity,
        });
      }

      if (paymentMethod === 'cash' && amountTendered < grandTotal) {
        throw new Error(
          `Amount tendered (₱${(amountTendered / 100).toFixed(2)}) is less than total amount (₱${(grandTotal / 100).toFixed(2)}).`,
        );
      }

      const changeAmount = paymentMethod === 'cash' ? amountTendered - grandTotal : 0;
      const tempSaleId = generateTempId();

      // Update local product stock
      const updatedProducts = cachedProducts.map((p) => {
        const hit = prepared.find((item) => item.prod.id === p.id);
        if (!hit) return p;
        return {
          ...p,
          stock_quantity: hit.newStock,
          updated_at: transactionDate,
        };
      });
      await OfflineStore.setCachedProducts(updatedProducts);

      // Log local stock movements
      const cachedMovements = await OfflineStore.getCachedStockMovements();
      const newMovements = prepared.map((item) => ({
        id: generateTempId(),
        product_id: item.prod.id,
        movement_type: 'sale' as const,
        quantity: -item.quantity,
        previous_quantity: item.previousStock,
        new_quantity: item.newStock,
        reason: `Sold via receipt #${receiptNumber}`,
        reference_type: 'sale' as const,
        reference_id: String(tempSaleId),
        created_at: transactionDate,
        product: {
          id: item.prod.id,
          name: item.prod.name,
          barcode: item.prod.barcode,
          unit: item.prod.unit,
          category: item.prod.category,
          selling_price: item.prod.selling_price,
          cost_price: item.prod.cost_price,
        },
      }));
      await OfflineStore.setCachedStockMovements([...newMovements, ...cachedMovements]);

      // Update local default wallet & cash history
      const summaryParts = prepared.slice(0, 3).map((i) => `${i.prod.name} ×${i.quantity}`);
      if (prepared.length > 3) summaryParts.push(`+${prepared.length - 3} more`);
      const itemsSummary = summaryParts.join(', ');

      await WalletRepository.applyLocalSaleIncome({
        receiptNumber,
        totalAmountCentavos: grandTotal,
        itemsSummary,
        transactionDate,
      });

      // Queue action for Supabase sync
      const totalQty = prepared.reduce((acc, i) => acc + i.quantity, 0);
      await OfflineStore.enqueueAction({
        type: 'POS_SALE',
        label: 'POS Sale',
        detail: `${formatPHP(grandTotal)} · ${totalQty} ${totalQty === 1 ? 'item' : 'items'}`,
        payload: {
          input: {
            items,
            amountTendered,
            paymentMethod,
            notes,
            transactionDate,
            receiptNumber,
          },
        },
      });
      emitOfflineEvent('cache');

      return {
        saleId: tempSaleId,
        receiptNumber,
        totalAmount: grandTotal,
        amountTendered,
        changeAmount,
        itemsCount: prepared.length,
        transactionDate,
      };
    };

    const hasTempProduct = items.some((it) => it.productId < 0);
    if (!options?.bypassOffline && (hasTempProduct || !NetworkMonitor.isOnline())) {
      return executeOffline();
    }

    try {
      const productIds = items.map((it) => it.productId);
      const { data: products, error: prodErr } = await supabase
        .from('products')
        .select('id, name, barcode, cost_price, selling_price, stock_quantity')
        .in('id', productIds);

      if (prodErr) throw prodErr;
      if (!products) throw new Error('Failed to verify products.');

      const productMap = new Map<number, (typeof products)[0]>();
      for (const p of products) {
        productMap.set(p.id, p);
      }

      let grandTotal = 0;
      const preparedItems: {
        productId: number;
        name: string;
        barcode: string | null;
        quantity: number;
        costPrice: number;
        sellingPrice: number;
        subtotal: number;
        previousStock: number;
        newStock: number;
      }[] = [];

      for (const it of items) {
        if (it.quantity <= 0) {
          throw new Error('Quantity must be greater than zero.');
        }
        const prod = productMap.get(it.productId);
        if (!prod) {
          throw new Error(`Product with ID ${it.productId} not found.`);
        }
        if (prod.stock_quantity < it.quantity) {
          throw new Error(
            `Insufficient stock for "${prod.name}". Available: ${prod.stock_quantity}, Requested: ${it.quantity}.`,
          );
        }

        const subtotal = Math.round(it.quantity * prod.selling_price);
        grandTotal += subtotal;

        preparedItems.push({
          productId: prod.id,
          name: prod.name,
          barcode: prod.barcode,
          quantity: it.quantity,
          costPrice: prod.cost_price,
          sellingPrice: prod.selling_price,
          subtotal,
          previousStock: prod.stock_quantity,
          newStock: prod.stock_quantity - it.quantity,
        });
      }

      if (paymentMethod === 'cash' && amountTendered < grandTotal) {
        throw new Error(
          `Amount tendered (₱${(amountTendered / 100).toFixed(2)}) is less than total amount (₱${(grandTotal / 100).toFixed(2)}).`,
        );
      }

      const changeAmount = paymentMethod === 'cash' ? amountTendered - grandTotal : 0;

      const { data: sale, error: saleErr } = await supabase
        .from('sales')
        .insert({
          receipt_number: receiptNumber,
          transaction_date: transactionDate,
          subtotal: grandTotal,
          discount_amount: 0,
          total_amount: grandTotal,
          amount_tendered: amountTendered,
          change_amount: changeAmount,
          payment_method: paymentMethod,
          status: 'completed',
          notes: notes || null,
          created_at: transactionDate,
        })
        .select()
        .single();

      if (saleErr) throw saleErr;
      if (!sale) throw new Error('Failed to create sale.');
      NetworkMonitor.reportNetworkSuccess();

      const saleId = sale.id;

      const saleItemsRows = preparedItems.map((item) => ({
        sale_id: saleId,
        product_id: item.productId,
        product_name_snapshot: item.name,
        barcode_snapshot: item.barcode,
        quantity: item.quantity,
        unit_cost_snapshot: item.costPrice,
        unit_price_snapshot: item.sellingPrice,
        subtotal: item.subtotal,
      }));

      const { error: itemsErr } = await supabase.from('sale_items').insert(saleItemsRows);
      if (itemsErr) {
        console.error('[Supabase] Failed to insert sale items:', itemsErr);
      }

      const movementsRows = [];
      for (const item of preparedItems) {
        await supabase
          .from('products')
          .update({
            stock_quantity: item.newStock,
            updated_at: transactionDate,
          })
          .eq('id', item.productId);

        movementsRows.push({
          product_id: item.productId,
          movement_type: 'sale',
          quantity: -item.quantity,
          previous_quantity: item.previousStock,
          new_quantity: item.newStock,
          reason: `Sold via receipt #${receiptNumber}`,
          reference_type: 'sale',
          reference_id: String(saleId),
          created_at: transactionDate,
        });
      }

      if (movementsRows.length > 0) {
        await supabase.from('stock_movements').insert(movementsRows);
      }

      // Sync local product cache quickly
      const cachedProducts = await OfflineStore.getCachedProducts();
      if (cachedProducts.length > 0) {
        const nextProducts = cachedProducts.map((p) => {
          const hit = preparedItems.find((i) => i.productId === p.id);
          return hit ? { ...p, stock_quantity: hit.newStock, updated_at: transactionDate } : p;
        });
        await OfflineStore.setCachedProducts(nextProducts);
      }

      try {
        const summaryParts = preparedItems
          .slice(0, 3)
          .map((i) => `${i.name} ×${i.quantity}`);
        if (preparedItems.length > 3) {
          summaryParts.push(`+${preparedItems.length - 3} more`);
        }
        await WalletRepository.recordSaleIncome({
          saleId,
          receiptNumber,
          totalAmountCentavos: grandTotal,
          itemsSummary: summaryParts.join(', '),
          transactionDate,
        });
      } catch (walletErr) {
        console.warn('[SaleRepository] Could not auto-credit wallet:', walletErr);
      }

      return {
        saleId,
        receiptNumber,
        totalAmount: grandTotal,
        amountTendered,
        changeAmount,
        itemsCount: preparedItems.length,
        transactionDate,
      };
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return executeOffline();
      }
      console.error('[Supabase] Failed to create sale:', err);
      throw err;
    }
  },

  async getRecentSales(arg1?: any, arg2?: number): Promise<Sale[]> {
    const limit = typeof arg1 === 'number' ? arg1 : typeof arg2 === 'number' ? arg2 : 20;

    if (!NetworkMonitor.isOnline()) return [];

    try {
      const { data, error } = await supabase
        .from('sales')
        .select('*')
        .eq('status', 'completed')
        .order('transaction_date', { ascending: false })
        .limit(limit);

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      return (data as Sale[]) || [];
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return [];
      }
      console.error('[Supabase] Error getting recent sales:', err);
      throw err;
    }
  },

  async getSaleWithItems(
    arg1: any,
    arg2?: number,
  ): Promise<{ sale: Sale; items: SaleItem[] } | null> {
    const saleId = typeof arg1 === 'number' ? arg1 : arg2!;
    if (saleId < 0 || !NetworkMonitor.isOnline()) return null;

    try {
      const { data: sale, error: saleErr } = await supabase
        .from('sales')
        .select('*')
        .eq('id', saleId)
        .maybeSingle();

      if (saleErr) throw saleErr;
      if (!sale) return null;

      const { data: items, error: itemsErr } = await supabase
        .from('sale_items')
        .select('*')
        .eq('sale_id', saleId)
        .order('id', { ascending: true });

      if (itemsErr) {
        console.error('[Supabase] Error getting sale items:', itemsErr);
      }
      NetworkMonitor.reportNetworkSuccess();

      return {
        sale: sale as Sale,
        items: (items as SaleItem[]) || [],
      };
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return null;
      }
      return null;
    }
  },
};

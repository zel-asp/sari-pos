import { supabase } from '@/lib/supabase';
import { NetworkMonitor } from '@/lib/offline/network-monitor';
import {
  OfflineStore,
  emitOfflineEvent,
  generateTempId,
  isNetworkError,
} from '@/lib/offline/offline-store';
import { formatPHP } from '@/utils/currency';
import {
  type Customer,
  type CreditTransaction,
  type CreditTransactionItem,
  type CustomerPayment,
} from '@/types/database';

export interface CustomerFilter {
  search?: string;
  hasBalanceOnly?: boolean;
  sortBy?: 'name' | 'balance' | 'recent';
}

export interface CreditItemInput {
  productId: number;
  quantity: number;
}

export interface RecordCreditTransactionInput {
  customerId: number;
  items: CreditItemInput[];
  notes?: string;
  transactionDate?: string;
  transactionNumber?: string;
}

export interface RecordPaymentInput {
  customerId: number;
  amount: number; // in centavos
  paymentMethod?: string;
  notes?: string;
  paymentDate?: string;
  paymentNumber?: string;
}

export interface CustomerRepoOptions {
  bypassOffline?: boolean;
}

function applyCustomerFilter(list: Customer[], filter: CustomerFilter = {}): Customer[] {
  let results = list.filter((c) => Number(c.is_active) !== 0);

  if (filter.hasBalanceOnly) {
    results = results.filter((c) => c.outstanding_balance > 0);
  }
  if (filter.search && filter.search.trim()) {
    const q = filter.search.trim().toLowerCase();
    results = results.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.contact_number && c.contact_number.toLowerCase().includes(q)),
    );
  }

  if (filter.sortBy === 'name') {
    results.sort((a, b) => a.name.localeCompare(b.name));
  } else if (filter.sortBy === 'recent') {
    results.sort(
      (a, b) =>
        new Date(b.last_transaction_date || 0).getTime() -
        new Date(a.last_transaction_date || 0).getTime(),
    );
  } else {
    results.sort((a, b) => b.outstanding_balance - a.outstanding_balance);
  }

  return results;
}

async function upsertCachedCustomer(customer: Customer): Promise<void> {
  const cached = await OfflineStore.getCachedCustomers();
  const idx = cached.findIndex((c) => c.id === customer.id);
  if (idx >= 0) cached[idx] = customer;
  else cached.unshift(customer);
  await OfflineStore.setCachedCustomers(cached);
}

export const CustomerRepository = {
  async getAll(arg1?: any, arg2?: CustomerFilter): Promise<Customer[]> {
    const filter: CustomerFilter =
      (arg2 || (arg1 && typeof arg1 === 'object' && !arg1.getAllAsync ? arg1 : {})) || {};

    const readLocal = async () =>
      applyCustomerFilter(await OfflineStore.getCachedCustomers(), filter);

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      let query = supabase.from('customers').select('*').eq('is_active', 1);

      if (filter.hasBalanceOnly) {
        query = query.gt('outstanding_balance', 0);
      }

      if (filter.search && filter.search.trim()) {
        const searchParam = filter.search.trim();
        query = query.or(
          `name.ilike.%${searchParam}%,contact_number.ilike.%${searchParam}%`,
        );
      }

      if (filter.sortBy === 'name') {
        query = query.order('name', { ascending: true });
      } else if (filter.sortBy === 'recent') {
        query = query.order('last_transaction_date', { ascending: false, nullsFirst: false });
      } else {
        query = query.order('outstanding_balance', { ascending: false });
      }

      const { data, error } = await query;
      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const results = (data as Customer[]) || [];
      if (!filter.hasBalanceOnly && !filter.search?.trim()) {
        await OfflineStore.setCachedCustomers(results);
      }
      return results;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      console.error('[Supabase] Error getting customers:', err);
      throw err;
    }
  },

  async getById(arg1: any, arg2?: number): Promise<Customer | null> {
    const id = typeof arg1 === 'number' ? arg1 : arg2!;

    if (id < 0 || !NetworkMonitor.isOnline()) {
      const cached = await OfflineStore.getCachedCustomers();
      return cached.find((c) => c.id === id) || null;
    }

    try {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      if (data) await upsertCachedCustomer(data as Customer);
      return data;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        const cached = await OfflineStore.getCachedCustomers();
        return cached.find((c) => c.id === id) || null;
      }
      console.error('[Supabase] Error getting customer by id:', err);
      throw err;
    }
  },

  async getByName(arg1: any, arg2?: string): Promise<Customer | null> {
    const name = (typeof arg1 === 'string' ? arg1 : arg2 || '').trim();
    if (!name) return null;

    const findLocal = async () => {
      const cached = await OfflineStore.getCachedCustomers();
      const target = name.toLowerCase();
      return cached.find((c) => c.name.trim().toLowerCase() === target) || null;
    };

    if (!NetworkMonitor.isOnline()) {
      return findLocal();
    }

    try {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        .ilike('name', name)
        .maybeSingle();

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();
      if (data) await upsertCachedCustomer(data as Customer);
      return data;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return findLocal();
      }
      console.error('[Supabase] Error getting customer by name:', err);
      throw err;
    }
  },

  async createOrGet(
    arg1: any,
    arg2?: string,
    arg3?: string,
    arg4?: string,
    options?: CustomerRepoOptions,
  ): Promise<Customer> {
    let name: string;
    let contactNumber: string | undefined;
    let notes: string | undefined;

    if (typeof arg1 === 'string') {
      name = arg1;
      contactNumber = arg2;
      notes = arg3;
    } else {
      name = arg2!;
      contactNumber = arg3;
      notes = arg4;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Customer name cannot be empty.');
    }

    const createLocal = async (): Promise<Customer> => {
      const cached = await OfflineStore.getCachedCustomers();
      const existing = cached.find(
        (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      if (existing) return existing;

      const now = new Date().toISOString();
      const tempCustomer: Customer = {
        id: generateTempId(),
        name: trimmedName,
        contact_number: contactNumber?.trim() || null,
        notes: notes?.trim() || null,
        total_credit_amount: 0,
        total_paid_amount: 0,
        outstanding_balance: 0,
        transaction_count: 0,
        last_transaction_date: null,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };
      await upsertCachedCustomer(tempCustomer);
      return tempCustomer;
    };

    if (!options?.bypassOffline && !NetworkMonitor.isOnline()) {
      return createLocal();
    }

    try {
      const existing = await this.getByName(trimmedName);
      if (existing) {
        if ((contactNumber && !existing.contact_number) || (notes && !existing.notes)) {
          const now = new Date().toISOString();
          const { data: updated } = await supabase
            .from('customers')
            .update({
              contact_number: contactNumber?.trim() || existing.contact_number,
              notes: notes?.trim() || existing.notes,
              updated_at: now,
            })
            .eq('id', existing.id)
            .select()
            .single();

          if (updated) await upsertCachedCustomer(updated as Customer);
          return updated || existing;
        }
        return existing;
      }

      const now = new Date().toISOString();
      const { data: created, error } = await supabase
        .from('customers')
        .insert({
          name: trimmedName,
          contact_number: contactNumber?.trim() || null,
          notes: notes?.trim() || null,
          total_credit_amount: 0,
          total_paid_amount: 0,
          outstanding_balance: 0,
          transaction_count: 0,
          is_active: 1,
          created_at: now,
          updated_at: now,
        })
        .select()
        .single();

      if (error) throw error;
      if (!created) throw new Error('Failed to create customer');
      NetworkMonitor.reportNetworkSuccess();
      await upsertCachedCustomer(created as Customer);
      return created;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return createLocal();
      }
      console.error('[Supabase] Failed to create customer:', err);
      throw err;
    }
  },

  async recordCreditTransaction(
    arg1: any,
    arg2?: RecordCreditTransactionInput,
    options?: CustomerRepoOptions,
  ): Promise<{ transaction: CreditTransaction; customer: Customer }> {
    const input: RecordCreditTransactionInput = arg2 ? arg2 : arg1;
    const { customerId, items, notes } = input;
    const transactionDate = input.transactionDate || new Date().toISOString();

    if (!items || items.length === 0) {
      throw new Error('Credit transaction must contain at least one product item.');
    }

    const datePart = transactionDate.slice(0, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const txNumber = input.transactionNumber || `CR-${datePart}-${randomSuffix}`;

    const executeOffline = async () => {
      const cachedCustomers = await OfflineStore.getCachedCustomers();
      const customer = cachedCustomers.find((c) => c.id === customerId);
      if (!customer) {
        throw new Error(`Customer with ID ${customerId} not found in local cache.`);
      }

      const cachedProducts = await OfflineStore.getCachedProducts();
      const prodMap = new Map(cachedProducts.map((p) => [p.id, p]));

      let grandTotal = 0;
      const preparedItems: {
        product: (typeof cachedProducts)[number];
        quantity: number;
        subtotal: number;
        currentStock: number;
        newStock: number;
      }[] = [];
      for (const it of items) {
        if (it.quantity <= 0) throw new Error('Quantity must be greater than zero.');
        const p = prodMap.get(it.productId);
        if (!p) throw new Error(`Product ID ${it.productId} not found in local cache.`);
        if (p.stock_quantity < it.quantity) {
          throw new Error(
            `Insufficient stock for "${p.name}". Available: ${p.stock_quantity}, Requested: ${it.quantity}.`,
          );
        }
        const subtotal = Math.round(it.quantity * p.selling_price);
        grandTotal += subtotal;
        preparedItems.push({
          product: p,
          quantity: it.quantity,
          subtotal,
          currentStock: p.stock_quantity,
          newStock: p.stock_quantity - it.quantity,
        });
      }

      const tempTxId = generateTempId();
      const txItems: CreditTransactionItem[] = preparedItems.map((it, idx) => ({
        id: -(Date.now() + idx + 1),
        credit_transaction_id: tempTxId,
        product_id: it.product.id,
        product_name_snapshot: it.product.name,
        barcode_snapshot: it.product.barcode,
        quantity: it.quantity,
        unit_cost_snapshot: it.product.cost_price,
        unit_price_snapshot: it.product.selling_price,
        subtotal: it.subtotal,
      }));

      const tx: CreditTransaction = {
        id: tempTxId,
        customer_id: customerId,
        transaction_number: txNumber,
        transaction_date: transactionDate,
        total_amount: grandTotal,
        notes: notes?.trim() || null,
        status: 'active',
        created_at: transactionDate,
        items: txItems,
      };

      // Update local stock
      const updatedProducts = cachedProducts.map((p) => {
        const hit = preparedItems.find((i) => i.product.id === p.id);
        return hit ? { ...p, stock_quantity: hit.newStock, updated_at: transactionDate } : p;
      });
      await OfflineStore.setCachedProducts(updatedProducts);

      // Log local stock movements
      const cachedMovements = await OfflineStore.getCachedStockMovements();
      const newMovements = preparedItems.map((item) => ({
        id: generateTempId(),
        product_id: item.product.id,
        movement_type: 'sale' as const,
        quantity: -item.quantity,
        previous_quantity: item.currentStock,
        new_quantity: item.newStock,
        reason: `Utang / Credit borrowed by ${customer.name} (Ref: ${txNumber})`,
        reference_type: 'sale' as const,
        reference_id: String(tempTxId),
        created_at: transactionDate,
        product: {
          id: item.product.id,
          name: item.product.name,
          barcode: item.product.barcode,
          unit: item.product.unit,
          category: item.product.category,
          selling_price: item.product.selling_price,
          cost_price: item.product.cost_price,
        },
      }));
      await OfflineStore.setCachedStockMovements([...newMovements, ...cachedMovements]);

      // Update local customer & cached tx history
      const updatedCustomer: Customer = {
        ...customer,
        total_credit_amount: customer.total_credit_amount + grandTotal,
        outstanding_balance: customer.outstanding_balance + grandTotal,
        transaction_count: customer.transaction_count + 1,
        last_transaction_date: transactionDate,
        updated_at: transactionDate,
      };
      await upsertCachedCustomer(updatedCustomer);

      const cachedTxs = await OfflineStore.getCachedCustomerTransactions(customerId);
      await OfflineStore.setCachedCustomerTransactions(customerId, [tx, ...cachedTxs]);

      await OfflineStore.enqueueAction({
        type: 'UTANG_CREATE_TX',
        label: 'New Utang',
        detail: `${customer.name} · ${formatPHP(grandTotal)}`,
        payload: {
          tempCustomerId: customer.id < 0 ? customer.id : undefined,
          customerName: customer.name,
          customerPhone: customer.contact_number,
          customerNotes: customer.notes,
          input: { ...input, transactionDate, transactionNumber: txNumber },
        },
      });
      emitOfflineEvent('cache');

      return { transaction: tx, customer: updatedCustomer };
    };

    const hasTempIds = customerId < 0 || items.some((i) => i.productId < 0);
    if (!options?.bypassOffline && (hasTempIds || !NetworkMonitor.isOnline())) {
      return executeOffline();
    }

    try {
      const customer = await this.getById(customerId);
      if (!customer) {
        throw new Error(`Customer with ID ${customerId} not found.`);
      }

      const productIds = items.map((it) => it.productId);
      const { data: products, error: prodErr } = await supabase
        .from('products')
        .select('id, name, barcode, cost_price, selling_price, stock_quantity')
        .in('id', productIds);

      if (prodErr) throw prodErr;
      if (!products) throw new Error('Failed to load products.');

      const productMap = new Map<number, (typeof products)[0]>();
      for (const p of products) productMap.set(p.id, p);

      let grandTotal = 0;
      const preparedItems: {
        productId: number;
        name: string;
        barcode: string | null;
        quantity: number;
        costPrice: number;
        sellingPrice: number;
        subtotal: number;
        currentStock: number;
        newStock: number;
      }[] = [];

      for (const it of items) {
        if (it.quantity <= 0) {
          throw new Error('Quantity must be greater than zero.');
        }
        const p = productMap.get(it.productId);
        if (!p) {
          throw new Error(`Product ID ${it.productId} not found.`);
        }
        if (p.stock_quantity < it.quantity) {
          throw new Error(
            `Insufficient stock for "${p.name}". Available: ${p.stock_quantity}, Requested: ${it.quantity}.`,
          );
        }
        const subtotal = Math.round(it.quantity * p.selling_price);
        grandTotal += subtotal;

        preparedItems.push({
          productId: p.id,
          name: p.name,
          barcode: p.barcode,
          quantity: it.quantity,
          costPrice: p.cost_price,
          sellingPrice: p.selling_price,
          subtotal,
          currentStock: p.stock_quantity,
          newStock: p.stock_quantity - it.quantity,
        });
      }

      const { data: tx, error: txErr } = await supabase
        .from('credit_transactions')
        .insert({
          customer_id: customerId,
          transaction_number: txNumber,
          transaction_date: transactionDate,
          total_amount: grandTotal,
          notes: notes?.trim() || null,
          status: 'active',
          created_at: transactionDate,
        })
        .select()
        .single();

      if (txErr) throw txErr;
      if (!tx) throw new Error('Failed to record credit transaction.');
      NetworkMonitor.reportNetworkSuccess();

      const itemsToInsert = preparedItems.map((item) => ({
        credit_transaction_id: tx.id,
        product_id: item.productId,
        product_name_snapshot: item.name,
        barcode_snapshot: item.barcode,
        quantity: item.quantity,
        unit_cost_snapshot: item.costPrice,
        unit_price_snapshot: item.sellingPrice,
        subtotal: item.subtotal,
      }));
      await supabase.from('credit_transaction_items').insert(itemsToInsert);

      const movements = [];
      for (const item of preparedItems) {
        await supabase
          .from('products')
          .update({
            stock_quantity: item.newStock,
            updated_at: transactionDate,
          })
          .eq('id', item.productId);

        movements.push({
          product_id: item.productId,
          movement_type: 'sale',
          quantity: -item.quantity,
          previous_quantity: item.currentStock,
          new_quantity: item.newStock,
          reason: `Utang / Credit borrowed by ${customer.name} (Ref: ${txNumber})`,
          reference_type: 'sale',
          reference_id: String(tx.id),
          created_at: transactionDate,
        });
      }
      if (movements.length > 0) {
        await supabase.from('stock_movements').insert(movements);
      }

      const { data: updatedCustomer, error: custUpdateErr } = await supabase
        .from('customers')
        .update({
          total_credit_amount: customer.total_credit_amount + grandTotal,
          outstanding_balance: customer.outstanding_balance + grandTotal,
          transaction_count: customer.transaction_count + 1,
          last_transaction_date: transactionDate,
          updated_at: transactionDate,
        })
        .eq('id', customerId)
        .select()
        .single();

      if (custUpdateErr) {
        console.error('[Supabase] Error updating customer balance:', custUpdateErr);
      } else if (updatedCustomer) {
        await upsertCachedCustomer(updatedCustomer as Customer);
      }

      return {
        transaction: tx as CreditTransaction,
        customer: (updatedCustomer as Customer) || customer,
      };
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return executeOffline();
      }
      throw err;
    }
  },

  async recordPayment(
    arg1: any,
    arg2?: RecordPaymentInput,
    options?: CustomerRepoOptions,
  ): Promise<{ payment: CustomerPayment; customer: Customer }> {
    const input: RecordPaymentInput = arg2 ? arg2 : arg1;
    const { customerId, amount, paymentMethod = 'cash', notes } = input;
    const paymentDate = input.paymentDate || new Date().toISOString();

    if (amount <= 0) {
      throw new Error('Payment amount must be greater than zero.');
    }

    const datePart = paymentDate.slice(0, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const paymentNumber = input.paymentNumber || `PAY-${datePart}-${randomSuffix}`;

    const executeOffline = async () => {
      const cached = await OfflineStore.getCachedCustomers();
      const customer = cached.find((c) => c.id === customerId);
      if (!customer) {
        throw new Error(`Customer with ID ${customerId} not found in local cache.`);
      }
      if (amount > customer.outstanding_balance) {
        const maxPeso = (customer.outstanding_balance / 100).toFixed(2);
        throw new Error(
          `Payment amount (₱${(amount / 100).toFixed(2)}) cannot exceed outstanding balance of ₱${maxPeso}.`,
        );
      }

      const payment: CustomerPayment = {
        id: generateTempId(),
        customer_id: customerId,
        payment_number: paymentNumber,
        amount,
        payment_date: paymentDate,
        payment_method: paymentMethod,
        notes: notes?.trim() || null,
        created_at: paymentDate,
      };

      const newBalance = Math.max(0, customer.outstanding_balance - amount);
      const updatedCustomer: Customer = {
        ...customer,
        total_paid_amount: customer.total_paid_amount + amount,
        outstanding_balance: newBalance,
        last_transaction_date: paymentDate,
        updated_at: paymentDate,
      };
      await upsertCachedCustomer(updatedCustomer);

      const cachedPays = await OfflineStore.getCachedCustomerPayments(customerId);
      await OfflineStore.setCachedCustomerPayments(customerId, [payment, ...cachedPays]);

      await OfflineStore.enqueueAction({
        type: 'UTANG_PAYMENT',
        label: 'Utang Payment',
        detail: `${customer.name} · ${formatPHP(amount)}`,
        payload: {
          input: { ...input, paymentDate, paymentNumber },
        },
      });
      emitOfflineEvent('cache');

      return { payment, customer: updatedCustomer };
    };

    if (!options?.bypassOffline && (customerId < 0 || !NetworkMonitor.isOnline())) {
      return executeOffline();
    }

    try {
      const customer = await this.getById(customerId);
      if (!customer) {
        throw new Error(`Customer with ID ${customerId} not found.`);
      }

      if (amount > customer.outstanding_balance) {
        const maxPeso = (customer.outstanding_balance / 100).toFixed(2);
        throw new Error(
          `Payment amount (₱${(amount / 100).toFixed(2)}) cannot exceed outstanding balance of ₱${maxPeso}.`,
        );
      }

      const { data: payment, error: payErr } = await supabase
        .from('customer_payments')
        .insert({
          customer_id: customerId,
          payment_number: paymentNumber,
          amount,
          payment_date: paymentDate,
          payment_method: paymentMethod,
          notes: notes?.trim() || null,
          created_at: paymentDate,
        })
        .select()
        .single();

      if (payErr) throw payErr;
      if (!payment) throw new Error('Failed to record payment');
      NetworkMonitor.reportNetworkSuccess();

      const newBalance = Math.max(0, customer.outstanding_balance - amount);
      const { data: updatedCustomer, error: updateErr } = await supabase
        .from('customers')
        .update({
          total_paid_amount: customer.total_paid_amount + amount,
          outstanding_balance: newBalance,
          last_transaction_date: paymentDate,
          updated_at: paymentDate,
        })
        .eq('id', customerId)
        .select()
        .single();

      if (updateErr) {
        console.error('[Supabase] Error updating customer payment totals:', updateErr);
      } else if (updatedCustomer) {
        await upsertCachedCustomer(updatedCustomer as Customer);
      }

      return {
        payment: payment as CustomerPayment,
        customer: (updatedCustomer as Customer) || customer,
      };
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return executeOffline();
      }
      throw err;
    }
  },

  async getCustomerTransactions(
    arg1: any,
    arg2?: number,
  ): Promise<CreditTransaction[]> {
    const customerId = typeof arg1 === 'number' ? arg1 : arg2!;

    if (customerId < 0 || !NetworkMonitor.isOnline()) {
      return OfflineStore.getCachedCustomerTransactions(customerId);
    }

    try {
      const { data: txs, error } = await supabase
        .from('credit_transactions')
        .select('*')
        .eq('customer_id', customerId)
        .order('transaction_date', { ascending: false });

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const transactions = (txs as CreditTransaction[]) || [];
      for (const tx of transactions) {
        const { data: items } = await supabase
          .from('credit_transaction_items')
          .select('*')
          .eq('credit_transaction_id', tx.id)
          .order('id', { ascending: true });

        tx.items = (items as CreditTransactionItem[]) || [];
      }

      await OfflineStore.setCachedCustomerTransactions(customerId, transactions);
      return transactions;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return OfflineStore.getCachedCustomerTransactions(customerId);
      }
      console.error('[Supabase] Error getting customer transactions:', err);
      throw err;
    }
  },

  async getCustomerPayments(
    arg1: any,
    arg2?: number,
  ): Promise<CustomerPayment[]> {
    const customerId = typeof arg1 === 'number' ? arg1 : arg2!;

    if (customerId < 0 || !NetworkMonitor.isOnline()) {
      return OfflineStore.getCachedCustomerPayments(customerId);
    }

    try {
      const { data, error } = await supabase
        .from('customer_payments')
        .select('*')
        .eq('customer_id', customerId)
        .order('payment_date', { ascending: false });

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const payments = (data as CustomerPayment[]) || [];
      await OfflineStore.setCachedCustomerPayments(customerId, payments);
      return payments;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return OfflineStore.getCachedCustomerPayments(customerId);
      }
      console.error('[Supabase] Error getting customer payments:', err);
      throw err;
    }
  },
};

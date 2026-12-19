import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  type Customer,
  type CustomerPayment,
  type CreditTransaction,
  type DashboardSummary,
  type Product,
  type StockMovementWithProduct,
  type Wallet,
  type WalletTransactionWithWallet,
} from '@/types/database';

const KEYS = {
  queue: '@sari_pos/offline_queue',
  products: '@sari_pos/cache_products',
  stockMovements: '@sari_pos/cache_stock_movements',
  wallets: '@sari_pos/cache_wallets',
  walletTransactions: '@sari_pos/cache_wallet_transactions',
  customers: '@sari_pos/cache_customers',
  customerTxsPrefix: '@sari_pos/cache_customer_txs_',
  customerPaymentsPrefix: '@sari_pos/cache_customer_payments_',
  dashboardPrefix: '@sari_pos/cache_dashboard_',
  analyticsPrefix: '@sari_pos/cache_analytics_',
  lastSyncedAt: '@sari_pos/last_synced_at',
} as const;

export type OfflineActionType =
  | 'POS_SALE'
  | 'PRODUCT_CREATE'
  | 'PRODUCT_UPDATE'
  | 'PRODUCT_ADJUST_STOCK'
  | 'PRODUCT_ARCHIVE'
  | 'WALLET_CREATE'
  | 'WALLET_UPDATE'
  | 'WALLET_ADJUST'
  | 'WALLET_ARCHIVE'
  | 'UTANG_CREATE_TX'
  | 'UTANG_PAYMENT';

export interface OfflineAction {
  id: string;
  type: OfflineActionType;
  label: string;
  detail?: string;
  createdAt: string;
  payload: any;
  lastError?: string | null;
}

export type OfflineEventType = 'queue' | 'cache' | 'synced';
type OfflineEventListener = (event: OfflineEventType) => void;

const listeners = new Set<OfflineEventListener>();
let tempIdSeq = 0;

function isSSR(): boolean {
  return Platform.OS === 'web' && typeof window === 'undefined';
}

async function getJson<T>(key: string, fallback: T): Promise<T> {
  if (isSSR()) return fallback;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function setJson(key: string, value: unknown): Promise<void> {
  if (isSSR()) return;
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`[OfflineStore] Failed to persist ${key}:`, err);
  }
}

export function generateTempId(): number {
  tempIdSeq = (tempIdSeq + 1) % 1000;
  return -(Date.now() * 1000 + tempIdSeq);
}

export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof TypeError) {
    const msg = err.message.toLowerCase();
    if (
      msg.includes('fetch') ||
      msg.includes('network') ||
      msg.includes('load failed') ||
      msg.includes('internet')
    ) {
      return true;
    }
  }
  const obj = err as { name?: string; message?: string; code?: string };
  const name = (obj.name || '').toLowerCase();
  const msg = (obj.message || String(err) || '').toLowerCase();
  const code = (obj.code || '').toLowerCase();

  if (name === 'aborterror' || code === 'econnaborted' || code === 'enotfound') {
    return true;
  }

  return (
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('fetch failed') ||
    msg.includes('network error') ||
    msg.includes('offline') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('err_name_not_resolved') ||
    msg.includes('no internet')
  );
}

export function subscribeOfflineEvents(listener: OfflineEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitOfflineEvent(event: OfflineEventType): void {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {}
  });
}

export const OfflineStore = {
  // Queue
  async getQueue(): Promise<OfflineAction[]> {
    return getJson<OfflineAction[]>(KEYS.queue, []);
  },

  async enqueueAction(
    action: Omit<OfflineAction, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  ): Promise<OfflineAction> {
    const queue = await this.getQueue();
    const entry: OfflineAction = {
      id: action.id || `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: action.type,
      label: action.label,
      detail: action.detail,
      createdAt: action.createdAt || new Date().toISOString(),
      payload: action.payload,
      lastError: action.lastError ?? null,
    };
    queue.push(entry);
    await setJson(KEYS.queue, queue);
    emitOfflineEvent('queue');
    return entry;
  },

  async removeAction(id: string): Promise<void> {
    const queue = await this.getQueue();
    const next = queue.filter((a) => a.id !== id);
    await setJson(KEYS.queue, next);
    emitOfflineEvent('queue');
  },

  async updateActionError(id: string, errorMessage: string | null): Promise<void> {
    const queue = await this.getQueue();
    const next = queue.map((a) => (a.id === id ? { ...a, lastError: errorMessage } : a));
    await setJson(KEYS.queue, next);
    emitOfflineEvent('queue');
  },

  async replaceQueue(queue: OfflineAction[]): Promise<void> {
    await setJson(KEYS.queue, queue);
    emitOfflineEvent('queue');
  },

  async clearQueue(): Promise<void> {
    await setJson(KEYS.queue, []);
    emitOfflineEvent('queue');
  },

  // Metadata
  async getLastSyncedAt(): Promise<string | null> {
    return getJson<string | null>(KEYS.lastSyncedAt, null);
  },

  async setLastSyncedAt(iso: string): Promise<void> {
    await setJson(KEYS.lastSyncedAt, iso);
  },

  // Products
  async getCachedProducts(): Promise<Product[]> {
    return getJson<Product[]>(KEYS.products, []);
  },

  async setCachedProducts(products: Product[]): Promise<void> {
    await setJson(KEYS.products, products);
  },

  // Stock Movements
  async getCachedStockMovements(): Promise<StockMovementWithProduct[]> {
    return getJson<StockMovementWithProduct[]>(KEYS.stockMovements, []);
  },

  async setCachedStockMovements(movements: StockMovementWithProduct[]): Promise<void> {
    await setJson(KEYS.stockMovements, movements.slice(0, 500));
  },

  // Wallets
  async getCachedWallets(): Promise<Wallet[]> {
    return getJson<Wallet[]>(KEYS.wallets, []);
  },

  async setCachedWallets(wallets: Wallet[]): Promise<void> {
    await setJson(KEYS.wallets, wallets);
  },

  // Wallet Transactions
  async getCachedWalletTransactions(): Promise<WalletTransactionWithWallet[]> {
    return getJson<WalletTransactionWithWallet[]>(KEYS.walletTransactions, []);
  },

  async setCachedWalletTransactions(txs: WalletTransactionWithWallet[]): Promise<void> {
    await setJson(KEYS.walletTransactions, txs.slice(0, 500));
  },

  // Customers (Utang)
  async getCachedCustomers(): Promise<Customer[]> {
    return getJson<Customer[]>(KEYS.customers, []);
  },

  async setCachedCustomers(customers: Customer[]): Promise<void> {
    await setJson(KEYS.customers, customers);
  },

  async getCachedCustomerTransactions(customerId: number): Promise<CreditTransaction[]> {
    return getJson<CreditTransaction[]>(`${KEYS.customerTxsPrefix}${customerId}`, []);
  },

  async setCachedCustomerTransactions(
    customerId: number,
    txs: CreditTransaction[],
  ): Promise<void> {
    await setJson(`${KEYS.customerTxsPrefix}${customerId}`, txs);
  },

  async getCachedCustomerPayments(customerId: number): Promise<CustomerPayment[]> {
    return getJson<CustomerPayment[]>(`${KEYS.customerPaymentsPrefix}${customerId}`, []);
  },

  async setCachedCustomerPayments(
    customerId: number,
    payments: CustomerPayment[],
  ): Promise<void> {
    await setJson(`${KEYS.customerPaymentsPrefix}${customerId}`, payments);
  },

  // Dashboard & Analytics
  async getCachedDashboard(period: string): Promise<DashboardSummary | null> {
    return getJson<DashboardSummary | null>(`${KEYS.dashboardPrefix}${period}`, null);
  },

  async setCachedDashboard(period: string, summary: DashboardSummary): Promise<void> {
    await setJson(`${KEYS.dashboardPrefix}${period}`, summary);
  },

  async getCachedAnalytics<T>(key: string): Promise<T | null> {
    return getJson<T | null>(`${KEYS.analyticsPrefix}${key}`, null);
  },

  async setCachedAnalytics<T>(key: string, summary: T): Promise<void> {
    await setJson(`${KEYS.analyticsPrefix}${key}`, summary);
  },
};

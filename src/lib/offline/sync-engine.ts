import { CustomerRepository } from '@/database/repositories/customer-repository';
import { ProductRepository } from '@/database/repositories/product-repository';
import { SaleRepository } from '@/database/repositories/sale-repository';
import { StockMovementRepository } from '@/database/repositories/stock-movement-repository';
import { WalletRepository } from '@/database/repositories/wallet-repository';
import { NetworkMonitor } from '@/lib/offline/network-monitor';
import {
  OfflineStore,
  emitOfflineEvent,
  isNetworkError,
  type OfflineAction,
} from '@/lib/offline/offline-store';

export interface SyncProgress {
  current: number;
  total: number;
  label: string;
}

export interface SyncResult {
  syncedCount: number;
  failedCount: number;
  stoppedOffline: boolean;
}

let isSyncingNow = false;

export async function warmOfflineCaches(): Promise<void> {
  if (!NetworkMonitor.isOnline()) return;
  try {
    await Promise.allSettled([
      ProductRepository.getAll({ status: 'all' }),
      WalletRepository.getWallets(),
      WalletRepository.getTransactions(),
      StockMovementRepository.getAll(),
      CustomerRepository.getAll(),
    ]);
  } catch (err) {
    console.warn('[SyncEngine] Error warming offline caches:', err);
  }
}

export async function syncPendingActions(
  onProgress?: (progress: SyncProgress) => void,
): Promise<SyncResult> {
  if (isSyncingNow) {
    return { syncedCount: 0, failedCount: 0, stoppedOffline: false };
  }
  isSyncingNow = true;

  const productIdMap = new Map<number, number>();
  const walletIdMap = new Map<number, number>();
  const customerIdMap = new Map<number, number>();

  let syncedCount = 0;
  let failedCount = 0;
  let stoppedOffline = false;

  const resolveProductId = (id: number) => productIdMap.get(id) ?? id;
  const resolveWalletId = (id: number) => walletIdMap.get(id) ?? id;
  const resolveCustomerId = (id: number) => customerIdMap.get(id) ?? id;

  try {
    const queue = await OfflineStore.getQueue();
    const total = queue.length;

    for (let i = 0; i < queue.length; i++) {
      const action: OfflineAction = queue[i];
      onProgress?.({ current: i + 1, total, label: action.label });

      try {
        switch (action.type) {
          case 'PRODUCT_CREATE': {
            const { tempId, input } = action.payload;
            const created = await ProductRepository.create(input, undefined, {
              bypassOffline: true,
            });
            if (typeof tempId === 'number' && tempId < 0) {
              productIdMap.set(tempId, created.id);
            }
            break;
          }
          case 'PRODUCT_UPDATE': {
            const { id, input } = action.payload;
            await ProductRepository.update(resolveProductId(id), input, undefined, {
              bypassOffline: true,
            });
            break;
          }
          case 'PRODUCT_ADJUST_STOCK': {
            const { id, input } = action.payload;
            await ProductRepository.adjustStock(resolveProductId(id), input, undefined, {
              bypassOffline: true,
            });
            break;
          }
          case 'PRODUCT_ARCHIVE': {
            const { id, hardDelete } = action.payload;
            await ProductRepository.delete(resolveProductId(id), hardDelete, undefined, {
              bypassOffline: true,
            });
            break;
          }
          case 'WALLET_CREATE': {
            const { tempId, input } = action.payload;
            const created = await WalletRepository.createWallet(input, {
              bypassOffline: true,
            });
            if (typeof tempId === 'number' && tempId < 0) {
              walletIdMap.set(tempId, created.id);
            }
            break;
          }
          case 'WALLET_UPDATE': {
            const { id, input } = action.payload;
            await WalletRepository.updateWallet(resolveWalletId(id), input, {
              bypassOffline: true,
            });
            break;
          }
          case 'WALLET_ADJUST': {
            const { input } = action.payload;
            await WalletRepository.adjustBalance(
              { ...input, walletId: resolveWalletId(input.walletId) },
              { bypassOffline: true },
            );
            break;
          }
          case 'WALLET_ARCHIVE': {
            const { id } = action.payload;
            await WalletRepository.archiveWallet(resolveWalletId(id), {
              bypassOffline: true,
            });
            break;
          }
          case 'POS_SALE': {
            const { input } = action.payload;
            const resolvedItems = (input.items || []).map((it: any) => ({
              ...it,
              productId: resolveProductId(it.productId),
            }));
            await SaleRepository.createSale(
              { ...input, items: resolvedItems },
              undefined,
              { bypassOffline: true },
            );
            break;
          }
          case 'UTANG_CREATE_TX': {
            const {
              tempCustomerId,
              customerName,
              customerPhone,
              customerNotes,
              input,
            } = action.payload;
            let resolvedCustomerId = resolveCustomerId(input.customerId);
            if (resolvedCustomerId < 0 && customerName) {
              const cust = await CustomerRepository.createOrGet(
                customerName,
                customerPhone || undefined,
                customerNotes || undefined,
                undefined,
                { bypassOffline: true },
              );
              resolvedCustomerId = cust.id;
              if (typeof tempCustomerId === 'number' && tempCustomerId < 0) {
                customerIdMap.set(tempCustomerId, cust.id);
              }
            }
            const resolvedItems = (input.items || []).map((it: any) => ({
              ...it,
              productId: resolveProductId(it.productId),
            }));
            await CustomerRepository.recordCreditTransaction(
              { ...input, customerId: resolvedCustomerId, items: resolvedItems },
              undefined,
              { bypassOffline: true },
            );
            break;
          }
          case 'UTANG_PAYMENT': {
            const { input } = action.payload;
            await CustomerRepository.recordPayment(
              { ...input, customerId: resolveCustomerId(input.customerId) },
              undefined,
              { bypassOffline: true },
            );
            break;
          }
        }

        await OfflineStore.removeAction(action.id);
        syncedCount++;
      } catch (err) {
        if (isNetworkError(err)) {
          NetworkMonitor.reportNetworkFailure();
          stoppedOffline = true;
          break;
        }
        const message = err instanceof Error ? err.message : 'Failed to sync action';
        await OfflineStore.updateActionError(action.id, message);
        failedCount++;
      }
    }

    if (!stoppedOffline) {
      await OfflineStore.setLastSyncedAt(new Date().toISOString());
      await warmOfflineCaches();
      emitOfflineEvent('synced');
    }
  } finally {
    isSyncingNow = false;
  }

  return { syncedCount, failedCount, stoppedOffline };
}

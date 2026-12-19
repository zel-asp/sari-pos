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
  type Wallet,
  type WalletType,
  type WalletTransaction,
  type WalletTransactionType,
  type WalletTransactionWithWallet,
} from '@/types/database';

export interface CreateWalletInput {
  name: string;
  walletType: WalletType;
  initialBalanceCentavos?: number;
  cardColor?: string;
  imageUrl?: string | null;
  pendingImage?: UploadWalletImageInput | null;
  setAsDefault?: boolean;
}

export interface UpdateWalletInput {
  name?: string;
  walletType?: WalletType;
  newBalanceCentavos?: number;
  editReason?: string;
  cardColor?: string;
  imageUrl?: string | null;
  pendingImage?: UploadWalletImageInput | null;
  setAsDefault?: boolean;
}

export interface UploadWalletImageInput {
  uri: string;
  base64?: string | null;
  mimeType?: string;
}

export interface AdjustWalletBalanceInput {
  walletId: number;
  type: 'add' | 'deduct';
  amountCentavos: number;
  reason: string;
}

export interface WalletTransactionFilter {
  walletId?: number | null;
  direction?: 'all' | 'in' | 'out';
  transactionType?: 'all' | WalletTransactionType;
  datePeriod?: 'all' | 'today' | 'week' | 'month';
  search?: string;
}

export interface WalletTransactionStats {
  totalCount: number;
  totalIn: number;
  totalOut: number;
  netAmount: number;
}

export interface WalletRepoOptions {
  bypassOffline?: boolean;
}

const WALLETS_BUCKET = 'wallets';

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s/g, '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) {
    lookup[chars.charCodeAt(i)] = i;
  }

  const len = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = (len * 3) / 4 - padding;
  const bytes = new Uint8Array(byteLength);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const c1 = lookup[clean.charCodeAt(i)];
    const c2 = lookup[clean.charCodeAt(i + 1)];
    const c3 = lookup[clean.charCodeAt(i + 2)];
    const c4 = lookup[clean.charCodeAt(i + 3)];

    bytes[p++] = (c1 << 2) | (c2 >> 4);
    if (p < byteLength) bytes[p++] = ((c2 & 15) << 4) | (c3 >> 2);
    if (p < byteLength) bytes[p++] = ((c3 & 3) << 6) | (c4 & 63);
  }

  return bytes;
}

function extractWalletStoragePath(publicUrl: string): string | null {
  try {
    const marker = `/storage/v1/object/public/${WALLETS_BUCKET}/`;
    const idx = publicUrl.indexOf(marker);
    if (idx === -1) return null;
    const rawPath = publicUrl.slice(idx + marker.length).split('?')[0];
    return decodeURIComponent(rawPath) || null;
  } catch {
    return null;
  }
}

function normalizeWallet(row: any): Wallet {
  return {
    ...row,
    balance: Number(row.balance) || 0,
    card_color: row.card_color || '#FFFFFF',
    image_url: row.image_url || null,
    is_default: Number(row.is_default) || 0,
    is_active: Number(row.is_active) || 0,
  };
}

function normalizeTransaction(row: any): WalletTransactionWithWallet {
  const walletRaw = Array.isArray(row.wallet) ? row.wallet[0] || null : row.wallet || null;
  return {
    ...row,
    amount: Number(row.amount) || 0,
    previous_balance: Number(row.previous_balance) || 0,
    new_balance: Number(row.new_balance) || 0,
    wallet: walletRaw
      ? {
          id: walletRaw.id,
          name: walletRaw.name,
          wallet_type: walletRaw.wallet_type,
        }
      : null,
  };
}

function sortWallets(list: Wallet[]): Wallet[] {
  return [...list]
    .filter((w) => Number(w.is_active) !== 0)
    .sort((a, b) => {
      if (b.is_default !== a.is_default) return b.is_default - a.is_default;
      return a.id - b.id;
    });
}

function getPeriodStartIso(datePeriod?: 'all' | 'today' | 'week' | 'month'): string {
  if (!datePeriod || datePeriod === 'all') return '';
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const formatDate = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (datePeriod === 'today') return `${formatDate(now)}T00:00:00.000Z`;
  if (datePeriod === 'week') {
    const d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return `${formatDate(d)}T00:00:00.000Z`;
  }
  const d = new Date(now.getFullYear(), now.getMonth(), 1);
  return `${formatDate(d)}T00:00:00.000Z`;
}

function applyTransactionFilter(
  list: WalletTransactionWithWallet[],
  filter: WalletTransactionFilter = {},
): WalletTransactionWithWallet[] {
  let results = [...list];

  if (filter.walletId) {
    results = results.filter((tx) => tx.wallet_id === filter.walletId);
  }
  if (filter.direction === 'in') {
    results = results.filter((tx) => Number(tx.amount) > 0);
  } else if (filter.direction === 'out') {
    results = results.filter((tx) => Number(tx.amount) < 0);
  }
  if (filter.transactionType && filter.transactionType !== 'all') {
    results = results.filter((tx) => tx.transaction_type === filter.transactionType);
  }

  const startStr = getPeriodStartIso(filter.datePeriod);
  if (startStr) {
    const startMs = new Date(startStr).getTime();
    results = results.filter((tx) => new Date(tx.created_at).getTime() >= startMs);
  }

  if (filter.search && filter.search.trim()) {
    const q = filter.search.trim().toLowerCase();
    results = results.filter((tx) => {
      const reason = tx.reason?.toLowerCase() || '';
      const walletName = tx.wallet?.name?.toLowerCase() || '';
      const refId = tx.reference_id?.toLowerCase() || '';
      return reason.includes(q) || walletName.includes(q) || refId.includes(q);
    });
  }

  results.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  return results;
}

async function upsertCachedWallet(wallet: Wallet): Promise<void> {
  const cached = await OfflineStore.getCachedWallets();
  const idx = cached.findIndex((w) => w.id === wallet.id);
  if (idx >= 0) cached[idx] = wallet;
  else cached.push(wallet);
  await OfflineStore.setCachedWallets(cached);
}

async function prependCachedTransaction(tx: WalletTransactionWithWallet): Promise<void> {
  const cached = await OfflineStore.getCachedWalletTransactions();
  cached.unshift(tx);
  await OfflineStore.setCachedWalletTransactions(cached);
}

export function isMissingWalletTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  if (e.code === '42P01' || e.code === 'PGRST205') return true;
  const msg = (e.message || '').toLowerCase();
  return (
    msg.includes('could not find the table') ||
    (msg.includes('wallets') && msg.includes('does not exist')) ||
    (msg.includes('wallet_transactions') && msg.includes('does not exist'))
  );
}

export const WalletRepository = {
  async uploadWalletImage(input: UploadWalletImageInput): Promise<string> {
    const mime = input.mimeType || 'image/jpeg';
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
    const filePath = `wallet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    let body: Uint8Array | ArrayBuffer;
    if (input.base64) {
      body = decodeBase64ToUint8Array(input.base64);
    } else {
      const response = await fetch(input.uri);
      body = await response.arrayBuffer();
    }

    const { error: uploadError } = await supabase.storage
      .from(WALLETS_BUCKET)
      .upload(filePath, body, {
        contentType: mime,
        upsert: false,
      });

    if (uploadError) {
      throw uploadError;
    }

    const { data } = supabase.storage.from(WALLETS_BUCKET).getPublicUrl(filePath);
    return data.publicUrl;
  },

  async deleteWalletImageByUrl(publicUrl: string | null | undefined): Promise<void> {
    if (!publicUrl) return;
    const storagePath = extractWalletStoragePath(publicUrl);
    if (!storagePath) return;
    try {
      const { error } = await supabase.storage.from(WALLETS_BUCKET).remove([storagePath]);
      if (error) {
        console.warn('[WalletRepository] Failed to delete old wallet image:', error.message);
      }
    } catch (err) {
      console.warn('[WalletRepository] Error deleting old wallet image:', err);
    }
  },

  async getWallets(): Promise<Wallet[]> {
    const readLocal = async () => sortWallets(await OfflineStore.getCachedWallets());

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      const { data, error } = await supabase
        .from('wallets')
        .select('*')
        .eq('is_active', 1)
        .order('is_default', { ascending: false })
        .order('id', { ascending: true });

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const wallets = (data || []).map(normalizeWallet);
      await OfflineStore.setCachedWallets(wallets);
      return wallets;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      throw err;
    }
  },

  async createWallet(
    input: CreateWalletInput,
    options?: WalletRepoOptions,
  ): Promise<Wallet> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Wallet name is required.');
    }

    const now = new Date().toISOString();
    const initialBalance = Math.round(input.initialBalanceCentavos || 0);

    const createOffline = async (): Promise<Wallet> => {
      const tempId = generateTempId();
      const existing = sortWallets(await OfflineStore.getCachedWallets());
      const shouldBeDefault = existing.length === 0 ? true : Boolean(input.setAsDefault);

      const updatedList = existing.map((w) =>
        shouldBeDefault ? { ...w, is_default: 0, updated_at: now } : w,
      );

      const tempWallet: Wallet = {
        id: tempId,
        name: trimmedName,
        wallet_type: input.walletType,
        balance: initialBalance,
        card_color: input.cardColor || '#FFFFFF',
        image_url: input.pendingImage?.uri ?? input.imageUrl ?? null,
        is_default: shouldBeDefault ? 1 : 0,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };
      updatedList.push(tempWallet);
      await OfflineStore.setCachedWallets(updatedList);

      if (initialBalance !== 0) {
        await prependCachedTransaction({
          id: generateTempId(),
          wallet_id: tempId,
          transaction_type: 'initial',
          amount: initialBalance,
          previous_balance: 0,
          new_balance: initialBalance,
          reason: 'Initial wallet balance',
          reference_type: 'manual',
          reference_id: null,
          created_at: now,
          wallet: {
            id: tempId,
            name: tempWallet.name,
            wallet_type: tempWallet.wallet_type,
          },
        });
      }

      await OfflineStore.enqueueAction({
        type: 'WALLET_CREATE',
        label: 'Create Wallet',
        detail: `${tempWallet.name} (${formatPHP(initialBalance)})`,
        payload: {
          tempId,
          input: {
            name: trimmedName,
            walletType: input.walletType,
            initialBalanceCentavos: initialBalance,
            cardColor: input.cardColor || '#FFFFFF',
            imageUrl: input.imageUrl ?? null,
            pendingImage: input.pendingImage ?? null,
            setAsDefault: shouldBeDefault,
          },
        },
      });
      emitOfflineEvent('cache');
      return tempWallet;
    };

    if (!options?.bypassOffline && !NetworkMonitor.isOnline()) {
      return createOffline();
    }

    try {
      let finalImageUrl: string | null = input.imageUrl ?? null;
      if (input.pendingImage) {
        finalImageUrl = await this.uploadWalletImage(input.pendingImage);
      }

      const existing = await this.getWallets();
      const shouldBeDefault = existing.length === 0 ? true : Boolean(input.setAsDefault);

      if (shouldBeDefault && existing.length > 0) {
        await supabase
          .from('wallets')
          .update({ is_default: 0, updated_at: now })
          .eq('is_active', 1);
      }

      const { data, error } = await supabase
        .from('wallets')
        .insert({
          name: trimmedName,
          wallet_type: input.walletType,
          balance: initialBalance,
          card_color: input.cardColor || '#FFFFFF',
          image_url: finalImageUrl,
          is_default: shouldBeDefault ? 1 : 0,
          is_active: 1,
          created_at: now,
          updated_at: now,
        })
        .select()
        .single();

      if (error) throw error;
      if (!data) throw new Error('Failed to create wallet.');
      NetworkMonitor.reportNetworkSuccess();

      const wallet = normalizeWallet(data);

      if (initialBalance !== 0) {
        const { error: txErr } = await supabase.from('wallet_transactions').insert({
          wallet_id: wallet.id,
          transaction_type: 'initial',
          amount: initialBalance,
          previous_balance: 0,
          new_balance: initialBalance,
          reason: 'Initial wallet balance',
          reference_type: 'manual',
          reference_id: null,
          created_at: now,
        });
        if (txErr) {
          console.warn('[WalletRepository] Failed to log initial balance:', txErr.message);
        }
      }

      await upsertCachedWallet(wallet);
      return wallet;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return createOffline();
      }
      throw err;
    }
  },

  async updateWallet(
    id: number,
    input: UpdateWalletInput,
    options?: WalletRepoOptions,
  ): Promise<Wallet> {
    const now = new Date().toISOString();

    const updateOffline = async (): Promise<Wallet> => {
      const cached = await OfflineStore.getCachedWallets();
      const idx = cached.findIndex((w) => w.id === id);
      if (idx === -1) {
        throw new Error('Wallet not found in local cache.');
      }
      const current = cached[idx];
      const nextName = input.name !== undefined ? input.name.trim() : current.name;
      if (!nextName) throw new Error('Wallet name cannot be empty.');
      const nextType = input.walletType ?? current.wallet_type;
      const nextColor = input.cardColor ?? current.card_color;
      const nextImageUrl = input.pendingImage
        ? input.pendingImage.uri
        : input.imageUrl !== undefined
          ? input.imageUrl
          : current.image_url;
      const nextBalance =
        input.newBalanceCentavos !== undefined
          ? Math.round(input.newBalanceCentavos)
          : current.balance;
      const nextDefault =
        input.setAsDefault !== undefined ? (input.setAsDefault ? 1 : 0) : current.is_default;

      const updatedWallets = cached.map((w) => {
        if (w.id === id) {
          return {
            ...w,
            name: nextName,
            wallet_type: nextType,
            card_color: nextColor,
            image_url: nextImageUrl,
            balance: nextBalance,
            is_default: nextDefault,
            updated_at: now,
          };
        }
        if (nextDefault === 1) {
          return { ...w, is_default: 0, updated_at: now };
        }
        return w;
      });
      await OfflineStore.setCachedWallets(updatedWallets);

      const updated = updatedWallets.find((w) => w.id === id)!;

      if (nextBalance !== current.balance) {
        await prependCachedTransaction({
          id: generateTempId(),
          wallet_id: id,
          transaction_type: 'edit',
          amount: nextBalance - current.balance,
          previous_balance: current.balance,
          new_balance: nextBalance,
          reason: input.editReason?.trim() || 'Manual balance edit',
          reference_type: 'wallet_edit',
          reference_id: null,
          created_at: now,
          wallet: {
            id: updated.id,
            name: updated.name,
            wallet_type: updated.wallet_type,
          },
        });
      }

      await OfflineStore.enqueueAction({
        type: 'WALLET_UPDATE',
        label: 'Edit Wallet',
        detail: `${updated.name}`,
        payload: { id, input },
      });
      emitOfflineEvent('cache');
      return updated;
    };

    if (!options?.bypassOffline && (id < 0 || !NetworkMonitor.isOnline())) {
      return updateOffline();
    }

    try {
      const { data: currentRaw, error: fetchErr } = await supabase
        .from('wallets')
        .select('*')
        .eq('id', id)
        .single();

      if (fetchErr) throw fetchErr;
      if (!currentRaw) throw new Error('Wallet not found.');

      const current = normalizeWallet(currentRaw);
      const nextName = input.name !== undefined ? input.name.trim() : current.name;
      if (!nextName) {
        throw new Error('Wallet name cannot be empty.');
      }

      let nextImageUrl =
        input.imageUrl !== undefined ? input.imageUrl : current.image_url;
      if (input.pendingImage) {
        nextImageUrl = await this.uploadWalletImage(input.pendingImage);
      }

      const nextType = input.walletType ?? current.wallet_type;
      const nextColor = input.cardColor ?? current.card_color;
      const nextBalance =
        input.newBalanceCentavos !== undefined
          ? Math.round(input.newBalanceCentavos)
          : current.balance;
      const nextDefault =
        input.setAsDefault !== undefined ? (input.setAsDefault ? 1 : 0) : current.is_default;

      if (nextDefault === 1 && current.is_default !== 1) {
        await supabase
          .from('wallets')
          .update({ is_default: 0, updated_at: now })
          .eq('is_active', 1)
          .neq('id', id);
      }

      const { data: updatedRaw, error: updateErr } = await supabase
        .from('wallets')
        .update({
          name: nextName,
          wallet_type: nextType,
          balance: nextBalance,
          card_color: nextColor,
          image_url: nextImageUrl,
          is_default: nextDefault,
          updated_at: now,
        })
        .eq('id', id)
        .select()
        .single();

      if (updateErr) throw updateErr;
      if (!updatedRaw) throw new Error('Failed to update wallet.');
      NetworkMonitor.reportNetworkSuccess();

      if (current.image_url && nextImageUrl !== current.image_url) {
        await this.deleteWalletImageByUrl(current.image_url);
      }

      if (nextBalance !== current.balance) {
        const delta = nextBalance - current.balance;
        const reason = input.editReason?.trim() || 'Manual balance edit';
        const { error: txErr } = await supabase.from('wallet_transactions').insert({
          wallet_id: id,
          transaction_type: 'edit',
          amount: delta,
          previous_balance: current.balance,
          new_balance: nextBalance,
          reason,
          reference_type: 'wallet_edit',
          reference_id: null,
          created_at: now,
        });
        if (txErr) {
          console.warn('[WalletRepository] Failed to log wallet edit:', txErr.message);
        }
      }

      const updated = normalizeWallet(updatedRaw);
      await upsertCachedWallet(updated);
      return updated;
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return updateOffline();
      }
      throw err;
    }
  },

  async adjustBalance(
    input: AdjustWalletBalanceInput,
    options?: WalletRepoOptions,
  ): Promise<{ wallet: Wallet; transaction: WalletTransaction }> {
    const amount = Math.round(input.amountCentavos);
    if (isNaN(amount) || amount <= 0) {
      throw new Error('Amount must be greater than ₱0.00.');
    }
    const reason = input.reason.trim();
    if (!reason) {
      throw new Error('Please enter a reason.');
    }

    const now = new Date().toISOString();

    const adjustOffline = async () => {
      const cached = await OfflineStore.getCachedWallets();
      const idx = cached.findIndex((w) => w.id === input.walletId);
      if (idx === -1) {
        throw new Error('Wallet not found in local cache.');
      }
      const current = cached[idx];
      const delta = input.type === 'add' ? amount : -amount;
      const newBalance = current.balance + delta;
      const updatedWallet: Wallet = {
        ...current,
        balance: newBalance,
        updated_at: now,
      };
      cached[idx] = updatedWallet;
      await OfflineStore.setCachedWallets(cached);

      const tempTx: WalletTransaction = {
        id: generateTempId(),
        wallet_id: input.walletId,
        transaction_type: input.type,
        amount: delta,
        previous_balance: current.balance,
        new_balance: newBalance,
        reason,
        reference_type: 'manual',
        reference_id: null,
        created_at: now,
      };

      await prependCachedTransaction({
        ...tempTx,
        wallet: {
          id: updatedWallet.id,
          name: updatedWallet.name,
          wallet_type: updatedWallet.wallet_type,
        },
      });

      await OfflineStore.enqueueAction({
        type: 'WALLET_ADJUST',
        label: input.type === 'add' ? 'Add Cash' : 'Deduct Cash',
        detail: `${updatedWallet.name} · ${input.type === 'add' ? '+' : '−'}${formatPHP(amount)} (${reason})`,
        payload: { input: { ...input, amountCentavos: amount, reason } },
      });
      emitOfflineEvent('cache');
      return { wallet: updatedWallet, transaction: tempTx };
    };

    if (!options?.bypassOffline && (input.walletId < 0 || !NetworkMonitor.isOnline())) {
      return adjustOffline();
    }

    try {
      const { data: currentRaw, error: fetchErr } = await supabase
        .from('wallets')
        .select('*')
        .eq('id', input.walletId)
        .single();

      if (fetchErr) throw fetchErr;
      if (!currentRaw) throw new Error('Wallet not found.');

      const current = normalizeWallet(currentRaw);
      const delta = input.type === 'add' ? amount : -amount;
      const newBalance = current.balance + delta;

      const { data: updatedRaw, error: updateErr } = await supabase
        .from('wallets')
        .update({
          balance: newBalance,
          updated_at: now,
        })
        .eq('id', input.walletId)
        .select()
        .single();

      if (updateErr) throw updateErr;
      if (!updatedRaw) throw new Error('Failed to update wallet balance.');

      const { data: txRaw, error: txErr } = await supabase
        .from('wallet_transactions')
        .insert({
          wallet_id: input.walletId,
          transaction_type: input.type,
          amount: delta,
          previous_balance: current.balance,
          new_balance: newBalance,
          reason,
          reference_type: 'manual',
          reference_id: null,
          created_at: now,
        })
        .select()
        .single();

      if (txErr) throw txErr;
      if (!txRaw) throw new Error('Failed to record wallet action.');
      NetworkMonitor.reportNetworkSuccess();

      const wallet = normalizeWallet(updatedRaw);
      await upsertCachedWallet(wallet);

      const transaction: WalletTransaction = {
        ...txRaw,
        amount: Number(txRaw.amount) || 0,
        previous_balance: Number(txRaw.previous_balance) || 0,
        new_balance: Number(txRaw.new_balance) || 0,
      };
      await prependCachedTransaction({
        ...transaction,
        wallet: {
          id: wallet.id,
          name: wallet.name,
          wallet_type: wallet.wallet_type,
        },
      });

      return { wallet, transaction };
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return adjustOffline();
      }
      throw err;
    }
  },

  async archiveWallet(id: number, options?: WalletRepoOptions): Promise<void> {
    const now = new Date().toISOString();

    const archiveOffline = async () => {
      const cached = await OfflineStore.getCachedWallets();
      const target = cached.find((w) => w.id === id);
      const remaining = cached.filter((w) => w.id !== id);
      if (target && Number(target.is_default) === 1 && remaining.length > 0) {
        remaining[0] = { ...remaining[0], is_default: 1, updated_at: now };
      }
      await OfflineStore.setCachedWallets(remaining);
      await OfflineStore.enqueueAction({
        type: 'WALLET_ARCHIVE',
        label: 'Delete Wallet',
        detail: target?.name || `Wallet #${id}`,
        payload: { id },
      });
      emitOfflineEvent('cache');
    };

    if (!options?.bypassOffline && (id < 0 || !NetworkMonitor.isOnline())) {
      await archiveOffline();
      return;
    }

    try {
      const { data: currentRaw } = await supabase
        .from('wallets')
        .select('is_default, image_url')
        .eq('id', id)
        .maybeSingle();

      const { error } = await supabase
        .from('wallets')
        .update({ is_active: 0, is_default: 0, image_url: null, updated_at: now })
        .eq('id', id);

      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      if (currentRaw?.image_url) {
        await this.deleteWalletImageByUrl(currentRaw.image_url);
      }

      if (currentRaw && Number(currentRaw.is_default) === 1) {
        const { data: nextWallet } = await supabase
          .from('wallets')
          .select('id')
          .eq('is_active', 1)
          .order('id', { ascending: true })
          .limit(1)
          .maybeSingle();

        if (nextWallet?.id) {
          await supabase
            .from('wallets')
            .update({ is_default: 1, updated_at: now })
            .eq('id', nextWallet.id);
        }
      }

      const cached = await OfflineStore.getCachedWallets();
      await OfflineStore.setCachedWallets(cached.filter((w) => w.id !== id));
    } catch (err) {
      if (!options?.bypassOffline && isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        await archiveOffline();
        return;
      }
      throw err;
    }
  },

  async applyLocalSaleIncome(input: {
    receiptNumber: string;
    totalAmountCentavos: number;
    itemsSummary: string;
    transactionDate?: string;
  }): Promise<void> {
    const amount = Math.round(input.totalAmountCentavos);
    if (amount <= 0) return;
    const now = input.transactionDate || new Date().toISOString();

    const cached = sortWallets(await OfflineStore.getCachedWallets());
    let target = cached[0];
    if (!target) {
      target = {
        id: generateTempId(),
        name: 'Store Cashier',
        wallet_type: 'store',
        balance: 0,
        card_color: '#FFFFFF',
        image_url: null,
        is_default: 1,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };
      cached.push(target);
    }

    const previousBalance = target.balance;
    const newBalance = previousBalance + amount;
    const updatedTarget: Wallet = {
      ...target,
      balance: newBalance,
      updated_at: now,
    };
    const nextWallets = cached.map((w) => (w.id === target.id ? updatedTarget : w));
    await OfflineStore.setCachedWallets(nextWallets);

    const reason = input.itemsSummary
      ? `POS Sale (${input.receiptNumber}) — ${input.itemsSummary}`
      : `POS Sale (${input.receiptNumber})`;

    await prependCachedTransaction({
      id: generateTempId(),
      wallet_id: target.id,
      transaction_type: 'sale',
      amount,
      previous_balance: previousBalance,
      new_balance: newBalance,
      reason,
      reference_type: 'sale',
      reference_id: input.receiptNumber,
      created_at: now,
      wallet: {
        id: updatedTarget.id,
        name: updatedTarget.name,
        wallet_type: updatedTarget.wallet_type,
      },
    });
  },

  async recordSaleIncome(input: {
    saleId: number;
    receiptNumber: string;
    totalAmountCentavos: number;
    itemsSummary: string;
    transactionDate?: string;
  }): Promise<void> {
    const amount = Math.round(input.totalAmountCentavos);
    if (amount <= 0) return;

    const now = input.transactionDate || new Date().toISOString();

    let { data: targetRaw, error: targetErr } = await supabase
      .from('wallets')
      .select('*')
      .eq('is_active', 1)
      .order('is_default', { ascending: false })
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (targetErr) {
      throw targetErr;
    }

    if (!targetRaw) {
      const { data: createdRaw, error: createErr } = await supabase
        .from('wallets')
        .insert({
          name: 'Store Cashier',
          wallet_type: 'store',
          balance: 0,
          card_color: '#FFFFFF',
          image_url: null,
          is_default: 1,
          is_active: 1,
          created_at: now,
          updated_at: now,
        })
        .select()
        .single();

      if (createErr || !createdRaw) {
        throw createErr || new Error('Failed to create default Store Cashier wallet.');
      }
      targetRaw = createdRaw;
    }

    const wallet = normalizeWallet(targetRaw);
    const newBalance = wallet.balance + amount;

    const { error: updateErr } = await supabase
      .from('wallets')
      .update({
        balance: newBalance,
        updated_at: now,
      })
      .eq('id', wallet.id);

    if (updateErr) {
      throw updateErr;
    }

    const reason = input.itemsSummary
      ? `POS Sale (${input.receiptNumber}) — ${input.itemsSummary}`
      : `POS Sale (${input.receiptNumber})`;

    const { error: txErr } = await supabase.from('wallet_transactions').insert({
      wallet_id: wallet.id,
      transaction_type: 'sale',
      amount,
      previous_balance: wallet.balance,
      new_balance: newBalance,
      reason,
      reference_type: 'sale',
      reference_id: input.receiptNumber,
      created_at: now,
    });

    if (txErr) {
      throw txErr;
    }

    await upsertCachedWallet({ ...wallet, balance: newBalance, updated_at: now });
  },

  async getTransactions(
    filter: WalletTransactionFilter = {},
  ): Promise<WalletTransactionWithWallet[]> {
    const readLocal = async () => {
      const cached = await OfflineStore.getCachedWalletTransactions();
      return applyTransactionFilter(cached, filter);
    };

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      let query = supabase
        .from('wallet_transactions')
        .select('*, wallet:wallets(id, name, wallet_type)')
        .order('created_at', { ascending: false });

      if (filter.walletId) {
        query = query.eq('wallet_id', filter.walletId);
      }
      if (filter.direction === 'in') {
        query = query.gt('amount', 0);
      } else if (filter.direction === 'out') {
        query = query.lt('amount', 0);
      }
      if (filter.transactionType && filter.transactionType !== 'all') {
        query = query.eq('transaction_type', filter.transactionType);
      }

      const startStr = getPeriodStartIso(filter.datePeriod);
      if (startStr) {
        query = query.gte('created_at', startStr);
      }

      const { data, error } = await query;
      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const results = (data || []).map(normalizeTransaction);

      const isUnfiltered =
        !filter.walletId &&
        (!filter.direction || filter.direction === 'all') &&
        (!filter.transactionType || filter.transactionType === 'all') &&
        (!filter.datePeriod || filter.datePeriod === 'all') &&
        !filter.search?.trim();

      if (isUnfiltered) {
        await OfflineStore.setCachedWalletTransactions(results);
      }

      if (filter.search && filter.search.trim()) {
        const q = filter.search.trim().toLowerCase();
        return results.filter((tx) => {
          const reason = tx.reason?.toLowerCase() || '';
          const walletName = tx.wallet?.name?.toLowerCase() || '';
          const refId = tx.reference_id?.toLowerCase() || '';
          return reason.includes(q) || walletName.includes(q) || refId.includes(q);
        });
      }

      return results;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      throw err;
    }
  },

  computeStats(transactions: WalletTransactionWithWallet[]): WalletTransactionStats {
    let totalIn = 0;
    let totalOut = 0;

    for (const tx of transactions) {
      const amt = Number(tx.amount) || 0;
      if (amt > 0) totalIn += amt;
      else if (amt < 0) totalOut += Math.abs(amt);
    }

    return {
      totalCount: transactions.length,
      totalIn,
      totalOut,
      netAmount: totalIn - totalOut,
    };
  },
};

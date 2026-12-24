import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { NetworkMonitor } from '@/lib/offline/network-monitor';

const STORAGE_KEY = 'sari_pos_store_settings_v1';
export const STORE_ASSETS_BUCKET = 'store-assets';

export interface StoreSettings {
  storeName: string;
  ownerName: string;
  storeLogoUrl: string | null;
  monthlySalesTarget: number; // in centavos
  defaultLowStockThreshold: number;
  defaultMarkupPercent: number;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'My Sari-Sari Store',
  ownerName: 'Store Owner',
  storeLogoUrl: null,
  monthlySalesTarget: 3000000, // ₱30,000.00
  defaultLowStockThreshold: 5,
  defaultMarkupPercent: 15,
};

export interface PendingLogoUpload {
  uri: string;
  base64?: string | null;
  mimeType?: string;
}

function rowsToSettings(
  rows: { key: string; value: string }[],
  base: StoreSettings,
): StoreSettings {
  const map = new Map<string, string>();
  for (const row of rows) {
    if (row?.key) map.set(row.key, row.value ?? '');
  }

  const parsedTarget = Number(map.get('monthly_sales_target'));
  const parsedThreshold = Number(map.get('low_stock_threshold'));
  const parsedMarkup = Number(map.get('default_markup_percent'));

  return {
    storeName: map.get('store_name')?.trim() || base.storeName,
    ownerName: map.has('owner_name') ? (map.get('owner_name') ?? '') : base.ownerName,
    storeLogoUrl: map.has('store_logo_url')
      ? map.get('store_logo_url')?.trim() || null
      : base.storeLogoUrl,
    monthlySalesTarget:
      !isNaN(parsedTarget) && parsedTarget > 0 ? parsedTarget : base.monthlySalesTarget,
    defaultLowStockThreshold:
      !isNaN(parsedThreshold) && parsedThreshold >= 0
        ? parsedThreshold
        : base.defaultLowStockThreshold,
    defaultMarkupPercent:
      !isNaN(parsedMarkup) && parsedMarkup >= 0 ? parsedMarkup : base.defaultMarkupPercent,
  };
}

function settingsToRows(settings: StoreSettings): { key: string; value: string; updated_at: string }[] {
  const now = new Date().toISOString();
  return [
    { key: 'store_name', value: settings.storeName.trim() || 'My Sari-Sari Store', updated_at: now },
    { key: 'owner_name', value: settings.ownerName.trim(), updated_at: now },
    { key: 'store_logo_url', value: settings.storeLogoUrl ?? '', updated_at: now },
    { key: 'monthly_sales_target', value: String(Math.round(settings.monthlySalesTarget)), updated_at: now },
    { key: 'low_stock_threshold', value: String(Math.max(0, Math.round(settings.defaultLowStockThreshold))), updated_at: now },
    { key: 'default_markup_percent', value: String(Math.max(0, settings.defaultMarkupPercent)), updated_at: now },
  ];
}

function extractStoragePath(publicUrl: string | null): string | null {
  if (!publicUrl) return null;
  const marker = `/object/public/${STORE_ASSETS_BUCKET}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return publicUrl.slice(idx + marker.length).split('?')[0];
}

function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const str = cleaned.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = str.endsWith('==') ? 2 : str.endsWith('=') ? 1 : 0;
  const outputLength = Math.floor((str.length * 3) / 4) - padding;
  const bytes = new Uint8Array(outputLength);
  let p = 0;
  for (let i = 0; i < str.length; i += 4) {
    const a = chars.indexOf(str[i]);
    const b = chars.indexOf(str[i + 1]);
    const c = chars.indexOf(str[i + 2]);
    const d = chars.indexOf(str[i + 3]);
    const triple = (a << 18) | (b << 12) | ((c < 0 ? 0 : c) << 6) | (d < 0 ? 0 : d);
    if (p < outputLength) bytes[p++] = (triple >> 16) & 255;
    if (p < outputLength) bytes[p++] = (triple >> 8) & 255;
    if (p < outputLength) bytes[p++] = triple & 255;
  }
  return bytes;
}

export const SettingsRepository = {
  async getCached(): Promise<StoreSettings> {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_STORE_SETTINGS;
      const parsed = JSON.parse(raw) as Partial<StoreSettings>;
      return { ...DEFAULT_STORE_SETTINGS, ...parsed };
    } catch {
      return DEFAULT_STORE_SETTINGS;
    }
  },

  async setCached(settings: StoreSettings): Promise<void> {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {}
  },

  async getAll(): Promise<StoreSettings> {
    const cached = await this.getCached();
    if (!NetworkMonitor.isOnline()) return cached;

    try {
      const { data, error } = await supabase
        .from('store_settings')
        .select('key, value');

      if (error || !data || data.length === 0) {
        return cached;
      }

      const merged = rowsToSettings(data, cached);
      await this.setCached(merged);
      return merged;
    } catch {
      return cached;
    }
  },

  async save(partial: Partial<StoreSettings>): Promise<{ settings: StoreSettings; synced: boolean }> {
    const current = await this.getCached();
    const next: StoreSettings = { ...current, ...partial };
    await this.setCached(next);

    if (!NetworkMonitor.isOnline()) {
      return { settings: next, synced: false };
    }

    try {
      const rows = settingsToRows(next);
      const { error } = await supabase
        .from('store_settings')
        .upsert(rows, { onConflict: 'key' });

      if (error) {
        console.warn('[SettingsRepository] Supabase upsert error:', error.message);
        return { settings: next, synced: false };
      }

      NetworkMonitor.reportNetworkSuccess();
      return { settings: next, synced: true };
    } catch {
      return { settings: next, synced: false };
    }
  },

  async deleteStoreLogo(publicUrl: string | null): Promise<void> {
    const path = extractStoragePath(publicUrl);
    if (!path || !NetworkMonitor.isOnline()) return;
    try {
      await supabase.storage.from(STORE_ASSETS_BUCKET).remove([path]);
    } catch {}
  },

  async uploadStoreLogo(
    image: PendingLogoUpload,
    previousUrl: string | null,
  ): Promise<string> {
    if (!NetworkMonitor.isOnline()) {
      throw new Error('You must be online to upload a store logo.');
    }

    const mime = image.mimeType || 'image/jpeg';
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
    const filePath = `logo-${Date.now()}.${ext}`;

    let body: Blob | Uint8Array;
    if (image.base64) {
      body = base64ToUint8Array(image.base64);
    } else if (Platform.OS === 'web') {
      const res = await fetch(image.uri);
      body = await res.blob();
    } else {
      const res = await fetch(image.uri);
      const buf = await res.arrayBuffer();
      body = new Uint8Array(buf);
    }

    const { error: uploadError } = await supabase.storage
      .from(STORE_ASSETS_BUCKET)
      .upload(filePath, body, {
        contentType: mime,
        upsert: true,
      });

    if (uploadError) {
      if (uploadError.message.toLowerCase().includes('bucket')) {
        throw new Error(
          `Supabase Storage bucket "${STORE_ASSETS_BUCKET}" not found. Create a public bucket named "${STORE_ASSETS_BUCKET}" in Supabase Storage.`,
        );
      }
      throw new Error(uploadError.message);
    }

    const { data: urlData } = supabase.storage
      .from(STORE_ASSETS_BUCKET)
      .getPublicUrl(filePath);

    if (previousUrl && previousUrl !== urlData.publicUrl) {
      void this.deleteStoreLogo(previousUrl);
    }

    return urlData.publicUrl;
  },
};

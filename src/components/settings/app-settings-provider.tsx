import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  LIGHT_COLORS,
  type ThemeColors,
} from '@/constants/design-system';
import {
  DEFAULT_STORE_SETTINGS,
  SettingsRepository,
  type PendingLogoUpload,
  type StoreSettings,
} from '@/database/repositories/settings-repository';
import { subscribeOfflineEvents } from '@/lib/offline/offline-store';

interface AppSettingsContextValue {
  settings: StoreSettings;
  colors: ThemeColors;
  loading: boolean;
  updateSettings: (
    partial: Partial<StoreSettings>,
  ) => Promise<{ settings: StoreSettings; synced: boolean }>;
  uploadLogo: (image: PendingLogoUpload) => Promise<string>;
  removeLogo: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);

export function useAppSettings(): AppSettingsContextValue {
  const ctx = useContext(AppSettingsContext);
  if (!ctx) {
    throw new Error('useAppSettings must be used within AppSettingsProvider');
  }
  return ctx;
}

export function AppSettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    SettingsRepository.getCached()
      .then((cached) => {
        if (active) setSettings(cached);
        return SettingsRepository.getAll();
      })
      .then((fresh) => {
        if (active) {
          setSettings(fresh);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    const unsubscribe = subscribeOfflineEvents((event) => {
      if (event === 'synced' && active) {
        SettingsRepository.getAll()
          .then((fresh) => {
            if (active) setSettings(fresh);
          })
          .catch(() => {});
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const refreshSettings = useCallback(async () => {
    const fresh = await SettingsRepository.getAll();
    setSettings(fresh);
  }, []);

  const updateSettings = useCallback(async (partial: Partial<StoreSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    const res = await SettingsRepository.save(partial);
    setSettings(res.settings);
    return res;
  }, []);

  const uploadLogo = useCallback(
    async (image: PendingLogoUpload) => {
      const publicUrl = await SettingsRepository.uploadStoreLogo(
        image,
        settings.storeLogoUrl,
      );
      await updateSettings({ storeLogoUrl: publicUrl });
      return publicUrl;
    },
    [settings.storeLogoUrl, updateSettings],
  );

  const removeLogo = useCallback(async () => {
    const prev = settings.storeLogoUrl;
    await updateSettings({ storeLogoUrl: null });
    if (prev) {
      await SettingsRepository.deleteStoreLogo(prev);
    }
  }, [settings.storeLogoUrl, updateSettings]);

  return (
    <AppSettingsContext.Provider
      value={{
        settings,
        colors: LIGHT_COLORS,
        loading,
        updateSettings,
        uploadLogo,
        removeLogo,
        refreshSettings,
      }}
    >
      {children}
    </AppSettingsContext.Provider>
  );
}

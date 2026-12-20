import { AppState, type AppStateStatus, Platform } from 'react-native';
import { supabaseAnonKey, supabaseUrl } from '@/lib/supabase';

type ConnectivityListener = (online: boolean) => void;

const ONLINE_PROBE_INTERVAL_MS = 15000;
const OFFLINE_PROBE_INTERVAL_MS = 5000;
const PROBE_TIMEOUT_MS = 7000;

let onlineState =
  Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.onLine : true;
let started = false;
let probeTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightCheck: Promise<boolean> | null = null;

const subscribers = new Set<ConnectivityListener>();

function notify(next: boolean): void {
  if (next === onlineState) return;
  onlineState = next;
  subscribers.forEach((cb) => {
    try {
      cb(onlineState);
    } catch {}
  });
  scheduleNextProbe();
}

function scheduleNextProbe(): void {
  if (!started) return;
  if (probeTimer) clearTimeout(probeTimer);
  const delay = onlineState ? ONLINE_PROBE_INTERVAL_MS : OFFLINE_PROBE_INTERVAL_MS;
  probeTimer = setTimeout(() => {
    NetworkMonitor.checkConnectivity().catch(() => {});
  }, delay);
}

let webOnlineHandler: (() => void) | null = null;
let webOfflineHandler: (() => void) | null = null;
let appStateSubscription: { remove: () => void } | null = null;

export const NetworkMonitor = {
  isOnline(): boolean {
    return onlineState;
  },

  subscribe(listener: ConnectivityListener): () => void {
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  },

  reportNetworkFailure(): void {
    notify(false);
  },

  reportNetworkSuccess(): void {
    notify(true);
  },

  async checkConnectivity(): Promise<boolean> {
    if (inFlightCheck) return inFlightCheck;

    inFlightCheck = (async () => {
      if (
        Platform.OS === 'web' &&
        typeof navigator !== 'undefined' &&
        navigator.onLine === false
      ) {
        notify(false);
        return false;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

      try {
        await fetch(`${supabaseUrl}/rest/v1/`, {
          method: 'GET',
          cache: 'no-store',
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${supabaseAnonKey}`,
          },
          signal: controller.signal,
        });
        notify(true);
        return true;
      } catch {
        notify(false);
        return false;
      } finally {
        clearTimeout(timeoutId);
        inFlightCheck = null;
        scheduleNextProbe();
      }
    })();

    return inFlightCheck;
  },

  start(): void {
    if (started) return;
    started = true;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      webOnlineHandler = () => {
        NetworkMonitor.checkConnectivity().catch(() => {});
      };
      webOfflineHandler = () => {
        notify(false);
      };
      window.addEventListener('online', webOnlineHandler);
      window.addEventListener('offline', webOfflineHandler);
    }

    appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        NetworkMonitor.checkConnectivity().catch(() => {});
      }
    });

    NetworkMonitor.checkConnectivity().catch(() => {});
  },

  stop(): void {
    if (!started) return;
    started = false;
    if (probeTimer) {
      clearTimeout(probeTimer);
      probeTimer = null;
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (webOnlineHandler) window.removeEventListener('online', webOnlineHandler);
      if (webOfflineHandler) window.removeEventListener('offline', webOfflineHandler);
      webOnlineHandler = null;
      webOfflineHandler = null;
    }
    appStateSubscription?.remove();
    appStateSubscription = null;
  },
};

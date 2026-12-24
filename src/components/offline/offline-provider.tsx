import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { AppButton } from '@/components/ui/app-button';
import { useToast } from '@/components/ui/toast';
import { DS, type ThemeColors } from '@/constants/design-system';
import { NetworkMonitor } from '@/lib/offline/network-monitor';
import {
  OfflineStore,
  subscribeOfflineEvents,
  type OfflineAction,
  type OfflineActionType,
} from '@/lib/offline/offline-store';
import {
  syncPendingActions,
  warmOfflineCaches,
  type SyncProgress,
} from '@/lib/offline/sync-engine';

interface OfflineContextValue {
  isOnline: boolean;
  pendingActions: OfflineAction[];
  pendingCount: number;
  isSyncing: boolean;
  isCheckingConnection: boolean;
  syncVersion: number;
  openSyncModal: () => void;
  checkConnectivity: () => Promise<boolean>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error('useOffline must be used within an OfflineProvider');
  }
  return ctx;
}

function getActionIcon(type: OfflineActionType): string {
  switch (type) {
    case 'POS_SALE':
      return 'cash-register';
    case 'WALLET_CREATE':
    case 'WALLET_UPDATE':
    case 'WALLET_ADJUST':
    case 'WALLET_ARCHIVE':
      return 'wallet';
    case 'PRODUCT_CREATE':
    case 'PRODUCT_UPDATE':
    case 'PRODUCT_ADJUST_STOCK':
    case 'PRODUCT_ARCHIVE':
      return 'boxes';
    case 'UTANG_CREATE_TX':
    case 'UTANG_PAYMENT':
      return 'book-open';
    default:
      return 'cloud-upload-alt';
  }
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [isOnline, setIsOnline] = useState<boolean>(NetworkMonitor.isOnline());
  const [pendingActions, setPendingActions] = useState<OfflineAction[]>([]);
  const [syncModalVisible, setSyncModalVisible] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isCheckingConnection, setIsCheckingConnection] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);

  const prevOnlineRef = useRef<boolean>(NetworkMonitor.isOnline());
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const refreshQueue = useCallback(async () => {
    const queue = await OfflineStore.getQueue();
    setPendingActions(queue);
    return queue;
  }, []);

  useEffect(() => {
    let active = true;

    NetworkMonitor.start();

    OfflineStore.getQueue().then((queue) => {
      if (!active) return;
      setPendingActions(queue);
      if (NetworkMonitor.isOnline()) {
        if (queue.length > 0) {
          setSyncModalVisible(true);
        } else {
          warmOfflineCaches().catch(() => {});
        }
      }
    });

    const unsubNetwork = NetworkMonitor.subscribe((online) => {
      if (!active) return;
      const wasOnline = prevOnlineRef.current;
      prevOnlineRef.current = online;
      setIsOnline(online);

      if (wasOnline && !online) {
        toastRef.current.warning(
          'You are offline',
          'Actions are saved locally and will sync when you reconnect.',
        );
      } else if (!wasOnline && online) {
        OfflineStore.getQueue().then((queue) => {
          if (!active) return;
          setPendingActions(queue);
          if (queue.length > 0) {
            setSyncModalVisible(true);
          } else {
            toastRef.current.success('Back online', 'Connected to Supabase.');
            warmOfflineCaches()
              .catch(() => {})
              .finally(() => {
                if (active) setSyncVersion((v) => v + 1);
              });
          }
        });
      }
    });

    const unsubEvents = subscribeOfflineEvents((event) => {
      if (!active) return;
      if (event === 'queue') {
        refreshQueue().catch(() => {});
      } else if (event === 'synced') {
        setSyncVersion((v) => v + 1);
      }
    });

    return () => {
      active = false;
      unsubNetwork();
      unsubEvents();
      NetworkMonitor.stop();
    };
  }, [refreshQueue]);

  const handleSyncNow = useCallback(async () => {
    const online = await NetworkMonitor.checkConnectivity();
    if (!online) {
      toastRef.current.warning('Still offline', 'Check your internet connection and try again.');
      return;
    }

    setIsSyncing(true);
    setSyncProgress({ current: 0, total: pendingActions.length, label: 'Starting…' });
    try {
      const result = await syncPendingActions((progress) => {
        setSyncProgress(progress);
      });
      await refreshQueue();

      if (result.stoppedOffline) {
        toastRef.current.warning(
          'Sync paused',
          `Synced ${result.syncedCount} before losing connection.`,
        );
      } else if (result.failedCount > 0) {
        toastRef.current.warning(
          'Synced with issues',
          `${result.syncedCount} synced, ${result.failedCount} need attention.`,
        );
      } else {
        setSyncModalVisible(false);
        toastRef.current.success(
          'Sync complete',
          `${result.syncedCount} ${result.syncedCount === 1 ? 'action' : 'actions'} uploaded to Supabase.`,
        );
      }
    } finally {
      setIsSyncing(false);
      setSyncProgress(null);
    }
  }, [pendingActions.length, refreshQueue]);

  const handleDiscardAction = useCallback(
    async (id: string) => {
      await OfflineStore.removeAction(id);
      const next = await refreshQueue();
      if (next.length === 0) {
        setSyncModalVisible(false);
      }
    },
    [refreshQueue],
  );

  const openSyncModal = useCallback(() => {
    refreshQueue().catch(() => {});
    setSyncModalVisible(true);
  }, [refreshQueue]);

  const checkConnectivity = useCallback(async () => {
    setIsCheckingConnection(true);
    try {
      const ok = await NetworkMonitor.checkConnectivity();
      if (!ok) {
        setIsOnline(false);
        prevOnlineRef.current = false;
        toastRef.current.warning('Still offline', 'Unable to reach Supabase.');
        return false;
      }

      setIsOnline(true);
      prevOnlineRef.current = true;
      const queue = await refreshQueue();
      await warmOfflineCaches().catch(() => {});
      setSyncVersion((v) => v + 1);

      if (queue.length > 0) {
        setSyncModalVisible(true);
      } else {
        toastRef.current.success('Connected & Refreshed', 'Data updated from Supabase.');
      }
      return true;
    } finally {
      setIsCheckingConnection(false);
    }
  }, [refreshQueue]);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        pendingActions,
        pendingCount: pendingActions.length,
        isSyncing,
        isCheckingConnection,
        syncVersion,
        openSyncModal,
        checkConnectivity,
      }}
    >
      {children}

      {/* Online Sync Modal */}
      <AppModal
        visible={syncModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSyncing) setSyncModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.headerLeft}>
                <View style={styles.iconCircle}>
                  <FontAwesome5 name="cloud-upload-alt" size={16} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Sync Local Data</Text>
                  <Text style={styles.modalSub}>
                    {pendingActions.length}{' '}
                    {pendingActions.length === 1 ? 'offline action' : 'offline actions'} ready
                    for Supabase
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => setSyncModalVisible(false)}
                disabled={isSyncing}
                hitSlop={8}
              >
                <FontAwesome name="times" size={16} color={colors.inkMuted} />
              </Pressable>
            </View>

            {isSyncing && syncProgress && (
              <View style={styles.progressBox}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.progressText}>
                  Syncing {syncProgress.current} of {syncProgress.total}: {syncProgress.label}
                </Text>
              </View>
            )}

            <ScrollView style={styles.listScroll} showsVerticalScrollIndicator={false}>
              {pendingActions.map((action, idx) => (
                <View
                  key={action.id}
                  style={[
                    styles.actionRow,
                    idx < pendingActions.length - 1 && styles.rowBorder,
                  ]}
                >
                  <View style={styles.actionIconBox}>
                    <FontAwesome5
                      name={getActionIcon(action.type)}
                      size={12}
                      color={action.lastError ? colors.danger : colors.inkSecondary}
                    />
                  </View>

                  <View style={styles.actionInfo}>
                    <View style={styles.actionTopLine}>
                      <Text style={styles.actionLabel} numberOfLines={1}>
                        {action.label}
                      </Text>
                      <Text style={styles.actionTime}>
                        {formatShortTime(action.createdAt)}
                      </Text>
                    </View>
                    {action.detail ? (
                      <Text style={styles.actionDetail} numberOfLines={1}>
                        {action.detail}
                      </Text>
                    ) : null}
                    {action.lastError ? (
                      <Text style={styles.actionError} numberOfLines={2}>
                        {action.lastError}
                      </Text>
                    ) : null}
                  </View>

                  {!isSyncing && action.lastError && (
                    <Pressable
                      onPress={() => handleDiscardAction(action.id)}
                      style={styles.discardBtn}
                      hitSlop={6}
                      accessibilityLabel="Discard failed action"
                    >
                      <FontAwesome5 name="trash-alt" size={12} color={colors.danger} />
                    </Pressable>
                  )}
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalActions}>
              <AppButton
                title="Later"
                onPress={() => setSyncModalVisible(false)}
                variant="secondary"
                disabled={isSyncing}
                style={{ flex: 1 }}
              />
              <AppButton
                title={isSyncing ? 'Syncing…' : 'Sync Now'}
                onPress={handleSyncNow}
                variant="primary"
                loading={isSyncing}
                disabled={pendingActions.length === 0 || !isOnline}
                style={{ flex: 1.4 }}
              />
            </View>
          </View>
        </View>
      </AppModal>
    </OfflineContext.Provider>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    modalOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
    },
    modalCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
      width: '100%',
      maxWidth: 400,
      maxHeight: '82%',
      ...DS.floatingShadow,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
      marginRight: 8,
    },
    iconCircle: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.ink,
    },
    modalSub: {
      fontSize: 12,
      color: colors.inkSecondary,
      marginTop: 1,
    },
    progressBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.primarySoft,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      marginBottom: 12,
    },
    progressText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.primaryDark,
      flex: 1,
    },
    listScroll: {
      maxHeight: 260,
      backgroundColor: colors.bg,
      borderRadius: 12,
      paddingHorizontal: 12,
      marginBottom: 16,
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 11,
      gap: 10,
    },
    rowBorder: {
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    actionIconBox: {
      width: 28,
      height: 28,
      borderRadius: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionInfo: {
      flex: 1,
    },
    actionTopLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    actionLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
      flex: 1,
    },
    actionTime: {
      fontSize: 11,
      color: colors.inkMuted,
    },
    actionDetail: {
      fontSize: 12,
      color: colors.inkSecondary,
      marginTop: 1,
    },
    actionError: {
      fontSize: 11,
      color: colors.danger,
      marginTop: 2,
      fontWeight: '500',
    },
    discardBtn: {
      padding: 6,
    },
    modalActions: {
      flexDirection: 'row',
      gap: 10,
    },
  });

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppLayout } from '@/components/navigation/app-layout';
import { AppButton } from '@/components/ui/app-button';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { useOffline } from '@/components/offline/offline-provider';
import { DS } from '@/constants/design-system';
import {
  WalletRepository,
  isMissingWalletTableError,
  type WalletTransactionFilter,
  type WalletTransactionStats,
} from '@/database/repositories/wallet-repository';
import { supabase } from '@/lib/supabase';
import {
  type Wallet,
  type WalletTransactionType,
  type WalletTransactionWithWallet,
} from '@/types/database';
import { formatPHP } from '@/utils/currency';

const PAGE_SIZE = 15;

export default function CashHistoryScreen() {
  const { walletId } = useLocalSearchParams<{ walletId?: string }>();
  const parsedWalletId = walletId ? parseInt(walletId, 10) : NaN;
  const initialWalletId = !isNaN(parsedWalletId) && parsedWalletId > 0 ? parsedWalletId : null;

  return (
    <CashHistoryContent
      key={initialWalletId ? `wallet-${initialWalletId}` : 'wallet-all'}
      initialWalletId={initialWalletId}
    />
  );
}

function CashHistoryContent({ initialWalletId }: { initialWalletId: number | null }) {
  const { syncVersion } = useOffline();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<WalletTransactionWithWallet[]>([]);

  const [selectedWalletId, setSelectedWalletId] = useState<number | null>(initialWalletId);
  const [directionTab, setDirectionTab] = useState<'all' | 'in' | 'out'>('all');
  const [selectedType, setSelectedType] = useState<'all' | WalletTransactionType>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const loadData = useCallback(
    async (mode: 'refresh' | 'silent' = 'silent') => {
      if (mode === 'refresh') setRefreshing(true);
      try {
        const filter: WalletTransactionFilter = {
          walletId: selectedWalletId,
          direction: directionTab,
          transactionType: selectedType,
          datePeriod: timeFilter,
          search: searchQuery,
        };
        const [walletList, txList] = await Promise.all([
          WalletRepository.getWallets(),
          WalletRepository.getTransactions(filter),
        ]);
        setWallets(walletList);
        setTransactions(txList);
        setMissingTable(false);
      } catch (err) {
        if (isMissingWalletTableError(err)) {
          setMissingTable(true);
        } else {
          console.error('[CashHistory] Error loading history:', err);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedWalletId, directionTab, selectedType, timeFilter, searchQuery],
  );

  useEffect(() => {
    let active = true;
    const filter: WalletTransactionFilter = {
      walletId: selectedWalletId,
      direction: directionTab,
      transactionType: selectedType,
      datePeriod: timeFilter,
      search: searchQuery,
    };
    Promise.all([
      WalletRepository.getWallets(),
      WalletRepository.getTransactions(filter),
    ])
      .then(([walletList, txList]) => {
        if (!active) return;
        setWallets(walletList);
        setTransactions(txList);
        setMissingTable(false);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (isMissingWalletTableError(err)) {
          setMissingTable(true);
        } else {
          console.error('[CashHistory] Error loading history:', err);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedWalletId, directionTab, selectedType, timeFilter, searchQuery, syncVersion]);

  const loadDataRef = useRef(loadData);
  useEffect(() => {
    loadDataRef.current = loadData;
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      loadDataRef.current('silent');
    }, []),
  );

  useEffect(() => {
    const channelId = `cash-history-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => loadDataRef.current('silent');
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_transactions' },
        reload,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets' }, reload)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const stats: WalletTransactionStats = useMemo(
    () => WalletRepository.computeStats(transactions),
    [transactions],
  );

  const paginatedTransactions = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return transactions.slice(start, start + PAGE_SIZE);
  }, [transactions, page]);

  const formatShortDateTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const datePart = d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      const timePart = d.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `${datePart} ${timePart}`;
    } catch {
      return dateStr;
    }
  };

  const getTypeLabel = (type: WalletTransactionType) => {
    switch (type) {
      case 'sale':
        return 'POS Sale';
      case 'add':
        return 'Add';
      case 'deduct':
        return 'Deduct';
      case 'edit':
        return 'Edit';
      case 'initial':
      default:
        return 'Initial';
    }
  };

  const resetFilters = () => {
    setSelectedWalletId(null);
    setDirectionTab('all');
    setSelectedType('all');
    setTimeFilter('all');
    setSearchQuery('');
    setPage(1);
  };

  const selectedWallet = useMemo(
    () => wallets.find((w) => w.id === selectedWalletId) ?? null,
    [wallets, selectedWalletId],
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout
        activeTab="cash-history"
        title={selectedWallet ? `${selectedWallet.name} History` : 'Cash History'}
        headerRight={
          <Pressable
            onPress={() => router.push('/cashier')}
            style={({ pressed }) => [styles.headerBtn, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.headerBtnText}>Cashier</Text>
          </Pressable>
        }
      >
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadData('refresh')}
              colors={[DS.colors.primary]}
            />
          }
        >
          <View style={styles.inner}>
            {missingTable ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Supabase Tables Required</Text>
                <Text style={styles.emptySubtitle}>
                  Run the SQL schema for wallets and wallet_transactions in your Supabase SQL
                  Editor, then tap Retry.
                </Text>
                <AppButton
                  title="Retry"
                  onPress={() => loadData('refresh')}
                  variant="primary"
                  size="md"
                />
              </View>
            ) : (
              <>
                {/* Compact 3-Column Summary Strip */}
                <View style={styles.summaryStrip}>
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryLabel}>In</Text>
                    <Text
                      style={[styles.summaryValue, { color: DS.colors.primary }]}
                      numberOfLines={1}
                    >
                      +{formatPHP(stats.totalIn)}
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryLabel}>Out</Text>
                    <Text
                      style={[styles.summaryValue, { color: DS.colors.danger }]}
                      numberOfLines={1}
                    >
                      −{formatPHP(stats.totalOut)}
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryLabel}>Net</Text>
                    <Text style={styles.summaryValue} numberOfLines={1}>
                      {stats.netAmount > 0 ? '+' : ''}
                      {formatPHP(stats.netAmount)}
                    </Text>
                  </View>
                </View>

                {/* Segmented Direction Control */}
                <View style={styles.segmentedTrack}>
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'in', label: 'In' },
                      { id: 'out', label: 'Out' },
                    ] as const
                  ).map((tab) => {
                    const active = directionTab === tab.id;
                    return (
                      <Pressable
                        key={tab.id}
                        onPress={() => {
                          setDirectionTab(tab.id);
                          setPage(1);
                        }}
                        style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            active && styles.segmentTextActive,
                          ]}
                        >
                          {tab.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Search Bar */}
                <View style={styles.searchBar}>
                  <FontAwesome5
                    name="search"
                    size={13}
                    color={DS.colors.inkMuted}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    value={searchQuery}
                    onChangeText={(text) => {
                      setSearchQuery(text);
                      setPage(1);
                    }}
                    placeholder="Search reason, wallet, or receipt..."
                    placeholderTextColor={DS.colors.inkMuted}
                    style={styles.searchInput}
                  />
                  {searchQuery.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setSearchQuery('');
                        setPage(1);
                      }}
                      hitSlop={8}
                    >
                      <FontAwesome5 name="times-circle" size={14} color={DS.colors.inkMuted} />
                    </Pressable>
                  )}
                </View>

                {/* Horizontal Filter Pills */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.pillsScroll}
                  contentContainerStyle={styles.pillsContent}
                >
                  {selectedWallet && (
                    <>
                      <Pressable
                        onPress={() => {
                          setSelectedWalletId(null);
                          setPage(1);
                        }}
                        style={[styles.filterPill, styles.filterPillActive, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}
                      >
                        <Text style={[styles.filterPillText, styles.filterPillTextActive]}>
                          {selectedWallet.name}
                        </Text>
                        <FontAwesome5 name="times" size={10} color="#FFFFFF" />
                      </Pressable>
                      <View style={styles.pillDivider} />
                    </>
                  )}

                  {(
                    [
                      { id: 'all', label: 'All Time' },
                      { id: 'today', label: 'Today' },
                      { id: 'week', label: '7 Days' },
                      { id: 'month', label: 'Month' },
                    ] as const
                  ).map((p) => {
                    const active = timeFilter === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => {
                          setTimeFilter(p.id);
                          setPage(1);
                        }}
                        style={[styles.filterPill, active && styles.filterPillActive]}
                      >
                        <Text
                          style={[
                            styles.filterPillText,
                            active && styles.filterPillTextActive,
                          ]}
                        >
                          {p.label}
                        </Text>
                      </Pressable>
                    );
                  })}

                  <View style={styles.pillDivider} />

                  {(
                    [
                      { id: 'all', label: 'All Actions' },
                      { id: 'sale', label: 'POS Sale' },
                      { id: 'add', label: 'Add' },
                      { id: 'deduct', label: 'Deduct' },
                      { id: 'edit', label: 'Edit' },
                    ] as const
                  ).map((t) => {
                    const active = selectedType === t.id;
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => {
                          setSelectedType(t.id);
                          setPage(1);
                        }}
                        style={[styles.filterPill, active && styles.filterPillActive]}
                      >
                        <Text
                          style={[
                            styles.filterPillText,
                            active && styles.filterPillTextActive,
                          ]}
                        >
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* List */}
                {loading ? (
                  <View style={styles.listGap}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Skeleton key={i} height={60} borderRadius={12} />
                    ))}
                  </View>
                ) : paginatedTransactions.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Text style={styles.emptyTitle}>No actions yet</Text>
                    <Text style={styles.emptySubtitle}>
                      Wallet additions, deductions, edits, and POS sales will appear here.
                    </Text>
                    <Pressable onPress={resetFilters} style={styles.resetBtn}>
                      <Text style={styles.resetBtnText}>Reset Filters</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <View style={styles.listCard}>
                      {paginatedTransactions.map((item, idx) => {
                        const isPositive = item.amount >= 0;
                        const isLast = idx === paginatedTransactions.length - 1;
                        const walletName = item.wallet?.name || `Wallet #${item.wallet_id}`;

                        return (
                          <View
                            key={item.id}
                            style={[styles.txRow, !isLast && styles.rowBorder]}
                          >
                            <View
                              style={[
                                styles.dot,
                                {
                                  backgroundColor: isPositive
                                    ? DS.colors.primary
                                    : DS.colors.danger,
                                },
                              ]}
                            />

                            <View style={styles.rowCenter}>
                              <View style={styles.reasonLine}>
                                <Text style={styles.reasonText} numberOfLines={1}>
                                  {item.reason}
                                </Text>
                                <View style={styles.typeTag}>
                                  <Text style={styles.typeTagText}>
                                    {getTypeLabel(item.transaction_type)}
                                  </Text>
                                </View>
                              </View>
                              <Text style={styles.metaLine} numberOfLines={1}>
                                {walletName} · {formatPHP(item.previous_balance)} →{' '}
                                {formatPHP(item.new_balance)} ·{' '}
                                {formatShortDateTime(item.created_at)}
                              </Text>
                            </View>

                            <Text
                              style={[
                                styles.amountText,
                                {
                                  color: isPositive
                                    ? DS.colors.primary
                                    : DS.colors.danger,
                                },
                              ]}
                            >
                              {isPositive ? '+' : '−'}
                              {formatPHP(Math.abs(item.amount))}
                            </Text>
                          </View>
                        );
                      })}
                    </View>

                    <Pagination
                      currentPage={page}
                      totalItems={transactions.length}
                      pageSize={PAGE_SIZE}
                      onPageChange={setPage}
                    />
                  </>
                )}
              </>
            )}
          </View>
        </ScrollView>
      </AppLayout>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DS.colors.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  inner: {
    width: '100%',
    maxWidth: DS.layout.maxWidth,
    alignSelf: 'center',
  },
  headerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: DS.colors.surfaceSubtle,
  },
  headerBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: DS.colors.ink,
  },

  // Summary Strip
  summaryStrip: {
    ...DS.card,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
    marginBottom: 12,
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  verticalDivider: {
    width: 1,
    height: 28,
    backgroundColor: DS.colors.divider,
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: DS.colors.inkMuted,
    marginBottom: 2,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '700',
    color: DS.colors.ink,
    letterSpacing: -0.2,
  },

  // Segmented Control
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 10,
    padding: 3,
    marginBottom: 10,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: DS.colors.surface,
    ...DS.subtleShadow,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  segmentTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },

  // Search
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DS.colors.surface,
    borderWidth: 1,
    borderColor: DS.colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: DS.colors.ink,
    paddingVertical: 0,
  },

  // Filter Pills
  pillsScroll: {
    marginBottom: 14,
  },
  pillsContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterPill: {
    backgroundColor: DS.colors.surfaceSubtle,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DS.radius.full,
  },
  filterPillActive: {
    backgroundColor: DS.colors.dark,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  pillDivider: {
    width: 1,
    height: 16,
    backgroundColor: DS.colors.border,
    marginHorizontal: 4,
  },

  // List
  listGap: {
    gap: 8,
  },
  listCard: {
    ...DS.card,
    overflow: 'hidden',
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.divider,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 12,
    flexShrink: 0,
  },
  rowCenter: {
    flex: 1,
    marginRight: 12,
  },
  reasonLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  reasonText: {
    fontSize: 14,
    fontWeight: '600',
    color: DS.colors.ink,
    flexShrink: 1,
  },
  typeTag: {
    backgroundColor: DS.colors.surfaceSubtle,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
    flexShrink: 0,
  },
  typeTagText: {
    fontSize: 10,
    fontWeight: '600',
    color: DS.colors.inkSecondary,
  },
  metaLine: {
    fontSize: 12,
    color: DS.colors.inkMuted,
  },
  amountText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 0,
  },

  // Empty State
  emptyCard: {
    ...DS.card,
    padding: 28,
    alignItems: 'center',
    marginTop: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: DS.colors.ink,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    color: DS.colors.inkSecondary,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
    maxWidth: 300,
  },
  resetBtn: {
    backgroundColor: DS.colors.surfaceSubtle,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  resetBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: DS.colors.ink,
  },
});

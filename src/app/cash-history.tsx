import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { AppLayout } from '@/components/navigation/app-layout';
import { AppButton } from '@/components/ui/app-button';
import { FilterChips, type FilterChipOption } from '@/components/ui/filter-chips';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS, type ThemeColors } from '@/constants/design-system';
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

const TIME_FILTER_OPTIONS: FilterChipOption<'all' | 'today' | 'week' | 'month'>[] = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: '7 Days' },
  { value: 'month', label: 'Month' },
];

const ACTION_TYPE_OPTIONS: FilterChipOption<'all' | WalletTransactionType>[] = [
  { value: 'all', label: 'All Actions' },
  { value: 'sale', label: 'POS Sale' },
  { value: 'add', label: 'Add' },
  { value: 'deduct', label: 'Deduct' },
  { value: 'edit', label: 'Edit' },
];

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
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<WalletTransactionWithWallet[]>([]);
  const [selectedTx, setSelectedTx] = useState<WalletTransactionWithWallet | null>(null);

  const [selectedWalletId, setSelectedWalletId] = useState<number | null>(initialWalletId);
  const [directionTab, setDirectionTab] = useState<'all' | 'in' | 'out'>('all');
  const [selectedType, setSelectedType] = useState<'all' | WalletTransactionType>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const hasLoadedOnceRef = useRef(false);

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
    if (hasLoadedOnceRef.current) {
      setFiltering(true);
    }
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
        hasLoadedOnceRef.current = true;
        setWallets(walletList);
        setTransactions(txList);
        setMissingTable(false);
        setLoading(false);
        setFiltering(false);
      })
      .catch((err) => {
        if (!active) return;
        hasLoadedOnceRef.current = true;
        if (isMissingWalletTableError(err)) {
          setMissingTable(true);
        } else {
          console.error('[CashHistory] Error loading history:', err);
        }
        setLoading(false);
        setFiltering(false);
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

  const groupedTransactions = useMemo(() => {
    const groups: { label: string; items: WalletTransactionWithWallet[] }[] = [];
    const todayStr = new Date().toDateString();
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yesterdayStr = yest.toDateString();

    for (const item of paginatedTransactions) {
      let label = 'Earlier';
      try {
        const d = new Date(item.created_at);
        if (!isNaN(d.getTime())) {
          const ds = d.toDateString();
          if (ds === todayStr) label = 'Today';
          else if (ds === yesterdayStr) label = 'Yesterday';
          else {
            label = d.toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
          }
        }
      } catch {}
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.items.push(item);
      } else {
        groups.push({ label, items: [item] });
      }
    }
    return groups;
  }, [paginatedTransactions]);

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

  const formatFullDateTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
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
          style={[styles.container, { backgroundColor: colors.bg }]}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadData('refresh')}
              colors={[colors.primary]}
              tintColor={colors.primary}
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
                      style={[styles.summaryValue, { color: colors.success }]}
                      numberOfLines={1}
                    >
                      +{formatPHP(stats.totalIn)}
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryLabel}>Out</Text>
                    <Text
                      style={[styles.summaryValue, { color: colors.danger }]}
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
                    color={colors.inkMuted}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    value={searchQuery}
                    onChangeText={(text) => {
                      setSearchQuery(text);
                      setPage(1);
                    }}
                    placeholder="Search reason, wallet, or receipt..."
                    placeholderTextColor={colors.inkMuted}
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
                      <FontAwesome5 name="times-circle" size={14} color={colors.inkMuted} />
                    </Pressable>
                  )}
                </View>

                {/* Single-Row Filter Bar + More Modal */}
                <View style={styles.filtersBlock}>
                  <FilterChips
                    options={TIME_FILTER_OPTIONS}
                    value={timeFilter}
                    onChange={(next) => {
                      setTimeFilter(next);
                      setPage(1);
                    }}
                    maxVisible={3}
                    modalTitle="Filters"
                    primarySectionTitle="Time Period"
                    leading={
                      selectedWallet ? (
                        <Pressable
                          onPress={() => {
                            setSelectedWalletId(null);
                            setPage(1);
                          }}
                          style={({ pressed }) => [
                            styles.selectedWalletChip,
                            pressed && { opacity: 0.75 },
                          ]}
                        >
                          <Text style={styles.selectedWalletText} numberOfLines={1}>
                            {selectedWallet.name}
                          </Text>
                          <FontAwesome5 name="times" size={10} color={colors.ink} />
                        </Pressable>
                      ) : null
                    }
                    extraSections={[
                      {
                        title: 'Action Type',
                        options: ACTION_TYPE_OPTIONS,
                        value: selectedType,
                        onChange: (next) => {
                          setSelectedType(next as 'all' | WalletTransactionType);
                          setPage(1);
                        },
                        defaultValue: 'all',
                      },
                    ]}
                    onReset={() => {
                      setTimeFilter('all');
                      setSelectedType('all');
                      setPage(1);
                    }}
                    loading={filtering}
                  />
                </View>

                {/* List */}
                {loading || filtering ? (
                  <View style={styles.listGap}>
                    {filtering && !loading ? (
                      <View style={styles.filteringBanner}>
                        <ActivityIndicator size="small" color={colors.inkSecondary} />
                        <Text style={styles.filteringText}>Filtering history...</Text>
                      </View>
                    ) : null}
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Skeleton key={i} height={60} borderRadius={14} />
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
                    {groupedTransactions.map((group) => (
                      <View key={group.label} style={{ marginBottom: 14 }}>
                        <Text
                          style={[
                            styles.dateGroupHeader,
                            { color: colors.inkMuted },
                          ]}
                        >
                          {group.label}
                        </Text>
                        <View
                          style={[
                            styles.listCard,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          {group.items.map((item, idx) => {
                            const isPositive = item.amount >= 0;
                            const isLast = idx === group.items.length - 1;
                            const walletName = item.wallet?.name || `Wallet #${item.wallet_id}`;
                            const globalIndex =
                              (page - 1) * PAGE_SIZE +
                              paginatedTransactions.findIndex((t) => t.id === item.id) +
                              1;

                            return (
                              <Pressable
                                key={item.id}
                                onPress={() => setSelectedTx(item)}
                                style={({ pressed }) => [
                                  styles.txRow,
                                  !isLast && {
                                    borderBottomWidth: 1,
                                    borderBottomColor: colors.divider,
                                  },
                                  pressed && { backgroundColor: colors.surfaceSubtle },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.txNumberBadge,
                                    {
                                      backgroundColor: isPositive
                                        ? colors.primarySoft
                                        : colors.dangerSoft,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.txNumberText,
                                      {
                                        color: isPositive ? colors.primary : colors.danger,
                                      },
                                    ]}
                                  >
                                    {globalIndex}
                                  </Text>
                                </View>

                                <View style={styles.rowCenter}>
                                  <View style={styles.reasonLine}>
                                    <Text
                                      style={[styles.reasonText, { color: colors.ink }]}
                                      numberOfLines={1}
                                    >
                                      {item.reason}
                                    </Text>
                                    <View
                                      style={[
                                        styles.typeTag,
                                        { backgroundColor: colors.surfaceSubtle },
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.typeTagText,
                                          { color: colors.inkSecondary },
                                        ]}
                                      >
                                        {getTypeLabel(item.transaction_type)}
                                      </Text>
                                    </View>
                                  </View>
                                  <Text
                                    style={[styles.metaLine, { color: colors.inkMuted }]}
                                    numberOfLines={1}
                                  >
                                    {walletName} · {formatShortDateTime(item.created_at)}
                                  </Text>
                                </View>

                                <View style={styles.rowRight}>
                                  <Text
                                    style={[
                                      styles.amountText,
                                      {
                                        color: isPositive
                                          ? colors.success
                                          : colors.danger,
                                      },
                                    ]}
                                  >
                                    {isPositive ? '+' : '−'}
                                    {formatPHP(Math.abs(item.amount))}
                                  </Text>
                                  <FontAwesome5
                                    name="chevron-right"
                                    size={10}
                                    color={colors.inkMuted}
                                    style={{ marginLeft: 8 }}
                                  />
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ))}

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

        {/* Transaction Detail Modal */}
        <AppModal
          visible={selectedTx !== null}
          transparent
          animationType="fade"
          onRequestClose={() => setSelectedTx(null)}
        >
          <View style={styles.modalOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelectedTx(null)} />
            {selectedTx ? (
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Transaction Details</Text>
                  <Pressable onPress={() => setSelectedTx(null)} hitSlop={8}>
                    <FontAwesome name="times" size={16} color={colors.inkMuted} />
                  </Pressable>
                </View>

                <View style={styles.detailHero}>
                  <View style={styles.detailHeroTop}>
                    <View style={styles.detailTypeBadge}>
                      <Text style={styles.detailTypeBadgeText}>
                        {getTypeLabel(selectedTx.transaction_type)}
                      </Text>
                    </View>
                    <Text style={styles.detailDirectionText}>
                      {selectedTx.amount >= 0 ? 'Money In' : 'Money Out'}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.detailHeroAmount,
                      {
                        color:
                          selectedTx.amount >= 0 ? colors.success : colors.danger,
                      },
                    ]}
                  >
                    {selectedTx.amount >= 0 ? '+' : '−'}
                    {formatPHP(Math.abs(selectedTx.amount))}
                  </Text>
                  {selectedTx.id < 0 ? (
                    <View style={styles.pendingSyncBadge}>
                      <Text style={styles.pendingSyncBadgeText}>Pending local sync</Text>
                    </View>
                  ) : null}
                </View>

                <ScrollView style={styles.detailScroll} showsVerticalScrollIndicator={false}>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Wallet</Text>
                    <Text style={styles.detailValue}>
                      {selectedTx.wallet?.name || `Wallet #${selectedTx.wallet_id}`}
                    </Text>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Reason / Notes</Text>
                    <Text style={styles.detailReasonValue}>{selectedTx.reason}</Text>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Balance Change</Text>
                    <Text style={styles.detailValue}>
                      {formatPHP(selectedTx.previous_balance)} →{' '}
                      {formatPHP(selectedTx.new_balance)}
                    </Text>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Date & Time</Text>
                    <Text style={styles.detailValue}>
                      {formatFullDateTime(selectedTx.created_at)}
                    </Text>
                  </View>

                  <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.detailLabel}>Reference ID</Text>
                    <Text style={styles.detailValue}>
                      {selectedTx.reference_id
                        ? `${selectedTx.reference_id} (#${selectedTx.id})`
                        : `#${selectedTx.id}`}
                    </Text>
                  </View>
                </ScrollView>

                <View style={styles.detailActions}>
                  {selectedWalletId !== selectedTx.wallet_id ? (
                    <AppButton
                      title="Filter This Wallet"
                      onPress={() => {
                        setSelectedWalletId(selectedTx.wallet_id);
                        setPage(1);
                        setSelectedTx(null);
                      }}
                      variant="secondary"
                      size="md"
                      style={{ flex: 1 }}
                    />
                  ) : null}
                  <AppButton
                    title="Close"
                    onPress={() => setSelectedTx(null)}
                    variant="primary"
                    size="md"
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            ) : null}
          </View>
        </AppModal>
      </AppLayout>
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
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
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    headerBtnText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.ink,
    },

    // Summary Strip
    summaryStrip: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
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
      backgroundColor: colors.divider,
    },
    summaryLabel: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.inkMuted,
      marginBottom: 2,
    },
    summaryValue: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.ink,
      letterSpacing: -0.2,
    },

    // Segmented Control
    segmentedTrack: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceSubtle,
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
      backgroundColor: colors.surface,
      ...DS.subtleShadow,
    },
    segmentText: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    segmentTextActive: {
      color: colors.ink,
      fontWeight: '700',
    },

    // Search
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      height: 40,
      marginBottom: 10,
    },
    searchInput: {
      flex: 1,
      fontSize: 14,
      color: colors.ink,
      paddingVertical: 0,
    },

    // Filter Chips
    filtersBlock: {
      gap: 8,
      marginBottom: 14,
    },
    selectedWalletChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.activeSurface,
      borderWidth: 1,
      borderColor: colors.activeBorder,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: DS.radius.full,
      maxWidth: '100%',
    },
    selectedWalletText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.ink,
      flexShrink: 1,
    },
    filteringBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 6,
    },
    filteringText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
    },

    // List
    listGap: {
      gap: 8,
    },
    listCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    txRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    dateGroupHeader: {
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 8,
      marginLeft: 2,
      letterSpacing: 0.2,
    },
    txNumberBadge: {
      minWidth: 28,
      height: 28,
      borderRadius: 9,
      paddingHorizontal: 6,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
      flexShrink: 0,
    },
    txNumberText: {
      fontSize: 12,
      fontWeight: '700',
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
      color: colors.ink,
      flexShrink: 1,
    },
    typeTag: {
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: 5,
      flexShrink: 0,
    },
    typeTagText: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.inkSecondary,
    },
    metaLine: {
      fontSize: 12,
      color: colors.inkMuted,
    },
    rowRight: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 0,
    },
    amountText: {
      fontSize: 13,
      fontWeight: '700',
      flexShrink: 0,
    },

    // Detail Modal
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
      maxWidth: 380,
      maxHeight: '85%',
      ...DS.floatingShadow,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.ink,
    },
    detailHero: {
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 14,
      padding: 16,
      alignItems: 'center',
      marginBottom: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    detailHeroTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 6,
    },
    detailTypeBadge: {
      backgroundColor: colors.activeSurface,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    detailTypeBadgeText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.ink,
    },
    detailDirectionText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    detailHeroAmount: {
      fontSize: 28,
      fontWeight: '800',
      letterSpacing: -0.5,
    },
    pendingSyncBadge: {
      marginTop: 8,
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: colors.warning,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    pendingSyncBadgeText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.warningDark,
    },
    detailScroll: {
      maxHeight: 260,
      marginBottom: 16,
    },
    detailRow: {
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    detailLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.inkMuted,
      marginBottom: 3,
    },
    detailValue: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.ink,
    },
    detailReasonValue: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.ink,
      lineHeight: 20,
    },
    detailActions: {
      flexDirection: 'row',
      gap: 10,
    },

    // Empty State
    emptyCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 28,
      alignItems: 'center',
      marginTop: 8,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.ink,
      marginBottom: 4,
    },
    emptySubtitle: {
      fontSize: 13,
      color: colors.inkSecondary,
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 16,
      maxWidth: 300,
    },
    resetBtn: {
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
    },
    resetBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
    },
  });

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { router, Stack } from 'expo-router';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppLayout } from '@/components/navigation/app-layout';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { useOffline } from '@/components/offline/offline-provider';
import { DS } from '@/constants/design-system';
import {
  StockMovementRepository,
  type StockMovementFilter,
  type StockMovementStats,
} from '@/database/repositories/stock-movement-repository';
import { supabase } from '@/lib/supabase';
import { type StockMovementWithProduct, type MovementType } from '@/types/database';

const PAGE_SIZE = 15;

export default function StockHistoryScreen() {
  const { syncVersion } = useOffline();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [movements, setMovements] = useState<StockMovementWithProduct[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [directionTab, setDirectionTab] = useState<'all' | 'in' | 'out'>('all');
  const [selectedType, setSelectedType] = useState<'all' | MovementType>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [page, setPage] = useState(1);

  const loadMovements = useCallback(
    async (mode: 'refresh' | 'silent' = 'silent') => {
      if (mode === 'refresh') setRefreshing(true);
      try {
        const filter: StockMovementFilter = {
          search: searchQuery,
          direction: directionTab,
          movementType: selectedType,
          datePeriod: timeFilter,
        };
        const data = await StockMovementRepository.getAll(filter);
        setMovements(data);
      } catch (err) {
        console.error('[StockHistory] Error loading movements:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [searchQuery, directionTab, selectedType, timeFilter],
  );

  useEffect(() => {
    let active = true;
    const filter: StockMovementFilter = {
      search: searchQuery,
      direction: directionTab,
      movementType: selectedType,
      datePeriod: timeFilter,
    };
    StockMovementRepository.getAll(filter)
      .then((data) => {
        if (!active) return;
        setMovements(data);
        setLoading(false);
      })
      .catch((err) => {
        if (active) {
          console.error('[StockHistory] Error loading movements:', err);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [searchQuery, directionTab, selectedType, timeFilter, syncVersion]);

  const loadMovementsRef = useRef(loadMovements);
  useEffect(() => {
    loadMovementsRef.current = loadMovements;
  }, [loadMovements]);

  useEffect(() => {
    const channelId = `stock-history-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => loadMovementsRef.current('silent');
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, reload)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const stats: StockMovementStats = useMemo(
    () => StockMovementRepository.computeStats(movements),
    [movements],
  );

  const paginatedMovements = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return movements.slice(start, start + PAGE_SIZE);
  }, [movements, page]);

  const formatShortDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const getTypeLabel = (type: MovementType) => {
    switch (type) {
      case 'initial':
        return 'Initial';
      case 'restock':
        return 'Restock';
      case 'sale':
        return 'Sale';
      case 'damage':
        return 'Loss';
      case 'return':
        return 'Return';
      case 'adjustment':
      default:
        return 'Adjust';
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setDirectionTab('all');
    setSelectedType('all');
    setTimeFilter('all');
    setPage(1);
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout
        activeTab="stock-history"
        title="Stock History"
        headerRight={
          <Pressable
            onPress={() => router.push('/inventory')}
            style={({ pressed }) => [styles.headerBtn, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.headerBtnText}>Inventory</Text>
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
              onRefresh={() => loadMovements('refresh')}
              colors={[DS.colors.primary]}
            />
          }
        >
          <View style={styles.inner}>
            {/* Compact 3-Column Summary Strip */}
            <View style={styles.summaryStrip}>
              <View style={styles.summaryCol}>
                <Text style={styles.summaryLabel}>In</Text>
                <Text style={[styles.summaryValue, { color: DS.colors.primary }]}>
                  +{stats.totalInUnits.toLocaleString()}
                </Text>
              </View>
              <View style={styles.verticalDivider} />
              <View style={styles.summaryCol}>
                <Text style={styles.summaryLabel}>Out</Text>
                <Text style={[styles.summaryValue, { color: DS.colors.danger }]}>
                  −{stats.totalOutUnits.toLocaleString()}
                </Text>
              </View>
              <View style={styles.verticalDivider} />
              <View style={styles.summaryCol}>
                <Text style={styles.summaryLabel}>Net</Text>
                <Text style={styles.summaryValue}>
                  {stats.netUnits > 0
                    ? `+${stats.netUnits.toLocaleString()}`
                    : stats.netUnits.toLocaleString()}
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
                placeholder="Search product or reason..."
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
                  { id: 'all', label: 'All Types' },
                  { id: 'restock', label: 'Restock' },
                  { id: 'sale', label: 'Sale' },
                  { id: 'damage', label: 'Loss' },
                  { id: 'adjustment', label: 'Adjust' },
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

            {/* Movements List */}
            {loading ? (
              <View style={styles.listGap}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} height={60} borderRadius={12} />
                ))}
              </View>
            ) : paginatedMovements.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No movements found</Text>
                <Text style={styles.emptySubtitle}>
                  Try changing your search or filters.
                </Text>
                <Pressable onPress={resetFilters} style={styles.resetBtn}>
                  <Text style={styles.resetBtnText}>Reset Filters</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.listCard}>
                  {paginatedMovements.map((item, idx) => {
                    const qty = Number(item.quantity);
                    const isPositive = qty > 0;
                    const unitStr = item.product?.unit || 'pcs';
                    const isLast = idx === paginatedMovements.length - 1;
                    const showReason =
                      item.reason &&
                      item.reason !== 'Stock recorded via system';

                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          if (item.product?.id) {
                            router.push({
                              pathname: '/products/[id]',
                              params: { id: item.product.id.toString() },
                            });
                          }
                        }}
                        style={({ pressed }) => [
                          styles.movementRow,
                          !isLast && styles.rowBorder,
                          pressed && { backgroundColor: DS.colors.bg },
                        ]}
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
                          <View style={styles.nameLine}>
                            <Text style={styles.productName} numberOfLines={1}>
                              {item.product?.name || `Product #${item.product_id}`}
                            </Text>
                            <View style={styles.typeTag}>
                              <Text style={styles.typeTagText}>
                                {getTypeLabel(item.movement_type)}
                              </Text>
                            </View>
                          </View>

                          <Text style={styles.metaLine} numberOfLines={1}>
                            {item.previous_quantity} → {item.new_quantity} {unitStr} ·{' '}
                            {formatShortDate(item.created_at)}
                          </Text>

                          {showReason ? (
                            <Text style={styles.reasonLine} numberOfLines={1}>
                              {item.reason}
                            </Text>
                          ) : null}
                        </View>

                        <Text
                          style={[
                            styles.deltaText,
                            {
                              color: isPositive
                                ? DS.colors.primary
                                : DS.colors.danger,
                            },
                          ]}
                        >
                          {isPositive ? `+${qty}` : `${qty}`} {unitStr}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Pagination
                  currentPage={page}
                  totalItems={movements.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                />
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
    marginBottom: 12,
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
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
    fontSize: 18,
    fontWeight: '700',
    color: DS.colors.ink,
    letterSpacing: -0.3,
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
  movementRow: {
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
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  productName: {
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
  reasonLine: {
    fontSize: 11,
    color: DS.colors.inkSecondary,
    marginTop: 2,
  },
  deltaText: {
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
    marginBottom: 16,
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

import { MultiLineChart } from '@/components/analytics/multi-line-chart';
import { AppLayout } from '@/components/navigation/app-layout';
import { FilterChips } from '@/components/ui/filter-chips';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { useOffline } from '@/components/offline/offline-provider';
import { DS } from '@/constants/design-system';
import {
  AnalyticsRepository,
  type AnalyticsFilter,
  type AnalyticsPeriod,
  type AnalyticsSummary,
} from '@/database/repositories/analytics-repository';
import { supabase } from '@/lib/supabase';
import { formatPHP } from '@/utils/currency';
import { Stack, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const PAGE_SIZE = 8;

const PERIOD_OPTIONS: { value: AnalyticsPeriod; label: string }[] = [
  { value: 'daily', label: 'Day' },
  { value: 'weekly', label: 'Week' },
  { value: 'monthly', label: 'Month' },
  { value: 'quarterly', label: 'Quarter' },
  { value: 'yearly', label: 'Year' },
];

export default function OverviewScreen() {
  const { syncVersion } = useOffline();
  const currentYear = new Date().getFullYear();
  const [period, setPeriod] = useState<AnalyticsPeriod>('weekly');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    (Math.floor(new Date().getMonth() / 3) + 1) as 1 | 2 | 3 | 4,
  );

  const [refreshing, setRefreshing] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const [velocityTab, setVelocityTab] = useState<'fast' | 'slow'>('fast');
  const [velocityPage, setVelocityPage] = useState(1);

  const filter: AnalyticsFilter = useMemo(
    () => ({
      period,
      year: selectedYear,
      quarter: selectedQuarter,
    }),
    [period, selectedYear, selectedQuarter],
  );

  const activeVelocityList = useMemo(() => {
    if (!summary) return [];
    return velocityTab === 'fast'
      ? summary.fastMovingProducts
      : summary.slowMovingProducts;
  }, [summary, velocityTab]);

  const paginatedVelocityList = useMemo(() => {
    const start = (velocityPage - 1) * PAGE_SIZE;
    return activeVelocityList.slice(start, start + PAGE_SIZE);
  }, [activeVelocityList, velocityPage]);

  const loadData = useCallback(
    async (mode: 'refresh' | 'silent' = 'silent') => {
      if (mode === 'refresh') setRefreshing(true);
      try {
        const data = await AnalyticsRepository.getOverviewData(filter);
        setSummary(data);
      } catch (err) {
        console.error('[Overview] Error loading analytics:', err);
      } finally {
        setRefreshing(false);
      }
    },
    [filter],
  );

  useEffect(() => {
    let active = true;
    if (hasLoadedOnceRef.current) {
      setFiltering(true);
    }
    AnalyticsRepository.getOverviewData(filter)
      .then((data) => {
        if (active) {
          hasLoadedOnceRef.current = true;
          setSummary(data);
          setFiltering(false);
        }
      })
      .catch((err) => {
        console.error('[Overview] Error loading analytics:', err);
        if (active) {
          hasLoadedOnceRef.current = true;
          setFiltering(false);
        }
      });
    return () => {
      active = false;
    };
  }, [filter, syncVersion]);

  const loadDataRef = useRef(loadData);
  useEffect(() => {
    loadDataRef.current = loadData;
  }, [loadData]);

  useEffect(() => {
    const channelId = `analytics-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => loadDataRef.current('silent');
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_payments' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'credit_transactions' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'credit_transaction_items' }, reload)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const yearOptions = [currentYear, currentYear - 1, currentYear - 2];

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout activeTab="overview" title="Analytics">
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
            {/* Period Filter (Single Row + More Modal) */}
            <View style={styles.filterBlock}>
              <FilterChips<AnalyticsPeriod>
                options={PERIOD_OPTIONS}
                value={period}
                onChange={(next) => {
                  setPeriod(next);
                  setVelocityPage(1);
                }}
                maxVisible={3}
                modalTitle="Filter Analytics"
                primarySectionTitle="Time Period"
                extraSections={
                  period === 'quarterly'
                    ? [
                        {
                          title: 'Quarter',
                          options: ([1, 2, 3, 4] as const).map((q) => ({
                            value: `${q}`,
                            label: `Q${q}`,
                          })),
                          value: `${selectedQuarter}`,
                          onChange: (q) => {
                            setSelectedQuarter(Number(q) as 1 | 2 | 3 | 4);
                            setVelocityPage(1);
                          },
                          defaultValue: `${(Math.floor(new Date().getMonth() / 3) + 1) as 1 | 2 | 3 | 4}`,
                        },
                      ]
                    : period === 'yearly'
                      ? [
                          {
                            title: 'Year',
                            options: yearOptions.map((y) => ({
                              value: `${y}`,
                              label: `${y}`,
                            })),
                            value: `${selectedYear}`,
                            onChange: (y) => {
                              setSelectedYear(Number(y));
                              setVelocityPage(1);
                            },
                            defaultValue: `${currentYear}`,
                          },
                        ]
                      : undefined
                }
                onReset={() => {
                  setPeriod('weekly');
                  setSelectedQuarter(
                    (Math.floor(new Date().getMonth() / 3) + 1) as 1 | 2 | 3 | 4,
                  );
                  setSelectedYear(currentYear);
                  setVelocityPage(1);
                }}
                loading={filtering}
              />

              {filtering ? (
                <View style={styles.filteringRow}>
                  <ActivityIndicator size="small" color={DS.colors.inkSecondary} />
                  <Text style={styles.filteringText}>Updating analytics...</Text>
                </View>
              ) : summary ? (
                <Text style={styles.rangeText}>{summary.dateRange.label}</Text>
              ) : null}
            </View>

            {/* Unified KPI Summary Card */}
            {summary ? (
              <View style={styles.kpiCard}>
                <View style={styles.kpiTopRow}>
                  <Text style={styles.kpiLabel}>Net Gain</Text>
                  <View
                    style={[
                      styles.statusPill,
                      summary.totals.isProfitable
                        ? styles.statusPillPositive
                        : styles.statusPillNegative,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        {
                          color: summary.totals.isProfitable
                            ? DS.colors.primaryDark
                            : DS.colors.danger,
                        },
                      ]}
                    >
                      {summary.totals.isProfitable ? 'Profitable' : 'Deficit'}
                    </Text>
                  </View>
                </View>

                <Text
                  style={[
                    styles.kpiHeroValue,
                    {
                      color: summary.totals.isProfitable
                        ? DS.colors.primary
                        : DS.colors.danger,
                    },
                  ]}
                >
                  {formatPHP(summary.totals.netGain)}
                </Text>

                <View style={styles.kpiDivider} />

                <View style={styles.kpiStripRow}>
                  <View style={styles.kpiStripCol}>
                    <Text style={styles.stripLabel}>Inflows</Text>
                    <Text style={styles.stripValue} numberOfLines={1}>
                      {formatPHP(summary.totals.totalInflows)}
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.kpiStripCol}>
                    <Text style={styles.stripLabel}>Restocked</Text>
                    <Text style={styles.stripValue} numberOfLines={1}>
                      {formatPHP(summary.totals.totalCapitalAdded)}
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.kpiStripCol}>
                    <Text style={styles.stripLabel}>Losses</Text>
                    <Text
                      style={[
                        styles.stripValue,
                        summary.totals.totalLosses > 0 && { color: DS.colors.danger },
                      ]}
                      numberOfLines={1}
                    >
                      {formatPHP(summary.totals.totalLosses)}
                    </Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.kpiCard}>
                <View style={styles.kpiTopRow}>
                  <Skeleton width={70} height={14} borderRadius={4} />
                  <Skeleton width={72} height={22} borderRadius={999} />
                </View>
                <Skeleton width={150} height={32} borderRadius={6} style={{ marginBottom: 16 }} />
                <View style={styles.kpiDivider} />
                <View style={styles.kpiStripRow}>
                  <Skeleton height={34} borderRadius={6} style={{ flex: 1 }} />
                  <Skeleton height={34} borderRadius={6} style={{ flex: 1 }} />
                  <Skeleton height={34} borderRadius={6} style={{ flex: 1 }} />
                </View>
              </View>
            )}

            {/* Chart Section */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Cash Flow</Text>
              {!summary ? (
                <View style={styles.chartSkeletonCard}>
                  <Skeleton width="100%" height={220} borderRadius={10} />
                </View>
              ) : summary.chartData.length > 0 ? (
                <MultiLineChart data={summary.chartData} height={240} />
              ) : (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No transactions for this period.</Text>
                </View>
              )}
            </View>

            {/* Products Movement Section */}
            <View style={styles.section}>
              <View style={styles.velocityHeaderRow}>
                <Text style={styles.sectionTitle}>Products</Text>
                <View style={styles.velocitySwitchTrack}>
                  <Pressable
                    onPress={() => {
                      setVelocityTab('fast');
                      setVelocityPage(1);
                    }}
                    style={[
                      styles.velocitySwitchBtn,
                      velocityTab === 'fast' && styles.velocitySwitchBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.velocitySwitchText,
                        velocityTab === 'fast' && styles.velocitySwitchTextActive,
                      ]}
                    >
                      Fast
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setVelocityTab('slow');
                      setVelocityPage(1);
                    }}
                    style={[
                      styles.velocitySwitchBtn,
                      velocityTab === 'slow' && styles.velocitySwitchBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.velocitySwitchText,
                        velocityTab === 'slow' && styles.velocitySwitchTextActive,
                      ]}
                    >
                      Slow
                    </Text>
                  </Pressable>
                </View>
              </View>

              {!summary ? (
                <View style={styles.listCard}>
                  {[1, 2, 3, 4].map((k, idx) => (
                    <View
                      key={k}
                      style={[styles.productRow, idx < 3 && styles.rowBorder]}
                    >
                      <Skeleton width={20} height={14} borderRadius={4} style={{ marginRight: 12 }} />
                      <View style={{ flex: 1 }}>
                        <Skeleton width={130} height={14} borderRadius={4} style={{ marginBottom: 6 }} />
                        <Skeleton width={90} height={11} borderRadius={4} />
                      </View>
                      <Skeleton width={64} height={28} borderRadius={6} />
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.listCard}>
                  {activeVelocityList.length === 0 ? (
                    <View style={styles.emptyBoxInner}>
                      <Text style={styles.emptyText}>
                        {velocityTab === 'fast'
                          ? 'No products sold in this period.'
                          : 'All products are moving well.'}
                      </Text>
                    </View>
                  ) : (
                    paginatedVelocityList.map((p, idx) => {
                      const rank = (velocityPage - 1) * PAGE_SIZE + idx + 1;
                      const isLast = idx === paginatedVelocityList.length - 1;
                      const capitalTiedUp = p.stock_quantity * p.cost_price;

                      return (
                        <Pressable
                          key={p.id}
                          onPress={() =>
                            router.push({
                              pathname: '/products/[id]',
                              params: { id: p.id.toString() },
                            })
                          }
                          style={({ pressed }) => [
                            styles.productRow,
                            !isLast && styles.rowBorder,
                            pressed && { backgroundColor: DS.colors.bg },
                          ]}
                        >
                          <Text style={styles.rankText}>{rank}</Text>
                          <View style={styles.productInfo}>
                            <Text style={styles.productName} numberOfLines={1}>
                              {p.name}
                            </Text>
                            <Text style={styles.productSub} numberOfLines={1}>
                              {p.category} · {p.stock_quantity} left
                            </Text>
                          </View>
                          <View style={styles.productStats}>
                            <Text
                              style={[
                                styles.statPrimary,
                                velocityTab === 'fast'
                                  ? { color: DS.colors.primaryDark }
                                  : { color: DS.colors.warningDark },
                              ]}
                            >
                              {p.quantitySold} sold
                            </Text>
                            <Text style={styles.statSecondary}>
                              {velocityTab === 'fast'
                                ? formatPHP(p.revenueCentavos)
                                : formatPHP(capitalTiedUp)}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })
                  )}
                </View>
              )}

              {activeVelocityList.length > PAGE_SIZE && (
                <Pagination
                  currentPage={velocityPage}
                  totalItems={activeVelocityList.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setVelocityPage}
                />
              )}
            </View>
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

  // Period Filter
  filterBlock: {
    marginBottom: 16,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 10,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: DS.colors.surface,
    ...DS.subtleShadow,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  segmentTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  subFilterRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  subPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: DS.radius.full,
    backgroundColor: DS.colors.surfaceSubtle,
  },
  subPillActive: {
    backgroundColor: DS.colors.activeSurface,
    borderWidth: 1,
    borderColor: '#9CA3AF',
  },
  subPillText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  subPillTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  filteringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    marginLeft: 2,
  },
  filteringText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  rangeText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkMuted,
    marginTop: 10,
    marginLeft: 2,
  },

  // Unified KPI Card
  kpiCard: {
    ...DS.card,
    padding: 20,
    marginBottom: 20,
  },
  kpiTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  kpiLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: DS.radius.full,
  },
  statusPillPositive: {
    backgroundColor: DS.colors.primarySoft,
  },
  statusPillNegative: {
    backgroundColor: DS.colors.dangerSoft,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  kpiHeroValue: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  kpiDivider: {
    height: 1,
    backgroundColor: DS.colors.divider,
    marginTop: 16,
    marginBottom: 14,
  },
  kpiStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  kpiStripCol: {
    flex: 1,
  },
  verticalDivider: {
    width: 1,
    height: 28,
    backgroundColor: DS.colors.divider,
  },
  stripLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: DS.colors.inkMuted,
    marginBottom: 2,
  },
  stripValue: {
    fontSize: 14,
    fontWeight: '600',
    color: DS.colors.ink,
  },

  // Sections
  section: {
    marginBottom: 22,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: DS.colors.ink,
    marginBottom: 10,
    marginLeft: 2,
  },
  chartSkeletonCard: {
    ...DS.card,
    padding: 16,
  },
  emptyBox: {
    ...DS.card,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBoxInner: {
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    color: DS.colors.inkMuted,
    fontSize: 13,
    fontWeight: '500',
  },

  // Velocity List
  velocityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  velocitySwitchTrack: {
    flexDirection: 'row',
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 8,
    padding: 2,
  },
  velocitySwitchBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 6,
  },
  velocitySwitchBtnActive: {
    backgroundColor: DS.colors.surface,
    ...DS.subtleShadow,
  },
  velocitySwitchText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  velocitySwitchTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  listCard: {
    ...DS.card,
    overflow: 'hidden',
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.divider,
  },
  rankText: {
    width: 24,
    fontSize: 12,
    fontWeight: '600',
    color: DS.colors.inkMuted,
  },
  productInfo: {
    flex: 1,
    marginRight: 12,
  },
  productName: {
    fontSize: 14,
    fontWeight: '600',
    color: DS.colors.ink,
    marginBottom: 2,
  },
  productSub: {
    fontSize: 12,
    color: DS.colors.inkMuted,
  },
  productStats: {
    alignItems: 'flex-end',
  },
  statPrimary: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
  },
  statSecondary: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
});

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, Stack } from 'expo-router';
import { FontAwesome5 } from '@expo/vector-icons';
import { MultiLineChart } from '@/components/analytics/multi-line-chart';
import { AppLayout } from '@/components/navigation/app-layout';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { FilterChips } from '@/components/ui/filter-chips';
import { FadeInCard } from '@/components/ui/motion';
import { Pagination } from '@/components/ui/pagination';
import { AnimatedProgressBar } from '@/components/ui/progress-bar';
import { Skeleton } from '@/components/ui/skeleton';
import { DS } from '@/constants/design-system';
import {
  AnalyticsRepository,
  type AnalyticsFilter,
  type AnalyticsPeriod,
  type AnalyticsSummary,
} from '@/database/repositories/analytics-repository';
import { supabase } from '@/lib/supabase';
import { formatPHP } from '@/utils/currency';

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
  const { settings, colors } = useAppSettings();
  const currentYear = new Date().getFullYear();

  const [sectionTab, setSectionTab] = useState<'sales' | 'products'>('sales');
  const [period, setPeriod] = useState<AnalyticsPeriod>('weekly');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    (Math.floor(new Date().getMonth() / 3) + 1) as 1 | 2 | 3 | 4,
  );

  const [refreshing, setRefreshing] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [velocityTab, setVelocityTab] = useState<'fast' | 'slow'>('fast');
  const [velocityPage, setVelocityPage] = useState(1);
  const hasLoadedOnceRef = useRef(false);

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
      Promise.resolve().then(() => {
        if (active) setFiltering(true);
      });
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

  const targetCentavos = Math.max(100, settings.monthlySalesTarget || 3000000);
  const currentInflows = summary?.totals.totalInflows ?? 0;
  const targetPct = Math.min(100, Math.round((currentInflows / targetCentavos) * 100));

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout activeTab="overview" title="Analytics">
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
            {/* Top Sales | Products Segmented Control */}
            <FadeInCard delay={0}>
              <View
                style={[
                  styles.topTabTrack,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Pressable
                  onPress={() => setSectionTab('sales')}
                  style={[
                    styles.topTabBtn,
                    sectionTab === 'sales' && { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.topTabText,
                      { color: sectionTab === 'sales' ? '#FFFFFF' : colors.inkSecondary },
                      sectionTab === 'sales' && styles.topTabTextActive,
                    ]}
                  >
                    Sales
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setSectionTab('products')}
                  style={[
                    styles.topTabBtn,
                    sectionTab === 'products' && { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.topTabText,
                      { color: sectionTab === 'products' ? '#FFFFFF' : colors.inkSecondary },
                      sectionTab === 'products' && styles.topTabTextActive,
                    ]}
                  >
                    Products
                  </Text>
                </Pressable>
              </View>

              {/* Single-Row Period Filter */}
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
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.filteringText, { color: colors.inkSecondary }]}>
                      Updating analytics...
                    </Text>
                  </View>
                ) : summary ? (
                  <Text style={[styles.rangeText, { color: colors.inkMuted }]}>
                    {summary.dateRange.label}
                  </Text>
                ) : null}
              </View>
            </FadeInCard>

            {sectionTab === 'sales' ? (
              <>
                {/* Sales Statistics Chart */}
                <FadeInCard delay={60} style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                    Sales Statistics
                  </Text>
                  {!summary ? (
                    <View
                      style={[
                        styles.chartSkeletonCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Skeleton width="100%" height={220} borderRadius={12} />
                    </View>
                  ) : summary.chartData.length > 0 ? (
                    <MultiLineChart data={summary.chartData} height={240} />
                  ) : (
                    <View
                      style={[
                        styles.emptyBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                        No transactions for this period.
                      </Text>
                    </View>
                  )}
                </FadeInCard>

                {/* Target Prediction Card */}
                <FadeInCard delay={110} style={styles.section}>
                  <View
                    style={[
                      styles.targetCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.targetHeader}>
                      <Text style={[styles.targetTitle, { color: colors.ink }]}>
                        Target Prediction
                      </Text>
                      <Pressable onPress={() => router.push('/settings')} hitSlop={8}>
                        <Text style={[styles.editGoalLink, { color: colors.primary }]}>
                          Edit Goal
                        </Text>
                      </Pressable>
                    </View>

                    <View
                      style={[
                        styles.targetInnerBox,
                        { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.targetAmount, { color: colors.ink }]}>
                        {formatPHP(targetCentavos)}
                      </Text>
                      <AnimatedProgressBar
                        progress={targetPct}
                        showPercent
                        height={12}
                        label={`${formatPHP(currentInflows)} reached`}
                        trackColor="#E4E4E7"
                        fillColor={colors.primary}
                      />
                    </View>
                  </View>
                </FadeInCard>

                {/* 2x2 Tinted KPI Grid */}
                <FadeInCard delay={150} style={styles.section}>
                  {summary ? (
                    <>
                      <View style={styles.bentoRow}>
                        <View
                          style={[
                            styles.tintCard,
                            {
                              backgroundColor: colors.primarySoft,
                              borderColor: colors.activeBorder,
                            },
                          ]}
                        >
                          <View style={[styles.tintIcon, { backgroundColor: colors.surface }]}>
                            <FontAwesome5 name="chart-line" size={13} color={colors.primary} />
                          </View>
                          <Text style={[styles.tintLabel, { color: colors.inkSecondary }]}>
                            Net Gain
                          </Text>
                          <Text
                            style={[
                              styles.tintValue,
                              {
                                color: summary.totals.isProfitable
                                  ? colors.primary
                                  : colors.danger,
                              },
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {formatPHP(summary.totals.netGain)}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.tintCard,
                            {
                              backgroundColor: colors.successSoft,
                              borderColor: '#C5E5D6',
                            },
                          ]}
                        >
                          <View style={[styles.tintIcon, { backgroundColor: colors.surface }]}>
                            <FontAwesome5 name="arrow-down" size={12} color={colors.success} />
                          </View>
                          <Text style={[styles.tintLabel, { color: colors.inkSecondary }]}>
                            Inflows
                          </Text>
                          <Text
                            style={[styles.tintValue, { color: colors.ink }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {formatPHP(summary.totals.totalInflows)}
                          </Text>
                        </View>
                      </View>

                      <View style={[styles.bentoRow, { marginBottom: 0 }]}>
                        <View
                          style={[
                            styles.tintCard,
                            {
                              backgroundColor: colors.surfaceSubtle,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <View style={[styles.tintIcon, { backgroundColor: colors.surface }]}>
                            <FontAwesome5
                              name="boxes"
                              size={12}
                              color={colors.inkSecondary}
                            />
                          </View>
                          <Text style={[styles.tintLabel, { color: colors.inkSecondary }]}>
                            Restocked
                          </Text>
                          <Text
                            style={[styles.tintValue, { color: colors.ink }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {formatPHP(summary.totals.totalCapitalAdded)}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.tintCard,
                            {
                              backgroundColor: colors.dangerSoft,
                              borderColor: '#F3C8C8',
                            },
                          ]}
                        >
                          <View style={[styles.tintIcon, { backgroundColor: colors.surface }]}>
                            <FontAwesome5 name="exclamation-circle" size={12} color={colors.danger} />
                          </View>
                          <Text style={[styles.tintLabel, { color: colors.inkSecondary }]}>
                            Losses
                          </Text>
                          <Text
                            style={[
                              styles.tintValue,
                              {
                                color:
                                  summary.totals.totalLosses > 0
                                    ? colors.danger
                                    : colors.ink,
                              },
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {formatPHP(summary.totals.totalLosses)}
                          </Text>
                        </View>
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={styles.bentoRow}>
                        <Skeleton height={110} borderRadius={18} style={{ flex: 1 }} />
                        <Skeleton height={110} borderRadius={18} style={{ flex: 1 }} />
                      </View>
                      <View style={[styles.bentoRow, { marginBottom: 0 }]}>
                        <Skeleton height={110} borderRadius={18} style={{ flex: 1 }} />
                        <Skeleton height={110} borderRadius={18} style={{ flex: 1 }} />
                      </View>
                    </>
                  )}
                </FadeInCard>
              </>
            ) : (
              /* Products Tab */
              <FadeInCard delay={60} style={styles.section}>
                <View style={styles.velocityHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                    Product Movement
                  </Text>
                  <View
                    style={[
                      styles.velocitySwitchTrack,
                      { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                    ]}
                  >
                    <Pressable
                      onPress={() => {
                        setVelocityTab('fast');
                        setVelocityPage(1);
                      }}
                      style={[
                        styles.velocitySwitchBtn,
                        velocityTab === 'fast' && { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.velocitySwitchText,
                          { color: velocityTab === 'fast' ? '#FFFFFF' : colors.inkSecondary },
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
                        velocityTab === 'slow' && { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.velocitySwitchText,
                          { color: velocityTab === 'slow' ? '#FFFFFF' : colors.inkSecondary },
                        ]}
                      >
                        Slow
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {!summary ? (
                  <View
                    style={[
                      styles.listCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {[1, 2, 3, 4].map((k, idx) => (
                      <View
                        key={k}
                        style={[
                          styles.productRow,
                          idx < 3 && { borderBottomWidth: 1, borderBottomColor: colors.divider },
                        ]}
                      >
                        <Skeleton width={24} height={14} borderRadius={4} style={{ marginRight: 12 }} />
                        <View style={{ flex: 1 }}>
                          <Skeleton width={130} height={14} borderRadius={4} style={{ marginBottom: 6 }} />
                          <Skeleton width={90} height={11} borderRadius={4} />
                        </View>
                        <Skeleton width={64} height={28} borderRadius={8} />
                      </View>
                    ))}
                  </View>
                ) : activeVelocityList.length === 0 ? (
                  <View
                    style={[
                      styles.emptyBox,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                      No product movement in this period.
                    </Text>
                  </View>
                ) : (
                  <>
                    <View
                      style={[
                        styles.listCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {paginatedVelocityList.map((item, idx) => {
                        const rank = (velocityPage - 1) * PAGE_SIZE + idx + 1;
                        return (
                          <Pressable
                            key={item.id}
                            onPress={() => router.push(`/products/${item.id}` as any)}
                            style={({ pressed }) => [
                              styles.productRow,
                              idx < paginatedVelocityList.length - 1 && {
                                borderBottomWidth: 1,
                                borderBottomColor: colors.divider,
                              },
                              pressed && { backgroundColor: colors.surfaceSubtle },
                            ]}
                          >
                            <View
                              style={[
                                styles.rankBadge,
                                {
                                  backgroundColor:
                                    rank <= 3 ? colors.primarySoft : colors.surfaceSubtle,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.rankText,
                                  { color: rank <= 3 ? colors.primary : colors.inkMuted },
                                ]}
                              >
                                {rank}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginRight: 10 }}>
                              <Text
                                style={[styles.productName, { color: colors.ink }]}
                                numberOfLines={1}
                              >
                                {item.name}
                              </Text>
                              <Text style={[styles.productSub, { color: colors.inkMuted }]}>
                                {item.category} · {item.stock_quantity} in stock
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.soldPill,
                                { backgroundColor: colors.primarySoft },
                              ]}
                            >
                              <Text style={[styles.soldPillText, { color: colors.primary }]}>
                                {item.quantitySold} sold
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Pagination
                      currentPage={velocityPage}
                      totalItems={activeVelocityList.length}
                      pageSize={PAGE_SIZE}
                      onPageChange={setVelocityPage}
                      itemName="products"
                    />
                  </>
                )}
              </FadeInCard>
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
  },
  content: {
    padding: 16,
    paddingBottom: 36,
  },
  inner: {
    width: '100%',
    maxWidth: DS.layout.maxWidth,
    alignSelf: 'center',
  },
  topTabTrack: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    marginBottom: 12,
    ...DS.subtleShadow,
  },
  topTabBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 10,
  },
  topTabText: {
    fontSize: 13,
    fontWeight: '600',
  },
  topTabTextActive: {
    fontWeight: '700',
  },
  filterBlock: {
    marginBottom: 14,
  },
  filteringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    marginLeft: 2,
  },
  filteringText: {
    fontSize: 12,
    fontWeight: '500',
  },
  rangeText: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 8,
    marginLeft: 2,
  },
  section: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    marginBottom: 10,
  },
  chartSkeletonCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  emptyBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '500',
  },

  // Target Prediction Card
  targetCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    ...DS.subtleShadow,
  },
  targetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  targetTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  editGoalLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  targetInnerBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  targetAmount: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.6,
    textAlign: 'center',
    marginBottom: 12,
  },

  // 2x2 Tinted KPI Grid
  bentoRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  tintCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 18,
    borderWidth: 1,
    padding: 15,
  },
  tintIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    ...DS.subtleShadow,
  },
  tintLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 3,
  },
  tintValue: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.4,
  },

  // Products Velocity
  velocityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  velocitySwitchTrack: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
  },
  velocitySwitchBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 8,
  },
  velocitySwitchText: {
    fontSize: 12,
    fontWeight: '700',
  },
  listCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    ...DS.subtleShadow,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rankText: {
    fontSize: 12,
    fontWeight: '700',
  },
  productName: {
    fontSize: 14,
    fontWeight: '600',
  },
  productSub: {
    fontSize: 11,
    marginTop: 2,
  },
  soldPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  soldPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
});

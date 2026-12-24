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
import { FontAwesome5 } from '@expo/vector-icons';
import { router, Stack, useFocusEffect } from 'expo-router';
import { AppLayout } from '@/components/navigation/app-layout';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { FadeInCard, ScalePressable } from '@/components/ui/motion';
import { Skeleton } from '@/components/ui/skeleton';
import { DS } from '@/constants/design-system';
import { DashboardRepository } from '@/database/repositories/dashboard-repository';
import { ProductRepository } from '@/database/repositories/product-repository';
import { supabase } from '@/lib/supabase';
import {
  type DashboardPeriod,
  type DashboardSummary,
  type Product,
} from '@/types/database';
import { formatPHP } from '@/utils/currency';

const PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

export default function DashboardScreen() {
  const { syncVersion } = useOffline();
  const { settings, colors } = useAppSettings();
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [period, setPeriod] = useState<DashboardPeriod>('today');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);

  const isFetchingRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);

  const fetchDashboardData = useCallback(
    async (
      targetPeriod: DashboardPeriod,
      mode: 'initial' | 'refresh' | 'silent' = 'silent',
    ) => {
      if (isFetchingRef.current && mode === 'silent') return;
      isFetchingRef.current = true;
      if (mode === 'refresh') setRefreshing(true);
      try {
        const [allProducts, summaryData] = await Promise.all([
          ProductRepository.getAll({ status: 'all' }),
          DashboardRepository.getSummary(targetPeriod),
        ]);
        setProducts(allProducts);
        setSummary(summaryData);
      } catch (err) {
        console.error('[Dashboard] Error loading data:', err);
      } finally {
        isFetchingRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    if (hasLoadedOnceRef.current) {
      Promise.resolve().then(() => {
        if (active) setFiltering(true);
      });
    }
    const run = async () => {
      try {
        const [allProducts, summaryData] = await Promise.all([
          ProductRepository.getAll({ status: 'all' }),
          DashboardRepository.getSummary(period),
        ]);
        if (!active) return;
        hasLoadedOnceRef.current = true;
        setProducts(allProducts);
        setSummary(summaryData);
      } catch (err) {
        console.error('[Dashboard] Error loading data:', err);
      } finally {
        if (active) {
          hasLoadedOnceRef.current = true;
          setLoading(false);
          setFiltering(false);
        }
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [period, syncVersion]);

  const periodRef = useRef(period);
  useEffect(() => {
    periodRef.current = period;
  }, [period]);

  const fetchDashboardDataRef = useRef(fetchDashboardData);
  useEffect(() => {
    fetchDashboardDataRef.current = fetchDashboardData;
  }, [fetchDashboardData]);

  useFocusEffect(
    useCallback(() => {
      fetchDashboardDataRef.current(periodRef.current, 'silent');
    }, []),
  );

  useEffect(() => {
    const channelId = `dashboard-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => fetchDashboardDataRef.current(periodRef.current, 'silent');
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sale_items' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'credit_transactions' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'credit_transaction_items' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_payments' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, reload)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const handleRefresh = useCallback(() => {
    fetchDashboardData(period, 'refresh');
  }, [fetchDashboardData, period]);

  const activeProducts = useMemo(
    () => products.filter((p) => Number(p.is_active) !== 0),
    [products],
  );
  const categoryCount = useMemo(() => {
    const set = new Set<string>();
    for (const p of activeProducts) {
      if (p.category) set.add(p.category);
    }
    return set.size;
  }, [activeProducts]);

  const restockItems = useMemo(() => {
    const out = activeProducts.filter((p) => p.stock_quantity <= 0);
    const low = activeProducts.filter(
      (p) => p.stock_quantity > 0 && p.stock_quantity <= p.minimum_stock,
    );
    return [...out, ...low];
  }, [activeProducts]);

  const netProfit = summary?.estimatedNetProfit ?? 0;
  const isProfitPositive = netProfit >= 0;

  const updatedLabel = useMemo(() => {
    const d = new Date();
    return `Updated ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  }, []);

  const renderSkeleton = () => (
    <View style={styles.skeletonWrap}>
      <Skeleton width="100%" height={42} borderRadius={12} style={{ marginBottom: 16 }} />
      <Skeleton width="100%" height={190} borderRadius={22} style={{ marginBottom: 16 }} />
      <View style={styles.quickRow}>
        <Skeleton height={48} borderRadius={14} style={{ flex: 1.4 }} />
        <Skeleton height={48} borderRadius={14} style={{ flex: 1 }} />
        <Skeleton height={48} borderRadius={14} style={{ flex: 1 }} />
      </View>
      <View style={styles.bentoRow}>
        <Skeleton height={122} borderRadius={18} style={styles.bentoHalf} />
        <Skeleton height={122} borderRadius={18} style={styles.bentoHalf} />
      </View>
      <View style={styles.bentoRow}>
        <Skeleton height={122} borderRadius={18} style={styles.bentoHalf} />
        <Skeleton height={122} borderRadius={18} style={styles.bentoHalf} />
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout activeTab="dashboard" title={settings.storeName}>
        <ScrollView
          style={[styles.container, { backgroundColor: colors.bg }]}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
        >
          <View style={styles.inner}>
            {loading && !summary ? (
              renderSkeleton()
            ) : (
              <>
                {/* Period Switcher */}
                <FadeInCard delay={0}>
                  <View
                    style={[
                      styles.segmentedTrack,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    {PERIODS.map((p) => {
                      const active = period === p.value;
                      return (
                        <Pressable
                          key={p.value}
                          onPress={() => {
                            if (period !== p.value) setPeriod(p.value);
                          }}
                          style={({ pressed }) => [
                            styles.segmentBtn,
                            active && { backgroundColor: colors.primary },
                            pressed && !active && { opacity: 0.7 },
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              { color: active ? '#FFFFFF' : colors.inkSecondary },
                              active && styles.segmentTextActive,
                            ]}
                          >
                            {p.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {filtering ? (
                    <View style={styles.filteringRow}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={[styles.filteringText, { color: colors.inkSecondary }]}>
                        Updating summary...
                      </Text>
                    </View>
                  ) : null}
                </FadeInCard>

                {/* Cash Received Hero Card */}
                <FadeInCard delay={50}>
                  <View
                    style={[
                      styles.heroCard,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <View pointerEvents="none" style={styles.heroDecorCircleLg} />
                    <View pointerEvents="none" style={styles.heroDecorCircleSm} />

                    <View style={styles.heroInner}>
                      <View style={styles.heroTopRow}>
                        <Text
                          style={[
                            styles.heroLabel,
                            { color: 'rgba(255, 255, 255, 0.88)' },
                          ]}
                        >
                          Cash Received
                        </Text>
                        <View
                          style={[
                            styles.netPill,
                            { backgroundColor: '#FFFFFF' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.netPillText,
                              {
                                color: isProfitPositive
                                  ? colors.success
                                  : colors.danger,
                              },
                            ]}
                          >
                            Net {isProfitPositive ? '+' : ''}
                            {formatPHP(netProfit)}
                          </Text>
                        </View>
                      </View>

                      <Text style={[styles.heroAmount, { color: '#FFFFFF' }]}>
                        {summary ? formatPHP(summary.totalCashReceived) : '₱0.00'}
                      </Text>

                      <View
                        style={[
                          styles.heroDivider,
                          { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
                        ]}
                      />

                      <View style={styles.heroSplitRow}>
                        <View style={styles.heroSplitCol}>
                          <Text
                            style={[
                              styles.splitLabel,
                              { color: 'rgba(255, 255, 255, 0.82)' },
                            ]}
                          >
                            Cash Sales
                          </Text>
                          <Text style={[styles.splitValue, { color: '#FFFFFF' }]}>
                            {summary ? formatPHP(summary.cashSalesAmount) : '₱0.00'}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.heroVertDivider,
                            { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
                          ]}
                        />
                        <View style={[styles.heroSplitCol, { paddingLeft: 16 }]}>
                          <Text
                            style={[
                              styles.splitLabel,
                              { color: 'rgba(255, 255, 255, 0.82)' },
                            ]}
                          >
                            Utang Paid
                          </Text>
                          <Text style={[styles.splitValue, { color: '#FFFFFF' }]}>
                            {summary ? formatPHP(summary.repaymentsAmount) : '₱0.00'}
                          </Text>
                        </View>
                      </View>

                      <Pressable
                        onPress={() => setShowBreakdown((prev) => !prev)}
                        style={[
                          styles.breakdownToggle,
                          { borderTopColor: 'rgba(255, 255, 255, 0.2)' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.breakdownToggleText,
                            { color: 'rgba(255, 255, 255, 0.92)' },
                          ]}
                        >
                          Profit breakdown
                        </Text>
                        <FontAwesome5
                          name={showBreakdown ? 'chevron-up' : 'chevron-down'}
                          size={10}
                          color="rgba(255, 255, 255, 0.88)"
                        />
                      </Pressable>

                      {showBreakdown && summary ? (
                        <View style={styles.breakdownBody}>
                          <View style={styles.breakdownRow}>
                            <Text
                              style={[
                                styles.breakdownLabel,
                                { color: 'rgba(255, 255, 255, 0.84)' },
                              ]}
                            >
                              Revenue
                            </Text>
                            <Text style={[styles.breakdownVal, { color: '#FFFFFF' }]}>
                              {formatPHP(summary.salesRevenue)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text
                              style={[
                                styles.breakdownLabel,
                                { color: 'rgba(255, 255, 255, 0.84)' },
                              ]}
                            >
                              Cost of Goods
                            </Text>
                            <Text
                              style={[
                                styles.breakdownValMuted,
                                { color: 'rgba(255, 255, 255, 0.92)' },
                              ]}
                            >
                              −{formatPHP(summary.costOfGoodsSold)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text
                              style={[
                                styles.breakdownLabel,
                                { color: 'rgba(255, 255, 255, 0.84)' },
                              ]}
                            >
                              Expenses
                            </Text>
                            <Text
                              style={[
                                styles.breakdownValMuted,
                                { color: 'rgba(255, 255, 255, 0.92)' },
                              ]}
                            >
                              −{formatPHP(summary.operatingExpenses)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text
                              style={[
                                styles.breakdownLabel,
                                { color: 'rgba(255, 255, 255, 0.84)' },
                              ]}
                            >
                              Losses
                            </Text>
                            <Text
                              style={[
                                styles.breakdownValMuted,
                                {
                                  color:
                                    summary.inventoryLosses > 0
                                      ? '#FEE2E2'
                                      : 'rgba(255, 255, 255, 0.92)',
                                },
                              ]}
                            >
                              −{formatPHP(summary.inventoryLosses)}
                            </Text>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </FadeInCard>

                {/* Quick Actions Strip */}
                <FadeInCard delay={100}>
                  <View style={styles.quickRow}>
                    <ScalePressable
                      onPress={() => router.push('/pos')}
                      style={[styles.quickPrimary, { backgroundColor: colors.primary }]}
                    >
                      <FontAwesome5 name="cash-register" size={13} color="#FFFFFF" />
                      <Text style={styles.quickPrimaryText}>New Sale</Text>
                    </ScalePressable>

                    <ScalePressable
                      onPress={() => router.push('/utang/new')}
                      style={[
                        styles.quickSecondary,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <FontAwesome5 name="plus" size={11} color={colors.primary} />
                      <Text style={[styles.quickSecondaryText, { color: colors.ink }]}>
                        Utang
                      </Text>
                    </ScalePressable>

                    <ScalePressable
                      onPress={() => router.push('/products/new')}
                      style={[
                        styles.quickSecondary,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <FontAwesome5 name="plus" size={11} color={colors.primary} />
                      <Text style={[styles.quickSecondaryText, { color: colors.ink }]}>
                        Product
                      </Text>
                    </ScalePressable>
                  </View>
                </FadeInCard>

                {/* 2x2 Bento KPI Grid */}
                <FadeInCard delay={150}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                      Store Overview
                    </Text>
                    <Pressable onPress={() => router.push('/overview')} hitSlop={8}>
                      <Text style={[styles.sectionLink, { color: colors.primary }]}>
                        Analytics →
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.bentoRow}>
                    <ScalePressable
                      onPress={() => router.push('/inventory')}
                      style={[
                        styles.bentoCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.bentoTop}>
                        <View style={[styles.bentoIcon, { backgroundColor: colors.primarySoft }]}>
                          <FontAwesome5 name="boxes" size={13} color={colors.primary} />
                        </View>
                        <Text
                          style={[styles.bentoLabel, { color: colors.inkSecondary }]}
                          numberOfLines={1}
                        >
                          Products
                        </Text>
                      </View>
                      <Text style={[styles.bentoValue, { color: colors.ink }]}>
                        {activeProducts.length}
                      </Text>
                      <Text style={[styles.bentoFoot, { color: colors.inkMuted }]}>
                        {updatedLabel}
                      </Text>
                    </ScalePressable>

                    <ScalePressable
                      onPress={() => router.push('/inventory')}
                      style={[
                        styles.bentoCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.bentoTop}>
                        <View
                          style={[
                            styles.bentoIcon,
                            { backgroundColor: colors.surfaceSubtle },
                          ]}
                        >
                          <FontAwesome5
                            name="tags"
                            size={12}
                            color={colors.inkSecondary}
                          />
                        </View>
                        <Text
                          style={[styles.bentoLabel, { color: colors.inkSecondary }]}
                          numberOfLines={1}
                        >
                          Categories
                        </Text>
                      </View>
                      <Text style={[styles.bentoValue, { color: colors.ink }]}>
                        {categoryCount}
                      </Text>
                      <Text style={[styles.bentoFoot, { color: colors.inkMuted }]}>
                        Active groups
                      </Text>
                    </ScalePressable>
                  </View>

                  <View style={[styles.bentoRow, { marginBottom: 14 }]}>
                    <ScalePressable
                      onPress={() => router.push('/utang/index')}
                      style={[
                        styles.bentoCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.bentoTop}>
                        <View style={[styles.bentoIcon, { backgroundColor: colors.dangerSoft }]}>
                          <FontAwesome5 name="book-open" size={12} color={colors.danger} />
                        </View>
                        <Text
                          style={[styles.bentoLabel, { color: colors.inkSecondary }]}
                          numberOfLines={1}
                        >
                          Unpaid Utang
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.bentoValue,
                          {
                            color:
                              (summary?.totalOutstandingUtang ?? 0) > 0
                                ? colors.danger
                                : colors.ink,
                          },
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        {summary ? formatPHP(summary.totalOutstandingUtang) : '₱0.00'}
                      </Text>
                      <Text style={[styles.bentoFoot, { color: colors.inkMuted }]}>
                        {summary?.unpaidCustomersCount ?? 0} unpaid
                      </Text>
                    </ScalePressable>

                    <ScalePressable
                      onPress={() => router.push('/inventory')}
                      style={[
                        styles.bentoCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.bentoTop}>
                        <View
                          style={[
                            styles.bentoIcon,
                            {
                              backgroundColor:
                                restockItems.length > 0
                                  ? colors.warningSoft
                                  : colors.successSoft,
                            },
                          ]}
                        >
                          <FontAwesome5
                            name={
                              restockItems.length > 0
                                ? 'exclamation-triangle'
                                : 'check-circle'
                            }
                            size={12}
                            color={
                              restockItems.length > 0 ? colors.warning : colors.success
                            }
                          />
                        </View>
                        <Text
                          style={[styles.bentoLabel, { color: colors.inkSecondary }]}
                          numberOfLines={1}
                        >
                          Low Stock
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.bentoValue,
                          {
                            color:
                              restockItems.length > 0 ? colors.warningDark : colors.success,
                          },
                        ]}
                      >
                        {restockItems.length}
                      </Text>
                      <Text style={[styles.bentoFoot, { color: colors.inkMuted }]}>
                        {restockItems.length > 0 ? 'Needs restock' : 'All stocked'}
                      </Text>
                    </ScalePressable>
                  </View>
                </FadeInCard>

                {/* Low Stock Preview */}
                {restockItems.length > 0 ? (
                  <FadeInCard delay={200}>
                    <View style={[styles.sectionHeaderRow, { marginTop: 6 }]}>
                      <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                        Restock Queue
                      </Text>
                      <Pressable onPress={() => router.push('/inventory')} hitSlop={8}>
                        <Text style={[styles.sectionLink, { color: colors.primary }]}>
                          See All →
                        </Text>
                      </Pressable>
                    </View>
                    <View
                      style={[
                        styles.restockCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {restockItems.slice(0, 3).map((item, idx) => {
                        const isOut = item.stock_quantity <= 0;
                        return (
                          <Pressable
                            key={item.id}
                            onPress={() => router.push(`/products/${item.id}` as any)}
                            style={({ pressed }) => [
                              styles.restockRow,
                              idx < Math.min(3, restockItems.length) - 1 && {
                                borderBottomWidth: 1,
                                borderBottomColor: colors.divider,
                              },
                              pressed && { backgroundColor: colors.surfaceSubtle },
                            ]}
                          >
                            <View
                              style={[
                                styles.restockNumberBadge,
                                {
                                  backgroundColor: isOut
                                    ? colors.dangerSoft
                                    : colors.warningSoft,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.restockNumberText,
                                  {
                                    color: isOut ? colors.danger : colors.warningDark,
                                  },
                                ]}
                              >
                                {idx + 1}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginRight: 10 }}>
                              <Text
                                style={[styles.restockName, { color: colors.ink }]}
                                numberOfLines={1}
                              >
                                {item.name}
                              </Text>
                              <Text style={[styles.restockCat, { color: colors.inkMuted }]}>
                                {item.category}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.stockPill,
                                {
                                  backgroundColor: isOut
                                    ? colors.dangerSoft
                                    : colors.warningSoft,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.stockPillText,
                                  {
                                    color: isOut ? colors.danger : colors.warningDark,
                                  },
                                ]}
                              >
                                {isOut ? 'Out' : `${item.stock_quantity} left`}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </FadeInCard>
                ) : null}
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
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  inner: {
    width: '100%',
    maxWidth: DS.layout.dashboardMaxWidth,
    alignSelf: 'center',
  },
  skeletonWrap: {
    gap: 4,
  },

  // Segmented Period Track
  segmentedTrack: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    marginBottom: 14,
    ...DS.subtleShadow,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 10,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '600',
  },
  segmentTextActive: {
    fontWeight: '700',
  },
  filteringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 10,
  },
  filteringText: {
    fontSize: 12,
    fontWeight: '500',
  },

  // Hero Card
  heroCard: {
    borderRadius: 22,
    overflow: 'hidden',
    marginBottom: 14,
    position: 'relative',
    ...DS.floatingShadow,
  },
  heroDecorCircleLg: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    top: -65,
    right: -45,
  },
  heroDecorCircleSm: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    bottom: -35,
    left: -25,
  },
  heroInner: {
    padding: 20,
    position: 'relative',
    zIndex: 1,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  heroLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  netPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  netPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  heroAmount: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    marginBottom: 16,
  },
  heroDivider: {
    height: 1,
    marginBottom: 14,
  },
  heroSplitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroSplitCol: {
    flex: 1,
  },
  heroVertDivider: {
    width: 1,
    height: 30,
  },
  splitLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 2,
  },
  splitValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  breakdownToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  breakdownToggleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  breakdownBody: {
    marginTop: 10,
    gap: 6,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: 12,
  },
  breakdownVal: {
    fontSize: 12,
    fontWeight: '700',
  },
  breakdownValMuted: {
    fontSize: 12,
    fontWeight: '600',
  },

  // Quick Actions
  quickRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  quickPrimary: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    ...DS.subtleShadow,
  },
  quickPrimaryText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  quickSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    ...DS.subtleShadow,
  },
  quickSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
  },

  // Section Headers
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  sectionLink: {
    fontSize: 12,
    fontWeight: '700',
  },

  // 2x2 Bento Grid
  bentoRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  bentoHalf: {
    flex: 1,
    minWidth: 0,
  },
  bentoCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 18,
    borderWidth: 1,
    padding: 15,
    ...DS.subtleShadow,
  },
  bentoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  bentoIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bentoLabel: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  bentoValue: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  bentoFoot: {
    fontSize: 11,
    fontWeight: '500',
  },

  // Restock Preview
  restockCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    ...DS.subtleShadow,
  },
  restockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  restockNumberBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  restockNumberText: {
    fontSize: 12,
    fontWeight: '700',
  },
  restockName: {
    fontSize: 14,
    fontWeight: '600',
  },
  restockCat: {
    fontSize: 11,
    marginTop: 2,
  },
  stockPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  stockPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
});

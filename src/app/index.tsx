import { AppLayout } from "@/components/navigation/app-layout";
import { AppButton } from "@/components/ui/app-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useOffline } from "@/components/offline/offline-provider";
import { DS } from "@/constants/design-system";
import { DashboardRepository } from "@/database/repositories/dashboard-repository";
import { ProductRepository } from "@/database/repositories/product-repository";
import { supabase } from "@/lib/supabase";
import {
  type DashboardPeriod,
  type DashboardSummary,
  type Product,
} from "@/types/database";
import { formatPHP } from "@/utils/currency";
import { FontAwesome5 } from "@expo/vector-icons";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

const PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

export default function DashboardScreen() {
  const { syncVersion } = useOffline();
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const [storeName, setStoreName] = useState("My Sari-Sari Store");
  const [products, setProducts] = useState<Product[]>([]);
  const [period, setPeriod] = useState<DashboardPeriod>("today");
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);

  const isFetchingRef = useRef(false);

  const fetchStoreName = async (): Promise<string> => {
    try {
      const { data } = await supabase
        .from("store_settings")
        .select("value")
        .eq("key", "store_name")
        .maybeSingle();
      return data?.value || "My Sari-Sari Store";
    } catch {
      return "My Sari-Sari Store";
    }
  };

  const fetchDashboardData = useCallback(
    async (
      targetPeriod: DashboardPeriod,
      mode: "initial" | "refresh" | "silent" = "silent",
    ) => {
      if (isFetchingRef.current && mode === "silent") return;
      isFetchingRef.current = true;
      if (mode === "refresh") setRefreshing(true);
      try {
        const [name, allProducts, summaryData] = await Promise.all([
          fetchStoreName(),
          ProductRepository.getAll({ status: "all" }),
          DashboardRepository.getSummary(targetPeriod),
        ]);
        if (name) setStoreName(name);
        setProducts(allProducts);
        setSummary(summaryData);
      } catch (err) {
        console.error("[Dashboard] Error loading data:", err);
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
      setFiltering(true);
    }
    const run = async () => {
      try {
        const [name, allProducts, summaryData] = await Promise.all([
          fetchStoreName(),
          ProductRepository.getAll({ status: "all" }),
          DashboardRepository.getSummary(period),
        ]);
        if (!active) return;
        hasLoadedOnceRef.current = true;
        if (name) setStoreName(name);
        setProducts(allProducts);
        setSummary(summaryData);
      } catch (err) {
        console.error("[Dashboard] Error loading data:", err);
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
      fetchDashboardDataRef.current(periodRef.current, "silent");
    }, []),
  );

  // Supabase Real-time sync
  useEffect(() => {
    const channelId = `dashboard-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () =>
      fetchDashboardDataRef.current(periodRef.current, "silent");
    const channel = supabase
      .channel(channelId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sales" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sale_items" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "stock_movements" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "customers" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "credit_transactions" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "credit_transaction_items" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "customer_payments" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "expenses" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "store_settings" },
        reload,
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const handleRefresh = useCallback(() => {
    fetchDashboardData(period, "refresh");
  }, [fetchDashboardData, period]);

  const totalProducts = products.length;
  const restockItems = useMemo(() => {
    const out = products.filter((p) => p.stock_quantity <= 0);
    const low = products.filter(
      (p) => p.stock_quantity > 0 && p.stock_quantity <= p.minimum_stock,
    );
    return [...out, ...low];
  }, [products]);

  const netProfit = summary?.estimatedNetProfit ?? 0;
  const isProfitPositive = netProfit >= 0;

  const renderSkeleton = () => (
    <View style={styles.skeletonWrap}>
      <Skeleton
        width="100%"
        height={40}
        borderRadius={10}
        style={{ marginBottom: 16 }}
      />
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <Skeleton width={100} height={14} borderRadius={4} />
          <Skeleton width={90} height={24} borderRadius={999} />
        </View>
        <Skeleton
          width={180}
          height={36}
          borderRadius={6}
          style={{ marginBottom: 20 }}
        />
        <View style={styles.heroDivider} />
        <View style={styles.heroSplitRow}>
          <View style={{ flex: 1 }}>
            <Skeleton
              width={70}
              height={12}
              borderRadius={4}
              style={{ marginBottom: 6 }}
            />
            <Skeleton width={100} height={20} borderRadius={4} />
          </View>
          <View style={{ flex: 1 }}>
            <Skeleton
              width={70}
              height={12}
              borderRadius={4}
              style={{ marginBottom: 6 }}
            />
            <Skeleton width={100} height={20} borderRadius={4} />
          </View>
        </View>
      </View>
      <View style={styles.quickRow}>
        <Skeleton height={44} borderRadius={10} style={{ flex: 1.3 }} />
        <Skeleton height={44} borderRadius={10} style={{ flex: 1 }} />
        <Skeleton height={44} borderRadius={10} style={{ flex: 1 }} />
      </View>
      <View style={styles.snapshotRow}>
        <Skeleton height={92} borderRadius={14} style={{ flex: 1 }} />
        <Skeleton height={92} borderRadius={14} style={{ flex: 1 }} />
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout activeTab="dashboard" title={storeName}>
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[DS.colors.primary]}
            />
          }
        >
          <View style={styles.inner}>
            {loading && !summary ? (
              renderSkeleton()
            ) : (
              <>
                {/* Period Segmented Control */}
                <View style={styles.segmentedTrack}>
                  {PERIODS.map((p) => {
                    const active = period === p.value;
                    return (
                      <Pressable
                        key={p.value}
                        onPress={() => {
                          if (period !== p.value) {
                            setPeriod(p.value);
                          }
                        }}
                        style={[
                          styles.segmentBtn,
                          active && styles.segmentBtnActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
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
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    <ActivityIndicator size="small" color={DS.colors.inkSecondary} />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "500",
                        color: DS.colors.inkSecondary,
                      }}
                    >
                      Updating summary...
                    </Text>
                  </View>
                ) : null}

                {/* Primary Cash Summary Card */}
                <View style={styles.heroCard}>
                  <View style={styles.heroTopRow}>
                    <Text style={styles.heroLabel}>Cash Received</Text>
                    <View
                      style={[
                        styles.netPill,
                        isProfitPositive
                          ? styles.netPillPositive
                          : styles.netPillNegative,
                      ]}
                    >
                      <Text
                        style={[
                          styles.netPillText,
                          isProfitPositive
                            ? styles.netPillTextPositive
                            : styles.netPillTextNegative,
                        ]}
                      >
                        Net {isProfitPositive ? "+" : ""}
                        {formatPHP(netProfit)}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.heroAmount}>
                    {summary ? formatPHP(summary.totalCashReceived) : "₱0.00"}
                  </Text>

                  <View style={styles.heroDivider} />

                  <View style={styles.heroSplitRow}>
                    <View style={styles.heroSplitCol}>
                      <Text style={styles.splitLabel}>Cash Sales</Text>
                      <Text style={styles.splitValue}>
                        {summary ? formatPHP(summary.cashSalesAmount) : "₱0.00"}
                      </Text>
                    </View>
                    <View style={styles.verticalDivider} />
                    <View style={[styles.heroSplitCol, { paddingLeft: 16 }]}>
                      <Text style={styles.splitLabel}>Utang (Paid)</Text>
                      <Text style={styles.splitValue}>
                        {summary
                          ? formatPHP(summary.repaymentsAmount)
                          : "₱0.00"}
                      </Text>
                    </View>
                  </View>

                  {/* Collapsible Profit Breakdown */}
                  <Pressable
                    onPress={() => setShowBreakdown((prev) => !prev)}
                    style={styles.breakdownToggle}
                  >
                    <Text style={styles.breakdownToggleText}>
                      Profit breakdown
                    </Text>
                    <FontAwesome5
                      name={showBreakdown ? "chevron-up" : "chevron-down"}
                      size={11}
                      color={DS.colors.inkMuted}
                    />
                  </Pressable>

                  {showBreakdown && summary && (
                    <View style={styles.breakdownBody}>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Revenue</Text>
                        <Text style={styles.breakdownVal}>
                          {formatPHP(summary.salesRevenue)}
                        </Text>
                      </View>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Cost of Goods</Text>
                        <Text style={styles.breakdownValMuted}>
                          −{formatPHP(summary.costOfGoodsSold)}
                        </Text>
                      </View>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Expenses</Text>
                        <Text style={styles.breakdownValMuted}>
                          −{formatPHP(summary.operatingExpenses)}
                        </Text>
                      </View>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Losses</Text>
                        <Text
                          style={[
                            styles.breakdownValMuted,
                            summary.inventoryLosses > 0 && {
                              color: DS.colors.danger,
                            },
                          ]}
                        >
                          −{formatPHP(summary.inventoryLosses)}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>

                {/* Quick Actions Strip */}
                <View style={styles.quickRow}>
                  <Pressable
                    onPress={() => router.push("/pos")}
                    style={({ pressed }) => [
                      styles.quickPrimary,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <FontAwesome5
                      name="cash-register"
                      size={13}
                      color="#FFFFFF"
                    />
                    <Text style={styles.quickPrimaryText}>New Sale</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => router.push("/utang/new")}
                    style={({ pressed }) => [
                      styles.quickSecondary,
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <FontAwesome5 name="plus" size={11} color={DS.colors.ink} />
                    <Text style={styles.quickSecondaryText}>Utang</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => router.push("/products/new")}
                    style={({ pressed }) => [
                      styles.quickSecondary,
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <FontAwesome5 name="plus" size={11} color={DS.colors.ink} />
                    <Text style={styles.quickSecondaryText}>Product</Text>
                  </Pressable>
                </View>

                {/* Store Snapshot — 2 Minimal Cards */}
                <View style={styles.snapshotRow}>
                  <Pressable
                    onPress={() => router.push("/utang/index")}
                    style={({ pressed }) => [
                      styles.snapshotCard,
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Text style={styles.snapshotLabel}>Unpaid Utang</Text>
                    <Text
                      style={[
                        styles.snapshotValue,
                        (summary?.totalOutstandingUtang ?? 0) > 0 && {
                          color: DS.colors.danger,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {summary
                        ? formatPHP(summary.totalOutstandingUtang)
                        : "₱0.00"}
                    </Text>
                    <Text style={styles.snapshotCaption}>
                      {summary?.unpaidCustomersCount ?? 0} unpaid
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => router.push("/inventory")}
                    style={({ pressed }) => [
                      styles.snapshotCard,
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Text style={styles.snapshotLabel}>Inventory</Text>
                    <Text style={styles.snapshotValue} numberOfLines={1}>
                      {totalProducts} items
                    </Text>
                    <Text
                      style={[
                        styles.snapshotCaption,
                        restockItems.length > 0 && {
                          color: DS.colors.warningDark,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {restockItems.length > 0
                        ? `${restockItems.length} need restock`
                        : summary
                          ? formatPHP(summary.totalInventoryCostValue)
                          : "₱0.00"}
                    </Text>
                  </Pressable>
                </View>

                {/* Restock Needed (up to 3 items) */}
                {restockItems.length > 0 && (
                  <View style={styles.section}>
                    <View style={styles.sectionHeader}>
                      <Text style={styles.sectionTitle}>Needs Restock</Text>
                      <Pressable
                        onPress={() => router.push("/inventory")}
                        hitSlop={8}
                      >
                        <Text style={styles.sectionLink}>View all</Text>
                      </Pressable>
                    </View>

                    <View style={styles.listCard}>
                      {restockItems.slice(0, 3).map((item, idx) => {
                        const isOut = item.stock_quantity <= 0;
                        const isLast =
                          idx === Math.min(restockItems.length, 3) - 1;
                        return (
                          <Pressable
                            key={item.id}
                            onPress={() =>
                              router.push({
                                pathname: "/products/[id]",
                                params: { id: item.id.toString() },
                              })
                            }
                            style={({ pressed }) => [
                              styles.restockRow,
                              !isLast && styles.rowBorder,
                              pressed && { backgroundColor: DS.colors.bg },
                            ]}
                          >
                            <Text style={styles.restockName} numberOfLines={1}>
                              {item.name}
                            </Text>
                            <View style={styles.restockRight}>
                              <Text
                                style={[
                                  styles.restockStatus,
                                  {
                                    color: isOut
                                      ? DS.colors.danger
                                      : DS.colors.warningDark,
                                  },
                                ]}
                              >
                                {isOut ? "Out" : `${item.stock_quantity} left`}
                              </Text>
                              <FontAwesome5
                                name="chevron-right"
                                size={10}
                                color={DS.colors.inkMuted}
                              />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {/* Minimal Empty State */}
                {totalProducts === 0 && !loading && (
                  <View style={styles.emptyCard}>
                    <Text style={styles.emptyTitle}>
                      Add your first product
                    </Text>
                    <Text style={styles.emptySubtitle}>
                      Start building your inventory to record sales and track
                      profit.
                    </Text>
                    <AppButton
                      onPress={() => router.push("/products/new")}
                      title="Add Product"
                      icon={
                        <FontAwesome5 name="plus" size={12} color="#FFFFFF" />
                      }
                      size="md"
                    />
                  </View>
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
    width: "100%",
    maxWidth: DS.layout.dashboardMaxWidth,
    alignSelf: "center",
  },
  skeletonWrap: {
    paddingTop: 4,
  },

  // Segmented Control
  segmentedTrack: {
    flexDirection: "row",
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 10,
    padding: 3,
    marginBottom: 16,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    backgroundColor: DS.colors.surface,
    ...DS.subtleShadow,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
  },
  segmentTextActive: {
    color: DS.colors.ink,
    fontWeight: "600",
  },

  // Primary Cash Summary Card
  heroCard: {
    ...DS.card,
    padding: 20,
    marginBottom: 12,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  heroLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
  },
  netPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: DS.radius.full,
  },
  netPillPositive: {
    backgroundColor: DS.colors.primarySoft,
  },
  netPillNegative: {
    backgroundColor: DS.colors.dangerSoft,
  },
  netPillText: {
    fontSize: 12,
    fontWeight: "600",
  },
  netPillTextPositive: {
    color: DS.colors.primaryDark,
  },
  netPillTextNegative: {
    color: DS.colors.danger,
  },
  heroAmount: {
    fontSize: 32,
    fontWeight: "700",
    color: DS.colors.ink,
    letterSpacing: -0.6,
  },
  heroDivider: {
    height: 1,
    backgroundColor: DS.colors.divider,
    marginTop: 18,
    marginBottom: 14,
  },
  heroSplitRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  heroSplitCol: {
    flex: 1,
  },
  verticalDivider: {
    width: 1,
    height: 28,
    backgroundColor: DS.colors.divider,
  },
  splitLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
    marginBottom: 2,
  },
  splitValue: {
    fontSize: 16,
    fontWeight: "600",
    color: DS.colors.ink,
    letterSpacing: -0.2,
  },
  breakdownToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: DS.colors.divider,
  },
  breakdownToggleText: {
    fontSize: 13,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
  },
  breakdownBody: {
    marginTop: 10,
    gap: 8,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  breakdownLabel: {
    fontSize: 13,
    color: DS.colors.inkSecondary,
  },
  breakdownVal: {
    fontSize: 13,
    fontWeight: "600",
    color: DS.colors.ink,
  },
  breakdownValMuted: {
    fontSize: 13,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
  },

  // Quick Actions
  quickRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
  },
  quickPrimary: {
    flex: 1.3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: DS.colors.primary,
    paddingVertical: 12,
    borderRadius: 10,
  },
  quickPrimaryText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  quickSecondary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: DS.colors.surface,
    borderWidth: 1,
    borderColor: DS.colors.border,
    paddingVertical: 12,
    borderRadius: 10,
  },
  quickSecondaryText: {
    fontSize: 13,
    fontWeight: "600",
    color: DS.colors.ink,
  },

  // Snapshot 2-col
  snapshotRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 20,
  },
  snapshotCard: {
    flex: 1,
    ...DS.card,
    padding: 16,
  },
  snapshotLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
    marginBottom: 6,
  },
  snapshotValue: {
    fontSize: 20,
    fontWeight: "700",
    color: DS.colors.ink,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  snapshotCaption: {
    fontSize: 12,
    color: DS.colors.inkMuted,
    fontWeight: "500",
  },

  // Restock Section
  section: {
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: DS.colors.ink,
  },
  sectionLink: {
    fontSize: 13,
    fontWeight: "500",
    color: DS.colors.primary,
  },
  listCard: {
    ...DS.card,
    overflow: "hidden",
  },
  restockRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.divider,
  },
  restockName: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
    color: DS.colors.ink,
    marginRight: 12,
  },
  restockRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  restockStatus: {
    fontSize: 12,
    fontWeight: "600",
  },

  // Empty State
  emptyCard: {
    ...DS.card,
    padding: 28,
    alignItems: "center",
    marginTop: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: DS.colors.ink,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: DS.colors.inkSecondary,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 18,
    maxWidth: 280,
  },
});

import { FontAwesome, FontAwesome5 } from "@expo/vector-icons";
import { router, useNavigation } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DS } from "@/constants/design-system";
import { useOffline } from "@/components/offline/offline-provider";

export type NavTab =
  | "dashboard"
  | "overview"
  | "pos"
  | "cashier"
  | "cash-history"
  | "utang"
  | "inventory"
  | "stock-history"
  | "products/new";

interface NavItemConfig {
  id: NavTab;
  label: string;
  route: string;
  icon: string;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: "dashboard", label: "Home", route: "/", icon: "home" },
  {
    id: "overview",
    label: "Analytics",
    route: "/overview",
    icon: "chart-line",
  },
  { id: "pos", label: "POS", route: "/pos", icon: "cash-register" },
  { id: "cashier", label: "Wallet", route: "/cashier", icon: "wallet" },
  {
    id: "cash-history",
    label: "Cash History",
    route: "/cash-history",
    icon: "receipt",
  },
  { id: "utang", label: "Utang", route: "/utang/index", icon: "book-open" },
  { id: "inventory", label: "Inventory", route: "/inventory", icon: "boxes" },
  {
    id: "stock-history",
    label: "Stock History",
    route: "/stock-history",
    icon: "history",
  },
];

interface AppLayoutProps {
  activeTab?: NavTab;
  title?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

export function AppLayout({
  activeTab,
  title,
  headerRight,
  children,
}: AppLayoutProps) {
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerRendered, setDrawerRendered] = useState(false);
  const { isOnline, pendingCount, isCheckingConnection, openSyncModal, checkConnectivity } = useOffline();

  const [tabOpacity] = useState(() => new Animated.Value(0));
  const [tabTranslateY] = useState(() => new Animated.Value(8));
  const [drawerTranslateX] = useState(() => new Animated.Value(-300));
  const [drawerOverlayOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    tabOpacity.setValue(0);
    tabTranslateY.setValue(8);
    Animated.parallel([
      Animated.timing(tabOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(tabTranslateY, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [activeTab, tabOpacity, tabTranslateY]);

  useEffect(() => {
    if (menuOpen && drawerRendered) {
      drawerTranslateX.setValue(-300);
      drawerOverlayOpacity.setValue(0);
      Animated.parallel([
        Animated.timing(drawerTranslateX, {
          toValue: 0,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(drawerOverlayOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (!menuOpen && drawerRendered) {
      Animated.parallel([
        Animated.timing(drawerTranslateX, {
          toValue: -300,
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(drawerOverlayOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setDrawerRendered(false);
      });
    }
  }, [menuOpen, drawerRendered, drawerTranslateX, drawerOverlayOpacity]);

  const showBackArrow =
    navigation.canGoBack() || (activeTab !== undefined && activeTab !== "dashboard");

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else if (activeTab !== "dashboard") {
      router.replace("/");
    }
  };

  const renderStatusBanner = () => {
    if (isOnline && pendingCount === 0) return null;

    if (!isOnline) {
      return (
        <View style={styles.offlineBanner}>
          <View style={styles.bannerLeft}>
            <FontAwesome5 name="exclamation-triangle" size={12} color={DS.colors.warningDark} />
            <Text style={styles.offlineBannerText} numberOfLines={1}>
              {pendingCount > 0
                ? `Offline · ${pendingCount} saved locally`
                : "You are offline · Saving locally"}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              checkConnectivity().catch(() => {});
            }}
            disabled={isCheckingConnection}
            style={[styles.offlineRetryBtn, isCheckingConnection && { opacity: 0.7 }]}
            hitSlop={6}
          >
            {isCheckingConnection ? (
              <View style={styles.retryRow}>
                <ActivityIndicator size="small" color={DS.colors.warningDark} style={{ transform: [{ scale: 0.7 }] }} />
                <Text style={styles.offlineRetryText}>Checking...</Text>
              </View>
            ) : (
              <Text style={styles.offlineRetryText}>Retry</Text>
            )}
          </Pressable>
        </View>
      );
    }

    return (
      <Pressable onPress={openSyncModal} style={styles.pendingBanner}>
        <View style={styles.bannerLeft}>
          <FontAwesome5 name="cloud-upload-alt" size={12} color={DS.colors.primaryDark} />
          <Text style={styles.pendingBannerText} numberOfLines={1}>
            {pendingCount} local {pendingCount === 1 ? "change" : "changes"} ready to sync
          </Text>
        </View>
        <View style={styles.pendingSyncPill}>
          <Text style={styles.pendingSyncPillText}>Sync Now</Text>
        </View>
      </Pressable>
    );
  };

  const handleNavigate = (route: string) => {
    setMenuOpen(false);
    if (route === "/") {
      router.replace("/");
    } else {
      router.push(route as any);
    }
  };

  const renderNavList = () =>
    NAV_ITEMS.map((item) => {
      const isActive = activeTab === item.id;
      return (
        <Pressable
          key={item.id}
          onPress={() => handleNavigate(item.route)}
          style={({ pressed }) => [
            styles.navItem,
            isActive && styles.navItemActive,
            pressed && { opacity: 0.75 },
          ]}
        >
          <View style={styles.navIconWrap}>
            <FontAwesome5
              name={item.icon}
              size={14}
              color={isActive ? DS.colors.primary : DS.colors.inkSecondary}
            />
          </View>
          <Text
            style={[styles.navLabel, isActive && styles.navLabelActive]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
        </Pressable>
      );
    });

  const renderAddProductCta = () => (
    <Pressable
      onPress={() => handleNavigate("/products/new")}
      style={({ pressed }) => [
        styles.addProductBtn,
        pressed && { opacity: 0.85 },
      ]}
    >
      <FontAwesome5 name="plus" size={12} color="#FFFFFF" />
      <Text style={styles.addProductBtnText}>Add Product</Text>
    </Pressable>
  );

  const renderSidebar = () => (
    <View style={styles.sidebar}>
      <Pressable
        onPress={() => handleNavigate("/")}
        style={({ pressed }) => [styles.sidebarBrand, pressed && { opacity: 0.75 }]}
      >
        <View style={styles.brandIcon}>
          <FontAwesome5 name="store" size={14} color="#FFFFFF" />
        </View>
        <Text style={styles.brandTitle}>Sari POS</Text>
      </Pressable>

      <ScrollView style={styles.navScroll} showsVerticalScrollIndicator={false}>
        {renderNavList()}
      </ScrollView>

      <View style={styles.sidebarFooter}>{renderAddProductCta()}</View>
    </View>
  );

  const renderMobileMenuBar = () => (
    <View style={styles.menuBar}>
      <Pressable
        onPress={() => {
          setDrawerRendered(true);
          setMenuOpen(true);
        }}
        style={({ pressed }) => [
          styles.menuButton,
          pressed && styles.menuButtonPressed,
        ]}
        accessibilityLabel="Open navigation menu"
        hitSlop={6}
      >
        <FontAwesome5 name="bars" size={17} color={DS.colors.ink} />
      </Pressable>

      <Pressable
        onPress={handleBack}
        style={({ pressed }) => [
          styles.menuBarTitleBtn,
          pressed && showBackArrow && { opacity: 0.65 },
        ]}
        accessibilityRole={showBackArrow ? "button" : undefined}
        accessibilityLabel={showBackArrow ? `Go back from ${title || "Sari POS"}` : undefined}
        hitSlop={6}
      >
        <Text style={styles.menuBarTitle} numberOfLines={1} ellipsizeMode="tail">
          {title || "Sari POS"}
        </Text>
      </Pressable>

      <View style={styles.menuBarRight}>
        {headerRight ? (
          <View style={styles.menuBarCustomAction}>{headerRight}</View>
        ) : null}
      </View>
    </View>
  );

  const renderMobileDrawer = () => (
    <Modal
      visible={drawerRendered}
      transparent
      animationType="none"
      onRequestClose={() => setMenuOpen(false)}
    >
      <Animated.View style={[styles.drawerOverlay, { opacity: drawerOverlayOpacity }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setMenuOpen(false)}
        />
        <Animated.View
          style={[
            styles.drawerPanel,
            { transform: [{ translateX: drawerTranslateX }] },
          ]}
        >
          <SafeAreaView edges={["top"]} style={styles.drawerHeaderSafe}>
            <View style={styles.drawerHeader}>
              <Pressable
                onPress={() => handleNavigate("/")}
                style={({ pressed }) => [styles.drawerBrandRow, pressed && { opacity: 0.75 }]}
              >
                <View style={styles.brandIcon}>
                  <FontAwesome5 name="store" size={13} color="#FFFFFF" />
                </View>
                <Text style={styles.brandTitle}>Sari POS</Text>
              </Pressable>
              <Pressable
                onPress={() => setMenuOpen(false)}
                style={({ pressed }) => [
                  styles.drawerCloseBtn,
                  pressed && { backgroundColor: DS.colors.surfaceSubtle },
                ]}
                hitSlop={8}
              >
                <FontAwesome
                  name="times"
                  size={16}
                  color={DS.colors.inkSecondary}
                />
              </Pressable>
            </View>
          </SafeAreaView>

          <ScrollView
            style={styles.drawerLinksScroll}
            showsVerticalScrollIndicator={false}
          >
            {renderNavList()}
          </ScrollView>

          <SafeAreaView edges={["bottom"]} style={styles.drawerFooterSafe}>
            <View style={styles.drawerFooter}>{renderAddProductCta()}</View>
          </SafeAreaView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );

  if (isLargeScreen) {
    return (
      <View style={styles.largeContainer}>
        {renderSidebar()}
        <View style={styles.mainContentArea}>
          {title || headerRight ? (
            <View style={styles.largeTopHeader}>
              <Pressable
                onPress={handleBack}
                style={({ pressed }) => [
                  styles.largeTopTitleBtn,
                  pressed && showBackArrow && { opacity: 0.65 },
                ]}
                accessibilityRole={showBackArrow ? "button" : undefined}
              >
                <Text style={styles.largeTopTitle}>{title || "Sari POS"}</Text>
              </Pressable>
              {headerRight ? (
                <View style={styles.largeTopHeaderRight}>{headerRight}</View>
              ) : null}
            </View>
          ) : null}
          {renderStatusBanner()}
          <Animated.View
            style={[
              styles.largeContentInner,
              {
                opacity: tabOpacity,
                transform: [{ translateY: tabTranslateY }],
              },
            ]}
          >
            {children}
          </Animated.View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.mobileContainer}>
      <SafeAreaView edges={["top"]} style={styles.safeHeaderWrapper}>
        {renderMobileMenuBar()}
      </SafeAreaView>
      {renderStatusBanner()}
      <Animated.View
        style={[
          styles.mobileContentArea,
          {
            opacity: tabOpacity,
            transform: [{ translateY: tabTranslateY }],
          },
        ]}
      >
        {children}
      </Animated.View>
      {renderMobileDrawer()}
    </View>
  );
}

const styles = StyleSheet.create({
  largeContainer: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: DS.colors.bg,
  },
  sidebar: {
    width: DS.layout.sidebarWidth,
    backgroundColor: DS.colors.surface,
    borderRightWidth: 1,
    borderRightColor: DS.colors.border,
    paddingTop: Platform.OS === "web" ? 20 : 44,
    paddingHorizontal: 14,
    paddingBottom: 16,
  },
  sidebarBrand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    marginBottom: 24,
  },
  brandIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: DS.colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: DS.colors.ink,
    letterSpacing: -0.3,
  },
  navScroll: {
    flex: 1,
  },
  navItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 8,
  },
  navItemActive: {
    backgroundColor: DS.colors.activeSurface,
  },
  navIconWrap: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
  },
  navLabel: {
    fontSize: 15,
    fontWeight: "500",
    color: DS.colors.inkSecondary,
    letterSpacing: 0.1,
    flex: 1,
  },
  navLabelActive: {
    color: DS.colors.ink,
    fontWeight: "600",
  },
  sidebarFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: DS.colors.divider,
  },
  addProductBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: DS.colors.primary,
    paddingVertical: 11,
    borderRadius: 10,
  },
  addProductBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  mainContentArea: {
    flex: 1,
    backgroundColor: DS.colors.bg,
  },
  largeTopHeader: {
    height: 60,
    backgroundColor: DS.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
  },
  largeTopTitleBtn: {
    flexDirection: "row",
    alignItems: "center",
  },
  largeTopTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: DS.colors.ink,
    letterSpacing: -0.3,
  },
  largeTopHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
  },
  largeContentInner: {
    flex: 1,
  },

  // Mobile
  mobileContainer: {
    flex: 1,
    backgroundColor: DS.colors.bg,
  },
  safeHeaderWrapper: {
    backgroundColor: DS.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.border,
  },
  menuBar: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    backgroundColor: DS.colors.surface,
  },
  menuBarTitleBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 6,
    marginRight: 8,
    paddingVertical: 6,
  },
  menuBarTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: DS.colors.ink,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  menuBarRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  menuBarCustomAction: {
    marginRight: 2,
  },
  menuButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  menuButtonPressed: {
    backgroundColor: DS.colors.surfaceSubtle,
  },
  mobileContentArea: {
    flex: 1,
  },

  // Drawer
  drawerOverlay: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.35)",
    flexDirection: "row",
    justifyContent: "flex-start",
  },
  drawerPanel: {
    width: "75%",
    maxWidth: 290,
    backgroundColor: DS.colors.surface,
    height: "100%",
    ...DS.floatingShadow,
  },
  drawerHeaderSafe: {
    backgroundColor: DS.colors.surface,
  },
  drawerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.divider,
  },
  drawerBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  drawerCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerLinksScroll: {
    flex: 1,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  drawerFooterSafe: {
    backgroundColor: DS.colors.surface,
  },
  drawerFooter: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: DS.colors.divider,
  },

  // Offline / Pending Sync Banners
  offlineBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: DS.colors.warningSoft,
    borderBottomWidth: 1,
    borderBottomColor: "#FDE68A",
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  offlineBannerText: {
    fontSize: 12,
    fontWeight: "600",
    color: DS.colors.warningDark,
    flexShrink: 1,
  },
  offlineRetryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "rgba(180, 83, 9, 0.12)",
  },
  retryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  offlineRetryText: {
    fontSize: 11,
    fontWeight: "700",
    color: DS.colors.warningDark,
  },
  pendingBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: DS.colors.primarySoft,
    borderBottomWidth: 1,
    borderBottomColor: "#A7F3D0",
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  pendingBannerText: {
    fontSize: 12,
    fontWeight: "600",
    color: DS.colors.primaryDark,
    flexShrink: 1,
  },
  pendingSyncPill: {
    backgroundColor: DS.colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  pendingSyncPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  bannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
});

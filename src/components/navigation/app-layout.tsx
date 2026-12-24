import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { Image } from 'expo-image';
import { router, useNavigation } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS } from '@/constants/design-system';

export type NavTab =
  | 'dashboard'
  | 'overview'
  | 'pos'
  | 'cashier'
  | 'cash-history'
  | 'utang'
  | 'inventory'
  | 'stock-history'
  | 'settings'
  | 'products/new';

interface NavItemConfig {
  id: NavTab;
  label: string;
  route: string;
  icon: string;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Home', route: '/', icon: 'home' },
  { id: 'overview', label: 'Analytics', route: '/overview', icon: 'chart-line' },
  { id: 'pos', label: 'POS', route: '/pos', icon: 'cash-register' },
  { id: 'cashier', label: 'Wallets', route: '/cashier', icon: 'wallet' },
  { id: 'cash-history', label: 'Cash History', route: '/cash-history', icon: 'receipt' },
  { id: 'utang', label: 'Utang', route: '/utang/index', icon: 'book-open' },
  { id: 'inventory', label: 'Inventory', route: '/inventory', icon: 'boxes' },
  { id: 'stock-history', label: 'Stock History', route: '/stock-history', icon: 'history' },
];

const BOTTOM_TAB_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Home', route: '/', icon: 'home' },
  { id: 'overview', label: 'Analytics', route: '/overview', icon: 'chart-bar' },
  { id: 'pos', label: 'POS', route: '/pos', icon: 'cash-register' },
  { id: 'cashier', label: 'Wallets', route: '/cashier', icon: 'wallet' },
  { id: 'settings', label: 'Settings', route: '/settings', icon: 'cog' },
];

interface AppLayoutProps {
  activeTab?: NavTab;
  title?: string;
  headerRight?: React.ReactNode;
  hideBottomNav?: boolean;
  children: React.ReactNode;
}

export function AppLayout({
  activeTab,
  title,
  headerRight,
  hideBottomNav = false,
  children,
}: AppLayoutProps) {
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;
  const { settings, colors } = useAppSettings();
  const { isOnline, pendingCount, isCheckingConnection, openSyncModal, checkConnectivity } =
    useOffline();

  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerRendered, setDrawerRendered] = useState(false);

  const [tabOpacity] = useState(() => new Animated.Value(0));
  const [tabTranslateY] = useState(() => new Animated.Value(10));
  const [drawerTranslateX] = useState(() => new Animated.Value(-310));
  const [drawerOverlayOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    tabOpacity.setValue(0);
    tabTranslateY.setValue(10);
    Animated.parallel([
      Animated.timing(tabOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(tabTranslateY, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [activeTab, tabOpacity, tabTranslateY]);

  useEffect(() => {
    if (menuOpen && drawerRendered) {
      drawerTranslateX.setValue(-310);
      drawerOverlayOpacity.setValue(0);
      Animated.parallel([
        Animated.timing(drawerTranslateX, {
          toValue: 0,
          duration: 250,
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
          toValue: -310,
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

  const handleNavigate = (route: string) => {
    setMenuOpen(false);
    if (route === '/') {
      router.replace('/');
    } else {
      router.push(route as any);
    }
  };

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else if (activeTab !== 'dashboard') {
      router.replace('/');
    }
  };

  const renderStatusBanner = () => {
    if (isOnline && pendingCount === 0) return null;

    if (!isOnline) {
      return (
        <View
          style={[
            styles.offlineBanner,
            {
              backgroundColor: colors.warningSoft,
              borderBottomColor: '#FDE68A',
            },
          ]}
        >
          <View style={styles.bannerLeft}>
            <FontAwesome5 name="exclamation-triangle" size={12} color={colors.warningDark} />
            <Text style={[styles.offlineBannerText, { color: colors.warningDark }]} numberOfLines={1}>
              {pendingCount > 0
                ? `Offline · ${pendingCount} saved locally`
                : 'You are offline · Saving locally'}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              checkConnectivity().catch(() => {});
            }}
            disabled={isCheckingConnection}
            style={[
              styles.offlineRetryBtn,
              { backgroundColor: 'rgba(180, 83, 9, 0.12)' },
              isCheckingConnection && { opacity: 0.7 },
            ]}
            hitSlop={6}
          >
            {isCheckingConnection ? (
              <View style={styles.retryRow}>
                <ActivityIndicator
                  size="small"
                  color={colors.warningDark}
                  style={{ transform: [{ scale: 0.7 }] }}
                />
                <Text style={[styles.offlineRetryText, { color: colors.warningDark }]}>
                  Checking...
                </Text>
              </View>
            ) : (
              <Text style={[styles.offlineRetryText, { color: colors.warningDark }]}>Retry</Text>
            )}
          </Pressable>
        </View>
      );
    }

    return (
      <Pressable
        onPress={openSyncModal}
        style={[
          styles.pendingBanner,
          {
            backgroundColor: colors.primarySoft,
            borderBottomColor: colors.activeBorder,
          },
        ]}
      >
        <View style={styles.bannerLeft}>
          <FontAwesome5 name="cloud-upload-alt" size={12} color={colors.primary} />
          <Text style={[styles.pendingBannerText, { color: colors.primaryDark }]} numberOfLines={1}>
            {pendingCount} local {pendingCount === 1 ? 'change' : 'changes'} ready to sync
          </Text>
        </View>
        <View style={[styles.pendingSyncPill, { backgroundColor: colors.primary }]}>
          <Text style={styles.pendingSyncPillText}>Sync Now</Text>
        </View>
      </Pressable>
    );
  };

  const renderStoreAvatar = (size = 38) => (
    <View
      style={[
        styles.storeAvatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.primary,
          borderColor: colors.border,
        },
      ]}
    >
      {settings.storeLogoUrl ? (
        <Image
          source={{ uri: settings.storeLogoUrl }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover"
        />
      ) : (
        <FontAwesome5 name="store" size={Math.round(size * 0.42)} color="#FFFFFF" />
      )}
    </View>
  );

  const renderNavList = () =>
    NAV_ITEMS.map((item) => {
      const isActive = activeTab === item.id;
      return (
        <Pressable
          key={item.id}
          onPress={() => handleNavigate(item.route)}
          style={({ pressed }) => [
            styles.navItem,
            isActive && { backgroundColor: colors.primary },
            !isActive && pressed && { backgroundColor: colors.surfaceSubtle },
          ]}
        >
          <View style={styles.navIconWrap}>
            <FontAwesome5
              name={item.icon}
              size={14}
              color={isActive ? '#FFFFFF' : colors.inkSecondary}
            />
          </View>
          <Text
            style={[
              styles.navLabel,
              { color: isActive ? '#FFFFFF' : colors.inkSecondary },
              isActive && styles.navLabelActive,
            ]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
        </Pressable>
      );
    });

  const renderAddProductCta = () => (
    <Pressable
      onPress={() => handleNavigate('/products/new')}
      style={({ pressed }) => [
        styles.addProductBtn,
        { backgroundColor: colors.navy },
        pressed && { opacity: 0.88 },
      ]}
    >
      <FontAwesome5 name="plus" size={12} color="#FFFFFF" />
      <Text style={styles.addProductBtnText}>Add Product</Text>
    </Pressable>
  );

  const renderUtilityCard = () => (
    <View
      style={[
        styles.utilityCard,
        { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
      ]}
    >
      <Pressable
        onPress={() => handleNavigate('/settings')}
        style={({ pressed }) => [
          styles.utilityRow,
          activeTab === 'settings' && { backgroundColor: colors.primary },
          pressed && { opacity: 0.8 },
        ]}
      >
        <View style={styles.navIconWrap}>
          <FontAwesome5
            name="cog"
            size={14}
            color={activeTab === 'settings' ? '#FFFFFF' : colors.inkSecondary}
          />
        </View>
        <Text
          style={[
            styles.utilityLabel,
            { color: activeTab === 'settings' ? '#FFFFFF' : colors.ink },
          ]}
        >
          Settings
        </Text>
      </Pressable>
    </View>
  );

  const renderSidebar = () => (
    <View
      style={[
        styles.sidebar,
        { backgroundColor: colors.surface, borderRightColor: colors.border },
      ]}
    >
      <Pressable
        onPress={() => handleNavigate('/settings')}
        style={({ pressed }) => [
          styles.profileCard,
          { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
          pressed && { opacity: 0.8 },
        ]}
      >
        {renderStoreAvatar(40)}
        <View style={{ flex: 1 }}>
          <Text style={[styles.profileStoreName, { color: colors.ink }]} numberOfLines={1}>
            {settings.storeName}
          </Text>
          <Text style={[styles.profileOwner, { color: colors.inkMuted }]} numberOfLines={1}>
            {settings.ownerName || 'Sari POS'}
          </Text>
        </View>
        <FontAwesome5 name="pen" size={11} color={colors.inkMuted} />
      </Pressable>

      <ScrollView style={styles.navScroll} showsVerticalScrollIndicator={false}>
        {renderNavList()}
      </ScrollView>

      {renderUtilityCard()}

      <View style={styles.sidebarFooter}>
        {renderAddProductCta()}
        <Text style={[styles.versionText, { color: colors.inkMuted }]}>Sari POS · v1.0.0</Text>
      </View>
    </View>
  );

  const renderMobileMenuBar = () => {
    const isDashboard = activeTab === 'dashboard';
    return (
      <View style={[styles.menuBar, { backgroundColor: colors.surface }]}>
        <Pressable
          onPress={() => {
            setDrawerRendered(true);
            setMenuOpen(true);
          }}
          style={({ pressed }) => [
            styles.menuButton,
            { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            pressed && { opacity: 0.75 },
          ]}
          accessibilityLabel="Open navigation menu"
          hitSlop={6}
        >
          <FontAwesome5 name="bars" size={15} color={colors.ink} />
        </Pressable>

        {isDashboard ? (
          <View style={styles.greetingRow}>
            {renderStoreAvatar(34)}
            <View style={{ flex: 1 }}>
              <Text style={[styles.greetingSub, { color: colors.inkMuted }]} numberOfLines={1}>
                Welcome back
              </Text>
              <Text style={[styles.greetingTitle, { color: colors.ink }]} numberOfLines={1}>
                {title || settings.storeName}
              </Text>
            </View>
          </View>
        ) : (
          <Pressable
            onPress={handleBack}
            style={({ pressed }) => [styles.menuBarTitleBtn, pressed && { opacity: 0.7 }]}
          >
            <Text
              style={[styles.menuBarTitle, { color: colors.ink }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {title || settings.storeName}
            </Text>
          </Pressable>
        )}

        <View style={styles.menuBarRight}>
          {headerRight ? (
            <View style={styles.menuBarCustomAction}>{headerRight}</View>
          ) : null}
        </View>
      </View>
    );
  };

  const renderMobileDrawer = () => (
    <AppModal
      visible={drawerRendered}
      transparent
      animationType="none"
      onRequestClose={() => setMenuOpen(false)}
    >
      <Animated.View
        style={[
          styles.drawerOverlay,
          { backgroundColor: colors.overlay, opacity: drawerOverlayOpacity },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
        <Animated.View
          style={[
            styles.drawerPanel,
            {
              backgroundColor: colors.surface,
              transform: [{ translateX: drawerTranslateX }],
            },
          ]}
        >
          <SafeAreaView edges={['top']} style={{ backgroundColor: colors.surface }}>
            <View style={styles.drawerHeader}>
              <Pressable
                onPress={() => handleNavigate('/settings')}
                style={({ pressed }) => [
                  styles.profileCard,
                  {
                    flex: 1,
                    marginBottom: 0,
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                {renderStoreAvatar(38)}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.profileStoreName, { color: colors.ink }]} numberOfLines={1}>
                    {settings.storeName}
                  </Text>
                  <Text style={[styles.profileOwner, { color: colors.inkMuted }]} numberOfLines={1}>
                    {settings.ownerName || 'Sari POS'}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={() => setMenuOpen(false)}
                style={({ pressed }) => [
                  styles.drawerCloseBtn,
                  { backgroundColor: colors.surfaceSubtle },
                  pressed && { opacity: 0.7 },
                ]}
                hitSlop={8}
              >
                <FontAwesome name="times" size={15} color={colors.inkSecondary} />
              </Pressable>
            </View>
          </SafeAreaView>

          <ScrollView style={styles.drawerLinksScroll} showsVerticalScrollIndicator={false}>
            {renderNavList()}
          </ScrollView>

          <SafeAreaView edges={['bottom']} style={{ backgroundColor: colors.surface }}>
            <View style={styles.drawerFooter}>
              {renderUtilityCard()}
              <View style={{ marginTop: 10 }}>{renderAddProductCta()}</View>
              <Text style={[styles.versionText, { color: colors.inkMuted }]}>
                Sari POS · v1.0.0
              </Text>
            </View>
          </SafeAreaView>
        </Animated.View>
      </Animated.View>
    </AppModal>
  );

  const renderBottomNav = () => (
    <SafeAreaView
      edges={['bottom']}
      style={[
        styles.bottomNavSafe,
        { backgroundColor: colors.surface, borderTopColor: colors.border },
      ]}
    >
      <View style={styles.bottomNavRow}>
        {BOTTOM_TAB_ITEMS.map((item) => {
          const isCenterPos = item.id === 'pos';
          const isActive =
            activeTab === item.id ||
            (item.id === 'cashier' && activeTab === 'cash-history');

          if (isCenterPos) {
            return (
              <Pressable
                key={item.id}
                onPress={() => handleNavigate(item.route)}
                style={({ pressed }) => [styles.bottomCenterTabBtn, pressed && { opacity: 0.85 }]}
                accessibilityLabel="POS"
              >
                <View
                  style={[
                    styles.bottomCenterCircle,
                    {
                      backgroundColor: colors.primary,
                      borderColor: colors.surface,
                    },
                  ]}
                >
                  <FontAwesome5 name={item.icon} size={17} color="#FFFFFF" />
                </View>
              </Pressable>
            );
          }

          return (
            <Pressable
              key={item.id}
              onPress={() => handleNavigate(item.route)}
              style={({ pressed }) => [styles.bottomTabBtn, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.bottomIconWrap}>
                <FontAwesome5
                  name={item.icon}
                  size={16}
                  color={isActive ? colors.primary : colors.inkMuted}
                />
              </View>
              <Text
                style={[
                  styles.bottomTabLabel,
                  { color: isActive ? colors.primary : colors.inkMuted },
                  isActive && styles.bottomTabLabelActive,
                ]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );

  if (isLargeScreen) {
    return (
      <View style={[styles.largeContainer, { backgroundColor: colors.bg }]}>
        {renderSidebar()}
        <View style={[styles.mainContentArea, { backgroundColor: colors.bg }]}>
          {title || headerRight ? (
            <View
              style={[
                styles.largeTopHeader,
                { backgroundColor: colors.surface, borderBottomColor: colors.border },
              ]}
            >
              <Pressable
                onPress={handleBack}
                style={({ pressed }) => [styles.largeTopTitleBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={[styles.largeTopTitle, { color: colors.ink }]}>
                  {title || settings.storeName}
                </Text>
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
    <View style={[styles.mobileContainer, { backgroundColor: colors.bg }]}>
      <SafeAreaView
        edges={['top']}
        style={[
          styles.safeHeaderWrapper,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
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
      {!hideBottomNav ? renderBottomNav() : null}
      {renderMobileDrawer()}
    </View>
  );
}

const styles = StyleSheet.create({
  largeContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  sidebar: {
    width: DS.layout.sidebarWidth,
    borderRightWidth: 1,
    paddingTop: Platform.OS === 'web' ? 18 : 44,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 18,
  },
  storeAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
  },
  profileStoreName: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  profileOwner: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 1,
  },
  navScroll: {
    flex: 1,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 6,
  },
  navIconWrap: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  navLabel: {
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  navLabelActive: {
    fontWeight: '700',
  },
  utilityCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 6,
    marginTop: 8,
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  utilityLabel: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  sidebarFooter: {
    paddingTop: 12,
  },
  addProductBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
  },
  addProductBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  versionText: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 10,
  },
  mainContentArea: {
    flex: 1,
  },
  largeTopHeader: {
    height: 62,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  largeTopTitleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  largeTopTitle: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  largeTopHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  largeContentInner: {
    flex: 1,
  },

  // Mobile Header
  mobileContainer: {
    flex: 1,
  },
  safeHeaderWrapper: {
    borderBottomWidth: 1,
  },
  menuBar: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    gap: 10,
  },
  menuButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  greetingSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  greetingTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  menuBarTitleBtn: {
    flex: 1,
    paddingVertical: 6,
  },
  menuBarTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  menuBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  menuBarCustomAction: {
    marginRight: 2,
  },
  mobileContentArea: {
    flex: 1,
  },

  // Bottom Navigation Bar
  bottomNavSafe: {
    borderTopWidth: 1,
  },
  bottomNavRow: {
    height: DS.layout.bottomNavHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
  },
  bottomTabBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bottomActiveIndicator: {
    position: 'absolute',
    top: 0,
    width: 30,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  bottomCenterTabBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomCenterCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -6,
    ...DS.subtleShadow,
  },
  bottomIconWrap: {
    width: 34,
    height: 26,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  bottomTabLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  bottomTabLabelActive: {
    fontWeight: '700',
  },

  // Drawer
  drawerOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  drawerPanel: {
    width: '80%',
    maxWidth: 300,
    height: '100%',
    ...DS.floatingShadow,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  drawerCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerLinksScroll: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 4,
  },
  drawerFooter: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },

  // Offline / Pending Sync Banners
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  offlineBannerText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  offlineRetryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  offlineRetryText: {
    fontSize: 11,
    fontWeight: '700',
  },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  pendingBannerText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  pendingSyncPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
  },
  pendingSyncPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
});

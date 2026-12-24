import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { router, Stack, useFocusEffect } from 'expo-router';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { AppLayout } from '@/components/navigation/app-layout';
import { AppButton } from '@/components/ui/app-button';
import { isColorDark, WalletColorPicker } from '@/components/ui/color-picker';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS, type ThemeColors } from '@/constants/design-system';
import {
  WalletRepository,
  isMissingWalletTableError,
} from '@/database/repositories/wallet-repository';
import { supabase } from '@/lib/supabase';
import { type Wallet, type WalletType } from '@/types/database';
import { centavosToPesos, formatPHP, pesosToCentavos } from '@/utils/currency';

const WALLET_TYPE_OPTIONS: { value: WalletType; label: string }[] = [
  { value: 'store', label: 'Store' },
  { value: 'personal', label: 'Personal' },
  { value: 'other', label: 'Other' },
];

const QUICK_AMOUNTS = [50, 100, 500, 1000];

interface PendingWalletImage {
  uri: string;
  base64?: string | null;
  mimeType?: string;
}

export default function CashierScreen() {
  const toast = useToast();
  const { syncVersion } = useOffline();
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [wallets, setWallets] = useState<Wallet[]>([]);

  // Add / Deduct Money Modal
  const [adjustModalVisible, setAdjustModalVisible] = useState(false);
  const [adjustWallet, setAdjustWallet] = useState<Wallet | null>(null);
  const [adjustType, setAdjustType] = useState<'add' | 'deduct'>('add');
  const [adjustAmountStr, setAdjustAmountStr] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  // Create / Edit Wallet Modal
  const [walletModalVisible, setWalletModalVisible] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [walletName, setWalletName] = useState('');
  const [walletType, setWalletType] = useState<WalletType>('store');
  const [walletBalanceStr, setWalletBalanceStr] = useState('');
  const [walletEditReason, setWalletEditReason] = useState('');
  const [walletColor, setWalletColor] = useState('#FFFFFF');
  const [walletImageUrl, setWalletImageUrl] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<PendingWalletImage | null>(null);
  const [walletIsDefault, setWalletIsDefault] = useState(false);
  const [submittingWallet, setSubmittingWallet] = useState(false);

  // Compute All Wallets Modal
  const [totalModalVisible, setTotalModalVisible] = useState(false);

  // Delete Confirmation Modal
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  const loadWallets = useCallback(async (mode: 'refresh' | 'silent' = 'silent') => {
    if (mode === 'refresh') setRefreshing(true);
    try {
      const data = await WalletRepository.getWallets();
      setWallets(data);
      setMissingTable(false);
    } catch (err) {
      if (isMissingWalletTableError(err)) {
        setMissingTable(true);
      } else {
        console.error('[Cashier] Failed to load wallets:', err);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    WalletRepository.getWallets()
      .then((data) => {
        if (!active) return;
        setWallets(data);
        setMissingTable(false);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (isMissingWalletTableError(err)) {
          setMissingTable(true);
        } else {
          console.error('[Cashier] Failed to load wallets:', err);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [syncVersion]);

  const loadWalletsRef = useRef(loadWallets);
  useEffect(() => {
    loadWalletsRef.current = loadWallets;
  }, [loadWallets]);

  useFocusEffect(
    useCallback(() => {
      loadWalletsRef.current('silent');
    }, []),
  );

  useEffect(() => {
    const channelId = `cashier-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => loadWalletsRef.current('silent');
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets' }, reload)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_transactions' },
        reload,
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const totals = useMemo(() => {
    let grandTotal = 0;
    let storeTotal = 0;
    let personalTotal = 0;
    let otherTotal = 0;
    for (const w of wallets) {
      grandTotal += w.balance;
      if (w.wallet_type === 'store') storeTotal += w.balance;
      else if (w.wallet_type === 'personal') personalTotal += w.balance;
      else otherTotal += w.balance;
    }
    return { grandTotal, storeTotal, personalTotal, otherTotal };
  }, [wallets]);

  const openWalletHistory = (walletId: number) => {
    router.push({
      pathname: '/cash-history',
      params: { walletId: walletId.toString() },
    });
  };

  const openAdjustModal = (wallet: Wallet, type: 'add' | 'deduct') => {
    setAdjustWallet(wallet);
    setAdjustType(type);
    setAdjustAmountStr('');
    setAdjustReason('');
    setAdjustModalVisible(true);
  };

  const openCreateWalletModal = () => {
    setEditingWallet(null);
    setWalletName('');
    setWalletType(wallets.length === 0 ? 'store' : 'personal');
    setWalletBalanceStr('');
    setWalletEditReason('');
    setWalletColor('#FFFFFF');
    setWalletImageUrl(null);
    setPendingImage(null);
    setWalletIsDefault(wallets.length === 0);
    setWalletModalVisible(true);
  };

  const openEditWalletModal = (wallet: Wallet) => {
    setEditingWallet(wallet);
    setWalletName(wallet.name);
    setWalletType(wallet.wallet_type);
    setWalletBalanceStr(centavosToPesos(wallet.balance).toFixed(2));
    setWalletEditReason('');
    setWalletColor(wallet.card_color || '#FFFFFF');
    setWalletImageUrl(wallet.image_url || null);
    setPendingImage(null);
    setWalletIsDefault(wallet.is_default === 1);
    setWalletModalVisible(true);
  };

  const handlePickWalletImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setPendingImage({
          uri: asset.uri,
          base64: asset.base64,
          mimeType: asset.mimeType || 'image/jpeg',
        });
      }
    } catch {
      toast.error('Image Error', 'Could not open photo library.');
    }
  };

  const handleRemoveWalletImage = () => {
    setPendingImage(null);
    setWalletImageUrl(null);
  };

  const parsedAdjustPesos = parseFloat(adjustAmountStr);
  const adjustCentavos =
    !isNaN(parsedAdjustPesos) && parsedAdjustPesos > 0
      ? pesosToCentavos(parsedAdjustPesos)
      : 0;
  const previewAdjustBalance = adjustWallet
    ? adjustWallet.balance + (adjustType === 'add' ? adjustCentavos : -adjustCentavos)
    : 0;

  const parsedWalletBalancePesos = parseFloat(walletBalanceStr || '0');
  const parsedWalletBalanceCentavos = isNaN(parsedWalletBalancePesos)
    ? 0
    : pesosToCentavos(parsedWalletBalancePesos);
  const editBalanceChanged =
    editingWallet !== null && parsedWalletBalanceCentavos !== editingWallet.balance;

  const handleConfirmAdjust = async () => {
    if (!adjustWallet) return;
    if (adjustCentavos <= 0) {
      toast.warning('Invalid Amount', 'Enter an amount greater than ₱0.00.');
      return;
    }
    if (!adjustReason.trim()) {
      toast.warning('Reason Required', 'Please enter a reason for this action.');
      return;
    }

    try {
      setSubmittingAdjust(true);
      await WalletRepository.adjustBalance({
        walletId: adjustWallet.id,
        type: adjustType,
        amountCentavos: adjustCentavos,
        reason: adjustReason.trim(),
      });
      setAdjustModalVisible(false);
      await loadWallets('silent');
      toast.success(
        adjustType === 'add' ? 'Money Added' : 'Money Deducted',
        `${formatPHP(adjustCentavos)} ${adjustType === 'add' ? 'added to' : 'deducted from'} ${adjustWallet.name}.`,
      );
    } catch (err) {
      toast.error(
        'Action Failed',
        err instanceof Error ? err.message : 'Could not update wallet balance.',
      );
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const handleSaveWallet = async () => {
    if (!walletName.trim()) {
      toast.warning('Name Required', 'Enter a name for this wallet.');
      return;
    }
    if (walletBalanceStr.trim() && isNaN(parseFloat(walletBalanceStr))) {
      toast.warning('Invalid Balance', 'Enter a valid numeric balance.');
      return;
    }

    try {
      setSubmittingWallet(true);

      if (editingWallet) {
        await WalletRepository.updateWallet(editingWallet.id, {
          name: walletName.trim(),
          walletType,
          newBalanceCentavos: parsedWalletBalanceCentavos,
          editReason: walletEditReason.trim() || undefined,
          cardColor: walletColor,
          imageUrl: walletImageUrl,
          pendingImage,
          setAsDefault: walletIsDefault,
        });
        toast.success('Wallet Updated', `"${walletName.trim()}" saved.`);
      } else {
        await WalletRepository.createWallet({
          name: walletName.trim(),
          walletType,
          initialBalanceCentavos: parsedWalletBalanceCentavos,
          cardColor: walletColor,
          imageUrl: walletImageUrl,
          pendingImage,
          setAsDefault: walletIsDefault,
        });
        toast.success('Wallet Added', `"${walletName.trim()}" created.`);
      }
      setPendingImage(null);
      setWalletModalVisible(false);
      await loadWallets('silent');
    } catch (err) {
      toast.error(
        'Save Failed',
        err instanceof Error ? err.message : 'Could not save wallet.',
      );
    } finally {
      setSubmittingWallet(false);
    }
  };

  const handleDeleteWallet = async () => {
    if (!editingWallet) return;
    try {
      setSubmittingWallet(true);
      await WalletRepository.archiveWallet(editingWallet.id);
      setDeleteConfirmVisible(false);
      setWalletModalVisible(false);
      await loadWallets('silent');
      toast.info('Wallet Removed', `"${editingWallet.name}" archived.`);
    } catch (err) {
      toast.error(
        'Delete Failed',
        err instanceof Error ? err.message : 'Could not remove wallet.',
      );
    } finally {
      setSubmittingWallet(false);
    }
  };

  const getTypeLabel = (type: WalletType) => {
    if (type === 'store') return 'Store';
    if (type === 'personal') return 'Personal';
    return 'Other';
  };

  const renderMinimalWalletIcon = (type: WalletType, darkSurface = false) => {
    const strokeColor = darkSurface ? '#FFFFFF' : '#111827';
    if (type === 'personal') {
      return (
        <Svg width={42} height={42} viewBox="0 0 24 24" fill="none">
          <Path
            d="M4 8.5V6.8C4 5.8 4.65 5 5.6 4.7L15.4 2.3C16.5 2 17.5 2.85 17.5 4V6.5"
            stroke={strokeColor}
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Rect
            x={3}
            y={6.5}
            width={18}
            height={14}
            rx={3}
            stroke={strokeColor}
            strokeWidth={1.7}
          />
          <Circle cx={16.5} cy={13.5} r={1.25} fill={strokeColor} />
        </Svg>
      );
    }
    return (
      <Svg width={42} height={42} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4.5 7.5L15.2 3.4C16.2 3 17.2 3.75 17.2 4.8V7.5"
          stroke={strokeColor}
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Rect
          x={3}
          y={7.5}
          width={18}
          height={13}
          rx={3}
          stroke={strokeColor}
          strokeWidth={1.7}
        />
        <Circle cx={16.5} cy={14} r={1.25} fill={strokeColor} />
      </Svg>
    );
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout
        activeTab="cashier"
        title="Cashier"
        headerRight={
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setTotalModalVisible(true)}
              style={({ pressed }) => [styles.headerTotalBtn, pressed && { opacity: 0.75 }]}
              accessibilityLabel="Compute all wallets"
            >
              <FontAwesome5 name="calculator" size={12} color={colors.ink} />
              <Text style={styles.headerTotalText}>Total</Text>
            </Pressable>
            <Pressable
              onPress={openCreateWalletModal}
              style={({ pressed }) => [styles.headerAddBtn, pressed && { opacity: 0.85 }]}
            >
              <FontAwesome5 name="plus" size={10} color="#FFFFFF" />
              <Text style={styles.headerAddText}>Wallet</Text>
            </Pressable>
          </View>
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
              onRefresh={() => loadWallets('refresh')}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
        >
          <View style={styles.inner}>
            {missingTable ? (
              <View style={styles.setupCard}>
                <View style={styles.setupIconCircle}>
                  <FontAwesome5 name="database" size={20} color={colors.warningDark} />
                </View>
                <Text style={styles.setupTitle}>Supabase Tables Required</Text>
                <Text style={styles.setupSub}>
                  Run the SQL schema for wallets and wallet_transactions in your Supabase SQL
                  Editor, then tap Retry.
                </Text>
                <AppButton
                  title="Retry Connection"
                  onPress={() => loadWallets('refresh')}
                  variant="primary"
                  size="md"
                />
              </View>
            ) : loading ? (
              <View style={styles.skeletonGap}>
                <Skeleton height={106} borderRadius={16} />
                <Skeleton height={156} borderRadius={16} />
                <Skeleton height={156} borderRadius={16} />
              </View>
            ) : wallets.length === 0 ? (
              <View style={styles.setupCard}>
                <Text style={styles.setupTitle}>No wallets yet</Text>
                <Text style={styles.setupSub}>
                  Create a Store Cashier wallet or a Personal wallet to track your cash.
                </Text>
                <AppButton
                  title="Create Wallet"
                  onPress={openCreateWalletModal}
                  icon={<FontAwesome5 name="plus" size={12} color="#FFFFFF" />}
                  size="md"
                />
              </View>
            ) : (
              <>
                {/* Modern Total Balance Overview Card */}
                <Pressable
                  onPress={() => setTotalModalVisible(true)}
                  style={({ pressed }) => [
                    styles.totalOverviewCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    pressed && { opacity: 0.92 },
                  ]}
                >
                  <View style={styles.totalOverviewTop}>
                    <View>
                      <Text style={[styles.totalOverviewLabel, { color: colors.inkSecondary }]}>
                        Total Money
                      </Text>
                      <Text style={[styles.totalOverviewAmount, { color: colors.ink }]}>
                        {formatPHP(totals.grandTotal)}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.totalOverviewBadge,
                        { backgroundColor: colors.primarySoft, borderColor: colors.activeBorder },
                      ]}
                    >
                      <FontAwesome5 name="calculator" size={11} color={colors.primary} />
                      <Text style={[styles.totalOverviewBadgeText, { color: colors.primary }]}>
                        {wallets.length} {wallets.length === 1 ? 'Wallet' : 'Wallets'}
                      </Text>
                    </View>
                  </View>
                </Pressable>

                {/* Wallet Cards */}
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionHeading}>Wallets</Text>
                  <Text style={styles.sectionHint}>Tap a wallet for history</Text>
                </View>

                {wallets.map((wallet) => {
                  const isNegative = wallet.balance < 0;
                  const cardBg = wallet.card_color || '#FFFFFF';
                  const isWhiteCard = cardBg.toUpperCase() === '#FFFFFF';
                  const isDarkCard = isColorDark(cardBg);
                  const titleColor = isDarkCard ? '#FFFFFF' : colors.ink;
                  const subColor = isDarkCard ? 'rgba(255, 255, 255, 0.78)' : colors.inkSecondary;
                  const thumbBg = isDarkCard
                    ? 'rgba(255, 255, 255, 0.18)'
                    : isWhiteCard
                      ? colors.surfaceSubtle
                      : 'rgba(20, 20, 20, 0.08)';
                  const pillBg = isDarkCard
                    ? 'rgba(255, 255, 255, 0.22)'
                    : isWhiteCard
                      ? colors.surfaceSubtle
                      : 'rgba(20, 20, 20, 0.08)';
                  const dividerColor = isDarkCard
                    ? 'rgba(255, 255, 255, 0.2)'
                    : 'rgba(20, 20, 20, 0.1)';

                  return (
                    <View
                      key={wallet.id}
                      style={[
                        styles.walletCard,
                        {
                          backgroundColor: cardBg,
                          borderColor: isDarkCard ? 'rgba(0, 0, 0, 0.12)' : colors.border,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() => openWalletHistory(wallet.id)}
                        style={({ pressed }) => [
                          styles.walletBodyRow,
                          pressed && { opacity: 0.8 },
                        ]}
                      >
                        {/* Left: Picture or Default Minimalist Wallet Icon */}
                        <View style={[styles.walletThumbBox, { backgroundColor: thumbBg }]}>
                          {wallet.image_url ? (
                            <Image
                              source={{ uri: wallet.image_url }}
                              style={styles.walletThumbImage}
                              contentFit="cover"
                            />
                          ) : (
                            renderMinimalWalletIcon(wallet.wallet_type, isDarkCard)
                          )}
                        </View>

                        {/* Right: Clean Stacked Details */}
                        <View style={styles.walletDetailsCol}>
                          <View style={styles.walletTopLine}>
                            <Text
                              style={[styles.walletName, { color: titleColor }]}
                              numberOfLines={1}
                            >
                              {wallet.name}
                            </Text>
                            <Pressable
                              onPress={(e) => {
                                e.stopPropagation();
                                openEditWalletModal(wallet);
                              }}
                              style={({ pressed }) => [
                                styles.editIconBtn,
                                pressed && { opacity: 0.6 },
                              ]}
                              hitSlop={8}
                              accessibilityLabel={`Edit ${wallet.name}`}
                            >
                              <FontAwesome5 name="pen" size={12} color={subColor} />
                            </Pressable>
                          </View>

                          <Text
                            style={[styles.walletSubText, { color: subColor }]}
                            numberOfLines={1}
                          >
                            {wallet.is_default === 1
                              ? 'Auto-credits POS sales'
                              : `${getTypeLabel(wallet.wallet_type)} wallet`}
                          </Text>

                          <View style={styles.walletPillRow}>
                            <View style={[styles.metaPill, { backgroundColor: pillBg }]}>
                              <Text style={[styles.metaPillLabel, { color: subColor }]}>
                                Type:{' '}
                              </Text>
                              <Text style={[styles.metaPillValue, { color: titleColor }]}>
                                {getTypeLabel(wallet.wallet_type)}
                              </Text>
                            </View>
                            {wallet.is_default === 1 && (
                              <View style={styles.posPill}>
                                <Text style={styles.posPillText}>POS</Text>
                              </View>
                            )}
                          </View>

                          <Text
                            style={[
                              styles.walletBalance,
                              { color: titleColor },
                              isNegative && {
                                color: isDarkCard ? '#FCA5A5' : colors.danger,
                              },
                            ]}
                          >
                            {formatPHP(wallet.balance)}
                          </Text>
                        </View>
                      </Pressable>

                      {/* Clean Action Footer */}
                      <View
                        style={[
                          styles.walletActionsRow,
                          { borderTopColor: dividerColor },
                        ]}
                      >
                        <Pressable
                          onPress={() => openAdjustModal(wallet, 'add')}
                          style={({ pressed }) => [
                            styles.addCashBtn,
                            isDarkCard && { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
                            pressed && { opacity: 0.8 },
                          ]}
                        >
                          <FontAwesome5
                            name="plus"
                            size={11}
                            color={isDarkCard ? '#FFFFFF' : colors.primary}
                          />
                          <Text
                            style={[
                              styles.addCashText,
                              isDarkCard && { color: '#FFFFFF' },
                            ]}
                          >
                            Add
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => openAdjustModal(wallet, 'deduct')}
                          style={({ pressed }) => [
                            styles.deductCashBtn,
                            isDarkCard && { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
                            pressed && { opacity: 0.8 },
                          ]}
                        >
                          <FontAwesome5
                            name="minus"
                            size={11}
                            color={isDarkCard ? '#FFFFFF' : colors.danger}
                          />
                          <Text
                            style={[
                              styles.deductCashText,
                              isDarkCard && { color: '#FFFFFF' },
                            ]}
                          >
                            Deduct
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => openWalletHistory(wallet.id)}
                          style={({ pressed }) => [
                            styles.historyBtn,
                            { backgroundColor: pillBg },
                            pressed && { opacity: 0.75 },
                          ]}
                        >
                          <FontAwesome5 name="history" size={11} color={subColor} />
                          <Text style={[styles.historyBtnText, { color: subColor }]}>
                            History
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}

                <Pressable
                  onPress={() => router.push('/cash-history')}
                  style={({ pressed }) => [styles.historyLinkRow, pressed && { opacity: 0.7 }]}
                >
                  <Text style={styles.historyLinkText}>View All Cash History</Text>
                  <FontAwesome5 name="arrow-right" size={11} color={colors.primary} />
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>

        {/* Modal 1: Add / Deduct Money */}
        <AppModal
          visible={adjustModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!submittingAdjust) setAdjustModalVisible(false);
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalOverlay}
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>
                    {adjustType === 'add' ? 'Add Money' : 'Deduct Money'}
                  </Text>
                  <Text style={styles.modalSub}>{adjustWallet?.name}</Text>
                </View>
                <Pressable
                  onPress={() => setAdjustModalVisible(false)}
                  disabled={submittingAdjust}
                  hitSlop={8}
                >
                  <FontAwesome name="times" size={16} color={colors.inkMuted} />
                </Pressable>
              </View>

              <View style={styles.currentBalanceBox}>
                <Text style={styles.currentBalanceLabel}>Current Balance</Text>
                <Text style={styles.currentBalanceValue}>
                  {formatPHP(adjustWallet?.balance ?? 0)}
                </Text>
              </View>

              <Text style={styles.inputLabel}>Amount (₱)</Text>
              <TextInput
                value={adjustAmountStr}
                onChangeText={setAdjustAmountStr}
                placeholder="0.00"
                placeholderTextColor={colors.inkMuted}
                keyboardType="decimal-pad"
                style={styles.amountInput}
                autoFocus
              />

              <View style={styles.quickRow}>
                {QUICK_AMOUNTS.map((amt) => (
                  <Pressable
                    key={amt}
                    onPress={() => setAdjustAmountStr(amt.toString())}
                    style={styles.quickChip}
                  >
                    <Text style={styles.quickChipText}>₱{amt}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.inputLabel}>Reason</Text>
              <TextInput
                value={adjustReason}
                onChangeText={setAdjustReason}
                placeholder={
                  adjustType === 'add'
                    ? 'e.g. Starting cash, deposit'
                    : 'e.g. Paid supplier, personal use'
                }
                placeholderTextColor={colors.inkMuted}
                style={styles.textInput}
              />

              <View style={styles.previewRow}>
                <Text style={styles.previewLabel}>New balance</Text>
                <Text
                  style={[
                    styles.previewValue,
                    previewAdjustBalance < 0 && { color: colors.danger },
                  ]}
                >
                  {formatPHP(previewAdjustBalance)}
                </Text>
              </View>

              <View style={styles.modalActions}>
                <AppButton
                  title="Cancel"
                  onPress={() => setAdjustModalVisible(false)}
                  variant="secondary"
                  disabled={submittingAdjust}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={
                    adjustType === 'add'
                      ? `Add ${adjustCentavos > 0 ? formatPHP(adjustCentavos) : ''}`.trim()
                      : `Deduct ${adjustCentavos > 0 ? formatPHP(adjustCentavos) : ''}`.trim()
                  }
                  onPress={handleConfirmAdjust}
                  variant={adjustType === 'add' ? 'primary' : 'danger'}
                  loading={submittingAdjust}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          </KeyboardAvoidingView>
        </AppModal>

        {/* Modal 2: Add / Edit Wallet */}
        <AppModal
          visible={walletModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!submittingWallet) setWalletModalVisible(false);
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalOverlay}
          >
            <View style={styles.modalCard}>
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>
                    {editingWallet ? 'Edit Wallet' : 'New Wallet'}
                  </Text>
                  <Pressable
                    onPress={() => setWalletModalVisible(false)}
                    disabled={submittingWallet}
                    hitSlop={8}
                  >
                    <FontAwesome name="times" size={16} color={colors.inkMuted} />
                  </Pressable>
                </View>

                {/* Wallet Picture Picker */}
                <Text style={styles.inputLabel}>Picture</Text>
                <View style={styles.imagePickerRow}>
                  <View style={styles.imagePreviewBox}>
                    {pendingImage?.uri || walletImageUrl ? (
                      <Image
                        source={{ uri: pendingImage?.uri || walletImageUrl! }}
                        style={styles.imagePreviewImg}
                        contentFit="cover"
                      />
                    ) : (
                      renderMinimalWalletIcon(walletType)
                    )}
                  </View>
                  <View style={styles.imagePickerActions}>
                    <Pressable
                      onPress={handlePickWalletImage}
                      disabled={submittingWallet}
                      style={({ pressed }) => [
                        styles.imagePickBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <FontAwesome5 name="image" size={12} color={colors.ink} />
                      <Text style={styles.imagePickBtnText}>
                        {pendingImage || walletImageUrl ? 'Change Photo' : 'Choose Photo'}
                      </Text>
                    </Pressable>
                    {(pendingImage || walletImageUrl) && (
                      <Pressable
                        onPress={handleRemoveWalletImage}
                        disabled={submittingWallet}
                        style={styles.imageRemoveBtn}
                      >
                        <Text style={styles.imageRemoveBtnText}>Use Default Icon</Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                {/* Live Solid Color Preview */}
                {(() => {
                  const previewBg = walletColor || '#FFFFFF';
                  const previewDark = isColorDark(previewBg);
                  return (
                    <View
                      style={[
                        styles.liveCardPreview,
                        {
                          backgroundColor: previewBg,
                          borderColor: previewDark ? 'rgba(0,0,0,0.08)' : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.livePreviewThumb,
                          {
                            backgroundColor: previewDark
                              ? 'rgba(255,255,255,0.18)'
                              : 'rgba(20,20,20,0.08)',
                          },
                        ]}
                      >
                        {pendingImage?.uri || walletImageUrl ? (
                          <Image
                            source={{ uri: pendingImage?.uri || walletImageUrl! }}
                            style={styles.imagePreviewImg}
                            contentFit="cover"
                          />
                        ) : (
                          renderMinimalWalletIcon(walletType, previewDark)
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.livePreviewName,
                            { color: previewDark ? '#FFFFFF' : colors.ink },
                          ]}
                          numberOfLines={1}
                        >
                          {walletName.trim() || 'Wallet Preview'}
                        </Text>
                        <Text
                          style={[
                            styles.livePreviewBalance,
                            { color: previewDark ? 'rgba(255,255,255,0.85)' : colors.inkSecondary },
                          ]}
                        >
                          {formatPHP(parsedWalletBalanceCentavos)}
                        </Text>
                      </View>
                    </View>
                  );
                })()}

                {/* Card Color Picker */}
                <Text style={styles.inputLabel}>Card Color</Text>
                <WalletColorPicker value={walletColor} onChange={setWalletColor} />

                <Text style={styles.inputLabel}>Wallet Name</Text>
              <TextInput
                value={walletName}
                onChangeText={setWalletName}
                placeholder="e.g. Store Cashier, Personal"
                placeholderTextColor={colors.inkMuted}
                style={[styles.textInput, { marginBottom: 12 }]}
              />

              <Text style={styles.inputLabel}>Type</Text>
              <View style={styles.typeRow}>
                {WALLET_TYPE_OPTIONS.map((opt) => {
                  const active = walletType === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => setWalletType(opt.value)}
                      style={[styles.typeOption, active && styles.typeOptionActive]}
                    >
                      <Text
                        style={[
                          styles.typeOptionText,
                          active && styles.typeOptionTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.inputLabel}>
                {editingWallet ? 'Balance (₱)' : 'Initial Balance (₱)'}
              </Text>
              <TextInput
                value={walletBalanceStr}
                onChangeText={setWalletBalanceStr}
                placeholder="0.00"
                placeholderTextColor={colors.inkMuted}
                keyboardType="decimal-pad"
                style={[styles.textInput, { marginBottom: editBalanceChanged ? 12 : 14 }]}
              />

              {editBalanceChanged && (
                <>
                  <Text style={styles.inputLabel}>Reason for balance change</Text>
                  <TextInput
                    value={walletEditReason}
                    onChangeText={setWalletEditReason}
                    placeholder="e.g. Cash count correction"
                    placeholderTextColor={colors.inkMuted}
                    style={[styles.textInput, { marginBottom: 14 }]}
                  />
                </>
              )}

              <Pressable
                onPress={() => setWalletIsDefault((v) => !v)}
                style={styles.defaultToggleRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.defaultToggleTitle}>Auto-add POS sales</Text>
                  <Text style={styles.defaultToggleSub}>
                    Sales from POS will automatically credit this wallet.
                  </Text>
                </View>
                <View
                  style={[
                    styles.toggleTrack,
                    walletIsDefault && styles.toggleTrackActive,
                  ]}
                >
                  <View
                    style={[
                      styles.toggleKnob,
                      walletIsDefault && styles.toggleKnobActive,
                    ]}
                  />
                </View>
              </Pressable>

              <View style={styles.modalActions}>
                <AppButton
                  title="Cancel"
                  onPress={() => setWalletModalVisible(false)}
                  variant="secondary"
                  disabled={submittingWallet}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={editingWallet ? 'Save Changes' : 'Create Wallet'}
                  onPress={handleSaveWallet}
                  variant="primary"
                  loading={submittingWallet}
                  style={{ flex: 1.4 }}
                />
              </View>

              {editingWallet && wallets.length > 1 && (
                <Pressable
                  onPress={() => setDeleteConfirmVisible(true)}
                  disabled={submittingWallet}
                  style={styles.deleteBtn}
                >
                  <Text style={styles.deleteBtnText}>Delete Wallet</Text>
                </Pressable>
              )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </AppModal>

        {/* Modal 3: Compute All Wallets */}
        <AppModal
          visible={totalModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setTotalModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>All Wallets Total</Text>
                <Pressable onPress={() => setTotalModalVisible(false)} hitSlop={8}>
                  <FontAwesome name="times" size={16} color={colors.inkMuted} />
                </Pressable>
              </View>

              <View style={styles.totalHeroBox}>
                <Text style={styles.totalHeroLabel}>Combined Balance</Text>
                <Text
                  style={[
                    styles.totalHeroValue,
                    totals.grandTotal < 0 && { color: colors.danger },
                  ]}
                >
                  {formatPHP(totals.grandTotal)}
                </Text>
                {(totals.storeTotal !== 0 || totals.personalTotal !== 0) && (
                  <Text style={styles.totalHeroSub}>
                    Store {formatPHP(totals.storeTotal)} · Personal{' '}
                    {formatPHP(totals.personalTotal)}
                  </Text>
                )}
              </View>

              <ScrollView style={styles.breakdownList} showsVerticalScrollIndicator={false}>
                {wallets.map((w, idx) => {
                  const share =
                    totals.grandTotal > 0 && w.balance > 0
                      ? Math.round((w.balance / totals.grandTotal) * 100)
                      : 0;
                  return (
                    <Pressable
                      key={w.id}
                      onPress={() => {
                        setTotalModalVisible(false);
                        openWalletHistory(w.id);
                      }}
                      style={[
                        styles.breakdownRow,
                        idx < wallets.length - 1 && styles.rowBorder,
                      ]}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.breakdownName} numberOfLines={1}>
                          {w.name}
                        </Text>
                        <Text style={styles.breakdownMeta}>
                          {getTypeLabel(w.wallet_type)}
                          {totals.grandTotal > 0 && w.balance >= 0 ? ` · ${share}%` : ''}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.breakdownAmount,
                          w.balance < 0 && { color: colors.danger },
                        ]}
                      >
                        {formatPHP(w.balance)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <AppButton
                title="Close"
                onPress={() => setTotalModalVisible(false)}
                variant="secondary"
                size="md"
                style={{ width: '100%' }}
              />
            </View>
          </View>
        </AppModal>

        {/* Modal 4: Confirm Delete Wallet */}
        <AppModal
          visible={deleteConfirmVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!submittingWallet) setDeleteConfirmVisible(false);
          }}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Delete Wallet</Text>
                <Pressable
                  onPress={() => setDeleteConfirmVisible(false)}
                  disabled={submittingWallet}
                  hitSlop={8}
                >
                  <FontAwesome name="times" size={16} color={colors.inkMuted} />
                </Pressable>
              </View>

              <Text style={styles.confirmDeleteText}>
                Are you sure you want to delete{' '}
                <Text style={{ fontWeight: '700', color: colors.ink }}>
                  {editingWallet?.name}
                </Text>
                ? Its current balance is{' '}
                <Text style={{ fontWeight: '700', color: colors.ink }}>
                  {formatPHP(editingWallet?.balance ?? 0)}
                </Text>
                .
              </Text>

              <View style={styles.modalActions}>
                <AppButton
                  title="Cancel"
                  onPress={() => setDeleteConfirmVisible(false)}
                  variant="secondary"
                  disabled={submittingWallet}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={submittingWallet ? 'Deleting…' : 'Delete'}
                  onPress={handleDeleteWallet}
                  variant="danger"
                  loading={submittingWallet}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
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
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    headerTotalBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 11,
      height: 34,
      borderRadius: 10,
    },
    headerTotalText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
    },
    headerAddBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primary,
      paddingHorizontal: 12,
      height: 34,
      borderRadius: 10,
    },
    headerAddText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    skeletonGap: {
      gap: 12,
    },

    // Setup / Empty Card
    setupCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 28,
      alignItems: 'center',
      marginTop: 12,
    },
    setupIconCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.warningSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    setupTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.ink,
      marginBottom: 6,
    },
    setupSub: {
      fontSize: 13,
      color: colors.inkSecondary,
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 18,
      maxWidth: 320,
    },

    // Total Overview Card
    totalOverviewCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 18,
      padding: 20,
      marginBottom: 20,
    },
    totalOverviewTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    totalOverviewLabel: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
      marginBottom: 4,
    },
    totalOverviewAmount: {
      fontSize: 28,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.6,
    },
    totalOverviewBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.activeBorder,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: DS.radius.full,
    },
    totalOverviewBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primary,
    },

    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginBottom: 10,
      paddingHorizontal: 2,
    },
    sectionHeading: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.ink,
    },
    sectionHint: {
      fontSize: 12,
      color: colors.inkMuted,
    },

    // Modern Wallet Card
    walletCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 14,
      marginBottom: 12,
    },
    walletBodyRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    walletThumbBox: {
      width: 92,
      height: 92,
      borderRadius: 12,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
      overflow: 'hidden',
    },
    walletThumbImage: {
      width: '100%',
      height: '100%',
    },
    walletDetailsCol: {
      flex: 1,
      justifyContent: 'center',
    },
    walletTopLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    walletName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
      flex: 1,
      marginRight: 8,
    },
    walletSubText: {
      fontSize: 13,
      color: colors.inkSecondary,
      marginTop: 2,
      marginBottom: 6,
    },
    walletPillRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 8,
    },
    metaPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 6,
    },
    metaPillLabel: {
      fontSize: 12,
      color: colors.inkSecondary,
    },
    metaPillValue: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.ink,
    },
    posPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    posPillText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.primary,
    },
    editIconBtn: {
      width: 28,
      height: 28,
      borderRadius: 6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    walletBalance: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.3,
    },
    walletActionsRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    addCashBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.primarySoft,
      paddingVertical: 9,
      borderRadius: 9,
    },
    addCashText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.primary,
    },
    deductCashBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.dangerSoft,
      paddingVertical: 9,
      borderRadius: 9,
    },
    deductCashText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.danger,
    },
    historyBtn: {
      flex: 0.9,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.surfaceSubtle,
      paddingVertical: 9,
      borderRadius: 9,
    },
    historyBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.inkSecondary,
    },
    historyLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 12,
    },
    historyLinkText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.primary,
    },

    // Modals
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
      maxHeight: '88%',
      ...DS.floatingShadow,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 14,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.ink,
    },
    modalSub: {
      fontSize: 13,
      color: colors.inkSecondary,
      marginTop: 2,
    },
    currentBalanceBox: {
      backgroundColor: colors.bg,
      borderRadius: 10,
      padding: 12,
      marginBottom: 14,
    },
    currentBalanceLabel: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.inkMuted,
      marginBottom: 2,
    },
    currentBalanceValue: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.ink,
    },
    inputLabel: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
      marginBottom: 6,
    },
    amountInput: {
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 20,
      fontWeight: '700',
      color: colors.ink,
      marginBottom: 8,
    },
    quickRow: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: 14,
    },
    quickChip: {
      flex: 1,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 7,
      borderRadius: 8,
      alignItems: 'center',
    },
    quickChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.ink,
    },
    textInput: {
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.ink,
    },
    previewRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 14,
      marginBottom: 16,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    previewLabel: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    previewValue: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
    },
    modalActions: {
      flexDirection: 'row',
      gap: 10,
    },
    typeRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 12,
    },
    typeOption: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
    },
    typeOptionActive: {
      backgroundColor: colors.activeSurface,
      borderColor: colors.activeBorder,
    },
    typeOptionText: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    typeOptionTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    liveCardPreview: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      marginBottom: 14,
    },
    livePreviewThumb: {
      width: 48,
      height: 48,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    livePreviewName: {
      fontSize: 14,
      fontWeight: '700',
    },
    livePreviewBalance: {
      fontSize: 13,
      fontWeight: '600',
      marginTop: 2,
    },
    defaultToggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginBottom: 18,
    },
    defaultToggleTitle: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
    },
    defaultToggleSub: {
      fontSize: 11,
      color: colors.inkMuted,
      marginTop: 1,
    },
    toggleTrack: {
      width: 42,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.borderStrong,
      padding: 2,
      justifyContent: 'center',
    },
    toggleTrackActive: {
      backgroundColor: colors.primary,
    },
    toggleKnob: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: '#FFFFFF',
    },
    toggleKnobActive: {
      alignSelf: 'flex-end',
    },
    deleteBtn: {
      marginTop: 12,
      paddingVertical: 8,
      alignItems: 'center',
    },
    deleteBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.danger,
    },
    confirmDeleteText: {
      fontSize: 14,
      lineHeight: 20,
      color: colors.inkSecondary,
      marginBottom: 20,
    },
    imagePickerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginBottom: 14,
    },
    imagePreviewBox: {
      width: 64,
      height: 64,
      borderRadius: 10,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.border,
    },
    imagePreviewImg: {
      width: '100%',
      height: '100%',
    },
    imagePickerActions: {
      flex: 1,
      gap: 6,
      alignItems: 'flex-start',
    },
    imagePickBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
    },
    imagePickBtnText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.ink,
    },
    imageRemoveBtn: {
      paddingVertical: 2,
    },
    imageRemoveBtnText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.danger,
    },

    // Compute All Modal
    totalHeroBox: {
      backgroundColor: colors.bg,
      borderRadius: 12,
      padding: 16,
      alignItems: 'center',
      marginBottom: 14,
    },
    totalHeroLabel: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
      marginBottom: 4,
    },
    totalHeroValue: {
      fontSize: 30,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.6,
    },
    totalHeroSub: {
      fontSize: 12,
      color: colors.inkMuted,
      marginTop: 4,
      fontWeight: '500',
    },
    breakdownList: {
      maxHeight: 240,
      marginBottom: 16,
    },
    breakdownRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 11,
    },
    rowBorder: {
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    breakdownName: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.ink,
    },
    breakdownMeta: {
      fontSize: 12,
      color: colors.inkMuted,
      marginTop: 1,
    },
    breakdownAmount: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
    },
  });

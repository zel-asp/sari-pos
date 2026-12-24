import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack } from 'expo-router';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppLayout } from '@/components/navigation/app-layout';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { AppButton } from '@/components/ui/app-button';
import { FadeInCard } from '@/components/ui/motion';
import { AnimatedProgressBar } from '@/components/ui/progress-bar';
import { useToast } from '@/components/ui/toast';
import { DS } from '@/constants/design-system';
import { centavosToPesos, formatPHP, pesosToCentavos } from '@/utils/currency';

export default function SettingsScreen() {
  const toast = useToast();
  const { settings, colors, updateSettings, uploadLogo, removeLogo } =
    useAppSettings();
  const { isOnline, pendingCount, isCheckingConnection, openSyncModal, checkConnectivity } =
    useOffline();

  const [storeName, setStoreName] = useState(settings.storeName);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [targetPesosStr, setTargetPesosStr] = useState(
    String(Math.round(centavosToPesos(settings.monthlySalesTarget))),
  );
  const [lowStockStr, setLowStockStr] = useState(String(settings.defaultLowStockThreshold));
  const [markupStr, setMarkupStr] = useState(String(settings.defaultMarkupPercent));

  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [prevSettingsRef, setPrevSettingsRef] = useState(settings);
  if (settings !== prevSettingsRef) {
    setPrevSettingsRef(settings);
    setStoreName(settings.storeName);
    setOwnerName(settings.ownerName);
    setTargetPesosStr(String(Math.round(centavosToPesos(settings.monthlySalesTarget))));
    setLowStockStr(String(settings.defaultLowStockThreshold));
    setMarkupStr(String(settings.defaultMarkupPercent));
  }

  useEffect(() => {
    if (!saving) return;
    const t = setTimeout(() => {
      setSaveProgress((p) => (p < 85 ? 85 : p));
    }, 180);
    return () => clearTimeout(t);
  }, [saving]);

  const handlePickLogo = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setUploadingLogo(true);
      await uploadLogo({
        uri: asset.uri,
        base64: asset.base64,
        mimeType: asset.mimeType || 'image/jpeg',
      });
      toast.success('Logo Updated', 'Store logo saved to Supabase Storage.');
    } catch (err) {
      toast.error(
        'Upload Failed',
        err instanceof Error ? err.message : 'Could not upload store logo.',
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    try {
      setUploadingLogo(true);
      await removeLogo();
      toast.info('Logo Removed', 'Reverted to default store icon.');
    } catch {
      toast.error('Remove Failed', 'Could not remove store logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async () => {
    const cleanName = storeName.trim();
    if (!cleanName) {
      toast.warning('Store Name Required', 'Please enter a store name.');
      return;
    }

    const parsedTarget = parseFloat(targetPesosStr || '0');
    const parsedLowStock = parseFloat(lowStockStr || '5');
    const parsedMarkup = parseFloat(markupStr || '15');

    if (isNaN(parsedTarget) || parsedTarget <= 0) {
      toast.warning('Invalid Target', 'Enter a monthly sales target greater than ₱0.');
      return;
    }

    try {
      setSaving(true);
      setSaveProgress(35);
      const { synced } = await updateSettings({
        storeName: cleanName,
        ownerName: ownerName.trim(),
        monthlySalesTarget: pesosToCentavos(parsedTarget),
        defaultLowStockThreshold: Math.max(0, isNaN(parsedLowStock) ? 5 : parsedLowStock),
        defaultMarkupPercent: Math.max(0, isNaN(parsedMarkup) ? 15 : parsedMarkup),
      });
      setSaveProgress(100);
      toast.success(
        synced ? 'Settings Saved' : 'Saved Locally',
        synced
          ? 'Your store settings are synced with Supabase.'
          : 'Offline — changes saved on this device.',
      );
    } catch (err) {
      toast.error(
        'Save Failed',
        err instanceof Error ? err.message : 'Could not save settings.',
      );
    } finally {
      setTimeout(() => {
        setSaving(false);
        setSaveProgress(0);
      }, 280);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout activeTab="settings" title="Settings">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, backgroundColor: colors.bg }}
        >
          <ScrollView
            style={{ flex: 1, backgroundColor: colors.bg }}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16}
          >
            <View style={styles.inner}>
              {/* Store Profile Card */}
              <FadeInCard delay={0}>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View style={[styles.iconBadge, { backgroundColor: colors.primarySoft }]}>
                      <FontAwesome5 name="store" size={13} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardTitle, { color: colors.ink }]}>Store Profile</Text>
                      <Text style={[styles.cardSub, { color: colors.inkMuted }]}>
                        Shown on your Home header, sidebar, and receipts.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.logoRow}>
                    <View
                      style={[
                        styles.logoCircle,
                        { backgroundColor: colors.primary, borderColor: colors.border },
                      ]}
                    >
                      {uploadingLogo ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : settings.storeLogoUrl ? (
                        <Image
                          source={{ uri: settings.storeLogoUrl }}
                          style={styles.logoImage}
                          contentFit="cover"
                        />
                      ) : (
                        <FontAwesome5 name="store" size={24} color="#FFFFFF" />
                      )}
                    </View>
                    <View style={styles.logoActions}>
                      <Pressable
                        onPress={() => {
                          void handlePickLogo();
                        }}
                        disabled={uploadingLogo}
                        style={({ pressed }) => [
                          styles.logoBtn,
                          {
                            backgroundColor: colors.surfaceSubtle,
                            borderColor: colors.border,
                          },
                          pressed && { opacity: 0.75 },
                        ]}
                      >
                        <FontAwesome5 name="image" size={12} color={colors.primary} />
                        <Text style={[styles.logoBtnText, { color: colors.ink }]}>
                          {settings.storeLogoUrl ? 'Change Logo' : 'Upload Logo'}
                        </Text>
                      </Pressable>
                      {settings.storeLogoUrl ? (
                        <Pressable
                          onPress={() => {
                            void handleRemoveLogo();
                          }}
                          disabled={uploadingLogo}
                          hitSlop={6}
                        >
                          <Text style={[styles.removeLogoText, { color: colors.danger }]}>
                            Remove Logo
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>

                  <Text style={[styles.label, { color: colors.inkSecondary }]}>Store Name</Text>
                  <TextInput
                    value={storeName}
                    onChangeText={setStoreName}
                    placeholder="My Sari-Sari Store"
                    placeholderTextColor={colors.inkMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                        color: colors.ink,
                      },
                    ]}
                  />

                  <Text style={[styles.label, { color: colors.inkSecondary }]}>Owner Name</Text>
                  <TextInput
                    value={ownerName}
                    onChangeText={setOwnerName}
                    placeholder="Your name"
                    placeholderTextColor={colors.inkMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                        color: colors.ink,
                        marginBottom: 0,
                      },
                    ]}
                  />
                </View>
              </FadeInCard>

              {/* Sales Target & POS Defaults */}
              <FadeInCard delay={60}>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View style={[styles.iconBadge, { backgroundColor: colors.primarySoft }]}>
                      <FontAwesome5 name="bullseye" size={13} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardTitle, { color: colors.ink }]}>
                        Sales Target & POS Defaults
                      </Text>
                      <Text style={[styles.cardSub, { color: colors.inkMuted }]}>
                        Drives your Analytics target bar and product defaults.
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.label, { color: colors.inkSecondary }]}>
                    Monthly Sales Target (₱)
                  </Text>
                  <TextInput
                    value={targetPesosStr}
                    onChangeText={setTargetPesosStr}
                    placeholder="30000"
                    placeholderTextColor={colors.inkMuted}
                    keyboardType="numeric"
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                        color: colors.ink,
                      },
                    ]}
                  />
                  <Text style={[styles.helperText, { color: colors.inkMuted }]}>
                    Current target:{' '}
                    {formatPHP(pesosToCentavos(parseFloat(targetPesosStr || '0') || 0))}
                  </Text>

                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.inkSecondary }]}>
                        Low-Stock Alert
                      </Text>
                      <TextInput
                        value={lowStockStr}
                        onChangeText={setLowStockStr}
                        placeholder="5"
                        placeholderTextColor={colors.inkMuted}
                        keyboardType="numeric"
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.surfaceSubtle,
                            borderColor: colors.border,
                            color: colors.ink,
                            marginBottom: 0,
                          },
                        ]}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.inkSecondary }]}>
                        Default Markup (%)
                      </Text>
                      <TextInput
                        value={markupStr}
                        onChangeText={setMarkupStr}
                        placeholder="15"
                        placeholderTextColor={colors.inkMuted}
                        keyboardType="numeric"
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.surfaceSubtle,
                            borderColor: colors.border,
                            color: colors.ink,
                            marginBottom: 0,
                          },
                        ]}
                      />
                    </View>
                  </View>
                </View>
              </FadeInCard>

              {/* System & Sync Status */}
              <FadeInCard delay={150}>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View
                      style={[
                        styles.iconBadge,
                        { backgroundColor: isOnline ? colors.successSoft : colors.warningSoft },
                      ]}
                    >
                      <FontAwesome5
                        name={isOnline ? 'wifi' : 'exclamation-triangle'}
                        size={12}
                        color={isOnline ? colors.success : colors.warningDark}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardTitle, { color: colors.ink }]}>
                        Connection & Offline Sync
                      </Text>
                      <Text style={[styles.cardSub, { color: colors.inkMuted }]}>
                        {isOnline ? 'Connected to Supabase' : 'Offline — saving locally'} ·{' '}
                        {pendingCount} pending {pendingCount === 1 ? 'action' : 'actions'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.syncActionsRow}>
                    <AppButton
                      title="Sync & Refresh"
                      onPress={() => {
                        void checkConnectivity();
                      }}
                      loading={isCheckingConnection}
                      loadingText="Checking..."
                      variant="secondary"
                      size="md"
                      icon={<FontAwesome5 name="sync-alt" size={12} color={colors.ink} />}
                      style={{ flex: 1 }}
                    />
                    {pendingCount > 0 ? (
                      <AppButton
                        title={`Review (${pendingCount})`}
                        onPress={openSyncModal}
                        variant="primary"
                        size="md"
                        style={{ flex: 1 }}
                      />
                    ) : null}
                  </View>
                </View>
              </FadeInCard>

              {saving ? (
                <View
                  style={[
                    styles.progressBox,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <AnimatedProgressBar
                    progress={saveProgress}
                    label="Saving settings..."
                    fillColor={colors.primary}
                  />
                </View>
              ) : null}

              <AppButton
                title="Save Settings"
                onPress={handleSave}
                loading={saving}
                loadingText="Saving..."
                variant="primary"
                size="lg"
                icon={<FontAwesome5 name="check" size={13} color="#FFFFFF" />}
                style={{ marginTop: 4 }}
              />

              <Text style={[styles.footerVersion, { color: colors.inkMuted }]}>
                Sari POS · v1.0.0 · Powered by Expo & Supabase
              </Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </AppLayout>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  inner: {
    width: '100%',
    maxWidth: DS.layout.formMaxWidth,
    alignSelf: 'center',
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    marginBottom: 14,
    ...DS.subtleShadow,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  cardSub: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 18,
  },
  logoCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  logoActions: {
    gap: 8,
  },
  logoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  logoBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  removeLogoText: {
    fontSize: 12,
    fontWeight: '600',
    paddingLeft: 2,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 14,
  },
  helperText: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: -8,
    marginBottom: 14,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 12,
  },
  syncActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  progressBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  footerVersion: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 18,
  },
});

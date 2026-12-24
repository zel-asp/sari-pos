import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import {
  CameraView,
  scanFromURLAsync,
  useCameraPermissions,
  type BarcodeScanningResult,
  type BarcodeSettings,
  type BarcodeType,
  type CameraMountError,
} from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { AppButton } from '@/components/ui/app-button';

interface BarcodeScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScan: (barcode: string, type: string) => void;
  title?: string;
}

const SUPPORTED_BARCODE_TYPES: BarcodeType[] = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'code93',
  'itf14',
  'codabar',
  'qr',
  'datamatrix',
  'pdf417',
  'aztec',
];

const BARCODE_SCANNER_SETTINGS: BarcodeSettings = {
  barcodeTypes: SUPPORTED_BARCODE_TYPES,
};

const ZOOM_LEVELS = [0, 0.2, 0.4] as const;
const ZOOM_LABELS = ['1×', '1.5×', '2×'] as const;

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCAN_FRAME_WIDTH = Math.min(SCREEN_WIDTH * 0.84, 310);
const SCAN_FRAME_HEIGHT = Math.min(SCREEN_WIDTH * 0.56, 210);

const CAN_USE_MODERN_ANDROID_SCANNER =
  Platform.OS === 'android' && Boolean(CameraView.isModernBarcodeScannerAvailable);

export function BarcodeScannerModal({
  visible,
  onClose,
  onScan,
  title = 'Scan Product Code',
}: BarcodeScannerModalProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [zoomIndex, setZoomIndex] = useState(0);
  const [manualCode, setManualCode] = useState('');
  const [mountError, setMountError] = useState<string | null>(null);
  const [scanStatusText, setScanStatusText] = useState<string | null>(null);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [useInlineFallback, setUseInlineFallback] = useState(false);
  const [prevVisible, setPrevVisible] = useState(visible);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setMountError(null);
      setScanStatusText(null);
      setManualCode('');
      setUseInlineFallback(false);
      setZoomIndex(0);
    }
  }

  const scannedRef = useRef(false);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (visible) {
      scannedRef.current = false;
    }
  }, [visible]);

  // Animated laser scan line
  const [scanAnim] = useState(() => new Animated.Value(0));

  const usingModernScanner = CAN_USE_MODERN_ANDROID_SCANNER && !useInlineFallback;
  const showInlineModal = visible && !usingModernScanner;

  // Use native Google ML Kit Code Scanner on Android when available
  useEffect(() => {
    if (!visible || !usingModernScanner) return;

    let active = true;
    const subscription = CameraView.onModernBarcodeScanned((result) => {
      if (!active || scannedRef.current) return;
      const data = result.data?.trim();
      if (!data) return;
      scannedRef.current = true;
      onScanRef.current(data, result.type || 'barcode');
      onCloseRef.current();
    });

    CameraView.launchScanner({
      barcodeTypes: SUPPORTED_BARCODE_TYPES,
    }).catch((err: unknown) => {
      if (!active || scannedRef.current) return;
      const message =
        err instanceof Error ? `${err.name} ${err.message}`.toLowerCase() : String(err).toLowerCase();
      const cancelled = message.includes('cancel');
      if (cancelled) {
        onCloseRef.current();
      } else {
        setUseInlineFallback(true);
      }
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [visible, usingModernScanner]);

  useEffect(() => {
    if (!showInlineModal) return;

    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(scanAnim, {
          toValue: 1,
          duration: 2000,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(scanAnim, {
          toValue: 0,
          duration: 2000,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]),
    );
    animation.start();

    return () => {
      animation.stop();
    };
  }, [showInlineModal, scanAnim]);

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (scannedRef.current) return;
    const data = result.data?.trim();
    if (!data) return;

    scannedRef.current = true;
    onScan(data, result.type || 'barcode');
    onClose();
  };

  const handleMountError = (event: CameraMountError) => {
    setMountError(event.message || 'Unable to start camera preview.');
  };

  const handleScanFromPhoto = async () => {
    try {
      setScanningPhoto(true);
      setScanStatusText(null);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;

      const scannedResults = await scanFromURLAsync(
        result.assets[0].uri,
        SUPPORTED_BARCODE_TYPES,
      );
      const first = scannedResults.find((r) => r.data && r.data.trim().length > 0);
      if (first) {
        scannedRef.current = true;
        onScan(first.data.trim(), first.type || 'barcode');
        onClose();
      } else {
        setScanStatusText('No barcode or QR code detected in that photo.');
      }
    } catch {
      setScanStatusText('Could not read barcode from photo. Try entering it below.');
    } finally {
      setScanningPhoto(false);
    }
  };

  const handleManualSubmit = () => {
    const clean = manualCode.trim();
    if (!clean) return;
    scannedRef.current = true;
    onScan(clean, 'manual');
    onClose();
  };

  const laserTranslateY = scanAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, SCAN_FRAME_HEIGHT - 4],
  });

  if (!showInlineModal) {
    return null;
  }

  return (
    <AppModal
      visible={showInlineModal}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        {/* Header Bar */}
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn}>
            <FontAwesome name="times" size={20} color="#ffffff" />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setZoomIndex((idx) => (idx + 1) % ZOOM_LEVELS.length)}
              hitSlop={10}
              style={styles.zoomBtn}
              accessibilityLabel="Cycle camera zoom"
            >
              <Text style={styles.zoomBtnText}>{ZOOM_LABELS[zoomIndex]}</Text>
            </Pressable>
            <Pressable
              onPress={() => setTorch((t) => !t)}
              hitSlop={10}
              style={[styles.headerActionBtn, torch && styles.headerActionBtnActive]}
              accessibilityLabel="Toggle flashlight"
            >
              <FontAwesome5
                name="bolt"
                size={15}
                color={torch ? '#fbbf24' : '#ffffff'}
              />
            </Pressable>
            <Pressable
              onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
              hitSlop={10}
              style={styles.headerActionBtn}
              accessibilityLabel="Switch camera"
            >
              <FontAwesome5 name="sync-alt" size={14} color="#ffffff" />
            </Pressable>
          </View>
        </View>

        {/* Camera or Permission Flow */}
        {!permission ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color="#34d399" />
            <Text style={[styles.permissionText, { marginTop: 12 }]}>
              Loading camera status...
            </Text>
          </View>
        ) : !permission.granted ? (
          <View style={styles.permissionCard}>
            <View style={styles.permissionIconCircle}>
              <FontAwesome5 name="camera" size={32} color="#059669" />
            </View>
            <Text style={styles.permissionTitle}>Camera Permission Required</Text>
            <Text style={styles.permissionSubtitle}>
              Sari POS needs camera access to scan 1D retail barcodes (EAN-13, UPC, Code 128) and
              2D codes (QR, DataMatrix, PDF417).
            </Text>
            <AppButton
              onPress={() => {
                void requestPermission();
              }}
              title="Grant Camera Access"
              icon={<FontAwesome5 name="check" size={14} color="#ffffff" />}
              size="lg"
              style={{ width: '100%', marginBottom: 12 }}
            />
            <AppButton
              onPress={onClose}
              title="Cancel & Enter Manually"
              variant="secondary"
              size="md"
              style={{ width: '100%' }}
            />
          </View>
        ) : (
          <View style={styles.cameraWrapper}>
            <CameraView
              style={styles.camera}
              facing={facing}
              autofocus="on"
              zoom={ZOOM_LEVELS[zoomIndex]}
              enableTorch={torch}
              barcodeScannerSettings={BARCODE_SCANNER_SETTINGS}
              onBarcodeScanned={handleBarcodeScanned}
              onMountError={handleMountError}
            />

            {/* Dark Mask Overlay around target area */}
            <View pointerEvents="none" style={styles.maskContainer}>
              <View style={styles.maskTop} />
              <View style={styles.maskMiddle}>
                <View style={styles.maskSide} />
                <View style={styles.scanTarget}>
                  <View style={[styles.corner, styles.cornerTopLeft]} />
                  <View style={[styles.corner, styles.cornerTopRight]} />
                  <View style={[styles.corner, styles.cornerBottomLeft]} />
                  <View style={[styles.corner, styles.cornerBottomRight]} />

                  <Animated.View
                    style={[
                      styles.laserLine,
                      {
                        transform: [{ translateY: laserTranslateY }],
                      },
                    ]}
                  />
                </View>
                <View style={styles.maskSide} />
              </View>
              <View style={styles.maskBottomFiller} />
            </View>

            {/* Interactive Controls Panel at Bottom */}
            <View style={styles.bottomControls}>
              <View style={styles.supportedBadge}>
                <FontAwesome5
                  name="barcode"
                  size={13}
                  color="#34d399"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.supportedText}>1D Barcodes & 2D QR Codes</Text>
              </View>

              {mountError ? (
                <Text style={styles.errorText}>{mountError}</Text>
              ) : scanStatusText ? (
                <Text style={styles.statusText}>{scanStatusText}</Text>
              ) : (
                <Text style={styles.hintText}>
                  Hold steady about 15 cm away. Tap {ZOOM_LABELS[zoomIndex]} to zoom in on small
                  barcodes.
                </Text>
              )}

              {Platform.OS !== 'web' ? (
                <Pressable
                  onPress={() => {
                    void handleScanFromPhoto();
                  }}
                  disabled={scanningPhoto}
                  style={({ pressed }) => [
                    styles.photoBtn,
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  {scanningPhoto ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <FontAwesome5 name="image" size={13} color="#ffffff" />
                  )}
                  <Text style={styles.photoBtnText}>
                    {scanningPhoto ? 'Scanning photo...' : 'Scan from Photo'}
                  </Text>
                </Pressable>
              ) : null}

              <View style={styles.manualRow}>
                <TextInput
                  value={manualCode}
                  onChangeText={setManualCode}
                  onSubmitEditing={handleManualSubmit}
                  placeholder="Or type barcode manually..."
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  style={styles.manualInput}
                />
                <Pressable
                  onPress={handleManualSubmit}
                  disabled={!manualCode.trim()}
                  style={({ pressed }) => [
                    styles.manualSubmitBtn,
                    !manualCode.trim() && { opacity: 0.5 },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={styles.manualSubmitText}>Use</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090d16',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 54 : 20,
    paddingBottom: 14,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    zIndex: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  closeBtn: {
    padding: 8,
  },
  headerTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.2,
    marginHorizontal: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  zoomBtn: {
    minWidth: 42,
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerActionBtnActive: {
    backgroundColor: 'rgba(251, 191, 36, 0.25)',
    borderWidth: 1.5,
    borderColor: '#fbbf24',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  permissionCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    maxWidth: 400,
    alignSelf: 'center',
  },
  permissionIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(5, 150, 105, 0.15)',
    borderWidth: 2,
    borderColor: '#10b981',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  permissionTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#ffffff',
    textAlign: 'center',
    marginBottom: 10,
  },
  permissionSubtitle: {
    fontSize: 14,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 26,
  },
  permissionText: {
    color: '#cbd5e1',
    fontSize: 14,
  },
  cameraWrapper: {
    flex: 1,
    position: 'relative',
  },
  camera: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  maskContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  maskTop: {
    flex: 0.75,
    backgroundColor: 'rgba(0, 0, 0, 0.52)',
  },
  maskMiddle: {
    height: SCAN_FRAME_HEIGHT,
    flexDirection: 'row',
  },
  maskSide: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.52)',
  },
  scanTarget: {
    width: SCAN_FRAME_WIDTH,
    height: SCAN_FRAME_HEIGHT,
    position: 'relative',
    backgroundColor: 'transparent',
  },
  maskBottomFiller: {
    flex: 1.45,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  bottomControls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 36 : 22,
    alignItems: 'center',
    gap: 10,
  },
  corner: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderColor: '#10b981',
  },
  cornerTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 6,
  },
  cornerTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 6,
  },
  cornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 6,
  },
  cornerBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 6,
  },
  laserLine: {
    position: 'absolute',
    left: 8,
    right: 8,
    height: 2.5,
    backgroundColor: '#34d399',
    shadowColor: '#10b981',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
    borderRadius: 2,
  },
  supportedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(5, 150, 105, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.5)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  supportedText: {
    color: '#34d399',
    fontSize: 12,
    fontWeight: '700',
  },
  hintText: {
    color: '#e2e8f0',
    fontSize: 12,
    textAlign: 'center',
    fontWeight: '500',
    maxWidth: 300,
    lineHeight: 17,
  },
  statusText: {
    color: '#fbbf24',
    fontSize: 12,
    textAlign: 'center',
    fontWeight: '600',
    maxWidth: 300,
  },
  errorText: {
    color: '#f87171',
    fontSize: 12,
    textAlign: 'center',
    fontWeight: '600',
    maxWidth: 300,
  },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  photoBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  manualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    maxWidth: 340,
  },
  manualInput: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#ffffff',
  },
  manualSubmitBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualSubmitText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});

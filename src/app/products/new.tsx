import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Image,
  Alert,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import { FontAwesome5, FontAwesome, Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useToast } from '@/components/ui/toast';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { type ThemeColors } from '@/constants/design-system';
import { AppButton } from '@/components/ui/app-button';
import { CornerRibbon } from '@/components/ui/corner-ribbon';
import { FilterChips } from '@/components/ui/filter-chips';
import { AnimatedProgressBar } from '@/components/ui/progress-bar';
import { BarcodeScannerModal } from '@/components/camera/barcode-scanner-modal';
import { ReceiptReviewModal } from '@/components/receipt/receipt-review-modal';
import { ProductRepository } from '@/database/repositories/product-repository';
import { formatPHP, pesosToCentavos } from '@/utils/currency';
import { type Product, type UnitOfMeasurement } from '@/types/database';
import {
  parseReceiptsWithGemini,
  type ReceiptScanResult,
  type ScannedReceiptItem,
} from '@/lib/gemini';

function normalizeProductName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface QueuedImage {
  id: string;
  uri: string;
  base64?: string | null;
  mimeType?: string;
}

const COMMON_UNITS: UnitOfMeasurement[] = [
  'piece',
  'pack',
  'bottle',
  'sachet',
  'box',
  'can',
  'kg',
  'g',
];

const COMMON_CATEGORIES = [
  'Beverages',
  'Instant Noodles',
  'Canned Goods',
  'Snacks & Candies',
  'Condiments',
  'Rice & Grains',
  'Personal Care',
  'Household',
  'Fresh Food',
  'General',
];

export default function NewProductScreen() {
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const params = useLocalSearchParams<{ barcode?: string }>();

  const toast = useToast();

  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState(params.barcode || '');
  const [category, setCategory] = useState('General');
  const [customCategory, setCustomCategory] = useState('');
  const [costPriceStr, setCostPriceStr] = useState('');
  const [sellingPriceStr, setSellingPriceStr] = useState('');
  const [stockStr, setStockStr] = useState('0');
  const [unit, setUnit] = useState<UnitOfMeasurement>('piece');
  const [minStockStr, setMinStockStr] = useState('5');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  // Duplicate / restock matching states
  const [existingProducts, setExistingProducts] = useState<Product[]>([]);
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    ProductRepository.getAll({ status: 'active' })
      .then((list) => {
        if (active) setExistingProducts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const matchedProduct = useMemo<Product | null>(() => {
    const trimmedCode = barcode.trim();
    if (trimmedCode) {
      const byBarcode = existingProducts.find((p) => (p.barcode || '').trim() === trimmedCode);
      if (byBarcode) return byBarcode;
    }
    const normName = normalizeProductName(name);
    if (!normName) return null;
    return existingProducts.find((p) => normalizeProductName(p.name) === normName) ?? null;
  }, [existingProducts, name, barcode]);

  const nameSuggestions = useMemo<Product[]>(() => {
    const norm = normalizeProductName(name);
    if (!norm) return [];
    return existingProducts
      .filter((p) => normalizeProductName(p.name).includes(norm))
      .sort((a, b) => {
        const aStarts = normalizeProductName(a.name).startsWith(norm) ? 0 : 1;
        const bStarts = normalizeProductName(b.name).startsWith(norm) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 5);
  }, [existingProducts, name]);

  const applyExistingProduct = (product: Product, preserveQtyAndPrices = false) => {
    setName(product.name);
    if (product.barcode && !barcode.trim()) {
      setBarcode(product.barcode);
    } else if (product.barcode) {
      setBarcode(product.barcode);
    }
    if (COMMON_CATEGORIES.includes(product.category)) {
      setCategory(product.category);
      setCustomCategory('');
    } else {
      setCategory('Other');
      setCustomCategory(product.category);
    }
    if (COMMON_UNITS.includes(product.unit as UnitOfMeasurement)) {
      setUnit(product.unit as UnitOfMeasurement);
    }
    if (!preserveQtyAndPrices) {
      setCostPriceStr(product.cost_price > 0 ? (product.cost_price / 100).toFixed(2) : '');
      setSellingPriceStr(product.selling_price > 0 ? (product.selling_price / 100).toFixed(2) : '');
      if (parseFloat(stockStr || '0') <= 0) {
        setStockStr('1');
      }
    }
    setMinStockStr(String(product.minimum_stock ?? 5));
    setBarcodeError(null);
    setShowNameSuggestions(false);
  };

  // Receipt Scanner states
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStageText, setScanStageText] = useState('Preparing receipt photos...');
  const [saveProgress, setSaveProgress] = useState(0);
  const [saveStageText, setSaveStageText] = useState('Saving product...');
  const [receiptScanResult, setReceiptScanResult] = useState<ReceiptScanResult | null>(null);
  const [showReceiptReview, setShowReceiptReview] = useState(false);
  const [imageQueue, setImageQueue] = useState<QueuedImage[]>([]);
  const [activeScannedItemId, setActiveScannedItemId] = useState<string | null>(null);

  const checkBarcodeDuplicate = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) {
      setBarcodeError(null);
      return;
    }
    const existing = existingProducts.find((p) => (p.barcode || '').trim() === trimmed);
    if (existing) {
      if (matchedProduct && existing.id !== matchedProduct.id) {
        setBarcodeError(`Barcode "${trimmed}" already belongs to "${existing.name}".`);
      } else {
        setBarcodeError(null);
      }
    } else {
      setBarcodeError(null);
    }
  };

  const getBase64FromUri = async (uri: string): Promise<string> => {
    const response = await fetch(uri);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        const base64 = dataUrl.replace(/^data:image\/[a-z]+;base64,/, '');
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const handleTakeReceiptPhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        toast.error('Camera Permission Denied', 'Camera permission is required to snap receipt photos.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const newImage: QueuedImage = {
          id: `photo-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          uri: asset.uri,
          base64: asset.base64,
          mimeType: asset.mimeType || 'image/jpeg',
        };
        setImageQueue((prev) => {
          const updated = [...prev, newImage];
          toast.success(
            'Photo Added to Queue',
            `Photo #${updated.length} queued. Snap more or tap "Extract All".`
          );
          return updated;
        });
      }
    } catch {
      toast.error('Camera Error', 'Could not open camera.');
    }
  };

  const handlePickReceiptFile = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.85,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const newImages: QueuedImage[] = result.assets.map((asset, idx) => ({
          id: `upload-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
          uri: asset.uri,
          base64: asset.base64,
          mimeType: asset.mimeType || 'image/jpeg',
        }));
        setImageQueue((prev) => {
          const updated = [...prev, ...newImages];
          toast.success(
            'Photos Queued',
            `Added ${newImages.length} photo${newImages.length > 1 ? 's' : ''} (${updated.length} total in queue).`
          );
          return updated;
        });
      }
    } catch {
      toast.error('File Error', 'Could not select image file.');
    }
  };

  const handleRemoveQueuedImage = (id: string) => {
    setImageQueue((prev) => prev.filter((img) => img.id !== id));
  };

  const handleClearQueue = () => {
    setImageQueue([]);
  };

  const handleProcessQueue = async () => {
    if (imageQueue.length === 0) {
      toast.warning('Queue is Empty', 'Please take or insert at least one receipt photo first.');
      return;
    }

    let progressTimer: ReturnType<typeof setInterval> | null = null;
    try {
      setIsScanningReceipt(true);
      setScanProgress(12);
      setScanStageText(
        `Preparing ${imageQueue.length} receipt ${imageQueue.length === 1 ? 'photo' : 'photos'}...`,
      );

      const preparedImages = await Promise.all(
        imageQueue.map(async (img) => {
          let b64 = img.base64;
          if (!b64) {
            b64 = await getBase64FromUri(img.uri);
          }
          return {
            base64: b64,
            mimeType: img.mimeType || 'image/jpeg',
          };
        })
      );

      setScanProgress(34);
      setScanStageText('Sending to Gemini AI OCR...');

      let simulated = 34;
      progressTimer = setInterval(() => {
        simulated = Math.min(88, simulated + (simulated < 62 ? 6 : 3));
        setScanProgress(simulated);
        if (simulated >= 72) {
          setScanStageText('Matching items against your inventory...');
        } else if (simulated >= 52) {
          setScanStageText('Extracting prices, quantities & categories...');
        }
      }, 450);

      const result = await parseReceiptsWithGemini(preparedImages);

      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }

      setScanProgress(100);
      setScanStageText('Done! Loading scanned items...');

      if (!result.items || result.items.length === 0) {
        toast.warning(
          'No Items Found',
          'Could not detect purchased items in the uploaded photos. Please ensure the receipts are well-lit and legible.'
        );
        return;
      }

      // Clear image queue now that extraction is complete
      setImageQueue([]);

      if (result.items.length === 1) {
        handleApplySingleItem(result.items[0]);
        setReceiptScanResult(result);
        toast.success(
          'Product Details Auto-Filled!',
          `Loaded "${result.items[0].name}" (Cost: ₱${result.items[0].costPrice.toFixed(2)}, SRP: ₱${result.items[0].sellingPrice.toFixed(2)}).`
        );
        return;
      }

      setReceiptScanResult(result);
      setShowReceiptReview(true);
      toast.success(
        'Receipts Processed!',
        `Extracted ${result.items.length} items from ${result.storeName || 'receipt'}.`
      );
    } catch (err) {
      console.error('[Receipt Scanner Error]', err);
      toast.error(
        'Scan Failed',
        err instanceof Error ? err.message : 'Failed to parse receipts with AI.'
      );
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      setIsScanningReceipt(false);
      setScanProgress(0);
    }
  };

  const handleApplySingleItem = (item: ScannedReceiptItem) => {
    setActiveScannedItemId(item.id);
    setName(item.name);
    setCostPriceStr(item.costPrice ? item.costPrice.toFixed(2) : '');
    setSellingPriceStr(item.sellingPrice ? item.sellingPrice.toFixed(2) : '');
    setStockStr(String(item.quantity || 1));
    if (COMMON_CATEGORIES.includes(item.category)) {
      setCategory(item.category);
    } else {
      setCategory('Other');
      setCustomCategory(item.category);
    }
    if (COMMON_UNITS.includes(item.unit as UnitOfMeasurement)) {
      setUnit(item.unit as UnitOfMeasurement);
    }
    if (item.barcode) {
      setBarcode(item.barcode);
    }
    setShowNameSuggestions(false);
    setBarcodeError(null);
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.warning('Product Name Required', 'Please enter a product name before saving.');
      return;
    }

    const costNum = parseFloat(costPriceStr || '0');
    const sellingNum = parseFloat(sellingPriceStr || '0');
    const stockNum = parseFloat(stockStr || '0');
    const minStockNum = parseFloat(minStockStr || '5');

    if (isNaN(sellingNum) || sellingNum <= 0) {
      toast.error('Invalid Selling Price', 'Please enter a valid selling price greater than ₱0.00.');
      return;
    }

    if (isNaN(costNum) || costNum < 0) {
      toast.error('Invalid Cost Price', 'Cost price cannot be negative.');
      return;
    }

    if (isNaN(stockNum) || stockNum < 0) {
      toast.error('Invalid Initial Stock', 'Initial stock quantity cannot be negative.');
      return;
    }

    if (isNaN(minStockNum) || minStockNum < 0) {
      toast.error('Invalid Alert Threshold', 'Low stock alert threshold cannot be negative.');
      return;
    }

    if (sellingNum < costNum) {
      toast.warning('Price Margin Notice', `Selling price (₱${sellingNum.toFixed(2)}) is less than cost (₱${costNum.toFixed(2)}). Saving item...`);
    }

    // Check if barcode conflicts with a DIFFERENT product
    const trimmedBarcode = barcode.trim();
    if (trimmedBarcode) {
      const byBarcode = existingProducts.find((p) => (p.barcode || '').trim() === trimmedBarcode);
      if (byBarcode && (!matchedProduct || byBarcode.id !== matchedProduct.id)) {
        setBarcodeError(`Barcode "${trimmedBarcode}" is already assigned to "${byBarcode.name}".`);
        toast.error('Duplicate Barcode', `Barcode "${trimmedBarcode}" already belongs to "${byBarcode.name}".`);
        return;
      }
    }

    await submitProduct();
  };

  const submitProduct = async () => {
    try {
      setIsSubmitting(true);
      setSaveProgress(25);
      setSaveStageText('Validating product details...');
      const selectedCategory = category === 'Other' ? (customCategory.trim() || 'General') : category;
      const costCentavos = pesosToCentavos(parseFloat(costPriceStr || '0'));
      const sellingCentavos = pesosToCentavos(parseFloat(sellingPriceStr || '0'));
      const stock = parseFloat(stockStr || '0');
      const minStock = parseFloat(minStockStr || '5');
      const isRestock = matchedProduct !== null;

      if (matchedProduct) {
        setSaveProgress(55);
        setSaveStageText(`Updating "${matchedProduct.name}"...`);
        await ProductRepository.update(matchedProduct.id, {
          category: selectedCategory,
          cost_price: costCentavos,
          selling_price: sellingCentavos,
          unit,
          minimum_stock: minStock,
          ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
        });
        if (stock >= 1) {
          setSaveProgress(82);
          setSaveStageText(`Recording +${stock} restock movement...`);
          await ProductRepository.adjustStock(matchedProduct.id, {
            quantityDelta: stock,
            reason:
              activeScannedItemId && receiptScanResult?.storeName
                ? `Restock from receipt (${receiptScanResult.storeName})`
                : 'Restock from Add Product form',
            movementType: 'restock',
            referenceType: 'manual',
          });
        }
      } else {
        setSaveProgress(65);
        setSaveStageText(`Adding "${name.trim()}" to inventory...`);
        await ProductRepository.create({
          name: name.trim(),
          barcode: barcode.trim() || null,
          category: selectedCategory,
          cost_price: costCentavos,
          selling_price: sellingCentavos,
          stock_quantity: stock,
          unit,
          minimum_stock: minStock,
        });
      }
      setSaveProgress(100);
      setSaveStageText('Saved!');

      ProductRepository.getAll({ status: 'active' })
        .then((list) => setExistingProducts(list))
        .catch(() => {});

      // Handle batch receipt items if currently active
      if (receiptScanResult && receiptScanResult.items && receiptScanResult.items.length > 0) {
        const remaining = receiptScanResult.items.filter(
          (it) => it.id !== activeScannedItemId && it.name.trim().toLowerCase() !== name.trim().toLowerCase()
        );

        if (remaining.length > 0) {
          setReceiptScanResult({ ...receiptScanResult, items: remaining });
          setName('');
          setBarcode('');
          setCostPriceStr('');
          setSellingPriceStr('');
          setStockStr('0');
          setCategory('General');
          setCustomCategory('');
          setActiveScannedItemId(null);
          setShowNameSuggestions(false);
          setBarcodeError(null);

          toast.success(
            isRestock ? 'Product Restocked!' : 'Product Saved!',
            `"${name.trim()}" ${isRestock ? 'updated' : 'saved'}. ${remaining.length} item${remaining.length === 1 ? '' : 's'} remaining in receipt batch.`
          );

          // Return to receipt review modal so user can proceed with next item
          setTimeout(() => {
            setShowReceiptReview(true);
          }, 350);
          return;
        } else {
          setReceiptScanResult(null);
          setActiveScannedItemId(null);
          toast.success('Batch Complete!', `All items from the receipt have been saved to your inventory.`);
          setTimeout(() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/inventory');
            }
          }, 700);
          return;
        }
      }

      toast.success(
        isRestock ? (stock >= 1 ? 'Product Restocked!' : 'Product Updated!') : 'Product Added!',
        isRestock
          ? stock >= 1
            ? `Added +${stock} to "${matchedProduct.name}".`
            : `"${matchedProduct.name}" details updated.`
          : `"${name.trim()}" has been saved to your inventory.`
      );
      setTimeout(() => {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/inventory');
        }
      }, 700);
    } catch (err) {
      toast.error('Failed to Save', err instanceof Error ? err.message : 'Failed to create product in database.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Add New Product',
          headerShown: true,
          headerBackTitle: 'Inventory',
        }}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Persistent Scanned Batch Banner */}
          {receiptScanResult && receiptScanResult.items && receiptScanResult.items.length > 0 && (
            <View style={styles.scannedBatchBanner}>
              <View style={styles.scannedBatchHeader}>
                <View style={styles.scannedBatchBadge}>
                  <FontAwesome5 name="receipt" size={12} color={colors.primary} />
                  <Text style={styles.scannedBatchBadgeText}>
                    SCANNED RECEIPT ({receiptScanResult.items.length} {receiptScanResult.items.length === 1 ? 'ITEM' : 'ITEMS'})
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    Alert.alert(
                      'Discard Receipt Items?',
                      'Are you sure you want to discard the remaining items from this scanned receipt?',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Discard',
                          style: 'destructive',
                          onPress: () => {
                            setReceiptScanResult(null);
                            setActiveScannedItemId(null);
                            toast.info('Batch Discarded', 'Receipt items cleared.');
                          },
                        },
                      ]
                    );
                  }}
                  hitSlop={8}
                >
                  <Text style={styles.scannedBatchDiscardText}>Discard Batch</Text>
                </Pressable>
              </View>

              <Text style={styles.scannedBatchDescription}>
                {activeScannedItemId
                  ? `Editing "${name || 'item'}" from ${receiptScanResult.storeName || 'receipt'}. Other scanned items are saved.`
                  : `${receiptScanResult.items.length} items parsed from ${receiptScanResult.storeName || 'receipt'}.`}
              </Text>

              <View style={styles.scannedBatchActionsRow}>
                <Pressable
                  onPress={() => setShowReceiptReview(true)}
                  style={({ pressed }) => [styles.openBatchButton, pressed && { opacity: 0.85 }]}
                >
                  <FontAwesome5 name="list-ul" size={13} color="#ffffff" />
                  <Text style={styles.openBatchButtonText}>
                    Return to Scanned Items ({receiptScanResult.items.length})
                  </Text>
                </Pressable>

                {activeScannedItemId && (
                  <Pressable
                    onPress={() => {
                      const currentIndex = receiptScanResult.items.findIndex((it) => it.id === activeScannedItemId);
                      const nextIndex = (currentIndex + 1) % receiptScanResult.items.length;
                      const nextItem = receiptScanResult.items[nextIndex];
                      if (nextItem) {
                        handleApplySingleItem(nextItem);
                        toast.info('Switched Item', `Loaded "${nextItem.name}" into form.`);
                      }
                    }}
                    style={({ pressed }) => [styles.nextItemButton, pressed && { opacity: 0.85 }]}
                  >
                    <FontAwesome5 name="step-forward" size={11} color={colors.primary} />
                    <Text style={styles.nextItemButtonText}>Next Item</Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          {/* AI Receipt Intake Card */}
          <View style={styles.aiReceiptCard}>
            <View style={styles.aiReceiptHeader}>
              <View style={styles.aiIconBubble}>
                <FontAwesome5 name="magic" size={14} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.aiReceiptTitle}>Scan Receipt</Text>
                <Text style={styles.aiReceiptSub}>
                  Queue receipt photos to auto-fill items.
                </Text>
              </View>
            </View>

            {/* If there are queued photos, show queue preview list */}
            {imageQueue.length > 0 ? (
              <View style={styles.queueContainer}>
                <View style={styles.queueHeaderRow}>
                  <Text style={styles.queueTitle}>
                    Queued Photos ({imageQueue.length})
                  </Text>
                  <Pressable onPress={handleClearQueue} hitSlop={8}>
                    <Text style={styles.clearQueueText}>Clear All</Text>
                  </Pressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.queueThumbnailsRow}
                >
                  {imageQueue.map((item, idx) => (
                    <View key={item.id} style={styles.queueThumbnailBox}>
                      <Image source={{ uri: item.uri }} style={styles.queueThumbnailImage} />
                      <View style={styles.queueBadge}>
                        <Text style={styles.queueBadgeText}>#{idx + 1}</Text>
                      </View>
                      <Pressable
                        onPress={() => handleRemoveQueuedImage(item.id)}
                        style={styles.queueDeleteBtn}
                        hitSlop={6}
                      >
                        <Ionicons name="close-circle" size={20} color="#ef4444" />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>

                <View style={styles.queueActionsRow}>
                  <Pressable
                    onPress={handleTakeReceiptPhoto}
                    style={({ pressed }) => [styles.queueAddMoreBtn, pressed && { opacity: 0.8 }]}
                  >
                    <FontAwesome5 name="camera" size={12} color={colors.primary} />
                    <Text style={styles.queueAddMoreText}>+ Camera</Text>
                  </Pressable>

                  <Pressable
                    onPress={handlePickReceiptFile}
                    style={({ pressed }) => [styles.queueAddMoreBtn, pressed && { opacity: 0.8 }]}
                  >
                    <FontAwesome5 name="plus" size={12} color={colors.primary} />
                    <Text style={styles.queueAddMoreText}>+ Photos</Text>
                  </Pressable>

                  <Pressable
                    onPress={handleProcessQueue}
                    style={({ pressed }) => [styles.queueExtractBtn, pressed && { opacity: 0.9 }]}
                  >
                    <FontAwesome5 name="magic" size={13} color="#ffffff" />
                    <Text style={styles.queueExtractBtnText}>
                      Extract All ({imageQueue.length})
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.aiReceiptButtonsRow}>
                <Pressable
                  onPress={handleTakeReceiptPhoto}
                  style={({ pressed }) => [styles.aiActionButton, styles.cameraButton, pressed && { opacity: 0.85 }]}
                >
                  <FontAwesome5 name="camera" size={13} color="#ffffff" />
                  <Text style={styles.aiActionButtonText}>Snap Photo</Text>
                </Pressable>

                <Pressable
                  onPress={handlePickReceiptFile}
                  style={({ pressed }) => [styles.aiActionButton, styles.uploadButton, pressed && { opacity: 0.85 }]}
                >
                  <FontAwesome5 name="images" size={13} color={colors.primary} />
                  <Text style={[styles.aiActionButtonText, { color: colors.primary }]}>Insert Photos</Text>
                </Pressable>
              </View>
            )}
          </View>
          {/* Card 1: Product Name */}
          <View style={[styles.card, { position: 'relative' }]}>
            {name.trim().length > 0 || matchedProduct ? (
              <CornerRibbon variant={matchedProduct ? 'restock' : 'new'} />
            ) : null}
            <View
              style={[
                styles.sectionHeader,
                (name.trim().length > 0 || matchedProduct) && { paddingLeft: 42 },
              ]}
            >
              <FontAwesome5 name="box" size={13} color={colors.primary} />
              <Text style={styles.label}>
                Product Name <Text style={styles.required}>*</Text>
              </Text>
            </View>
            <TextInput
              value={name}
              onFocus={() => setShowNameSuggestions(true)}
              onChangeText={(text) => {
                setName(text);
                setShowNameSuggestions(true);
              }}
              placeholder="Enter product name"
              placeholderTextColor={colors.inkMuted}
              style={[styles.input, matchedProduct ? styles.inputRestock : null]}
              autoFocus={!params.barcode}
            />

            {matchedProduct ? (
              <View style={styles.restockBannerRow}>
                <FontAwesome5 name="sync-alt" size={11} color={colors.primary} style={{ marginRight: 7 }} />
                <Text style={styles.restockBannerText}>
                  In Inventory · Stock: {matchedProduct.stock_quantity} {matchedProduct.unit} →{' '}
                  {matchedProduct.stock_quantity + Math.max(0, parseFloat(stockStr || '0') || 0)} after restock
                </Text>
              </View>
            ) : null}

            {showNameSuggestions && nameSuggestions.length > 0 && !(matchedProduct && nameSuggestions.length === 1 && nameSuggestions[0].id === matchedProduct.id) ? (
              <View style={styles.suggestionsBox}>
                <View style={styles.suggestionsHeader}>
                  <Text style={styles.suggestionsTitle}>Matching in Inventory</Text>
                  <Pressable onPress={() => setShowNameSuggestions(false)} hitSlop={8}>
                    <Text style={styles.suggestionsHide}>Hide</Text>
                  </Pressable>
                </View>
                {nameSuggestions.map((product, idx) => (
                  <Pressable
                    key={product.id}
                    onPress={() => applyExistingProduct(product)}
                    style={({ pressed }) => [
                      styles.suggestionRow,
                      idx < nameSuggestions.length - 1 && styles.suggestionDivider,
                      pressed && { backgroundColor: colors.surfaceSubtle },
                    ]}
                  >
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.suggestionName} numberOfLines={1}>
                        {product.name}
                      </Text>
                      <Text style={styles.suggestionMeta} numberOfLines={1}>
                        {product.category} · Stock: {product.stock_quantity} {product.unit} · {formatPHP(product.selling_price)}
                      </Text>
                    </View>
                    <View style={styles.suggestionPill}>
                      <Text style={styles.suggestionPillText}>Restock</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>

          {/* Card 2: Barcode */}
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.sectionHeader}>
                <FontAwesome name="barcode" size={14} color={colors.primary} />
                <Text style={styles.label}>Barcode / Product Code</Text>
              </View>
              <Text style={styles.optional}>Optional</Text>
            </View>
            <View style={styles.barcodeRow}>
              <TextInput
                value={barcode}
                onChangeText={(text) => {
                  setBarcode(text);
                  if (barcodeError) setBarcodeError(null);
                }}
                onBlur={() => checkBarcodeDuplicate(barcode)}
                placeholder="e.g. 4800016644819"
                placeholderTextColor={colors.inkMuted}
                keyboardType="number-pad"
                style={[styles.input, styles.monoInput, styles.barcodeInput, barcodeError ? styles.inputError : null]}
              />
              <Pressable
                onPress={() => setShowScanner(true)}
                style={({ pressed }) => [styles.scanButton, pressed && { opacity: 0.85 }]}
              >
                <FontAwesome5 name="camera" size={13} color={colors.ink} style={{ marginRight: 6 }} />
                <Text style={styles.scanButtonText}>Scan</Text>
              </Pressable>
            </View>
            {barcodeError ? (
              <View style={styles.duplicateWarningRow}>
                <FontAwesome5 name="exclamation-circle" size={12} color={colors.danger} style={{ marginRight: 6 }} />
                <Text style={styles.duplicateWarningText}>{barcodeError}</Text>
              </View>
            ) : null}
            {barcode && !barcodeError ? (
              <View style={styles.scannedNoticeRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                  <FontAwesome5 name="check-circle" size={11} color={colors.primary} style={{ marginRight: 5 }} />
                  <Text style={styles.scannedNoticeText} numberOfLines={1}>
                    Code ready: {barcode}
                  </Text>
                </View>
                <Pressable onPress={() => { setBarcode(''); setBarcodeError(null); }} hitSlop={8}>
                  <Text style={styles.clearBarcodeText}>Clear</Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {/* Card 3: Category */}
          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <FontAwesome5 name="tag" size={13} color={colors.primary} />
              <Text style={styles.label}>Category</Text>
            </View>
            <FilterChips
              options={[
                ...COMMON_CATEGORIES.map((cat) => ({ value: cat, label: cat })),
                { value: 'Other', label: '+ Custom' },
              ]}
              value={category}
              onChange={(cat) => setCategory(cat)}
              maxVisible={3}
              modalTitle="Select Category"
            />

            {category === 'Other' && (
              <TextInput
                value={customCategory}
                onChangeText={setCustomCategory}
                placeholder="Enter custom category name"
                placeholderTextColor={colors.inkMuted}
                style={[styles.input, { marginTop: 10 }]}
              />
            )}
          </View>

          {/* Card 4: Pricing */}
          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <FontAwesome5 name="money-bill-wave" size={13} color={colors.primary} />
              <Text style={styles.label}>Pricing (PHP ₱)</Text>
            </View>

            <View style={styles.columns}>
              <View style={styles.column}>
                <Text style={styles.subLabel}>
                  Cost Price (₱) <Text style={styles.required}>*</Text>
                </Text>
                <TextInput
                  value={costPriceStr}
                  onChangeText={setCostPriceStr}
                  placeholder="0.00"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
                <Text style={styles.hint}>Buying/wholesale cost</Text>
              </View>

              <View style={styles.column}>
                <Text style={styles.subLabel}>
                  Selling Price (₱) <Text style={styles.required}>*</Text>
                </Text>
                <TextInput
                  value={sellingPriceStr}
                  onChangeText={setSellingPriceStr}
                  placeholder="0.00"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="decimal-pad"
                  style={[styles.input, styles.sellingInput]}
                />
                <Text style={[styles.hint, { color: colors.primary, fontWeight: '600' }]}>
                  Customer price
                </Text>
              </View>
            </View>
          </View>

          {/* Card 5: Inventory Stock & Alerts */}
          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <FontAwesome5 name="boxes" size={13} color={colors.primary} />
              <Text style={styles.label}>
                {matchedProduct ? 'Restock Quantity & Unit' : 'Initial Stock & Unit'}
              </Text>
            </View>

            <View style={styles.columns}>
              <View style={styles.column}>
                <Text style={styles.subLabel}>
                  {matchedProduct ? 'Add Stock (Restock)' : 'Initial Stock'}
                </Text>
                <TextInput
                  value={stockStr}
                  onChangeText={setStockStr}
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>

              <View style={styles.column}>
                <Text style={styles.subLabel}>Low Stock Alert</Text>
                <TextInput
                  value={minStockStr}
                  onChangeText={setMinStockStr}
                  placeholder="5"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={[styles.subLabel, { marginTop: 12, marginBottom: 8 }]}>
              Unit of Measurement
            </Text>
            <FilterChips<UnitOfMeasurement>
              options={COMMON_UNITS.map((u) => ({ value: u, label: u }))}
              value={unit}
              onChange={(u) => setUnit(u)}
              maxVisible={3}
              modalTitle="Select Unit"
            />
          </View>

          {/* Save Button with Loading Spinner & Toast Feedback */}
          <AppButton
            onPress={handleSave}
            title={matchedProduct ? 'Update & Restock Product' : 'Save Product to Inventory'}
            loading={isSubmitting}
            loadingText={matchedProduct ? 'Updating Product...' : 'Saving Product to Inventory...'}
            icon={<FontAwesome5 name="check" size={14} color="#ffffff" />}
            size="lg"
            style={{ marginTop: 8 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Barcode & QR Scanner Modal */}
      <BarcodeScannerModal
        visible={showScanner}
        onClose={() => setShowScanner(false)}
        onScan={(scannedCode, type) => {
          setBarcode(scannedCode);
          const existing = existingProducts.find(
            (p) => (p.barcode || '').trim() === scannedCode.trim(),
          );
          if (existing) {
            applyExistingProduct(existing);
            toast.info('Existing Product Found', `Loaded "${existing.name}" to restock.`);
          } else {
            toast.success('Code Scanned!', `${scannedCode} (${type.toUpperCase()})`);
            checkBarcodeDuplicate(scannedCode);
          }
        }}
        title="Scan Barcode / QR Code"
      />

      {/* AI Receipt Scanning Progress Modal */}
      <AppModal visible={isScanningReceipt} transparent animationType="fade">
        <View style={styles.scanningModalBackdrop}>
          <View style={styles.scanningModalBox}>
            <View style={[styles.scanningIconCircle, { backgroundColor: colors.primarySoft }]}>
              <FontAwesome5 name="magic" size={22} color={colors.primary} />
            </View>
            <Text style={styles.scanningModalTitle}>
              {imageQueue.length > 1 ? `Reading ${imageQueue.length} Receipt Photos` : 'Scanning Receipt'}
            </Text>
            <Text style={[styles.scanningModalSub, { marginBottom: 18 }]}>
              Extracting items, quantities, and wholesale costs with Gemini AI.
            </Text>
            <AnimatedProgressBar
              progress={scanProgress}
              label={scanStageText}
              height={12}
              fillColor="#2563EB"
              trackColor="#E2E8F0"
            />
            <View style={styles.stagePillsRow}>
              {[
                { label: 'Upload', active: scanProgress >= 10 },
                { label: 'AI Read', active: scanProgress >= 34 },
                { label: 'Match', active: scanProgress >= 72 },
              ].map((step) => (
                <View
                  key={step.label}
                  style={[
                    styles.stagePill,
                    step.active && { backgroundColor: colors.activeSurface, borderColor: colors.activeBorder },
                  ]}
                >
                  <Text
                    style={[
                      styles.stagePillText,
                      step.active && { color: colors.primaryDark, fontWeight: '700' },
                    ]}
                  >
                    {step.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </AppModal>

      {/* Saving / Restocking Product Progress Modal */}
      <AppModal visible={isSubmitting} transparent animationType="fade">
        <View style={styles.scanningModalBackdrop}>
          <View style={styles.scanningModalBox}>
            <View style={[styles.scanningIconCircle, { backgroundColor: colors.primarySoft }]}>
              <FontAwesome5 name="boxes" size={22} color={colors.primary} />
            </View>
            <Text style={styles.scanningModalTitle}>
              {matchedProduct ? 'Updating & Restocking' : 'Adding Product'}
            </Text>
            <Text style={[styles.scanningModalSub, { marginBottom: 18 }]}>
              {name.trim() || 'Saving product details to your inventory...'}
            </Text>
            <AnimatedProgressBar
              progress={saveProgress}
              label={saveStageText}
              height={12}
              fillColor="#2563EB"
              trackColor="#E2E8F0"
            />
          </View>
        </View>
      </AppModal>

      {/* AI Receipt Review Modal */}
      <ReceiptReviewModal
        visible={showReceiptReview}
        onClose={() => setShowReceiptReview(false)}
        scanResult={receiptScanResult}
        activeItemId={activeScannedItemId}
        existingProducts={existingProducts}
        onApplySingleItem={handleApplySingleItem}
        onUpdateItems={(updated) => {
          setReceiptScanResult((prev) => (prev ? { ...prev, items: updated } : null));
        }}
        onBatchSaved={({ created, restocked }) => {
          setReceiptScanResult(null);
          setActiveScannedItemId(null);
          const parts: string[] = [];
          if (created > 0) parts.push(`${created} new`);
          if (restocked > 0) parts.push(`${restocked} restocked`);
          toast.success('Inventory Updated', `Saved: ${parts.join(', ')}.`);
          setTimeout(() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/inventory');
            }
          }, 800);
        }}
      />
    </>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 48,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  aiReceiptCard: {
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  aiReceiptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  aiIconBubble: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiReceiptTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  aiReceiptSub: {
    fontSize: 12,
    color: colors.inkMuted,
    marginTop: 2,
    lineHeight: 16,
  },
  aiReceiptButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  aiActionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  cameraButton: {
    backgroundColor: colors.primary,
  },
  uploadButton: {
    backgroundColor: colors.surfaceSubtle,
  },
  aiActionButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  required: {
    color: colors.danger,
  },
  optional: {
    fontSize: 12,
    color: colors.inkMuted,
    fontWeight: '500',
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
    marginBottom: 6,
  },
  hint: {
    fontSize: 11,
    color: colors.inkMuted,
    marginTop: 4,
  },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
    fontWeight: '500',
  },
  inputError: {
    borderColor: '#DC2626',
    backgroundColor: colors.dangerSoft,
  },
  inputRestock: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  restockBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.activeBorder,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    marginTop: 8,
  },
  restockBannerText: {
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '600',
    flex: 1,
  },
  suggestionsBox: {
    marginTop: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  suggestionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionsTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  suggestionsHide: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  suggestionDivider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  suggestionName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  suggestionMeta: {
    fontSize: 11,
    color: colors.inkMuted,
    marginTop: 1,
  },
  suggestionPill: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.activeBorder,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  suggestionPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  duplicateWarningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginTop: 8,
  },
  duplicateWarningText: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: '500',
    flex: 1,
  },
  monoInput: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    letterSpacing: 0.5,
  },
  sellingInput: {
    backgroundColor: colors.successSoft,
    borderColor: colors.activeBorder,
    color: colors.primaryDark,
    fontWeight: '600',
  },
  columns: {
    flexDirection: 'row',
    gap: 10,
  },
  column: {
    flex: 1,
  },
  pillsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  pillSelected: {
    backgroundColor: colors.border,
    borderWidth: 1,
    borderColor: '#9CA3AF',
  },
  pillText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  pillTextSelected: {
    color: colors.ink,
    fontWeight: '600',
  },
  pillIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  saveButton: {
    flexDirection: 'row',
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  saveButtonDisabled: {
    backgroundColor: '#9CA3AF',
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  barcodeRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  barcodeInput: {
    flex: 1,
  },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.border,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  scanButtonText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  scannedNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.activeBorder,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    marginTop: 8,
  },
  scannedNoticeText: {
    color: colors.success,
    fontSize: 12,
    fontWeight: '700',
  },
  clearBarcodeText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  scanningModalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  scanningModalBox: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    maxWidth: 320,
    width: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 8,
  },
  scanningIconCircle: {
    marginBottom: 16,
  },
  scanningModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
    marginBottom: 8,
    textAlign: 'center',
  },
  scanningModalSub: {
    fontSize: 13,
    color: colors.inkMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  stagePillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
    width: '100%',
  },
  stagePill: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
  },
  stagePillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  scannedBatchBanner: {
    backgroundColor: colors.successSoft,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: colors.activeBorder,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  scannedBatchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  scannedBatchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.successSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  scannedBatchBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.success,
    letterSpacing: 0.4,
  },
  scannedBatchDiscardText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ef4444',
    textDecorationLine: 'underline',
  },
  scannedBatchDescription: {
    fontSize: 13,
    color: colors.primaryDark,
    fontWeight: '500',
    lineHeight: 18,
    marginBottom: 10,
  },
  scannedBatchActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  openBatchButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  openBatchButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  nextItemButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  nextItemButtonText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  queueContainer: {
    marginTop: 4,
  },
  queueHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  queueTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.success,
  },
  clearQueueText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#ef4444',
    textDecorationLine: 'underline',
  },
  queueThumbnailsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 4,
  },
  queueThumbnailBox: {
    width: 72,
    height: 72,
    borderRadius: 10,
    position: 'relative',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  queueThumbnailImage: {
    width: '100%',
    height: '100%',
    borderRadius: 9,
  },
  queueBadge: {
    position: 'absolute',
    bottom: 3,
    left: 3,
    backgroundColor: colors.overlay,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  queueBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
  },
  queueDeleteBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: colors.surface,
    borderRadius: 10,
  },
  queueActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    alignItems: 'center',
  },
  queueAddMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  queueAddMoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  queueExtractBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  queueExtractBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
});


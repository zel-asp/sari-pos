import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  Platform,
  StyleSheet,
  FlatList,
  useWindowDimensions,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5, FontAwesome } from '@expo/vector-icons';
import { useToast } from '@/components/ui/toast';
import { AppButton } from '@/components/ui/app-button';
import { FilterChips } from '@/components/ui/filter-chips';
import { AppLayout } from '@/components/navigation/app-layout';
import { BarcodeScannerModal } from '@/components/camera/barcode-scanner-modal';
import { Skeleton } from '@/components/ui/skeleton';
import { Pagination } from '@/components/ui/pagination';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS, type ThemeColors } from '@/constants/design-system';
import { ProductRepository } from '@/database/repositories/product-repository';
import { SaleRepository, type CreateSaleResult } from '@/database/repositories/sale-repository';
import { supabase } from '@/lib/supabase';
import { formatPHP } from '@/utils/currency';
import { type Product } from '@/types/database';

const PAGE_SIZE = 15;

interface CartItem {
  product: Product;
  quantity: number;
}

export default function PosSaleScreen() {
  const toast = useToast();
  const { syncVersion } = useOffline();
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;
  const cardCols = isLargeScreen ? 3 : 2;
  const [viewMode, setViewMode] = useState<'list' | 'cards'>('list');

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const filterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerFilterLoading = useCallback(() => {
    setFiltering(true);
    if (filterTimerRef.current) clearTimeout(filterTimerRef.current);
    filterTimerRef.current = setTimeout(() => {
      setFiltering(false);
    }, 180);
  }, []);

  useEffect(() => {
    return () => {
      if (filterTimerRef.current) clearTimeout(filterTimerRef.current);
    };
  }, []);
  const [page, setPage] = useState(1);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<number, string>>({});
  const [tenderedInput, setTenderedInput] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [checkoutSheetVisible, setCheckoutSheetVisible] = useState(false);
  const [completedSale, setCompletedSale] = useState<CreateSaleResult | null>(null);
  const [confirmModalVisible, setConfirmModalVisible] = useState(false);

  const loadProducts = useCallback(() => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    let isMounted = true;
    ProductRepository.getAll({ status: 'active' })
      .then((all) => {
        if (isMounted) {
          setProducts(all);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          console.error('[POS] Failed to load products:', err);
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [reloadKey, syncVersion]);

  useEffect(() => {
    const channelId = `pos-live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => {
      ProductRepository.getAll({ status: 'active' }).then(setProducts).catch(() => {});
    };
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements' }, reload)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ['all', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat = selectedCategory === 'all' || p.category === selectedCategory;
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q));
      return matchCat && matchQuery;
    });
  }, [products, searchQuery, selectedCategory]);

  const paginatedProducts = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, page]);

  const totalItemsCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const totalAmountCentavos = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity * item.product.selling_price, 0),
    [cart],
  );

  const tenderedCentavos = useMemo(() => {
    const parsed = parseFloat(tenderedInput);
    if (isNaN(parsed) || parsed < 0) return 0;
    return Math.round(parsed * 100);
  }, [tenderedInput]);

  const changeCentavos = useMemo(() => {
    if (tenderedCentavos < totalAmountCentavos) return 0;
    return tenderedCentavos - totalAmountCentavos;
  }, [tenderedCentavos, totalAmountCentavos]);

  const handleAddToCart = useCallback(
    (product: Product): boolean => {
      if (product.stock_quantity <= 0) {
        toast.warning('Out of Stock', `"${product.name}" has 0 stock remaining.`);
        return false;
      }

      const existingItem = cart.find((i) => i.product.id === product.id);
      if (existingItem && existingItem.quantity >= product.stock_quantity) {
        toast.warning('Stock Limit', `Only ${product.stock_quantity} ${product.unit} available.`);
        return false;
      }

      setQtyDrafts((prev) => {
        if (!(product.id in prev)) return prev;
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      setCart((prev) => {
        const existingIndex = prev.findIndex((i) => i.product.id === product.id);
        if (existingIndex >= 0) {
          const currentQty = prev[existingIndex].quantity;
          if (currentQty >= product.stock_quantity) return prev;
          const updated = [...prev];
          updated[existingIndex] = { ...updated[existingIndex], quantity: currentQty + 1 };
          return updated;
        }
        return [...prev, { product, quantity: 1 }];
      });
      return true;
    },
    [cart, toast],
  );

  const handleUpdateQuantity = useCallback(
    (productId: number, delta: number) => {
      const item = cart.find((i) => i.product.id === productId);
      if (item && delta > 0 && item.quantity + delta > item.product.stock_quantity) {
        toast.warning('Stock Limit', `Only ${item.product.stock_quantity} available.`);
        return;
      }

      setQtyDrafts((prev) => {
        if (!(productId in prev)) return prev;
        const next = { ...prev };
        delete next[productId];
        return next;
      });
      setCart((prev) =>
        prev
          .map((i) => {
            if (i.product.id === productId) {
              const newQty = i.quantity + delta;
              if (newQty > i.product.stock_quantity) return i;
              return { ...i, quantity: newQty };
            }
            return i;
          })
          .filter((i) => i.quantity > 0),
      );
    },
    [cart, toast],
  );

  const handleQuantityInputChange = useCallback(
    (product: Product, rawText: string) => {
      const cleaned = rawText.replace(/[^0-9]/g, '');
      setQtyDrafts((prev) => ({ ...prev, [product.id]: cleaned }));

      if (cleaned === '') return;

      const parsed = parseInt(cleaned, 10);
      if (isNaN(parsed) || parsed === 0) return;

      if (parsed > product.stock_quantity) {
        const clamped = Math.max(0, product.stock_quantity);
        toast.warning(
          'Stock Limit',
          `Only ${product.stock_quantity} ${product.unit} available.`,
        );
        setQtyDrafts((prev) => ({ ...prev, [product.id]: String(clamped) }));
        if (clamped > 0) {
          setCart((prev) => {
            const idx = prev.findIndex((i) => i.product.id === product.id);
            if (idx >= 0) {
              const updated = [...prev];
              updated[idx] = { ...updated[idx], quantity: clamped };
              return updated;
            }
            return [...prev, { product, quantity: clamped }];
          });
        }
        return;
      }

      setCart((prev) => {
        const idx = prev.findIndex((i) => i.product.id === product.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], quantity: parsed };
          return updated;
        }
        return [...prev, { product, quantity: parsed }];
      });
    },
    [toast],
  );

  const handleQuantityInputBlur = useCallback(
    (product: Product) => {
      const draft = qtyDrafts[product.id];
      setQtyDrafts((prev) => {
        if (!(product.id in prev)) return prev;
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      if (draft === '0') {
        setCart((prev) => prev.filter((i) => i.product.id !== product.id));
      }
    },
    [qtyDrafts],
  );

  const handleRemoveFromCart = useCallback((productId: number) => {
    setQtyDrafts((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  }, []);

  const handleClearCart = useCallback(() => {
    setCart([]);
    setQtyDrafts({});
    setTenderedInput('');
    setCheckoutSheetVisible(false);
  }, []);

  const handleSetQuickCash = useCallback((amountPesos: number) => {
    setTenderedInput(amountPesos.toString());
  }, []);

  const handleSetExactCash = useCallback(() => {
    setTenderedInput((totalAmountCentavos / 100).toFixed(2));
  }, [totalAmountCentavos]);

  const handleScanOrEnterProduct = useCallback(
    (inputCode: string) => {
      const q = inputCode.trim();
      if (!q) return;

      const qLower = q.toLowerCase();
      const qVariants = new Set<string>([qLower]);
      if (/^\d{12}$/.test(qLower)) qVariants.add(`0${qLower}`);
      if (/^0\d{12}$/.test(qLower)) qVariants.add(qLower.slice(1));

      let matched = products.find((p) => {
        if (!p.barcode) return false;
        const code = p.barcode.trim().toLowerCase();
        if (qVariants.has(code)) return true;
        if (/^0\d{12}$/.test(code) && qVariants.has(code.slice(1))) return true;
        if (/^\d{12}$/.test(code) && qVariants.has(`0${code}`)) return true;
        return false;
      });
      if (!matched) {
        matched = products.find((p) => p.name.trim().toLowerCase() === q.toLowerCase());
      }
      if (!matched && filteredProducts.length === 1) {
        matched = filteredProducts[0];
      }

      if (matched) {
        const added = handleAddToCart(matched);
        if (added) {
          toast.success('Added', `${matched.name} (${formatPHP(matched.selling_price)})`);
          setSearchQuery('');
          setPage(1);
        }
      } else {
        toast.warning('Not Found', `No product matched "${q}".`);
      }
    },
    [products, filteredProducts, handleAddToCart, toast],
  );

  const handleBarcodeScanned = useCallback(
    (barcode: string) => {
      setScannerVisible(false);
      handleScanOrEnterProduct(barcode);
    },
    [handleScanOrEnterProduct],
  );

  const handleSearchChange = (text: string) => {
    if (text.includes('\n') || text.includes('\r')) {
      const clean = text.replace(/[\r\n]+/g, '').trim();
      setSearchQuery('');
      setPage(1);
      if (clean) handleScanOrEnterProduct(clean);
      return;
    }
    setSearchQuery(text);
    setPage(1);
  };

  const handleInitiateCheckout = () => {
    if (cart.length === 0) {
      toast.warning('Cart is Empty', 'Add at least one item to sell.');
      return;
    }
    if (tenderedCentavos < totalAmountCentavos) {
      toast.warning('Insufficient Cash', `Collect at least ${formatPHP(totalAmountCentavos)}.`);
      return;
    }
    setCheckoutSheetVisible(false);
    setConfirmModalVisible(true);
  };

  const handleConfirmSale = async () => {
    try {
      setSubmitting(true);
      const saleResult = await SaleRepository.createSale({
        items: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
        amountTendered: tenderedCentavos,
        paymentMethod: 'cash',
        notes: 'Direct store cash sale',
      });

      setConfirmModalVisible(false);
      setCompletedSale(saleResult);
      handleClearCart();
      loadProducts();
      toast.success('Sale Recorded', `Receipt ${saleResult.receiptNumber}`);
    } catch (err) {
      console.error('[POS] Checkout failed:', err);
      toast.error(
        'Checkout Error',
        err instanceof Error ? err.message : 'Database error recording sale.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderCartBody = (isSheet: boolean) => (
    <View style={[styles.cartContainer, isSheet && { flex: 1 }]}>
      <View style={styles.cartHeader}>
        <View style={styles.cartHeaderLeft}>
          <Text style={styles.cartTitle}>Current Sale</Text>
          {totalItemsCount > 0 && (
            <View style={styles.cartCountPill}>
              <Text style={styles.cartCountText}>{totalItemsCount}</Text>
            </View>
          )}
        </View>
        <View style={styles.cartHeaderRight}>
          {cart.length > 0 && (
            <Pressable onPress={handleClearCart} hitSlop={8}>
              <Text style={styles.clearText}>Clear</Text>
            </Pressable>
          )}
          {isSheet && (
            <Pressable
              onPress={() => setCheckoutSheetVisible(false)}
              style={styles.sheetCloseBtn}
              hitSlop={8}
            >
              <FontAwesome name="times" size={16} color={colors.inkSecondary} />
            </Pressable>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.cartListScroll}
        contentContainerStyle={styles.cartListContent}
        showsVerticalScrollIndicator={false}
      >
        {cart.length === 0 ? (
          <View style={styles.cartEmpty}>
            <FontAwesome5 name="shopping-bag" size={22} color={colors.inkMuted} />
            <Text style={styles.cartEmptyTitle}>No items yet</Text>
            <Text style={styles.cartEmptySub}>Tap a product to add it to this sale.</Text>
          </View>
        ) : (
          cart.map((item, idx) => (
            <View
              key={item.product.id}
              style={[
                styles.cartRow,
                idx < cart.length - 1 && styles.rowBorder,
              ]}
            >
              <View style={styles.cartItemInfo}>
                <Text style={styles.cartItemName} numberOfLines={1}>
                  {item.product.name}
                </Text>
                <Text style={styles.cartItemPrice}>
                  {formatPHP(item.quantity * item.product.selling_price)}
                </Text>
              </View>

              <View style={styles.stepper}>
                <Pressable
                  onPress={() => handleUpdateQuantity(item.product.id, -1)}
                  style={styles.stepperBtn}
                  hitSlop={6}
                >
                  <FontAwesome5 name="minus" size={9} color={colors.primary} />
                </Pressable>
                <TextInput
                  value={qtyDrafts[item.product.id] ?? String(item.quantity)}
                  onChangeText={(text) => handleQuantityInputChange(item.product, text)}
                  onBlur={() => handleQuantityInputBlur(item.product)}
                  onSubmitEditing={() => handleQuantityInputBlur(item.product)}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  maxLength={5}
                  style={styles.stepperInput}
                  accessibilityLabel={`Quantity for ${item.product.name}`}
                />
                <Pressable
                  onPress={() => handleUpdateQuantity(item.product.id, 1)}
                  style={[
                    styles.stepperBtnPlus,
                    item.quantity >= item.product.stock_quantity && { opacity: 0.4 },
                  ]}
                  disabled={item.quantity >= item.product.stock_quantity}
                  hitSlop={6}
                >
                  <FontAwesome5 name="plus" size={9} color={colors.primary} />
                </Pressable>
              </View>

              <Pressable
                onPress={() => handleRemoveFromCart(item.product.id)}
                style={styles.removeBtn}
                hitSlop={8}
              >
                <FontAwesome name="times" size={12} color={colors.inkMuted} />
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>

      <View style={styles.paymentBox}>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalValue}>{formatPHP(totalAmountCentavos)}</Text>
        </View>

        <View style={styles.tenderRow}>
          <Text style={styles.tenderLabel}>Cash received</Text>
          <TextInput
            value={tenderedInput}
            onChangeText={setTenderedInput}
            placeholder="0.00"
            placeholderTextColor={colors.inkMuted}
            keyboardType="numeric"
            style={styles.tenderInput}
          />
        </View>

        {totalAmountCentavos > 0 && (
          <View style={styles.quickCashRow}>
            <Pressable onPress={handleSetExactCash} style={styles.quickChip}>
              <Text style={styles.quickChipText}>Exact</Text>
            </Pressable>
            {[50, 100, 200, 500].map((amt) =>
              amt * 100 >= totalAmountCentavos ? (
                <Pressable
                  key={amt}
                  onPress={() => handleSetQuickCash(amt)}
                  style={styles.quickChip}
                >
                  <Text style={styles.quickChipText}>₱{amt}</Text>
                </Pressable>
              ) : null,
            )}
          </View>
        )}

        <View style={styles.changeRow}>
          <Text style={styles.changeLabel}>Change</Text>
          <Text
            style={[
              styles.changeValue,
              tenderedCentavos >= totalAmountCentavos && totalAmountCentavos > 0
                ? { color: colors.primary }
                : { color: colors.inkMuted },
            ]}
          >
            {formatPHP(changeCentavos)}
          </Text>
        </View>

        <AppButton
          title={submitting ? 'Processing…' : 'Complete Sale'}
          onPress={handleInitiateCheckout}
          variant="primary"
          size="lg"
          loading={submitting}
          disabled={cart.length === 0 || tenderedCentavos < totalAmountCentavos}
          style={{ width: '100%' }}
        />
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout activeTab="pos" title="POS">
        <View style={[styles.root, isLargeScreen && styles.rootLarge]}>
          {/* Catalog Column */}
          <View style={styles.catalogColumn}>
            {/* Search & Categories Bar */}
            <View style={styles.topBar}>
              <View style={styles.searchRow}>
                <View style={styles.searchBox}>
                  <FontAwesome5
                    name="search"
                    size={13}
                    color={colors.inkMuted}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    value={searchQuery}
                    onChangeText={handleSearchChange}
                    onSubmitEditing={() => handleScanOrEnterProduct(searchQuery)}
                    placeholder="Search or scan barcode..."
                    placeholderTextColor={colors.inkMuted}
                    style={styles.searchInput}
                    returnKeyType="done"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {searchQuery.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setSearchQuery('');
                        setPage(1);
                      }}
                      hitSlop={8}
                    >
                      <FontAwesome5 name="times-circle" size={14} color={colors.inkMuted} />
                    </Pressable>
                  )}
                </View>

                <View style={styles.viewToggle}>
                  <Pressable
                    onPress={() => setViewMode('list')}
                    style={[
                      styles.viewToggleBtn,
                      viewMode === 'list' && styles.viewToggleBtnActive,
                    ]}
                    accessibilityLabel="List view"
                  >
                    <FontAwesome5
                      name="list"
                      size={12}
                      color={viewMode === 'list' ? '#FFFFFF' : colors.inkSecondary}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => setViewMode('cards')}
                    style={[
                      styles.viewToggleBtn,
                      viewMode === 'cards' && styles.viewToggleBtnActive,
                    ]}
                    accessibilityLabel="Cards view"
                  >
                    <FontAwesome5
                      name="th-large"
                      size={12}
                      color={viewMode === 'cards' ? '#FFFFFF' : colors.inkSecondary}
                    />
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => setScannerVisible(true)}
                  style={({ pressed }) => [styles.scanIconBtn, pressed && { opacity: 0.8 }]}
                  accessibilityLabel="Scan barcode"
                >
                  <FontAwesome5 name="barcode" size={16} color={colors.primary} />
                </Pressable>
              </View>

              <FilterChips
                options={categories.map((cat) => ({
                  value: cat,
                  label: cat === 'all' ? 'All' : cat,
                }))}
                value={selectedCategory}
                onChange={(cat) => {
                  setSelectedCategory(cat);
                  setPage(1);
                  triggerFilterLoading();
                }}
                maxVisible={3}
                modalTitle="Categories"
                loading={filtering}
              />
            </View>

            {/* Product List / Cards */}
            {loading || filtering ? (
              <View style={styles.listPad}>
                {filtering && !loading ? (
                  <View style={styles.filteringBanner}>
                    <ActivityIndicator size="small" color={colors.inkSecondary} />
                    <Text style={styles.filteringText}>Filtering products...</Text>
                  </View>
                ) : null}
                {[1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} height={60} borderRadius={14} style={{ marginBottom: 8 }} />
                ))}
              </View>
            ) : filteredProducts.length === 0 ? (
              <View style={styles.emptyCatalog}>
                <Text style={styles.emptyTitle}>No products found</Text>
                <Text style={styles.emptySub}>Try a different search or category.</Text>
              </View>
            ) : (
              <FlatList
                key={`pos-${viewMode}-${cardCols}`}
                data={paginatedProducts}
                numColumns={viewMode === 'cards' ? cardCols : 1}
                keyExtractor={(item) => item.id.toString()}
                initialNumToRender={12}
                maxToRenderPerBatch={10}
                windowSize={7}
                removeClippedSubviews={Platform.OS !== 'web'}
                keyboardShouldPersistTaps="handled"
                columnWrapperStyle={viewMode === 'cards' ? styles.cardRowWrap : undefined}
                contentContainerStyle={[
                  styles.productList,
                  !isLargeScreen && cart.length > 0 && { paddingBottom: 100 },
                ]}
                showsVerticalScrollIndicator={false}
                ListFooterComponent={
                  <Pagination
                    currentPage={page}
                    totalItems={filteredProducts.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setPage}
                  />
                }
                renderItem={({ item, index }) => {
                  const itemNumber = (page - 1) * PAGE_SIZE + index + 1;
                  const inCart = cart.find((c) => c.product.id === item.id);
                  const isOut = item.stock_quantity <= 0;
                  const isLow = !isOut && item.stock_quantity <= item.minimum_stock;

                  const renderStepper = (fullWidth = false) => (
                    <View
                      style={[
                        styles.inlineStepper,
                        fullWidth && { width: '100%', justifyContent: 'space-between' },
                      ]}
                    >
                      <Pressable
                        onPress={() => handleUpdateQuantity(item.id, -1)}
                        style={({ pressed }) => [
                          styles.inlineStepperBtn,
                          pressed && { opacity: 0.7 },
                        ]}
                        hitSlop={6}
                        accessibilityLabel={`Decrease quantity of ${item.name}`}
                      >
                        <FontAwesome5 name="minus" size={10} color={colors.primary} />
                      </Pressable>

                      <TextInput
                        value={qtyDrafts[item.id] ?? String(inCart?.quantity ?? 0)}
                        onChangeText={(text) => handleQuantityInputChange(item, text)}
                        onBlur={() => handleQuantityInputBlur(item)}
                        onSubmitEditing={() => handleQuantityInputBlur(item)}
                        keyboardType="number-pad"
                        selectTextOnFocus
                        maxLength={5}
                        style={styles.inlineStepperInput}
                        accessibilityLabel={`Quantity for ${item.name}`}
                      />

                      <Pressable
                        onPress={() => handleAddToCart(item)}
                        disabled={(inCart?.quantity ?? 0) >= item.stock_quantity}
                        style={({ pressed }) => [
                          styles.inlineStepperBtnPlus,
                          (inCart?.quantity ?? 0) >= item.stock_quantity && { opacity: 0.4 },
                          pressed && { opacity: 0.7 },
                        ]}
                        hitSlop={6}
                        accessibilityLabel={`Increase quantity of ${item.name}`}
                      >
                        <FontAwesome5 name="plus" size={10} color={colors.primary} />
                      </Pressable>
                    </View>
                  );

                  const renderAddPill = (fullWidth = false) => (
                    <Pressable
                      onPress={() => handleAddToCart(item)}
                      disabled={isOut}
                      style={({ pressed }) => [
                        styles.addPill,
                        fullWidth && { width: '100%' },
                        isOut && { opacity: 0.4 },
                        pressed && { opacity: 0.8 },
                      ]}
                      hitSlop={6}
                      accessibilityLabel={`Add ${item.name}`}
                    >
                      <Text style={styles.addPillText}>{isOut ? 'Out' : '+Add'}</Text>
                    </Pressable>
                  );

                  if (viewMode === 'cards') {
                    return (
                      <View
                        style={[
                          styles.gridCard,
                          cardCols === 3 ? styles.gridCardThird : styles.gridCardHalf,
                          inCart && { borderColor: colors.activeBorder },
                          isOut && { opacity: 0.6 },
                        ]}
                      >
                        <View style={styles.gridTopRow}>
                          <View style={styles.numberBadge}>
                            <Text style={styles.numberText}>{itemNumber}</Text>
                          </View>
                          <Text
                            style={[
                              styles.gridStockText,
                              isOut && { color: colors.danger },
                              isLow && { color: colors.warningDark },
                            ]}
                          >
                            {isOut ? 'Out' : `${item.stock_quantity} left`}
                          </Text>
                        </View>

                        <Pressable
                          onPress={() => handleAddToCart(item)}
                          disabled={isOut}
                          style={{ flex: 1, marginBottom: 10 }}
                        >
                          <Text style={styles.gridProductName} numberOfLines={2}>
                            {item.name}
                          </Text>
                          <Text style={styles.gridCategory} numberOfLines={1}>
                            {item.category}
                          </Text>
                          <Text style={styles.gridPrice}>
                            {formatPHP(item.selling_price)}
                            <Text style={styles.gridUnit}> / {item.unit}</Text>
                          </Text>
                        </Pressable>

                        {inCart ? renderStepper(true) : renderAddPill(true)}
                      </View>
                    );
                  }

                  return (
                    <View
                      style={[
                        styles.productRow,
                        inCart && { borderColor: colors.activeBorder },
                        isOut && { opacity: 0.55 },
                      ]}
                    >
                      <View style={[styles.numberBadge, { marginRight: 11 }]}>
                        <Text style={styles.numberText}>{itemNumber}</Text>
                      </View>

                      <Pressable
                        onPress={() => handleAddToCart(item)}
                        disabled={isOut}
                        style={({ pressed }) => [
                          styles.productInfoPressable,
                          pressed && { opacity: 0.7 },
                        ]}
                      >
                        <Text style={styles.productName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={styles.productMeta} numberOfLines={1}>
                          <Text style={styles.productPrice}>
                            {formatPHP(item.selling_price)}
                          </Text>
                          {` / ${item.unit} · `}
                          <Text
                            style={[
                              isOut && { color: colors.danger, fontWeight: '600' },
                              isLow && { color: colors.warningDark, fontWeight: '600' },
                            ]}
                          >
                            {isOut ? 'Out' : `${item.stock_quantity} left`}
                          </Text>
                        </Text>
                      </Pressable>

                      {inCart ? renderStepper(false) : renderAddPill(false)}
                    </View>
                  );
                }}
              />
            )}

            {/* Mobile Floating Pill Checkout Bar */}
            {!isLargeScreen && cart.length > 0 && (
              <View style={styles.floatingBarWrap}>
                <Pressable
                  onPress={() => setCheckoutSheetVisible(true)}
                  style={({ pressed }) => [
                    styles.floatingCheckoutPill,
                    pressed && { opacity: 0.92, transform: [{ scale: 0.985 }] },
                  ]}
                >
                  <View style={styles.floatingLeft}>
                    <View style={styles.floatingBagIcon}>
                      <FontAwesome5 name="shopping-bag" size={13} color="#FFFFFF" />
                    </View>
                    <Text style={styles.floatingTotalText}>
                      {formatPHP(totalAmountCentavos)}
                    </Text>
                    <Text style={styles.floatingCountText}>
                      {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}
                    </Text>
                  </View>
                  <View style={styles.floatingCtaRow}>
                    <Text style={styles.floatingCtaText}>Checkout</Text>
                    <FontAwesome5 name="arrow-right" size={11} color={colors.primary} />
                  </View>
                </Pressable>
              </View>
            )}
          </View>

          {/* Desktop / Tablet Side Cart Panel */}
          {isLargeScreen && (
            <View style={styles.sideCartPanel}>{renderCartBody(false)}</View>
          )}
        </View>

        {/* Mobile Checkout Bottom Sheet */}
        <AppModal
          visible={checkoutSheetVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setCheckoutSheetVisible(false)}
        >
          <View style={styles.sheetOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setCheckoutSheetVisible(false)}
            />
            <SafeAreaView edges={['bottom']} style={styles.sheetCard}>
              <View style={styles.sheetHandle} />
              {renderCartBody(true)}
            </SafeAreaView>
          </View>
        </AppModal>

        {/* Barcode Scanner Modal */}
        <BarcodeScannerModal
          visible={scannerVisible}
          onClose={() => setScannerVisible(false)}
          onScan={handleBarcodeScanned}
          title="Scan Product"
        />

        {/* Confirm Sale Modal */}
        <AppModal
          visible={confirmModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!submitting) setConfirmModalVisible(false);
          }}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Confirm Sale</Text>
                <Pressable
                  onPress={() => setConfirmModalVisible(false)}
                  disabled={submitting}
                  hitSlop={8}
                >
                  <FontAwesome name="times" size={16} color={colors.inkMuted} />
                </Pressable>
              </View>

              <ScrollView style={styles.confirmList} showsVerticalScrollIndicator={false}>
                {cart.map((item, idx) => (
                  <View
                    key={item.product.id}
                    style={[
                      styles.confirmRow,
                      idx < cart.length - 1 && styles.rowBorder,
                    ]}
                  >
                    <Text style={styles.confirmItemName} numberOfLines={1}>
                      {item.quantity}× {item.product.name}
                    </Text>
                    <Text style={styles.confirmItemPrice}>
                      {formatPHP(item.quantity * item.product.selling_price)}
                    </Text>
                  </View>
                ))}
              </ScrollView>

              <View style={styles.summaryBox}>
                <View style={styles.summaryLine}>
                  <Text style={styles.summaryLabel}>Total</Text>
                  <Text style={styles.summaryValue}>{formatPHP(totalAmountCentavos)}</Text>
                </View>
                <View style={styles.summaryLine}>
                  <Text style={styles.summaryLabel}>Cash</Text>
                  <Text style={styles.summaryValue}>{formatPHP(tenderedCentavos)}</Text>
                </View>
                <View style={[styles.summaryLine, styles.summaryDivider]}>
                  <Text style={[styles.summaryLabel, { color: colors.primary, fontWeight: '600' }]}>
                    Change
                  </Text>
                  <Text style={[styles.summaryValue, { color: colors.primary, fontSize: 16 }]}>
                    {formatPHP(changeCentavos)}
                  </Text>
                </View>
              </View>

              <View style={styles.modalActions}>
                <AppButton
                  title="Back"
                  onPress={() => {
                    setConfirmModalVisible(false);
                    if (!isLargeScreen) setCheckoutSheetVisible(true);
                  }}
                  variant="secondary"
                  disabled={submitting}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={submitting ? 'Saving…' : 'Confirm'}
                  onPress={handleConfirmSale}
                  variant="primary"
                  loading={submitting}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          </View>
        </AppModal>

        {/* Sale Completed Modal */}
        {completedSale && (
          <AppModal visible transparent animationType="fade">
            <View style={styles.modalOverlay}>
              <View style={styles.successCard}>
                <View style={styles.successCircle}>
                  <FontAwesome5 name="check" size={20} color={colors.primary} />
                </View>
                <Text style={styles.successTitle}>Sale Completed</Text>
                <Text style={styles.successSub}>{completedSale.receiptNumber}</Text>

                <View style={styles.summaryBox}>
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>Total Paid</Text>
                    <Text style={styles.summaryValue}>
                      {formatPHP(completedSale.totalAmount)}
                    </Text>
                  </View>
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>Cash</Text>
                    <Text style={styles.summaryValue}>
                      {formatPHP(completedSale.amountTendered)}
                    </Text>
                  </View>
                  <View style={[styles.summaryLine, styles.summaryDivider]}>
                    <Text style={[styles.summaryLabel, { color: colors.primary, fontWeight: '600' }]}>
                      Change
                    </Text>
                    <Text style={[styles.summaryValue, { color: colors.primary, fontSize: 16 }]}>
                      {formatPHP(completedSale.changeAmount)}
                    </Text>
                  </View>
                </View>

                <AppButton
                  title="New Sale"
                  onPress={() => setCompletedSale(null)}
                  variant="primary"
                  size="lg"
                  style={{ width: '100%' }}
                />
              </View>
            </View>
          </AppModal>
        )}
      </AppLayout>
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    rootLarge: {
      flexDirection: 'row',
    },
    catalogColumn: {
      flex: 1,
    },
    topBar: {
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 10,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
    },
    searchBox: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 12,
      paddingHorizontal: 12,
      height: 40,
    },
    searchInput: {
      flex: 1,
      fontSize: 14,
      color: colors.ink,
      paddingVertical: 0,
    },
    viewToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      padding: 3,
      gap: 2,
      height: 40,
    },
    viewToggleBtn: {
      width: 30,
      height: 32,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
    },
    viewToggleBtnActive: {
      backgroundColor: colors.primary,
    },
    scanIconBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.activeBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filteringBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingBottom: 10,
    },
    filteringText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    listPad: {
      padding: 16,
    },
    productList: {
      padding: 16,
      paddingBottom: 24,
    },
    cardRowWrap: {
      gap: 10,
      marginBottom: 10,
    },
    numberBadge: {
      minWidth: 26,
      height: 26,
      borderRadius: 8,
      paddingHorizontal: 6,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    numberText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.inkSecondary,
    },
    productRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: 14,
      marginBottom: 8,
    },
    productInfoPressable: {
      flex: 1,
      marginRight: 12,
      minWidth: 0,
    },
    gridCard: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 12,
      minHeight: 160,
      justifyContent: 'space-between',
    },
    gridCardHalf: {
      maxWidth: '49%',
    },
    gridCardThird: {
      maxWidth: '32.5%',
    },
    gridTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    gridStockText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.inkMuted,
    },
    gridProductName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.ink,
      lineHeight: 18,
      marginBottom: 3,
    },
    gridCategory: {
      fontSize: 11,
      color: colors.inkMuted,
      marginBottom: 6,
    },
    gridPrice: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.ink,
    },
    gridUnit: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.inkMuted,
    },
    addPill: {
      backgroundColor: colors.primary,
      paddingHorizontal: 14,
      height: 32,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addPillText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    inlineStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: 999,
      padding: 3,
      gap: 2,
    },
    inlineStepperBtn: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    inlineStepperBtnPlus: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    inlineStepperInput: {
      minWidth: 32,
      maxWidth: 48,
      height: 26,
      paddingHorizontal: 4,
      paddingVertical: 0,
      textAlign: 'center',
      fontSize: 13,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    productName: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.ink,
      marginBottom: 2,
    },
    productMeta: {
      fontSize: 12,
      color: colors.inkMuted,
    },
    productPrice: {
      color: colors.primary,
      fontWeight: '700',
    },
    emptyCatalog: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 32,
    },
    emptyTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.ink,
      marginBottom: 4,
    },
    emptySub: {
      fontSize: 13,
      color: colors.inkMuted,
    },

    // Mobile Floating Pill Checkout Bar
    floatingBarWrap: {
      position: 'absolute',
      left: 14,
      right: 14,
      bottom: 14,
    },
    floatingCheckoutPill: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.primary,
      paddingVertical: 10,
      paddingLeft: 14,
      paddingRight: 10,
      borderRadius: 999,
      ...DS.floatingShadow,
    },
    floatingLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    floatingBagIcon: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    floatingTotalText: {
      fontSize: 16,
      fontWeight: '800',
      color: '#FFFFFF',
      letterSpacing: -0.3,
    },
    floatingCountText: {
      fontSize: 12,
      fontWeight: '500',
      color: 'rgba(255, 255, 255, 0.78)',
    },
    floatingCtaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#FFFFFF',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
    },
    floatingCtaText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primary,
    },

    // Side Cart (Large Screens)
    sideCartPanel: {
      width: 340,
      backgroundColor: colors.surface,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
    },

    // Mobile Sheet
    sheetOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'flex-end',
    },
    sheetCard: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      maxHeight: '85%',
      minHeight: '55%',
      ...DS.floatingShadow,
    },
    sheetHandle: {
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.borderStrong,
      alignSelf: 'center',
      marginTop: 8,
    },

    // Cart Internals
    cartContainer: {
      flex: 1,
      backgroundColor: colors.surface,
    },
    cartHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    cartHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    cartTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
    },
    cartCountPill: {
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: DS.radius.full,
    },
    cartCountText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.ink,
    },
    cartHeaderRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    clearText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.danger,
    },
    sheetCloseBtn: {
      padding: 4,
    },
    cartListScroll: {
      flex: 1,
    },
    cartListContent: {
      paddingHorizontal: 16,
      flexGrow: 1,
    },
    cartEmpty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 48,
      gap: 6,
    },
    cartEmptyTitle: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.inkSecondary,
      marginTop: 4,
    },
    cartEmptySub: {
      fontSize: 12,
      color: colors.inkMuted,
    },
    cartRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
    },
    rowBorder: {
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    cartItemInfo: {
      flex: 1,
      marginRight: 8,
    },
    cartItemName: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
      marginBottom: 2,
    },
    cartItemPrice: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: 999,
      padding: 3,
    },
    stepperBtn: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperBtnPlus: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperInput: {
      minWidth: 30,
      maxWidth: 46,
      height: 24,
      paddingHorizontal: 3,
      paddingVertical: 0,
      fontSize: 13,
      fontWeight: '700',
      color: '#FFFFFF',
      textAlign: 'center',
    },
    removeBtn: {
      padding: 6,
      marginLeft: 6,
    },

    // Payment Box
    paymentBox: {
      padding: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
    totalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    totalLabel: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    totalValue: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.4,
    },
    tenderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    tenderLabel: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    tenderInput: {
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
      width: 116,
      textAlign: 'right',
    },
    quickCashRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 12,
    },
    quickChip: {
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    quickChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.ink,
    },
    changeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    changeLabel: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    changeValue: {
      fontSize: 16,
      fontWeight: '700',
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
      maxHeight: '85%',
      ...DS.floatingShadow,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.ink,
    },
    confirmList: {
      maxHeight: 200,
      marginBottom: 14,
    },
    confirmRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 9,
    },
    confirmItemName: {
      flex: 1,
      fontSize: 13,
      fontWeight: '500',
      color: colors.ink,
      marginRight: 10,
    },
    confirmItemPrice: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
    },
    summaryBox: {
      backgroundColor: colors.bg,
      borderRadius: 12,
      padding: 14,
      width: '100%',
      marginBottom: 16,
      gap: 8,
    },
    summaryLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    summaryDivider: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 8,
      marginTop: 2,
    },
    summaryLabel: {
      fontSize: 13,
      color: colors.inkSecondary,
    },
    summaryValue: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
    },
    modalActions: {
      flexDirection: 'row',
      gap: 10,
    },
    successCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 24,
      width: '100%',
      maxWidth: 340,
      alignItems: 'center',
      ...DS.floatingShadow,
    },
    successCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    successTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.ink,
      marginBottom: 2,
    },
    successSub: {
      fontSize: 12,
      color: colors.inkMuted,
      marginBottom: 16,
    },
  });

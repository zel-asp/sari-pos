import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  StyleSheet,
  FlatList,
  useWindowDimensions,
} from 'react-native';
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
import { DS } from '@/constants/design-system';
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
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;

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
              <FontAwesome name="times" size={16} color={DS.colors.inkSecondary} />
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
            <FontAwesome5 name="shopping-bag" size={22} color={DS.colors.inkMuted} />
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
                  <FontAwesome5 name="minus" size={9} color={DS.colors.ink} />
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
                    styles.stepperBtn,
                    item.quantity >= item.product.stock_quantity && { opacity: 0.4 },
                  ]}
                  disabled={item.quantity >= item.product.stock_quantity}
                  hitSlop={6}
                >
                  <FontAwesome5 name="plus" size={9} color={DS.colors.ink} />
                </Pressable>
              </View>

              <Pressable
                onPress={() => handleRemoveFromCart(item.product.id)}
                style={styles.removeBtn}
                hitSlop={8}
              >
                <FontAwesome name="times" size={12} color={DS.colors.inkMuted} />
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
            placeholderTextColor={DS.colors.inkMuted}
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
                ? { color: DS.colors.primaryDark }
                : { color: DS.colors.inkMuted },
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
                    color={DS.colors.inkMuted}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    value={searchQuery}
                    onChangeText={handleSearchChange}
                    onSubmitEditing={() => handleScanOrEnterProduct(searchQuery)}
                    placeholder="Search or scan barcode..."
                    placeholderTextColor={DS.colors.inkMuted}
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
                      <FontAwesome5 name="times-circle" size={14} color={DS.colors.inkMuted} />
                    </Pressable>
                  )}
                </View>

                <Pressable
                  onPress={() => setScannerVisible(true)}
                  style={({ pressed }) => [styles.scanIconBtn, pressed && { opacity: 0.8 }]}
                  accessibilityLabel="Scan barcode"
                >
                  <FontAwesome5 name="barcode" size={16} color={DS.colors.ink} />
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

            {/* Product List */}
            {loading || filtering ? (
              <View style={styles.listPad}>
                {filtering && !loading ? (
                  <View style={styles.filteringBanner}>
                    <ActivityIndicator size="small" color={DS.colors.inkSecondary} />
                    <Text style={styles.filteringText}>Filtering products...</Text>
                  </View>
                ) : null}
                {[1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} height={60} borderRadius={12} style={{ marginBottom: 8 }} />
                ))}
              </View>
            ) : filteredProducts.length === 0 ? (
              <View style={styles.emptyCatalog}>
                <Text style={styles.emptyTitle}>No products found</Text>
                <Text style={styles.emptySub}>Try a different search or category.</Text>
              </View>
            ) : (
              <FlatList
                data={paginatedProducts}
                keyExtractor={(item) => item.id.toString()}
                contentContainerStyle={[
                  styles.productList,
                  !isLargeScreen && cart.length > 0 && { paddingBottom: 96 },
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
                renderItem={({ item }) => {
                  const inCart = cart.find((c) => c.product.id === item.id);
                  const isOut = item.stock_quantity <= 0;
                  const isLow = !isOut && item.stock_quantity <= item.minimum_stock;

                  return (
                    <View
                      style={[
                        styles.productRow,
                        isOut && { opacity: 0.5 },
                      ]}
                    >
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
                              isOut && { color: DS.colors.danger, fontWeight: '600' },
                              isLow && { color: DS.colors.warningDark, fontWeight: '600' },
                            ]}
                          >
                            {isOut ? 'Out' : `${item.stock_quantity} left`}
                          </Text>
                        </Text>
                      </Pressable>

                      {inCart ? (
                        <View style={styles.inlineStepper}>
                          <Pressable
                            onPress={() => handleUpdateQuantity(item.id, -1)}
                            style={({ pressed }) => [
                              styles.inlineStepperBtn,
                              pressed && { opacity: 0.7 },
                            ]}
                            hitSlop={6}
                            accessibilityLabel={`Decrease quantity of ${item.name}`}
                          >
                            <FontAwesome5 name="minus" size={10} color={DS.colors.ink} />
                          </Pressable>

                          <TextInput
                            value={qtyDrafts[item.id] ?? String(inCart.quantity)}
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
                            disabled={inCart.quantity >= item.stock_quantity}
                            style={({ pressed }) => [
                              styles.inlineStepperBtn,
                              inCart.quantity >= item.stock_quantity && { opacity: 0.4 },
                              pressed && { opacity: 0.7 },
                            ]}
                            hitSlop={6}
                            accessibilityLabel={`Increase quantity of ${item.name}`}
                          >
                            <FontAwesome5 name="plus" size={10} color={DS.colors.ink} />
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => handleAddToCart(item)}
                          disabled={isOut}
                          style={({ pressed }) => [
                            styles.addCircle,
                            pressed && { opacity: 0.7 },
                          ]}
                          hitSlop={6}
                          accessibilityLabel={`Add ${item.name}`}
                        >
                          <FontAwesome5
                            name="plus"
                            size={11}
                            color={isOut ? DS.colors.inkMuted : DS.colors.ink}
                          />
                        </Pressable>
                      )}
                    </View>
                  );
                }}
              />
            )}

            {/* Mobile Docked Checkout Bar */}
            {!isLargeScreen && cart.length > 0 && (
              <SafeAreaView edges={['bottom']} style={styles.dockedBarSafe}>
                <Pressable
                  onPress={() => setCheckoutSheetVisible(true)}
                  style={({ pressed }) => [styles.dockedBar, pressed && { opacity: 0.92 }]}
                >
                  <View>
                    <Text style={styles.dockedCount}>
                      {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}
                    </Text>
                    <Text style={styles.dockedTotal}>
                      {formatPHP(totalAmountCentavos)}
                    </Text>
                  </View>
                  <View style={styles.dockedCta}>
                    <Text style={styles.dockedCtaText}>Checkout</Text>
                    <FontAwesome5 name="arrow-right" size={11} color="#FFFFFF" />
                  </View>
                </Pressable>
              </SafeAreaView>
            )}
          </View>

          {/* Desktop / Tablet Side Cart Panel */}
          {isLargeScreen && (
            <View style={styles.sideCartPanel}>{renderCartBody(false)}</View>
          )}
        </View>

        {/* Mobile Checkout Bottom Sheet */}
        <Modal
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
        </Modal>

        {/* Barcode Scanner Modal */}
        <BarcodeScannerModal
          visible={scannerVisible}
          onClose={() => setScannerVisible(false)}
          onScan={handleBarcodeScanned}
          title="Scan Product"
        />

        {/* Confirm Sale Modal */}
        <Modal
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
                  <FontAwesome name="times" size={16} color={DS.colors.inkMuted} />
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
                  <Text style={[styles.summaryLabel, { color: DS.colors.primaryDark, fontWeight: '600' }]}>
                    Change
                  </Text>
                  <Text style={[styles.summaryValue, { color: DS.colors.primaryDark, fontSize: 16 }]}>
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
        </Modal>

        {/* Sale Completed Modal */}
        {completedSale && (
          <Modal visible transparent animationType="fade">
            <View style={styles.modalOverlay}>
              <View style={styles.successCard}>
                <View style={styles.successCircle}>
                  <FontAwesome5 name="check" size={20} color={DS.colors.primary} />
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
                    <Text style={[styles.summaryLabel, { color: DS.colors.primaryDark, fontWeight: '600' }]}>
                      Change
                    </Text>
                    <Text style={[styles.summaryValue, { color: DS.colors.primaryDark, fontSize: 16 }]}>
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
          </Modal>
        )}
      </AppLayout>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: DS.colors.bg,
  },
  rootLarge: {
    flexDirection: 'row',
  },
  catalogColumn: {
    flex: 1,
  },
  topBar: {
    backgroundColor: DS.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.border,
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
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: DS.colors.ink,
    paddingVertical: 0,
  },
  scanIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: DS.colors.activeSurface,
    borderWidth: 1,
    borderColor: DS.colors.activeBorder,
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
    color: DS.colors.inkSecondary,
  },
  categoryScroll: {
    gap: 6,
  },
  catPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DS.radius.full,
    backgroundColor: DS.colors.surfaceSubtle,
  },
  catPillActive: {
    backgroundColor: DS.colors.activeSurface,
    borderWidth: 1,
    borderColor: '#9CA3AF',
  },
  catPillText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  catPillTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  listPad: {
    padding: 16,
  },
  productList: {
    padding: 16,
    paddingBottom: 24,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: DS.colors.surface,
    borderWidth: 1,
    borderColor: DS.colors.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  productInfoPressable: {
    flex: 1,
    marginRight: 12,
  },
  inlineStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DS.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: DS.colors.border,
    borderRadius: 10,
    padding: 3,
    gap: 2,
  },
  inlineStepperBtn: {
    width: 30,
    height: 30,
    borderRadius: 7,
    backgroundColor: DS.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineStepperInput: {
    minWidth: 34,
    maxWidth: 52,
    height: 30,
    paddingHorizontal: 4,
    paddingVertical: 0,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: DS.colors.ink,
  },
  productName: {
    fontSize: 14,
    fontWeight: '600',
    color: DS.colors.ink,
    marginBottom: 2,
  },
  productMeta: {
    fontSize: 12,
    color: DS.colors.inkMuted,
  },
  productPrice: {
    color: DS.colors.inkSecondary,
    fontWeight: '600',
  },
  addCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: DS.colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inCartPill: {
    backgroundColor: DS.colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: DS.radius.full,
    minWidth: 34,
    alignItems: 'center',
  },
  inCartText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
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
    color: DS.colors.ink,
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
    color: DS.colors.inkMuted,
  },

  // Mobile Docked Bar
  dockedBarSafe: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: DS.colors.surface,
    borderTopWidth: 1,
    borderTopColor: DS.colors.border,
    ...DS.floatingShadow,
  },
  dockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  dockedCount: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  dockedTotal: {
    fontSize: 18,
    fontWeight: '700',
    color: DS.colors.ink,
    letterSpacing: -0.3,
  },
  dockedCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: DS.colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 10,
  },
  dockedCtaText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // Side Cart (Large Screens)
  sideCartPanel: {
    width: 340,
    backgroundColor: DS.colors.surface,
    borderLeftWidth: 1,
    borderLeftColor: DS.colors.border,
  },

  // Mobile Sheet
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.35)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: DS.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    minHeight: '55%',
    ...DS.floatingShadow,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: DS.colors.border,
    alignSelf: 'center',
    marginTop: 8,
  },

  // Cart Internals
  cartContainer: {
    flex: 1,
    backgroundColor: DS.colors.surface,
  },
  cartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.divider,
  },
  cartHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cartTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: DS.colors.ink,
  },
  cartCountPill: {
    backgroundColor: DS.colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: DS.radius.full,
  },
  cartCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: DS.colors.ink,
  },
  cartHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  clearText: {
    fontSize: 13,
    fontWeight: '500',
    color: DS.colors.danger,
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
    color: DS.colors.inkSecondary,
    marginTop: 4,
  },
  cartEmptySub: {
    fontSize: 12,
    color: DS.colors.inkMuted,
  },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: DS.colors.divider,
  },
  cartItemInfo: {
    flex: 1,
    marginRight: 8,
  },
  cartItemName: {
    fontSize: 13,
    fontWeight: '600',
    color: DS.colors.ink,
    marginBottom: 2,
  },
  cartItemPrice: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 8,
    padding: 2,
  },
  stepperBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: DS.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    minWidth: 32,
    maxWidth: 48,
    height: 26,
    paddingHorizontal: 3,
    paddingVertical: 0,
    fontSize: 13,
    fontWeight: '700',
    color: DS.colors.ink,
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
    borderTopColor: DS.colors.border,
    backgroundColor: DS.colors.surface,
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
    color: DS.colors.inkSecondary,
  },
  totalValue: {
    fontSize: 22,
    fontWeight: '700',
    color: DS.colors.ink,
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
    color: DS.colors.inkSecondary,
  },
  tenderInput: {
    backgroundColor: DS.colors.surfaceSubtle,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '600',
    color: DS.colors.ink,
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
    backgroundColor: DS.colors.surfaceSubtle,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: DS.colors.ink,
  },
  changeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: DS.colors.divider,
  },
  changeLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  changeValue: {
    fontSize: 16,
    fontWeight: '700',
  },

  // Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: DS.colors.surface,
    borderRadius: 16,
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
    color: DS.colors.ink,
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
    color: DS.colors.ink,
    marginRight: 10,
  },
  confirmItemPrice: {
    fontSize: 13,
    fontWeight: '600',
    color: DS.colors.ink,
  },
  summaryBox: {
    backgroundColor: DS.colors.bg,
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
    borderTopColor: DS.colors.border,
    paddingTop: 8,
    marginTop: 2,
  },
  summaryLabel: {
    fontSize: 13,
    color: DS.colors.inkSecondary,
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '600',
    color: DS.colors.ink,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  successCard: {
    backgroundColor: DS.colors.surface,
    borderRadius: 16,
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
    backgroundColor: DS.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: DS.colors.ink,
    marginBottom: 2,
  },
  successSub: {
    fontSize: 12,
    color: DS.colors.inkMuted,
    marginBottom: 16,
  },
});

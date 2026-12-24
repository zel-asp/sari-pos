import { AppLayout } from '@/components/navigation/app-layout';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { ProductCard } from '@/components/products/product-card';
import { AppButton } from '@/components/ui/app-button';
import { FilterChips } from '@/components/ui/filter-chips';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { DS, type ThemeColors } from '@/constants/design-system';
import { useProducts } from '@/hooks/use-products';
import { formatPHP } from '@/utils/currency';
import { FontAwesome5 } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

type StatusFilter = 'all' | 'low_stock' | 'out_of_stock';
type ViewMode = 'list' | 'cards';

const PAGE_SIZE = 15;

export default function InventoryScreen() {
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const cardCols = width >= 768 ? 3 : 2;
  const { products, categories, loading, refresh } = useProducts();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [page, setPage] = useState(1);
  const [filtering, setFiltering] = useState(false);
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

  const stats = useMemo(() => {
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalValuation = 0;

    for (const p of products) {
      if (p.stock_quantity <= 0) {
        outOfStockCount++;
      } else if (p.stock_quantity <= p.minimum_stock) {
        lowStockCount++;
      }
      totalValuation += p.cost_price * p.stock_quantity;
    }

    return {
      totalCount: products.length,
      lowStockCount,
      outOfStockCount,
      totalValuation,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();

    return products.filter((p) => {
      if (statusFilter === 'low_stock') {
        if (!(p.stock_quantity <= p.minimum_stock && p.stock_quantity > 0)) return false;
      } else if (statusFilter === 'out_of_stock') {
        if (p.stock_quantity > 0) return false;
      }

      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;

      if (q) {
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesBarcode = p.barcode ? p.barcode.toLowerCase().includes(q) : false;
        if (!matchesName && !matchesBarcode) return false;
      }

      return true;
    });
  }, [products, search, selectedCategory, statusFilter]);

  const paginatedProducts = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, page]);

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setSelectedCategory('All');
    setPage(1);
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout
        activeTab="inventory"
        title="Inventory"
        headerRight={
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => router.push('/stock-history')}
              style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: 0.7 }]}
              accessibilityLabel="Stock History"
            >
              <FontAwesome5 name="history" size={14} color={colors.ink} />
            </Pressable>
            <Pressable
              onPress={() => router.push('/products/new')}
              style={({ pressed }) => [styles.headerAddBtn, pressed && { opacity: 0.85 }]}
            >
              <FontAwesome5 name="plus" size={10} color="#FFFFFF" />
              <Text style={styles.headerAddText}>Add</Text>
            </Pressable>
          </View>
        }
      >
        <View style={styles.container}>
          {/* Compact Filter Header */}
          <View style={styles.filterHeader}>
            <View style={styles.filterInner}>
              <View style={styles.valueRow}>
                <View>
                  <Text style={styles.valueLabel}>Stock Value</Text>
                  <Text style={styles.valueAmount}>{formatPHP(stats.totalValuation)}</Text>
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
              </View>

              <View style={styles.searchBox}>
                <FontAwesome5
                  name="search"
                  size={13}
                  color={colors.inkMuted}
                  style={{ marginRight: 8 }}
                />
                <TextInput
                  value={search}
                  onChangeText={(text) => {
                    setSearch(text);
                    setPage(1);
                  }}
                  placeholder="Search name or barcode..."
                  placeholderTextColor={colors.inkMuted}
                  style={styles.searchInput}
                />
                {search.length > 0 && (
                  <Pressable
                    onPress={() => {
                      setSearch('');
                      setPage(1);
                    }}
                    hitSlop={8}
                  >
                    <FontAwesome5 name="times-circle" size={14} color={colors.inkMuted} />
                  </Pressable>
                )}
              </View>

              {/* Single-Row Filter Bar + More Modal (no dots) */}
              <FilterChips<StatusFilter>
                options={[
                  { value: 'all', label: `All (${stats.totalCount})` },
                  { value: 'low_stock', label: `Low (${stats.lowStockCount})` },
                  { value: 'out_of_stock', label: `Out (${stats.outOfStockCount})` },
                ]}
                value={statusFilter}
                onChange={(next) => {
                  setStatusFilter(next);
                  setPage(1);
                  triggerFilterLoading();
                }}
                maxVisible={3}
                modalTitle="Filter Inventory"
                extraSections={
                  categories.length > 0
                    ? [
                        {
                          title: 'Category',
                          options: ['All', ...categories].map((cat) => ({
                            value: cat,
                            label: cat,
                          })),
                          value: selectedCategory,
                          onChange: (cat) => {
                            setSelectedCategory(cat);
                            setPage(1);
                            triggerFilterLoading();
                          },
                          defaultValue: 'All',
                        },
                      ]
                    : undefined
                }
                onReset={() => {
                  setStatusFilter('all');
                  setSelectedCategory('All');
                  setPage(1);
                  triggerFilterLoading();
                }}
                loading={filtering}
              />
            </View>
          </View>

          {/* Product List / Cards */}
          {loading || filtering ? (
            <View style={styles.listPad}>
              <View style={styles.listInner}>
                {filtering && !loading ? (
                  <View style={styles.filteringBanner}>
                    <ActivityIndicator size="small" color={colors.inkSecondary} />
                    <Text style={styles.filteringText}>Filtering inventory...</Text>
                  </View>
                ) : null}
                {[1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} height={64} borderRadius={14} style={{ marginBottom: 8 }} />
                ))}
              </View>
            </View>
          ) : filteredProducts.length === 0 ? (
            <View style={styles.emptyWrap}>
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>
                  {products.length === 0 ? 'Inventory is empty' : 'No matching products'}
                </Text>
                <Text style={styles.emptySubtitle}>
                  {products.length === 0
                    ? 'Add your first product to start tracking stock and sales.'
                    : 'Try adjusting your search or filter.'}
                </Text>
                {products.length === 0 ? (
                  <AppButton
                    onPress={() => router.push('/products/new')}
                    title="Add Product"
                    icon={<FontAwesome5 name="plus" size={12} color="#FFFFFF" />}
                    size="md"
                  />
                ) : (
                  <AppButton
                    onPress={clearFilters}
                    title="Reset Filters"
                    variant="secondary"
                    size="sm"
                  />
                )}
              </View>
            </View>
          ) : (
            <FlatList
              key={`inv-${viewMode}-${cardCols}`}
              data={paginatedProducts}
              numColumns={viewMode === 'cards' ? cardCols : 1}
              keyExtractor={(item) => item.id.toString()}
              contentContainerStyle={styles.listContent}
              columnWrapperStyle={viewMode === 'cards' ? styles.cardRowWrap : undefined}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={loading}
                  onRefresh={refresh}
                  colors={[colors.primary]}
                  tintColor={colors.primary}
                />
              }
              ListFooterComponent={
                <View style={styles.listInner}>
                  <Pagination
                    currentPage={page}
                    totalItems={filteredProducts.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setPage}
                  />
                </View>
              }
              renderItem={({ item, index }) => {
                const itemNumber = (page - 1) * PAGE_SIZE + index + 1;
                if (viewMode === 'cards') {
                  return (
                    <View
                      style={[
                        styles.gridItemWrap,
                        cardCols === 3 ? styles.gridItemThird : styles.gridItemHalf,
                      ]}
                    >
                      <ProductCard
                        product={item}
                        indexNumber={itemNumber}
                        variant="card"
                        onPress={() =>
                          router.push({
                            pathname: '/products/[id]',
                            params: { id: item.id.toString() },
                          })
                        }
                      />
                    </View>
                  );
                }

                return (
                  <View style={styles.listInner}>
                    <ProductCard
                      product={item}
                      indexNumber={itemNumber}
                      variant="list"
                      onPress={() =>
                        router.push({
                          pathname: '/products/[id]',
                          params: { id: item.id.toString() },
                        })
                      }
                    />
                  </View>
                );
              }}
            />
          )}
        </View>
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
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    headerIconBtn: {
      width: 34,
      height: 34,
      borderRadius: 10,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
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
      fontWeight: '700',
      fontSize: 13,
    },

    filterHeader: {
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 10,
    },
    filterInner: {
      width: '100%',
      maxWidth: DS.layout.maxWidth,
      alignSelf: 'center',
    },
    valueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    valueLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.inkMuted,
    },
    valueAmount: {
      fontSize: 19,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.4,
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
    },
    viewToggleBtn: {
      width: 32,
      height: 28,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
    },
    viewToggleBtnActive: {
      backgroundColor: colors.primary,
    },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 12,
      paddingHorizontal: 12,
      height: 40,
      marginBottom: 10,
    },
    searchInput: {
      flex: 1,
      fontSize: 14,
      color: colors.ink,
      paddingVertical: 0,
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
    listContent: {
      padding: 16,
      paddingBottom: 48,
    },
    listInner: {
      width: '100%',
      maxWidth: DS.layout.maxWidth,
      alignSelf: 'center',
    },
    cardRowWrap: {
      width: '100%',
      maxWidth: DS.layout.maxWidth,
      alignSelf: 'center',
      gap: 10,
      marginBottom: 10,
    },
    gridItemWrap: {
      flex: 1,
    },
    gridItemHalf: {
      maxWidth: '49%',
    },
    gridItemThird: {
      maxWidth: '32.5%',
    },
    emptyWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
    },
    emptyCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 28,
      alignItems: 'center',
      width: '100%',
      maxWidth: 340,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.ink,
      marginBottom: 6,
    },
    emptySubtitle: {
      fontSize: 13,
      color: colors.inkSecondary,
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 18,
    },
  });

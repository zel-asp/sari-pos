import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { FontAwesome5, Ionicons } from '@expo/vector-icons';
import { useToast } from '@/components/ui/toast';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { type ThemeColors } from '@/constants/design-system';
import { CornerRibbon } from '@/components/ui/corner-ribbon';
import { FilterChips } from '@/components/ui/filter-chips';
import { AnimatedProgressBar } from '@/components/ui/progress-bar';
import { Pagination } from '@/components/ui/pagination';
import { ProductRepository } from '@/database/repositories/product-repository';
import { formatPHP, pesosToCentavos } from '@/utils/currency';
import { type ScannedReceiptItem, type ReceiptScanResult } from '@/lib/gemini';
import { type Product, type UnitOfMeasurement } from '@/types/database';

const PAGE_SIZE = 15;

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function findMatchingProduct(
  item: ScannedReceiptItem,
  inventory: Product[],
): Product | null {
  const norm = normalizeName(item.name || '');
  const code = (item.barcode || '').trim();
  if (code) {
    const byBarcode = inventory.find((p) => (p.barcode || '').trim() === code);
    if (byBarcode) return byBarcode;
  }
  if (!norm) return null;
  return inventory.find((p) => normalizeName(p.name) === norm) ?? null;
}

interface ReceiptReviewModalProps {
  visible: boolean;
  onClose: () => void;
  scanResult: ReceiptScanResult | null;
  onApplySingleItem: (item: ScannedReceiptItem) => void;
  onBatchSaved: (summary: { created: number; restocked: number }) => void;
  onUpdateItems?: (items: ScannedReceiptItem[]) => void;
  activeItemId?: string | null;
  existingProducts?: Product[];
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

export function ReceiptReviewModal({
  visible,
  onClose,
  scanResult,
  onApplySingleItem,
  onBatchSaved,
  onUpdateItems,
  activeItemId,
  existingProducts,
}: ReceiptReviewModalProps) {
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const toast = useToast();
  const [items, setItems] = useState<ScannedReceiptItem[]>(() =>
    scanResult?.items ? JSON.parse(JSON.stringify(scanResult.items)) : []
  );
  const [prevScanResult, setPrevScanResult] = useState<ReceiptScanResult | null>(scanResult);
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{
    current: number;
    total: number;
    currentName: string;
    created: number;
    restocked: number;
  } | null>(null);
  const [fetchedProducts, setFetchedProducts] = useState<Product[]>([]);
  const [focusedNameItemId, setFocusedNameItemId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    ProductRepository.getAll({ status: 'active' })
      .then((list) => {
        if (active) setFetchedProducts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visible]);

  const inventoryList = useMemo(
    () => (fetchedProducts.length > 0 ? fetchedProducts : existingProducts ?? []),
    [fetchedProducts, existingProducts],
  );

  // Synchronize items during render if scanResult reference changes
  if (scanResult !== prevScanResult) {
    setPrevScanResult(scanResult);
    setItems(scanResult?.items ? JSON.parse(JSON.stringify(scanResult.items)) : []);
    setSearchQuery('');
    setPage(1);
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => {
      const nameMatch = (it.name || '').toLowerCase().includes(q);
      const catMatch = (it.category || '').toLowerCase().includes(q);
      const codeMatch = (it.barcode || '').toLowerCase().includes(q);
      const isRestock = findMatchingProduct(it, inventoryList) !== null;
      const statusMatch = isRestock ? 'restock'.includes(q) : 'new'.includes(q);
      return nameMatch || catMatch || codeMatch || statusMatch;
    });
  }, [items, searchQuery, inventoryList]);

  const paginatedItems = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredItems.slice(start, start + PAGE_SIZE);
  }, [filteredItems, page]);

  const matchCounts = useMemo(() => {
    let restock = 0;
    let create = 0;
    for (const it of items) {
      if (findMatchingProduct(it, inventoryList)) restock += 1;
      else create += 1;
    }
    return { restock, create };
  }, [items, inventoryList]);

  const updateItem = (id: string, updates: Partial<ScannedReceiptItem>) => {
    setItems((prev) => {
      const updated = prev.map((it) => (it.id === id ? { ...it, ...updates } : it));
      onUpdateItems?.(updated);
      return updated;
    });
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const updated = prev.filter((it) => it.id !== id);
      onUpdateItems?.(updated);
      return updated;
    });
  };

  const calculateTotalCost = () => {
    return items.reduce((acc, it) => acc + (it.costPrice || 0) * (it.quantity || 1), 0);
  };

  const handleSaveAll = async () => {
    if (items.length === 0) {
      toast.warning('No Items', 'There are no items left in the receipt to import.');
      return;
    }

    // Validate all items
    for (const it of items) {
      if (!it.name.trim()) {
        toast.error('Missing Name', 'All products must have a valid name.');
        return;
      }
      if (it.sellingPrice <= 0) {
        toast.error('Invalid Selling Price', `Please enter a valid selling price for "${it.name}".`);
        return;
      }
    }

    try {
      setIsSavingAll(true);
      setSaveProgress({
        current: 0,
        total: items.length,
        currentName: 'Loading current inventory...',
        created: 0,
        restocked: 0,
      });
      const workingInventory = await ProductRepository.getAll({ status: 'active' });
      let createdCount = 0;
      let restockedCount = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setSaveProgress({
          current: i,
          total: items.length,
          currentName: item.name.trim(),
          created: createdCount,
          restocked: restockedCount,
        });
        const matched = findMatchingProduct(item, workingInventory);
        if (matched) {
          await ProductRepository.update(matched.id, {
            category: item.category || matched.category,
            cost_price: pesosToCentavos(item.costPrice || 0),
            selling_price: pesosToCentavos(item.sellingPrice || 0),
            unit: item.unit || matched.unit,
            ...(item.barcode && !matched.barcode ? { barcode: item.barcode } : {}),
          });
          const updated = await ProductRepository.adjustStock(matched.id, {
            quantityDelta: Math.max(1, item.quantity || 1),
            reason: scanResult?.storeName
              ? `Restock from receipt (${scanResult.storeName})`
              : 'Restock from receipt scan',
            movementType: 'restock',
            referenceType: 'manual',
          });
          const idx = workingInventory.findIndex((p) => p.id === matched.id);
          if (idx >= 0) workingInventory[idx] = updated;
          restockedCount++;
        } else {
          const created = await ProductRepository.create({
            name: item.name.trim(),
            barcode: item.barcode || null,
            category: item.category || 'General',
            cost_price: pesosToCentavos(item.costPrice || 0),
            selling_price: pesosToCentavos(item.sellingPrice || 0),
            stock_quantity: item.quantity || 1,
            unit: item.unit || 'piece',
            minimum_stock: 5,
          });
          workingInventory.unshift(created);
          createdCount++;
        }
        setSaveProgress({
          current: i + 1,
          total: items.length,
          currentName: item.name.trim(),
          created: createdCount,
          restocked: restockedCount,
        });
      }

      const parts: string[] = [];
      if (createdCount > 0) parts.push(`${createdCount} new`);
      if (restockedCount > 0) parts.push(`${restockedCount} restocked`);

      toast.success(
        'Batch Import Complete!',
        `Updated inventory: ${parts.join(', ')}.`,
      );
      onBatchSaved({ created: createdCount, restocked: restockedCount });
      onClose();
    } catch (err) {
      toast.error('Save Failed', err instanceof Error ? err.message : 'Failed to import products.');
    } finally {
      setIsSavingAll(false);
      setSaveProgress(null);
    }
  };

  return (
    <AppModal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Top Header Bar */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <View style={styles.aiBadge}>
              <FontAwesome5 name="robot" size={11} color={colors.primary} />
              <Text style={styles.aiBadgeText}>AI RECEIPT SCANNER</Text>
            </View>
            <Text style={styles.headerTitle}>Review Scanned Receipt</Text>
            {scanResult?.storeName ? (
              <Text style={styles.headerSub} numberOfLines={1}>
                {scanResult.storeName}
              </Text>
            ) : null}
          </View>
          <Pressable onPress={onClose} style={styles.closeButton}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.backToFormText}>Back to Form</Text>
              <Ionicons name="close" size={20} color={colors.inkMuted} />
            </View>
          </Pressable>
        </View>

        {/* Info Banner */}
        <View style={styles.infoBanner}>
          <View style={styles.infoBannerRow}>
            <FontAwesome5 name="receipt" size={16} color={colors.primary} />
            <Text style={styles.infoBannerText}>
              Review items, quantities, and selling prices. You can edit any field or fill the main form with 1 item.
            </Text>
          </View>
          {scanResult?.totalAmount ? (
            <View style={styles.receiptSummaryRow}>
              <Text style={styles.receiptSummaryLabel}>Receipt Total:</Text>
              <Text style={styles.receiptSummaryValue}>₱{scanResult.totalAmount.toFixed(2)}</Text>
              <Text style={styles.receiptSummaryCount}>({items.length} items parsed)</Text>
            </View>
          ) : null}
        </View>

        {/* Search Bar */}
        <View style={styles.searchSection}>
          <View style={styles.searchBar}>
            <FontAwesome5
              name="search"
              size={13}
              color={colors.inkMuted}
              style={{ marginRight: 8 }}
            />
            <TextInput
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setPage(1);
              }}
              placeholder="Search scanned items, category, or restock/new..."
              placeholderTextColor={colors.inkMuted}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                onPress={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                hitSlop={8}
              >
                <FontAwesome5 name="times-circle" size={14} color={colors.inkMuted} />
              </Pressable>
            ) : null}
          </View>
          {searchQuery.trim().length > 0 ? (
            <Text style={styles.searchCountText}>
              Showing {filteredItems.length} of {items.length}{' '}
              {items.length === 1 ? 'item' : 'items'}
            </Text>
          ) : null}
        </View>

        {/* Scanned Items List */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {items.length > 0 && filteredItems.length === 0 ? (
            <View style={styles.emptySearchCard}>
              <FontAwesome5 name="search" size={20} color={colors.inkMuted} style={{ marginBottom: 8 }} />
              <Text style={styles.emptySearchTitle}>No matching items</Text>
              <Text style={styles.emptySearchSub}>
                No scanned receipt items match &quot;{searchQuery.trim()}&quot;.
              </Text>
              <Pressable
                onPress={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                style={({ pressed }) => [
                  styles.clearSearchBtn,
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Text style={styles.clearSearchBtnText}>Clear Search</Text>
              </Pressable>
            </View>
          ) : null}

          {paginatedItems.map((item, index) => {
            const overallIndex = (page - 1) * PAGE_SIZE + index;
            const cost = item.costPrice || 0;
            const selling = item.sellingPrice || 0;
            const margin = cost > 0 ? (((selling - cost) / cost) * 100).toFixed(0) : '0';
            const isActive = activeItemId === item.id;
            const matchedProduct = findMatchingProduct(item, inventoryList);
            const normQuery = normalizeName(item.name || '');
            const suggestions =
              focusedNameItemId === item.id && normQuery.length > 0
                ? inventoryList
                    .filter((p) => {
                      const pNorm = normalizeName(p.name);
                      return pNorm.includes(normQuery) && pNorm !== normQuery;
                    })
                    .slice(0, 4)
                : [];

            return (
              <View key={item.id} style={[styles.itemCard, isActive && styles.itemCardActive]}>
                <CornerRibbon variant={matchedProduct ? 'restock' : 'new'} />

                {/* Item Card Header */}
                <View style={styles.cardHeaderRow}>
                  <View style={[styles.itemIndexBadge, isActive && styles.itemIndexBadgeActive]}>
                    <Text style={[styles.itemIndexText, isActive && styles.itemIndexTextActive]}>
                      {overallIndex + 1}
                    </Text>
                  </View>
                  <View style={{ flex: 1, marginHorizontal: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={styles.fieldLabel}>Product Name</Text>
                      {isActive && (
                        <View style={styles.activeBadge}>
                          <FontAwesome5 name="check-circle" size={9} color={colors.primary} />
                          <Text style={styles.activeBadgeText}>Loaded in Form</Text>
                        </View>
                      )}
                    </View>
                    <TextInput
                      style={[styles.nameInput, isActive && styles.nameInputActive]}
                      value={item.name}
                      onFocus={() => setFocusedNameItemId(item.id)}
                      onBlur={() => {
                        setTimeout(() => {
                          setFocusedNameItemId((cur) => (cur === item.id ? null : cur));
                        }, 150);
                      }}
                      onChangeText={(val) => {
                        setFocusedNameItemId(item.id);
                        updateItem(item.id, { name: val });
                      }}
                      placeholder="Product name"
                      placeholderTextColor={colors.inkMuted}
                    />
                  </View>
                  <Pressable
                    onPress={() => removeItem(item.id)}
                    style={styles.deleteButton}
                    hitSlop={8}
                  >
                    <FontAwesome5 name="trash-alt" size={14} color="#ef4444" />
                  </Pressable>
                </View>

                {matchedProduct ? (
                  <View style={styles.restockInfoRow}>
                    <FontAwesome5 name="sync-alt" size={10} color={colors.primary} />
                    <Text style={styles.restockInfoText} numberOfLines={1}>
                      Matches existing · Stock: {matchedProduct.stock_quantity} →{' '}
                      {matchedProduct.stock_quantity + Math.max(1, item.quantity || 1)}{' '}
                      {matchedProduct.unit}
                    </Text>
                  </View>
                ) : null}

                {suggestions.length > 0 ? (
                  <View style={styles.suggestionsBox}>
                    <Text style={styles.suggestionsTitle}>Matching in Inventory</Text>
                    {suggestions.map((p, sIdx) => (
                      <Pressable
                        key={p.id}
                        onPress={() => {
                          updateItem(item.id, {
                            name: p.name,
                            category: p.category || item.category,
                            unit: (p.unit as UnitOfMeasurement) || item.unit,
                            ...(!item.barcode && p.barcode ? { barcode: p.barcode } : {}),
                          });
                          setFocusedNameItemId(null);
                        }}
                        style={({ pressed }) => [
                          styles.suggestionRow,
                          sIdx < suggestions.length - 1 && styles.suggestionDivider,
                          pressed && { backgroundColor: colors.surfaceSubtle },
                        ]}
                      >
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.suggestionName} numberOfLines={1}>
                            {p.name}
                          </Text>
                          <Text style={styles.suggestionMeta} numberOfLines={1}>
                            {p.category} · Stock: {p.stock_quantity} · {formatPHP(p.selling_price)}
                          </Text>
                        </View>
                        <View style={styles.suggestionPill}>
                          <Text style={styles.suggestionPillText}>Restock</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                {/* Pricing & Stock Row */}
                <View style={styles.columnsRow}>
                  {/* Quantity */}
                  <View style={[styles.column, { flex: 0.9 }]}>
                    <Text style={styles.fieldLabel}>Qty (Stock)</Text>
                    <View style={styles.qtyContainer}>
                      <Pressable
                        onPress={() =>
                          updateItem(item.id, { quantity: Math.max(1, (item.quantity || 1) - 1) })
                        }
                        style={styles.qtyButton}
                      >
                        <Text style={styles.qtyButtonText}>-</Text>
                      </Pressable>
                      <TextInput
                        style={styles.qtyInput}
                        value={String(item.quantity ?? 1)}
                        keyboardType="numeric"
                        onChangeText={(val) => {
                          const n = parseInt(val, 10);
                          updateItem(item.id, { quantity: isNaN(n) ? 1 : Math.max(1, n) });
                        }}
                      />
                      <Pressable
                        onPress={() =>
                          updateItem(item.id, { quantity: (item.quantity || 1) + 1 })
                        }
                        style={styles.qtyButton}
                      >
                        <Text style={styles.qtyButtonText}>+</Text>
                      </Pressable>
                    </View>
                  </View>

                  {/* Unit Cost */}
                  <View style={[styles.column, { flex: 1 }]}>
                    <Text style={styles.fieldLabel}>Cost Price (₱)</Text>
                    <TextInput
                      style={styles.input}
                      value={String(item.costPrice ?? '')}
                      keyboardType="decimal-pad"
                      onChangeText={(val) =>
                        updateItem(item.id, { costPrice: parseFloat(val) || 0 })
                      }
                      placeholder="0.00"
                    />
                  </View>

                  {/* Selling Price */}
                  <View style={[styles.column, { flex: 1.1 }]}>
                    <View style={styles.labelWithMarginRow}>
                      <Text style={styles.fieldLabel}>Selling (₱)</Text>
                      <Text style={[styles.marginBadge, Number(margin) < 0 && styles.negativeMargin]}>
                        {Number(margin) >= 0 ? `+${margin}%` : `${margin}%`}
                      </Text>
                    </View>
                    <TextInput
                      style={[styles.input, styles.sellingInput]}
                      value={String(item.sellingPrice ?? '')}
                      keyboardType="decimal-pad"
                      onChangeText={(val) =>
                        updateItem(item.id, { sellingPrice: parseFloat(val) || 0 })
                      }
                      placeholder="0.00"
                    />
                  </View>
                </View>

                {/* Category & Unit Picker Chips (3 visible + More modal) */}
                <View style={styles.tagsContainer}>
                  <FilterChips
                    options={COMMON_CATEGORIES.map((cat) => ({
                      value: cat,
                      label: cat,
                    }))}
                    value={item.category || 'General'}
                    onChange={(cat) => updateItem(item.id, { category: cat })}
                    maxVisible={3}
                    modalTitle="Select Category"
                    primarySectionTitle="Category"
                    leading={<Text style={styles.chipSectionLabel}>Cat:</Text>}
                  />

                  <FilterChips<UnitOfMeasurement>
                    options={COMMON_UNITS.map((u) => ({
                      value: u,
                      label: u,
                    }))}
                    value={(item.unit as UnitOfMeasurement) || 'piece'}
                    onChange={(u) => updateItem(item.id, { unit: u })}
                    maxVisible={3}
                    modalTitle="Select Unit"
                    primarySectionTitle="Unit"
                    leading={<Text style={styles.chipSectionLabel}>Unit:</Text>}
                    style={{ marginTop: 8 }}
                  />
                </View>

                {/* Quick Action: Fill Single into Main Form */}
                <View style={styles.cardFooterRow}>
                  <Text style={styles.subtotalText}>
                    Line Total: ₱{((item.costPrice || 0) * (item.quantity || 1)).toFixed(2)}
                  </Text>
                  <Pressable
                    onPress={() => {
                      onApplySingleItem(item);
                      onClose();
                      toast.info('Applied to Form', `"${item.name}" loaded into product form.`);
                    }}
                    style={[styles.applySingleButton, isActive && styles.applySingleButtonActive]}
                  >
                    <FontAwesome5 name={isActive ? "check" : "edit"} size={11} color={isActive ? "#ffffff" : "#059669"} />
                    <Text style={[styles.applySingleButtonText, isActive && styles.applySingleButtonTextActive]}>
                      {isActive ? 'Loaded in Form' : 'Fill into Form'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}

          {filteredItems.length > 0 && (
            <Pagination
              currentPage={page}
              totalItems={filteredItems.length}
              pageSize={PAGE_SIZE}
              onPageChange={(p) => setPage(p)}
              itemName="receipt items"
            />
          )}
        </ScrollView>

        {/* Footer with Batch Save */}
        <View style={styles.footer}>
          {saveProgress ? (
            <View style={styles.batchProgressBox}>
              <AnimatedProgressBar
                progress={
                  saveProgress.total > 0
                    ? (saveProgress.current / saveProgress.total) * 100
                    : 0
                }
                label={`Saving ${Math.min(saveProgress.current + 1, saveProgress.total)} of ${saveProgress.total}`}
                sublabel={`${saveProgress.currentName} · ${saveProgress.created} new, ${saveProgress.restocked} restocked`}
                height={12}
                fillColor="#2563EB"
                trackColor="#E2E8F0"
              />
            </View>
          ) : (
            <View style={styles.footerSummary}>
              <Text style={styles.footerItemsCount}>
                {matchCounts.create} New · {matchCounts.restock} Restock
              </Text>
              <Text style={[styles.footerTotalCost, { color: colors.primary }]}>
                Total Cost: ₱{calculateTotalCost().toFixed(2)}
              </Text>
            </View>
          )}

          <View style={styles.footerButtonsRow}>
            <Pressable
              onPress={handleSaveAll}
              disabled={isSavingAll || items.length === 0}
              style={[
                styles.batchSaveButton,
                { backgroundColor: colors.primary, shadowColor: '#2563EB' },
                (isSavingAll || items.length === 0) && styles.batchSaveButtonDisabled,
              ]}
            >
              {isSavingAll ? (
                <>
                  <ActivityIndicator color="#ffffff" size="small" />
                  <Text style={styles.batchSaveButtonText}>
                    Saving {saveProgress?.current ?? 0}/{saveProgress?.total ?? items.length}...
                  </Text>
                </>
              ) : (
                <>
                  <FontAwesome5 name="layer-group" size={14} color="#ffffff" />
                  <Text style={styles.batchSaveButtonText}>
                    Save All {items.length} {items.length === 1 ? 'Item' : 'Items'} to Inventory
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </AppModal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 48 : 16,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  aiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.successSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  aiBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
  },
  headerSub: {
    fontSize: 12,
    color: colors.inkMuted,
    fontWeight: '500',
    marginTop: 2,
  },
  closeButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.surfaceSubtle,
  },
  backToFormText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  itemCardActive: {
    borderColor: colors.primary,
    borderWidth: 2,
    backgroundColor: '#f0fdf4',
  },
  itemIndexBadgeActive: {
    backgroundColor: colors.primary,
  },
  itemIndexTextActive: {
    color: '#ffffff',
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.activeBorder,
  },
  activeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.success,
  },
  nameInputActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  applySingleButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  applySingleButtonTextActive: {
    color: '#ffffff',
  },
  infoBanner: {
    backgroundColor: '#f0fdf4',
    borderBottomWidth: 1,
    borderBottomColor: '#bbf7d0',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  infoBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoBannerText: {
    fontSize: 12,
    color: '#166534',
    flex: 1,
    lineHeight: 16,
  },
  receiptSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 6,
  },
  receiptSummaryLabel: {
    fontSize: 12,
    color: colors.success,
    fontWeight: '600',
  },
  receiptSummaryValue: {
    fontSize: 14,
    color: colors.success,
    fontWeight: '800',
  },
  receiptSummaryCount: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  scroll: {
    flex: 1,
  },
  searchSection: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.ink,
    paddingVertical: 0,
  },
  searchCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    marginTop: 6,
    marginLeft: 2,
  },
  emptySearchCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 28,
    alignItems: 'center',
    marginTop: 8,
  },
  emptySearchTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: 4,
  },
  emptySearchSub: {
    fontSize: 13,
    color: colors.inkMuted,
    textAlign: 'center',
    marginBottom: 14,
  },
  clearSearchBtn: {
    backgroundColor: colors.border,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  clearSearchBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 40,
    gap: 12,
  },
  itemCard: {
    position: 'relative',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 38,
  },
  restockInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.activeBorder,
  },
  restockInfoText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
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
  suggestionsTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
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
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  suggestionPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  itemIndexBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  itemIndexText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.inkSecondary,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkMuted,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  nameInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 14,
    color: colors.ink,
    fontWeight: '600',
  },
  deleteButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.dangerSoft,
    marginTop: 14,
  },
  columnsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    alignItems: 'flex-start',
  },
  column: {
    flex: 1,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    color: colors.ink,
    fontWeight: '600',
  },
  sellingInput: {
    borderColor: '#10b981',
    backgroundColor: colors.successSoft,
    color: colors.success,
    fontWeight: '700',
  },
  labelWithMarginRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  marginBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
  },
  negativeMargin: {
    color: '#ef4444',
  },
  qtyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    overflow: 'hidden',
  },
  qtyButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.inkSecondary,
  },
  qtyInput: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    paddingVertical: 4,
  },
  tagsContainer: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  chipSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkMuted,
    marginRight: 2,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f8fafc',
  },
  subtotalText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  applySingleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.activeBorder,
  },
  applySingleButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: 14,
    paddingBottom: Platform.OS === 'ios' ? 28 : 14,
  },
  footerSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  footerItemsCount: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  footerTotalCost: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primary,
  },
  footerButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  batchSaveButton: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  batchSaveButtonDisabled: {
    backgroundColor: '#94a3b8',
    shadowOpacity: 0,
  },
  batchProgressBox: {
    marginBottom: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  batchSaveButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
});

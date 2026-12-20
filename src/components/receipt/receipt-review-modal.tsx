import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  ScrollView,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { FontAwesome5, Ionicons } from '@expo/vector-icons';
import { useToast } from '@/components/ui/toast';
import { CornerRibbon } from '@/components/ui/corner-ribbon';
import { FilterChips } from '@/components/ui/filter-chips';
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
  const toast = useToast();
  const [items, setItems] = useState<ScannedReceiptItem[]>(() =>
    scanResult?.items ? JSON.parse(JSON.stringify(scanResult.items)) : []
  );
  const [prevScanResult, setPrevScanResult] = useState<ReceiptScanResult | null>(scanResult);
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSavingAll, setIsSavingAll] = useState(false);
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
      const workingInventory = await ProductRepository.getAll({ status: 'active' });
      let createdCount = 0;
      let restockedCount = 0;

      for (const item of items) {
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
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Top Header Bar */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <View style={styles.aiBadge}>
              <FontAwesome5 name="robot" size={11} color="#059669" />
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
              <Ionicons name="close" size={20} color="#64748b" />
            </View>
          </Pressable>
        </View>

        {/* Info Banner */}
        <View style={styles.infoBanner}>
          <View style={styles.infoBannerRow}>
            <FontAwesome5 name="receipt" size={16} color="#059669" />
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
              color="#94a3b8"
              style={{ marginRight: 8 }}
            />
            <TextInput
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setPage(1);
              }}
              placeholder="Search scanned items, category, or restock/new..."
              placeholderTextColor="#94a3b8"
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
                <FontAwesome5 name="times-circle" size={14} color="#94a3b8" />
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
              <FontAwesome5 name="search" size={20} color="#94a3b8" style={{ marginBottom: 8 }} />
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
                          <FontAwesome5 name="check-circle" size={9} color="#059669" />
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
                      placeholderTextColor="#94a3b8"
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
                    <FontAwesome5 name="sync-alt" size={10} color="#2563EB" />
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
                          pressed && { backgroundColor: '#F3F4F6' },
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
          <View style={styles.footerSummary}>
            <Text style={styles.footerItemsCount}>
              {matchCounts.create} New · {matchCounts.restock} Restock
            </Text>
            <Text style={styles.footerTotalCost}>
              Total Cost: ₱{calculateTotalCost().toFixed(2)}
            </Text>
          </View>

          <View style={styles.footerButtonsRow}>
            <Pressable
              onPress={handleSaveAll}
              disabled={isSavingAll || items.length === 0}
              style={[
                styles.batchSaveButton,
                (isSavingAll || items.length === 0) && styles.batchSaveButtonDisabled,
              ]}
            >
              {isSavingAll ? (
                <ActivityIndicator color="#ffffff" size="small" />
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
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 48 : 16,
    paddingBottom: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  aiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  aiBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#059669',
    letterSpacing: 0.5,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
  },
  headerSub: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
    marginTop: 2,
  },
  closeButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  backToFormText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  itemCardActive: {
    borderColor: '#059669',
    borderWidth: 2,
    backgroundColor: '#f0fdf4',
  },
  itemIndexBadgeActive: {
    backgroundColor: '#059669',
  },
  itemIndexTextActive: {
    color: '#ffffff',
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#d1fae5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#6ee7b7',
  },
  activeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#065f46',
  },
  nameInputActive: {
    borderColor: '#059669',
    backgroundColor: '#ffffff',
  },
  applySingleButtonActive: {
    backgroundColor: '#059669',
    borderColor: '#059669',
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
    color: '#15803d',
    fontWeight: '600',
  },
  receiptSummaryValue: {
    fontSize: 14,
    color: '#15803d',
    fontWeight: '800',
  },
  receiptSummaryCount: {
    fontSize: 12,
    color: '#64748b',
  },
  scroll: {
    flex: 1,
  },
  searchSection: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0f172a',
    paddingVertical: 0,
  },
  searchCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
    marginTop: 6,
    marginLeft: 2,
  },
  emptySearchCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 28,
    alignItems: 'center',
    marginTop: 8,
  },
  emptySearchTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  emptySearchSub: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 14,
  },
  clearSearchBtn: {
    backgroundColor: '#E5E7EB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  clearSearchBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 40,
    gap: 12,
  },
  itemCard: {
    position: 'relative',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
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
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  restockInfoText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1D4ED8',
    flex: 1,
  },
  suggestionsBox: {
    marginTop: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  suggestionsTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#F9FAFB',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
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
    borderBottomColor: '#F3F4F6',
  },
  suggestionName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  suggestionMeta: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  suggestionPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  suggestionPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#2563EB',
  },
  itemIndexBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  itemIndexText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  nameInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 14,
    color: '#0f172a',
    fontWeight: '600',
  },
  deleteButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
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
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    color: '#0f172a',
    fontWeight: '600',
  },
  sellingInput: {
    borderColor: '#10b981',
    backgroundColor: '#ecfdf5',
    color: '#065f46',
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
    color: '#059669',
  },
  negativeMargin: {
    color: '#ef4444',
  },
  qtyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    overflow: 'hidden',
  },
  qtyButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#334155',
  },
  qtyInput: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    paddingVertical: 4,
  },
  tagsContainer: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  chipSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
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
    color: '#64748b',
  },
  applySingleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  applySingleButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  footer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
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
    color: '#334155',
  },
  footerTotalCost: {
    fontSize: 15,
    fontWeight: '800',
    color: '#059669',
  },
  footerButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  batchSaveButton: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#059669',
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
  batchSaveButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
});

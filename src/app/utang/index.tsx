import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { router, Stack } from 'expo-router';
import { FontAwesome5 } from '@expo/vector-icons';
import { CustomerRepository } from '@/database/repositories/customer-repository';
import { supabase } from '@/lib/supabase';
import { AppButton } from '@/components/ui/app-button';
import { FilterChips } from '@/components/ui/filter-chips';
import { AppLayout } from '@/components/navigation/app-layout';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { useOffline } from '@/components/offline/offline-provider';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS, type ThemeColors } from '@/constants/design-system';
import { formatPHP } from '@/utils/currency';
import { type Customer } from '@/types/database';

const PAGE_SIZE = 15;

export default function UtangListScreen() {
  const { syncVersion } = useOffline();
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'balance' | 'paid'>('all');
  const [page, setPage] = useState(1);

  const loadCustomers = useCallback(
    async (mode: 'refresh' | 'silent' = 'silent') => {
      if (mode === 'refresh') setRefreshing(true);
      try {
        const data = await CustomerRepository.getAll({
          search: searchQuery,
          hasBalanceOnly: filterTab === 'balance',
          sortBy: 'balance',
        });
        if (filterTab === 'paid') {
          setCustomers(data.filter((c) => c.outstanding_balance === 0));
        } else {
          setCustomers(data);
        }
      } catch (err) {
        console.error('[UtangList] Failed to load customers:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [searchQuery, filterTab],
  );

  useEffect(() => {
    let active = true;
    if (hasLoadedOnceRef.current) {
      setFiltering(true);
    }
    CustomerRepository.getAll({
      search: searchQuery,
      hasBalanceOnly: filterTab === 'balance',
      sortBy: 'balance',
    })
      .then((data) => {
        if (!active) return;
        hasLoadedOnceRef.current = true;
        setCustomers(
          filterTab === 'paid' ? data.filter((c) => c.outstanding_balance === 0) : data,
        );
        setLoading(false);
        setFiltering(false);
      })
      .catch((err) => {
        if (active) {
          hasLoadedOnceRef.current = true;
          console.error('[UtangList] Failed to load customers:', err);
          setLoading(false);
          setFiltering(false);
        }
      });
    return () => {
      active = false;
    };
  }, [searchQuery, filterTab, syncVersion]);

  const loadCustomersRef = useRef(loadCustomers);
  useEffect(() => {
    loadCustomersRef.current = loadCustomers;
  }, [loadCustomers]);

  useEffect(() => {
    const channelId = `utang-realtime-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const reload = () => loadCustomersRef.current('silent');
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'credit_transactions' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_payments' }, reload)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const paginatedCustomers = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return customers.slice(start, start + PAGE_SIZE);
  }, [customers, page]);

  const totalOutstanding = customers.reduce((sum, c) => sum + c.outstanding_balance, 0);
  const totalBorrowed = customers.reduce((sum, c) => sum + c.total_credit_amount, 0);
  const totalPaid = customers.reduce((sum, c) => sum + c.total_paid_amount, 0);
  const unpaidCount = customers.filter((c) => c.outstanding_balance > 0).length;

  const getInitial = (name: string) => {
    const trimmed = name.trim();
    return trimmed ? trimmed[0].toUpperCase() : '?';
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <AppLayout
        activeTab="utang"
        title="Utang"
        headerRight={
          <Pressable
            onPress={() => router.push('/utang/new')}
            style={({ pressed }) => [styles.headerAddBtn, pressed && { opacity: 0.85 }]}
          >
            <FontAwesome5 name="plus" size={10} color="#FFFFFF" />
            <Text style={styles.headerAddText}>New</Text>
          </Pressable>
        }
      >
        <View style={[styles.root, { backgroundColor: colors.bg }]}>
          {/* Compact Search & Filter Bar */}
          <View
            style={[
              styles.filterHeader,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <View style={styles.filterInner}>
              <View style={[styles.searchBar, { backgroundColor: colors.surfaceSubtle }]}>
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
                  placeholder="Search customer..."
                  placeholderTextColor={colors.inkMuted}
                  style={styles.searchInput}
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

              <FilterChips<'all' | 'balance' | 'paid'>
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'balance', label: 'Unpaid' },
                  { value: 'paid', label: 'Paid' },
                ]}
                value={filterTab}
                onChange={(next) => {
                  setFilterTab(next);
                  setPage(1);
                }}
                maxVisible={3}
                loading={filtering}
              />
            </View>
          </View>

          <ScrollView
            style={styles.container}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => loadCustomers('refresh')}
                colors={[colors.primary]}
                tintColor={colors.primary}
              />
            }
          >
            <View style={styles.inner}>
              {/* Compact Receivable Summary Card */}
              <View style={styles.summaryCard}>
                <View style={styles.summaryTopRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.summaryLabel}>Total Receivable</Text>
                    <Text
                      style={[
                        styles.summaryAmount,
                        totalOutstanding > 0 && { color: colors.danger },
                      ]}
                    >
                      {formatPHP(totalOutstanding)}
                    </Text>
                  </View>
                  <View style={styles.unpaidPill}>
                    <Text style={styles.unpaidPillText}>{unpaidCount} unpaid</Text>
                  </View>
                </View>
                <Text style={styles.summarySub}>
                  Collected {formatPHP(totalPaid)} of {formatPHP(totalBorrowed)}
                </Text>
              </View>

              {/* List */}
              {loading || filtering ? (
                <View style={styles.listCard}>
                  {filtering && !loading ? (
                    <View style={styles.filteringBanner}>
                      <ActivityIndicator size="small" color={colors.inkSecondary} />
                      <Text style={styles.filteringText}>Filtering customers...</Text>
                    </View>
                  ) : null}
                  {[1, 2, 3, 4].map((i, idx) => (
                    <View
                      key={i}
                      style={[styles.customerRow, idx < 3 && styles.rowBorder]}
                    >
                      <Skeleton width={38} height={38} borderRadius={19} style={{ marginRight: 12 }} />
                      <View style={{ flex: 1 }}>
                        <Skeleton width={130} height={15} borderRadius={4} style={{ marginBottom: 6 }} />
                        <Skeleton width={90} height={12} borderRadius={4} />
                      </View>
                      <Skeleton width={68} height={18} borderRadius={6} />
                    </View>
                  ))}
                </View>
              ) : customers.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>No records found</Text>
                  <Text style={styles.emptySubtitle}>
                    {searchQuery
                      ? `No customers match "${searchQuery}".`
                      : 'Record customer credit and track repayments here.'}
                  </Text>
                  <AppButton
                    onPress={() => router.push('/utang/new')}
                    title="Record Utang"
                    icon={<FontAwesome5 name="plus" size={12} color="#FFFFFF" />}
                    size="md"
                  />
                </View>
              ) : (
                <>
                  <View style={styles.listCard}>
                    {paginatedCustomers.map((customer, idx) => {
                      const hasBalance = customer.outstanding_balance > 0;
                      const isLast = idx === paginatedCustomers.length - 1;
                      const subtitleParts: string[] = [];
                      if (customer.contact_number) {
                        subtitleParts.push(customer.contact_number);
                      } else {
                        subtitleParts.push(
                          `${customer.transaction_count} ${customer.transaction_count === 1 ? 'record' : 'records'}`,
                        );
                      }
                      if (customer.last_transaction_date) {
                        subtitleParts.push(
                          new Date(customer.last_transaction_date).toLocaleDateString('en-PH', {
                            month: 'short',
                            day: 'numeric',
                          }),
                        );
                      }

                      const itemNumber = (page - 1) * PAGE_SIZE + idx + 1;

                      return (
                        <Pressable
                          key={customer.id}
                          onPress={() =>
                            router.push({
                              pathname: '/utang/[id]',
                              params: { id: customer.id.toString() },
                            })
                          }
                          style={({ pressed }) => [
                            styles.customerRow,
                            !isLast && styles.rowBorder,
                            pressed && { backgroundColor: colors.surfaceSubtle },
                          ]}
                        >
                          <View style={styles.numberBadge}>
                            <Text style={styles.numberText}>{itemNumber}</Text>
                          </View>

                          <View style={styles.avatar}>
                            <Text style={styles.avatarText}>
                              {getInitial(customer.name)}
                            </Text>
                          </View>

                          <View style={styles.customerInfo}>
                            <Text style={styles.customerName} numberOfLines={1}>
                              {customer.name}
                            </Text>
                            <Text style={styles.customerSub} numberOfLines={1}>
                              {subtitleParts.join(' · ')}
                            </Text>
                          </View>

                          <View style={styles.customerRight}>
                            {hasBalance ? (
                              <Text style={styles.balanceAmount}>
                                {formatPHP(customer.outstanding_balance)}
                              </Text>
                            ) : (
                              <View style={styles.paidPill}>
                                <Text style={styles.paidPillText}>Paid</Text>
                              </View>
                            )}
                            <FontAwesome5
                              name="chevron-right"
                              size={10}
                              color={colors.inkMuted}
                            />
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Pagination
                    currentPage={page}
                    totalItems={customers.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setPage}
                  />
                </>
              )}
            </View>
          </ScrollView>
        </View>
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
    searchBar: {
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
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    filteringText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
    },
    container: {
      flex: 1,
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
    summaryCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 18,
      marginBottom: 14,
    },
    summaryTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 6,
    },
    summaryLabel: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSecondary,
      marginBottom: 4,
    },
    summaryAmount: {
      fontSize: 26,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.5,
    },
    unpaidPill: {
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: DS.radius.full,
    },
    unpaidPillText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.inkSecondary,
    },
    summarySub: {
      fontSize: 12,
      color: colors.inkMuted,
      fontWeight: '500',
    },
    listCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    customerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 13,
      paddingHorizontal: 14,
    },
    rowBorder: {
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    numberBadge: {
      minWidth: 24,
      height: 24,
      borderRadius: 7,
      paddingHorizontal: 5,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 9,
    },
    numberText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.inkSecondary,
    },
    avatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 11,
    },
    avatarText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.primary,
    },
    customerInfo: {
      flex: 1,
      marginRight: 10,
    },
    customerName: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.ink,
      marginBottom: 2,
    },
    customerSub: {
      fontSize: 12,
      color: colors.inkMuted,
    },
    customerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    balanceAmount: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.danger,
    },
    paidPill: {
      backgroundColor: colors.successSoft,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: DS.radius.full,
    },
    paidPillText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.success,
    },
    emptyCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 28,
      alignItems: 'center',
      marginTop: 8,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '600',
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

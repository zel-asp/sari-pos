import { supabase } from '@/lib/supabase';
import { NetworkMonitor } from '@/lib/offline/network-monitor';
import { OfflineStore, isNetworkError } from '@/lib/offline/offline-store';
import {
  type StockMovementWithProduct,
  type MovementType,
} from '@/types/database';

export interface StockMovementFilter {
  search?: string;
  direction?: 'all' | 'in' | 'out';
  movementType?: 'all' | MovementType;
  datePeriod?: 'all' | 'today' | 'week' | 'month';
  productId?: number;
}

export interface StockMovementStats {
  totalCount: number;
  totalInCount: number;
  totalInUnits: number;
  totalOutCount: number;
  totalOutUnits: number;
  netUnits: number;
}

function getPeriodStartIso(datePeriod?: 'all' | 'today' | 'week' | 'month'): string {
  if (!datePeriod || datePeriod === 'all') return '';
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const formatDate = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (datePeriod === 'today') return `${formatDate(now)}T00:00:00.000Z`;
  if (datePeriod === 'week') {
    const d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return `${formatDate(d)}T00:00:00.000Z`;
  }
  const d = new Date(now.getFullYear(), now.getMonth(), 1);
  return `${formatDate(d)}T00:00:00.000Z`;
}

function applyMovementFilter(
  list: StockMovementWithProduct[],
  filter: StockMovementFilter = {},
): StockMovementWithProduct[] {
  let results = [...list];

  if (filter.productId) {
    results = results.filter((m) => m.product_id === filter.productId);
  }
  if (filter.direction === 'in') {
    results = results.filter((m) => Number(m.quantity) > 0);
  } else if (filter.direction === 'out') {
    results = results.filter((m) => Number(m.quantity) < 0);
  }
  if (filter.movementType && filter.movementType !== 'all') {
    results = results.filter((m) => m.movement_type === filter.movementType);
  }

  const startStr = getPeriodStartIso(filter.datePeriod);
  if (startStr) {
    const startMs = new Date(startStr).getTime();
    results = results.filter((m) => new Date(m.created_at).getTime() >= startMs);
  }

  if (filter.search && filter.search.trim()) {
    const q = filter.search.trim().toLowerCase();
    results = results.filter((m) => {
      const pName = m.product?.name?.toLowerCase() || '';
      const barcode = m.product?.barcode?.toLowerCase() || '';
      const reason = m.reason?.toLowerCase() || '';
      const refId = String(m.reference_id || '').toLowerCase();
      return pName.includes(q) || barcode.includes(q) || reason.includes(q) || refId.includes(q);
    });
  }

  results.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  return results;
}

export const StockMovementRepository = {
  async getAll(filter: StockMovementFilter = {}): Promise<StockMovementWithProduct[]> {
    const readLocal = async () => {
      const cached = await OfflineStore.getCachedStockMovements();
      return applyMovementFilter(cached, filter);
    };

    if (!NetworkMonitor.isOnline()) {
      return readLocal();
    }

    try {
      let query = supabase
        .from('stock_movements')
        .select('*, product:products(id, name, barcode, unit, category, selling_price, cost_price)')
        .order('created_at', { ascending: false });

      if (filter.productId) {
        query = query.eq('product_id', filter.productId);
      }
      if (filter.direction === 'in') {
        query = query.gt('quantity', 0);
      } else if (filter.direction === 'out') {
        query = query.lt('quantity', 0);
      }
      if (filter.movementType && filter.movementType !== 'all') {
        query = query.eq('movement_type', filter.movementType);
      }

      const startStr = getPeriodStartIso(filter.datePeriod);
      if (startStr) {
        query = query.gte('created_at', startStr);
      }

      const { data, error } = await query;
      if (error) throw error;
      NetworkMonitor.reportNetworkSuccess();

      const rawList = (data || []) as any[];
      const results: StockMovementWithProduct[] = rawList.map((item) => ({
        ...item,
        product: Array.isArray(item.product) ? item.product[0] || null : item.product || null,
      }));

      const isUnfiltered =
        !filter.productId &&
        (!filter.direction || filter.direction === 'all') &&
        (!filter.movementType || filter.movementType === 'all') &&
        (!filter.datePeriod || filter.datePeriod === 'all') &&
        !filter.search?.trim();

      if (isUnfiltered) {
        await OfflineStore.setCachedStockMovements(results);
      }

      if (filter.search && filter.search.trim()) {
        const q = filter.search.trim().toLowerCase();
        return results.filter((m) => {
          const pName = m.product?.name?.toLowerCase() || '';
          const barcode = m.product?.barcode?.toLowerCase() || '';
          const reason = m.reason?.toLowerCase() || '';
          const refId = String(m.reference_id || '').toLowerCase();
          return (
            pName.includes(q) || barcode.includes(q) || reason.includes(q) || refId.includes(q)
          );
        });
      }

      return results;
    } catch (err) {
      if (isNetworkError(err)) {
        NetworkMonitor.reportNetworkFailure();
        return readLocal();
      }
      console.error('[Supabase] Error loading stock movements:', err);
      throw err;
    }
  },

  computeStats(movements: StockMovementWithProduct[]): StockMovementStats {
    let totalInCount = 0;
    let totalInUnits = 0;
    let totalOutCount = 0;
    let totalOutUnits = 0;

    for (const m of movements) {
      const qty = Number(m.quantity) || 0;
      if (qty > 0) {
        totalInCount++;
        totalInUnits += qty;
      } else if (qty < 0) {
        totalOutCount++;
        totalOutUnits += Math.abs(qty);
      }
    }

    return {
      totalCount: movements.length,
      totalInCount,
      totalInUnits,
      totalOutCount,
      totalOutUnits,
      netUnits: totalInUnits - totalOutUnits,
    };
  },
};

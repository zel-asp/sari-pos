import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { type Product } from '@/types/database';
import { formatPHP } from '@/utils/currency';
import { StockStatusBadge } from '@/components/ui/badge';
import { DS } from '@/constants/design-system';

export interface ProductCardProps {
  product: Product;
  onPress?: () => void;
  onRestockPress?: () => void;
  showCostPrice?: boolean;
}

export function ProductCard({
  product,
  onPress,
  showCostPrice = true,
}: ProductCardProps) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && { backgroundColor: DS.colors.bg },
      ]}
    >
      <View style={styles.left}>
        <Text style={styles.productName} numberOfLines={1}>
          {product.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {product.category}
          {showCostPrice ? ` · Cost ${formatPHP(product.cost_price)}` : ''}
        </Text>
      </View>

      <View style={styles.right}>
        <Text style={styles.sellingPrice}>{formatPHP(product.selling_price)}</Text>
        <StockStatusBadge
          stock={product.stock_quantity}
          minStock={product.minimum_stock}
          unit={product.unit}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: DS.colors.surface,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: DS.colors.border,
  },
  left: {
    flex: 1,
    marginRight: 12,
  },
  productName: {
    fontSize: 15,
    fontWeight: '600',
    color: DS.colors.ink,
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  meta: {
    fontSize: 12,
    color: DS.colors.inkMuted,
    fontWeight: '500',
  },
  right: {
    alignItems: 'flex-end',
    gap: 5,
  },
  sellingPrice: {
    fontSize: 15,
    fontWeight: '700',
    color: DS.colors.ink,
    letterSpacing: -0.2,
  },
});

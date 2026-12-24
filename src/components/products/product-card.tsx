import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { StockStatusBadge } from '@/components/ui/badge';
import { type ThemeColors } from '@/constants/design-system';
import { type Product } from '@/types/database';
import { formatPHP } from '@/utils/currency';

export interface ProductCardProps {
  product: Product;
  onPress?: () => void;
  onRestockPress?: () => void;
  showCostPrice?: boolean;
  indexNumber?: number;
  variant?: 'list' | 'card';
}

export function ProductCard({
  product,
  onPress,
  showCostPrice = true,
  indexNumber,
  variant = 'list',
}: ProductCardProps) {
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (variant === 'card') {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.gridCard,
          pressed && { opacity: 0.82 },
        ]}
      >
        <View style={styles.gridTopRow}>
          {indexNumber !== undefined ? (
            <View style={styles.numberBadge}>
              <Text style={styles.numberText}>{indexNumber}</Text>
            </View>
          ) : (
            <View />
          )}
          <StockStatusBadge
            stock={product.stock_quantity}
            minStock={product.minimum_stock}
            unit={product.unit}
          />
        </View>

        <Text style={styles.gridName} numberOfLines={2}>
          {product.name}
        </Text>
        <Text style={styles.gridMeta} numberOfLines={1}>
          {product.category}
        </Text>
        {showCostPrice ? (
          <Text style={styles.gridCost} numberOfLines={1}>
            Cost {formatPHP(product.cost_price)}
          </Text>
        ) : null}

        <View style={styles.gridFooter}>
          <Text style={styles.gridPrice}>{formatPHP(product.selling_price)}</Text>
          <Text style={styles.gridUnit}>/{product.unit}</Text>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && { backgroundColor: colors.surfaceSubtle },
      ]}
    >
      {indexNumber !== undefined ? (
        <View style={[styles.numberBadge, { marginRight: 11 }]}>
          <Text style={styles.numberText}>{indexNumber}</Text>
        </View>
      ) : null}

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

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: 14,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: colors.border,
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
    left: {
      flex: 1,
      marginRight: 12,
      minWidth: 0,
    },
    productName: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.ink,
      letterSpacing: -0.2,
      marginBottom: 3,
    },
    meta: {
      fontSize: 12,
      color: colors.inkMuted,
      fontWeight: '500',
    },
    right: {
      alignItems: 'flex-end',
      gap: 5,
    },
    sellingPrice: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
      letterSpacing: -0.2,
    },

    // Card (Grid) variant
    gridCard: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 13,
      borderWidth: 1,
      borderColor: colors.border,
      justifyContent: 'space-between',
      minHeight: 152,
    },
    gridTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
      marginBottom: 10,
    },
    gridName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.ink,
      letterSpacing: -0.2,
      lineHeight: 19,
      marginBottom: 4,
    },
    gridMeta: {
      fontSize: 11,
      color: colors.inkMuted,
      fontWeight: '500',
    },
    gridCost: {
      fontSize: 11,
      color: colors.inkSecondary,
      fontWeight: '500',
      marginTop: 2,
    },
    gridFooter: {
      flexDirection: 'row',
      alignItems: 'baseline',
      marginTop: 10,
      paddingTop: 9,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    gridPrice: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.3,
    },
    gridUnit: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.inkMuted,
      marginLeft: 2,
    },
  });

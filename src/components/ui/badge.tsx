import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { DS } from '@/constants/design-system';

export interface BadgeProps {
  label: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'default';
  size?: 'sm' | 'md';
}

export function Badge({ label, variant = 'default', size = 'md' }: BadgeProps) {
  const palette =
    variant === 'success'
      ? { bg: DS.colors.primarySoft, text: DS.colors.primaryDark, dot: DS.colors.primary }
      : variant === 'warning'
        ? { bg: DS.colors.warningSoft, text: DS.colors.warningDark, dot: DS.colors.warning }
        : variant === 'danger'
          ? { bg: DS.colors.dangerSoft, text: DS.colors.danger, dot: DS.colors.danger }
          : variant === 'info'
            ? { bg: DS.colors.infoSoft, text: DS.colors.info, dot: DS.colors.info }
            : { bg: DS.colors.surfaceSubtle, text: DS.colors.inkSecondary, dot: DS.colors.inkMuted };

  return (
    <View
      style={[
        styles.badge,
        size === 'sm' ? styles.sizeSm : styles.sizeMd,
        { backgroundColor: palette.bg },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: palette.dot }]} />
      <Text style={[styles.label, size === 'sm' && styles.labelSm, { color: palette.text }]}>
        {label}
      </Text>
    </View>
  );
}

export function StockStatusBadge({
  stock,
  minStock,
  unit,
}: {
  stock: number;
  minStock: number;
  unit?: string;
}) {
  if (stock <= 0) {
    return <Badge label="Out" variant="danger" size="sm" />;
  }
  if (stock <= minStock) {
    return <Badge label={`Low · ${stock}`} variant="warning" size="sm" />;
  }
  return <Badge label={`${stock}${unit ? ` ${unit}` : ''}`} variant="default" size="sm" />;
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: DS.radius.full,
    alignSelf: 'flex-start',
  },
  sizeSm: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sizeMd: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  labelSm: {
    fontSize: 11,
  },
});

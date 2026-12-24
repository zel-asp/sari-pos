import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS } from '@/constants/design-system';

export interface BadgeProps {
  label: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'default';
  size?: 'sm' | 'md';
}

export function Badge({ label, variant = 'default', size = 'md' }: BadgeProps) {
  const { colors } = useAppSettings();

  const palette =
    variant === 'success'
      ? { bg: colors.successSoft, text: colors.success }
      : variant === 'warning'
        ? { bg: colors.warningSoft, text: colors.warningDark }
        : variant === 'danger'
          ? { bg: colors.dangerSoft, text: colors.danger }
          : variant === 'info'
            ? { bg: colors.primarySoft, text: colors.primary }
            : { bg: colors.surfaceSubtle, text: colors.inkSecondary };

  return (
    <View
      style={[
        styles.badge,
        size === 'sm' ? styles.sizeSm : styles.sizeMd,
        { backgroundColor: palette.bg },
      ]}
    >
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
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  labelSm: {
    fontSize: 11,
  },
});

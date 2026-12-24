import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useAppSettings } from '@/components/settings/app-settings-provider';

interface PaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  itemName?: string;
}

export function Pagination({
  currentPage,
  totalItems,
  pageSize = 15,
  onPageChange,
  itemName = 'items',
}: PaginationProps) {
  const { colors } = useAppSettings();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  if (totalItems === 0 || totalPages <= 1) return null;

  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else if (currentPage <= 3) {
      pages.push(1, 2, 3, 4, '...', totalPages);
    } else if (currentPage >= totalPages - 2) {
      pages.push(1, '...', totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
    }
    return pages;
  };

  return (
    <View style={[styles.container, { borderTopColor: colors.divider }]}>
      <Text style={[styles.infoText, { color: colors.inkMuted }]}>
        {startItem}–{endItem} of {totalItems} {itemName}
      </Text>

      <View style={styles.controlsRow}>
        <Pressable
          onPress={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
          style={({ pressed }) => [
            styles.navBtn,
            { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            currentPage === 1 && styles.disabled,
            pressed && { opacity: 0.7 },
          ]}
        >
          <FontAwesome5
            name="chevron-left"
            size={10}
            color={currentPage === 1 ? colors.inkMuted : colors.ink}
          />
        </Pressable>

        <View style={styles.pagesList}>
          {getPageNumbers().map((p, idx) =>
            p === '...' ? (
              <Text key={`dots-${idx}`} style={[styles.ellipsis, { color: colors.inkMuted }]}>
                …
              </Text>
            ) : (
              <Pressable
                key={`page-${p}`}
                onPress={() => onPageChange(Number(p))}
                style={({ pressed }) => [
                  styles.pageBtn,
                  {
                    backgroundColor:
                      currentPage === p ? colors.primary : colors.surfaceSubtle,
                    borderColor:
                      currentPage === p ? colors.primary : colors.border,
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Text
                  style={[
                    styles.pageText,
                    { color: currentPage === p ? '#FFFFFF' : colors.inkSecondary },
                    currentPage === p && styles.pageTextActive,
                  ]}
                >
                  {p}
                </Text>
              </Pressable>
            ),
          )}
        </View>

        <Pressable
          onPress={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage === totalPages}
          style={({ pressed }) => [
            styles.navBtn,
            { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            currentPage === totalPages && styles.disabled,
            pressed && { opacity: 0.7 },
          ]}
        >
          <FontAwesome5
            name="chevron-right"
            size={10}
            color={currentPage === totalPages ? colors.inkMuted : colors.ink}
          />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    marginTop: 10,
    borderTopWidth: 1,
    gap: 10,
  },
  infoText: {
    fontSize: 12,
    fontWeight: '500',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  pagesList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageBtn: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: 6,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pageTextActive: {
    fontWeight: '700',
  },
  ellipsis: {
    fontSize: 12,
    paddingHorizontal: 2,
  },
});

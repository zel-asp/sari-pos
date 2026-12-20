import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { DS } from '@/constants/design-system';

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
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  if (totalItems <= pageSize) {
    return null;
  }

  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else if (currentPage <= 3) {
      pages.push(1, 2, 3, '...', totalPages);
    } else if (currentPage >= totalPages - 2) {
      pages.push(1, '...', totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
    }
    return pages;
  };

  return (
    <View style={styles.container}>
      <Pressable
        onPress={() => onPageChange(currentPage - 1)}
        disabled={currentPage <= 1}
        style={({ pressed }) => [
          styles.navButton,
          currentPage <= 1 && styles.navButtonDisabled,
          pressed && currentPage > 1 && { opacity: 0.7 },
        ]}
      >
        <FontAwesome5
          name="chevron-left"
          size={10}
          color={currentPage <= 1 ? DS.colors.inkMuted : DS.colors.ink}
        />
        <Text
          style={[
            styles.navButtonText,
            currentPage <= 1 && styles.navButtonTextDisabled,
          ]}
        >
          Prev
        </Text>
      </Pressable>

      <View style={styles.pagesList}>
        {getPageNumbers().map((p, idx) => {
          if (typeof p === 'string') {
            return (
              <Text key={`ellipsis-${idx}`} style={styles.ellipsisText}>
                …
              </Text>
            );
          }

          const isActive = p === currentPage;
          return (
            <Pressable
              key={`page-${p}`}
              onPress={() => onPageChange(p)}
              style={({ pressed }) => [
                styles.pageNumberBtn,
                isActive && styles.pageNumberBtnActive,
                pressed && { opacity: 0.75 },
              ]}
            >
              <Text
                style={[
                  styles.pageNumberText,
                  isActive && styles.pageNumberTextActive,
                ]}
              >
                {p}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        onPress={() => onPageChange(currentPage + 1)}
        disabled={currentPage >= totalPages}
        style={({ pressed }) => [
          styles.navButton,
          currentPage >= totalPages && styles.navButtonDisabled,
          pressed && currentPage < totalPages && { opacity: 0.7 },
        ]}
      >
        <Text
          style={[
            styles.navButtonText,
            currentPage >= totalPages && styles.navButtonTextDisabled,
          ]}
        >
          Next
        </Text>
        <FontAwesome5
          name="chevron-right"
          size={10}
          color={currentPage >= totalPages ? DS.colors.inkMuted : DS.colors.ink}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8,
    marginTop: 4,
    marginBottom: 8,
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: DS.colors.surface,
    borderWidth: 1,
    borderColor: DS.colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  navButtonDisabled: {
    opacity: 0.5,
  },
  navButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: DS.colors.ink,
  },
  navButtonTextDisabled: {
    color: DS.colors.inkMuted,
  },
  pagesList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageNumberBtn: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageNumberBtnActive: {
    backgroundColor: DS.colors.activeSurface,
    borderWidth: 1,
    borderColor: DS.colors.activeBorder,
  },
  pageNumberText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  pageNumberTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  ellipsisText: {
    fontSize: 12,
    color: DS.colors.inkMuted,
    paddingHorizontal: 2,
  },
});

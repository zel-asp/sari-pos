import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { AppButton } from '@/components/ui/app-button';
import { DS } from '@/constants/design-system';

export interface FilterChipOption<T extends string> {
  value: T;
  label: string;
  dotColor?: string | null;
}

export interface FilterModalSection {
  title: string;
  options: FilterChipOption<string>[];
  value: string;
  onChange: (value: string) => void;
  defaultValue?: string;
}

interface FilterChipsProps<T extends string> {
  options: FilterChipOption<T>[];
  value: T;
  onChange: (next: T) => void;
  maxVisible?: number;
  modalTitle?: string;
  primarySectionTitle?: string;
  extraSections?: FilterModalSection[];
  moreLabel?: string;
  onReset?: () => void;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
}

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  maxVisible = 3,
  modalTitle = 'More Filters',
  primarySectionTitle,
  extraSections,
  moreLabel = 'More',
  onReset,
  loading = false,
  style,
  leading,
  trailing,
}: FilterChipsProps<T>) {
  const [moreOpen, setMoreOpen] = useState(false);

  const visibleOptions = useMemo(() => options.slice(0, maxVisible), [options, maxVisible]);
  const hiddenOptions = useMemo(() => options.slice(maxVisible), [options, maxVisible]);
  const activeHiddenOption = useMemo(
    () => hiddenOptions.find((opt) => opt.value === value) ?? null,
    [hiddenOptions, value],
  );

  const hasExtraSections = Boolean(extraSections && extraSections.length > 0);
  const hasPrimaryOverflow = hiddenOptions.length > 0;
  const showMoreButton = hasPrimaryOverflow || hasExtraSections;

  const activeExtraCount = useMemo(() => {
    let count = activeHiddenOption ? 1 : 0;
    if (extraSections) {
      for (const section of extraSections) {
        const defaultVal = section.defaultValue ?? section.options[0]?.value;
        if (defaultVal !== undefined && section.value !== defaultVal) {
          count += 1;
        }
      }
    }
    return count;
  }, [activeHiddenOption, extraSections]);

  return (
    <View style={[styles.wrapper, style]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowContent}
      >
        {leading}

        {visibleOptions.map((opt) => {
          const active = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.chipPressed,
              ]}
            >
              {opt.dotColor && !active ? (
                <View style={[styles.dot, { backgroundColor: opt.dotColor }]} />
              ) : null}
              <Text
                style={[styles.chipText, active && styles.chipTextActive]}
                numberOfLines={1}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}

        {showMoreButton ? (
          <Pressable
            onPress={() => setMoreOpen(true)}
            style={({ pressed }) => [
              styles.chip,
              styles.moreChip,
              activeExtraCount > 0 && styles.chipActive,
              pressed && styles.chipPressed,
            ]}
            accessibilityLabel={modalTitle}
          >
            <FontAwesome5
              name="sliders-h"
              size={11}
              color={activeExtraCount > 0 ? DS.colors.ink : DS.colors.inkSecondary}
              style={{ marginRight: 6 }}
            />
            <Text
              style={[
                styles.chipText,
                activeExtraCount > 0 && styles.chipTextActive,
              ]}
              numberOfLines={1}
            >
              {moreLabel}
            </Text>
            {activeExtraCount > 0 ? (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{activeExtraCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        {trailing}

        {loading ? (
          <ActivityIndicator
            size="small"
            color={DS.colors.inkSecondary}
            style={styles.spinner}
          />
        ) : null}
      </ScrollView>

      {showMoreButton ? (
        <Modal
          visible={moreOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setMoreOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMoreOpen(false)} />
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{modalTitle}</Text>
                <Pressable onPress={() => setMoreOpen(false)} hitSlop={8}>
                  <FontAwesome name="times" size={16} color={DS.colors.inkMuted} />
                </Pressable>
              </View>

              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                {hasPrimaryOverflow ? (
                  <View style={styles.modalSection}>
                    <Text style={styles.sectionTitle}>
                      {primarySectionTitle || modalTitle}
                    </Text>
                    <View style={styles.modalChipsWrap}>
                      {options.map((opt) => {
                        const active = opt.value === value;
                        return (
                          <Pressable
                            key={opt.value}
                            onPress={() => {
                              onChange(opt.value);
                              if (!hasExtraSections) {
                                setMoreOpen(false);
                              }
                            }}
                            style={({ pressed }) => [
                              styles.modalChip,
                              active && styles.modalChipActive,
                              pressed && styles.chipPressed,
                            ]}
                          >
                            {opt.dotColor ? (
                              <View
                                style={[styles.dot, { backgroundColor: opt.dotColor }]}
                              />
                            ) : null}
                            <Text
                              style={[
                                styles.modalChipText,
                                active && styles.modalChipTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {opt.label}
                            </Text>
                            {active ? (
                              <FontAwesome5
                                name="check"
                                size={10}
                                color={DS.colors.ink}
                                style={{ marginLeft: 5 }}
                              />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {extraSections?.map((section) => (
                  <View key={section.title} style={styles.modalSection}>
                    <Text style={styles.sectionTitle}>{section.title}</Text>
                    <View style={styles.modalChipsWrap}>
                      {section.options.map((opt) => {
                        const active = opt.value === section.value;
                        return (
                          <Pressable
                            key={opt.value}
                            onPress={() => section.onChange(opt.value)}
                            style={({ pressed }) => [
                              styles.modalChip,
                              active && styles.modalChipActive,
                              pressed && styles.chipPressed,
                            ]}
                          >
                            {opt.dotColor ? (
                              <View
                                style={[styles.dot, { backgroundColor: opt.dotColor }]}
                              />
                            ) : null}
                            <Text
                              style={[
                                styles.modalChipText,
                                active && styles.modalChipTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {opt.label}
                            </Text>
                            {active ? (
                              <FontAwesome5
                                name="check"
                                size={10}
                                color={DS.colors.ink}
                                style={{ marginLeft: 5 }}
                              />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
              </ScrollView>

              {hasExtraSections ? (
                <View style={styles.modalFooter}>
                  {onReset && activeExtraCount > 0 ? (
                    <AppButton
                      title="Reset"
                      onPress={() => {
                        onReset();
                        setMoreOpen(false);
                      }}
                      variant="secondary"
                      size="md"
                      style={{ flex: 1 }}
                    />
                  ) : null}
                  <AppButton
                    title="Done"
                    onPress={() => setMoreOpen(false)}
                    variant="primary"
                    size="md"
                    style={{ flex: 1 }}
                  />
                </View>
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 1,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: DS.radius.full,
    backgroundColor: DS.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: DS.colors.border,
  },
  chipActive: {
    backgroundColor: DS.colors.activeSurface,
    borderColor: '#9CA3AF',
  },
  chipPressed: {
    opacity: 0.75,
  },
  moreChip: {
    paddingHorizontal: 12,
  },
  countBadge: {
    marginLeft: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: DS.colors.surface,
    borderWidth: 1,
    borderColor: '#9CA3AF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: DS.colors.ink,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  chipTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  spinner: {
    marginLeft: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '78%',
    backgroundColor: DS.colors.surface,
    borderRadius: 16,
    padding: 20,
    ...DS.floatingShadow,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: DS.colors.ink,
  },
  modalBody: {
    maxHeight: 360,
  },
  modalSection: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: DS.colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  modalChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: DS.radius.full,
    backgroundColor: DS.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: DS.colors.border,
  },
  modalChipActive: {
    backgroundColor: DS.colors.activeSurface,
    borderColor: '#9CA3AF',
  },
  modalChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  modalChipTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: DS.colors.divider,
  },
});

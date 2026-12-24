import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { AppModal } from '@/components/ui/app-modal';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { AppButton } from '@/components/ui/app-button';
import { useAppSettings } from '@/components/settings/app-settings-provider';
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
  const { colors } = useAppSettings();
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
                {
                  backgroundColor: active ? colors.primary : colors.surfaceSubtle,
                  borderColor: active ? colors.primary : colors.border,
                },
                pressed && styles.chipPressed,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: active ? '#FFFFFF' : colors.inkSecondary },
                  active && styles.chipTextActive,
                ]}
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
              {
                backgroundColor:
                  activeExtraCount > 0 ? colors.activeSurface : colors.surfaceSubtle,
                borderColor:
                  activeExtraCount > 0 ? colors.activeBorder : colors.border,
              },
              pressed && styles.chipPressed,
            ]}
            accessibilityLabel={modalTitle}
          >
            <FontAwesome5
              name="sliders-h"
              size={11}
              color={activeExtraCount > 0 ? colors.primary : colors.inkSecondary}
              style={{ marginRight: 6 }}
            />
            <Text
              style={[
                styles.chipText,
                {
                  color: activeExtraCount > 0 ? colors.primary : colors.inkSecondary,
                },
                activeExtraCount > 0 && styles.chipTextActive,
              ]}
              numberOfLines={1}
            >
              {moreLabel}
            </Text>
            {activeExtraCount > 0 ? (
              <View
                style={[
                  styles.countBadge,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text style={styles.countBadgeText}>{activeExtraCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        {trailing}

        {loading ? (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            style={styles.spinner}
          />
        ) : null}
      </ScrollView>

      {showMoreButton ? (
        <AppModal
          visible={moreOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setMoreOpen(false)}
        >
          <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMoreOpen(false)} />
            <View
              style={[
                styles.modalCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.ink }]}>
                  {modalTitle}
                </Text>
                <Pressable onPress={() => setMoreOpen(false)} hitSlop={8}>
                  <FontAwesome name="times" size={16} color={colors.inkMuted} />
                </Pressable>
              </View>

              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                {hasPrimaryOverflow ? (
                  <View style={styles.modalSection}>
                    <Text style={[styles.sectionTitle, { color: colors.inkMuted }]}>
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
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : colors.surfaceSubtle,
                                borderColor: active ? colors.primary : colors.border,
                              },
                              pressed && styles.chipPressed,
                            ]}
                          >
                            <Text
                              style={[
                                styles.modalChipText,
                                { color: active ? '#FFFFFF' : colors.inkSecondary },
                                active && styles.chipTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {opt.label}
                            </Text>
                            {active ? (
                              <FontAwesome5
                                name="check"
                                size={10}
                                color="#FFFFFF"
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
                    <Text style={[styles.sectionTitle, { color: colors.inkMuted }]}>
                      {section.title}
                    </Text>
                    <View style={styles.modalChipsWrap}>
                      {section.options.map((opt) => {
                        const active = opt.value === section.value;
                        return (
                          <Pressable
                            key={opt.value}
                            onPress={() => section.onChange(opt.value)}
                            style={({ pressed }) => [
                              styles.modalChip,
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : colors.surfaceSubtle,
                                borderColor: active ? colors.primary : colors.border,
                              },
                              pressed && styles.chipPressed,
                            ]}
                          >
                            <Text
                              style={[
                                styles.modalChipText,
                                { color: active ? '#FFFFFF' : colors.inkSecondary },
                                active && styles.chipTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {opt.label}
                            </Text>
                            {active ? (
                              <FontAwesome5
                                name="check"
                                size={10}
                                color="#FFFFFF"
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
                <View style={[styles.modalFooter, { borderTopColor: colors.divider }]}>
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
        </AppModal>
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
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: DS.radius.full,
    borderWidth: 1,
  },
  chipPressed: {
    opacity: 0.8,
  },
  moreChip: {
    paddingHorizontal: 13,
  },
  countBadge: {
    marginLeft: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    fontWeight: '700',
  },
  spinner: {
    marginLeft: 2,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '78%',
    borderRadius: 20,
    borderWidth: 1,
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
  },
  modalBody: {
    maxHeight: 360,
  },
  modalSection: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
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
    borderWidth: 1,
  },
  modalChipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});

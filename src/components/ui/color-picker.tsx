import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { type ThemeColors } from '@/constants/design-system';

export const SOLID_CARD_COLORS: { hex: string; label: string }[] = [
  { hex: '#FFFFFF', label: 'White' },
  { hex: '#E5E7EB', label: 'Light Gray' },
  { hex: '#10B981', label: 'Emerald' },
  { hex: '#2563EB', label: 'Blue' },
  { hex: '#7C3AED', label: 'Purple' },
  { hex: '#E11D48', label: 'Rose' },
  { hex: '#F59E0B', label: 'Amber' },
  { hex: '#0891B2', label: 'Teal' },
  { hex: '#EA580C', label: 'Orange' },
  { hex: '#475569', label: 'Slate' },
];

const HUE_STOPS = [
  0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340,
];

const SHADE_STOPS = [
  { s: 90, l: 78 },
  { s: 85, l: 65 },
  { s: 80, l: 52 },
  { s: 78, l: 44 },
  { s: 75, l: 36 },
  { s: 70, l: 28 },
  { s: 65, l: 20 },
];

function isValidHex(hex: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(hex.trim());
}

export function isColorDark(hex: string): boolean {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.58;
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function hexToHue(hex: string): number {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return 160;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 160;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

interface WalletColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
}

export function WalletColorPicker({ value, onChange }: WalletColorPickerProps) {
  const { colors } = useAppSettings();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const normalizedValue = (value || '#FFFFFF').toUpperCase();
  const [selectedHue, setSelectedHue] = useState<number>(() => hexToHue(normalizedValue));
  const [prevValue, setPrevValue] = useState<string>(normalizedValue);
  const [hexInput, setHexInput] = useState<string>(normalizedValue);

  if (normalizedValue !== prevValue) {
    setPrevValue(normalizedValue);
    if (isValidHex(normalizedValue)) {
      setHexInput(normalizedValue);
      setSelectedHue(hexToHue(normalizedValue));
    }
  }

  const shades = useMemo(
    () => SHADE_STOPS.map((stop) => hslToHex(selectedHue, stop.s, stop.l)),
    [selectedHue],
  );

  const handleHexChange = (text: string) => {
    const cleaned = text.startsWith('#') ? text : `#${text}`;
    const trimmed = cleaned.toUpperCase().slice(0, 7);
    setHexInput(trimmed);
    if (isValidHex(trimmed)) {
      setSelectedHue(hexToHue(trimmed));
      onChange(trimmed);
    }
  };

  return (
    <View style={styles.container}>
      {/* Solid Presets */}
      <View style={styles.presetsRow}>
        {SOLID_CARD_COLORS.map((preset) => {
          const selected = normalizedValue === preset.hex.toUpperCase();
          const dark = isColorDark(preset.hex);
          return (
            <Pressable
              key={preset.hex}
              onPress={() => {
                setSelectedHue(hexToHue(preset.hex));
                setHexInput(preset.hex.toUpperCase());
                onChange(preset.hex.toUpperCase());
              }}
              style={[
                styles.presetSwatch,
                { backgroundColor: preset.hex },
                preset.hex.toUpperCase() === '#FFFFFF' && styles.whiteSwatchBorder,
                selected && styles.presetSwatchSelected,
              ]}
              accessibilityLabel={preset.label}
            >
              {selected ? (
                <FontAwesome5 name="check" size={11} color={dark ? '#FFFFFF' : '#141414'} />
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {/* Custom Solid Color Picker */}
      <View style={styles.customBox}>
        <Text style={styles.subLabel}>Hue</Text>
        <View style={styles.hueBar}>
          {HUE_STOPS.map((hue) => {
            const hueHex = hslToHex(hue, 82, 50);
            const active = Math.abs(selectedHue - hue) < 12;
            return (
              <Pressable
                key={hue}
                onPress={() => {
                  setSelectedHue(hue);
                  setHexInput(hueHex);
                  onChange(hueHex);
                }}
                style={[
                  styles.hueSegment,
                  { backgroundColor: hueHex },
                  active && styles.hueSegmentActive,
                ]}
              />
            );
          })}
        </View>

        <Text style={styles.subLabel}>Shade</Text>
        <View style={styles.shadeBar}>
          {shades.map((shadeHex) => {
            const active = normalizedValue === shadeHex;
            return (
              <Pressable
                key={shadeHex}
                onPress={() => {
                  setHexInput(shadeHex);
                  onChange(shadeHex);
                }}
                style={[
                  styles.shadeSegment,
                  { backgroundColor: shadeHex },
                  active && styles.shadeSegmentActive,
                ]}
              >
                {active ? (
                  <FontAwesome5
                    name="check"
                    size={9}
                    color={isColorDark(shadeHex) ? '#FFFFFF' : '#141414'}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View style={styles.hexRow}>
          <View
            style={[
              styles.hexPreview,
              {
                backgroundColor: isValidHex(normalizedValue) ? normalizedValue : '#FFFFFF',
              },
            ]}
          />
          <TextInput
            value={hexInput}
            onChangeText={handleHexChange}
            placeholder="#10B981"
            placeholderTextColor={colors.inkMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={7}
            style={styles.hexInput}
          />
          <Text style={styles.hexHint}>Custom Hex</Text>
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      marginBottom: 14,
    },
    presetsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginBottom: 12,
    },
    presetSwatch: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    whiteSwatchBorder: {
      borderColor: colors.borderStrong,
    },
    presetSwatchSelected: {
      borderWidth: 2,
      borderColor: colors.ink,
      transform: [{ scale: 1.08 }],
    },
    customBox: {
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 12,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    subLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.inkSecondary,
      marginBottom: 6,
    },
    hueBar: {
      flexDirection: 'row',
      height: 26,
      borderRadius: 8,
      overflow: 'hidden',
      marginBottom: 10,
    },
    hueSegment: {
      flex: 1,
      height: '100%',
    },
    hueSegmentActive: {
      borderWidth: 2,
      borderColor: '#FFFFFF',
    },
    shadeBar: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: 10,
    },
    shadeSegment: {
      flex: 1,
      height: 28,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    shadeSegmentActive: {
      borderWidth: 2,
      borderColor: colors.ink,
    },
    hexRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    hexPreview: {
      width: 30,
      height: 30,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    hexInput: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      fontSize: 13,
      fontWeight: '600',
      color: colors.ink,
    },
    hexHint: {
      fontSize: 11,
      color: colors.inkMuted,
      fontWeight: '500',
    },
  });

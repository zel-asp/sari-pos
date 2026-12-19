import React from 'react';
import {
  Pressable,
  Text,
  ActivityIndicator,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
  type TextStyle,
} from 'react-native';
import { DS } from '@/constants/design-system';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'warning' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface AppButtonProps {
  onPress: () => void | Promise<void>;
  title: string;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export function AppButton({
  onPress,
  title,
  loading = false,
  loadingText,
  disabled = false,
  variant = 'primary',
  size = 'md',
  icon,
  style,
  textStyle,
}: AppButtonProps) {
  const isDisabled = disabled || loading;

  const getVariantStyle = () => {
    switch (variant) {
      case 'secondary':
        return styles.secondaryBtn;
      case 'danger':
        return styles.dangerBtn;
      case 'warning':
        return styles.warningBtn;
      case 'outline':
        return styles.outlineBtn;
      case 'primary':
      default:
        return styles.primaryBtn;
    }
  };

  const getSizeStyle = () => {
    switch (size) {
      case 'sm':
        return styles.sizeSm;
      case 'lg':
        return styles.sizeLg;
      case 'md':
      default:
        return styles.sizeMd;
    }
  };

  const getTextColor = () => {
    if (variant === 'outline' || variant === 'secondary') return DS.colors.ink;
    if (variant === 'warning') return DS.colors.warningDark;
    return '#FFFFFF';
  };

  const getSpinnerColor = () => getTextColor();

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.baseBtn,
        getVariantStyle(),
        getSizeStyle(),
        isDisabled && styles.disabledBtn,
        pressed && !isDisabled && styles.pressedBtn,
        style,
      ]}
    >
      {loading ? (
        <View style={styles.contentRow}>
          <ActivityIndicator
            size="small"
            color={getSpinnerColor()}
            style={{ marginRight: 8 }}
          />
          <Text
            style={[
              styles.btnText,
              { color: getTextColor() },
              size === 'sm' && styles.textSm,
              size === 'lg' && styles.textLg,
              textStyle,
            ]}
          >
            {loadingText || title}
          </Text>
        </View>
      ) : (
        <View style={styles.contentRow}>
          {icon && <View style={styles.iconBox}>{icon}</View>}
          <Text
            style={[
              styles.btnText,
              { color: getTextColor() },
              size === 'sm' && styles.textSm,
              size === 'lg' && styles.textLg,
              textStyle,
            ]}
          >
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  baseBtn: {
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBox: {
    marginRight: 8,
  },
  primaryBtn: {
    backgroundColor: DS.colors.primary,
  },
  secondaryBtn: {
    backgroundColor: DS.colors.surfaceSubtle,
  },
  dangerBtn: {
    backgroundColor: DS.colors.danger,
  },
  warningBtn: {
    backgroundColor: DS.colors.warningSoft,
  },
  outlineBtn: {
    backgroundColor: DS.colors.surface,
    borderWidth: 1,
    borderColor: DS.colors.border,
  },
  sizeSm: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  sizeMd: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  sizeLg: {
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 12,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  textSm: {
    fontSize: 12,
    fontWeight: '600',
  },
  textLg: {
    fontSize: 15,
    fontWeight: '600',
  },
  disabledBtn: {
    opacity: 0.5,
  },
  pressedBtn: {
    opacity: 0.85,
  },
});

import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useAppSettings } from '@/components/settings/app-settings-provider';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'warning' | 'outline' | 'dark';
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
  const { colors } = useAppSettings();
  const isDisabled = disabled || loading;

  const getVariantStyle = (): ViewStyle => {
    switch (variant) {
      case 'secondary':
        return {
          backgroundColor: colors.surfaceSubtle,
          borderWidth: 1,
          borderColor: colors.border,
        };
      case 'danger':
        return { backgroundColor: colors.danger };
      case 'warning':
        return {
          backgroundColor: colors.warningSoft,
          borderWidth: 1,
          borderColor: '#FDE68A',
        };
      case 'outline':
        return {
          backgroundColor: 'transparent',
          borderWidth: 1,
          borderColor: colors.borderStrong,
        };
      case 'dark':
        return {
          backgroundColor: colors.navy,
        };
      case 'primary':
      default:
        return { backgroundColor: colors.primary };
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
    if (variant === 'outline' || variant === 'secondary') return colors.ink;
    if (variant === 'warning') return colors.warningDark;
    return '#FFFFFF';
  };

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
            color={getTextColor()}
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
          {icon ? <View style={styles.iconBox}>{icon}</View> : null}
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
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBox: {
    marginRight: 8,
  },
  sizeSm: {
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  sizeMd: {
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  sizeLg: {
    paddingVertical: 14,
    paddingHorizontal: 22,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  textSm: {
    fontSize: 12,
  },
  textLg: {
    fontSize: 15,
  },
  disabledBtn: {
    opacity: 0.5,
  },
  pressedBtn: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
});

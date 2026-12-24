import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useAppSettings } from '@/components/settings/app-settings-provider';

interface AnimatedProgressBarProps {
  progress: number; // 0 to 100
  label?: string;
  sublabel?: string;
  showPercent?: boolean;
  height?: number;
  trackColor?: string;
  fillColor?: string;
  style?: StyleProp<ViewStyle>;
}

export function AnimatedProgressBar({
  progress,
  label,
  sublabel,
  showPercent = true,
  height = 10,
  trackColor,
  fillColor,
  style,
}: AnimatedProgressBarProps) {
  const { colors } = useAppSettings();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));
  const [animValue] = useState(() => new Animated.Value(clamped));

  useEffect(() => {
    Animated.timing(animValue, {
      toValue: clamped,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, animValue]);

  const widthInterpolate = animValue.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const resolvedTrack = trackColor || colors.surfaceSubtle;
  const resolvedFill = fillColor || colors.primary;

  return (
    <View style={[styles.wrapper, style]}>
      {label || showPercent ? (
        <View style={styles.headerRow}>
          {label ? (
            <Text style={[styles.label, { color: colors.ink }]} numberOfLines={1}>
              {label}
            </Text>
          ) : (
            <View />
          )}
          {showPercent ? (
            <Text style={[styles.percent, { color: resolvedFill }]}>
              {Math.round(clamped)}%
            </Text>
          ) : null}
        </View>
      ) : null}

      <View
        style={[
          styles.track,
          {
            height,
            borderRadius: height / 2,
            backgroundColor: resolvedTrack,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.fill,
            {
              width: widthInterpolate,
              height,
              borderRadius: height / 2,
              backgroundColor: resolvedFill,
            },
          ]}
        />
      </View>

      {sublabel ? (
        <Text style={[styles.sublabel, { color: colors.inkMuted }]} numberOfLines={2}>
          {sublabel}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  percent: {
    fontSize: 13,
    fontWeight: '700',
  },
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    minWidth: 0,
  },
  sublabel: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 7,
    lineHeight: 16,
  },
});

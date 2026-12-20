import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type CornerRibbonVariant = 'new' | 'restock';

interface CornerRibbonProps {
  variant: CornerRibbonVariant;
  borderTopLeftRadius?: number;
}

export function CornerRibbon({
  variant,
  borderTopLeftRadius = 14,
}: CornerRibbonProps) {
  const isRestock = variant === 'restock';

  return (
    <View
      pointerEvents="none"
      style={[styles.clipBox, { borderTopLeftRadius }]}
    >
      <View
        style={[
          styles.ribbon,
          isRestock ? styles.ribbonRestock : styles.ribbonNew,
        ]}
      >
        <Text style={styles.ribbonText} numberOfLines={1}>
          {isRestock ? 'RESTOCK' : 'NEW'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  clipBox: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 88,
    height: 88,
    overflow: 'hidden',
    zIndex: 10,
  },
  ribbon: {
    position: 'absolute',
    top: 15,
    left: -28,
    width: 112,
    paddingVertical: 4,
    transform: [{ rotate: '-45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.16,
    shadowRadius: 2,
    elevation: 2,
  },
  ribbonNew: {
    backgroundColor: '#059669',
  },
  ribbonRestock: {
    backgroundColor: '#2563EB',
  },
  ribbonText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.7,
  },
});

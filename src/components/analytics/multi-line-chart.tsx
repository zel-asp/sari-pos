import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { FontAwesome } from '@expo/vector-icons';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS } from '@/constants/design-system';
import { formatPHP } from '@/utils/currency';
import { type ChartDataPoint } from '@/database/repositories/analytics-repository';

interface MultiLineChartProps {
  data: ChartDataPoint[];
  height?: number;
}

export function MultiLineChart({ data, height = 240 }: MultiLineChartProps) {
  const { colors } = useAppSettings();
  const { width: windowWidth } = useWindowDimensions();
  const availableWidth =
    windowWidth >= 768
      ? windowWidth - DS.layout.sidebarWidth - 64
      : windowWidth - 64;
  const chartWidth = Math.max(260, Math.min(availableWidth, 860));

  const [visibleLines, setVisibleLines] = useState({
    inflows: true,
    capital: true,
    losses: true,
  });
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <View
        style={[
          styles.emptyContainer,
          { height, backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
          No data for this period.
        </Text>
      </View>
    );
  }

  const paddingLeft = 50;
  const paddingRight = 18;
  const paddingTop = 18;
  const paddingBottom = 34;

  const innerWidth = chartWidth - paddingLeft - paddingRight;
  const innerHeight = height - paddingTop - paddingBottom;

  let maxYCentavos = 5000;
  data.forEach((d) => {
    if (visibleLines.inflows && d.inflowsCentavos > maxYCentavos) maxYCentavos = d.inflowsCentavos;
    if (visibleLines.capital && d.capitalCentavos > maxYCentavos) maxYCentavos = d.capitalCentavos;
    if (visibleLines.losses && d.lossesCentavos > maxYCentavos) maxYCentavos = d.lossesCentavos;
  });

  const scaleMax = Math.ceil(maxYCentavos / 1000) * 1000;

  const getX = (index: number) => {
    if (data.length <= 1) return paddingLeft + innerWidth / 2;
    return paddingLeft + (index / (data.length - 1)) * innerWidth;
  };

  const getY = (valCentavos: number) => {
    const ratio = valCentavos / scaleMax;
    return paddingTop + innerHeight - ratio * innerHeight;
  };

  const generatePath = (key: 'inflowsCentavos' | 'capitalCentavos' | 'lossesCentavos') =>
    data
      .map((d, i) => {
        const x = getX(i);
        const y = getY(d[key]);
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

  const generateAreaPath = (key: 'inflowsCentavos') => {
    const linePath = generatePath(key);
    if (!linePath) return '';
    const lastX = getX(data.length - 1).toFixed(1);
    const firstX = getX(0).toFixed(1);
    const bottomY = (paddingTop + innerHeight).toFixed(1);
    return `${linePath} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(scaleMax * t));

  const formatYLabel = (centavos: number) => {
    const pesos = centavos / 100;
    if (pesos >= 1000) return `₱${(pesos / 1000).toFixed(pesos % 1000 === 0 ? 0 : 1)}k`;
    return `₱${Math.round(pesos)}`;
  };

  const toggleLine = (line: 'inflows' | 'capital' | 'losses') => {
    setVisibleLines((prev) => ({ ...prev, [line]: !prev[line] }));
  };

  const activePoint = selectedIndex !== null ? data[selectedIndex] : null;
  const inflowsColor = colors.primary;
  const capitalColor = '#52525B';
  const lossesColor = colors.danger;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {/* Legend Pills */}
      <View style={styles.legendRow}>
        <Pressable
          onPress={() => toggleLine('inflows')}
          style={[
            styles.legendPill,
            {
              backgroundColor: visibleLines.inflows
                ? colors.primarySoft
                : colors.surfaceSubtle,
              borderColor: visibleLines.inflows ? colors.activeBorder : 'transparent',
            },
          ]}
        >
          <View style={[styles.legendBar, { backgroundColor: inflowsColor }]} />
          <Text
            style={[
              styles.legendText,
              { color: visibleLines.inflows ? colors.primary : colors.inkMuted },
            ]}
          >
            Inflows
          </Text>
        </Pressable>

        <Pressable
          onPress={() => toggleLine('capital')}
          style={[
            styles.legendPill,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: visibleLines.capital ? colors.borderStrong : 'transparent',
            },
          ]}
        >
          <View style={[styles.legendBar, { backgroundColor: capitalColor }]} />
          <Text
            style={[
              styles.legendText,
              { color: visibleLines.capital ? colors.ink : colors.inkMuted },
            ]}
          >
            Restocked
          </Text>
        </Pressable>

        <Pressable
          onPress={() => toggleLine('losses')}
          style={[
            styles.legendPill,
            {
              backgroundColor: visibleLines.losses
                ? colors.dangerSoft
                : colors.surfaceSubtle,
              borderColor: visibleLines.losses ? '#FECACA' : 'transparent',
            },
          ]}
        >
          <View style={[styles.legendBar, { backgroundColor: lossesColor }]} />
          <Text
            style={[
              styles.legendText,
              { color: visibleLines.losses ? colors.danger : colors.inkMuted },
            ]}
          >
            Losses
          </Text>
        </Pressable>
      </View>

      {/* Active Point Charcoal Floating Tooltip */}
      {activePoint ? (
        <View
          style={[
            styles.tooltipBox,
            { backgroundColor: colors.primary },
          ]}
        >
          <View style={styles.tooltipHeaderRow}>
            <Text style={styles.tooltipTitle}>{activePoint.label}</Text>
            <Pressable onPress={() => setSelectedIndex(null)} hitSlop={8}>
              <FontAwesome name="times" size={12} color="#A1A1AA" />
            </Pressable>
          </View>
          <View style={styles.tooltipValuesRow}>
            <View style={styles.tooltipMetric}>
              <Text style={styles.tooltipLabel}>Inflows</Text>
              <Text style={[styles.tooltipVal, { color: '#FFFFFF' }]}>
                {formatPHP(activePoint.inflowsCentavos)}
              </Text>
            </View>
            <View style={styles.tooltipMetric}>
              <Text style={styles.tooltipLabel}>Restocked</Text>
              <Text style={[styles.tooltipVal, { color: '#CBD5E1' }]}>
                {formatPHP(activePoint.capitalCentavos)}
              </Text>
            </View>
            <View style={styles.tooltipMetric}>
              <Text style={styles.tooltipLabel}>Losses</Text>
              <Text style={[styles.tooltipVal, { color: '#FCA5A5' }]}>
                {formatPHP(activePoint.lossesCentavos)}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {/* Chart SVG */}
      <View style={[styles.canvasContainer, { width: chartWidth, height }]}>
        <Svg width={chartWidth} height={height} style={styles.svg}>
          <Defs>
            <LinearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={inflowsColor} stopOpacity="0.26" />
              <Stop offset="1" stopColor={inflowsColor} stopOpacity="0.01" />
            </LinearGradient>
          </Defs>

          {/* Horizontal Grid Lines */}
          {yTicks.map((tick, idx) => {
            const y = getY(tick);
            return (
              <G key={`grid-${idx}`}>
                <Line
                  x1={paddingLeft}
                  y1={y}
                  x2={chartWidth - paddingRight}
                  y2={y}
                  stroke={colors.divider}
                  strokeWidth={1}
                  strokeDasharray={idx === 0 ? '' : '4 4'}
                />
                <SvgText
                  x={paddingLeft - 8}
                  y={y + 4}
                  fontSize={10}
                  fill={colors.inkMuted}
                  textAnchor="end"
                  fontWeight="500"
                >
                  {formatYLabel(tick)}
                </SvgText>
              </G>
            );
          })}

          {/* Selected vertical highlight line */}
          {selectedIndex !== null ? (
            <Line
              x1={getX(selectedIndex)}
              y1={paddingTop}
              x2={getX(selectedIndex)}
              y2={paddingTop + innerHeight}
              stroke={colors.primary}
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
          ) : null}

          {/* Inflows Area Fill */}
          {visibleLines.inflows ? (
            <Path d={generateAreaPath('inflowsCentavos')} fill="url(#blueAreaGrad)" />
          ) : null}

          {/* Lines */}
          {visibleLines.capital ? (
            <Path
              d={generatePath('capitalCentavos')}
              stroke={capitalColor}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {visibleLines.losses ? (
            <Path
              d={generatePath('lossesCentavos')}
              stroke={lossesColor}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {visibleLines.inflows ? (
            <Path
              d={generatePath('inflowsCentavos')}
              stroke={inflowsColor}
              strokeWidth={2.75}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Data Points */}
          {data.map((d, i) => {
            const x = getX(i);
            const isSelected = selectedIndex === i;
            return (
              <G key={`dots-${i}`}>
                {visibleLines.inflows ? (
                  <Circle
                    cx={x}
                    cy={getY(d.inflowsCentavos)}
                    r={isSelected ? 5.5 : 3}
                    fill={inflowsColor}
                    stroke={colors.surface}
                    strokeWidth={2}
                  />
                ) : null}
                {visibleLines.capital ? (
                  <Circle
                    cx={x}
                    cy={getY(d.capitalCentavos)}
                    r={isSelected ? 4.5 : 2.5}
                    fill={capitalColor}
                    stroke={colors.surface}
                    strokeWidth={1.5}
                  />
                ) : null}
                {visibleLines.losses && d.lossesCentavos > 0 ? (
                  <Circle
                    cx={x}
                    cy={getY(d.lossesCentavos)}
                    r={isSelected ? 4.5 : 2.5}
                    fill={lossesColor}
                    stroke={colors.surface}
                    strokeWidth={1.5}
                  />
                ) : null}
              </G>
            );
          })}

          {/* X-Axis Labels */}
          {data.map((d, i) => {
            const step = data.length > 7 ? Math.ceil(data.length / 6) : 1;
            if (i % step !== 0 && i !== data.length - 1) return null;
            return (
              <SvgText
                key={`x-${i}`}
                x={getX(i)}
                y={height - 10}
                fontSize={10}
                fill={selectedIndex === i ? colors.primary : colors.inkMuted}
                textAnchor="middle"
                fontWeight={selectedIndex === i ? '700' : '500'}
              >
                {d.label}
              </SvgText>
            );
          })}
        </Svg>

        {/* Interactive Touch Targets */}
        {data.map((d, i) => {
          const colWidth = innerWidth / Math.max(1, data.length - 1);
          const left =
            data.length <= 1
              ? paddingLeft
              : Math.max(0, getX(i) - colWidth / 2);
          return (
            <Pressable
              key={`touch-${i}`}
              onPress={() => setSelectedIndex((prev) => (prev === i ? null : i))}
              style={[
                styles.touchColumn,
                {
                  left,
                  width: Math.max(24, colWidth),
                  top: 0,
                  height,
                },
              ]}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    ...DS.subtleShadow,
  },
  emptyContainer: {
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '500',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  legendPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: DS.radius.full,
  },
  legendBar: {
    width: 10,
    height: 3,
    borderRadius: 2,
    marginRight: 6,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '600',
  },
  tooltipBox: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  tooltipHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  tooltipTitle: {
    color: '#FAFAFA',
    fontSize: 12,
    fontWeight: '700',
  },
  tooltipValuesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  tooltipMetric: {
    flex: 1,
  },
  tooltipLabel: {
    fontSize: 10,
    fontWeight: '500',
    color: '#A1A1AA',
    marginBottom: 2,
  },
  tooltipVal: {
    fontSize: 12,
    fontWeight: '700',
  },
  canvasContainer: {
    position: 'relative',
    alignSelf: 'center',
  },
  touchColumn: {
    position: 'absolute',
    backgroundColor: 'transparent',
  },
  svg: {
    alignSelf: 'center',
  },
});

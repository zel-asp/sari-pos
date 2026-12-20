import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import Svg, {
  Path,
  Line,
  Circle,
  Text as SvgText,
  Defs,
  LinearGradient,
  Stop,
  G,
} from 'react-native-svg';
import { FontAwesome } from '@expo/vector-icons';
import { DS } from '@/constants/design-system';
import { formatPHP } from '@/utils/currency';
import { type ChartDataPoint } from '@/database/repositories/analytics-repository';

interface MultiLineChartProps {
  data: ChartDataPoint[];
  height?: number;
}

export function MultiLineChart({ data, height = 240 }: MultiLineChartProps) {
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
      <View style={[styles.emptyContainer, { height }]}>
        <Text style={styles.emptyText}>No data for this period.</Text>
      </View>
    );
  }

  const paddingLeft = 52;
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
    const ratio = Math.min(1, Math.max(0, valCentavos / scaleMax));
    return paddingTop + innerHeight - ratio * innerHeight;
  };

  const makeSmoothPath = (values: number[]) => {
    if (values.length === 0) return '';
    const points = values.map((v, i) => ({ x: getX(i), y: getY(v) }));
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i === 0 ? 0 : i - 1];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }
    return d;
  };

  const inflowsPath = makeSmoothPath(data.map((d) => d.inflowsCentavos));
  const capitalPath = makeSmoothPath(data.map((d) => d.capitalCentavos));
  const lossesPath = makeSmoothPath(data.map((d) => d.lossesCentavos));

  const inflowsAreaPath =
    inflowsPath && data.length > 1
      ? `${inflowsPath} L ${getX(data.length - 1)} ${paddingTop + innerHeight} L ${getX(0)} ${
          paddingTop + innerHeight
        } Z`
      : '';

  const gridSteps = [0, 0.33, 0.66, 1];
  const selectedItem =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < data.length
      ? data[selectedIndex]
      : null;

  return (
    <View style={styles.cardWrapper}>
      {/* Minimal Legend Toggles */}
      <View style={styles.legendRow}>
        {(
          [
            { key: 'inflows', label: 'Inflows', color: DS.colors.primary },
            { key: 'capital', label: 'Capital', color: DS.colors.info },
            { key: 'losses', label: 'Losses', color: DS.colors.danger },
          ] as const
        ).map((series) => {
          const active = visibleLines[series.key];
          return (
            <Pressable
              key={series.key}
              onPress={() =>
                setVisibleLines((prev) => ({ ...prev, [series.key]: !prev[series.key] }))
              }
              style={[
                styles.legendPill,
                active && styles.legendPillActive,
                !active && { opacity: 0.45 },
              ]}
            >
              <View style={[styles.legendDot, { backgroundColor: series.color }]} />
              <Text style={[styles.legendText, active && styles.legendTextActive]}>
                {series.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Compact Selected Point Tooltip */}
      {selectedItem && (
        <View style={styles.tooltipBox}>
          <View style={styles.tooltipHeaderRow}>
            <Text style={styles.tooltipTitle}>{selectedItem.fullDate}</Text>
            <Pressable onPress={() => setSelectedIndex(null)} hitSlop={8}>
              <FontAwesome name="times" size={12} color="#9CA3AF" />
            </Pressable>
          </View>
          <View style={styles.tooltipValuesRow}>
            <View style={styles.tooltipMetric}>
              <Text style={styles.tooltipLabel}>Inflows</Text>
              <Text style={[styles.tooltipVal, { color: '#34D399' }]}>
                {formatPHP(selectedItem.inflowsCentavos)}
              </Text>
            </View>
            <View style={styles.tooltipMetric}>
              <Text style={styles.tooltipLabel}>Capital</Text>
              <Text style={[styles.tooltipVal, { color: '#60A5FA' }]}>
                {formatPHP(selectedItem.capitalCentavos)}
              </Text>
            </View>
            <View style={styles.tooltipMetric}>
              <Text style={styles.tooltipLabel}>Losses</Text>
              <Text style={[styles.tooltipVal, { color: '#F87171' }]}>
                {formatPHP(selectedItem.lossesCentavos)}
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* SVG Canvas */}
      <View style={[styles.canvasContainer, { width: chartWidth, height }]}>
        <Svg width={chartWidth} height={height} style={styles.svg}>
          <Defs>
            <LinearGradient id="inflowsGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={DS.colors.primary} stopOpacity="0.14" />
              <Stop offset="1" stopColor={DS.colors.primary} stopOpacity="0.0" />
            </LinearGradient>
          </Defs>

          {gridSteps.map((step, idx) => {
            const y = paddingTop + innerHeight - step * innerHeight;
            const valCentavos = Math.round(step * scaleMax);
            const formatted =
              valCentavos >= 100000
                ? `₱${(valCentavos / 100000).toFixed(0)}k`
                : `₱${Math.round(valCentavos / 100)}`;

            return (
              <G key={`grid-${idx}`}>
                <Line
                  x1={paddingLeft}
                  y1={y}
                  x2={chartWidth - paddingRight}
                  y2={y}
                  stroke={DS.colors.divider}
                  strokeWidth={1}
                />
                <SvgText
                  x={paddingLeft - 8}
                  y={y + 4}
                  fontSize={10}
                  fill={DS.colors.inkMuted}
                  textAnchor="end"
                  fontWeight="500"
                >
                  {formatted}
                </SvgText>
              </G>
            );
          })}

          {visibleLines.inflows && inflowsAreaPath ? (
            <Path d={inflowsAreaPath} fill="url(#inflowsGrad)" />
          ) : null}

          {visibleLines.capital && capitalPath ? (
            <Path
              d={capitalPath}
              fill="none"
              stroke={DS.colors.info}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {visibleLines.losses && lossesPath ? (
            <Path
              d={lossesPath}
              fill="none"
              stroke={DS.colors.danger}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {visibleLines.inflows && inflowsPath ? (
            <Path
              d={inflowsPath}
              fill="none"
              stroke={DS.colors.primary}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {data.map((d, i) => {
            const cx = getX(i);
            const isSelected = selectedIndex === i;

            return (
              <G key={`point-${i}`}>
                {isSelected ? (
                  <Line
                    x1={cx}
                    y1={paddingTop}
                    x2={cx}
                    y2={paddingTop + innerHeight}
                    stroke={DS.colors.borderStrong}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                ) : null}

                {visibleLines.capital ? (
                  <Circle
                    cx={cx}
                    cy={getY(d.capitalCentavos)}
                    r={isSelected ? 5 : 3}
                    fill="#FFFFFF"
                    stroke={DS.colors.info}
                    strokeWidth={2}
                  />
                ) : null}

                {visibleLines.losses ? (
                  <Circle
                    cx={cx}
                    cy={getY(d.lossesCentavos)}
                    r={isSelected ? 5 : 3}
                    fill="#FFFFFF"
                    stroke={DS.colors.danger}
                    strokeWidth={2}
                  />
                ) : null}

                {visibleLines.inflows ? (
                  <Circle
                    cx={cx}
                    cy={getY(d.inflowsCentavos)}
                    r={isSelected ? 5 : 3}
                    fill="#FFFFFF"
                    stroke={DS.colors.primary}
                    strokeWidth={2.2}
                  />
                ) : null}

                <SvgText
                  x={cx}
                  y={height - 10}
                  fontSize={10}
                  fill={isSelected ? DS.colors.ink : DS.colors.inkMuted}
                  fontWeight={isSelected ? '700' : '500'}
                  textAnchor="middle"
                >
                  {d.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>

        {data.map((d, i) => {
          const cx = getX(i);
          const colWidth = innerWidth / (data.length || 1);
          return (
            <Pressable
              key={`touch-col-${i}`}
              onPress={() => setSelectedIndex(i === selectedIndex ? null : i)}
              style={[
                styles.touchColumn,
                {
                  left: cx - colWidth / 2,
                  top: paddingTop,
                  width: colWidth,
                  height: innerHeight + 20,
                },
              ]}
              accessibilityLabel={`Select ${d.label}`}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrapper: {
    ...DS.card,
    padding: 16,
  },
  emptyContainer: {
    ...DS.card,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyText: {
    color: DS.colors.inkMuted,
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
    backgroundColor: DS.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: DS.radius.full,
  },
  legendPillActive: {
    backgroundColor: DS.colors.surface,
    borderColor: DS.colors.border,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 6,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
  },
  legendTextActive: {
    color: DS.colors.ink,
    fontWeight: '600',
  },
  tooltipBox: {
    backgroundColor: DS.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: DS.colors.activeBorder,
    borderRadius: 10,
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
    color: DS.colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  tooltipValuesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  tooltipMetric: {
    flex: 1,
  },
  tooltipLabel: {
    fontSize: 10,
    fontWeight: '500',
    color: DS.colors.inkSecondary,
    marginBottom: 2,
  },
  tooltipVal: {
    fontSize: 13,
    fontWeight: '600',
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

"use client";

import { useState } from "react";

import ChartTooltip, { tooltipFromEvent, type ChartTooltipState } from "@/components/ChartTooltip";
import { useChartWidth } from "@/lib/useChartWidth";

type StackedSeries = {
  label: string;
  color: string;
};

type StackedRow = {
  label: string;
  values: number[];
};

type StackedBarChartProps = {
  series: StackedSeries[];
  rows: StackedRow[];
  formatValue?: (value: number) => string;
  formatExact?: (value: number) => string;
  barValueFormat?: (value: number) => string;
  height?: number;
  ariaLabel?: string;
  lineLabel?: string;
  lineColor?: string;
  lineValues?: Array<number | null>;
  xLabelAngle?: number;
  xLabelMaxChars?: number;
  minSlotWidth?: number;
  showTotals?: boolean;
  axisRoundTo?: number;
};

function compact(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}億`;
  if (value >= 10_000) return `${Math.round(value / 10_000).toLocaleString("ja-JP")}万`;
  return value.toLocaleString("ja-JP");
}

export default function StackedBarChart({
  series,
  rows,
  formatValue = compact,
  formatExact = (value) => value.toLocaleString("ja-JP"),
  barValueFormat,
  height = 300,
  ariaLabel = "積み上げ棒グラフ",
  lineLabel,
  lineColor = "#2f2a24",
  lineValues,
  xLabelAngle = 0,
  xLabelMaxChars,
  minSlotWidth,
  showTotals = false,
  axisRoundTo,
}: StackedBarChartProps) {
  const [tooltip, setTooltip] = useState<ChartTooltipState>(null);
  const { ref: chartRef, width } = useChartWidth(720);

  if (rows.length === 0 || series.length === 0) {
    return <div className="empty">データがありません。</div>;
  }

  const padding = {
    top: showTotals ? 32 : 16,
    right: 24,
    bottom: xLabelAngle ? 92 : 46,
    left: xLabelAngle ? 130 : 96,
  };
  const chartWidth = minSlotWidth
    ? Math.max(width, padding.left + padding.right + rows.length * minSlotWidth)
    : width;
  const plotWidth = chartWidth - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const totals = rows.map((row) => row.values.reduce((sum, value) => sum + value, 0));
  const lineMax = Math.max(0, ...(lineValues ?? []).filter((value): value is number => value !== null));
  const rawMax = Math.max(1, ...totals, lineMax);
  const max = axisRoundTo
    ? Math.max(axisRoundTo, Math.ceil(rawMax / axisRoundTo) * axisRoundTo)
    : rawMax;
  const tickStep = (() => {
    if (!axisRoundTo) return 0;
    const count = Math.round(max / axisRoundTo);
    const factor = count > 8 ? Math.ceil(count / 8) : 1;
    return axisRoundTo * factor;
  })();
  const tickValues = axisRoundTo
    ? Array.from({ length: Math.round(max / tickStep) + 1 }, (_, index) => index * tickStep)
    : [0, 0.25, 0.5, 0.75, 1].map((ratio) => max * ratio);
  const slot = plotWidth / rows.length;
  const barWidth = Math.max(6, Math.min(48, slot * 0.62));
  const activeSeries = series
    .map((item, index) => ({ item, index }))
    .filter(({ index }) => rows.some((row) => (row.values[index] ?? 0) > 0));

  const y = (value: number) => padding.top + plotHeight - (value / max) * plotHeight;

  return (
    <div className="stacked-chart">
      <div className="chart-legend">
        {activeSeries.map(({ item }) => (
          <span className="chart-legend-item" key={item.label}>
            <span className="chart-swatch" style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
        {lineLabel && lineValues?.some((value) => value !== null) ? (
          <span className="chart-legend-item">
            <span className="chart-swatch chart-swatch-line" style={{ background: lineColor }} />
            {lineLabel}
          </span>
        ) : null}
      </div>
      <div className={minSlotWidth ? "chart-frame chart-frame-scroll" : "chart-frame"} ref={chartRef}>
        <svg
          viewBox={`0 0 ${chartWidth} ${height}`}
          style={minSlotWidth ? { minWidth: chartWidth } : undefined}
          role="img"
          aria-label={ariaLabel}
        >
          {tickValues.map((value) => {
            const lineY = y(value);
            return (
              <g key={value}>
                <line
                  x1={padding.left}
                  x2={chartWidth - padding.right}
                  y1={lineY}
                  y2={lineY}
                  stroke="#e2d9cc"
                  strokeWidth="1"
                />
                <text x={padding.left - 10} y={lineY + 4} textAnchor="end" fontSize="15" fill="#7c7468">
                  {formatValue(value)}
                </text>
              </g>
            );
          })}

          {rows.map((row, rowIndex) => {
            const center = padding.left + slot * rowIndex + slot / 2;
            const rowTotal = row.values.reduce((sum, value) => sum + value, 0);
            let accumulated = 0;
            const labelStep = Math.max(
              1,
              Math.ceil(rows.length / Math.max(3, Math.floor(plotWidth / 40))),
            );
            return (
              <g key={row.label}>
                {row.values.map((value, seriesIndex) => {
                  if (value <= 0) return null;
                  const startY = y(accumulated + value);
                  const barHeight = Math.max(1, y(accumulated) - startY);
                  accumulated += value;
                  const seriesLabel = series[seriesIndex]?.label ?? "";
                  const share = rowTotal > 0 ? (value / rowTotal) * 100 : 0;
                  return (
                    <rect
                      key={`${row.label}-${seriesLabel || seriesIndex}`}
                      x={center - barWidth / 2}
                      y={startY}
                      width={barWidth}
                      height={barHeight}
                      fill={series[seriesIndex]?.color ?? "#b85c3e"}
                      rx="2"
                      aria-label={`${row.label} ${seriesLabel} ${formatExact(value)}`}
                      onMouseMove={(event) =>
                        setTooltip(
                          tooltipFromEvent(
                            event,
                            `${row.label} / ${seriesLabel}`,
                            formatExact(value),
                            `構成比 ${share.toFixed(1)}% ・ 合計 ${formatExact(rowTotal)}`,
                          ),
                        )
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                  );
                })}
                {showTotals && rowTotal > 0 ? (
                  <text
                    x={center}
                    y={Math.max(12, y(rowTotal) - 7)}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="600"
                    fill="#2f2a24"
                  >
                    {(barValueFormat ?? formatValue)(rowTotal)}
                  </text>
                ) : null}
                {rowIndex % labelStep === 0 ? (
                  <text
                    x={center}
                    y={xLabelAngle ? height - 24 : height - 16}
                    textAnchor={xLabelAngle ? "end" : "middle"}
                    fontSize="14"
                    fill="#7c7468"
                    transform={
                      xLabelAngle ? `rotate(${xLabelAngle} ${center} ${height - 24})` : undefined
                    }
                  >
                    {xLabelMaxChars && row.label.length > xLabelMaxChars
                      ? `${row.label.slice(0, xLabelMaxChars)}…`
                      : row.label}
                  </text>
                ) : null}
              </g>
            );
          })}
          {lineLabel && lineValues
            ? (() => {
                const segments: Array<Array<{ x: number; y: number; index: number }>> = [];
                let segment: Array<{ x: number; y: number; index: number }> = [];
                lineValues.forEach((value, index) => {
                  if (value === null || value === undefined || !rows[index]) {
                    if (segment.length > 0) {
                      segments.push(segment);
                      segment = [];
                    }
                    return;
                  }
                  const center = padding.left + slot * index + slot / 2;
                  segment.push({ x: center, y: y(value), index });
                });
                if (segment.length > 0) segments.push(segment);
                return segments.map((points, segmentIndex) => (
                  <g key={`line-${segmentIndex}`}>
                    {points.length > 1 ? (
                      <polyline
                        points={points.map((point) => `${point.x},${point.y}`).join(" ")}
                        fill="none"
                        stroke={lineColor}
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : null}
                    {points.map((point) => (
                      <circle
                        key={point.index}
                        cx={point.x}
                        cy={point.y}
                        r="4.5"
                        fill={lineColor}
                        stroke="#fff"
                        strokeWidth="1.5"
                        onMouseMove={(event) =>
                          setTooltip(
                            tooltipFromEvent(
                              event,
                              `${rows[point.index].label} / ${lineLabel}`,
                              formatExact(lineValues[point.index] ?? 0),
                              "実績",
                            ),
                          )
                        }
                        onMouseLeave={() => setTooltip(null)}
                      />
                    ))}
                  </g>
                ));
              })()
            : null}
        </svg>
        <ChartTooltip tooltip={tooltip} />
      </div>
    </div>
  );
}

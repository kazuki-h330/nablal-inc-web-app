"use client";

import { useState } from "react";

import ChartTooltip, { tooltipFromEvent, type ChartTooltipState } from "@/components/ChartTooltip";
import { useChartWidth } from "@/lib/useChartWidth";

type Series = { label: string; color: string };
type Row = { label: string; values: number[] };

function compact(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}億`;
  if (value >= 10_000) return `${Math.round(value / 10_000).toLocaleString("ja-JP")}万`;
  return value.toLocaleString("ja-JP");
}

export default function HorizontalStackedBarChart({
  series,
  rows,
  formatValue = compact,
  formatExact = (value) => value.toLocaleString("ja-JP"),
  ariaLabel = "横積み上げ棒グラフ",
  axisRoundTo,
}: {
  series: Series[];
  rows: Row[];
  formatValue?: (value: number) => string;
  formatExact?: (value: number) => string;
  ariaLabel?: string;
  axisRoundTo?: number;
}) {
  const [tooltip, setTooltip] = useState<ChartTooltipState>(null);
  const { ref: chartRef, width } = useChartWidth(720);

  if (rows.length === 0 || series.length === 0) {
    return <div className="empty">データがありません。</div>;
  }

  const rowHeight = 32;
  const padding = { top: 12, right: 56, bottom: 38, left: 142 };
  const height = padding.top + padding.bottom + rows.length * rowHeight;
  const plotWidth = Math.max(120, width - padding.left - padding.right);
  const totals = rows.map((row) => row.values.reduce((sum, value) => sum + value, 0));
  const rawMax = Math.max(1, ...totals);
  const max = axisRoundTo
    ? Math.max(axisRoundTo, Math.ceil(rawMax / axisRoundTo) * axisRoundTo)
    : rawMax;
  const tickStep = (() => {
    if (!axisRoundTo) return 0;
    const count = Math.round(max / axisRoundTo);
    return axisRoundTo * (count > 8 ? Math.ceil(count / 8) : 1);
  })();
  const tickValues = axisRoundTo
    ? Array.from({ length: Math.round(max / tickStep) + 1 }, (_, index) => index * tickStep)
    : [0, 0.5, 1].map((ratio) => max * ratio);
  const x = (value: number) => padding.left + (value / max) * plotWidth;

  return (
    <div className="stacked-chart">
      <div className="chart-legend">
        {series.map((item) => (
          <span className="chart-legend-item" key={item.label}>
            <span className="chart-swatch" style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
      <div className="chart-frame" ref={chartRef}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
          {tickValues.map((value) => {
            const lineX = x(value);
            return (
              <g key={value}>
                <line
                  x1={lineX}
                  x2={lineX}
                  y1={padding.top}
                  y2={height - padding.bottom}
                  stroke="#e2d9cc"
                  strokeWidth="1"
                />
                <text
                  x={lineX}
                  y={height - 14}
                  textAnchor="middle"
                  fontSize="13"
                  fill="#7c7468"
                >
                  {formatValue(value)}
                </text>
              </g>
            );
          })}

          {rows.map((row, rowIndex) => {
            const rowTotal = totals[rowIndex];
            const centerY = padding.top + rowIndex * rowHeight + rowHeight / 2;
            let accumulated = 0;
            return (
              <g key={row.label}>
                <text
                  x={padding.left - 10}
                  y={centerY + 4}
                  textAnchor="end"
                  fontSize="13"
                  fill="#4b453c"
                >
                  {row.label}
                </text>
                {row.values.map((value, seriesIndex) => {
                  if (value <= 0) return null;
                  const startX = x(accumulated);
                  accumulated += value;
                  const endX = x(accumulated);
                  const barWidth = Math.max(1, endX - startX);
                  const share = rowTotal > 0 ? (value / rowTotal) * 100 : 0;
                  return (
                    <rect
                      key={`${row.label}-${seriesIndex}`}
                      x={startX}
                      y={centerY - 7}
                      width={barWidth}
                      height={14}
                      fill={series[seriesIndex]?.color ?? "#b85c3e"}
                      rx="2"
                      aria-label={`${row.label} ${series[seriesIndex]?.label ?? ""} ${formatExact(value)}`}
                      onMouseMove={(event) =>
                        setTooltip(
                          tooltipFromEvent(
                            event,
                            `${row.label} / ${series[seriesIndex]?.label ?? ""}`,
                            formatExact(value),
                            `構成比 ${share.toFixed(1)}% ・ 合計 ${formatExact(rowTotal)}`,
                          ),
                        )
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        <ChartTooltip tooltip={tooltip} />
      </div>
    </div>
  );
}

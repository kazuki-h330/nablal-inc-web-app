"use client";

import { useState } from "react";

import ChartTooltip, { tooltipFromEvent, type ChartTooltipState } from "@/components/ChartTooltip";
import { useChartWidth } from "@/lib/useChartWidth";

type LinePoint = {
  label: string;
  value: number;
};

type LineSeries = {
  label: string;
  color: string;
  points: LinePoint[];
};

type LineChartProps = {
  series: LineSeries[];
  formatValue?: (value: number) => string;
  formatExact?: (value: number) => string;
  height?: number;
  ariaLabel?: string;
  showLegend?: boolean;
  axisRoundTo?: number;
};

function compact(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}億`;
  if (value >= 10_000) return `${Math.round(value / 10_000).toLocaleString("ja-JP")}万`;
  return value.toLocaleString("ja-JP");
}

export default function LineChart({
  series,
  formatValue = compact,
  formatExact = (value) => value.toLocaleString("ja-JP"),
  height = 240,
  ariaLabel = "折れ線グラフ",
  showLegend = true,
  axisRoundTo,
}: LineChartProps) {
  const [tooltip, setTooltip] = useState<ChartTooltipState>(null);
  const { ref: chartRef, width } = useChartWidth(520);
  const points = series[0]?.points ?? [];
  if (points.length < 2 || series.length === 0) {
    return <div className="empty">データがありません。</div>;
  }

  const padding = { top: 16, right: 28, bottom: 38, left: 92 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const rawMax = Math.max(1, ...series.flatMap((item) => item.points.map((point) => point.value)));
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
    : [0, 0.25, 0.5, 0.75, 1].map((ratio) => max * ratio);
  const x = (index: number) => padding.left + (index / (points.length - 1)) * plotWidth;
  const y = (value: number) => padding.top + plotHeight - (value / max) * plotHeight;
  const longestLabel = Math.max(...points.map((point) => point.label.length));
  const minGap = longestLabel >= 6 ? 80 : 55;
  const labelStep = Math.max(
    1,
    Math.ceil(points.length / Math.max(3, Math.floor(plotWidth / minGap))),
  );

  return (
    <div className="line-chart">
      {showLegend && series.length > 1 ? (
        <div className="chart-legend">
          {series.map((item) => (
            <span className="chart-legend-item" key={item.label}>
              <span className="chart-swatch" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      ) : null}
      <div className="chart-frame" ref={chartRef}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
          {tickValues.map((value) => {
            const lineY = y(value);
            return (
              <g key={value}>
                <line
                  x1={padding.left}
                  x2={width - padding.right}
                  y1={lineY}
                  y2={lineY}
                  stroke="#e2d9cc"
                  strokeWidth="1"
                />
                <text x={padding.left - 10} y={lineY + 4} textAnchor="end" fontSize="14" fill="#7c7468">
                  {formatValue(value)}
                </text>
              </g>
            );
          })}

          {series.map((item) => (
            <g key={item.label}>
              <polyline
                points={item.points.map((point, index) => `${x(index)},${y(point.value)}`).join(" ")}
                fill="none"
                stroke={item.color}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {item.points.map((point, index) => (
                <g key={`${item.label}-${point.label}`}>
                  <circle
                    cx={x(index)}
                    cy={y(point.value)}
                    r="3"
                    fill={item.color}
                    aria-label={`${point.label} ${item.label} ${formatExact(point.value)}`}
                  />
                  <circle
                    cx={x(index)}
                    cy={y(point.value)}
                    r="11"
                    fill="transparent"
                    onMouseMove={(event) =>
                      setTooltip(
                        tooltipFromEvent(
                          event,
                          `${point.label} / ${item.label}`,
                          formatExact(point.value),
                        ),
                      )
                    }
                    onMouseLeave={() => setTooltip(null)}
                  />
                </g>
              ))}
            </g>
          ))}

          {points.map((point, index) => {
            if (index % labelStep !== 0) return null;
            return (
              <text key={point.label} x={x(index)} y={height - 12} textAnchor="middle" fontSize="14" fill="#7c7468">
                {point.label}
              </text>
            );
          })}
        </svg>
        <ChartTooltip tooltip={tooltip} />
      </div>
    </div>
  );
}

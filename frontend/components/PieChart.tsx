"use client";

import { useState } from "react";

import ChartTooltip, { tooltipFromEvent, type ChartTooltipState } from "@/components/ChartTooltip";

type PieItem = {
  label: string;
  value: number;
  color?: string;
};

const COLORS = [
  "#b85c3e",
  "#8a6f4d",
  "#c98a5e",
  "#7fa36f",
  "#d4a94e",
  "#a8846a",
  "#9a6b5a",
  "#b9a58c",
  "#6f7f8a",
  "#c4b49c",
];

type PieChartProps = {
  items: PieItem[];
  formatValue?: (value: number) => string;
  formatExact?: (value: number) => string;
  size?: number;
  ariaLabel?: string;
};

function yen(value: number): string {
  return `¥${Math.round(value).toLocaleString("ja-JP")}`;
}

export default function PieChart({
  items,
  formatValue = yen,
  formatExact = yen,
  size = 260,
  ariaLabel = "割合グラフ",
}: PieChartProps) {
  const [tooltip, setTooltip] = useState<ChartTooltipState>(null);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) {
    return <div className="empty">データがありません。</div>;
  }

  const center = size / 2;
  const radius = size / 2 - 7;
  let angle = -Math.PI / 2;

  const slices = items.map((item, index) => {
    const start = angle;
    const sweep = (item.value / total) * Math.PI * 2;
    angle += sweep;
    const end = angle;
    const largeArc = sweep > Math.PI ? 1 : 0;
    const x1 = center + radius * Math.cos(start);
    const y1 = center + radius * Math.sin(start);
    const x2 = center + radius * Math.cos(end);
    const y2 = center + radius * Math.sin(end);
    return {
      ...item,
      color: item.color ?? COLORS[index % COLORS.length],
      share: (item.value / total) * 100,
      path: `M ${center} ${center} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`,
    };
  });

  return (
    <div className="pie-chart">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={ariaLabel} style={{ maxWidth: size }}>
        {slices.map((slice) => (
          <path
            key={slice.label}
            d={slice.path}
            fill={slice.color}
            stroke="#f6f2ea"
            strokeWidth="1.5"
            aria-label={`${slice.label} ${formatExact(slice.value)} ${slice.share.toFixed(1)}%`}
            onMouseMove={(event) =>
              setTooltip(
                tooltipFromEvent(
                  event,
                  slice.label,
                  formatExact(slice.value),
                  `構成比 ${slice.share.toFixed(1)}%`,
                ),
              )
            }
            onMouseLeave={() => setTooltip(null)}
          />
        ))}
        <circle cx={center} cy={center} r={radius * 0.45} fill="#faf7f1" />
        <text x={center} y={center - 4} textAnchor="middle" fontSize="13" fill="#7c7468">
          合計
        </text>
        <text x={center} y={center + 19} textAnchor="middle" fontSize="16" fontWeight="600" fill="#2f2a24">
          {formatValue(total)}
        </text>
      </svg>
      <ChartTooltip tooltip={tooltip} />
      <div className="pie-legend">
        {slices.map((slice) => (
          <div className="pie-legend-row" key={slice.label}>
            <span className="chart-swatch" style={{ background: slice.color }} />
            <span className="pie-legend-label">{slice.label}</span>
            <span className="pie-legend-value">
              {formatValue(slice.value)}
              <span className="muted small"> ({slice.share.toFixed(1)}%)</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

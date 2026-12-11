"use client";

import { useState } from "react";

import ChartTooltip, { tooltipFromEvent, type ChartTooltipState } from "@/components/ChartTooltip";
import { senyen, yen } from "@/lib/format";
import type { SalesTrendPoint } from "@/lib/types";
import { useChartWidth } from "@/lib/useChartWidth";

function compactYen(value: number): string {
  return senyen(value);
}

export default function SalesTrendChart({ data }: { data: SalesTrendPoint[] }) {
  const [tooltip, setTooltip] = useState<ChartTooltipState>(null);
  const { ref: chartRef, width } = useChartWidth(800);
  if (data.length === 0) {
    return <div className="empty">データがありません。</div>;
  }

  if (data.length === 1) {
    const point = data[0];
    return (
      <div className="month-list">
        <div className="month-row">
          <div className="month-label">{point.year_month}</div>
          <div className="month-bars">
            <div className="bar-track">
              <div className="bar bar-actual" style={{ width: "100%" }} title={yen(point.total)} />
            </div>
          </div>
          <div className="month-values">{yen(point.total)}</div>
        </div>
      </div>
    );
  }

  const height = 320;
  const padding = { top: 20, right: 24, bottom: 48, left: 104 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const rawMax = Math.max(1, ...data.map((point) => point.total));
  const max = Math.max(1_000_000, Math.ceil(rawMax / 1_000_000) * 1_000_000);
  const tickStep = 1_000_000 * (max / 1_000_000 > 8 ? Math.ceil(max / 1_000_000 / 8) : 1);
  const tickValues = Array.from(
    { length: Math.round(max / tickStep) + 1 },
    (_, index) => index * tickStep,
  );
  const x = (index: number) => padding.left + (index / (data.length - 1)) * plotWidth;
  const y = (value: number) => padding.top + plotHeight - (value / max) * plotHeight;
  const line = data.map((point, index) => `${x(index)},${y(point.total)}`).join(" ");
  const area = [
    `${x(0)},${padding.top + plotHeight}`,
    ...data.map((point, index) => `${x(index)},${y(point.total)}`),
    `${x(data.length - 1)},${padding.top + plotHeight}`,
  ].join(" ");
  const labelStep = Math.max(
    1,
    Math.ceil(data.length / Math.max(3, Math.floor(plotWidth / 80))),
  );
  const labelIndices: number[] = [];
  data.forEach((_, index) => {
    if (index % labelStep === 0) labelIndices.push(index);
  });
  const lastIndex = data.length - 1;
  if (labelIndices[labelIndices.length - 1] !== lastIndex) {
    const previous = labelIndices[labelIndices.length - 1];
    if (previous !== undefined && x(lastIndex) - x(previous) < 64) {
      labelIndices.pop();
    }
    labelIndices.push(lastIndex);
  }
  const labelSet = new Set(labelIndices);

  return (
    <div className="trend-chart">
      <div className="chart-frame" ref={chartRef}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="月別売上推移">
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
                <text x={padding.left - 10} y={lineY + 4} textAnchor="end" fontSize="15" fill="#7c7468">
                  {compactYen(value)}
                </text>
              </g>
            );
          })}

          <polygon points={area} fill="rgba(184, 92, 62, 0.12)" />
          <polyline
            points={line}
            fill="none"
            stroke="#b85c3e"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {data.map((point, index) => (
            <circle
              key={point.year_month}
              cx={x(index)}
              cy={y(point.total)}
              r="9"
              fill="transparent"
              aria-label={`${point.year_month} ${yen(point.total)}`}
              onMouseMove={(event) =>
                setTooltip(tooltipFromEvent(event, point.year_month, yen(point.total)))
              }
              onMouseLeave={() => setTooltip(null)}
            />
          ))}

          {data.map((point, index) => {
            if (!labelSet.has(index)) return null;
            const [year, month] = point.year_month.split("-");
            return (
              <text
                key={point.year_month}
                x={x(index)}
                y={height - 14}
                textAnchor="middle"
                fontSize="13"
                fill="#7c7468"
              >
                {year.slice(2)}/{month}
              </text>
            );
          })}
        </svg>
        <ChartTooltip tooltip={tooltip} />
      </div>
    </div>
  );
}

"use client";

import type { MouseEvent } from "react";

export type ChartTooltipState = {
  x: number;
  y: number;
  title: string;
  value: string;
  note?: string;
} | null;

export function tooltipFromEvent<T extends SVGElement>(
  event: MouseEvent<T>,
  title: string,
  value: string,
  note?: string,
): ChartTooltipState {
  const svg = event.currentTarget.ownerSVGElement;
  if (!svg) return null;
  const rect = svg.getBoundingClientRect();
  const x = Math.min(Math.max(event.clientX - rect.left, 90), Math.max(90, rect.width - 90));
  const y = Math.max(event.clientY - rect.top - 10, 12);
  return { x, y, title, value, note };
}

export default function ChartTooltip({ tooltip }: { tooltip: ChartTooltipState }) {
  if (!tooltip) return null;
  return (
    <div className="chart-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
      <div className="chart-tooltip-title">{tooltip.title}</div>
      <div className="chart-tooltip-value">{tooltip.value}</div>
      {tooltip.note ? <div className="chart-tooltip-note">{tooltip.note}</div> : null}
    </div>
  );
}

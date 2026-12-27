import { formatDate, yen } from "@/lib/format";
import type { GanttPoint } from "@/lib/types";

function formatTimestamp(value: number): string {
  const date = new Date(value);
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

export default function GanttChart({
  data,
  onSelect,
}: {
  data: GanttPoint[];
  onSelect?: (row: GanttPoint) => void;
}) {
  const dated = data.filter(
    (row): row is GanttPoint & { due_date: string } => Boolean(row.due_date),
  );
  if (dated.length === 0) {
    return <div className="empty">納期のある受注がありません。</div>;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayTime = today.getTime();
  // The past shown is at most 3 months: from the 1st of the month three months back
  // (client request 2026-12-27). Bars that began earlier are cut off at the left edge.
  const windowStart = new Date(today.getFullYear(), today.getMonth() - 3, 1).getTime();
  const firstStart = Math.min(
    ...dated.map((row) => new Date(`${row.start_date}T00:00:00`).getTime()),
  );
  const start = Math.max(windowStart, Math.min(firstStart, todayTime));
  const end = Math.max(
    todayTime,
    ...dated.map((row) => new Date(`${row.due_date}T00:00:00`).getTime()),
  );
  const span = Math.max(1, end - start);
  const todayPercent =
    todayTime >= start && todayTime <= end ? ((todayTime - start) / span) * 100 : null;
  const tickCount = 3;
  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => {
    const value = start + (span * index) / tickCount;
    const date = new Date(value);
    return {
      percent: (index / tickCount) * 100,
      label: `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}`,
    };
  });

  return (
    <div className="gantt">
      <div className="gantt-scale">
        <span>{formatTimestamp(start)}</span>
        <span>{formatTimestamp(end)}</span>
      </div>
      <div className="gantt-axis">
        <div className="gantt-axis-track">
          {ticks.map((tick) => (
            <span key={tick.percent} style={{ left: `${tick.percent}%` }}>
              {tick.label}
            </span>
          ))}
          {todayPercent !== null ? (
            <span className="gantt-today-label" style={{ left: `${todayPercent}%` }}>
              今日
            </span>
          ) : null}
        </div>
      </div>
      {dated.map((row) => {
        const rowStart = new Date(`${row.start_date}T00:00:00`).getTime();
        const rowEnd = new Date(`${row.due_date}T00:00:00`).getTime();
        // Began before the chart's first day: the bar fades in from the left edge. One that
        // also ended before it (an unfinished, overdue order) gets a solid marker there instead.
        const before = rowEnd < start;
        const clipped = rowStart < start && !before;
        const barStart = Math.max(rowStart, start);
        const barEnd = Math.max(rowEnd, barStart);
        const width = Math.min(100, Math.max(1.5, ((barEnd - barStart) / span) * 100));
        const left = Math.min(((barStart - start) / span) * 100, 100 - width);
        const tone =
          row.status === "completed"
            ? "gantt-done"
            : row.status === "in_progress"
              ? "gantt-progress"
              : "gantt-open";
        return (
          <div
            className={`gantt-row${onSelect ? " clickable-row" : ""}`}
            key={row.order_no}
            role={onSelect ? "button" : undefined}
            tabIndex={onSelect ? 0 : undefined}
            onClick={onSelect ? () => onSelect(row) : undefined}
            onKeyDown={
              onSelect
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(row);
                    }
                  }
                : undefined
            }
          >
            <div className="gantt-label">
              <span className="mono">{row.order_no}</span>
              <span className="muted small">{row.customer_name}</span>
              <span className="small">{row.project_name || "—"}</span>
            </div>
            <div className="gantt-track">
              {todayPercent !== null ? (
                <div
                  className="gantt-today-mark"
                  style={{ left: `${todayPercent}%` }}
                  title="今日"
                />
              ) : null}
              <div
                className={`gantt-bar ${tone}${clipped ? " gantt-bar-clipped" : ""}${
                  before ? " gantt-bar-before" : ""
                }`}
                style={{ left: `${left}%`, width: `${width}%` }}
                title={`${formatDate(row.start_date)} → ${formatDate(row.due_date)} / ${yen(row.total_amount)}`}
              />
            </div>
            <div className="gantt-value">{yen(row.total_amount)}</div>
          </div>
        );
      })}
    </div>
  );
}

"use client";

import { yen } from "@/lib/format";
import type { Invoice } from "@/lib/types";

export default function InvoiceTrendChart({ invoices, onSelectMonth }: { invoices: Invoice[]; onSelectMonth?: (month: string) => void }) {
  const totals = new Map<string, number>();
  for (const invoice of invoices) {
    const month = invoice.issue_date?.slice(0, 7);
    if (!month) continue;
    totals.set(month, (totals.get(month) ?? 0) + invoice.total_amount);
  }

  const rows = [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12);

  if (rows.length === 0) {
    return (
      <div className="empty">
        <div className="empty-title">請求書がまだありません</div>
        請求書を作成すると、月別の金額が表示されます。
      </div>
    );
  }

  const max = Math.max(1, ...rows.map(([, total]) => total));

  return (
    <div className="month-list">
      {rows.map(([month, total]) => (
        <button
          type="button"
          className="month-row month-row-clickable"
          key={month}
          onClick={() => onSelectMonth?.(month)}
          title={`${month}の請求書を表示`}
        >
          <div className="month-label">
            {Number(month.slice(0, 4))}年{Number(month.slice(5))}月
          </div>
          <div className="month-bars">
            <div className="bar-track">
              <div
                className="bar bar-actual"
                style={{ width: `${(total / max) * 100}%` }}
                title={yen(total)}
              />
            </div>
          </div>
          <div className="month-values">{yen(total)}</div>
        </button>
      ))}
    </div>
  );
}

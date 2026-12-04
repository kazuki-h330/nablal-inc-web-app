"use client";

import { useEffect, useState } from "react";

import StackedBarChart from "@/components/StackedBarChart";
import { apiFetch } from "@/lib/api";
import { sen } from "@/lib/format";
import type { Analytics } from "@/lib/types";

const ORIGIN_COLORS: Record<string, string> = {
  L加工: "#2f6f9f",
  計測: "#d97706",
  その他: "#c4b49c",
};

function compactYen(value: number): string {
  return sen(value);
}

export default function QuoteOriginChart({
  mode,
  title,
  subtitle,
  refreshKey = 0,
  embedded = false,
}: {
  mode: "monthly" | "yearly";
  title: string;
  subtitle: string;
  refreshKey?: number;
  embedded?: boolean;
}) {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");
  const [valueMode, setValueMode] = useState<"share" | "amount">("share");

  useEffect(() => {
    let ignore = false;
    apiFetch<Analytics>("/analytics")
      .then((result) => {
        if (!ignore) setData(result);
      })
      .catch((err) => {
        if (!ignore) setError(err instanceof Error ? err.message : "グラフの読み込みに失敗しました。");
      });
    return () => {
      ignore = true;
    };
  }, [refreshKey]);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="empty">グラフを読み込み中...</div>;

  const source = mode === "monthly" ? data.sales_origin_monthly : data.sales_origin_yearly;
  const periods = [...new Set(source.map((row) => row.period))].sort();
  const periodNumbers = periods.map((period) => Number(period)).filter((value) => Number.isFinite(value));
  const continuousYears =
    mode === "yearly" && periodNumbers.length
      ? Array.from(
          { length: Math.max(...periodNumbers) - Math.min(...periodNumbers) + 1 },
          (_, index) => String(Math.min(...periodNumbers) + index),
        )
      : periods;
  const visiblePeriods = mode === "monthly" ? periods.slice(-24) : continuousYears;
  const origins = [...new Set(source.map((row) => row.origin))];
  const orderedOrigins = [
    ...["L加工", "計測"].filter((origin) => origins.includes(origin)),
    ...origins.filter((origin) => !["L加工", "計測"].includes(origin)),
  ];
  const valueMap = new Map(
    source.map((row) => [`${row.period}|${row.origin}`, row.total]),
  );
  const totals = new Map<string, number>();
  source.forEach((row) => {
    totals.set(row.period, (totals.get(row.period) ?? 0) + row.total);
  });
  const share = (count: number, total: number) =>
    total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
  const rows = visiblePeriods.map((period) => {
    const total = totals.get(period) ?? 0;
    return {
      label:
        mode === "monthly"
          ? `${period.slice(2, 4)}/${period.slice(5, 7)}`
          : `${period}年度`,
      values: orderedOrigins.map((origin) => {
        const amount = valueMap.get(`${period}|${origin}`) ?? 0;
        return valueMode === "share" ? share(amount, total) : amount;
      }),
    };
  });
  const series = orderedOrigins.map((origin) => ({
    label: origin,
    color: ORIGIN_COLORS[origin] ?? "#8a7fb0",
  }));
  const unit = valueMode === "share" ? "%" : "円";

  const content = (
    <>
      <div className="chart-heading-row">
        <div>
          <h2 className="report-title">{title}{valueMode === "amount" ? "（千円）" : ""}</h2>
          <p className="small muted" style={{ marginTop: 2 }}>
            {subtitle}
          </p>
        </div>
        <div className="chart-toggle" role="group" aria-label="表示切替">
          <button
            type="button"
            className={valueMode === "share" ? "active" : ""}
            onClick={() => setValueMode("share")}
          >
            割合
          </button>
          <button
            type="button"
            className={valueMode === "amount" ? "active" : ""}
            onClick={() => setValueMode("amount")}
          >
            金額
          </button>
        </div>
      </div>
      <StackedBarChart
        series={series}
        rows={rows}
        formatValue={(value) =>
          valueMode === "share" ? `${value.toLocaleString("ja-JP")}%` : compactYen(value)
        }
        formatExact={(value) =>
          valueMode === "share" ? `${value.toLocaleString("ja-JP")}%` : `${value.toLocaleString("ja-JP")}円`
        }
        height={280}
        ariaLabel={title}
        axisRoundTo={valueMode === "amount" ? 1_000_000 : undefined}
      />
    </>
  );

  if (embedded) return content;

  return (
    <div className="card">
      <div className="card-body">{content}</div>
    </div>
  );
}

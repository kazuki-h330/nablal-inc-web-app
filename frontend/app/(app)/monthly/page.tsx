"use client";

import { useEffect, useMemo, useState } from "react";

import { apiFetch } from "@/lib/api";
import SalesDrilldownModal from "@/components/SalesDrilldownModal";
import { yen } from "@/lib/format";
import type { MonthlyPoint } from "@/lib/types";

function monthLabel(yearMonth: string): string {
  const [, month] = yearMonth.split("-");
  return `${Number(month)}月`;
}

export default function MonthlyPage() {
  const [points, setPoints] = useState<MonthlyPoint[]>([]);
  const [year, setYear] = useState("");
  const [sortOrder, setSortOrder] = useState("date_asc");
  const [detailMonth, setDetailMonth] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<MonthlyPoint[]>("/monthly")
      .then((data) => {
        setPoints(data);
        const availableYears = Array.from(
          new Set(data.map((point) => point.year_month.slice(0, 4))),
        );
        const currentYear = String(new Date().getFullYear());
        const latestActualYear = data
          .filter((point) => point.actual > 0)
          .map((point) => point.year_month.slice(0, 4))
          .sort((a, b) => b.localeCompare(a))[0];
        setYear(
          availableYears.includes(currentYear)
            ? currentYear
            : latestActualYear ?? availableYears.sort((a, b) => b.localeCompare(a))[0] ?? "",
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : "月別データの読み込みに失敗しました。"))
      .finally(() => setLoading(false));
  }, []);

  const years = useMemo(
    () => Array.from(new Set(points.map((point) => point.year_month.slice(0, 4)))).sort(),
    [points],
  );

  const rows = useMemo(
    () => points.filter((point) => point.year_month.startsWith(`${year}-`)),
    [points, year],
  );

  const sortedRows = useMemo(() => {
    const sorted = [...rows];
    sorted.sort((a, b) => {
      switch (sortOrder) {
        case "date_desc":
          return b.year_month.localeCompare(a.year_month);
        case "actual_desc":
          return b.actual - a.actual || b.year_month.localeCompare(a.year_month);
        case "actual_asc":
          return a.actual - b.actual || b.year_month.localeCompare(a.year_month);
        case "forecast_desc":
          return b.forecast - a.forecast || b.year_month.localeCompare(a.year_month);
        case "forecast_asc":
          return a.forecast - b.forecast || b.year_month.localeCompare(a.year_month);
        case "date_asc":
        default:
          return a.year_month.localeCompare(b.year_month);
      }
    });
    return sorted;
  }, [rows, sortOrder]);

  function toggleDateSort() {
    setSortOrder((prev) => (prev === "date_asc" ? "date_desc" : "date_asc"));
  }

  function toggleActualSort() {
    setSortOrder((prev) => (prev === "actual_desc" ? "actual_asc" : "actual_desc"));
  }

  function toggleForecastSort() {
    setSortOrder((prev) => (prev === "forecast_desc" ? "forecast_asc" : "forecast_desc"));
  }

  const dateSortMark = sortOrder === "date_asc" ? "↑" : sortOrder === "date_desc" ? "↓" : "";
  const actualSortMark =
    sortOrder === "actual_asc" ? "↑" : sortOrder === "actual_desc" ? "↓" : "";
  const forecastSortMark =
    sortOrder === "forecast_asc" ? "↑" : sortOrder === "forecast_desc" ? "↓" : "";

  const maxValue = Math.max(1, ...rows.flatMap((row) => [row.actual, row.forecast]));

  if (error) {
    return <div className="alert alert-error">{error}</div>;
  }

  if (loading) {
    return (
      <div className="card">
        <div className="card-body">読み込み中...</div>
      </div>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">月別実績・予測</h1>
          <p className="page-subtitle">実績は売上データ、予測は受注の月商から自動作成しています。</p>
        </div>
        <div className="field" style={{ minWidth: 140 }}>
          <label htmlFor="monthly-year">表示する年</label>
          <select id="monthly-year" value={year} onChange={(event) => setYear(event.target.value)}>
            {years.map((option) => (
              <option key={option} value={option}>
                {option}年
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <div className="legend">
            <span>
              <span className="legend-dot legend-actual" /> 実績
            </span>
            <span>
              <span className="legend-dot legend-forecast" /> 予測
            </span>
          </div>

          {rows.length === 0 ? (
            <div className="empty">
              <div className="empty-title">この年のデータはありません</div>
              別の年を選択してください。
            </div>
          ) : (
            <div className="month-list">
              {rows.map((row) => (
                <div className="month-row" key={row.year_month}>
                  <div className="month-label">{monthLabel(row.year_month)}</div>
                  <div className="month-bars">
                    <div className="bar-track">
                      <div
                        className="bar bar-actual"
                        style={{ width: `${(row.actual / maxValue) * 100}%` }}
                        title={`実績 ${yen(row.actual)}`}
                      />
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar bar-forecast"
                        style={{ width: `${(row.forecast / maxValue) * 100}%` }}
                        title={`予測 ${yen(row.forecast)}`}
                      />
                    </div>
                  </div>
                  <div className="month-values">
                    <div>実績 {yen(row.actual)}</div>
                    <div className="muted">予測 {yen(row.forecast)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-body">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <h2 style={{ margin: 0, fontSize: 17 }}>月別の数値</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="toolbar-label">並び順：</span>
              <select
                className="toolbar-select"
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
                aria-label="並び順"
              >
                <option value="date_asc">月（古い順）</option>
                <option value="date_desc">月（新しい順）</option>
                <option value="actual_desc">実績（高い順）</option>
                <option value="actual_asc">実績（安い順）</option>
                <option value="forecast_desc">予測（高い順）</option>
                <option value="forecast_asc">予測（安い順）</option>
              </select>
            </div>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th
                    aria-sort={
                      sortOrder === "date_asc"
                        ? "ascending"
                        : sortOrder === "date_desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    <button className="th-sort" type="button" onClick={toggleDateSort}>
                      年月 <span className="sort-mark">{dateSortMark}</span>
                    </button>
                  </th>
                  <th
                    className="num"
                    aria-sort={
                      sortOrder === "actual_asc"
                        ? "ascending"
                        : sortOrder === "actual_desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    <button className="th-sort th-sort-num" type="button" onClick={toggleActualSort}>
                      実績 <span className="sort-mark">{actualSortMark}</span>
                    </button>
                  </th>
                  <th
                    className="num"
                    aria-sort={
                      sortOrder === "forecast_asc"
                        ? "ascending"
                        : sortOrder === "forecast_desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    <button className="th-sort th-sort-num" type="button" onClick={toggleForecastSort}>
                      予測 <span className="sort-mark">{forecastSortMark}</span>
                    </button>
                  </th>
                  <th className="num">合計</th>
                  <th style={{ textAlign: "right" }}>詳細</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row) => (
                  <tr
                    key={row.year_month}
                    className="clickable-row"
                    onClick={() => setDetailMonth(row.year_month)}
                  >
                    <td>{row.year_month}</td>
                    <td className="num">{yen(row.actual)}</td>
                    <td className="num">{yen(row.forecast)}</td>
                    <td className="num">{yen(row.actual + row.forecast)}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDetailMonth(row.year_month);
                        }}
                      >
                        明細
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <SalesDrilldownModal
        open={Boolean(detailMonth)}
        title={`${detailMonth ?? ""} の売上明細`}
        params={{ year_month: detailMonth ?? undefined }}
        onClose={() => setDetailMonth(null)}
      />
    </>
  );
}

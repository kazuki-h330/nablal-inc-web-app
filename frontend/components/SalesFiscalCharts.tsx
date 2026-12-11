"use client";

import { useEffect, useState } from "react";

import LineChart from "@/components/LineChart";
import PieChart from "@/components/PieChart";
import HorizontalStackedBarChart from "@/components/HorizontalStackedBarChart";
import StackedBarChart from "@/components/StackedBarChart";
import { apiFetch } from "@/lib/api";
import { customerColor } from "@/lib/customerColors";
import { senyen, yen } from "@/lib/format";
import type { SalesFiscalResponse } from "@/lib/types";

const MONTH_COLORS = [
  "#b85c3e",
  "#c06a4a",
  "#c97857",
  "#d18a64",
  "#d99c72",
  "#e0ae80",
  "#7fa36f",
  "#8fae7f",
  "#a0b98f",
  "#b1c49f",
  "#c2cfaf",
  "#d3dabf",
];

function compactYen(value: number): string {
  return senyen(value);
}

export default function SalesFiscalCharts({
  fiscalYear,
  customer = "",
  processType = "",
  refreshKey = 0,
}: {
  fiscalYear: number;
  customer?: string;
  processType?: string;
  refreshKey?: number;
}) {
  const [data, setData] = useState<SalesFiscalResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;
    setData(null);
    setError("");
    const params = new URLSearchParams({ fiscal_year: String(fiscalYear) });
    if (customer) params.set("customer", customer);
    if (processType) params.set("process_type", processType);
    apiFetch<SalesFiscalResponse>(`/analytics/sales-fiscal?${params.toString()}`)
      .then((result) => {
        if (!ignore) setData(result);
      })
      .catch((err) => {
        if (!ignore) setError(err instanceof Error ? err.message : "グラフの読み込みに失敗しました。");
      });
    return () => {
      ignore = true;
    };
  }, [fiscalYear, customer, processType, refreshKey]);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="empty">グラフを読み込み中...</div>;
  if (data.customers.length === 0) {
    return <div className="empty">{fiscalYear}年度の売上データがありません。</div>;
  }

  const topCustomers = data.customers.slice(0, 6).map((row) => row.customer_name);
  const topSet = new Set(topCustomers);
  const otherTotal = data.customers
    .filter((row) => !topSet.has(row.customer_name))
    .reduce((sum, row) => sum + row.total, 0);

  const pieItems = [
    ...data.customers.slice(0, 6).map((row, index) => ({
      label: row.customer_name,
      value: row.total,
      color: customerColor(row.customer_name, index),
    })),
    ...(otherTotal > 0 ? [{ label: "その他", value: otherTotal, color: "#c4b49c" }] : []),
  ];

  const customerSeries = [
    ...topCustomers.map((name, index) => ({
      label: name,
      color: customerColor(name, index),
    })),
    { label: "その他", color: "#c4b49c" },
  ];

  const months = data.months.map((row) => row.year_month);
  const monthCustomerMap = new Map(
    data.monthly_by_customer.map((row) => [
      `${row.year_month}|${row.customer_name}`,
      row.total,
    ]),
  );
  const monthlyRows = months.map((month) => {
    const values = topCustomers.map(
      (name) => monthCustomerMap.get(`${month}|${name}`) ?? 0,
    );
    const topSum = values.reduce((sum, value) => sum + value, 0);
    const allSum = data.monthly_by_customer
      .filter((row) => row.year_month === month)
      .reduce((sum, row) => sum + row.total, 0);
    return {
      label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
      values: [...values, Math.max(0, allSum - topSum)],
    };
  });

  const topByCustomer = data.customers.slice(0, 8);
  const customerStackRows = topByCustomer.map((customer) => ({
    label: customer.customer_name,
    values: months.map(
      (month) => monthCustomerMap.get(`${month}|${customer.customer_name}`) ?? 0,
    ),
  }));
  const customerStackSeries = months.map((month, index) => ({
    label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
    color: MONTH_COLORS[index % MONTH_COLORS.length],
  }));

  const trendSeries = topCustomers.map((name, index) => ({
    label: name,
    color: customerColor(name, index),
    points: months.map((month) => ({
      label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
      value: monthCustomerMap.get(`${month}|${name}`) ?? 0,
    })),
  }));

  return (
    <div className="report-grid sales-fiscal-grid">
      <div className="card">
        <div className="card-body">
          <h2 className="report-title">客先別売上比率</h2>
          <p className="small muted" style={{ marginTop: 2 }}>
            {fiscalYear}年度の売上構成比です。
          </p>
          <PieChart items={pieItems} size={240} ariaLabel="客先別売上比率" />
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <h2 className="report-title">月別売上高</h2>
          <p className="small muted" style={{ marginTop: 2 }}>
            {fiscalYear}年度の月別売上を客先別に積み上げています（千円）。
          </p>
          <StackedBarChart
            series={customerSeries}
            rows={monthlyRows}
            formatValue={compactYen}
            formatExact={yen}
            barValueFormat={(value) => Math.round(value / 1000).toLocaleString("ja-JP")}
            height={300}
            ariaLabel="月別売上高"
            showTotals
            axisRoundTo={1_000_000}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <h2 className="report-title">客先別売上高</h2>
          <p className="small muted" style={{ marginTop: 2 }}>
            {fiscalYear}年度の客先別売上を月別に積み上げています。
          </p>
          <HorizontalStackedBarChart
            series={customerStackSeries}
            rows={customerStackRows}
            formatValue={compactYen}
            formatExact={yen}
            ariaLabel="客先別売上高"
            axisRoundTo={1_000_000}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <h2 className="report-title">顧客別売上推移</h2>
          <p className="small muted" style={{ marginTop: 2 }}>
            {fiscalYear}年度の主要顧客の月別推移です。
          </p>
          <LineChart
            series={trendSeries}
            formatValue={compactYen}
            formatExact={yen}
            height={300}
            ariaLabel="顧客別売上推移"
            axisRoundTo={1_000_000}
          />
        </div>
      </div>
    </div>
  );
}

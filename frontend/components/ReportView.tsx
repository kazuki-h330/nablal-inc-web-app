"use client";

import { useEffect, useState } from "react";

import BarList from "@/components/BarList";
import GanttChart from "@/components/GanttChart";
import LineChart from "@/components/LineChart";
import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import PieChart from "@/components/PieChart";
import QuoteOriginChart from "@/components/QuoteOriginChart";
import SalesDrilldownModal from "@/components/SalesDrilldownModal";
import SalesTrendChart from "@/components/SalesTrendChart";
import StackedBarChart from "@/components/StackedBarChart";
import { OrderStatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api";
import { customerColor, TREND_COLORS } from "@/lib/customerColors";
import { formatDate, sen, senyen, yen } from "@/lib/format";
import type {
  Analytics,
  Customer,
  Order,
  Quote,
  QuoteMonthlyPoint,
  SalesTrendPoint,
} from "@/lib/types";

const TABS = [
  { id: "sales", label: "売上推移" },
  { id: "sales_customers", label: "売上推移_顧客別" },
  { id: "customers", label: "主要顧客" },
  { id: "customer_trends", label: "主要顧客の推移" },
  { id: "order_scale", label: "受注_客先別" },
  { id: "forecast", label: "月別売上予測" },
  { id: "products", label: "単品割合" },
  { id: "giyatech", label: "ギヤテック品名" },
  { id: "backlog", label: "受注残_顧客別" },
  { id: "quotes", label: "見積月別統計" },
  { id: "quote_analysis", label: "見積分析" },
  { id: "gantt", label: "ガントチャート" },
  { id: "notation", label: "表記点検" },
];

export type ReportTab = { id: string; label: string };

export const CONSOLIDATED_TABS: ReportTab[] = [
  { id: "sales", label: "売上推移（全体・顧客別）" },
  { id: "customers", label: "主要顧客（推移・集計）" },
  { id: "products", label: "単品割合" },
  { id: "giyatech", label: "ギヤテック品名" },
  { id: "notation", label: "表記点検" },
];

export const QUOTE_TABS_L: ReportTab[] = [{ id: "quote_analysis_l", label: "L加工分析" }];

export const QUOTE_TABS_3D: ReportTab[] = [{ id: "quote_analysis_3d", label: "3D分析" }];

export const ORDER_TABS: ReportTab[] = [
  { id: "order_scale_backlog", label: "受注・受注残" },
];

export const SALES_TABS: ReportTab[] = [{ id: "sales", label: "売上推移" }];

const SERIES_COLORS = [
  "#b85c3e",
  "#8a6f4d",
  "#c98a5e",
  "#7fa36f",
  "#d4a94e",
  "#a8846a",
  "#9a6b5a",
  "#6f7f8a",
];

const OTHER_COLOR = "#c4b49c";

const JUDGMENT_COLORS: Record<string, string> = {
  受注: "#2f6f9f",
  特急受注: "#d97706",
  失注: "#c0392b",
  保留: "#2f8f5b",
  見積辞退: "#a94438",
  断り見積: "#8a3b34",
};

const QUOTE_STATUS_LABELS: Record<string, string> = {
  draft: "下書き",
  sent: "提出済み",
  accepted: "受注",
  rejected: "失注",
  on_hold: "保留",
};

function compactYen(value: number): string {
  if (value >= 100_000_000) return `¥${(value / 100_000_000).toFixed(1)}億`;
  if (value >= 10_000) return `¥${Math.round(value / 10_000).toLocaleString("ja-JP")}万`;
  return `¥${value.toLocaleString("ja-JP")}`;
}

function compactCount(value: number): string {
  return `${Math.round(value).toLocaleString("ja-JP")} 件`;
}

const numberFormat = (value: number) => `${value.toLocaleString("ja-JP")} 個`;
const QUOTE_PAGE_SIZE = 30;

function ganttPastCutoff(): string {
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-01`;
}

function monthRange(start: string, end: string): string[] {
  const [startYear, startMonth] = start.slice(0, 7).split("-").map(Number);
  const [endYear, endMonth] = end.slice(0, 7).split("-").map(Number);
  if (!startYear || !startMonth || !endYear || !endMonth) return [];
  const months: string[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

export default function ReportView({
  tabs = TABS,
  title = "統合台帳",
  subtitle = "過去のデータを統合し、年ごとの傾向を確認できます。",
  showHeader = true,
  showTabs = true,
  initialTab,
  filteredQuotes,
  customers,
  filteredOrders,
  salesTrend,
  onQuoteSelect,
  onOrderSelect,
  showSalesYearFilter = true,
}: {
  tabs?: ReportTab[];
  title?: string;
  subtitle?: string;
  showHeader?: boolean;
  showTabs?: boolean;
  initialTab?: string;
  filteredQuotes?: Quote[];
  customers?: Customer[];
  filteredOrders?: Order[];
  salesTrend?: SalesTrendPoint[];
  onQuoteSelect?: (quote: Quote) => void;
  onOrderSelect?: (order: Order) => void;
  showSalesYearFilter?: boolean;
}) {
  const [data, setData] = useState<Analytics | null>(null);
  const [tab, setTab] = useState(initialTab ?? tabs[0]?.id ?? "sales");
  const [salesYear, setSalesYear] = useState("all");
  const [quotePage, setQuotePage] = useState(1);
  const [backlogSort, setBacklogSort] = useState("amount_desc");
  const [quoteSort, setQuoteSort] = useState("date_desc");
  const [analysisCustomer, setAnalysisCustomer] = useState("");
  const [analysisSeries, setAnalysisSeries] = useState("all");
  const [forecastRange, setForecastRange] = useState("24");
  const [quoteDrilldown, setQuoteDrilldown] = useState<{
    month: string;
    source?: string;
  } | null>(null);
  const [orderDrilldown, setOrderDrilldown] = useState<{
    customer: string;
    backlog: boolean;
  } | null>(null);
  const [drilldown, setDrilldown] = useState<{
    title: string;
    params: { customer?: string; item?: string; year_month?: string };
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<Analytics>("/analytics")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "グラフの読み込みに失敗しました。"));
  }, []);

  useEffect(() => {
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam && tabs.some((item) => item.id === tabParam)) {
      setTab(tabParam);
    }
  }, [tabs]);

  useEffect(() => {
    if (!tabs.some((item) => item.id === tab)) {
      setTab(tabs[0]?.id ?? "");
    }
  }, [tabs, tab]);

  if (error) {
    return <div className="alert alert-error">{error}</div>;
  }

  if (!data) {
    return (
      <div className="card">
        <div className="card-body">読み込み中...</div>
      </div>
    );
  }

  const salesTrendSource = salesTrend ?? data.sales_trend;
  const salesTrendYears = Array.from(
    new Set(salesTrendSource.map((point) => point.year_month.slice(0, 4))),
  ).sort();
  const effectiveSalesYear =
    salesYear === "all" || salesTrendYears.includes(salesYear) ? salesYear : "all";
  const filteredSalesTrend =
    effectiveSalesYear === "all"
      ? salesTrendSource
      : salesTrendSource.filter((point) =>
          point.year_month.startsWith(`${effectiveSalesYear}-`),
        );
  const salesTrendTotal = filteredSalesTrend.reduce((sum, point) => sum + point.total, 0);

  let quoteMonthlyRows: QuoteMonthlyPoint[] = data.quote_monthly;
  if (filteredQuotes) {
    const rows = new Map<string, QuoteMonthlyPoint>();
    for (const quote of filteredQuotes) {
      const month = quote.quote_date?.slice(0, 7);
      if (!month) continue;
      const source = quote.origin || quote.notes || "その他";
      const key = `${month}|${source}`;
      const row =
        rows.get(key) ??
        ({
          year_month: month,
          source,
          count: 0,
          total: 0,
          accepted: 0,
          rejected: 0,
          on_hold: 0,
        } as QuoteMonthlyPoint);
      row.count += 1;
      row.total += quote.total_amount;
      if (quote.status === "accepted") row.accepted += 1;
      else if (quote.status === "rejected") row.rejected += 1;
      else if (quote.status === "on_hold") row.on_hold += 1;
      rows.set(key, row);
    }
    quoteMonthlyRows = [...rows.values()];
  }

  const quoteMonthlyMap = new Map<string, { total: number; count: number }>();
  for (const row of quoteMonthlyRows) {
    const current = quoteMonthlyMap.get(row.year_month) ?? { total: 0, count: 0 };
    current.total += row.total;
    current.count += row.count;
    quoteMonthlyMap.set(row.year_month, current);
  }
  const quoteMonthlyBars = [...quoteMonthlyMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .reverse()
    .map(([month, value]) => ({
      label: month,
      value: value.total,
      hint: `${value.count}件`,
    }));

  const salesYears = Array.from(new Set(data.sales_by_year_customer.map((row) => row.year))).sort(
    (a, b) => a - b,
  );
  const salesCustomerTotals = new Map<string, number>();
  for (const row of data.sales_by_year_customer) {
    salesCustomerTotals.set(
      row.customer_name,
      (salesCustomerTotals.get(row.customer_name) ?? 0) + row.total,
    );
  }
  const topSalesCustomers = [...salesCustomerTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name]) => name);
  const salesYearMap = new Map(
    data.sales_by_year_customer.map((row) => [`${row.year}|${row.customer_name}`, row.total]),
  );
  const salesSeries = [
    ...topSalesCustomers.map((name, index) => ({
      label: name,
      color: customerColor(name, index),
    })),
    { label: "その他", color: OTHER_COLOR },
  ];
  const salesRows = salesYears.map((year) => {
    const values = topSalesCustomers.map(
      (name) => salesYearMap.get(`${year}|${name}`) ?? 0,
    );
    const topSum = values.reduce((sum, value) => sum + value, 0);
    const allSum = [...salesCustomerTotals.keys()].reduce(
      (sum, name) => sum + (salesYearMap.get(`${year}|${name}`) ?? 0),
      0,
    );
    return { label: `${year}年度`, values: [...values, Math.max(0, allSum - topSum)] };
  });

  let orderScaleRows = data.order_scale;
  let backlogRows = data.backlog_by_customer;
  let forecastSource = data.forecast_by_customer;
  let ganttRows = data.gantt;
  if (filteredOrders) {
    const scaleMap = new Map<
      string,
      { customer_name: string; order_count: number; quantity: number; total_amount: number }
    >();
    const backlogMap = new Map<
      string,
      {
        customer_name: string;
        order_count: number;
        remaining_quantity: number;
        remaining_amount: number;
      }
    >();
    const forecastMap = new Map<string, Map<string, number>>();
    ganttRows = filteredOrders.map((order) => ({
      order_no: order.order_no,
      customer_name: order.customer_name,
      project_name: order.project_name,
      order_date: order.order_date,
      start_date: order.start_month ?? order.order_date,
      due_date: order.due_date,
      status: order.status,
      total_amount: order.total_amount,
    }));

    for (const order of filteredOrders) {
      const quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
      const scale = scaleMap.get(order.customer_name) ?? {
        customer_name: order.customer_name,
        order_count: 0,
        quantity: 0,
        total_amount: 0,
      };
      scale.order_count += 1;
      scale.quantity += quantity;
      scale.total_amount += order.total_amount;
      scaleMap.set(order.customer_name, scale);

      if (order.remaining_quantity > 0) {
        const remainingAmount = order.lines.reduce(
          (sum, line) =>
            sum + Math.max(0, line.quantity - line.delivered_quantity) * line.unit_price,
          0,
        );
        const backlog = backlogMap.get(order.customer_name) ?? {
          customer_name: order.customer_name,
          order_count: 0,
          remaining_quantity: 0,
          remaining_amount: 0,
        };
        backlog.order_count += 1;
        backlog.remaining_quantity += order.remaining_quantity;
        backlog.remaining_amount += remainingAmount;
        backlogMap.set(order.customer_name, backlog);
      }

      const start = order.start_month ?? order.order_date;
      const end = order.due_date;
      if (!start || !end) continue;
      const startMonth = start.slice(0, 7);
      const endMonth = end.slice(0, 7);
      if (!startMonth || !endMonth || endMonth < startMonth) continue;
      const months = monthRange(startMonth, endMonth);
      let monthly = order.monthly_amount ?? 0;
      if (monthly <= 0) {
        const count = order.month_count || months.length;
        monthly = count ? Math.round(order.total_amount / count) : 0;
      }
      if (monthly <= 0) continue;
      let customerMonths = forecastMap.get(order.customer_name);
      if (!customerMonths) {
        customerMonths = new Map<string, number>();
        forecastMap.set(order.customer_name, customerMonths);
      }
      for (let index = 0; index < months.length; index += 1) {
        const month = months[index];
        let amount = monthly;
        if (index === months.length - 1 && order.total_amount) {
          amount = Math.max(0, order.total_amount - monthly * (months.length - 1));
        }
        if (amount) {
          customerMonths.set(month, (customerMonths.get(month) ?? 0) + amount);
        }
      }
    }

    orderScaleRows = [...scaleMap.values()].sort((a, b) => b.total_amount - a.total_amount);
    backlogRows = [...backlogMap.values()].sort((a, b) => b.remaining_amount - a.remaining_amount);
    forecastSource = [];
    for (const [customer_name, months] of forecastMap.entries()) {
      for (const [year_month, total] of months.entries()) {
        forecastSource.push({ year_month, customer_name, total });
      }
    }
  }

  const pastCutoff = ganttPastCutoff();
  ganttRows = ganttRows.filter((row) => !row.due_date || row.due_date >= pastCutoff);

  const drilldownQuotes =
    quoteDrilldown && filteredQuotes
      ? filteredQuotes.filter((quote) => {
          if (quote.quote_date?.slice(0, 7) !== quoteDrilldown.month) return false;
          const source = quote.origin || quote.notes || "その他";
          if (quoteDrilldown.source && source !== quoteDrilldown.source) return false;
          return true;
        })
      : [];
  const drilldownOrders =
    orderDrilldown && filteredOrders
      ? filteredOrders.filter((order) => {
          if (order.customer_name !== orderDrilldown.customer) return false;
          return !orderDrilldown.backlog || order.remaining_quantity > 0;
        })
      : [];
  const drilldownOrderAmount = orderDrilldown?.backlog
    ? drilldownOrders.reduce(
        (sum, order) =>
          sum +
          order.lines.reduce(
            (lineSum, line) =>
              lineSum +
              Math.max(0, line.quantity - line.delivered_quantity) * line.unit_price,
            0,
          ),
        0,
      )
    : drilldownOrders.reduce((sum, order) => sum + order.total_amount, 0);

  const forecastMonths = Array.from(
    new Set(forecastSource.map((row) => row.year_month)),
  ).sort();
  const forecastCustomerTotals = new Map<string, number>();
  for (const row of forecastSource) {
    forecastCustomerTotals.set(
      row.customer_name,
      (forecastCustomerTotals.get(row.customer_name) ?? 0) + row.total,
    );
  }
  const topForecastCustomers = [...forecastCustomerTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);
  const forecastMonthMap = new Map(
    forecastSource.map((row) => [`${row.year_month}|${row.customer_name}`, row.total]),
  );
  const forecastSeries = [
    ...topForecastCustomers.map((name, index) => ({
      label: name,
      color: SERIES_COLORS[index % SERIES_COLORS.length],
    })),
    { label: "その他", color: OTHER_COLOR },
  ];
  const forecastRows = forecastMonths.map((month) => {
    const values = topForecastCustomers.map(
      (name) => forecastMonthMap.get(`${month}|${name}`) ?? 0,
    );
    const topSum = values.reduce((sum, value) => sum + value, 0);
    const allSum = [...forecastCustomerTotals.keys()].reduce(
      (sum, name) => sum + (forecastMonthMap.get(`${month}|${name}`) ?? 0),
      0,
    );
    return {
      label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
      values: [...values, Math.max(0, allSum - topSum)],
    };
  });
  const actualByMonth = new Map(data.sales_trend.map((point) => [point.year_month, point.total]));
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const forecastActualValues = forecastMonths.map((month) =>
    month <= currentMonth ? (actualByMonth.get(month) ?? 0) : null,
  );
  const forecastInRangeStart = Math.max(
    0,
    forecastMonths.findIndex((month) => month >= currentMonth),
  );
  const forecastVisibleCount =
    forecastRange === "all" ? forecastMonths.length : Number(forecastRange);
  const forecastLookback = forecastRange === "24" ? 12 : 0;
  const forecastSliceStart =
    forecastRange === "all"
      ? 0
      : Math.max(0, forecastInRangeStart - forecastLookback);
  const forecastSliceEnd =
    forecastRange === "all" ? forecastMonths.length : forecastSliceStart + forecastVisibleCount;
  const visibleForecastRows = forecastRows.slice(forecastSliceStart, forecastSliceEnd);
  const visibleForecastActualValues = forecastActualValues.slice(
    forecastSliceStart,
    forecastSliceEnd,
  );

  const judgeYears = Array.from(
    new Set(data.quote_by_year_judgment.map((row) => row.year)),
  ).sort((a, b) => a - b);
  const judgeYearRange =
    judgeYears.length > 0
      ? Array.from(
          { length: judgeYears[judgeYears.length - 1] - judgeYears[0] + 1 },
          (_, index) => judgeYears[0] + index,
        )
      : [];
  const judgeNames = Array.from(
    new Set(data.quote_by_year_judgment.map((row) => row.judgment)),
  );
  const orderedJudgments = [
    ...["受注", "特急受注", "失注", "保留"].filter((name) => judgeNames.includes(name)),
    ...judgeNames.filter((name) => !["受注", "特急受注", "失注", "保留"].includes(name)),
  ];
  const judgeMap = new Map(
    data.quote_by_year_judgment.map((row) => [`${row.year}|${row.judgment}`, row]),
  );
  const judgeSeries = orderedJudgments.map((judgment, index) => ({
    label: judgment,
    color: JUDGMENT_COLORS[judgment] ?? SERIES_COLORS[index % SERIES_COLORS.length],
  }));
  const judgeRows = judgeYearRange.map((year) => ({
    label: `${year}`,
    values: orderedJudgments.map((judgment) => judgeMap.get(`${year}|${judgment}`)?.count ?? 0),
  }));
  const acceptedByYear = judgeYearRange.map((year) => {
    const accepted = ["受注", "特急受注"].reduce(
      (sum, judgment) => sum + (judgeMap.get(`${year}|${judgment}`)?.total ?? 0),
      0,
    );
    return { label: `${year}`, value: accepted };
  });

  const quoteMonthLabels = data.quote_l_monthly.map((row) => ({
    label: `${row.year_month.slice(2, 4)}/${row.year_month.slice(5, 7)}`,
    accepted: Math.max(0, row.accepted - (row.urgent ?? 0)),
    urgent: row.urgent ?? 0,
    rejected: row.rejected,
    on_hold: row.on_hold,
  }));
  const quoteMonthSeries = [
    { label: "受注", color: "#2f6f9f" },
    { label: "特急受注", color: "#d97706" },
    { label: "失注", color: "#c0392b" },
    { label: "保留", color: "#2f8f5b" },
  ];
  const quoteMonthRows = quoteMonthLabels.map((row) => ({
    label: row.label,
    values: [row.accepted, row.urgent, row.rejected, row.on_hold],
  }));
  const pricePoints = data.quote_l_price_trend.map((row) => ({
    label: `${row.year_month.slice(2, 4)}/${row.year_month.slice(5, 7)}`,
    value: row.average_amount,
  }));
  const chargePoints = data.quote_l_price_trend.map((row) => ({
    label: `${row.year_month.slice(2, 4)}/${row.year_month.slice(5, 7)}`,
    value: row.average_charge,
  }));

  const lQuotes = (filteredQuotes ?? []).filter((quote) => quote.origin === "L加工");
  const analysisCustomerOptions = customers?.length
    ? customers.map((customer) => customer.name)
    : [...new Set(lQuotes.map((quote) => quote.customer_name))].sort((a, b) =>
        a.localeCompare(b, "ja"),
      );
  const analysisCustomerById = new Map(
    (customers ?? []).map((customer) => [customer.id, customer.name]),
  );
  const analysisCustomerName = (quote: Quote) =>
    analysisCustomerById.get(quote.customer_id) ?? quote.customer_name;
  const scopedLQuotes = analysisCustomer
    ? lQuotes.filter((quote) => analysisCustomerName(quote) === analysisCustomer)
    : lQuotes;
  const analysisMonths = [...new Set(scopedLQuotes.map((quote) => quote.quote_date.slice(0, 7)))]
    .sort()
    .slice(-24);
  const averageFor = (
    month: string,
    field: "total_amount" | "charge",
    judgments: string[],
  ) => {
    const values = scopedLQuotes
      .filter((quote) => {
        if (quote.quote_date.slice(0, 7) !== month) return false;
        const judgment = quote.judgment || QUOTE_STATUS_LABELS[quote.status] || quote.status;
        return judgments.includes(judgment);
      })
      .map((quote) => (field === "total_amount" ? quote.total_amount : quote.charge) ?? 0);
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
  };
  const acceptedJudgments = ["受注"];
  const urgentJudgments = ["特急受注"];
  const lostJudgments = ["失注", "見積辞退", "断り見積"];
  const analysisPriceSeries = analysisMonths.length
    ? [
        {
          label: "受注",
          color: "#2f6f9f",
          points: analysisMonths.map((month) => ({
            label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
            value: averageFor(month, "total_amount", acceptedJudgments),
          })),
        },
        {
          label: "特急受注",
          color: "#d97706",
          points: analysisMonths.map((month) => ({
            label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
            value: averageFor(month, "total_amount", urgentJudgments),
          })),
        },
        {
          label: "失注",
          color: "#c0392b",
          points: analysisMonths.map((month) => ({
            label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
            value: averageFor(month, "total_amount", lostJudgments),
          })),
        },
      ]
    : [{ label: "平均見積金額", color: "#b85c3e", points: pricePoints }];
  const analysisChargeSeries = analysisMonths.length
    ? [
        {
          label: "受注",
          color: "#2f6f9f",
          points: analysisMonths.map((month) => ({
            label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
            value: averageFor(month, "charge", acceptedJudgments),
          })),
        },
        {
          label: "特急受注",
          color: "#d97706",
          points: analysisMonths.map((month) => ({
            label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
            value: averageFor(month, "charge", urgentJudgments),
          })),
        },
        {
          label: "失注",
          color: "#c0392b",
          points: analysisMonths.map((month) => ({
            label: `${month.slice(2, 4)}/${month.slice(5, 7)}`,
            value: averageFor(month, "charge", lostJudgments),
          })),
        },
      ]
    : [{ label: "平均時間チャージ", color: "#8a6f4d", points: chargePoints }];

  const filterAnalysisSeries = <T extends { label: string }>(series: T[]) =>
    analysisSeries === "all" ? series : series.filter((item) => item.label === analysisSeries);
  const shownPriceSeries = filterAnalysisSeries(analysisPriceSeries);
  const shownChargeSeries = filterAnalysisSeries(analysisChargeSeries);

  const backlogQuantity = backlogRows.reduce(
    (sum, row) => sum + row.remaining_quantity,
    0,
  );
  const backlogAmount = backlogRows.reduce(
    (sum, row) => sum + row.remaining_amount,
    0,
  );

  const sortedBacklog = [...backlogRows].sort((a, b) => {
    switch (backlogSort) {
      case "amount_asc":
        return a.remaining_amount - b.remaining_amount;
      case "quantity_desc":
        return b.remaining_quantity - a.remaining_quantity;
      case "quantity_asc":
        return a.remaining_quantity - b.remaining_quantity;
      case "amount_desc":
      default:
        return b.remaining_amount - a.remaining_amount;
    }
  });

  const sortedQuoteMonthly = [...quoteMonthlyRows].sort((a, b) => {
    switch (quoteSort) {
      case "date_asc":
        return a.year_month.localeCompare(b.year_month) || a.source.localeCompare(b.source);
      case "amount_desc":
        return b.total - a.total || b.year_month.localeCompare(a.year_month);
      case "amount_asc":
        return a.total - b.total || b.year_month.localeCompare(a.year_month);
      case "count_desc":
        return b.count - a.count || b.year_month.localeCompare(a.year_month);
      case "count_asc":
        return a.count - b.count || b.year_month.localeCompare(a.year_month);
      case "date_desc":
      default:
        return b.year_month.localeCompare(a.year_month) || b.source.localeCompare(a.source);
    }
  });

  const quoteTotalPages = Math.max(1, Math.ceil(sortedQuoteMonthly.length / QUOTE_PAGE_SIZE));
  const safeQuotePage = Math.min(quotePage, quoteTotalPages);
  const pagedQuoteMonthly = sortedQuoteMonthly.slice(
    (safeQuotePage - 1) * QUOTE_PAGE_SIZE,
    safeQuotePage * QUOTE_PAGE_SIZE,
  );

  function toggleBacklogAmountSort() {
    setBacklogSort((prev) => (prev === "amount_desc" ? "amount_asc" : "amount_desc"));
  }

  function toggleBacklogQuantitySort() {
    setBacklogSort((prev) => (prev === "quantity_desc" ? "quantity_asc" : "quantity_desc"));
  }

  function toggleQuoteDateSort() {
    setQuotePage(1);
    setQuoteSort((prev) => (prev === "date_desc" ? "date_asc" : "date_desc"));
  }

  function toggleQuoteAmountSort() {
    setQuotePage(1);
    setQuoteSort((prev) => (prev === "amount_desc" ? "amount_asc" : "amount_desc"));
  }

  function toggleQuoteCountSort() {
    setQuotePage(1);
    setQuoteSort((prev) => (prev === "count_desc" ? "count_asc" : "count_desc"));
  }

  const backlogAmountMark =
    backlogSort === "amount_asc" ? "↑" : backlogSort === "amount_desc" ? "↓" : "";
  const backlogQuantityMark =
    backlogSort === "quantity_asc" ? "↑" : backlogSort === "quantity_desc" ? "↓" : "";
  const quoteDateMark = quoteSort === "date_asc" ? "↑" : quoteSort === "date_desc" ? "↓" : "";
  const quoteAmountMark =
    quoteSort === "amount_asc" ? "↑" : quoteSort === "amount_desc" ? "↓" : "";
  const quoteCountMark =
    quoteSort === "count_asc" ? "↑" : quoteSort === "count_desc" ? "↓" : "";

  return (
    <>
      {showHeader ? (
        <div className="page-header">
          <div>
            <h1 className="page-title">{title}</h1>
            <p className="page-subtitle">{subtitle}</p>
          </div>
        </div>
      ) : null}

      {showTabs && tabs.length > 1 ? (
        <div className="report-tabs" role="tablist" aria-label="グラフの種類">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`report-tab${tab === item.id ? " active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {tab === "sales" ? (
        <div className="card">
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
              <div>
                <h2 className="report-title">売上推移（千円）</h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  月別実績の売上を時系列で表示しています。
                </p>
                <p className="chart-total">
                  売上合計 <strong>{senyen(salesTrendTotal)}</strong>
                </p>
              </div>
              {showSalesYearFilter ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="toolbar-label">表示する年：</span>
                  <select
                    className="toolbar-select"
                    value={effectiveSalesYear}
                    onChange={(event) => setSalesYear(event.target.value)}
                    aria-label="売上グラフの年"
                  >
                    <option value="all">すべての年</option>
                    {salesTrendYears.map((year) => (
                      <option key={year} value={year}>
                        {year}年
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
            <SalesTrendChart data={filteredSalesTrend} />
          </div>
        </div>
      ) : null}

      {tab === "sales" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">売上推移（顧客別・千円）</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              ★データベースの売上を年度別（5月〜翌4月）・顧客別に積み上げています。上位8社と「その他」を表示します。
            </p>
            <StackedBarChart
              series={salesSeries}
              rows={salesRows}
              formatValue={sen}
              formatExact={yen}
              height={340}
              ariaLabel="年度別・顧客別の売上推移"
              showTotals
              axisRoundTo={1_000_000}
            />
            <div style={{ marginTop: 20 }}>
              <QuoteOriginChart
                mode="yearly"
                embedded
                title="L加工と計測の売上割合（年度別）"
                subtitle="年度ごとの売上金額に占める、L加工と計測の割合です。割合と金額を切り替えられます。"
              />
            </div>
          </div>
        </div>
      ) : null}

      {tab === "customers" ? (
        <div className="report-grid">
          {data.customer_trends.map((series, index) => (
            <div className="card" key={series.key}>
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  {series.label}
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  年度別（5月〜翌4月）の売上推移（千円）
                </p>
                <LineChart
                  series={[
                    {
                      label: series.label,
                      color: TREND_COLORS[series.key] ?? customerColor(series.label, index),
                      points: series.points.map((point) => ({
                        label: `${point.year}年度`,
                        value: point.total,
                      })),
                    },
                  ]}
                  formatValue={sen}
                  formatExact={yen}
                  height={220}
                  showLegend={false}
                  ariaLabel={`${series.label}の年度別売上`}
                  axisRoundTo={1_000_000}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {tab === "order_scale_backlog" ? (
        <>
          <div className="report-grid">
            <div className="card">
              <div className="card-body">
                <h2 className="report-title">客先別 総売上</h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  受注台帳の総売上を顧客別に集計しています。
                </p>
                <BarList
                  items={orderScaleRows.map((row) => ({
                    label: row.customer_name,
                    value: row.total_amount,
                    hint: `${row.order_count}件 / ${row.quantity.toLocaleString("ja-JP")}個`,
                  }))}
                />
              </div>
            </div>
            <div className="card">
              <div className="card-body">
              <h2 className="report-title">客先別 数量</h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                受注台帳の数量を顧客別に集計しています。
              </p>
                <BarList
                  items={[...orderScaleRows]
                    .sort((a, b) => b.quantity - a.quantity)
                    .map((row) => ({
                      label: row.customer_name,
                      value: row.quantity,
                      hint: `${row.order_count}件`,
                    }))}
                  formatValue={numberFormat}
                />
              </div>
            </div>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-body">
              <h2 className="report-title">受注規模の一覧</h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                行をクリックすると、その顧客の受注明細を表示します。
              </p>
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>顧客</th>
                      <th className="num">受注件数</th>
                      <th className="num">数量</th>
                      <th className="num">総売上</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderScaleRows.map((row, index) => (
                      <tr
                        key={row.customer_name}
                        className={filteredOrders ? "clickable-row" : undefined}
                        onClick={
                          filteredOrders
                            ? () =>
                                setOrderDrilldown({
                                  customer: row.customer_name,
                                  backlog: false,
                                })
                            : undefined
                        }
                      >
                        <td className="mono">{index + 1}</td>
                        <td style={{ fontWeight: 600 }}>{row.customer_name}</td>
                        <td className="num">{row.order_count}</td>
                        <td className="num">{row.quantity.toLocaleString("ja-JP")}</td>
                        <td className="num">{yen(row.total_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {tab === "forecast" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">月別売上予測（客先別・千円）</h2>
            <div className="chart-heading-row" style={{ marginTop: 2 }}>
              <p className="small muted" style={{ margin: 0 }}>
                受注の開始年月から納期までを月商で積み上げています。上位6社と「その他」に分け、黒い線は実績（全体）です。
              </p>
              <select
                value={forecastRange}
                onChange={(event) => setForecastRange(event.target.value)}
                aria-label="予測の表示期間"
                style={{ maxWidth: 150 }}
              >
                <option value="12">12か月（予測）</option>
                <option value="24">直近1年＋予測</option>
                <option value="all">全期間</option>
              </select>
            </div>
            <StackedBarChart
              series={forecastSeries}
              rows={visibleForecastRows}
              formatValue={sen}
              formatExact={yen}
              height={340}
              lineLabel="実績（全体）"
              lineColor="#2f2a24"
              lineValues={visibleForecastActualValues}
              ariaLabel="月別・顧客別の売上予測と実績"
              axisRoundTo={1_000_000}
            />
          </div>
        </div>
      ) : null}

      {tab === "customers" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">主要顧客集計</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              売上金額の上位10社です。割合は全売上に対する構成比です。
            </p>
            <BarList
              items={data.top_customers.map((row, index) => ({
                label: row.customer_name,
                value: row.total,
                hint: `${row.share}%`,
                color: customerColor(row.customer_name, index),
              }))}
              onSelect={(label) =>
                setDrilldown({
                  title: `${label} の売上明細`,
                  params: { customer: label },
                })
              }
            />
          </div>
        </div>
      ) : null}

      {tab === "products" ? (
        <div className="report-grid">
          <div className="card">
            <div className="card-body">
              <h2 className="report-title">単品割合（売上）</h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                売上金額の上位20品名です。
              </p>
              <BarList
                items={data.product_share.map((row) => ({
                  label: row.item_name,
                  value: row.total,
                }))}
                onSelect={(label) =>
                  setDrilldown({
                    title: `${label} の売上明細`,
                    params: { item: label },
                  })
                }
              />
            </div>
          </div>
          <div className="card">
            <div className="card-body">
              <h2 className="report-title">単品割合（数量）</h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                数量の上位20品名です。
              </p>
              <BarList
                items={[...data.product_share]
                  .sort((a, b) => b.quantity - a.quantity)
                  .map((row) => ({ label: row.item_name, value: row.quantity }))}
                formatValue={numberFormat}
                onSelect={(label) =>
                  setDrilldown({
                    title: `${label} の売上明細`,
                    params: { item: label },
                  })
                }
              />
            </div>
          </div>
        </div>
      ) : null}

      {tab === "giyatech" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">ギヤテック品名集計（数量）</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              ギヤテックの品名別数量です。金額は右側に表示しています。
            </p>
            <BarList
              items={data.giyatech_items.map((row) => ({
                label: row.item_name,
                value: row.quantity,
                hint: yen(row.total),
              }))}
              formatValue={numberFormat}
              onSelect={(label) =>
                setDrilldown({
                  title: `ギヤテック / ${label} の売上明細`,
                  params: { customer: "ギヤテック", item: label },
                })
              }
            />
          </div>
        </div>
      ) : null}

      {tab === "order_scale_backlog" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">受注残_顧客別</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              残数量のある受注を顧客別に集計しています。行をクリックすると受注明細を表示します。
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>顧客</th>
                    <th className="num">受注件数</th>
                    <th
                      className="num"
                      aria-sort={
                        backlogSort === "quantity_asc"
                          ? "ascending"
                          : backlogSort === "quantity_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort th-sort-num" type="button" onClick={toggleBacklogQuantitySort}>
                        残数量 <span className="sort-mark">{backlogQuantityMark}</span>
                      </button>
                    </th>
                    <th
                      className="num"
                      aria-sort={
                        backlogSort === "amount_asc"
                          ? "ascending"
                          : backlogSort === "amount_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort th-sort-num" type="button" onClick={toggleBacklogAmountSort}>
                        残金額 <span className="sort-mark">{backlogAmountMark}</span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedBacklog.map((row, index) => (
                    <tr
                      key={row.customer_name}
                      className={filteredOrders ? "clickable-row" : undefined}
                      onClick={
                        filteredOrders
                          ? () =>
                              setOrderDrilldown({
                                customer: row.customer_name,
                                backlog: true,
                              })
                          : undefined
                      }
                    >
                      <td className="mono">{index + 1}</td>
                      <td style={{ fontWeight: 600 }}>{row.customer_name}</td>
                      <td className="num">{row.order_count}</td>
                      <td className="num">{row.remaining_quantity.toLocaleString("ja-JP")}</td>
                      <td className="num">{yen(row.remaining_amount)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td />
                    <td style={{ fontWeight: 700 }}>合計</td>
                    <td className="num">
                      {backlogRows.reduce((sum, row) => sum + row.order_count, 0)}
                    </td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {backlogQuantity.toLocaleString("ja-JP")}
                    </td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {yen(backlogAmount)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "quotes" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">見積月別統計</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              見積の件数・金額・判定を月別に集計しています。
            </p>
            {filteredQuotes ? (
              <div className="small" style={{ marginTop: 4 }}>
                表示中の見積：{filteredQuotes.length.toLocaleString("ja-JP")}件 /{" "}
                {yen(filteredQuotes.reduce((sum, quote) => sum + quote.total_amount, 0))}
                <span className="muted">（表の絞り込みに合わせて集計）</span>
              </div>
            ) : null}
            {quoteMonthlyBars.length > 0 ? (
              <div style={{ marginTop: 14, marginBottom: 18 }}>
                <div className="small muted" style={{ marginBottom: 6 }}>
                  直近12か月の見積金額
                </div>
                <BarList
                  items={quoteMonthlyBars}
                  onSelect={
                    filteredQuotes
                      ? (label) => setQuoteDrilldown({ month: label })
                      : undefined
                  }
                />
                {filteredQuotes ? (
                  <div className="small muted" style={{ marginTop: 6 }}>
                    棒または行をクリックすると、その月の見積明細を表示します。
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th
                      aria-sort={
                        quoteSort === "date_asc"
                          ? "ascending"
                          : quoteSort === "date_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort" type="button" onClick={toggleQuoteDateSort}>
                        年月 <span className="sort-mark">{quoteDateMark}</span>
                      </button>
                    </th>
                    <th>元</th>
                    <th
                      className="num"
                      aria-sort={
                        quoteSort === "count_asc"
                          ? "ascending"
                          : quoteSort === "count_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort th-sort-num" type="button" onClick={toggleQuoteCountSort}>
                        件数 <span className="sort-mark">{quoteCountMark}</span>
                      </button>
                    </th>
                    <th
                      className="num"
                      aria-sort={
                        quoteSort === "amount_asc"
                          ? "ascending"
                          : quoteSort === "amount_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort th-sort-num" type="button" onClick={toggleQuoteAmountSort}>
                        見積金額 <span className="sort-mark">{quoteAmountMark}</span>
                      </button>
                    </th>
                    <th className="num">受注</th>
                    <th className="num">失注</th>
                    <th className="num">保留</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedQuoteMonthly.map((row, index) => (
                    <tr
                      key={`${row.year_month}-${row.source}`}
                      className={filteredQuotes ? "clickable-row" : undefined}
                      onClick={
                        filteredQuotes
                          ? () =>
                              setQuoteDrilldown({
                                month: row.year_month,
                                source: row.source,
                              })
                          : undefined
                      }
                    >
                      <td className="mono">
                        {(safeQuotePage - 1) * QUOTE_PAGE_SIZE + index + 1}
                      </td>
                      <td>{row.year_month}</td>
                      <td>{row.source}</td>
                      <td className="num">{row.count}</td>
                      <td className="num">{yen(row.total)}</td>
                      <td className="num">{row.accepted}</td>
                      <td className="num">{row.rejected}</td>
                      <td className="num">{row.on_hold}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={safeQuotePage}
              total={quoteMonthlyRows.length}
              pageSize={QUOTE_PAGE_SIZE}
              onPageChange={setQuotePage}
            />
          </div>
        </div>
      ) : null}

      {tab === "quote_analysis_3d" ? (
        <>
          <div className="small muted" style={{ marginBottom: 10 }}>
            3D見積だけを集計しています。L加工の分析はL加工タブに表示します。
          </div>
          <div className="card">
            <div className="card-body">
              <h2 className="report-title">3D見積 年別の判定件数</h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                3D見積根拠の判定（受注・特急受注・失注・保留）を年別に集計しています。
              </p>
              <StackedBarChart
                series={judgeSeries}
                rows={judgeRows}
                formatValue={compactCount}
                formatExact={(value) => `${value.toLocaleString("ja-JP")} 件`}
                height={300}
                ariaLabel="3D見積の年別判定件数"
              />
            </div>
          </div>

          <div className="report-grid" style={{ marginTop: 16 }}>
            <div className="card">
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  3D見積 受注金額
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  受注・特急受注の見積金額を年別に表示します。
                </p>
                <LineChart
                  series={[
                    { label: "受注金額", color: "#b85c3e", points: acceptedByYear },
                  ]}
                  formatValue={compactYen}
                  formatExact={yen}
                  height={220}
                  showLegend={false}
                  ariaLabel="3D見積の年別受注金額"
                />
              </div>
            </div>
            <div className="card">
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  3D見積 判定別の金額割合
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  見積金額の合計に対する判定別の割合です。
                </p>
                <PieChart
                  items={data.quote_judgment_share.map((row) => ({
                    label: row.judgment,
                    value: row.total,
                    color: JUDGMENT_COLORS[row.judgment],
                  }))}
                  formatExact={yen}
                  ariaLabel="3D見積の判定別金額割合"
                />
              </div>
            </div>
          </div>

          <div className="report-grid" style={{ marginTop: 16 }}>
            <div className="card">
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  3D見積 機器別の受注金額
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  使用機器ごとの受注金額です。
                </p>
                <BarList
                  items={data.quote_by_machine
                    .filter((row) => row.accepted_total > 0)
                    .map((row) => ({
                      label: row.machine,
                      value: row.accepted_total,
                      hint: `${row.accepted_count}件`,
                    }))}
                />
              </div>
            </div>
            <div className="card">
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  3D見積 ソフト別の受注金額
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  使用ソフトごとの受注金額です。
                </p>
                <BarList
                  items={data.quote_by_software
                    .filter((row) => row.accepted_total > 0)
                    .map((row) => ({
                      label: row.software,
                      value: row.accepted_total,
                      hint: `${row.count}件`,
                    }))}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}

      {tab === "quote_analysis_l" ? (
        <>
          <div className="card">
            <div className="card-body">
              <h2 className="report-title">L加工見積 月別の受注・失注</h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                L加工見積の判定件数を月別に集計しています。
              </p>
              <StackedBarChart
                series={quoteMonthSeries}
                rows={quoteMonthRows}
                formatValue={compactCount}
                formatExact={(value) => `${value.toLocaleString("ja-JP")} 件`}
                height={300}
                ariaLabel="L加工見積の月別判定件数"
              />
            </div>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-body">
              <h2 className="report-title" style={{ fontSize: 16 }}>
                顧客別の時間チャージ・見積金額
              </h2>
              <p className="small muted" style={{ marginTop: 2 }}>
                顧客を選ぶと、その顧客の月別平均を「受注」「失注」に分けて表示します。
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10 }}>
                <select
                  value={analysisCustomer}
                  onChange={(event) => setAnalysisCustomer(event.target.value)}
                  aria-label="分析する顧客"
                  style={{ maxWidth: 280 }}
                >
                  <option value="">すべての顧客</option>
                  {analysisCustomerOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  value={analysisSeries}
                  onChange={(event) => setAnalysisSeries(event.target.value)}
                  aria-label="表示する系列"
                  style={{ maxWidth: 200 }}
                >
                  <option value="all">すべての系列</option>
                  <option value="受注">受注のみ</option>
                  <option value="特急受注">特急受注のみ</option>
                  <option value="失注">失注のみ</option>
                </select>
              </div>
            </div>
          </div>

          <div className="report-grid" style={{ marginTop: 16 }}>
            <div className="card">
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  L加工見積 平均見積金額（受注・失注）
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  {analysisCustomer || "すべての顧客"}の月ごとの平均見積金額です。
                </p>
                <LineChart
                  series={shownPriceSeries}
                  formatValue={compactYen}
                  formatExact={yen}
                  height={240}
                  ariaLabel="L加工見積の受注・失注別 平均見積金額"
                />
              </div>
            </div>
            <div className="card">
              <div className="card-body">
                <h2 className="report-title" style={{ fontSize: 16 }}>
                  L加工見積 平均時間チャージ（受注・失注）
                </h2>
                <p className="small muted" style={{ marginTop: 2 }}>
                  {analysisCustomer || "すべての顧客"}の月ごとの平均時間チャージです。
                </p>
                <LineChart
                  series={shownChargeSeries}
                  formatValue={compactYen}
                  formatExact={yen}
                  height={240}
                  ariaLabel="L加工見積の受注・失注別 平均時間チャージ"
                />
              </div>
            </div>
          </div>
        </>
      ) : null}

      {tab === "gantt" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">ガントチャート</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              客先・案件ごとに開始年月から納期までの期間を表示しています。過去の受注は直近1か月分のみ表示します。
            </p>
            <GanttChart
              data={ganttRows}
              onSelect={
                filteredOrders && onOrderSelect
                  ? (row) => {
                      const order = filteredOrders.find(
                        (item) => item.order_no === row.order_no,
                      );
                      if (order) onOrderSelect(order);
                    }
                  : undefined
              }
            />
          </div>
        </div>
      ) : null}

      {tab === "notation" ? (
        <div className="card">
          <div className="card-body">
            <h2 className="report-title">表記点検</h2>
            <p className="small muted" style={{ marginTop: 2 }}>
              表記点検は、納品台帳の顧客名・品名が、顧客マスタ・品名マスタの表記と一致しているか確認する機能です。
              一致しない名称がある場合、その種類・表記・件数を表示します。
            </p>
            {data.notation_issues.length === 0 ? (
              <div className="alert alert-info" style={{ marginTop: 14 }}>
                現在、表記の不一致はありません。マスタと納品台帳の名称は一致しています。
              </div>
            ) : (
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>種類</th>
                      <th>表記</th>
                      <th className="num">件数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.notation_issues.map((row, index) => (
                      <tr key={`${row.kind}-${row.name}`}>
                        <td className="mono">{index + 1}</td>
                        <td>{row.kind === "customer" ? "顧客名" : "品名"}</td>
                        <td>{row.name}</td>
                        <td className="num">{row.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <Modal
        open={Boolean(orderDrilldown)}
        wide
        title={`${orderDrilldown?.customer ?? ""} の受注明細`}
        onClose={() => setOrderDrilldown(null)}
        footer={
          <button className="btn btn-secondary" type="button" onClick={() => setOrderDrilldown(null)}>
            閉じる
          </button>
        }
      >
        {orderDrilldown ? (
          <>
            <p className="small muted">
              {orderDrilldown.backlog ? "受注残のある受注 / " : ""}
              {drilldownOrders.length.toLocaleString("ja-JP")}件 /{" "}
              {orderDrilldown.backlog ? "残金額 " : ""}
              {yen(drilldownOrderAmount)}
            </p>
            {drilldownOrders.length === 0 ? (
              <div className="empty">該当する受注がありません。</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>受注番号</th>
                      <th>顧客</th>
                      <th>案件名</th>
                      <th>納期</th>
                      <th>状態</th>
                      <th className="num">金額</th>
                      <th className="num">残</th>
                      <th style={{ textAlign: "right" }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drilldownOrders.map((order, index) => (
                      <tr
                        key={order.id}
                        className={onOrderSelect ? "clickable-row" : undefined}
                        onClick={() => {
                          if (!onOrderSelect) return;
                          setOrderDrilldown(null);
                          onOrderSelect(order);
                        }}
                      >
                        <td className="mono">{index + 1}</td>
                        <td className="mono">{order.order_no}</td>
                        <td style={{ fontWeight: 600 }}>{order.customer_name}</td>
                        <td>{order.project_name || "—"}</td>
                        <td>{formatDate(order.due_date)}</td>
                        <td>
                          <OrderStatusBadge status={order.status} />
                        </td>
                        <td className="num">{yen(order.total_amount)}</td>
                        <td className="num">
                          {order.remaining_quantity.toLocaleString("ja-JP")}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          {onOrderSelect ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setOrderDrilldown(null);
                                onOrderSelect(order);
                              }}
                            >
                              詳細
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(quoteDrilldown)}
        wide
        title={`${quoteDrilldown?.month ?? ""} の見積明細`}
        onClose={() => setQuoteDrilldown(null)}
        footer={
          <button className="btn btn-secondary" type="button" onClick={() => setQuoteDrilldown(null)}>
            閉じる
          </button>
        }
      >
        {quoteDrilldown ? (
          <>
            <p className="small muted">
              {quoteDrilldown.source ? `${quoteDrilldown.source} / ` : ""}
              {drilldownQuotes.length.toLocaleString("ja-JP")}件 /{" "}
              {yen(drilldownQuotes.reduce((sum, quote) => sum + quote.total_amount, 0))}
            </p>
            {drilldownQuotes.length === 0 ? (
              <div className="empty">該当する見積がありません。</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>見積番号</th>
                      <th>元</th>
                      <th>顧客</th>
                      <th>案件名</th>
                      <th>見積日</th>
                      <th>状態</th>
                      <th className="num">金額</th>
                      <th style={{ textAlign: "right" }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drilldownQuotes.map((quote, index) => (
                      <tr
                        key={quote.id}
                        className={onQuoteSelect ? "clickable-row" : undefined}
                        onClick={() => {
                          if (!onQuoteSelect) return;
                          setQuoteDrilldown(null);
                          onQuoteSelect(quote);
                        }}
                      >
                        <td className="mono">{index + 1}</td>
                        <td className="mono">{quote.quote_no}</td>
                        <td>{quote.origin || quote.notes || "その他"}</td>
                        <td style={{ fontWeight: 600 }}>{quote.customer_name}</td>
                        <td>{quote.project_name || "—"}</td>
                        <td>{formatDate(quote.quote_date)}</td>
                        <td>{QUOTE_STATUS_LABELS[quote.status] ?? quote.status}</td>
                        <td className="num">{yen(quote.total_amount)}</td>
                        <td style={{ textAlign: "right" }}>
                          {onQuoteSelect ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setQuoteDrilldown(null);
                                onQuoteSelect(quote);
                              }}
                            >
                              詳細
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </Modal>

      <SalesDrilldownModal
        open={Boolean(drilldown)}
        title={drilldown?.title ?? ""}
        params={drilldown?.params ?? {}}
        onClose={() => setDrilldown(null)}
      />
    </>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import OrderDetailModal from "@/components/OrderDetailModal";
import QuoteOriginChart from "@/components/QuoteOriginChart";
import ReportView, { ORDER_TABS } from "@/components/ReportView";
import SalesFiscalCharts from "@/components/SalesFiscalCharts";
import { OrderStatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api";
import { formatDate, yen } from "@/lib/format";
import type { DashboardStats, Order } from "@/lib/types";

function currentFiscalYear(): number {
  const now = new Date();
  return now.getMonth() + 1 >= 5 ? now.getFullYear() : now.getFullYear() - 1;
}

const FORECAST_TABS = [{ id: "forecast", label: "月別売上予想" }];
const GANTT_TABS = [{ id: "gantt", label: "ガントチャート" }];

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<DashboardStats>("/dashboard")
      .then(setStats)
      .catch((err) => setError(err instanceof Error ? err.message : "読み込みに失敗しました。"));
    apiFetch<Order[]>("/orders")
      .then(setOrders)
      .catch(() => setOrders([]));
  }, []);

  if (error) {
    return <div className="alert alert-error">{error}</div>;
  }

  if (!stats) {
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
          <h1 className="page-title">ホーム</h1>
          <p className="page-subtitle">売上と受注の状況を確認できます。</p>
        </div>
      </div>

      <div style={{ marginTop: 4 }}>
        <h2 className="report-title">売上グラフ（年度別）</h2>
        <p className="small muted" style={{ marginTop: 2, marginBottom: 12 }}>
          Excelのデータベースと同じ4種類のグラフを、{currentFiscalYear()}年度で表示します。
        </p>
        <SalesFiscalCharts fiscalYear={currentFiscalYear()} />
      </div>

      <div className="card">
        <div className="card-body">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              marginBottom: 14,
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: 17 }}>納期が近い受注</h2>
              <p className="small muted" style={{ margin: "2px 0 0" }}>
                未完了の受注を納期順に表示しています
              </p>
            </div>
            <Link href="/orders" className="btn btn-secondary btn-sm">
              すべて見る
            </Link>
          </div>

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
                  <th style={{ textAlign: "right" }}>詳細</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent_orders.map((order, index) => (
                  <tr
                    key={order.id}
                    className="clickable-row"
                    onClick={() => setSelectedOrder(order)}
                  >
                    <td className="mono">{index + 1}</td>
                    <td className="mono">{order.order_no}</td>
                    <td>{order.customer_name}</td>
                    <td>{order.project_name || "—"}</td>
                    <td>{formatDate(order.due_date)}</td>
                    <td>
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="num">{yen(order.total_amount)}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedOrder(order);
                        }}
                      >
                        詳細
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {stats.recent_orders.length === 0 ? (
            <div className="empty">
              <div className="empty-title">まだ受注がありません</div>
              受注台帳から登録できます。
            </div>
          ) : null}
        </div>
      </div>

      <div className="home-graph-grid" style={{ marginTop: 28 }}>
        <div className="home-graph-column">
          <ReportView tabs={FORECAST_TABS} showHeader={false} showTabs={false} />
          <ReportView
            tabs={ORDER_TABS}
            showHeader={false}
            showTabs={false}
            filteredOrders={orders}
            onOrderSelect={setSelectedOrder}
          />
          <QuoteOriginChart
            mode="monthly"
            title="L加工と計測の売上割合（月別）"
            subtitle="月ごとの売上金額に占める、L加工と計測の割合です。割合と金額を切り替えられます。"
          />
        </div>
        <ReportView tabs={GANTT_TABS} showHeader={false} showTabs={false} />
      </div>

      <OrderDetailModal order={selectedOrder} onClose={() => setSelectedOrder(null)} />
    </>
  );
}

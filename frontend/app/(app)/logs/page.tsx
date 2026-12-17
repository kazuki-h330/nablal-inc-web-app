"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { apiFetch } from "@/lib/api";
import type { OperationLog } from "@/lib/types";

const ACTION_LABELS: Record<string, string> = {
  create_quote: "見積作成",
  update_quote: "見積更新",
  delete_quote: "見積削除",
  convert_quote_to_order: "見積→受注転記",
  create_order: "受注作成",
  update_order: "受注更新",
  delete_order: "受注削除",
  create_delivery: "納品作成",
  delete_delivery: "納品削除",
  create_invoice: "請求書作成",
  update_invoice: "請求書更新",
  delete_invoice: "請求書削除",
  create_sales: "売上登録",
  update_sales: "売上更新",
  delete_sales: "売上削除",
  ai_analyze: "AI図面解析",
  ai_estimate: "AI見積作成",
  data_import: "データ取込",
  create_user: "ユーザー作成",
  update_user: "ユーザー更新",
  reset_password: "パスワードリセット",
  change_password: "パスワード変更",
  update_avatar: "プロフィール画像変更",
};

const TARGET_ROUTES: Record<string, string> = {
  quote: "/quotes",
  order: "/orders",
  delivery: "/deliveries",
  invoice: "/invoices",
  sales: "/sales",
  ai_drawing: "/quotes",
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pageNumbers(current: number, total: number): number[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: number[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push(0);
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push(0);
  pages.push(total);
  return pages;
}

const ACTION_CATEGORIES: { label: string; actions: string[] }[] = [
  { label: "見積", actions: ["create_quote", "update_quote", "delete_quote", "convert_quote_to_order"] },
  { label: "受注", actions: ["create_order", "update_order", "delete_order"] },
  { label: "納品", actions: ["create_delivery", "delete_delivery"] },
  { label: "請求書", actions: ["create_invoice", "update_invoice", "delete_invoice"] },
  { label: "売上", actions: ["create_sales", "update_sales", "delete_sales"] },
  { label: "AI見積", actions: ["ai_analyze", "ai_estimate"] },
  { label: "ユーザー管理", actions: ["create_user", "update_user", "reset_password", "change_password", "update_avatar"] },
  { label: "その他", actions: ["data_import"] },
];

export default function LogsPage() {
  const router = useRouter();
  const [logs, setLogs] = useState<OperationLog[]>([]);
  const [action, setAction] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;

  async function load(p: number) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", String(pageSize));
      params.set("offset", String((p - 1) * pageSize));
      if (action) params.set("action", action);
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      const data = await apiFetch<{ items: OperationLog[]; total: number }>(
        `/logs?${params}`
      );
      setLogs(data.items);
      setTotal(data.total);
      setPage(p);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(1);
  }, []);

  function search() {
    load(1);
  }

  function handleRowClick(log: OperationLog) {
    if (!log.target_type || !log.target_id) return;
    if (log.action.startsWith("delete_")) return;
    const base = TARGET_ROUTES[log.target_type];
    if (!base) return;
    router.push(`${base}?id=${log.target_id}`);
  }

  function isClickable(log: OperationLog) {
    return !!(
      log.target_type &&
      log.target_id &&
      !log.action.startsWith("delete_") &&
      TARGET_ROUTES[log.target_type]
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">操作ログ</h1>
          <p className="page-subtitle">システム操作の記録と履歴</p>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <div className="search-bar">
            <select value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">すべての操作</option>
              {ACTION_CATEGORIES.map((cat) => (
                <optgroup key={cat.label} label={cat.label}>
                  {cat.actions.map((a) => (
                    <option key={a} value={a}>
                      {ACTION_LABELS[a] ?? a}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              placeholder="開始日"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              placeholder="終了日"
            />
            <button className="btn btn-primary btn-sm" type="button" onClick={search}>
              検索
            </button>
          </div>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : logs.length === 0 ? (
            <div className="empty">
              <div className="empty-title">操作ログがありません</div>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>日時</th>
                      <th>操作者</th>
                      <th>操作</th>
                      <th>対象</th>
                      <th>詳細</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => {
                      const clickable = isClickable(log);
                      return (
                        <tr
                          key={log.id}
                          onClick={() => handleRowClick(log)}
                          style={{ cursor: clickable ? "pointer" : "default" }}
                          className={clickable ? "log-row-clickable" : ""}
                        >
                          <td style={{ whiteSpace: "nowrap" }}>{fmtDate(log.created_at)}</td>
                          <td>{log.user_name || "—"}</td>
                          <td>
                            <span className="badge badge-open">
                              {ACTION_LABELS[log.action] ?? log.action}
                            </span>
                          </td>
                          <td>
                            {clickable ? (
                              <span className="log-target-link">
                                {log.target_label || log.target_type || "—"}
                              </span>
                            ) : (
                              log.target_label || log.target_type || "—"
                            )}
                          </td>
                          <td style={{ maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {log.detail || "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="pagination">
                  <span className="muted" style={{ fontSize: 12 }}>
                    全{total}件 / {page}ページ目
                  </span>
                  <div className="pagination-buttons">
                    <button
                      className="btn btn-secondary btn-sm pagination-page"
                      disabled={page <= 1}
                      onClick={() => load(page - 1)}
                    >
                      前へ
                    </button>
                    {pageNumbers(page, totalPages).map((p, i) =>
                      p === 0 ? (
                        <span key={`e${i}`} className="pagination-ellipsis">…</span>
                      ) : (
                        <button
                          key={p}
                          className={`btn btn-sm pagination-page${p === page ? " btn-primary" : " btn-secondary"}`}
                          onClick={() => load(p)}
                        >
                          {p}
                        </button>
                      )
                    )}
                    <button
                      className="btn btn-secondary btn-sm pagination-page"
                      disabled={page >= totalPages}
                      onClick={() => load(page + 1)}
                    >
                      次へ
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

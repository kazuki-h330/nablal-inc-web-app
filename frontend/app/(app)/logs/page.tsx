"use client";

import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/api";
import type { OperationLog } from "@/lib/types";

const ACTION_LABELS: Record<string, string> = {
  login: "ログイン",
  logout: "ログアウト",
  create_user: "ユーザー作成",
  update_user: "ユーザー更新",
  reset_password: "パスワードリセット",
  change_password: "パスワード変更",
  import_data: "データ取込",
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

export default function LogsPage() {
  const [logs, setLogs] = useState<OperationLog[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [action, setAction] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 50;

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
    apiFetch<string[]>("/logs/actions").then(setActions).catch(() => {});
  }, []);

  function search() {
    load(1);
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
              {actions.map((a) => (
                <option key={a} value={a}>
                  {ACTION_LABELS[a] ?? a}
                </option>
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
                      <th>IPアドレス</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => (
                      <tr key={log.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{fmtDate(log.created_at)}</td>
                        <td>{log.user_name || "—"}</td>
                        <td>
                          <span className="badge badge-open">
                            {ACTION_LABELS[log.action] ?? log.action}
                          </span>
                        </td>
                        <td>{log.target_label || log.target_type || "—"}</td>
                        <td style={{ maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {log.detail || "—"}
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {log.ip_address || "—"}
                        </td>
                      </tr>
                    ))}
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

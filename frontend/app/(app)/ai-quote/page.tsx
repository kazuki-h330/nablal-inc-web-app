"use client";

import { useCallback, useEffect, useState } from "react";

import AiDrawingLibrary from "@/components/AiDrawingLibrary";
import AiQuoteAnalysis from "@/components/AiQuoteAnalysis";
import { apiFetch } from "@/lib/api";
import { formatDateTime, usd } from "@/lib/aiQuote";
import { yen } from "@/lib/format";
import type { AiDrawingDetail, AiDrawingSummary, AiStatus, Customer } from "@/lib/types";

type Tab = "analyze" | "library" | "history";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "analyze", label: "新規図面から見積" },
  { key: "library", label: "過去図面ライブラリ" },
  { key: "history", label: "解析履歴" },
];

const CURRENT_KEY = "ai-quote-current";

export default function AiQuotePage() {
  const [tab, setTab] = useState<Tab>("analyze");
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [current, setCurrent] = useState<AiDrawingDetail | null>(null);
  const [history, setHistory] = useState<AiDrawingSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const loadStatus = useCallback(() => {
    apiFetch<AiStatus>("/ai-quote/status")
      .then((value) => {
        setStatus(value);
        setStatusError("");
      })
      .catch((err) => setStatusError(err instanceof Error ? err.message : "AI機能の状態を取得できませんでした。"));
  }, []);

  const loadHistory = useCallback(() => {
    setHistoryLoading(true);
    apiFetch<AiDrawingSummary[]>("/ai-quote/analyses?kind=analysis&limit=300")
      .then((rows) => {
        setHistory(rows);
        setHistoryError("");
      })
      .catch((err) => setHistoryError(err instanceof Error ? err.message : "履歴を読み込めませんでした。"))
      .finally(() => setHistoryLoading(false));
  }, []);

  useEffect(() => {
    loadStatus();
    apiFetch<Customer[]>("/customers")
      .then(setCustomers)
      .catch(() => setCustomers([]));
    // Reopen the analysis that was on screen before leaving the page.
    const saved = Number(window.sessionStorage.getItem(CURRENT_KEY));
    if (saved) {
      apiFetch<AiDrawingDetail>(`/ai-quote/analyses/${saved}`)
        .then(setCurrent)
        .catch(() => window.sessionStorage.removeItem(CURRENT_KEY));
    }
  }, [loadStatus]);

  useEffect(() => {
    if (tab === "history") loadHistory();
  }, [tab, loadHistory]);

  const changeCurrent = useCallback((detail: AiDrawingDetail | null) => {
    setCurrent(detail);
    if (detail) window.sessionStorage.setItem(CURRENT_KEY, String(detail.id));
    else window.sessionStorage.removeItem(CURRENT_KEY);
  }, []);

  async function openAnalysis(id: number) {
    try {
      changeCurrent(await apiFetch<AiDrawingDetail>(`/ai-quote/analyses/${id}`));
      setTab("analyze");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : "解析データを開けませんでした。");
    }
  }

  async function removeAnalysis(row: AiDrawingSummary) {
    const name = [row.title, row.drawing_no].filter(Boolean).join(" ") || row.file_name;
    if (!window.confirm(`「${name}」の解析結果を削除しますか？（紐付いた見積は削除されません）`)) return;
    try {
      await apiFetch(`/ai-quote/analyses/${row.id}`, { method: "DELETE" });
      setHistory((prev) => prev.filter((item) => item.id !== row.id));
      if (current?.id === row.id) changeCurrent(null);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI見積支援</h1>
          <p className="page-subtitle">
            新しい図面をAIが読み取り、過去の見積・納品実績・図面から似ている案件を探して、L加工見積の案を作成します。
          </p>
        </div>
        {status ? (
          <div className="ai-usage" title="Claude API の利用料金の目安です（実際の請求はAnthropicの管理画面で確認してください）">
            <span>今月のAI利用</span>
            <strong>
              {status.month_runs}回・約 {usd(status.month_cost_usd)}
            </strong>
            <span>モデル {status.model}</span>
          </div>
        ) : null}
      </div>

      {statusError ? <div className="alert alert-error">{statusError}</div> : null}
      {status && !status.enabled ? (
        <div className="alert alert-info">
          AI機能が未設定です。サーバーの環境変数 <code>ANTHROPIC_API_KEY</code> に貴社のClaude APIキーを設定すると、図面の読み取りと見積案の作成が使えるようになります。
          過去の解析結果とライブラリの閲覧・編集はこのままご利用いただけます。
        </div>
      ) : null}

      <div className="report-tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`report-tab${tab === item.key ? " active" : ""}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Panels stay mounted so a running AI request keeps its progress when switching tabs. */}
      <div hidden={tab !== "analyze"}>
        <AiQuoteAnalysis
          status={status}
          customers={customers}
          analysis={current}
          onAnalysisChange={changeCurrent}
          onUsage={loadStatus}
        />
      </div>

      <div hidden={tab !== "library"}>
        <AiDrawingLibrary status={status} customers={customers} onUsage={loadStatus} />
      </div>

      {tab === "history" ? (
        <div className="card ai-section">
          <div className="card-body">
            <div className="ai-section-head">
              <h2 className="ai-section-title">解析履歴（{history.length}件）</h2>
            </div>
            {historyError ? <div className="alert alert-error">{historyError}</div> : null}
            {historyLoading && history.length === 0 ? (
              <div className="empty">読み込み中…</div>
            ) : history.length === 0 ? (
              <div className="empty">
                <div className="empty-title">まだ解析した図面はありません</div>
                <div>「新規図面から見積」で図面を解析すると、ここに残ります。</div>
              </div>
            ) : (
              <div className="ai-table-scroll">
                <table className="ai-history-table">
                  <thead>
                    <tr>
                      <th>解析日時</th>
                      <th>品名・図番</th>
                      <th>図面ファイル</th>
                      <th>顧客</th>
                      <th className="num">数量</th>
                      <th className="num">推奨単価（AI）</th>
                      <th>見積</th>
                      <th className="num">AI費用</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row) => (
                      <tr key={row.id} className={current?.id === row.id ? "ai-referenced" : undefined}>
                        <td className="mono">{formatDateTime(row.created_at)}</td>
                        <td className="ai-cell-title">
                          <div>{row.title || "—"}</div>
                          {row.drawing_no ? <div className="mono ai-muted-small">{row.drawing_no}</div> : null}
                        </td>
                        <td className="ai-cell-detail">{row.file_name}</td>
                        <td>{row.customer_name || "—"}</td>
                        <td className="num">{row.quantity ?? "—"}</td>
                        <td className="num">{row.estimate_unit_mid ? yen(row.estimate_unit_mid) : "—"}</td>
                        <td className="mono">{row.quote_no || "—"}</td>
                        <td className="num">{usd(row.cost_usd)}</td>
                        <td>
                          <div className="ai-row-actions">
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={() => void openAnalysis(row.id)}
                            >
                              開く
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              onClick={() => void removeAnalysis(row)}
                            >
                              削除
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

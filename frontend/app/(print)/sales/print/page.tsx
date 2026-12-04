"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import PrintIssuer from "@/components/PrintIssuer";
import { apiFetch } from "@/lib/api";
import { customerDisplayName, estimatedNoteLines } from "@/lib/format";
import type { Customer, SalesRecord } from "@/lib/types";

function jpDate(value: string | null | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

export default function SalesPrintPage() {
  const [record, setRecord] = useState<SalesRecord | null>(null);
  const [contact, setContact] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) {
      setError("納品データが指定されていません。");
      setLoading(false);
      return;
    }
    Promise.all([
      apiFetch<SalesRecord>(`/analytics/sales/record/${id}`),
      apiFetch<Customer[]>("/customers"),
    ])
      .then(([data, customers]) => {
        setRecord(data);
        const customer = customers.find(
          (item) =>
            (data.customer_code && item.code === data.customer_code) ||
            item.name === data.customer_name ||
            item.display_name === data.customer_name ||
            customerDisplayName(item) === data.customer_name,
        );
        setContact(customer?.contact_name || "");
        setCustomerName(customer?.name || data.customer_name || "");
        document.title = `納品書_${data.customer_name || ""}_${data.completion_date || ""}`;
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "納品書の読み込みに失敗しました。"),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="invoice-print-page">読み込み中...</div>;
  if (error || !record) {
    return (
      <div className="invoice-print-page">
        <div className="alert alert-error">{error || "納品データが見つかりません。"}</div>
        <Link className="btn btn-secondary" href="/sales">
          納品台帳へ戻る
        </Link>
      </div>
    );
  }

  const notes = (record.notes || "")
    .split("\n")
    .filter((line) => !line.includes("納品連携"))
    .join("\n")
    .trim();
  const noteLines = estimatedNoteLines(notes, 55);
  const notesOnOwnPage = noteLines > 18;
  const notesMinHeight = Math.max(34, noteLines * 4.4 + 6);
  const totalPages = notesOnOwnPage ? 2 : 1;

  return (
    <div className="invoice-print-page">
      <div className="print-toolbar no-print">
        <Link className="btn btn-secondary" href="/sales">
          納品台帳へ戻る
        </Link>
        <button className="btn btn-primary" type="button" onClick={() => window.print()}>
          印刷 / PDF保存
        </button>
      </div>

      <div className="invoice-sheet quote-sheet">
        <div className="invoice-doc-head">
          <h1 className="invoice-title">納 品 書</h1>
          <div className="invoice-no">
            <span className="invoice-page-label invoice-page-label-right">
              1 / {totalPages} ページ
            </span>
          </div>
        </div>

        <div className="invoice-head">
          <div className="invoice-addressee">
            <div className="invoice-company-line">
              <span className="invoice-company">{customerName || record.customer_name || ""}</span>
              <span className="invoice-sama">御中</span>
            </div>
            <div className="invoice-contact">ご担当：{contact}　様</div>
            <div className="invoice-subject">件名：{record.item_name || ""}</div>
            <p className="invoice-lead">下記のとおり、納品いたしました。</p>
          </div>

          <PrintIssuer issueDate={jpDate(record.completion_date)} dateLabel="発行日" />
        </div>

        <table className="invoice-table" style={{ marginTop: "10mm" }}>
          <colgroup>
            <col style={{ width: "8%" }} />
            <col style={{ width: "15%" }} />
            <col style={{ width: "18%" }} />
            <col style={{ width: "50%" }} />
            <col style={{ width: "9%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>No.</th>
              <th>納品日</th>
              <th>注番</th>
              <th>品名・摘要</th>
              <th>数量</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ textAlign: "center" }}>1</td>
              <td style={{ textAlign: "center" }}>{jpDate(record.completion_date)}</td>
              <td>{record.customer_order_no || ""}</td>
              <td className="invoice-description">{record.item_name || ""}</td>
              <td className="invoice-quantity">
                <span className="invoice-qty">
                  <span className="invoice-qty-number">
                    {record.quantity.toLocaleString("ja-JP")}
                  </span>
                  <span className="invoice-unit">{record.unit || "個"}</span>
                </span>
              </td>
            </tr>
            {Array.from({ length: 9 }, (_, index) => (
              <tr key={`blank-${index}`}>
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>

        <div
          className="invoice-notes quote-notes-full"
          style={notesOnOwnPage ? undefined : { minHeight: `${notesMinHeight}mm` }}
        >
          <div className="invoice-notes-label">備考</div>
          <div className="invoice-notes-text">
            {notesOnOwnPage ? "備考は次ページに記載しています。" : notes}
          </div>
        </div>

        <div className="invoice-footer">
          <span>有限会社 Nablal</span>
          <span>登録番号 T1-1400-0205-3956</span>
        </div>
      </div>

      {notesOnOwnPage ? (
        <div className="invoice-sheet invoice-notes-sheet quote-sheet">
          <div className="invoice-doc-head">
            <h1 className="invoice-title">備　考</h1>
            <div className="invoice-no">
              <span className="invoice-page-label invoice-page-label-right">
                {totalPages} / {totalPages} ページ
              </span>
            </div>
          </div>
          <div className="invoice-notes-sheet-meta">
            <div>{customerName || record.customer_name || ""}　御中</div>
            <div>件名：{record.item_name || ""}</div>
          </div>
          <div className="invoice-notes-full">{notes}</div>
          <div className="invoice-footer">
            <span>有限会社 Nablal</span>
            <span>登録番号 T1-1400-0205-3956</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

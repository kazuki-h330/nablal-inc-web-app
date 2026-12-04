"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import PrintIssuer from "@/components/PrintIssuer";
import { apiFetch } from "@/lib/api";
import { estimatedNoteLines, yen } from "@/lib/format";
import type { Quote } from "@/lib/types";

function jpDate(value: string | null | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

export default function QuotePrintPage() {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) {
      setError("見積が指定されていません。");
      setLoading(false);
      return;
    }
    apiFetch<Quote>(`/quotes/${id}`)
      .then((data) => {
        setQuote(data);
        document.title = `見積書_${data.customer_name}_${data.quote_no}`;
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "見積書の読み込みに失敗しました。"),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="invoice-print-page">読み込み中...</div>;
  if (error || !quote) {
    return (
      <div className="invoice-print-page">
        <div className="alert alert-error">{error || "見積書が見つかりません。"}</div>
        <Link className="btn btn-secondary" href="/quotes">
          見積一覧へ戻る
        </Link>
      </div>
    );
  }

  const rawNotes = (quote.notes || "").trim();
  const printableNotes =
    !rawNotes ||
    rawNotes === "L加工" ||
    rawNotes === "3D" ||
    rawNotes.startsWith("条件見積（") ||
    rawNotes.startsWith("時間チャージ ")
      ? ""
      : rawNotes;

  const rows: Array<(typeof quote.lines)[number] | null> = [...quote.lines];
  while (rows.length < 10) rows.push(null);

  const noteLines = estimatedNoteLines(printableNotes, 55);
  const notesOnOwnPage = noteLines > 18;
  const notesMinHeight = Math.max(34, noteLines * 4.4 + 6);
  const totalPages = notesOnOwnPage ? 2 : 1;

  return (
    <div className="invoice-print-page">
      <div className="print-toolbar no-print">
        <Link className="btn btn-secondary" href="/quotes">
          見積一覧へ戻る
        </Link>
        <button className="btn btn-primary" type="button" onClick={() => window.print()}>
          印刷 / PDF保存
        </button>
      </div>

      <div className="invoice-sheet quote-sheet">
        <div className="invoice-doc-head">
          <h1 className="invoice-title">御 見 積 書</h1>
          <div className="invoice-no">
            見積番号：{quote.quote_no}
            <span className="invoice-page-label invoice-page-label-right">
              1 / {totalPages} ページ
            </span>
          </div>
        </div>

        <div className="invoice-head">
          <div className="invoice-addressee">
            <div className="invoice-company-line">
              <span className="invoice-company">{quote.customer_name}</span>
              <span className="invoice-sama">御中</span>
            </div>
            <div className="invoice-contact">ご担当：{quote.contact_person || ""}　様</div>
            <div className="invoice-subject">件名：{quote.project_name || ""}</div>
            <p className="invoice-lead">下記のとおり、お見積り申し上げます。</p>
          </div>

          <PrintIssuer issueDate={jpDate(quote.quote_date)} dateLabel="見積日" />
        </div>

        <div className="invoice-amount-row quote-amount-row">
          <span className="invoice-amount-label">御見積金額</span>
          <strong className="invoice-amount-value">{yen(quote.total_amount)}-</strong>
        </div>

        <table className="invoice-table">
          <colgroup>
            <col style={{ width: "7%" }} />
            <col style={{ width: "55%" }} />
            <col style={{ width: "10%" }} />
            <col style={{ width: "14%" }} />
            <col style={{ width: "14%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>No.</th>
              <th>内容</th>
              <th>数量</th>
              <th>単価</th>
              <th>金額</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((line, index) => (
              <tr key={line?.id ?? `blank-${index}`}>
                <td style={{ textAlign: "center" }}>{line ? index + 1 : ""}</td>
                <td className="invoice-description">
                  {line?.description || line?.item_name || ""}
                </td>
                <td className="invoice-quantity">
                  {line ? (
                    <span className="invoice-qty">
                      <span className="invoice-qty-number">
                        {line.quantity.toLocaleString("ja-JP")}
                      </span>
                      <span className="invoice-unit">{quote.unit || "個"}</span>
                    </span>
                  ) : null}
                </td>
                <td className="invoice-number">{line ? yen(line.unit_price) : ""}</td>
                <td className="invoice-number">{line ? yen(line.line_total) : ""}</td>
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
            {notesOnOwnPage ? "備考は次ページに記載しています。" : printableNotes}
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
              見積番号：{quote.quote_no}
<span className="invoice-page-label invoice-page-label-right">
                {totalPages} / {totalPages} ページ
              </span>
            </div>
          </div>
          <div className="invoice-notes-sheet-meta">
            <div>{quote.customer_name} 御中</div>
            <div>件名:{quote.project_name || ""}</div>
          </div>
          <div className="invoice-notes-full">{printableNotes}</div>
          <div className="invoice-footer">
            <span>有限会社 Nablal</span>
            <span>登録番号 T1-1400-0205-3956</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

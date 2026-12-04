"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import PrintIssuer from "@/components/PrintIssuer";
import { apiFetch } from "@/lib/api";
import { estimatedNoteLines, yen } from "@/lib/format";
import type { Invoice, InvoiceLine } from "@/lib/types";

const LINES_PER_PAGE = 15;

function linesPerPage(lines: InvoiceLine[]): number {
  const longest = lines.reduce(
    (max, line) => Math.max(max, (line.description || "").length),
    0,
  );
  if (longest > 100) return 7;
  if (longest > 55) return 8;
  return LINES_PER_PAGE;
}

function jpDate(value: string | null | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function slashDate(value: string | null | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${year}/${Number(month)}/${Number(day)}`;
}

function splitPages(lines: InvoiceLine[], perPage: number): InvoiceLine[][] {
  if (lines.length === 0) return [[]];
  const pages: InvoiceLine[][] = [];
  for (let index = 0; index < lines.length; index += perPage) {
    pages.push(lines.slice(index, index + perPage));
  }
  return pages;
}

const NOTES_BASE_LINES = 12;

export default function InvoicePrintPage() {
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("id");
    if (!id) {
      setError("請求書が指定されていません。");
      setLoading(false);
      return;
    }
    apiFetch<Invoice>(`/invoices/${id}`)
      .then((data) => {
        setInvoice(data);
        document.title = `請求書_${data.customer_name}_${data.issue_date}`;
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "請求書の読み込みに失敗しました。"),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="invoice-print-page">読み込み中...</div>;
  }

  if (error || !invoice) {
    return (
      <div className="invoice-print-page">
        <div className="alert alert-error">{error || "請求書が見つかりません。"}</div>
        <Link className="btn btn-secondary" href="/invoices">
          請求書一覧へ戻る
        </Link>
      </div>
    );
  }

  const perPage = linesPerPage(invoice.lines);
  const pages = splitPages(invoice.lines, perPage);
  const notes = invoice.notes || "";
  const noteLines = estimatedNoteLines(notes);
  const lastPageUsed = pages[pages.length - 1]?.length ?? 0;
  const notesCapacity = NOTES_BASE_LINES + Math.max(0, perPage - lastPageUsed);
  const notesOnOwnPage = noteLines > notesCapacity;
  const totalPages = pages.length + (notesOnOwnPage ? 1 : 0);
  const notesMinHeight = Math.max(26, noteLines * 4.4 + 6);
  const staffName = (invoice.contact_name || "").split("|")[0].trim();
  const hasStaff = staffName.length > 0;

  return (
    <div className="invoice-print-page">
      <div className="print-toolbar no-print">
        <Link className="btn btn-secondary" href="/invoices">
          請求書一覧へ戻る
        </Link>
        <button className="btn btn-primary" type="button" onClick={() => window.print()}>
          印刷 / PDF保存
        </button>
      </div>

      {pages.map((pageLines, pageIndex) => {
        const isFirst = pageIndex === 0;
        const isLast = pageIndex === pages.length - 1;
        const pageNumber = pageIndex + 1;
        const tableRows: Array<InvoiceLine | null> = isLast
          ? pageLines
          : [
              ...pageLines,
              ...Array.from({ length: perPage - pageLines.length }, () => null),
            ];

        return (
          <div className="invoice-sheet" key={`invoice-page-${pageIndex}`}>
            {isFirst ? (
              <>
                <div className="invoice-doc-head">
                  <h1 className="invoice-title">請　求　書</h1>
                  <div className="invoice-no">
                    請求書番号：{invoice.invoice_no}
                    <span className="invoice-page-label invoice-page-label-right">
                      {pageNumber} / {totalPages} ページ
                    </span>
                  </div>
                </div>

                <div className="invoice-head">
                  <div className="invoice-addressee">
                    <div className="invoice-company-line">
                      <span className="invoice-company">{invoice.customer_name}</span>
                      <span className="invoice-sama">御中</span>
                    </div>
                    <div className="invoice-contact">
                      ご担当：{invoice.contact_name?.split("|")[0] || ""}　様
                    </div>
                    <div className="invoice-subject">件名：{invoice.subject || ""}</div>
                    <p className="invoice-lead">下記のとおり、ご請求申し上げます。</p>
                  </div>

                  <PrintIssuer issueDate={jpDate(invoice.issue_date)} showBank />
                </div>

                <div className="invoice-meta">
                  <div className="invoice-terms">
                    <div>
                      <span>受渡場所：</span>
                      <span className="invoice-line-value">
                        {invoice.delivery_place || "ご指定のとおり"}
                      </span>
                    </div>
                    <div>
                      <span>取引方法：</span>
                      <span className="invoice-line-value">
                        {invoice.transaction_method || "ご指定のとおり"}
                      </span>
                    </div>
                  </div>
                  <div className="invoice-amount-block">
                    <div className="invoice-amount-row">
                      <span className="invoice-amount-label">ご請求金額（税込）</span>
                      <strong className="invoice-amount-value">{yen(invoice.total_amount)}-</strong>
                    </div>
                    <div className="invoice-amount-breakdown">
                      小計 {yen(invoice.subtotal)}　／　消費税 {yen(invoice.tax_amount)}
                    </div>
                    <div className="invoice-registration">
                      登録番号　{invoice.registration_number || ""}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="invoice-doc-head invoice-cont-head">
                <div>
                  <div className="invoice-cont-customer">{invoice.customer_name}　御中</div>
                  <div className="invoice-cont-subject">件名：{invoice.subject || ""}</div>
                </div>
                <div className="invoice-cont-meta">
                  <div>請求書番号：{invoice.invoice_no}</div>
                  <div>
                    {pageNumber} / {totalPages} ページ
                  </div>
                </div>
              </div>
            )}

            <table className="invoice-table">
              <colgroup>
                {hasStaff ? (
                  <>
                    <col style={{ width: "11%" }} />
                    <col style={{ width: "31%" }} />
                    <col style={{ width: "7%" }} />
                    <col style={{ width: "12%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: "11%" }} />
                    <col style={{ width: "13%" }} />
                  </>
                ) : (
                  <>
                    <col style={{ width: "12%" }} />
                    <col style={{ width: "35%" }} />
                    <col style={{ width: "8%" }} />
                    <col style={{ width: "13%" }} />
                    <col style={{ width: "17%" }} />
                    <col style={{ width: "15%" }} />
                  </>
                )}
              </colgroup>
              <thead>
                <tr>
                  <th>日付</th>
                  <th>摘要</th>
                  <th>数量</th>
                  <th>単価</th>
                  <th>金額</th>
                  <th>伝票№</th>
                  {hasStaff ? <th>ご担当</th> : null}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((line, index) => (
                  <tr key={line?.id ?? `blank-${pageIndex}-${index}`}>
                    <td>{line ? slashDate(line.line_date) : ""}</td>
                    <td className="invoice-description">{line?.description || ""}</td>
                    <td className="invoice-quantity">
                      {line ? (
                        <span className="invoice-qty">
                          <span className="invoice-qty-number">
                            {line.quantity.toLocaleString("ja-JP")}
                          </span>
                          <span className="invoice-unit">{line.unit}</span>
                        </span>
                      ) : null}
                    </td>
                    <td className="invoice-number">{line ? yen(line.unit_price) : ""}</td>
                    <td className="invoice-number">{line ? yen(line.amount) : ""}</td>
                    <td className="invoice-slip">{line?.slip_no || ""}</td>
                    {hasStaff && index === 0 ? (
                      <td className="invoice-staff" rowSpan={tableRows.length}>
                        {staffName}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>

            {isLast ? (
              <>
                <div className="invoice-bottom">
                  <div className="invoice-totals">
                    <div>
                      <span>小計</span>
                      <strong>{yen(invoice.subtotal)}</strong>
                    </div>
                    <div>
                      <span>消費税({invoice.tax_rate}%)</span>
                      <strong>{yen(invoice.tax_amount)}</strong>
                    </div>
                    <div>
                      <span>端数処理</span>
                      <strong>{yen(invoice.rounding)}</strong>
                    </div>
                  </div>
                  <div
                    className="invoice-notes"
                    style={notesOnOwnPage ? undefined : { minHeight: `${notesMinHeight}mm` }}
                  >
                    <div className="invoice-notes-label">備考</div>
                    <div className="invoice-notes-text">
                      {notesOnOwnPage ? "備考は次ページに記載しています。" : notes}
                    </div>
                  </div>
                </div>
<div className="invoice-footer">
                  <span>有限会社 Nablal</span>
                  <span>登録番号 {invoice.registration_number || ""}</span>
                </div>
              </>
            ) : (
              <>
                <div className="invoice-continued">(次ページへ続く)</div>
                <div className="invoice-footer">
                  <span>有限会社 Nablal</span>
                  <span>登録番号 {invoice.registration_number || ""}</span>
                </div>
              </>
            )}
          </div>
        );
      })}

      {notesOnOwnPage ? (
        <div className="invoice-sheet invoice-notes-sheet">
          <div className="invoice-doc-head">
            <h1 className="invoice-title">備　考</h1>
            <div className="invoice-no">
              請求書番号：{invoice.invoice_no}
<span className="invoice-page-label invoice-page-label-right">{totalPages} / {totalPages} ページ</span>
            </div>
          </div>
          <div className="invoice-notes-sheet-meta">
            <div>{invoice.customer_name} 御中</div>
            <div>件名:{invoice.subject || ""}</div>
          </div>
          <div className="invoice-notes-full">{notes}</div>
          <div className="invoice-footer">
            <span>有限会社 Nablal</span>
            <span>登録番号 {invoice.registration_number || ""}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

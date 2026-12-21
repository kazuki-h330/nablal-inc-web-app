"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import PrintIssuer from "@/components/PrintIssuer";
import { apiFetch } from "@/lib/api";
import { estimatedNoteLines, formatDate, yen } from "@/lib/format";
import type { Quote } from "@/lib/types";

function jpDate(value: string | null | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

// Notes worth printing: the automatic labels the forms write ("L加工", "条件見積（…" etc.) are left out.
function printableNotes(quote: Quote): string {
  const raw = (quote.notes || "").trim();
  if (
    !raw ||
    raw === "L加工" ||
    raw === "3D" ||
    raw.startsWith("条件見積（") ||
    raw.startsWith("時間チャージ ")
  ) {
    return "";
  }
  return raw;
}

// ?id=12 prints one quote; ?ids=12,15 prints several quotes of one customer as one 見積書.
function idsFromUrl(): number[] {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("ids") || params.get("id") || "";
  const ids = raw
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
  return [...new Set(ids)];
}

function joinQuoteNos(nos: string[]): string {
  if (nos.length <= 3) return nos.join("・");
  return `${nos.slice(0, 3).join("・")} ほか${nos.length - 3}件`;
}

function distinct(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export default function QuotePrintPage() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [candidates, setCandidates] = useState<Quote[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [search, setSearch] = useState("");
  const [pickerError, setPickerError] = useState("");

  async function load(ids: number[]) {
    setLoading(true);
    setError("");
    try {
      const loaded = await Promise.all(ids.map((id) => apiFetch<Quote>(`/quotes/${id}`)));
      if (new Set(loaded.map((quote) => quote.customer_id)).size > 1) {
        throw new Error("まとめられるのは、同じ顧客の見積だけです。");
      }
      setQuotes(loaded);
      document.title = `見積書_${loaded[0].customer_name}_${loaded
        .map((quote) => quote.quote_no)
        .join("_")}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積書の読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const ids = idsFromUrl();
    if (ids.length === 0) {
      setError("見積が指定されていません。");
      setLoading(false);
      return;
    }
    load(ids);
  }, []);

  // Change which quotes are printed; the address keeps them, so reloading shows the same 見積書.
  function showQuotes(ids: number[]) {
    window.history.replaceState(null, "", `${window.location.pathname}?ids=${ids.join(",")}`);
    load(ids);
  }

  async function openPicker() {
    setPickerOpen(true);
    setPicked([]);
    setSearch("");
    setPickerError("");
    if (candidates !== null) return;
    try {
      setCandidates(await apiFetch<Quote[]>("/quotes"));
    } catch (err) {
      setPickerError(err instanceof Error ? err.message : "見積一覧の読み込みに失敗しました。");
    }
  }

  const includedIds = quotes.map((quote) => quote.id);
  // The same customer's other quotes, newest first (the list endpoint's order).
  const options = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const included = new Set(quotes.map((quote) => quote.id));
    return (candidates || []).filter(
      (quote) =>
        quote.customer_id === quotes[0]?.customer_id &&
        !included.has(quote.id) &&
        (!needle ||
          quote.quote_no.toLowerCase().includes(needle) ||
          (quote.project_name || "").toLowerCase().includes(needle)),
    );
  }, [candidates, quotes, search]);

  if (loading) return <div className="invoice-print-page">読み込み中...</div>;
  if (error || quotes.length === 0) {
    return (
      <div className="invoice-print-page">
        <div className="alert alert-error">{error || "見積書が見つかりません。"}</div>
        <Link className="btn btn-secondary" href="/quotes">
          見積一覧へ戻る
        </Link>
      </div>
    );
  }

  const first = quotes[0];
  const quoteNoText = joinQuoteNos(quotes.map((quote) => quote.quote_no));
  const subject = distinct(quotes.map((quote) => quote.project_name || "")).join("／");
  const contact = quotes.map((quote) => quote.contact_person || "").find((value) => value.trim()) || "";
  const quoteDate = quotes.map((quote) => quote.quote_date).sort().pop();
  const notesText = distinct(quotes.map(printableNotes)).join("\n\n");

  type PrintLine = {
    key: string;
    description: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    lineTotal: number;
  };
  // Excel-imported quotes store the time charge as the line's unit price and the 見積金額 for one
  // piece as its amount (the client confirmed 2026-12-19: SB300-L1, 5個 × ¥71,000 = ¥355,000),
  // so their lines print as 見積金額 × 数量.
  const lines: PrintLine[] = quotes.flatMap((quote) =>
    quote.lines.map((line) => {
      const imported = quote.source === "legacy";
      return {
        key: `${quote.id}-${line.id}`,
        description: line.description || line.item_name || "",
        quantity: line.quantity,
        unit: quote.unit || "個",
        unitPrice: imported ? line.line_total : line.unit_price,
        lineTotal: imported ? line.line_total * line.quantity : line.line_total,
      };
    }),
  );
  const totalAmount = quotes.reduce(
    (sum, quote) =>
      sum +
      (quote.source === "legacy"
        ? lines
            .filter((line) => line.key.startsWith(`${quote.id}-`))
            .reduce((quoteSum, line) => quoteSum + line.lineTotal, 0)
        : quote.total_amount),
    0,
  );
  const rows: Array<PrintLine | null> = [...lines];
  while (rows.length < 10) rows.push(null);

  const noteLines = estimatedNoteLines(notesText, 55);
  const notesOnOwnPage = noteLines > 18;
  const notesMinHeight = Math.max(34, noteLines * 4.4 + 6);
  const totalPages = notesOnOwnPage ? 2 : 1;

  return (
    <div className="invoice-print-page">
      <div className="print-toolbar no-print">
        <Link className="btn btn-secondary" href="/quotes">
          見積一覧へ戻る
        </Link>
        <div className="print-toolbar-actions">
          <button className="btn btn-secondary" type="button" onClick={openPicker}>
            見積を追加してまとめる
          </button>
          <button className="btn btn-primary" type="button" onClick={() => window.print()}>
            印刷 / PDF保存
          </button>
        </div>
      </div>

      {quotes.length > 1 ? (
        <div className="quote-merge-bar no-print">
          <span className="quote-merge-label">まとめている見積（{quotes.length}件）</span>
          {quotes.map((quote) => (
            <span className="quote-merge-chip" key={quote.id}>
              {quote.quote_no}
              {quote.project_name ? `　${quote.project_name}` : ""}
              <button
                type="button"
                className="quote-merge-remove"
                onClick={() => showQuotes(includedIds.filter((id) => id !== quote.id))}
                aria-label={`${quote.quote_no}をこの見積書から外す`}
                title="この見積書から外す"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {pickerOpen ? (
        <div className="quote-merge-picker no-print">
          <div className="quote-merge-picker-head">
            <strong>{first.customer_name} の見積を追加</strong>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="見積番号・品名で絞り込み"
              aria-label="見積番号・品名で絞り込み"
            />
          </div>
          {pickerError ? <div className="alert alert-error">{pickerError}</div> : null}
          {candidates === null && !pickerError ? (
            <div className="small muted">読み込み中...</div>
          ) : options.length === 0 ? (
            <div className="small muted">追加できる見積がありません。</div>
          ) : (
            <div className="quote-merge-list">
              <table>
                <thead>
                  <tr>
                    <th />
                    <th>見積日</th>
                    <th>見積番号</th>
                    <th>品名</th>
                    <th className="num">数量</th>
                    <th className="num">見積金額</th>
                  </tr>
                </thead>
                <tbody>
                  {options.map((quote) => {
                    const checked = picked.includes(quote.id);
                    const toggle = () =>
                      setPicked((prev) =>
                        checked ? prev.filter((id) => id !== quote.id) : [...prev, quote.id],
                      );
                    return (
                      <tr key={quote.id} className={checked ? "selected" : undefined} onClick={toggle}>
                        <td>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={toggle}
                            onClick={(event) => event.stopPropagation()}
                            aria-label={`${quote.quote_no}を追加`}
                          />
                        </td>
                        <td>{formatDate(quote.quote_date)}</td>
                        <td className="mono">{quote.quote_no}</td>
                        <td>{quote.project_name || "—"}</td>
                        <td className="num">{(quote.quantity ?? 1).toLocaleString("ja-JP")}</td>
                        <td className="num">{yen(quote.total_amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="quote-merge-actions">
            <span className="small muted">選んだ順に、明細の下へ追加されます。</span>
            <button className="btn btn-secondary" type="button" onClick={() => setPickerOpen(false)}>
              キャンセル
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={picked.length === 0}
              onClick={() => {
                setPickerOpen(false);
                showQuotes([...includedIds, ...picked]);
              }}
            >
              選んだ見積を追加（{picked.length}件）
            </button>
          </div>
        </div>
      ) : null}

      <div className="invoice-sheet quote-sheet">
        <div className="invoice-doc-head">
          <h1 className="invoice-title">御 見 積 書</h1>
          <div className="invoice-no">
            見積番号：{quoteNoText}
            <span className="invoice-page-label invoice-page-label-right">
              1 / {totalPages} ページ
            </span>
          </div>
        </div>

        <div className="invoice-head">
          <div className="invoice-addressee">
            <div className="invoice-company-line">
              <span className="invoice-company">{first.customer_name}</span>
              <span className="invoice-sama">御中</span>
            </div>
            <div className="invoice-contact">ご担当：{contact}　様</div>
            <div className="invoice-subject">件名：{subject}</div>
            <p className="invoice-lead">下記のとおり、お見積り申し上げます。</p>
          </div>

          <PrintIssuer issueDate={jpDate(quoteDate)} dateLabel="見積日" />
        </div>

        <div className="invoice-amount-row quote-amount-row">
          <span className="invoice-amount-label">御見積金額（税別）</span>
          <strong className="invoice-amount-value">{yen(totalAmount)}-</strong>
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
              <tr key={line?.key ?? `blank-${index}`}>
                <td style={{ textAlign: "center" }}>{line ? index + 1 : ""}</td>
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
                <td className="invoice-number">{line ? yen(line.unitPrice) : ""}</td>
                <td className="invoice-number">{line ? yen(line.lineTotal) : ""}</td>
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
            {notesOnOwnPage ? "備考は次ページに記載しています。" : notesText}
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
              見積番号：{quoteNoText}
              <span className="invoice-page-label invoice-page-label-right">
                {totalPages} / {totalPages} ページ
              </span>
            </div>
          </div>
          <div className="invoice-notes-sheet-meta">
            <div>{first.customer_name} 御中</div>
            <div>件名:{subject}</div>
          </div>
          <div className="invoice-notes-full">{notesText}</div>
          <div className="invoice-footer">
            <span>有限会社 Nablal</span>
            <span>登録番号 T1-1400-0205-3956</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

"use client";

// Shown inside the 受注 and 納品 forms when saving might enter the same order twice
// (lib/quoteTransfer.ts):
// - "rows": a quote is being transferred, and the ledger already has rows of that customer and
//   品名 entered by hand. Tie the quote to one of them, or add a new row.
// - "quotes": a row is being entered by hand, and that customer and 品名 have accepted quotes not
//   transferred yet. Save it as one quote's transfer, or save it on its own.

import { formatDate, yen } from "@/lib/format";
import type { QuoteMatch, TransferRow } from "@/lib/types";

type Common = {
  ledger: "受注台帳" | "納品台帳";
  busy: boolean;
  onBack: () => void;
};

type Props =
  | (Common & {
      mode: "rows";
      quoteNo: string;
      rows: TransferRow[];
      onLink: (row: TransferRow) => void;
      onCreate: () => void;
    })
  | (Common & {
      mode: "quotes";
      quotes: QuoteMatch[];
      onTransfer: (quote: QuoteMatch) => void;
      onSkip: () => void;
    });

export default function TransferCheckPanel(props: Props) {
  const { ledger, busy, onBack } = props;
  if (props.mode === "rows") {
    return (
      <div className="transfer-check" role="alert">
        <strong className="transfer-check-title">同じ顧客・品名の行が{ledger}にあります</strong>
        <p className="transfer-check-text">
          直接入力された行と同じ受注かもしれません。見積 {props.quoteNo} をその行に紐づけるか、新しく登録するかを選んでください。
        </p>
        <ul className="transfer-check-list">
          {props.rows.map((row) => (
            <li key={`${row.kind}-${row.id}`} className="transfer-check-item">
              <div className="transfer-check-facts">
                <span>{formatDate(row.day)}</span>
                <span className="transfer-check-name">{row.label}</span>
                <span>数量 {row.quantity.toLocaleString("ja-JP")}</span>
                <span>{yen(row.amount)}</span>
              </div>
              <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={() => props.onLink(row)}>
                この行に紐づける
              </button>
            </li>
          ))}
        </ul>
        <div className="transfer-check-actions">
          <button className="btn btn-secondary" type="button" disabled={busy} onClick={onBack}>
            戻る
          </button>
          <button className="btn btn-primary" type="button" disabled={busy} onClick={props.onCreate}>
            {busy ? "保存中..." : "新しく登録する"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="transfer-check" role="alert">
      <strong className="transfer-check-title">まだ転記されていない受注見積があります</strong>
      <p className="transfer-check-text">
        同じ顧客・品名の見積が「受注」になっています。この見積から転記しますか？
      </p>
      <ul className="transfer-check-list">
        {props.quotes.map((quote) => (
          <li key={quote.id} className="transfer-check-item">
            <div className="transfer-check-facts">
              <span className="mono">{quote.quote_no}</span>
              <span>{formatDate(quote.quote_date)}</span>
              <span className="transfer-check-name">{quote.project_name || "—"}</span>
              {quote.quantity != null ? <span>数量 {quote.quantity.toLocaleString("ja-JP")}</span> : null}
              <span>{yen(quote.total_amount)}</span>
              {quote.judgment ? <span>{quote.judgment}</span> : null}
            </div>
            <button className="btn btn-primary btn-sm" type="button" disabled={busy} onClick={() => props.onTransfer(quote)}>
              この見積から転記して保存
            </button>
          </li>
        ))}
      </ul>
      <div className="transfer-check-actions">
        <button className="btn btn-secondary" type="button" disabled={busy} onClick={onBack}>
          戻る
        </button>
        <button className="btn btn-secondary" type="button" disabled={busy} onClick={props.onSkip}>
          {busy ? "保存中..." : `見積とは関係なく${ledger}に保存`}
        </button>
      </div>
    </div>
  );
}

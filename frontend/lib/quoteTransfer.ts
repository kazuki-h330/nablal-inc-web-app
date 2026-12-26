// 見積 → 受注台帳 / 納品台帳 転記 (client request 2026-12-26; backend: quote_transfer.py).
//
// Setting a quote's 判定 to 受注 or 特急受注 asks where it goes (受注台帳へ転記 / 納品台帳へ転記 /
// 転記しない). The chosen ledger's form opens filled in from the quote (/orders?from_quote=ID,
// /sales?from_quote=ID), and the row saved there keeps the quote, so a quote is transferred once.

import type { ItemOption } from "./itemOptions";
import type { Quote } from "./types";

export const JUDGMENT_OPTIONS = ["受注", "特急受注", "失注", "保留", "見積辞退", "断り見積"];

export const JUDGMENT_STATUS: Record<string, string> = {
  受注: "accepted",
  特急受注: "accepted",
  失注: "rejected",
  保留: "on_hold",
  見積辞退: "rejected",
  断り見積: "rejected",
};

export function isAcceptedJudgment(judgment: string | null | undefined): boolean {
  return judgment === "受注" || judgment === "特急受注";
}

/** The query parameter the 受注台帳 and 納品台帳 pages open a transfer from. */
export const FROM_QUOTE_PARAM = "from_quote";

/** A 品名 for comparing: full-width/half-width, spaces and letter case ignored (as the server). */
export function nameKey(value: string | null | undefined): string {
  return (value || "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

/**
 * The customer's 品名 (納品台帳 spelling) a quote's 品名 is, if any: the line's own item first,
 * then the same text in another width, spacing or case. Null when none is found: the form then
 * asks for a 品名 to be picked, as 受注残 only counts 納品 rows of exactly the same 品名.
 */
export function matchQuoteItem(options: ItemOption[], quote: Quote): string | null {
  const names = [...quote.lines.map((line) => line.description || line.item_name), quote.project_name];
  for (const line of quote.lines) {
    if (!line.item_id) continue;
    const same = options.filter((option) => option.item.id === line.item_id);
    const exact = same.find((option) => nameKey(option.name) === nameKey(line.description || line.item_name));
    if (exact || same[0]) return (exact || same[0]).name;
  }
  for (const name of names) {
    const key = nameKey(name);
    if (!key) continue;
    const found = options.find((option) => nameKey(option.name) === key);
    if (found) return found.name;
  }
  return null;
}

/** The 品名 a quote is for, as shown to the user. */
export function quoteItemLabel(quote: Quote): string {
  return quote.project_name || quote.lines[0]?.description || quote.lines[0]?.item_name || quote.quote_no;
}

/** What a quote's transfer is, in words: 「受注台帳 ORD-2026-0012」. */
export function transferLabel(quote: Quote): string {
  if (!quote.transfer) return "";
  const ledger = quote.transfer.kind === "order" ? "受注台帳" : "納品台帳";
  return `${ledger} ${quote.transfer.label}`;
}

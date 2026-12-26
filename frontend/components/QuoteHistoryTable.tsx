"use client";

import { useMemo, useState } from "react";

import Pagination from "@/components/Pagination";
import { customerDisplayName, formatDate, shortCustomerName, yen } from "@/lib/format";
import type { Customer, Quote } from "@/lib/types";

const PAGE_SIZE = 30;

const STATUS_LABELS: Record<string, string> = {
  draft: "下書き",
  sent: "提出済み",
  accepted: "受注",
  rejected: "失注",
  on_hold: "保留",
};

const JUDGMENT_ORDER = ["受注", "特急受注", "失注", "保留", "下書き", "提出済み"];

type FilterState = {
  query: string;
  customer: string;
  quantity: string;
  judgment: string;
  size: string;
  competitor: string;
  chuck: string;
  businessModel: string;
  difficulty: string;
  dueTerm: string;
  busy: string;
  trackRecord: string;
  machine: string;
  software: string;
};

const EMPTY_FILTERS: FilterState = {
  query: "",
  customer: "",
  quantity: "",
  judgment: "",
  size: "",
  competitor: "",
  chuck: "",
  businessModel: "",
  difficulty: "",
  dueTerm: "",
  busy: "",
  trackRecord: "",
  machine: "",
  software: "",
};

function uniqueValues(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => (value ?? "").trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, "ja"),
  );
}

function quoteJudgment(quote: Quote): string {
  return quote.judgment || STATUS_LABELS[quote.status] || quote.status;
}

function judgmentClass(judgment: string): string {
  if (judgment === "受注") return "judgment-won";
  if (judgment === "特急受注") return "judgment-urgent";
  if (judgment === "失注" || judgment === "見積辞退" || judgment === "断り見積") {
    return "judgment-lost";
  }
  if (judgment === "保留") return "judgment-hold";
  return "judgment-neutral";
}

function quoteQuantity(quote: Quote): number {
  return quote.quantity ?? quote.lines[0]?.quantity ?? 0;
}

export default function QuoteHistoryTable({
  quotes,
  customers = [],
  quoteType,
  onSelect,
  onCopy,
}: {
  quotes: Quote[];
  customers?: Customer[];
  quoteType: "L加工" | "3D";
  onSelect: (quote: Quote) => void;
  /** Start a new quote from this one (複製). Adds a button to each row. */
  onCopy?: (quote: Quote) => void;
}) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);

  function setFilter<K extends keyof FilterState>(key: K, value: FilterState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }

  const customerById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  /** Full customer name, as in the 顧客マスタ filter. */
  const quoteCustomerName = (quote: Quote) =>
    customerById.get(quote.customer_id)?.name ?? quote.customer_name;
  /** Short name for the table (as in 納品台帳): the customer's 表示名, else without 株式会社 etc. */
  const quoteCustomerLabel = (quote: Quote) => {
    const customer = customerById.get(quote.customer_id);
    return customer ? customerDisplayName(customer) : shortCustomerName(quote.customer_name);
  };

  const options = useMemo(
    () => ({
      customer: customers.map((customer) => customer.name),
      judgment: [
        ...JUDGMENT_ORDER,
        ...uniqueValues(quotes.map(quoteJudgment)).filter(
          (value) => !JUDGMENT_ORDER.includes(value),
        ),
      ],
      size: uniqueValues(quotes.map((quote) => quote.size)),
      competitor: uniqueValues(quotes.map((quote) => quote.competitor)),
      chuck: uniqueValues(quotes.map((quote) => quote.chuck)),
      businessModel: uniqueValues(quotes.map((quote) => quote.business_model)),
      difficulty: uniqueValues(quotes.map((quote) => quote.difficulty)),
      dueTerm: uniqueValues(quotes.map((quote) => quote.due_term)),
      busy: uniqueValues(quotes.map((quote) => quote.busy)),
      trackRecord: uniqueValues(quotes.map((quote) => quote.track_record)),
      machine: uniqueValues(quotes.map((quote) => quote.machine)),
      software: uniqueValues(quotes.map((quote) => quote.software)),
    }),
    [quotes, customers],
  );

  const filtered = useMemo(() => {
    const needle = filters.query.trim().toLowerCase();
    return quotes
      .filter((quote) => {
        if (filters.customer && quoteCustomerName(quote) !== filters.customer) return false;
        if (filters.quantity && quoteQuantity(quote) !== Number(filters.quantity)) return false;
        if (filters.judgment && quoteJudgment(quote) !== filters.judgment) return false;
        if (filters.size && (quote.size ?? "") !== filters.size) return false;
        if (filters.competitor && (quote.competitor ?? "") !== filters.competitor) return false;
        if (filters.chuck && (quote.chuck ?? "") !== filters.chuck) return false;
        if (filters.businessModel && (quote.business_model ?? "") !== filters.businessModel)
          return false;
        if (filters.difficulty && (quote.difficulty ?? "") !== filters.difficulty) return false;
        if (filters.dueTerm && (quote.due_term ?? "") !== filters.dueTerm) return false;
        if (filters.busy && (quote.busy ?? "") !== filters.busy) return false;
        if (filters.trackRecord && (quote.track_record ?? "") !== filters.trackRecord)
          return false;
        if (filters.machine && (quote.machine ?? "") !== filters.machine) return false;
        if (filters.software && (quote.software ?? "") !== filters.software) return false;
        if (!needle) return true;
        return [quote.quote_no, quoteCustomerName(quote), quoteCustomerLabel(quote), quote.project_name, quote.contact_person, quote.order_source, quote.notes]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle));
      })
      .sort((a, b) => b.quote_date.localeCompare(a.quote_date) || b.id - a.id);
  }, [quotes, filters, customerById]);

  const acceptedCount = filtered.filter((quote) =>
    ["受注", "特急受注"].includes(quoteJudgment(quote)),
  ).length;
  const urgentCount = filtered.filter((quote) => quoteJudgment(quote) === "特急受注").length;
  const normalAcceptedCount = filtered.filter((quote) => quoteJudgment(quote) === "受注").length;
  const lostCount = filtered.filter((quote) =>
    ["失注", "見積辞退", "断り見積"].includes(quoteJudgment(quote)),
  ).length;
  const holdCount = filtered.filter((quote) => quoteJudgment(quote) === "保留").length;
  const totalCount = filtered.length;
  const acceptedRateWithUrgent = totalCount ? (acceptedCount / totalCount) * 100 : 0;
  const acceptedRateWithoutUrgent = totalCount ? (normalAcceptedCount / totalCount) * 100 : 0;
  const lostRate = totalCount ? (lostCount / totalCount) * 100 : 0;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <div>
      <div className="quote-filter-panel">
        <div className="quote-filter-main">
          <input
            type="search"
            placeholder="見積番号・顧客・案件名・備考で検索"
            value={filters.query}
            onChange={(event) => setFilter("query", event.target.value)}
          />
          <select
            value={filters.customer}
            onChange={(event) => setFilter("customer", event.target.value)}
            aria-label="顧客マスタで絞り込み"
          >
            <option value="">顧客マスタ（すべて）</option>
            {options.customer.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            placeholder="数量で絞り込み"
            value={filters.quantity}
            onChange={(event) => setFilter("quantity", event.target.value)}
            aria-label="数量で絞り込み"
            style={{ maxWidth: 150 }}
          />
          <select
            value={filters.judgment}
            onChange={(event) => setFilter("judgment", event.target.value)}
            aria-label="判定で絞り込み"
          >
            <option value="">すべての判定</option>
            {options.judgment.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          {hasFilters ? (
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setFilters(EMPTY_FILTERS);
                setPage(1);
              }}
            >
              条件をクリア
            </button>
          ) : null}
        </div>

        <div className="quote-filter-grid">
          {(
            [
              ["size", "サイズ", options.size],
              ["competitor", "競合", options.competitor],
              ["chuck", "チャック", options.chuck],
              ["businessModel", "ビジモデ", options.businessModel],
              ["difficulty", "難易度", options.difficulty],
              ["dueTerm", "納期", options.dueTerm],
              ["busy", "繁忙", options.busy],
              ["trackRecord", "実績", options.trackRecord],
              ...(quoteType === "3D"
                ? ([
                    ["machine", "使用機器", options.machine],
                    ["software", "使用ソフト", options.software],
                  ] as const)
                : []),
            ] as ReadonlyArray<readonly [keyof FilterState, string, string[]]>
          ).map(([key, label, values]) => (
            <label key={key}>
              <span>{label}</span>
              <select
                value={filters[key]}
                onChange={(event) => setFilter(key, event.target.value)}
              >
                <option value="">すべて</option>
                {values.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      <div className="quote-rate-row">
        <div className="quote-rate-card">
          <span>受注率（特急含む）</span>
          <strong>{totalCount ? `${acceptedRateWithUrgent.toFixed(1)}%` : "—"}</strong>
          <small>
            受注＋特急 {acceptedCount.toLocaleString("ja-JP")}件 / 全見積 {totalCount.toLocaleString("ja-JP")}件
          </small>
        </div>
        <div className="quote-rate-card">
          <span>受注率（特急除く）</span>
          <strong>{totalCount ? `${acceptedRateWithoutUrgent.toFixed(1)}%` : "—"}</strong>
          <small>
            受注 {normalAcceptedCount.toLocaleString("ja-JP")}件 ／ 特急 {urgentCount.toLocaleString("ja-JP")}件
          </small>
        </div>
        <div className="quote-rate-card">
          <span>失注率（全見積比）</span>
          <strong>{totalCount ? `${lostRate.toFixed(1)}%` : "—"}</strong>
          <small>失注 {lostCount.toLocaleString("ja-JP")}件（辞退・断り含む）</small>
        </div>
        <div className="quote-rate-card">
          <span>保留</span>
          <strong>{holdCount.toLocaleString("ja-JP")}件</strong>
          <small>条件に一致した見積のうち</small>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty">条件に一致する見積がありません。</div>
      ) : (
        <>
          <div className="small muted">
            条件に一致：{filtered.length.toLocaleString("ja-JP")} 件
          </div>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="quote-history-table">
              {/* Widths are in globals.css (.qh-col-*): spare width is shared by every column,
                  so 品名 no longer gets all of it on wide screens. */}
              <colgroup>
                <col className="qh-col-no" />
                <col className="qh-col-date" />
                <col className="qh-col-customer" />
                <col className="qh-col-name" />
                <col className="qh-col-contact" />
                <col className="qh-col-source" />
                <col className="qh-col-qty" />
                <col className="qh-col-size" />
                <col className="qh-col-competitor" />
                <col className="qh-col-chuck" />
                <col className="qh-col-model" />
                <col className="qh-col-difficulty" />
                <col className="qh-col-charge" />
                <col className="qh-col-unit" />
                <col className="qh-col-amount" />
                <col className="qh-col-judgment" />
                {onCopy ? <col className="qh-col-action" /> : null}
              </colgroup>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>見積日</th>
                  <th>顧客</th>
                  <th title="案件名（品名）">品名</th>
                  <th>担当者</th>
                  <th>発注元</th>
                  <th className="num">数量</th>
                  <th>サイズ</th>
                  <th>競合</th>
                  <th>チャック</th>
                  <th>ビジモデ</th>
                  <th>難易度</th>
                  <th className="num qh-th-wrap">
                    時間<wbr />チャージ
                  </th>
                  <th className="num" title="見積金額 ÷ 数量">単価</th>
                  <th className="num" title="単価 × 数量">見積金額</th>
                  <th>判定</th>
                  {onCopy ? <th className="quote-history-action">操作</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((quote, index) => (
                  <tr
                    key={quote.id}
                    className="clickable-row"
                    onClick={() => onSelect(quote)}
                  >
                    <td className="mono">{(safePage - 1) * PAGE_SIZE + index + 1}</td>
                    <td>{formatDate(quote.quote_date)}</td>
                    <td className="cell-wrap" style={{ fontWeight: 600 }} title={quoteCustomerName(quote)}>
                      <div className="cell-clamp cell-clamp-2">{quoteCustomerLabel(quote) || "—"}</div>
                    </td>
                    <td className="cell-wrap" title={quote.project_name || ""}>
                      <div className="cell-clamp cell-clamp-4">{quote.project_name || "—"}</div>
                    </td>
                    <td className="cell-wrap" title={quote.contact_person || ""}>
                      <div className="cell-clamp cell-clamp-2">{quote.contact_person || "—"}</div>
                    </td>
                    <td className="cell-wrap" title={quote.order_source || ""}>
                      <div className="cell-clamp cell-clamp-2">{quote.order_source || "—"}</div>
                    </td>
                    <td className="num">{quoteQuantity(quote).toLocaleString("ja-JP")}</td>
                    <td>{quote.size || "—"}</td>
                    <td title={quote.competitor || ""}>{quote.competitor || "—"}</td>
                    <td title={quote.chuck || ""}>{quote.chuck || "—"}</td>
                    <td title={quote.business_model || ""}>{quote.business_model || "—"}</td>
                    <td title={quote.difficulty || ""}>{quote.difficulty || "—"}</td>
                    <td className="num">{quote.charge != null ? yen(quote.charge) : "—"}</td>
                    <td className="num">{quote.piece_price != null ? yen(quote.piece_price) : "—"}</td>
                    <td className="num">{yen(quote.total_amount)}</td>
                    <td>
                      <span className={`judgment-tag ${judgmentClass(quoteJudgment(quote))}`}>
                        {quoteJudgment(quote)}
                      </span>
                      {quote.transfer ? (
                        <span
                          className="transfer-mark"
                          title={`${quote.transfer.kind === "order" ? "受注台帳" : "納品台帳"} ${quote.transfer.label}`}
                        >
                          転記済
                        </span>
                      ) : null}
                    </td>
                    {onCopy ? (
                      <td className="quote-history-action">
                        <button
                          className="btn btn-secondary btn-sm"
                          type="button"
                          title="この見積をもとに新しい見積を作成"
                          aria-label={`${quote.project_name || quote.quote_no}を複製`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onCopy(quote);
                          }}
                        >
                          複製
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={safePage}
            total={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";

import Pagination from "@/components/Pagination";
import QuickSalesModal from "@/components/QuickSalesModal";
import { apiFetch } from "@/lib/api";
import { formatDate, yen } from "@/lib/format";
import { FROM_QUOTE_PARAM, transferLabel } from "@/lib/quoteTransfer";
import type { Customer, Item, Quote, SalesPage, SalesRecord } from "@/lib/types";

const PAGE_SIZE = 30;

function currentFiscalYear(): number {
  const now = new Date();
  const month = now.getMonth() + 1;
  return month >= 5 ? now.getFullYear() : now.getFullYear() - 1;
}

const CURRENT_FISCAL_YEAR = currentFiscalYear();
const FISCAL_YEARS = Array.from(
  { length: CURRENT_FISCAL_YEAR - 2016 },
  (_, index) => String(CURRENT_FISCAL_YEAR - index),
);
const FISCAL_MONTHS = ["05", "06", "07", "08", "09", "10", "11", "12", "01", "02", "03", "04"];
const SALES_FILTER_KEY = "phase1:sales-filters";

export default function SalesDataPage() {
  const [data, setData] = useState<SalesPage | null>(null);
  const [query, setQuery] = useState("");
  const [fiscalYear, setFiscalYear] = useState(String(CURRENT_FISCAL_YEAR));
  const [month, setMonth] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [processFilter, setProcessFilter] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedFiscalYear, setAppliedFiscalYear] = useState(String(CURRENT_FISCAL_YEAR));
  const [appliedMonth, setAppliedMonth] = useState("");
  const [appliedCustomer, setAppliedCustomer] = useState("");
  const [appliedProcess, setAppliedProcess] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [sortOrder, setSortOrder] = useState("date_desc");
  const [page, setPage] = useState(1);
  const [quickOpen, setQuickOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<SalesRecord | null>(null);
  const [copyingRecord, setCopyingRecord] = useState<SalesRecord | null>(null);
  // A quote being transferred (転記) here: /sales?from_quote=ID, from the 見積 screen.
  const [fromQuote, setFromQuote] = useState<Quote | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filtersRestored, setFiltersRestored] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SALES_FILTER_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, string>;
        const nextFiscal = saved.fiscalYear || String(CURRENT_FISCAL_YEAR);
        const nextMonth = saved.month || "";
        const nextCustomer = saved.customer || "";
        const nextProcess = saved.process || "";
        setFiscalYear(nextFiscal);
        setMonth(nextMonth);
        setCustomerFilter(nextCustomer);
        setProcessFilter(nextProcess);
        setSortOrder(saved.sortOrder || "date_desc");
        setAppliedFiscalYear(nextFiscal);
        setAppliedMonth(nextMonth);
        setAppliedCustomer(nextCustomer);
        setAppliedProcess(nextProcess);
      }
    } catch {
    }
    setFiltersRestored(true);
  }, []);

  useEffect(() => {
    if (!filtersRestored) return;
    window.localStorage.setItem(
      SALES_FILTER_KEY,
      JSON.stringify({
        fiscalYear,
        month,
        customer: customerFilter,
        process: processFilter,
        sortOrder,
      }),
    );
  }, [filtersRestored, fiscalYear, month, customerFilter, processFilter, sortOrder]);

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q") ?? "";
    if (initialQuery) {
      setQuery(initialQuery);
      setAppliedQuery(initialQuery);
    }
    const quoteId = Number(new URLSearchParams(window.location.search).get(FROM_QUOTE_PARAM));
    Promise.all([
      apiFetch<Customer[]>("/customers").catch(() => [] as Customer[]),
      apiFetch<Item[]>("/items").catch(() => [] as Item[]),
    ]).then(async ([customerList, itemList]) => {
      setCustomers(customerList);
      setItems(itemList);
      if (!quoteId) return;
      // The form matches the quote's 品名 against the customer's 品名, so open it once both are in.
      try {
        const quote = await apiFetch<Quote>(`/quotes/${quoteId}`);
        if (quote.transfer) {
          setError(`見積 ${quote.quote_no} はすでに転記されています（${transferLabel(quote)}）。`);
          clearFromQuote();
          return;
        }
        setFromQuote(quote);
        setQuickOpen(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "見積の読み込みに失敗しました。");
        clearFromQuote();
      }
    });
  }, []);

  function clearFromQuote() {
    setFromQuote(null);
    // So reloading the page does not open the transfer again.
    if (new URLSearchParams(window.location.search).has(FROM_QUOTE_PARAM)) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedQuery(query);
      setPage(1);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setAppliedFiscalYear(fiscalYear);
    setAppliedMonth(month);
    setPage(1);
  }, [fiscalYear, month]);

  useEffect(() => {
    setAppliedCustomer(customerFilter);
    setAppliedProcess(processFilter);
    setPage(1);
  }, [customerFilter, processFilter]);

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(PAGE_SIZE),
      sort: sortOrder,
    });
    if (appliedQuery) params.set("q", appliedQuery);
    if (appliedFiscalYear) params.set("fiscal_year", appliedFiscalYear);
    if (appliedMonth) params.set("month", appliedMonth);
    if (appliedCustomer) params.set("customer", appliedCustomer);
    if (appliedProcess) params.set("process_type", appliedProcess);
    apiFetch<SalesPage>(`/analytics/sales?${params.toString()}`)
      .then((result) => {
        if (ignore) return;
        setData(result);
        setError("");
      })
      .catch((err) => {
        if (!ignore) setError(err instanceof Error ? err.message : "売上データの読み込みに失敗しました。");
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [
    page,
    appliedQuery,
    appliedFiscalYear,
    appliedMonth,
    appliedCustomer,
    appliedProcess,
    sortOrder,
    reloadToken,
  ]);

  function toggleDateSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "date_desc" ? "date_asc" : "date_desc"));
  }

  function toggleAmountSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "amount_desc" ? "amount_asc" : "amount_desc"));
  }

  async function removeRecord(row: SalesRecord) {
    const message = row.delivery_line_id
      ? `この売上明細を削除しますか？\n納品連携の納品記録も取り消され、受注の残数量が戻ります。`
      : `この売上明細を削除しますか？\nこの操作は取り消せません。`;
    if (!window.confirm(message)) return;
    try {
      await apiFetch(`/analytics/sales/record/${row.id}`, { method: "DELETE" });
      setReloadToken((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  const dateSortMark = sortOrder === "date_asc" ? "↑" : sortOrder === "date_desc" ? "↓" : "";
  const amountSortMark =
    sortOrder === "amount_asc" ? "↑" : sortOrder === "amount_desc" ? "↓" : "";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">納品台帳</h1>
          <p className="page-subtitle">日々の納品・売上明細を検索できます。行をクリックすると編集画面を開きます。</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-primary" type="button" onClick={() => setQuickOpen(true)}>
            納品を追加
          </button>
        </div>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-info">{notice}</div> : null}

      <div className="card">
        <div className="card-body">
          <form
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setAppliedQuery(query);
              setAppliedFiscalYear(fiscalYear);
              setAppliedMonth(month);
              setAppliedCustomer(customerFilter);
              setAppliedProcess(processFilter);
            }}
          >
            <input
              type="search"
              placeholder="顧客名・品名・備考で検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              value={fiscalYear}
              onChange={(event) => setFiscalYear(event.target.value)}
              aria-label="年度で絞り込み"
            >
              <option value="">すべての年度</option>
              {FISCAL_YEARS.map((option) => (
                <option key={option} value={option}>
                  {option}年度
                </option>
              ))}
            </select>
            <select
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              disabled={!fiscalYear}
              aria-label="月で絞り込み"
            >
              <option value="">すべての月</option>
              {FISCAL_MONTHS.map((value) => (
                <option key={value} value={value}>
                  {Number(value)}月
                </option>
              ))}
            </select>
            <select
              value={customerFilter}
              onChange={(event) => setCustomerFilter(event.target.value)}
              aria-label="顧客で絞り込み"
            >
              <option value="">すべての顧客</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.name}>
                  {customer.name}
                </option>
              ))}
            </select>
            <select
              value={processFilter}
              onChange={(event) => setProcessFilter(event.target.value)}
              aria-label="加工/計測で絞り込み"
            >
              <option value="">加工/計測（すべて）</option>
              <option value="加工">加工</option>
              <option value="計測">計測</option>
              <option value="その他">その他</option>
            </select>
            <span className="toolbar-label">並び順：</span>
            <select
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value);
                setPage(1);
              }}
              aria-label="並び順"
            >
              <option value="date_desc">納品日（新しい順）</option>
              <option value="date_asc">納品日（古い順）</option>
              <option value="amount_desc">金額（高い順）</option>
              <option value="amount_asc">金額（安い順）</option>
            </select>
            <button className="btn btn-secondary" type="submit">
              検索
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setQuery("");
                setFiscalYear(String(CURRENT_FISCAL_YEAR));
                setMonth("");
                setCustomerFilter("");
                setProcessFilter("");
                setPage(1);
                setAppliedQuery("");
                setAppliedFiscalYear(String(CURRENT_FISCAL_YEAR));
                setAppliedMonth("");
                setAppliedCustomer("");
                setAppliedProcess("");
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : !data || data.items.length === 0 ? (
            <div className="empty">
              <div className="empty-title">該当する売上データがありません</div>
              検索条件を変更してください。
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="ledger-table sales-table">
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>売上月</th>
                      <th
                        aria-sort={
                          sortOrder === "date_asc"
                            ? "ascending"
                            : sortOrder === "date_desc"
                              ? "descending"
                              : "none"
                        }
                      >
                        <button className="th-sort" type="button" onClick={toggleDateSort}>
                          納品日 <span className="sort-mark">{dateSortMark}</span>
                        </button>
                      </th>
                      <th>顧客</th>
                      <th>品名</th>
                      <th className="num">数量</th>
                      <th className="num">単価</th>
                      <th
                        className="num"
                        aria-sort={
                          sortOrder === "amount_asc"
                            ? "ascending"
                            : sortOrder === "amount_desc"
                              ? "descending"
                              : "none"
                        }
                      >
                        <button
                          className="th-sort th-sort-num"
                          type="button"
                          onClick={toggleAmountSort}
                        >
                          合計 <span className="sort-mark">{amountSortMark}</span>
                        </button>
                      </th>
                      <th>加工/計測</th>
                      <th>注番</th>
                      <th>備考</th>
                      <th style={{ textAlign: "center" }}>請求済</th>
                      <th style={{ textAlign: "right" }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row, index) => (
                      <tr
                        key={row.id}
                        className="clickable-row"
                        onClick={() => setEditingRecord(row)}
                      >
                        <td className="mono">
                          {(data.page - 1) * data.page_size + index + 1}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{row.sales_month || "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDate(row.completion_date)}</td>
                        <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                          {row.customer_name || "—"}
                        </td>
                        <td className="cell-wrap" title={row.item_name || ""}>
                          <div className="cell-clamp cell-clamp-3">{row.item_name || "—"}</div>
                        </td>
                        <td className="num">{row.quantity.toLocaleString("ja-JP")}</td>
                        <td className="num">{yen(row.unit_price)}</td>
                        <td className="num">{yen(row.total)}</td>
                        <td>{row.process_type || "—"}</td>
                        <td className="mono" title={row.customer_order_no || ""}>
                          <div style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {row.customer_order_no || "—"}
                          </div>
                        </td>
                        <td>
                          <div style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={row.notes || ""}>
                            {row.delivery_line_id ? (
                              <span className="badge badge-progress" style={{ marginRight: 4 }}>
                                納品連携
                              </span>
                            ) : null}
                            {row.notes || (row.delivery_line_id ? "" : "—")}
                          </div>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            checked={Boolean(row.is_invoiced)}
                            readOnly
                            aria-label={row.is_invoiced ? "請求書発行済み" : "未請求"}
                          />
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div className="table-actions">
                            <a
                              className="btn btn-secondary btn-sm"
                              href={`/sales/print?id=${row.id}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(event) => event.stopPropagation()}
                            >
                              納品書
                            </a>
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setCopyingRecord(row);
                              }}
                            >
                              複製
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                removeRecord(row);
                              }}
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

              <Pagination
                page={page}
                total={data.total}
                pageSize={data.page_size}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      </div>

      <QuickSalesModal
        open={quickOpen || !!editingRecord || !!copyingRecord}
        customers={customers}
        items={items}
        record={editingRecord}
        copyFrom={copyingRecord}
        fromQuote={fromQuote}
        onClose={() => {
          setQuickOpen(false);
          setEditingRecord(null);
          setCopyingRecord(null);
          clearFromQuote();
        }}
        onSaved={(message) => {
          setQuickOpen(false);
          setEditingRecord(null);
          setCopyingRecord(null);
          clearFromQuote();
          setNotice(message ?? "");
          setPage(1);
          setReloadToken((value) => value + 1);
        }}
      />
    </>
  );
}

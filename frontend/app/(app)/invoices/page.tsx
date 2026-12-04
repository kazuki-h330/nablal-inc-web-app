"use client";

import { useEffect, useState } from "react";

import InvoiceTrendChart from "@/components/InvoiceTrendChart";
import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { apiFetch, apiJson } from "@/lib/api";
import { formatDate, today, yen } from "@/lib/format";
import type { Customer, Invoice, InvoiceSalesLines } from "@/lib/types";

type InvoiceLineForm = {
  line_date: string;
  slip_no: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  amount: number;
  locked: boolean;
};

type InvoiceForm = {
  customer_id: number;
  issue_date: string;
  billing_month: string;
  due_date: string;
  subject: string;
  contact_name: string;
  delivery_place: string;
  transaction_method: string;
  tax_rate: number;
  rounding: number;
  quote_amount: number;
  registration_number: string;
  status: string;
  notes: string;
  lines: InvoiceLineForm[];
};

const PAGE_SIZE = 30;

const STATUS_OPTIONS = [
  { value: "draft", label: "下書き" },
  { value: "issued", label: "発行済み" },
  { value: "paid", label: "入金済み" },
];
const INVOICE_FILTER_KEY = "phase1:invoice-filters";

function statusBadge(status: string) {
  if (status === "paid") return { className: "badge badge-done", label: "入金済み" };
  if (status === "issued") return { className: "badge badge-progress", label: "発行済み" };
  return { className: "badge badge-cancel", label: "下書き" };
}

function monthEnd(value: string): string {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(year, month, 0);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function defaultBillingMonth(issueDate: string): string {
  const [year, month, day] = issueDate.split("-").map(Number);
  const previous = day <= 5;
  const date = new Date(year, month - 1 - (previous ? 1 : 0), 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function billingSubject(billingMonth: string): string {
  return `${Number(billingMonth.slice(5, 7))}月分ご請求`;
}

function blankLine(value: string): InvoiceLineForm {
  return {
    line_date: value,
    slip_no: "",
    description: "",
    quantity: 1,
    unit: "個",
    unit_price: 0,
    amount: 0,
    locked: false,
  };
}

function emptyForm(customers: Customer[]): InvoiceForm | null {
  const customer = customers[0];
  if (!customer) return null;
  const issue = today();
  const billingMonth = defaultBillingMonth(issue);
  return {
    customer_id: customer.id,
    issue_date: issue,
    billing_month: billingMonth,
    due_date: monthEnd(issue),
    subject: billingSubject(billingMonth),
    contact_name: customer.contact_name?.split("|")[0] ?? "",
    delivery_place: "ご指定のとおり",
    transaction_method: "ご指定のとおり",
    tax_rate: 10,
    rounding: 0,
    quote_amount: 0,
    registration_number: "Ｔ1-1400-0205-3956",
    status: "draft",
    notes: "",
    lines: [blankLine(issue)],
  };
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("date_desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [form, setForm] = useState<InvoiceForm | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingSales, setLoadingSales] = useState(false);
  const [salesPeriod, setSalesPeriod] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [filtersRestored, setFiltersRestored] = useState(false);

  async function loadAll(search = query, status = statusFilter) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (status) params.set("status_filter", status);
      const [invoiceData, customerData] = await Promise.all([
        apiFetch<Invoice[]>(`/invoices?${params.toString()}`),
        apiFetch<Customer[]>("/customers"),
      ]);
      setInvoices(invoiceData);
      setCustomers(customerData);
      setPage(1);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "請求書の読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let savedQuery = "";
    let savedStatus = "";
    try {
      const raw = window.localStorage.getItem(INVOICE_FILTER_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, string>;
        savedQuery = saved.query || "";
        savedStatus = saved.status || "";
        setQuery(savedQuery);
        setStatusFilter(savedStatus);
        setCustomerFilter(saved.customer || "");
        setSortOrder(saved.sortOrder || "date_desc");
        setMonthFilter(saved.month || "");
      }
    } catch {
    }
    loadAll(savedQuery, savedStatus);
    setFiltersRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!filtersRestored) return;
    window.localStorage.setItem(
      INVOICE_FILTER_KEY,
      JSON.stringify({ query, status: statusFilter, customer: customerFilter, sortOrder, month: monthFilter }),
    );
  }, [filtersRestored, query, statusFilter, customerFilter, sortOrder, monthFilter]);

  function openCreate() {
    const next = emptyForm(customers);
    if (!next) {
      setError("先に顧客を登録してください。");
      return;
    }
    setEditing(null);
    setForm(next);
    setFormError("");
    setModalOpen(true);
  }

  function openEdit(invoice: Invoice) {
    setEditing(invoice);
    setForm({
      customer_id: invoice.customer_id,
      issue_date: invoice.issue_date,
      billing_month: invoice.billing_month || invoice.issue_date.slice(0, 7),
      due_date: invoice.due_date ?? "",
      subject: invoice.subject ?? "",
      contact_name: invoice.contact_name?.split("|")[0] ?? "",
      delivery_place: invoice.delivery_place ?? "",
      transaction_method: invoice.transaction_method ?? "",
      tax_rate: invoice.tax_rate,
      rounding: invoice.rounding,
      quote_amount: invoice.quote_amount,
      registration_number: invoice.registration_number ?? "",
      status: invoice.status,
      notes: invoice.notes ?? "",
      lines: invoice.lines.map((line) => ({
        line_date: line.line_date ?? invoice.issue_date,
        slip_no: line.slip_no ?? "",
        description: line.description ?? "",
        quantity: line.quantity,
        unit: line.unit,
        unit_price: line.unit_price,
        amount: line.amount,
        locked: true,
      })),
    });
    setFormError("");
    setModalOpen(true);
  }

  function updateForm<K extends keyof InvoiceForm>(key: K, value: InvoiceForm[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function changeCustomer(customerId: number) {
    const customer = customers.find((item) => item.id === customerId);
    setForm((prev) =>
      prev
        ? {
            ...prev,
            customer_id: customerId,
            contact_name: customer?.contact_name?.split("|")[0] ?? prev.contact_name,
          }
        : prev,
    );
  }

  function setLine(index: number, key: keyof InvoiceLineForm, value: string | number) {
    setForm((prev) => {
      if (!prev) return prev;
      const lines = [...prev.lines];
      const line = { ...lines[index], [key]: value } as InvoiceLineForm;
      if (key === "quantity" || key === "unit_price") {
        line.amount = Number(line.quantity || 0) * Number(line.unit_price || 0);
      }
      lines[index] = line;
      return { ...prev, lines };
    });
  }

  function addLine() {
    setForm((prev) =>
      prev ? { ...prev, lines: [...prev.lines, blankLine(prev.issue_date)] } : prev,
    );
  }

  function removeLine(index: number) {
    setForm((prev) =>
      prev ? { ...prev, lines: prev.lines.filter((_, lineIndex) => lineIndex !== index) } : prev,
    );
  }

  async function loadSalesLines() {
    if (!form) return;
    setLoadingSales(true);
    setFormError("");
    try {
      const yearMonth = form.billing_month;
      const result = await apiFetch<InvoiceSalesLines>(
        `/invoices/sales-lines?customer_id=${form.customer_id}&year_month=${yearMonth}`,
      );
      const period =
        result.period_start && result.period_end
          ? `対象期間：${result.period_start.replace(/-/g, "/")}〜${result.period_end.replace(/-/g, "/")}${
              result.closing_day ? `（${result.closing_day}日締め）` : ""
            }`
          : "";
      setSalesPeriod(period);
      if (result.lines.length === 0) {
        setFormError("この顧客・月の売上データが見つかりませんでした。");
        return;
      }
      setForm((prev) =>
        prev
          ? {
              ...prev,
              subject: prev.subject || billingSubject(yearMonth),
              lines: result.lines.map((line) => ({
                line_date: line.line_date ?? prev.issue_date,
                slip_no: line.slip_no ?? "",
                description: line.description,
                quantity: line.quantity,
                unit: line.unit,
                unit_price: line.unit_price,
                amount: line.amount,
                locked: true,
              })),
            }
          : prev,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "売上データの読み込みに失敗しました。");
    } finally {
      setLoadingSales(false);
    }
  }

  const subtotal = form ? form.lines.reduce((sum, line) => sum + Number(line.amount || 0), 0) : 0;
  const taxAmount = form ? Math.round((subtotal * Number(form.tax_rate || 0)) / 100) : 0;
  const totalAmount = form ? subtotal + taxAmount + Number(form.rounding || 0) : 0;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    if (!form.customer_id) {
      setFormError("顧客を選択してください。");
      return;
    }
    const lines = form.lines.filter(
      (line) => line.description.trim() || Number(line.amount) !== 0,
    );
    if (lines.length === 0) {
      setFormError("明細を1行以上入力してください。");
      return;
    }

    setSaving(true);
    setFormError("");
    const payload = {
      customer_id: Number(form.customer_id),
      issue_date: form.issue_date,
      billing_month: form.billing_month,
      due_date: form.due_date || null,
      subject: form.subject || null,
      contact_name: form.contact_name || null,
      delivery_place: form.delivery_place || null,
      transaction_method: form.transaction_method || null,
      tax_rate: Number(form.tax_rate),
      rounding: Number(form.rounding),
      quote_amount: Number(form.quote_amount),
      registration_number: form.registration_number || null,
      status: form.status,
      notes: form.notes || null,
      lines: lines.map((line) => ({
        line_date: line.line_date || null,
        slip_no: line.slip_no || null,
        description: line.description || null,
        quantity: Number(line.quantity),
        unit: line.unit || "個",
        unit_price: Number(line.unit_price),
        amount: Number(line.amount),
      })),
    };

    try {
      if (editing) {
        await apiJson<Invoice>(`/invoices/${editing.id}`, "PUT", payload);
      } else {
        await apiJson<Invoice>("/invoices", "POST", payload);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  async function remove(invoice: Invoice) {
    if (!window.confirm(`請求書「${invoice.invoice_no}」を削除しますか？\nこの操作は取り消せません。`)) {
      return;
    }
    try {
      await apiFetch(`/invoices/${invoice.id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  const monthInvoices = monthFilter
    ? invoices.filter((invoice) =>
        (invoice.billing_month || invoice.issue_date.slice(0, 7)).startsWith(monthFilter),
      )
    : invoices;
  const customerInvoices = customerFilter
    ? monthInvoices.filter((invoice) => String(invoice.customer_id) === customerFilter)
    : monthInvoices;
  const sortedInvoices = [...customerInvoices].sort((a, b) => {
    switch (sortOrder) {
      case "date_asc":
        return a.issue_date.localeCompare(b.issue_date) || a.id - b.id;
      case "amount_desc":
        return b.total_amount - a.total_amount || b.issue_date.localeCompare(a.issue_date);
      case "amount_asc":
        return a.total_amount - b.total_amount || b.issue_date.localeCompare(a.issue_date);
      case "date_desc":
      default:
        return b.issue_date.localeCompare(a.issue_date) || b.id - a.id;
    }
  });

  const totalPages = Math.max(1, Math.ceil(sortedInvoices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedInvoices = sortedInvoices.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function toggleDateSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "date_desc" ? "date_asc" : "date_desc"));
  }

  function toggleAmountSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "amount_desc" ? "amount_asc" : "amount_desc"));
  }

  const dateSortMark = sortOrder === "date_asc" ? "↑" : sortOrder === "date_desc" ? "↓" : "";
  const amountSortMark =
    sortOrder === "amount_asc" ? "↑" : sortOrder === "amount_desc" ? "↓" : "";
  const selectedCustomer = form
    ? customers.find((customer) => customer.id === form.customer_id)
    : null;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">請求書</h1>
          <p className="page-subtitle">
            売上データから請求書を作成し、A4で印刷・PDF保存できます。
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="btn btn-secondary" href="#invoice-graphs">
            月別請求金額
          </a>
          <button className="btn btn-primary" type="button" onClick={openCreate}>
            新しい請求書
          </button>
        </div>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

      <div className="card" id="invoice-list">
        <div className="card-body">
          {monthFilter ? (
            <div className="alert alert-info" style={{ marginBottom: 10 }}>
              {Number(monthFilter.slice(0, 4))}年{Number(monthFilter.slice(5))}月の請求書のみ表示中
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                style={{ marginLeft: 10 }}
                onClick={() => setMonthFilter("")}
              >
                解除
              </button>
            </div>
          ) : null}
          <form
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              loadAll(query, statusFilter);
            }}
          >
            <input
              type="search"
              placeholder="請求書番号・顧客名・件名で検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                loadAll(query, event.target.value);
              }}
              aria-label="状態で絞り込み"
            >
              <option value="">すべての状態</option>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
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
                <option key={customer.id} value={String(customer.id)}>
                  {customer.name}
                </option>
              ))}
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
              <option value="date_desc">発行日（新しい順）</option>
              <option value="date_asc">発行日（古い順）</option>
              <option value="amount_desc">請求金額（高い順）</option>
              <option value="amount_asc">請求金額（安い順）</option>
            </select>
            <button className="btn btn-secondary" type="submit">
              検索
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setQuery("");
                setStatusFilter("");
                setCustomerFilter("");
                loadAll("", "");
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : invoices.length === 0 ? (
            <div className="empty">
              <div className="empty-title">請求書がまだありません</div>
              「新しい請求書」から作成してください。
            </div>
          ) : (
            <div className="table-wrap">
              <table className="invoices-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>請求書番号</th>
                    <th>顧客</th>
                    <th>件名</th>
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
                        発行日 <span className="sort-mark">{dateSortMark}</span>
                      </button>
                    </th>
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
                      <button className="th-sort th-sort-num" type="button" onClick={toggleAmountSort}>
                        請求金額 <span className="sort-mark">{amountSortMark}</span>
                      </button>
                    </th>
                    <th>状態</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedInvoices.map((invoice, index) => {
                    const badge = statusBadge(invoice.status);
                    return (
                      <tr
                        key={invoice.id}
                        className="clickable-row"
                        onClick={() => openEdit(invoice)}
                      >
                        <td className="mono">
                          {(safePage - 1) * PAGE_SIZE + index + 1}
                        </td>
                        <td className="mono">{invoice.invoice_no}</td>
                        <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                          {invoice.customer_name}
                        </td>
                        <td>{invoice.subject || "—"}</td>
                        <td>{formatDate(invoice.issue_date)}</td>
                        <td className="num">{yen(invoice.total_amount)}</td>
                        <td>
                          <span className={badge.className}>{badge.label}</span>
                        </td>
                        <td>
                          <div className="table-actions">
                            <a
                              className="btn btn-secondary btn-sm"
                              href={`/invoices/print/?id=${invoice.id}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(event) => event.stopPropagation()}
                            >
                              印刷
                            </a>
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                openEdit(invoice);
                              }}
                            >
                              編集
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                remove(invoice);
                              }}
                            >
                              削除
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            page={safePage}
            total={customerInvoices.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>

      <div id="invoice-graphs" className="card" style={{ marginTop: 18 }}>
        <div className="card-body">
          <h2 className="report-title">月別請求金額</h2>
          <p className="small muted" style={{ marginTop: 2 }}>
            発行日ごとの請求金額です。検索結果に合わせて表示されます。
          </p>
          <InvoiceTrendChart
            invoices={invoices}
            onSelectMonth={(month) => {
              setMonthFilter(monthFilter === month ? "" : month);
              setPage(1);
              document.getElementById("invoice-list")?.scrollIntoView({ behavior: "smooth" });
            }}
          />
        </div>
      </div>

      <Modal
        open={modalOpen}
        wide
        title={editing ? "請求書を編集" : "請求書を作成"}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setModalOpen(false)}>
              キャンセル
            </button>
            <button className="btn btn-primary" type="submit" form="invoice-form" disabled={saving}>
              {saving ? "保存中..." : "保存する"}
            </button>
          </>
        }
      >
        {form ? (
          <form id="invoice-form" className="invoice-form" onSubmit={save}>
            {formError ? <div className="alert alert-error">{formError}</div> : null}

            <div className="form-grid">
              <div className="field">
                <label htmlFor="invoice-customer">顧客 *</label>
                <select
                  id="invoice-customer"
                  value={form.customer_id}
                  onChange={(event) => changeCustomer(Number(event.target.value))}
                  required
                >
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.code} — {customer.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="invoice-status">状態</label>
                <select
                  id="invoice-status"
                  value={form.status}
                  onChange={(event) => updateForm("status", event.target.value)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="invoice-issue">発行日 *</label>
                <input
                  id="invoice-issue"
                  type="date"
                  value={form.issue_date}
                  onChange={(event) => {
                    const value = event.target.value;
                    setForm((prev) => {
                      if (!prev || !value) return prev ? { ...prev, issue_date: value } : prev;
                      const previousDefaultDue = monthEnd(prev.issue_date);
                      return {
                        ...prev,
                        issue_date: value,
                        due_date:
                          !prev.due_date || prev.due_date === previousDefaultDue
                            ? monthEnd(value)
                            : prev.due_date,
                        lines: prev.lines.map((line) =>
                          line.line_date === prev.issue_date
                            ? { ...line, line_date: value }
                            : line,
                        ),
                      };
                    });
                  }}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="invoice-billing-month">請求月 *</label>
                <input
                  id="invoice-billing-month"
                  type="month"
                  value={form.billing_month}
                  onChange={(event) => {
                    const value = event.target.value;
                    setForm((prev) => {
                      if (!prev || !value) return prev;
                      return {
                        ...prev,
                        billing_month: value,
                        subject:
                          !prev.subject || prev.subject === billingSubject(prev.billing_month)
                            ? billingSubject(value)
                            : prev.subject,
                      };
                    });
                  }}
                  required
                />
              </div>
              <div className="field full">
                <label htmlFor="invoice-subject">件名</label>
                <input
                  id="invoice-subject"
                  type="text"
                  value={form.subject}
                  onChange={(event) => updateForm("subject", event.target.value)}
                  placeholder="例：5月分ご請求"
                />
              </div>
              <div className="field">
                <label htmlFor="invoice-contact">ご担当者</label>
                <input
                  id="invoice-contact"
                  type="text"
                  value={form.contact_name}
                  onChange={(event) => updateForm("contact_name", event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="invoice-registration">登録番号</label>
                <input
                  id="invoice-registration"
                  type="text"
                  value={form.registration_number}
                  onChange={(event) => updateForm("registration_number", event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="invoice-delivery">受渡場所</label>
                <input
                  id="invoice-delivery"
                  type="text"
                  value={form.delivery_place}
                  onChange={(event) => updateForm("delivery_place", event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="invoice-transaction">取引方法</label>
                <input
                  id="invoice-transaction"
                  type="text"
                  value={form.transaction_method}
                  onChange={(event) => updateForm("transaction_method", event.target.value)}
                />
              </div>
              <div className="field full">
                <label htmlFor="invoice-notes">備考</label>
                <textarea
                  id="invoice-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(event) => updateForm("notes", event.target.value)}
                />
              </div>
            </div>

            <div className="invoice-sales-load">
              <div>
                <strong>売上データから明細を読み込む</strong>
                <p className="small muted">
                  {selectedCustomer?.name ?? "顧客"} / {form.billing_month} の売上を明細に入れます。
                </p>
              </div>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={loadSalesLines}
                disabled={loadingSales}
              >
                {loadingSales ? "読み込み中..." : "売上を読み込む"}
              </button>
            </div>
            {salesPeriod ? (
              <p className="small muted" style={{ marginTop: 6 }}>
                {salesPeriod}
              </p>
            ) : null}

            <div style={{ marginTop: 18 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong style={{ fontSize: 13 }}>明細</strong>
                <button className="btn btn-secondary btn-sm" type="button" onClick={addLine}>
                  明細を追加
                </button>
              </div>
              {form.lines.some((line) => line.locked) ? (
                <p className="small muted" style={{ marginTop: 4 }}>
                  売上から読み込んだ明細は変更できません。修正する場合は納品台帳で修正してください。
                </p>
              ) : null}

              <div className="table-wrap">
                <table className="line-table invoice-line-table">
                  <thead>
                    <tr>
                      <th style={{ width: 120 }}>日付</th>
                      <th style={{ width: 100 }}>伝票№</th>
                      <th>摘要</th>
                      <th style={{ width: 70 }}>数量</th>
                      <th style={{ width: 60 }}>単位</th>
                      <th style={{ width: 100 }}>単価</th>
                      <th style={{ width: 110 }}>金額</th>
                      <th style={{ width: 50 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {form.lines.map((line, index) => (
                      <tr key={index}>
                        <td>
                          <input
                            type="date"
                            value={line.line_date}
                            onChange={(event) => setLine(index, "line_date", event.target.value)}
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の日付`}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={line.slip_no}
                            onChange={(event) => setLine(index, "slip_no", event.target.value)}
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の伝票番号`}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={line.description}
                            onChange={(event) => setLine(index, "description", event.target.value)}
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の摘要`}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            value={line.quantity}
                            onChange={(event) =>
                              setLine(index, "quantity", Number(event.target.value))
                            }
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の数量`}
                          />
                        </td>
                        <td>
                          <select
                            value={line.unit}
                            onChange={(event) => setLine(index, "unit", event.target.value)}
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の単位`}
                          >
                            <option value="個">個</option>
                            <option value="式">式</option>
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            value={line.unit_price}
                            onChange={(event) =>
                              setLine(index, "unit_price", Number(event.target.value))
                            }
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の単価`}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            value={line.amount}
                            onChange={(event) =>
                              setLine(index, "amount", Number(event.target.value))
                            }
                            disabled={line.locked}
                            aria-label={`明細${index + 1}の金額`}
                          />
                        </td>
                        <td>
                          <button
                            className="btn btn-danger btn-sm"
                            type="button"
                            onClick={() => removeLine(index)}
                            disabled={form.lines.length === 1 || line.locked}
                            aria-label={`明細${index + 1}を削除`}
                          >
                            削除
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="invoice-form-totals">
                <div className="field">
                  <label htmlFor="invoice-tax">消費税率（%）</label>
                  <input
                    id="invoice-tax"
                    type="number"
                    value={form.tax_rate}
                    onChange={(event) => updateForm("tax_rate", Number(event.target.value))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="invoice-rounding">端数処理（円・調整額）</label>
                  <input
                    id="invoice-rounding"
                    type="number"
                    value={form.rounding}
                    onChange={(event) => updateForm("rounding", Number(event.target.value))}
                  />
                  <span className="hint">
                    消費税は小計×税率を四捨五入。税込合計＝小計＋消費税＋端数処理（手入力）。
                  </span>
                </div>
                <div className="invoice-total-preview">
                  <div>
                    <span>小計</span>
                    <strong>{yen(subtotal)}</strong>
                  </div>
                  <div>
                    <span>消費税（{form.tax_rate}%）</span>
                    <strong>{yen(taxAmount)}</strong>
                  </div>
                  <div>
                    <span>税込合計</span>
                    <strong>{yen(totalAmount)}</strong>
                  </div>
                </div>
              </div>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  );
}

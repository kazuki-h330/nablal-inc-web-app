"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import QuoteCalculator from "@/components/QuoteCalculator";
import Quote3DForm from "@/components/Quote3DForm";
import QuoteHistoryTable from "@/components/QuoteHistoryTable";
import ReportView, { QUOTE_TABS_3D, QUOTE_TABS_L } from "@/components/ReportView";
import { QuoteStatusBadge } from "@/components/StatusBadge";
import { apiFetch, apiJson } from "@/lib/api";
import { formatDate, linePiecePrice, today, yen } from "@/lib/format";
import {
  FROM_QUOTE_PARAM,
  JUDGMENT_OPTIONS,
  JUDGMENT_STATUS,
  isAcceptedJudgment,
  transferLabel,
} from "@/lib/quoteTransfer";
import type { Customer, Quote, TransferUndo } from "@/lib/types";

type QuoteLineForm = {
  item_id: number | null;
  description: string;
  quantity: number;
  unit_price: number;
};

type QuoteForm = {
  customer_id: number;
  project_name: string;
  contact_person: string;
  order_source: string;
  quote_date: string;
  status: string;
  judgment: string;
  notes: string;
  quantity: string;
  unit: string;
  charge: string;
  size: string;
  competitor: string;
  chuck: string;
  business_model: string;
  difficulty: string;
  due_term: string;
  busy: string;
  track_record: string;
  machine: string;
  software: string;
  travel: string;
  lines: QuoteLineForm[];
};

const STATUS_OPTIONS = [
  { value: "draft", label: "下書き" },
  { value: "sent", label: "提出済み" },
  { value: "accepted", label: "受注" },
  { value: "rejected", label: "失注" },
  { value: "on_hold", label: "保留" },
];


const PAGE_SIZE = 30;

function emptyForm(customers: Customer[]): QuoteForm {
  const customerId = customers[0]?.id ?? 0;
  return {
    customer_id: customerId,
    project_name: "",
    contact_person: "",
    order_source: "",
    quote_date: today(),
    status: "draft",
    judgment: "",
    notes: "",
    quantity: "",
    unit: "個",
    charge: "",
    size: "",
    competitor: "",
    chuck: "",
    business_model: "",
    difficulty: "",
    due_term: "",
    busy: "",
    track_record: "",
    machine: "",
    software: "",
    travel: "",
    lines: [
      {
        item_id: null,
        description: "",
        quantity: 1,
        unit_price: 0,
      },
    ],
  };
}

function quoteDetailRows(quote: Quote): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const add = (label: string, value: string | number | null | undefined) => {
    if (value === null || value === undefined || value === "") return;
    rows.push([label, String(value)]);
  };
  add("サイズ", quote.size);
  add("担当者名", quote.contact_person);
  add("発注元", quote.order_source);
  add("競合", quote.competitor);
  add("チャック", quote.chuck);
  add("ビジモデ", quote.business_model);
  add("難易度", quote.difficulty);
  add("納期", quote.due_term);
  add("繁忙", quote.busy);
  add("実績", quote.track_record);
  add("使用機器", quote.machine);
  add("使用ソフト", quote.software);
  add("旅費交通費", quote.travel);
  return rows;
}

export default function QuotesPage() {
  const router = useRouter();
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [page, setPage] = useState(1);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [quoteType, setQuoteType] = useState<"L加工" | "3D">("L加工");
  const [viewMode] = useState<"list" | "history">("history");
  const [sortOrder, setSortOrder] = useState("date_desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calc3DOpen, setCalc3DOpen] = useState(false);
  const [calcEditQuote, setCalcEditQuote] = useState<Quote | null>(null);
  const [calc3DEditQuote, setCalc3DEditQuote] = useState<Quote | null>(null);
  const [calcCopyQuote, setCalcCopyQuote] = useState<Quote | null>(null);
  const [calc3DCopyQuote, setCalc3DCopyQuote] = useState<Quote | null>(null);
  const [editing, setEditing] = useState<Quote | null>(null);
  const [form, setForm] = useState<QuoteForm | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailQuote, setDetailQuote] = useState<Quote | null>(null);
  const [detailError, setDetailError] = useState("");
  // 転記 (lib/quoteTransfer.ts): where an accepted quote goes, and undoing it when its 判定 is
  // changed back.
  const [transferQuote, setTransferQuote] = useState<Quote | null>(null);
  const [undoQuote, setUndoQuote] = useState<Quote | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState("");

  async function loadAll(search = query, status = statusFilter, origin = quoteType) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (status) params.set("status_filter", status);
      if (origin) params.set("origin", origin);
      const [quotesData, customersData] = await Promise.all([
        apiFetch<Quote[]>(`/quotes?${params.toString()}`),
        apiFetch<Customer[]>("/customers"),
      ]);
      setQuotes(quotesData);
      setPage(1);
      setCustomers(customersData);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積の読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll("", "", "L加工");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchType(next: "L加工" | "3D") {
    setQuoteType(next);
    setPage(1);
    loadAll(query, statusFilter, next);
  }

  function openCreate() {
    if (customers.length === 0) {
      setError("先に顧客を登録してください。");
      return;
    }
    setEditing(null);
    setForm(emptyForm(customers));
    setFormError("");
    setModalOpen(true);
  }

  async function openEdit(quote: Quote) {
    try {
      const full = await apiFetch<Quote>(`/quotes/${quote.id}`);
      if (full.origin === "L加工") {
        setCalcEditQuote(full);
        setCalcOpen(true);
        return;
      }
      if (full.origin === "3D") {
        setCalc3DEditQuote(full);
        setCalc3DOpen(true);
        return;
      }
      setEditing(full);
      setForm({
        customer_id: full.customer_id,
        project_name: full.project_name ?? "",
        contact_person: full.contact_person ?? "",
        order_source: full.order_source ?? "",
        quote_date: full.quote_date,
        status: full.status,
        judgment: full.judgment ?? "",
        notes: full.notes ?? "",
        quantity: full.quantity != null ? String(full.quantity) : "",
        unit: full.unit || "個",
        charge: full.charge != null ? String(full.charge) : "",
        size: full.size ?? "",
        competitor: full.competitor ?? "",
        chuck: full.chuck ?? "",
        business_model: full.business_model ?? "",
        difficulty: full.difficulty ?? "",
        due_term: full.due_term ?? "",
        busy: full.busy ?? "",
        track_record: full.track_record ?? "",
        machine: full.machine ?? "",
        software: full.software ?? "",
        travel: full.travel ?? "",
        lines: (full.lines || []).map((line) => ({
          item_id: line.item_id,
          description: line.description || line.item_name,
          quantity: line.quantity,
          unit_price: line.unit_price,
        })),
      });
      setFormError("");
      setModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積の読み込みに失敗しました。");
    }
  }

  // 複製: open the quote's form filled from a past quote; saving creates a new quote.
  async function openCopy(quote: Quote) {
    try {
      const full = await apiFetch<Quote>(`/quotes/${quote.id}`);
      setDetailOpen(false);
      setNotice("");
      if ((full.origin || quoteType) === "3D") {
        setCalc3DEditQuote(null);
        setCalc3DCopyQuote(full);
        setCalc3DOpen(true);
      } else {
        setCalcEditQuote(null);
        setCalcCopyQuote(full);
        setCalcOpen(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積の読み込みに失敗しました。");
    }
  }

  function copySaved(source: Quote | null, saved: Quote) {
    if (source) setNotice(`見積 ${saved.quote_no} を作成しました（${source.quote_no} を複製）。`);
    loadAll();
  }

  // A 品名 added to 品名マスタ by the save: after the 複製 notice when it was a copy.
  function addNotice(message: string | undefined, copied: boolean) {
    if (!message) return;
    setNotice((prev) => (copied && prev ? `${prev} ${message}` : message));
  }

  // Called with the quote as it was before saving (null for a new one) and as saved:
  // 受注/特急受注 asks where to transfer it; a 判定 changed back asks about undoing the transfer.
  function afterQuoteSaved(before: Pick<Quote, "judgment"> | null, saved: Quote) {
    const wasAccepted = isAcceptedJudgment(before?.judgment);
    const nowAccepted = isAcceptedJudgment(saved.judgment);
    if (nowAccepted && !wasAccepted && !saved.transfer) {
      openTransfer(saved);
    } else if (!nowAccepted && wasAccepted && saved.transfer) {
      setTransferError("");
      setUndoQuote(saved);
    }
  }

  function openTransfer(quote: Quote) {
    setTransferError("");
    setTransferQuote(quote);
  }

  // 受注台帳へ転記 / 納品台帳へ転記: that ledger's form opens filled in from the quote.
  function transferTo(target: "orders" | "sales") {
    if (!transferQuote) return;
    router.push(`/${target}?${FROM_QUOTE_PARAM}=${transferQuote.id}`);
  }

  async function declineTransfer() {
    if (!transferQuote) return;
    setTransferBusy(true);
    setTransferError("");
    try {
      const updated = await apiJson<Quote>(`/quotes/${transferQuote.id}`, "PUT", { transfer_declined: true });
      setQuotes((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (detailQuote?.id === updated.id) setDetailQuote(updated);
      setNotice(`見積 ${updated.quote_no} は転記しませんでした。`);
      setTransferQuote(null);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setTransferBusy(false);
    }
  }

  async function undoTransfer() {
    if (!undoQuote) return;
    setTransferBusy(true);
    setTransferError("");
    try {
      const result = await apiFetch<TransferUndo>(`/quotes/${undoQuote.id}/transfer`, { method: "DELETE" });
      setNotice(result.message);
      setUndoQuote(null);
      if (detailQuote?.id === undoQuote.id) {
        setDetailQuote(await apiFetch<Quote>(`/quotes/${undoQuote.id}`));
      }
      await loadAll();
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "取り消しに失敗しました。");
    } finally {
      setTransferBusy(false);
    }
  }

  function transferTarget(quote: Quote): string {
    if (!quote.transfer) return "";
    if (quote.transfer.kind === "order") return `/orders?q=${encodeURIComponent(quote.transfer.label)}`;
    // A 納品台帳 label is "<date> <品名>".
    const itemName = quote.transfer.label.split(" ").slice(1).join(" ");
    return `/sales?q=${encodeURIComponent(itemName)}`;
  }

  // The bar above an editor (見積条件): what the 見積の詳細 window offered, now that a click on a
  // row opens the editor.
  function editorActions(quote: Quote | null, close: () => void) {
    if (!quote) return null;
    const accepted = isAcceptedJudgment(quote.judgment);
    return (
      <div className="quote-edit-actions">
        <div className="quote-edit-actions-facts">
          <span className="mono">{quote.quote_no}</span>
          {quote.transfer ? (
            <span>
              転記済：<strong>{transferLabel(quote)}</strong>
            </span>
          ) : accepted ? (
            <span>{quote.transfer_declined ? "転記しない" : "未転記"}</span>
          ) : null}
        </div>
        <div className="quote-edit-actions-buttons">
          {accepted && !quote.transfer ? (
            <button
              className="btn btn-primary btn-sm"
              type="button"
              onClick={() => {
                close();
                openTransfer(quote);
              }}
            >
              受注台帳・納品台帳へ転記
            </button>
          ) : null}
          {quote.transfer ? (
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => router.push(transferTarget(quote))}
            >
              転記先を見る
            </button>
          ) : null}
          <a
            className="btn btn-secondary btn-sm"
            href={`/quotes/print?id=${quote.id}`}
            target="_blank"
            rel="noreferrer"
          >
            見積PDF
          </a>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            onClick={() => {
              close();
              openCopy(quote);
            }}
          >
            複製
          </button>
          {quote.source !== "legacy" ? (
            <button
              className="btn btn-danger btn-sm"
              type="button"
              onClick={() => {
                close();
                remove(quote);
              }}
            >
              削除
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  function updateForm<K extends keyof QuoteForm>(key: K, value: QuoteForm[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function changeCustomer(customerId: number) {
    setForm((prev) => (prev ? { ...prev, customer_id: customerId } : prev));
  }

  function changeStatus(status: string) {
    setForm((prev) => {
      if (!prev) return prev;
      const mapped: Record<string, string> = {
        accepted: "受注",
        rejected: "失注",
        on_hold: "保留",
        draft: "",
        sent: "",
      };
      return { ...prev, status, judgment: mapped[status] ?? prev.judgment };
    });
  }

  function changeJudgment(judgment: string) {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            judgment,
            status: JUDGMENT_STATUS[judgment] ?? prev.status,
          }
        : prev,
    );
  }

  function changeProjectName(value: string) {
    setForm((prev) => {
      if (!prev) return prev;
      const previous = prev.project_name;
      return {
        ...prev,
        project_name: value,
        lines: prev.lines.map((line) =>
          !line.description || line.description === previous
            ? { ...line, description: value }
            : line,
        ),
      };
    });
  }

  function setLineDescription(index: number, value: string) {
    setForm((prev) => {
      if (!prev) return prev;
      const lines = [...prev.lines];
      lines[index] = { ...lines[index], description: value };
      return { ...prev, lines };
    });
  }

  async function openDetail(quote: Quote) {
    try {
      const full = await apiFetch<Quote>(`/quotes/${quote.id}`);
      setDetailQuote(full);
      setDetailError("");
      setDetailOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積の読み込みに失敗しました。");
    }
  }

  async function updateDetailJudgment(value: string) {
    if (!detailQuote) return;
    setDetailError("");
    try {
      const status = JUDGMENT_STATUS[value] ?? detailQuote.status;
      const updated = await apiJson<Quote>(`/quotes/${detailQuote.id}`, "PUT", {
        judgment: value || null,
        status,
      });
      const before = detailQuote;
      setDetailQuote(updated);
      setQuotes((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      afterQuoteSaved(before, updated);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "判定の変更に失敗しました。");
    }
  }

  function setLineNumber(index: number, key: "quantity" | "unit_price", value: number) {
    setForm((prev) => {
      if (!prev) return prev;
      const lines = [...prev.lines];
      lines[index] = { ...lines[index], [key]: value };
      return { ...prev, lines };
    });
  }

  function addLine() {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            lines: [
              ...prev.lines,
              {
                item_id: null,
                description: prev.project_name,
                quantity: 1,
                unit_price: 0,
              },
            ],
          }
        : prev,
    );
  }

  function removeLine(index: number) {
    setForm((prev) => {
      if (!prev || prev.lines.length === 1) return prev;
      return { ...prev, lines: prev.lines.filter((_, lineIndex) => lineIndex !== index) };
    });
  }

  const total = form
    ? form.lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unit_price), 0)
    : 0;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;

    if (!form.customer_id) {
      setFormError("顧客を選択してください。");
      return;
    }
    if (form.lines.some((line) => !line.description.trim() || line.quantity < 1)) {
      setFormError("品名（案件名）と数量を確認してください。");
      return;
    }

    setSaving(true);
    setFormError("");
    const payload = {
      customer_id: Number(form.customer_id),
      project_name: form.project_name || null,
      contact_person: form.contact_person || null,
      order_source: form.order_source || null,
      quote_date: form.quote_date,
      status: form.status,
      judgment: form.judgment || null,
      origin: editing ? editing.origin : quoteType,
      notes: form.notes || null,
      quantity: form.quantity === "" ? null : Number(form.quantity),
      charge: form.charge === "" ? null : Number(form.charge),
      size: form.size || null,
      competitor: form.competitor || null,
      chuck: form.chuck || null,
      business_model: form.business_model || null,
      difficulty: form.difficulty || null,
      due_term: form.due_term || null,
      busy: form.busy || null,
      track_record: form.track_record || null,
      machine: form.machine || null,
      software: form.software || null,
      travel: form.travel || null,
      lines: form.lines.map((line) => ({
        item_id: line.item_id,
        description: line.description || form.project_name || null,
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
      })),
    };

    try {
      const saved = editing
        ? await apiJson<Quote>(`/quotes/${editing.id}`, "PUT", payload)
        : await apiJson<Quote>("/quotes", "POST", payload);
      setModalOpen(false);
      setNotice("");
      afterQuoteSaved(editing, saved);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  async function remove(quote: Quote) {
    const kept = quote.transfer ? `\n転記した行（${transferLabel(quote)}）は削除されずに残ります。` : "";
    if (!window.confirm(`見積「${quote.quote_no}」を削除しますか？\nこの操作は取り消せません。${kept}`)) return;
    try {
      await apiFetch(`/quotes/${quote.id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  const totalPages = Math.max(1, Math.ceil(quotes.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const sortedQuotes = [...quotes].sort((a, b) => {
    switch (sortOrder) {
      case "date_asc":
        return a.quote_date.localeCompare(b.quote_date) || a.id - b.id;
      case "amount_desc":
        return b.total_amount - a.total_amount || b.quote_date.localeCompare(a.quote_date);
      case "amount_asc":
        return a.total_amount - b.total_amount || b.quote_date.localeCompare(a.quote_date);
      case "date_desc":
      default:
        return b.quote_date.localeCompare(a.quote_date) || b.id - a.id;
    }
  });
  const pagedQuotes = sortedQuotes.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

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

  const conditionOrigin = editing?.origin || quoteType;
  const isThreeD = conditionOrigin === "3D";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">見積</h1>
          <p className="page-subtitle">見積の作成と状況を管理します。行をクリックすると見積条件（編集画面）を開きます。</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="btn btn-secondary" href="#quote-graphs">
            グラフを見る
          </a>
          <Link className="btn btn-secondary" href="/ai-quote">
            AI見積支援（図面から）
          </Link>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => {
              if (quoteType === "L加工") {
                setCalcEditQuote(null);
                setCalcOpen(true);
              } else {
                setCalc3DEditQuote(null);
                setCalc3DOpen(true);
              }
            }}
          >
            新しい見積
          </button>
        </div>
      </div>

      <div className="report-tabs" role="tablist" aria-label="見積の種類" style={{ maxWidth: 360 }}>
        <button
          className={`report-tab${quoteType === "L加工" ? " active" : ""}`}
          type="button"
          role="tab"
          aria-selected={quoteType === "L加工"}
          onClick={() => switchType("L加工")}
        >
          L加工
        </button>
        <button
          className={`report-tab${quoteType === "3D" ? " active" : ""}`}
          type="button"
          role="tab"
          aria-selected={quoteType === "3D"}
          onClick={() => switchType("3D")}
        >
          3D
        </button>
      </div>
      <p className="small muted" style={{ marginTop: -10, marginBottom: 14 }}>
        {quoteType === "L加工"
          ? "L加工は「見積条件」で加工時間から単価を算出します。"
          : "3Dは計測条件（使用機器・作業時間・移動時間）から見積金額を算出します。"}
      </p>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-info">{notice}</div> : null}

      {viewMode === "list" ? (
      <div className="card">
        <div className="card-body">
          <form
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              loadAll(query, statusFilter, quoteType);
            }}
          >
            <input
              type="search"
              placeholder="見積番号・顧客名・案件名で検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                loadAll(query, event.target.value, quoteType);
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
            <span className="toolbar-label">並び順：</span>
            <select
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value);
                setPage(1);
              }}
              aria-label="並び順"
            >
              <option value="date_desc">見積日（新しい順）</option>
              <option value="date_asc">見積日（古い順）</option>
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
                setStatusFilter("");
                loadAll("", "", quoteType);
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : quotes.length === 0 ? (
            <div className="empty">
              <div className="empty-title">{quoteType}の見積がまだありません</div>
              「新しい見積」から登録してください。
            </div>
          ) : (
            <div className="table-wrap">
              <table className="quotes-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>見積番号</th>
                    <th>顧客</th>
                    <th>案件名</th>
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
                        見積日 <span className="sort-mark">{dateSortMark}</span>
                      </button>
                    </th>
                    <th>状態</th>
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
                        金額 <span className="sort-mark">{amountSortMark}</span>
                      </button>
                    </th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedQuotes.map((quote, index) => (
                    <tr
                      key={quote.id}
                      className="clickable-row"
                      onClick={() => openEdit(quote)}
                    >
                      <td className="mono">
                        {(safePage - 1) * PAGE_SIZE + index + 1}
                      </td>
                      <td>
                        <span className="mono">{quote.quote_no}</span>
                      </td>
                      <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{quote.customer_name}</td>
                      <td className="cell-wrap">{quote.project_name || "—"}</td>
                      <td>{formatDate(quote.quote_date)}</td>
                      <td>
                        <QuoteStatusBadge status={quote.status} />
                      </td>
                      <td className="num">{yen(quote.total_amount)}</td>
                      <td>
                        <div className="table-actions">
                          {quote.source === "legacy" ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                openDetail(quote);
                              }}
                            >
                              詳細
                            </button>
                          ) : null}
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openEdit(quote);
                            }}
                          >
                            編集
                          </button>
                          {quote.source !== "legacy" ? (
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                remove(quote);
                              }}
                            >
                              削除
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            page={safePage}
            total={quotes.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>
      ) : (
        <div className="card">
          <div className="card-body">
            <QuoteHistoryTable
              quotes={quotes}
              customers={customers}
              quoteType={quoteType}
              // Imported quotes have no 見積条件 to edit: they open in the 詳細 view.
              onSelect={(quote) => (quote.source === "legacy" ? openDetail(quote) : openEdit(quote))}
              onCopy={openCopy}
            />
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? "見積を編集" : "見積を追加"}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setModalOpen(false)}>
              キャンセル
            </button>
            <button className="btn btn-primary" type="submit" form="quote-form" disabled={saving}>
              {saving ? "保存中..." : "保存する"}
            </button>
          </>
        }
      >
        {form ? (
          <form id="quote-form" onSubmit={save}>
            {editorActions(editing, () => setModalOpen(false))}
            {formError ? <div className="alert alert-error">{formError}</div> : null}

            <div className="form-grid">
              <div className="field full">
                <label htmlFor="quote-project">案件名</label>
                <input
                  id="quote-project"
                  type="text"
                  value={form.project_name}
                  onChange={(event) => changeProjectName(event.target.value)}
                  placeholder="例：近鉄、フランジ、ZC-01721"
                />
              </div>

              <div className="field">
                <label htmlFor="quote-contact-person">担当者名</label>
                <input
                  id="quote-contact-person"
                  type="text"
                  value={form.contact_person}
                  onChange={(event) => updateForm("contact_person", event.target.value)}
                  placeholder="例：山田"
                />
              </div>

              <div className="field">
                <label htmlFor="quote-order-source">発注元</label>
                <input
                  id="quote-order-source"
                  type="text"
                  value={form.order_source}
                  onChange={(event) => updateForm("order_source", event.target.value)}
                  placeholder="例：元請け会社名"
                />
              </div>

              <div className="field">
                <label htmlFor="quote-customer">顧客マスタ *</label>
                <select
                  id="quote-customer"
                  value={form.customer_id}
                  onChange={(event) => changeCustomer(Number(event.target.value))}
                  required
                >
                  <option value={0} disabled>
                    顧客を選択してください
                  </option>
                  {customers.map((customer) => (
                    <option
                      key={customer.id}
                      value={customer.id}
                      disabled={!customer.is_active}
                    >
                      {customer.code} — {customer.name}
                      {customer.is_active ? "" : "（無効）"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="quote-status">状態</label>
                <select
                  id="quote-status"
                  value={form.status}
                  onChange={(event) => changeStatus(event.target.value)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="quote-judgment">判定</label>
                <select
                  id="quote-judgment"
                  value={form.judgment}
                  onChange={(event) => changeJudgment(event.target.value)}
                >
                  <option value="">未設定</option>
                  {JUDGMENT_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="quote-date">見積日 *</label>
                <input
                  id="quote-date"
                  type="date"
                  value={form.quote_date}
                  onChange={(event) => updateForm("quote_date", event.target.value)}
                  required
                />
              </div>

              <div className="field full">
                <label htmlFor="quote-notes">メモ</label>
                <textarea
                  id="quote-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(event) => updateForm("notes", event.target.value)}
                  placeholder="例：納期、支払条件など"
                />
              </div>
            </div>

            <details className="quote-conditions-edit" style={{ marginTop: 16 }}>
              <summary>
                {isThreeD ? "3Dの見積根拠（任意）" : "L加工の見積根拠（任意）"}
              </summary>
              <div className="form-grid" style={{ marginTop: 12 }}>
                <div className="field">
                  <label htmlFor="quote-quantity">数量（{form.unit}）</label>
                  <input
                    id="quote-quantity"
                    type="number"
                    min={0}
                    value={form.quantity}
                    onChange={(event) => updateForm("quantity", event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quote-unit">単位</label>
                  <select
                    id="quote-unit"
                    value={form.unit}
                    onChange={(event) => updateForm("unit", event.target.value)}
                  >
                    <option value="個">個</option>
                    <option value="式">式</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="quote-charge">時間チャージ（円）</label>
                  <input
                    id="quote-charge"
                    type="number"
                    min={0}
                    value={form.charge}
                    onChange={(event) => updateForm("charge", event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quote-size">サイズ</label>
                  <input
                    id="quote-size"
                    value={form.size}
                    onChange={(event) => updateForm("size", event.target.value)}
                  />
                </div>
                {!isThreeD ? (
                  <>
                    <div className="field">
                      <label htmlFor="quote-competitor">競合</label>
                      <input
                        id="quote-competitor"
                        value={form.competitor}
                        onChange={(event) => updateForm("competitor", event.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="quote-chuck">チャック</label>
                      <input
                        id="quote-chuck"
                        value={form.chuck}
                        onChange={(event) => updateForm("chuck", event.target.value)}
                      />
                    </div>
                  </>
                ) : null}
                <div className="field">
                  <label htmlFor="quote-business">ビジモデ</label>
                  <input
                    id="quote-business"
                    value={form.business_model}
                    onChange={(event) => updateForm("business_model", event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quote-difficulty">難易度</label>
                  <input
                    id="quote-difficulty"
                    value={form.difficulty}
                    onChange={(event) => updateForm("difficulty", event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quote-due-term">納期</label>
                  <input
                    id="quote-due-term"
                    value={form.due_term}
                    onChange={(event) => updateForm("due_term", event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quote-busy">繁忙</label>
                  <input
                    id="quote-busy"
                    value={form.busy}
                    onChange={(event) => updateForm("busy", event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quote-track-record">実績</label>
                  <input
                    id="quote-track-record"
                    value={form.track_record}
                    onChange={(event) => updateForm("track_record", event.target.value)}
                  />
                </div>
                {isThreeD ? (
                  <>
                    <div className="field">
                      <label htmlFor="quote-machine">使用機器</label>
                      <input
                        id="quote-machine"
                        value={form.machine}
                        onChange={(event) => updateForm("machine", event.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="quote-software">使用ソフト</label>
                      <input
                        id="quote-software"
                        value={form.software}
                        onChange={(event) => updateForm("software", event.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="quote-travel">旅費交通費</label>
                      <input
                        id="quote-travel"
                        value={form.travel}
                        onChange={(event) => updateForm("travel", event.target.value)}
                      />
                    </div>
                  </>
                ) : null}
              </div>
            </details>

            <div style={{ marginTop: 18 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong style={{ fontSize: 13 }}>明細</strong>
                <button className="btn btn-secondary btn-sm" type="button" onClick={addLine}>
                  明細を追加
                </button>
              </div>

              <table className="line-table">
                <thead>
                  <tr>
                    <th style={{ width: "44%" }}>品名</th>
                    <th>数量</th>
                    <th>単価（円）</th>
                    <th style={{ textAlign: "right" }}>小計</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((line, index) => (
                    <tr key={index}>
                      <td>
                        <input
                          type="text"
                          value={line.description}
                          onChange={(event) => setLineDescription(index, event.target.value)}
                          placeholder="案件名・品名"
                          aria-label={`明細${index + 1}の品名`}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(event) =>
                            setLineNumber(index, "quantity", Number(event.target.value))
                          }
                          aria-label={`明細${index + 1}の数量`}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={line.unit_price}
                          onChange={(event) =>
                            setLineNumber(index, "unit_price", Number(event.target.value))
                          }
                          aria-label={`明細${index + 1}の単価`}
                        />
                      </td>
                      <td className="num" style={{ whiteSpace: "nowrap", paddingRight: 8 }}>
                        {yen(Number(line.quantity) * Number(line.unit_price))}
                      </td>
                      <td>
                        <button
                          className="btn btn-danger btn-sm"
                          type="button"
                          onClick={() => removeLine(index)}
                          disabled={form.lines.length === 1}
                          aria-label={`明細${index + 1}を削除`}
                        >
                          削除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="total-row">
                <span className="total-label">合計</span>
                <span className="total-value">{yen(total)}</span>
              </div>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={detailOpen}
        title="見積の詳細"
        onClose={() => setDetailOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setDetailOpen(false)}>
              閉じる
            </button>
            {detailQuote ? (
              <a
                className="btn btn-secondary"
                href={`/quotes/print?id=${detailQuote.id}`}
                target="_blank"
                rel="noreferrer"
              >
                見積PDF
              </a>
            ) : null}
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                if (detailQuote) openCopy(detailQuote);
              }}
            >
              複製
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                if (!detailQuote) return;
                setDetailOpen(false);
                openEdit(detailQuote);
              }}
            >
              編集
            </button>
            {detailQuote && detailQuote.source !== "legacy" ? (
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => {
                  const target = detailQuote;
                  setDetailOpen(false);
                  remove(target);
                }}
              >
                削除
              </button>
            ) : null}
            {detailQuote && isAcceptedJudgment(detailQuote.judgment) && !detailQuote.transfer ? (
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => {
                  setDetailOpen(false);
                  openTransfer(detailQuote);
                }}
              >
                受注台帳・納品台帳へ転記
              </button>
            ) : null}
          </>
        }
      >
        {detailQuote ? (
          <>
            {detailError ? <div className="alert alert-error">{detailError}</div> : null}
            {detailQuote.transfer ? (
              <div className="alert alert-info">
                転記済：<strong>{transferLabel(detailQuote)}</strong>
              </div>
            ) : null}
            <div className="detail-grid">
              <div>
                <div className="small muted">見積番号</div>
                <div className="mono">{detailQuote.quote_no}</div>
              </div>
              <div>
                <div className="small muted">顧客</div>
                <div style={{ fontWeight: 600 }}>{detailQuote.customer_name}</div>
              </div>
              <div>
                <div className="small muted">案件名</div>
                <div style={{ fontWeight: 600 }}>{detailQuote.project_name || "—"}</div>
              </div>
              <div>
                <div className="small muted">見積日</div>
                <div>{formatDate(detailQuote.quote_date)}</div>
              </div>
              <div>
                <div className="small muted">元</div>
                <div>{detailQuote.origin || (detailQuote.source === "legacy" ? "取込" : "手動")}</div>
              </div>
              <div>
                <div className="small muted">判定</div>
                <div style={{ fontWeight: 600 }}>
                  <select
                    value={detailQuote.judgment || ""}
                    onChange={(event) => updateDetailJudgment(event.target.value)}
                    aria-label="判定を変更"
                  >
                    <option value="">未判定</option>
                    {JUDGMENT_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <div className="small muted">数量</div>
                <div>
                  {(detailQuote.quantity ?? detailQuote.lines[0]?.quantity ?? null) !== null
                    ? (detailQuote.quantity ?? detailQuote.lines[0]?.quantity)?.toLocaleString("ja-JP")
                    : "—"}
                </div>
              </div>
              <div>
                <div className="small muted">時間チャージ</div>
                <div>{detailQuote.charge !== null ? yen(detailQuote.charge) : "—"}</div>
              </div>
              <div>
                <div className="small muted">単価</div>
                <div>{detailQuote.piece_price != null ? yen(detailQuote.piece_price) : "—"}</div>
              </div>
              <div>
                <div className="small muted">見積金額</div>
                <div style={{ fontWeight: 600 }}>{yen(detailQuote.total_amount)}</div>
              </div>
            </div>

            {quoteDetailRows(detailQuote).length > 0 ? (
              <div style={{ marginTop: 18 }}>
                <strong style={{ fontSize: 13 }}>見積根拠</strong>
                <div className="detail-grid" style={{ marginTop: 8 }}>
                  {quoteDetailRows(detailQuote).map(([label, value]) => (
                    <div key={label}>
                      <div className="small muted">{label}</div>
                      <div>{value}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {detailQuote.notes && detailQuote.notes !== detailQuote.origin ? (
              <div style={{ marginTop: 14 }}>
                <div className="small muted">メモ</div>
                <div>{detailQuote.notes}</div>
              </div>
            ) : null}

            <div style={{ marginTop: 18 }}>
              <strong style={{ fontSize: 13 }}>明細</strong>
              <table className="line-table" style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th style={{ width: "50%" }}>内容</th>
                    <th>数量</th>
                    <th>単価（円）</th>
                    <th style={{ textAlign: "right" }}>金額</th>
                  </tr>
                </thead>
                <tbody>
                  {/* 単価 = 金額 ÷ 数量: imported L加工 lines keep the time charge as unit_price
                      (shown above as 時間チャージ), so it is not the 単価. */}
                  {detailQuote.lines.map((line, index) => (
                    <tr key={line.id}>
                      <td className="mono">{index + 1}</td>
                      <td>{line.description || line.item_name || "—"}</td>
                      <td>{line.quantity}</td>
                      <td>{yen(linePiecePrice(line))}</td>
                      <td className="num">{yen(line.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="total-row">
              <span className="total-label">合計</span>
              <span className="total-value">{yen(detailQuote.total_amount)}</span>
            </div>
          </>
        ) : null}
      </Modal>

      <QuoteCalculator
        open={calcOpen}
        customers={customers}
        quote={calcEditQuote}
        copyFrom={calcCopyQuote}
        actions={editorActions(calcEditQuote, () => {
          setCalcOpen(false);
          setCalcEditQuote(null);
        })}
        onClose={() => {
          setCalcOpen(false);
          setCalcEditQuote(null);
          setCalcCopyQuote(null);
        }}
        onSaved={(saved, message) => {
          setCalcOpen(false);
          setCalcEditQuote(null);
          setCalcCopyQuote(null);
          copySaved(calcCopyQuote, saved);
          afterQuoteSaved(calcEditQuote, saved);
          addNotice(message, calcCopyQuote !== null);
        }}
      />

      <Quote3DForm
        open={calc3DOpen}
        customers={customers}
        quote={calc3DEditQuote}
        copyFrom={calc3DCopyQuote}
        actions={editorActions(calc3DEditQuote, () => {
          setCalc3DOpen(false);
          setCalc3DEditQuote(null);
        })}
        onClose={() => {
          setCalc3DOpen(false);
          setCalc3DEditQuote(null);
          setCalc3DCopyQuote(null);
        }}
        onSaved={(saved, message) => {
          setCalc3DOpen(false);
          setCalc3DEditQuote(null);
          setCalc3DCopyQuote(null);
          copySaved(calc3DCopyQuote, saved);
          afterQuoteSaved(calc3DEditQuote, saved);
          addNotice(message, calc3DCopyQuote !== null);
        }}
      />

      {/* 判定 → 受注/特急受注: where the quote goes (client request 2026-12-26). */}
      <Modal
        open={transferQuote !== null}
        title="受注台帳・納品台帳への転記"
        onClose={() => setTransferQuote(null)}
      >
        {transferQuote ? (
          <div className="transfer-choice">
            {transferError ? <div className="alert alert-error">{transferError}</div> : null}
            <p className="transfer-choice-lead">
              見積 <span className="mono">{transferQuote.quote_no}</span> を「{transferQuote.judgment}」にしました。転記先を選んでください。
            </p>
            <div className="transfer-choice-facts">
              <span>{transferQuote.customer_name}</span>
              <span>{transferQuote.project_name || "—"}</span>
              {transferQuote.lines[0] ? (
                <span>数量 {transferQuote.lines[0].quantity.toLocaleString("ja-JP")}</span>
              ) : null}
              <span>{yen(transferQuote.total_amount)}</span>
            </div>
            <div className="transfer-choice-buttons">
              <button
                className="btn btn-primary"
                type="button"
                disabled={transferBusy}
                onClick={() => transferTo("orders")}
              >
                受注台帳へ転記
              </button>
              <button
                className="btn btn-primary"
                type="button"
                disabled={transferBusy}
                onClick={() => transferTo("sales")}
              >
                納品台帳へ転記
              </button>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={transferBusy}
                onClick={declineTransfer}
              >
                {transferBusy ? "保存中..." : "転記しない"}
              </button>
            </div>
            <p className="small muted transfer-choice-hint">
              選んだ台帳の入力画面が、見積の内容（顧客・品名・数量・単価）を入れた状態で開きます。納期や納品日を確認して保存してください。
              「転記しない」を選んでも、あとから見積条件の画面で転記できます。
            </p>
          </div>
        ) : null}
      </Modal>

      {/* 判定 changed back from 受注/特急受注: asked, not done by itself (client OK 2026-12-26). */}
      <Modal
        open={undoQuote !== null}
        title="転記した行の取り消し"
        onClose={() => setUndoQuote(null)}
        footer={
          <>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={transferBusy}
              onClick={() => setUndoQuote(null)}
            >
              取り消さない
            </button>
            <button className="btn btn-danger" type="button" disabled={transferBusy} onClick={undoTransfer}>
              {transferBusy ? "処理中..." : "取り消す"}
            </button>
          </>
        }
      >
        {undoQuote ? (
          <div className="transfer-choice">
            {transferError ? <div className="alert alert-error">{transferError}</div> : null}
            <p className="transfer-choice-lead">
              見積 <span className="mono">{undoQuote.quote_no}</span> の判定を「{undoQuote.judgment || "未判定"}」に変更しました。この見積は
              <strong>{transferLabel(undoQuote)}</strong> に転記されています。転記した行を取り消しますか？
            </p>
            <p className="small muted">
              {undoQuote.transfer?.linked
                ? "この見積は直接入力された行に紐づけています。取り消すと紐づけだけを解除し、行はそのまま残ります。"
                : undoQuote.transfer?.kind === "order"
                  ? "受注を削除します。納品記録がある受注は削除せず、状態を「取消」にします。"
                  : "納品台帳の行を削除します。請求済みの行は取り消せません。"}
            </p>
          </div>
        ) : null}
      </Modal>

      <div id="quote-graphs" style={{ marginTop: 28 }}>
        <h2 className="report-title">見積グラフ（{quoteType}）</h2>
        <p className="small muted" style={{ marginTop: 2, marginBottom: 12 }}>
          {quoteType}の見積だけを集計しています。L加工と3Dは別々に確認できます。
        </p>
        <ReportView
          tabs={quoteType === "3D" ? QUOTE_TABS_3D : QUOTE_TABS_L}
          showHeader={false}
          filteredQuotes={quotes}
          customers={customers}
          onQuoteSelect={(quote) =>
            quote.source === "legacy" ? openDetail(quote) : openEdit(quote)
          }
        />
      </div>
    </>
  );
}


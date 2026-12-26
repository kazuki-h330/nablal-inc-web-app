"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { OrderStatusBadge } from "@/components/StatusBadge";
import TransferCheckPanel from "@/components/TransferCheckPanel";
import { apiFetch, apiJson } from "@/lib/api";
import { formatDate, linePiecePrice, today, yen } from "@/lib/format";
import { customerItemOptions, stepGroupFor } from "@/lib/itemOptions";
import {
  FROM_QUOTE_PARAM,
  matchQuoteItem,
  quoteItemLabel,
  transferLabel,
} from "@/lib/quoteTransfer";
import type { Customer, Item, Order, Quote, QuoteMatch, TransferRow } from "@/lib/types";

const NEW_ITEM = "__new__";

type OrderPayload = {
  customer_id: number;
  project_name: string | null;
  notes: string | null;
  lines?: Array<{ description: string | null }>;
  [key: string]: unknown;
};

// Asked before a new 受注 is saved, so the same order is not entered twice (lib/quoteTransfer.ts).
type TransferCheck =
  | { mode: "rows"; rows: TransferRow[]; payload: OrderPayload }
  | { mode: "quotes"; quotes: QuoteMatch[]; payload: OrderPayload };

type OrderLineForm = {
  item_id: number | null;
  description: string;
  quantity: number;
  unit_price: number;
  delivered_quantity: number;
};

type OrderForm = {
  customer_id: number;
  project_name: string;
  order_date: string;
  due_date: string;
  start_month: string;
  monthly_quantity: number;
  monthly_amount: number;
  month_count: number;
  fiscal_year: number | null;
  status: string;
  notes: string;
  lines: OrderLineForm[];
};

const STATUS_OPTIONS = [
  { value: "open", label: "未着手" },
  { value: "in_progress", label: "進行中" },
  { value: "completed", label: "完了" },
  { value: "cancelled", label: "取消" },
];

const PAGE_SIZE = 30;

function addMonths(month: string, offset: number): string {
  if (!month) return "";
  const [year, monthNumber] = month.slice(0, 7).split("-").map(Number);
  if (!year || !monthNumber) return "";
  const date = new Date(year, monthNumber - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

function fiscalYearOf(date: string): number | null {
  if (!date) return null;
  const [year, month] = date.slice(0, 7).split("-").map(Number);
  if (!year || !month) return null;
  return month >= 5 ? year : year - 1;
}

function averageUnitPrice(order: Order): number {
  const quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  return quantity ? Math.round(order.total_amount / quantity) : 0;
}

function recalcPlan(form: OrderForm): OrderForm {
  const totalQuantity = form.lines.reduce((sum, line) => sum + Number(line.quantity), 0);
  const totalAmount = form.lines.reduce(
    (sum, line) => sum + Number(line.quantity) * Number(line.unit_price),
    0,
  );

  let monthCount = form.month_count;
  let dueDate = form.due_date;
  let monthlyAmount = form.monthly_amount;

  if (form.monthly_quantity > 0 && totalQuantity > 0) {
    monthCount = Math.ceil(totalQuantity / form.monthly_quantity);
    if (form.start_month) {
      dueDate = addMonths(form.start_month, monthCount - 1);
    }
    monthlyAmount = Math.round(
      form.monthly_quantity * (totalQuantity ? totalAmount / totalQuantity : 0),
    );
  }

  return {
    ...form,
    month_count: monthCount,
    due_date: dueDate,
    monthly_amount: monthlyAmount,
    fiscal_year: fiscalYearOf(dueDate),
  };
}

function emptyForm(): OrderForm {
  // No customer picked yet: 顧客 comes first, and it decides which 品名 are offered.
  return {
    customer_id: 0,
    project_name: "",
    order_date: today(),
    due_date: "",
    start_month: "",
    monthly_quantity: 0,
    monthly_amount: 0,
    month_count: 0,
    fiscal_year: null,
    status: "open",
    notes: "",
    lines: [
      {
        item_id: null,
        description: "",
        quantity: 1,
        unit_price: 0,
        delivered_quantity: 0,
      },
    ],
  };
}

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [page, setPage] = useState(1);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [sortOrder, setSortOrder] = useState("due_asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Order | null>(null);
  const [form, setForm] = useState<OrderForm | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [linesLocked, setLinesLocked] = useState(false);
  const [showLines, setShowLines] = useState(false);
  // 「＋新しい品名を登録」: a first-time 品名, typed in and added to 品名マスタ on save.
  const [newItemMode, setNewItemMode] = useState(false);
  // A quote being transferred (転記) here: /orders?from_quote=ID, from the 見積 screen.
  const [fromQuote, setFromQuote] = useState<Quote | null>(null);
  const [fromQuoteMatched, setFromQuoteMatched] = useState(true);
  const [check, setCheck] = useState<TransferCheck | null>(null);
  const [notice, setNotice] = useState("");
  const checkRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (check) checkRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [check]);

  const itemOptions = useMemo(
    () => customerItemOptions(items, form?.customer_id ?? 0),
    [items, form?.customer_id],
  );
  // A new 「…_L3」 whose L1/L2 are in 品名マスタ: it will be added to that entry.
  const newItemGroup =
    newItemMode && form?.project_name.trim()
      ? stepGroupFor(items, Number(form.customer_id), form.project_name.trim())
      : null;

  async function loadAll(
    search = query,
    status = statusFilter,
  ): Promise<{ items: Item[] } | null> {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (status) params.set("status_filter", status);
      const [ordersData, customersData, itemsData] = await Promise.all([
        apiFetch<Order[]>(`/orders?${params.toString()}`),
        apiFetch<Customer[]>("/customers"),
        apiFetch<Item[]>("/items").catch(() => [] as Item[]),
      ]);
      setOrders(ordersData);
      setPage(1);
      setCustomers(customersData);
      setItems(itemsData);
      setError("");
      return { items: itemsData };
    } catch (err) {
      setError(err instanceof Error ? err.message : "受注の読み込みに失敗しました。");
      return null;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get("q") ?? "";
    const initialStatus = params.get("status") ?? "";
    const quoteId = Number(params.get(FROM_QUOTE_PARAM));
    setQuery(initialQuery);
    setStatusFilter(initialStatus);
    setShowCompleted(initialStatus === "completed");
    loadAll(initialQuery, initialStatus).then((loaded) => {
      if (loaded && quoteId) openFromQuote(quoteId, loaded.items);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearFromQuote() {
    setFromQuote(null);
    // So reloading the page does not open the transfer again.
    if (new URLSearchParams(window.location.search).has(FROM_QUOTE_PARAM)) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }

  function closeModal() {
    setModalOpen(false);
    setCheck(null);
    clearFromQuote();
  }

  // 転記: the new-order form filled in from the quote. Its 品名 is the customer's 品名 it matches
  // (納品台帳 spelling), else left to be picked, as 受注残 needs the same spelling as the 納品台帳.
  async function openFromQuote(quoteId: number, itemList: Item[]) {
    try {
      const quote = await apiFetch<Quote>(`/quotes/${quoteId}`);
      if (quote.transfer) {
        setError(`見積 ${quote.quote_no} はすでに転記されています（${transferLabel(quote)}）。`);
        clearFromQuote();
        return;
      }
      const matched = matchQuoteItem(customerItemOptions(itemList, quote.customer_id), quote);
      const lines: OrderLineForm[] =
        quote.lines.length > 0
          ? quote.lines.map((line, index) => ({
              item_id: null,
              description: index === 0 ? matched ?? "" : line.description || line.item_name,
              quantity: line.quantity || 1,
              unit_price: linePiecePrice(line),
              delivered_quantity: 0,
            }))
          : [
              {
                item_id: null,
                description: matched ?? "",
                quantity: quote.quantity || 1,
                unit_price: quote.piece_price ?? quote.total_amount,
                delivered_quantity: 0,
              },
            ];
      setEditing(null);
      setForm({
        ...emptyForm(),
        customer_id: quote.customer_id,
        project_name: matched ?? "",
        notes: `見積 ${quote.quote_no} から転記`,
        lines,
      });
      setFromQuote(quote);
      setFromQuoteMatched(matched !== null);
      setFormError("");
      setCheck(null);
      setLinesLocked(false);
      setShowLines(lines.length > 1);
      setNewItemMode(false);
      setModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積の読み込みに失敗しました。");
      clearFromQuote();
    }
  }

  function openCreate() {
    if (customers.length === 0) {
      setError("先に顧客を登録してください。");
      return;
    }
    setEditing(null);
    setForm(emptyForm());
    setFormError("");
    setCheck(null);
    clearFromQuote();
    setLinesLocked(false);
    setShowLines(false);
    setNewItemMode(false);
    setModalOpen(true);
  }

  function openEdit(order: Order) {
    setEditing(order);
    setLinesLocked(
      order.status === "completed" ||
        order.lines.some((line) => line.delivered_quantity > 0),
    );
    setForm({
      customer_id: order.customer_id,
      project_name: order.project_name ?? "",
      order_date: order.order_date,
      due_date: order.due_date ?? "",
      start_month: order.start_month ?? "",
      monthly_quantity: order.monthly_quantity ?? 0,
      monthly_amount: order.monthly_amount ?? 0,
      month_count: order.month_count ?? 0,
      fiscal_year: order.fiscal_year ?? fiscalYearOf(order.due_date ?? ""),
      status: order.status,
      notes: order.notes ?? "",
      lines: order.lines.map((line) => ({
        item_id: line.item_id,
        description: line.description || line.item_name,
        quantity: line.quantity,
        unit_price: line.unit_price,
        delivered_quantity: line.delivered_quantity,
      })),
    });
    setFormError("");
    setCheck(null);
    clearFromQuote();
    setShowLines(order.lines.length > 1);
    setNewItemMode(false);
    setModalOpen(true);
  }

  function updateForm<K extends keyof OrderForm>(key: K, value: OrderForm[K]) {
    setForm((prev) => {
      if (!prev) return prev;
      const next = { ...prev, [key]: value };
      if (key === "start_month" || key === "monthly_quantity") {
        return recalcPlan(next);
      }
      if (key === "due_date") {
        return { ...next, fiscal_year: fiscalYearOf(String(value || "")) };
      }
      return next;
    });
  }

  function changeCustomer(customerId: number) {
    // Another customer has other 品名: clear the one picked (and the price it brought), as the
    // 納品台帳 form does.
    setForm((prev) => {
      if (!prev || prev.customer_id === customerId) return prev;
      const previous = prev.project_name;
      const previousPrice = customerItemOptions(items, prev.customer_id).find(
        (option) => option.name === previous,
      )?.unitPrice;
      return {
        ...prev,
        customer_id: customerId,
        project_name: "",
        lines: prev.lines.map((line) =>
          previous && line.description === previous
            ? {
                ...line,
                description: "",
                unit_price: line.unit_price === previousPrice ? 0 : line.unit_price,
              }
            : line,
        ),
      };
    });
    setNewItemMode(false);
  }

  function changeProjectName(value: string) {
    setForm((prev) => {
      if (!prev) return prev;
      const previous = prev.project_name;
      const options = customerItemOptions(items, prev.customer_id);
      const previousPrice = options.find((option) => option.name === previous)?.unitPrice;
      const price = options.find((option) => option.name === value)?.unitPrice;
      return {
        ...prev,
        project_name: value,
        lines: prev.lines.map((line) =>
          !line.description || line.description === previous
            ? {
                ...line,
                description: value,
                // The 品名's master price (its 工程's own price for an L1/L2 spelling),
                // unless a price was typed in by hand.
                unit_price:
                  price !== undefined && (!line.unit_price || line.unit_price === previousPrice)
                    ? price
                    : line.unit_price,
              }
            : line,
        ),
      };
    });
  }

  function pickItem(value: string) {
    if (value === NEW_ITEM) {
      setNewItemMode(true);
      // A quote's 品名 not in the list is likely a first-time part: start from its name.
      changeProjectName(fromQuote && !fromQuoteMatched ? quoteItemLabel(fromQuote) : "");
      return;
    }
    setNewItemMode(false);
    changeProjectName(value);
  }

  function setTopQuantity(value: number) {
    setForm((prev) => {
      if (!prev || prev.lines.length !== 1) return prev;
      return recalcPlan({
        ...prev,
        lines: [{ ...prev.lines[0], quantity: Math.max(1, value) }],
      });
    });
  }

  function setTopUnitPrice(value: number) {
    setForm((prev) => {
      if (!prev || prev.lines.length !== 1) return prev;
      return recalcPlan({
        ...prev,
        lines: [{ ...prev.lines[0], unit_price: Math.max(0, value) }],
      });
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

  function setLineNumber(
    index: number,
    key: "quantity" | "unit_price" | "delivered_quantity",
    value: number,
  ) {
    setForm((prev) => {
      if (!prev) return prev;
      const lines = [...prev.lines];
      lines[index] = { ...lines[index], [key]: value };
      return recalcPlan({ ...prev, lines });
    });
  }

  function addLine() {
    setForm((prev) =>
      prev
        ? recalcPlan({
            ...prev,
            lines: [
              ...prev.lines,
              {
                item_id: null,
                description: prev.project_name,
                quantity: 1,
                unit_price: 0,
                delivered_quantity: 0,
              },
            ],
          })
        : prev,
    );
  }

  function removeLine(index: number) {
    setForm((prev) => {
      if (!prev || prev.lines.length === 1) return prev;
      return recalcPlan({
        ...prev,
        lines: prev.lines.filter((_, lineIndex) => lineIndex !== index),
      });
    });
  }

  const total = form
    ? form.lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unit_price), 0)
    : 0;
  const totalQuantity = form
    ? form.lines.reduce((sum, line) => sum + Number(line.quantity), 0)
    : 0;
  const formUnitPrice = totalQuantity ? Math.round(total / totalQuantity) : 0;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;

    if (!form.customer_id) {
      setFormError("顧客を選択してください。");
      return;
    }
    const addingItem = newItemMode && !linesLocked;
    const typedName = form.project_name.trim();
    if (addingItem && !typedName) {
      setFormError("新しい品名を入力してください。");
      return;
    }
    if (!linesLocked && form.lines.some((line) => !line.description.trim() || line.quantity < 1)) {
      setFormError("品名と数量を確認してください。");
      return;
    }

    setSaving(true);
    setFormError("");
    let projectName = form.project_name;
    let lines = form.lines;
    if (addingItem) {
      // A first-time 品名 goes into 品名マスタ, so the 納品台帳 form offers the same spelling.
      // One already in the list is used as it is, not added twice.
      if (!itemOptions.some((option) => option.name === typedName)) {
        try {
          // group_steps: a 「…_L3」 joins the entry that has its L1/L2 (comes back as that entry).
          const created = await apiJson<Item>("/items", "POST", {
            customer_id: Number(form.customer_id),
            name: typedName,
            unit_price: formUnitPrice,
            group_steps: true,
          });
          setItems((prev) =>
            prev.some((item) => item.id === created.id)
              ? prev.map((item) => (item.id === created.id ? created : item))
              : [...prev, created],
          );
        } catch (err) {
          setFormError(err instanceof Error ? err.message : "品名の登録に失敗しました。");
          setSaving(false);
          return;
        }
      }
      projectName = typedName;
      lines = form.lines.map((line) =>
        line.description === form.project_name ? { ...line, description: typedName } : line,
      );
      // Now in the list: if saving the order fails below, a retry does not add it again.
      setNewItemMode(false);
      setForm((prev) => (prev ? { ...prev, project_name: projectName, lines } : prev));
    }
    const payload: OrderPayload = {
      customer_id: Number(form.customer_id),
      project_name: projectName || null,
      order_date: form.order_date,
      due_date: form.due_date || null,
      start_month: form.start_month || null,
      monthly_quantity: Number(form.monthly_quantity) || null,
      monthly_amount: Number(form.monthly_amount) || null,
      month_count: Number(form.month_count) || null,
      fiscal_year: form.fiscal_year ?? null,
      status: form.status,
      notes: form.notes || null,
      ...(linesLocked
        ? {}
        : {
            lines: lines.map((line) => ({
              item_id: line.item_id,
              description: line.description || projectName || null,
              quantity: Number(line.quantity),
              unit_price: Number(line.unit_price),
              delivered_quantity: Number(line.delivered_quantity),
            })),
          }),
    };

    if (!editing) {
      setSaving(false);
      await createOrder(payload, true, fromQuote);
      return;
    }
    try {
      await apiJson<Order>(`/orders/${editing.id}`, "PUT", payload);
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  // A new 受注. First (checkFirst) it looks for what would make it a duplicate: for a transfer,
  // orders of that customer and 品名 entered by hand; for one entered by hand, accepted quotes of
  // that customer and 品名 not transferred yet. Either is asked about (TransferCheckPanel).
  async function createOrder(
    payload: OrderPayload,
    checkFirst: boolean,
    quote: Pick<Quote, "id" | "quote_no"> | null,
  ) {
    setSaving(true);
    setFormError("");
    try {
      const itemName = (payload.project_name || payload.lines?.[0]?.description || "").trim();
      if (checkFirst && itemName) {
        const params = new URLSearchParams({
          customer_id: String(payload.customer_id),
          item_name: itemName,
        });
        if (quote) {
          params.set("target", "order");
          const rows = await apiFetch<TransferRow[]>(`/quotes/${quote.id}/existing-rows?${params}`);
          if (rows.length > 0) {
            setCheck({ mode: "rows", rows, payload });
            return;
          }
        } else {
          const quotes = await apiFetch<QuoteMatch[]>(`/quotes/open-for-transfer?${params}`);
          if (quotes.length > 0) {
            setCheck({ mode: "quotes", quotes, payload });
            return;
          }
        }
      }
      const body = quote
        ? { ...payload, quote_id: quote.id, notes: payload.notes || `見積 ${quote.quote_no} から転記` }
        : payload;
      const created = await apiJson<Order>("/orders", "POST", body);
      setModalOpen(false);
      setCheck(null);
      clearFromQuote();
      setNotice(quote ? `見積 ${quote.quote_no} を受注台帳に転記しました（${created.order_no}）。` : "");
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  // The quote is the order already entered by hand: tie them instead of adding another.
  async function linkQuote(row: TransferRow) {
    if (!fromQuote) return;
    setSaving(true);
    setFormError("");
    try {
      await apiJson<Quote>(`/quotes/${fromQuote.id}/link`, "POST", { target: "order", id: row.id });
      setNotice(`見積 ${fromQuote.quote_no} を受注 ${row.label.split(" ")[0]} に紐づけました。`);
      setModalOpen(false);
      setCheck(null);
      clearFromQuote();
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "紐づけに失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  async function remove(order: Order) {
    if (!window.confirm(`受注「${order.order_no}」を削除しますか？\nこの操作は取り消せません。`)) return;
    try {
      await apiFetch(`/orders/${order.id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  const visibleOrders =
    showCompleted || statusFilter === "completed"
      ? orders
      : orders.filter((order) => order.status !== "completed");
  const totalPages = Math.max(1, Math.ceil(visibleOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const sortedOrders = [...visibleOrders].sort((a, b) => {
    switch (sortOrder) {
      case "date_asc":
        return a.order_date.localeCompare(b.order_date) || a.id - b.id;
      case "due_asc":
        if (!a.due_date && !b.due_date) return 0;
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return a.due_date.localeCompare(b.due_date) || a.id - b.id;
      case "due_desc":
        if (!a.due_date && !b.due_date) return 0;
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return b.due_date.localeCompare(a.due_date) || b.id - a.id;
      case "amount_desc":
        return b.total_amount - a.total_amount || b.order_date.localeCompare(a.order_date);
      case "amount_asc":
        return a.total_amount - b.total_amount || b.order_date.localeCompare(a.order_date);
      case "date_desc":
      default:
        return b.order_date.localeCompare(a.order_date) || b.id - a.id;
    }
  });
  const pagedOrders = sortedOrders.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function toggleDateSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "date_desc" ? "date_asc" : "date_desc"));
  }

  function toggleDueSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "due_asc" ? "due_desc" : "due_asc"));
  }

  function toggleAmountSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "amount_desc" ? "amount_asc" : "amount_desc"));
  }

  const dateSortMark = sortOrder === "date_asc" ? "↑" : sortOrder === "date_desc" ? "↓" : "";
  const dueSortMark = sortOrder === "due_asc" ? "↑" : sortOrder === "due_desc" ? "↓" : "";
  const amountSortMark =
    sortOrder === "amount_asc" ? "↑" : sortOrder === "amount_desc" ? "↓" : "";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">受注台帳</h1>
          <p className="page-subtitle">
            大型案件の受注・納期を管理します。小口案件は納品台帳で確認できます。
            行をクリックすると編集画面を開きます。
            「採番提案」は、Excelに管理番号がなかった受注に仮の番号を付けたものです。
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-primary" type="button" onClick={openCreate}>
            新しい受注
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
              loadAll(query, statusFilter);
            }}
          >
            <input
              type="search"
              placeholder="受注番号・顧客名・案件名で検索"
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
              <option value="">すべて（完了を除く）</option>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <label
              className="checkbox-inline"
              style={{ display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
            >
              <input
                type="checkbox"
                checked={showCompleted}
                onChange={(event) => {
                  setShowCompleted(event.target.checked);
                  setPage(1);
                }}
              />
              完了も表示
            </label>
            <span className="toolbar-label">並び順：</span>
            <select
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value);
                setPage(1);
              }}
              aria-label="並び順"
            >
              <option value="date_desc">受注日（新しい順）</option>
              <option value="date_asc">受注日（古い順）</option>
              <option value="due_asc">納期（近い順）</option>
              <option value="due_desc">納期（遠い順）</option>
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
                setShowCompleted(false);
                loadAll("", "");
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : visibleOrders.length === 0 ? (
            <div className="empty">
              <div className="empty-title">表示する受注がありません</div>
              完了した受注を表示するには「完了も表示」にチェックしてください。
            </div>
          ) : (
            <div className="table-wrap">
              <table className="ledger-table orders-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>受注番号</th>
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
                        受注日 <span className="sort-mark">{dateSortMark}</span>
                      </button>
                    </th>
                    <th
                      aria-sort={
                        sortOrder === "due_asc"
                          ? "ascending"
                          : sortOrder === "due_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort" type="button" onClick={toggleDueSort}>
                        納期 <span className="sort-mark">{dueSortMark}</span>
                      </button>
                    </th>
                    <th className="num">年度</th>
                    <th>状態</th>
                    <th className="num">残</th>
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
                        金額 <span className="sort-mark">{amountSortMark}</span>
                      </button>
                    </th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedOrders.map((order, index) => (
                    <tr
                      key={order.id}
                      className="clickable-row"
                      onClick={() => openEdit(order)}
                    >
                      <td className="mono">
                        {(safePage - 1) * PAGE_SIZE + index + 1}
                      </td>
                      <td>
                        <span className="mono">{order.order_no}</span>
                        {order.numbering_status === "proposed" ? (
                          <span
                            className="badge badge-progress"
                            style={{ marginLeft: 6 }}
                            title="Excelに管理番号がなかったため、採番提案に基づく仮番号です"
                          >
                            採番提案
                          </span>
                        ) : null}
                      </td>
                      <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{order.customer_name}</td>
                      <td className="cell-wrap">{order.project_name || "—"}</td>
                      <td>{formatDate(order.order_date)}</td>
                      <td>{formatDate(order.due_date)}</td>
                      <td className="num">{order.fiscal_year ?? "—"}</td>
                      <td>
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td className="num">{order.remaining_quantity.toLocaleString("ja-JP")}</td>
                      <td className="num">{yen(averageUnitPrice(order))}</td>
                      <td className="num">{yen(order.total_amount)}</td>
                      <td>
                        <div className="table-actions">
                          {order.remaining_quantity > 0 && order.status !== "completed" ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                router.push(`/deliveries?order_id=${order.id}`);
                              }}
                            >
                              納品
                            </button>
                          ) : null}
                          <button
                            className="btn btn-danger btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              remove(order);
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
          )}
          <Pagination
            page={safePage}
            total={visibleOrders.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editing ? "受注を編集" : fromQuote ? "見積から受注台帳へ転記" : "受注を追加"}
        onClose={closeModal}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={closeModal}>
              キャンセル
            </button>
            <button
              className="btn btn-primary"
              type="submit"
              form="order-form"
              disabled={saving || check !== null}
            >
              {saving ? "保存中..." : "保存する"}
            </button>
          </>
        }
      >
        {form ? (
          <form id="order-form" onSubmit={save}>
            {formError ? <div className="alert alert-error">{formError}</div> : null}
            {check ? (
              <div ref={checkRef}>
                {check.mode === "rows" ? (
                  <TransferCheckPanel
                    mode="rows"
                    ledger="受注台帳"
                    quoteNo={fromQuote?.quote_no ?? ""}
                    rows={check.rows}
                    busy={saving}
                    onLink={linkQuote}
                    onCreate={() => createOrder(check.payload, false, fromQuote)}
                    onBack={() => setCheck(null)}
                  />
                ) : (
                  <TransferCheckPanel
                    mode="quotes"
                    ledger="受注台帳"
                    quotes={check.quotes}
                    busy={saving}
                    onTransfer={(quote) => createOrder(check.payload, false, quote)}
                    onSkip={() => createOrder(check.payload, false, null)}
                    onBack={() => setCheck(null)}
                  />
                )}
              </div>
            ) : null}
            {fromQuote ? (
              <div className="alert alert-info">
                <div>
                  見積 <span className="mono">{fromQuote.quote_no}</span>（{formatDate(fromQuote.quote_date)}・
                  {quoteItemLabel(fromQuote)}）から転記しています。品名・数量・単価・納期を確認して保存してください。
                </div>
                {!fromQuoteMatched ? (
                  <div style={{ marginTop: 4 }}>
                    見積の品名「{quoteItemLabel(fromQuote)}」は品名一覧にありません。一覧から選ぶか、「＋新しい品名を登録（初品）」で登録してください。
                  </div>
                ) : null}
              </div>
            ) : null}
            {editing ? (
              // What the 詳細 window showed, now that a click opens this screen.
              <div className="order-edit-summary">
                <div className="order-edit-summary-facts">
                  <span className="mono">{editing.order_no}</span>
                  <OrderStatusBadge status={editing.status} />
                  <span>
                    残数量 <strong>{editing.remaining_quantity.toLocaleString("ja-JP")}</strong>
                  </span>
                  {editing.quote_no ? (
                    <span>
                      見積 <span className="mono">{editing.quote_no}</span> から転記
                    </span>
                  ) : null}
                </div>
                <div className="order-edit-summary-actions">
                  {editing.remaining_quantity > 0 && editing.status !== "completed" ? (
                    <button
                      className="btn btn-primary btn-sm"
                      type="button"
                      onClick={() => router.push(`/deliveries?order_id=${editing.id}`)}
                    >
                      納品を記録する
                    </button>
                  ) : null}
                  {editing.project_name ? (
                    <button
                      className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={() =>
                        router.push(`/sales?q=${encodeURIComponent(editing.project_name ?? "")}`)
                      }
                    >
                      納品台帳で見る
                    </button>
                  ) : null}
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => router.push("/deliveries")}
                  >
                    納品履歴・取消
                  </button>
                </div>
              </div>
            ) : null}
            {linesLocked ? (
              <div className="alert alert-info">
                <div>納品記録があるため、顧客・品名・数量・単価は変更できません。</div>
                {editing && (editing.remaining_quantity <= 0 || editing.status === "completed") ? (
                  <div style={{ marginTop: 4 }}>この受注はすべて納品済です。</div>
                ) : null}
              </div>
            ) : null}

            {/* 顧客 → 品名 → 状態 in reading order (on a phone, one column); on wider screens
                "dense" lets 状態 fill the space beside 顧客. */}
            <div className="form-grid order-form-grid">
              <div className="field">
                <label htmlFor="order-customer">顧客 *</label>
                <select
                  id="order-customer"
                  value={form.customer_id}
                  onChange={(event) => changeCustomer(Number(event.target.value))}
                  disabled={linesLocked}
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

              <div className="field full">
                <label htmlFor="order-item">品名 *</label>
                <select
                  id="order-item"
                  value={newItemMode ? NEW_ITEM : form.project_name}
                  onChange={(event) => pickItem(event.target.value)}
                  disabled={linesLocked || !form.customer_id}
                >
                  <option value="">品名を選択</option>
                  <option value={NEW_ITEM}>＋新しい品名を登録（初品）</option>
                  {itemOptions.map((option) => (
                    <option key={`${option.item.id}-${option.name}`} value={option.name}>
                      {option.name}
                    </option>
                  ))}
                  {/* An order taken under a name the list no longer has (an older spelling). */}
                  {!newItemMode &&
                  form.project_name &&
                  !itemOptions.some((option) => option.name === form.project_name) ? (
                    <option value={form.project_name}>{form.project_name}</option>
                  ) : null}
                </select>
                {newItemMode ? (
                  <input
                    id="order-new-item"
                    type="text"
                    value={form.project_name}
                    onChange={(event) => changeProjectName(event.target.value)}
                    placeholder="新しい品名を入力（例：近鉄_H2N2978_L1）"
                    aria-label="新しい品名"
                    autoFocus
                  />
                ) : null}
                <span className="hint">
                  {!form.customer_id
                    ? "先に顧客を選択してください。"
                    : newItemMode
                      ? newItemGroup
                        ? `保存すると品名マスタの「${newItemGroup.name}」の工程として登録され、納品台帳でも選べるようになります。`
                        : "保存すると品名マスタにも登録され、納品台帳でも選べるようになります。"
                      : "選択した顧客の品名を、アルファベット・五十音順で表示しています。"}
                </span>
              </div>

              <div className="field">
                <label htmlFor="order-status">状態</label>
                <select
                  id="order-status"
                  value={form.status}
                  onChange={(event) => updateForm("status", event.target.value)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {form.status === "completed" ? (
                  <span className="hint">完了にすると、すべて納品済になります。</span>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="order-date">受注日 *</label>
                <input
                  id="order-date"
                  type="date"
                  value={form.order_date}
                  onChange={(event) => updateForm("order_date", event.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="order-due">納期</label>
                <input
                  id="order-due"
                  type="date"
                  value={form.due_date}
                  onChange={(event) => updateForm("due_date", event.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="order-start">開始年月</label>
                <input
                  id="order-start"
                  type="date"
                  value={form.start_month}
                  onChange={(event) => updateForm("start_month", event.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="order-monthly-qty">月産（月あたり数量）</label>
                <input
                  id="order-monthly-qty"
                  type="number"
                  min={0}
                  value={form.monthly_quantity || ""}
                  onChange={(event) =>
                    updateForm("monthly_quantity", Number(event.target.value))
                  }
                  placeholder="例：30"
                />
              </div>

              <div className="field">
                <label htmlFor="order-quantity">数量（総数）</label>
                <input
                  id="order-quantity"
                  type="number"
                  min={1}
                  value={totalQuantity || ""}
                  onChange={(event) => setTopQuantity(Number(event.target.value))}
                  disabled={form.lines.length !== 1 || linesLocked}
                />
              </div>

              <div className="field">
                <label htmlFor="order-month-count">月数（自動）</label>
                <input
                  id="order-month-count"
                  type="number"
                  value={form.month_count || ""}
                  readOnly
                  disabled
                />
              </div>

              <div className="field">
                <label htmlFor="order-unit-price">単価（平均・自動）</label>
                <input
                  id="order-unit-price"
                  type="number"
                  min={0}
                  value={formUnitPrice || ""}
                  onChange={(event) => setTopUnitPrice(Number(event.target.value))}
                  disabled={form.lines.length !== 1 || linesLocked}
                  title={form.lines.length !== 1 ? "明細が複数あるため、明細側で編集してください" : undefined}
                />
              </div>

              <div className="field">
                <label htmlFor="order-monthly-amount">月商（単価×月産・自動）</label>
                <input
                  id="order-monthly-amount"
                  type="number"
                  min={0}
                  value={form.monthly_amount || ""}
                  onChange={(event) =>
                    updateForm("monthly_amount", Number(event.target.value))
                  }
                  placeholder="例：600000"
                />
              </div>

              <div className="field">
                <label>年度（自動）</label>
                <div className="small" style={{ paddingTop: 10 }}>
                  {form.fiscal_year ? `${form.fiscal_year}年度` : "—"}
                </div>
              </div>

              <div className="field full">
                <span className="hint">
                  月産を入力すると、Excelと同じように月数・納期・月商を自動計算します。
                  納期は開始年月から月数分を加えた月の1日です。
                </span>
              </div>

              <div className="field full">
                <label htmlFor="order-notes">メモ</label>
                <textarea
                  id="order-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(event) => updateForm("notes", event.target.value)}
                  placeholder="例：初回受注、納品方法など"
                />
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong style={{ fontSize: 13 }}>明細</strong>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => setShowLines((value) => !value)}
                  >
                    {showLines ? "明細を閉じる" : "明細を表示"}
                  </button>
                  {showLines ? (
                    <button
                      className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={addLine}
                      disabled={linesLocked}
                    >
                      明細を追加
                    </button>
                  ) : null}
                </div>
              </div>

              {showLines ? (
              <table className="line-table">
                <thead>
                  <tr>
                    <th style={{ width: "38%" }}>品名</th>
                    <th>数量</th>
                    <th>単価（円）</th>
                    <th>納品済</th>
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
                          disabled={linesLocked}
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
                          disabled={linesLocked}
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
                          disabled={linesLocked}
                          aria-label={`明細${index + 1}の単価`}
                        />
                      </td>
                      <td>
                        <span>{line.delivered_quantity}</span>
                      </td>
                      <td className="num" style={{ whiteSpace: "nowrap", paddingRight: 8 }}>
                        {yen(Number(line.quantity) * Number(line.unit_price))}
                      </td>
                      <td>
                        <button
                          className="btn btn-danger btn-sm"
                          type="button"
                          onClick={() => removeLine(index)}
                          disabled={linesLocked || form.lines.length === 1}
                          aria-label={`明細${index + 1}を削除`}
                        >
                          削除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              ) : (
                <div className="hint" style={{ marginTop: 6 }}>
                  数量・単価は上の入力欄で編集できます。複数明細に分ける場合は「明細を表示」を押してください。
                </div>
              )}

              <div className="total-row">
                <span className="total-label">合計</span>
                <span className="total-value">{yen(total)}</span>
              </div>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  );
}

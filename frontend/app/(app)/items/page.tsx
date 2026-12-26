"use client";

import { Fragment, useEffect, useRef, useState } from "react";

import Modal from "@/components/Modal";
import CustomerItemTable from "@/components/CustomerItemTable";
import Pagination from "@/components/Pagination";
import { apiFetch, apiJson } from "@/lib/api";
import { compareItemNames, formatDate, yen } from "@/lib/format";
import { spellingPrice } from "@/lib/itemOptions";
import type { Customer, Item, ItemSpellingUsage, ItemStep } from "@/lib/types";

type ItemForm = {
  code: string;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  is_active: boolean;
  customer_id: number | null;
  outer_diameter: string;
  inner_diameter: string;
  overall_length: string;
  rim_thickness: string;
  weight: string;
  material: string;
  tooth_hardening: string;
  material_form: string;
  remarks: string;
};

/** One spelling of the entry (the 品名 the 受注台帳・納品台帳 show), in the edit screen. */
type SpellingRow = {
  key: number;
  /** The spelling when the screen opened; null for a row added here. */
  original: string | null;
  name: string;
  /** Its 単価, used when the entry has 2+ spellings (工程). */
  price: number;
  /** Follows the 品名 field: an entry whose only spelling is its name. */
  linked: boolean;
};

const EMPTY_FORM: ItemForm = {
  code: "",
  name: "",
  category: "",
  unit: "個",
  unit_price: 0,
  is_active: true,
  customer_id: null,
  outer_diameter: "",
  inner_diameter: "",
  overall_length: "",
  rim_thickness: "",
  weight: "",
  material: "",
  tooth_hardening: "",
  material_form: "",
  remarks: "",
};

const PAGE_SIZE = 30;

/** Where a 工程's 単価 comes from, when it was not set here. */
function stepSourceNote(step: ItemStep): string {
  if (step.source === "sales") return `納品台帳 ${formatDate(step.sales_date)}`;
  if (step.source === "item") return "標準単価";
  return "";
}

/** The entry's spellings (display_name split on "|"), else its name. */
function spellingsOf(item: Item): string[] {
  const parts = (item.display_name || "").split("|").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 ? [...new Set(parts)] : [item.name];
}

/** 「近鉄_H2N2978_L3」 after 「…_L1」「…_L2」; empty when no spelling has a 工程 number. */
function nextStepName(names: string[]): string {
  let best: { prefix: string; number: number } | null = null;
  for (const name of names) {
    const match = name.trim().match(/^(.*?\S[\s_]+L)(\d+)$/i);
    if (match && (!best || Number(match[2]) > best.number)) {
      best = { prefix: match[1], number: Number(match[2]) };
    }
  }
  return best ? `${best.prefix}${best.number + 1}` : "";
}

/** How many rows of the edit screen carry this spelling (2+ with a rename = a merge). */
function countSpelling(rows: SpellingRow[], name: string): number {
  return rows.filter((row) => row.name.trim() === name).length;
}

/** The price an entry sorts by: its highest 工程 price when it has steps. */
function sortPrice(item: Item): number {
  const steps = item.steps ?? [];
  return steps.length > 0 ? Math.max(...steps.map((step) => step.unit_price)) : item.unit_price;
}

export default function ItemsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("default");
  const [repeatOnly, setRepeatOnly] = useState(true);
  const [view, setView] = useState<"master" | "sales">("master");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [form, setForm] = useState<ItemForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  // 表記 (client request 2026-12-26: typed in by hand for years, so mixed).
  const [rows, setRows] = useState<SpellingRow[]>([]);
  const [usage, setUsage] = useState<Record<string, ItemSpellingUsage>>({});
  const [renameRows, setRenameRows] = useState(true);
  const [notice, setNotice] = useState("");
  const rowKey = useRef(0);
  const usageFor = useRef<number | null>(null);

  function newRow(original: string | null, name: string, price: number, linked: boolean): SpellingRow {
    rowKey.current += 1;
    return { key: rowKey.current, original, name, price, linked };
  }

  async function load(search = query) {
    setLoading(true);
    try {
      const [data, customersData] = await Promise.all([
        apiFetch<Item[]>(`/items?q=${encodeURIComponent(search)}`),
        apiFetch<Customer[]>("/customers"),
      ]);
      setItems(data);
      setCustomers(customersData);
      setPage(1);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "品名の読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setRows([newRow(null, "", 0, true)]);
    setUsage({});
    usageFor.current = null;
    setNotice("");
    setFormError("");
    setModalOpen(true);
  }

  function openEdit(item: Item) {
    setEditing(item);
    setForm({
      code: item.code,
      name: item.name,
      category: item.category ?? "",
      unit: item.unit,
      unit_price: item.unit_price,
      is_active: item.is_active,
      customer_id: item.customer_id,
      outer_diameter: item.outer_diameter != null ? String(item.outer_diameter) : "",
      inner_diameter: item.inner_diameter != null ? String(item.inner_diameter) : "",
      overall_length: item.overall_length != null ? String(item.overall_length) : "",
      rim_thickness: item.rim_thickness != null ? String(item.rim_thickness) : "",
      weight: item.weight != null ? String(item.weight) : "",
      material: item.material ?? "",
      tooth_hardening: item.tooth_hardening ?? "",
      material_form: item.material_form ?? "",
      remarks: item.remarks ?? "",
    });
    const spellings = spellingsOf(item);
    const linked = spellings.length === 1 && spellings[0] === item.name;
    setRows(spellings.map((name) => newRow(name, name, spellingPrice(item, name), linked)));
    setRenameRows(true);
    setNotice("");
    setFormError("");
    setModalOpen(true);
    // How many 納品台帳 rows / 受注 use each spelling: shown per row and for a rename.
    setUsage({});
    usageFor.current = item.id;
    apiFetch<ItemSpellingUsage[]>(`/items/${item.id}/spelling-usage`)
      .then((list) => {
        if (usageFor.current === item.id) {
          setUsage(Object.fromEntries(list.map((entry) => [entry.name, entry])));
        }
      })
      .catch(() => undefined);
  }

  // The 品名 field also renames the spelling of an entry whose only spelling is its name.
  function changeName(value: string) {
    setField("name", value);
    setRows((prev) => (prev.length === 1 && prev[0].linked ? [{ ...prev[0], name: value }] : prev));
  }

  function setRowName(key: number, value: string) {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, name: value, linked: false } : row)));
  }

  function setRowPrice(key: number, value: number) {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, price: value } : row)));
  }

  function addRow() {
    setRows((prev) => [
      ...prev.map((row) => ({ ...row, linked: false })),
      newRow(null, nextStepName(prev.map((row) => row.name)), form.unit_price, false),
    ]);
  }

  function removeRow(key: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((row) => row.key !== key) : prev));
  }

  const multi = rows.length >= 2;
  const isRenamed = (row: SpellingRow) => row.original !== null && row.name.trim() !== row.original;
  const renames = rows
    .filter((row) => isRenamed(row) && row.name.trim())
    .map((row) => ({ old: row.original as string, new: row.name.trim() }));
  const removedSpellings = editing
    ? spellingsOf(editing).filter((name) => !rows.some((row) => row.original === name))
    : [];
  // Another entry of the same customer with this spelling (the old data has such pairs).
  const otherOwner = (name: string) =>
    name && form.customer_id !== null
      ? items.find(
          (item) =>
            item.id !== editing?.id &&
            item.customer_id === form.customer_id &&
            spellingsOf(item).includes(name),
        ) ?? null
      : null;

  function setField<K extends keyof ItemForm>(key: K, value: ItemForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = rows.map((row) => row.name.trim());
    if (typed.some((name) => !name)) {
      setFormError("表記が空の行があります。入力するか「削除」してください。");
      return;
    }
    if (typed.some((name) => name.includes("|"))) {
      setFormError("表記に「|」は使えません。");
      return;
    }
    // One name twice is a merge when the extra rows are renamed existing spellings.
    const kept = typed.filter((name, index) => !isRenamed(rows[index]));
    if (new Set(kept).size !== kept.length) {
      setFormError("同じ表記が2回入っています。");
      return;
    }
    const names = [...new Set(typed)];
    const priceRow = (name: string) =>
      rows.find((row) => row.name.trim() === name && !isRenamed(row)) ??
      rows.find((row) => row.name.trim() === name);
    const alignRows = renameRows && editing?.customer_id != null;
    setSaving(true);
    setFormError("");
    try {
      const payload = {
        ...form,
        // An entry whose only spelling is its name keeps display_name empty, as before.
        display_name:
          names.length === 1 && names[0] === form.name.trim() && !(editing?.display_name ?? "").trim()
            ? null
            : names.join("|"),
        // Saving fixes each 工程's 単価 as shown (until then it follows the 納品台帳).
        ...(names.length >= 2
          ? { step_prices: Object.fromEntries(names.map((name) => [name, Number(priceRow(name)?.price) || 0])) }
          : {}),
        ...(editing && renames.length > 0 ? { renames, rename_rows: alignRows } : {}),
        outer_diameter: form.outer_diameter === "" ? null : Number(form.outer_diameter),
        inner_diameter: form.inner_diameter === "" ? null : Number(form.inner_diameter),
        overall_length: form.overall_length === "" ? null : Number(form.overall_length),
        rim_thickness: form.rim_thickness === "" ? null : Number(form.rim_thickness),
        weight: form.weight === "" ? null : Number(form.weight),
        material: form.material.trim() || null,
        tooth_hardening: form.tooth_hardening.trim() || null,
        material_form: form.material_form.trim() || null,
        remarks: form.remarks.trim() || null,
      };
      const saved = editing
        ? await apiJson<Item>(`/items/${editing.id}`, "PUT", payload)
        : await apiJson<Item>("/items", "POST", payload);
      const renamed = (saved.renamed ?? []).map(
        (entry) =>
          `「${entry.old}」→「${entry.new}」` +
          (alignRows ? `（納品台帳 ${entry.sales}行・受注台帳 ${entry.orders}件も変更）` : ""),
      );
      setNotice(renamed.length > 0 ? `表記を変更しました：${renamed.join("、")}` : "");
      if (!editing || (editing.order_count ?? 0) < 2) {
        setRepeatOnly(false);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: Item) {
    if (!window.confirm(`「${item.name}」を削除しますか？\nこの操作は取り消せません。`)) return;
    try {
      await apiFetch(`/items/${item.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  const customerItems = customerFilter
    ? items.filter((item) => String(item.customer_id ?? "") === customerFilter)
    : items;
  const visibleItems = repeatOnly
    ? customerItems.filter((item) => (item.order_count ?? 0) >= 2)
    : customerItems;
  const totalPages = Math.max(1, Math.ceil(visibleItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const sortedItems =
    sortOrder === "default"
      ? visibleItems
      : [...visibleItems].sort((a, b) => {
          if (sortOrder === "name") {
            return compareItemNames(a.name, b.name) || a.code.localeCompare(b.code);
          }
          if (sortOrder === "price_asc") {
            return sortPrice(a) - sortPrice(b) || a.code.localeCompare(b.code);
          }
          if (sortOrder === "newest") {
            return b.created_at.localeCompare(a.created_at) || b.id - a.id;
          }
          if (sortOrder === "oldest") {
            return a.created_at.localeCompare(b.created_at) || a.id - b.id;
          }
          return sortPrice(b) - sortPrice(a) || a.code.localeCompare(b.code);
        });
  const pagedItems = sortedItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function togglePriceSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "price_desc" ? "price_asc" : "price_desc"));
  }

  const priceSortMark = sortOrder === "price_asc" ? "↑" : sortOrder === "price_desc" ? "↓" : "";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">品名マスタ</h1>
          <p className="page-subtitle">
            リピート品だけを登録して運用できます。全品登録は不要です。
          </p>
        </div>
        {view === "master" ? (
          <button className="btn btn-primary" type="button" onClick={openCreate}>
            新しい品名
          </button>
        ) : null}
      </div>

      <div className="report-tabs" role="tablist" aria-label="品名マスタの表示" style={{ marginBottom: 14 }}>
        <button
          type="button"
          role="tab"
          aria-selected={view === "master"}
          className={`report-tab${view === "master" ? " active" : ""}`}
          onClick={() => setView("master")}
        >
          品名マスタ
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "sales"}
          className={`report-tab${view === "sales" ? " active" : ""}`}
          onClick={() => setView("sales")}
        >
          顧客別品名
        </button>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-info">{notice}</div> : null}

      {view === "master" ? (
        <div className="card">
        <div className="card-body">
          <form
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              load(query);
            }}
          >
            <input
              type="search"
              placeholder="品名・品名コード（L1・L2も可）で検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              value={customerFilter}
              onChange={(event) => {
                const value = event.target.value;
                setCustomerFilter(value);
                setSortOrder(value ? "name" : "default");
                setPage(1);
              }}
              aria-label="顧客で絞り込み"
            >
              <option value="">すべての顧客</option>
              {customers.map((customer) => (
                <option key={customer.id} value={String(customer.id)}>
                  {customer.name}
                </option>
              ))}
            </select>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 13,
                whiteSpace: "nowrap",
              }}
            >
              <input
                type="checkbox"
                checked={repeatOnly}
                onChange={(event) => {
                  setRepeatOnly(event.target.checked);
                  setPage(1);
                }}
              />
              リピート品のみ（2回以上）
            </label>
            <span className="toolbar-label" style={{ whiteSpace: "nowrap" }}>
              {visibleItems.length.toLocaleString("ja-JP")}件
            </span>
            <span className="toolbar-label">並び順：</span>
            <select
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value);
                setPage(1);
              }}
              aria-label="並び順"
            >
              <option value="default">使用頻度順</option>
              <option value="name">五十音順（英数字が先）</option>
              <option value="newest">新しい順</option>
              <option value="oldest">古い順</option>
              <option value="price_desc">単価（高い順）</option>
              <option value="price_asc">単価（安い順）</option>
            </select>
            <button className="btn btn-secondary" type="submit">
              検索
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setQuery("");
                setCustomerFilter("");
                load("");
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : visibleItems.length === 0 ? (
            <div className="empty">
              <div className="empty-title">
                {repeatOnly ? "リピート品がありません" : "品名がまだありません"}
              </div>
              {repeatOnly
                ? "「リピート品のみ」のチェックを外すと、すべての品名を表示します。"
                : "「新しい品名」から登録してください。"}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="ledger-table items-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>コード</th>
                    <th>顧客</th>
                    <th>品名</th>
                    <th>材質</th>
                    <th>歯面焼入</th>
                    <th>素材</th>
                    <th>備考</th>
                    <th className="num">使用回数</th>
                    <th
                      className="num"
                      aria-sort={
                        sortOrder === "price_asc"
                          ? "ascending"
                          : sortOrder === "price_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort th-sort-num" type="button" onClick={togglePriceSort}>
                        標準単価 <span className="sort-mark">{priceSortMark}</span>
                      </button>
                    </th>
                    <th>状態</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((item, index) => {
                    const steps = item.steps ?? [];
                    return (
                    <Fragment key={item.id}>
                    <tr
                      className="clickable-row"
                      onClick={() => openEdit(item)}
                    >
                      <td className="mono">
                        {(safePage - 1) * PAGE_SIZE + index + 1}
                      </td>
                      <td className="mono">{item.code}</td>
                      <td>{item.customer_name || "共通"}</td>
                      <td className="cell-wrap">
                        <div style={{ fontWeight: 600 }}>{item.name}</div>
                        {steps.length > 0 ? (
                          <div className="small muted">工程別の単価（下の行）</div>
                        ) : (item.display_name || "").trim() ? (
                          <div className="small muted">
                            {(item.display_name || "").split("|").join(" / ")}
                          </div>
                        ) : null}
                      </td>
                      <td>{item.material || "—"}</td>
                      <td>{item.tooth_hardening || "—"}</td>
                      <td>{item.material_form || "—"}</td>
                      <td className="remarks-cell" title={item.remarks || ""}>
                        {item.remarks || "—"}
                      </td>
                      <td className="num">{(item.order_count ?? 0).toLocaleString("ja-JP")}</td>
                      <td className="num">
                        {steps.length > 0 ? <span className="muted">工程別</span> : yen(item.unit_price)}
                      </td>
                      <td>
                        <span className={`badge ${item.is_active ? "badge-done" : "badge-cancel"}`}>
                          {item.is_active ? "有効" : "無効"}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openEdit(item);
                            }}
                          >
                            編集
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              remove(item);
                            }}
                          >
                            削除
                          </button>
                        </div>
                      </td>
                    </tr>
                    {/* One row per 工程 spelling, with its own 単価. Every cell is kept (no
                        colSpan) so the narrow-screen rules hide the same columns as above. */}
                    {steps.map((step) => (
                      <tr
                        key={step.name}
                        className="clickable-row item-step-row"
                        onClick={() => openEdit(item)}
                      >
                        <td />
                        <td />
                        <td />
                        <td className="cell-wrap" title={step.name}>
                          <span className="item-step-mark" aria-hidden="true">└</span>
                          {step.name}
                        </td>
                        <td />
                        <td />
                        <td />
                        <td />
                        <td />
                        <td className="num">
                          {yen(step.unit_price)}
                          {step.source !== "set" ? (
                            <div className="item-step-note muted" title="品名マスタで単価を保存するまでの値です">
                              {stepSourceNote(step)}
                            </div>
                          ) : null}
                        </td>
                        <td />
                        <td />
                      </tr>
                    ))}
                    </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            page={safePage}
            total={visibleItems.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>
      ) : (
        <CustomerItemTable
          onEditItem={(itemId) => {
            const item = items.find((row) => row.id === itemId);
            if (!item) return;
            setView("master");
            openEdit(item);
          }}
        />
      )}

      <Modal
        open={modalOpen}
        title={editing ? "品名を編集" : "品名を追加"}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setModalOpen(false)}>
              キャンセル
            </button>
            <button className="btn btn-primary" type="submit" form="item-form" disabled={saving}>
              {saving ? "保存中..." : "保存する"}
            </button>
          </>
        }
      >
        <form id="item-form" onSubmit={save}>
          {formError ? <div className="alert alert-error">{formError}</div> : null}

          <div className="form-grid">
            <div className="field full">
              <label htmlFor="item-customer">顧客</label>
              <select
                id="item-customer"
                value={form.customer_id ?? ""}
                onChange={(event) =>
                  setField("customer_id", event.target.value ? Number(event.target.value) : null)
                }
              >
                <option value="">共通（顧客指定なし）</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.code} — {customer.name}
                  </option>
                ))}
              </select>
              <span className="hint">顧客ごとの品名は、その顧客を選択してください。</span>
            </div>

            <div className="field">
<label htmlFor="item-code">品名コード（空欄で自動採番）</label>
              <input
                id="item-code"
                value={form.code}
                onChange={(event) => setField("code", event.target.value)}
                placeholder="例: C008-102"
              />
              <span className="hint">社内で重複しないコードを入力してください。</span>
            </div>

            <div className="field">
              <label htmlFor="item-name">品名 *</label>
              <input
                id="item-name"
                value={form.name}
                onChange={(event) => changeName(event.target.value)}
                placeholder="例：精密部品A"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="item-category">カテゴリ</label>
              <input
                id="item-category"
                value={form.category}
                onChange={(event) => setField("category", event.target.value)}
                placeholder="例：切削部品"
              />
            </div>

            <div className="field">
              <label htmlFor="item-unit">単位</label>
              <input
                id="item-unit"
                value={form.unit}
                onChange={(event) => setField("unit", event.target.value)}
                placeholder="例：個"
              />
            </div>

            <div className="field">
              <label htmlFor="item-price">標準単価（円）</label>
              <input
                id="item-price"
                type="number"
                step={1}
                value={form.unit_price}
                onChange={(event) => setField("unit_price", Number(event.target.value))}
              />
              <span className="hint">
                {multi
                  ? "工程ごとの単価がわからない時に使います。"
                  : "見積・受注の明細で初期値として使います。"}
              </span>
            </div>

            <div className="field full">
              <span className="field-label">受注台帳・納品台帳での品名（表記）</span>
              <div className="item-spellings">
                {rows.map((row, index) => {
                  const name = row.name.trim();
                  const merged =
                    isRenamed(row) && countSpelling(rows, name) > 1;
                  const used = row.original ? usage[row.original] : undefined;
                  const owner = otherOwner(name);
                  const step = editing?.steps?.find((entry) => entry.name === row.original);
                  return (
                    <div className={`item-spelling${multi ? "" : " single"}`} key={row.key}>
                      <input
                        id={`item-spelling-${index}`}
                        aria-label={`表記 ${index + 1}`}
                        value={row.name}
                        onChange={(event) => setRowName(row.key, event.target.value)}
                        placeholder="例：近鉄_H2N2978_L1"
                      />
                      {multi ? (
                        <input
                          id={`item-step-${index}`}
                          className="item-spelling-price"
                          type="number"
                          min={0}
                          step={1}
                          aria-label={`${name || `表記 ${index + 1}`} の単価（円）`}
                          value={row.price}
                          onChange={(event) => setRowPrice(row.key, Number(event.target.value))}
                        />
                      ) : null}
                      {multi ? (
                        <button
                          className="btn btn-secondary btn-sm"
                          type="button"
                          onClick={() => removeRow(row.key)}
                        >
                          削除
                        </button>
                      ) : null}
                      <div className="item-spelling-notes">
                        {row.linked ? <span>品名と同じ（品名を変えると一緒に変わります）</span> : null}
                        {row.original === null ? <span>新しい表記</span> : null}
                        {isRenamed(row) ? (
                          <span className="changed">
                            {merged
                              ? `「${row.original}」を「${name}」にまとめます`
                              : `「${row.original}」から変更`}
                          </span>
                        ) : used ? (
                          <span>
                            納品台帳 {used.sales}行・受注台帳 {used.orders}件で使用
                          </span>
                        ) : null}
                        {multi && step && step.source !== "set" && row.price === step.unit_price ? (
                          <span>
                            {step.source === "sales"
                              ? `単価は納品台帳の直近（${formatDate(step.sales_date)}）`
                              : "単価は標準単価と同じ（納品台帳に実績なし）"}
                          </span>
                        ) : null}
                        {owner ? (
                          <span className="warn">
                            同じ表記が品名「{owner.name}」（{owner.code}）にもあります
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                <div>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={addRow}>
                    ＋表記（工程）を追加
                  </button>
                </div>
              </div>
              <span className="hint">
                {multi
                  ? "受注台帳・納品台帳でこの工程の品名を選ぶと、その単価が入ります。"
                  : "L1・L2のように工程ごとに単価を分けるときは「＋表記（工程）を追加」を押してください。"}
              </span>
              {editing && renames.length > 0 ? (
                <div className="item-rename-box">
                  {editing.customer_id != null ? (
                    <label className="check-line" htmlFor="item-rename-rows">
                      <input
                        id="item-rename-rows"
                        type="checkbox"
                        checked={renameRows}
                        onChange={(event) => setRenameRows(event.target.checked)}
                      />
                      これまでの受注台帳・納品台帳の行も、新しい表記に揃える
                    </label>
                  ) : null}
                  <ul>
                    {renames.map((entry) => {
                      const used = usage[entry.old];
                      return (
                        <li key={entry.old}>
                          「{entry.old}」→「{entry.new}」
                          {used ? `：納品台帳 ${used.sales}行・受注台帳 ${used.orders}件` : ""}
                        </li>
                      );
                    })}
                  </ul>
                  <span className="hint">
                    {editing.customer_id != null
                      ? "受注残が正しく計算されるよう、揃えるのがおすすめです。発行済みの請求書の内容は変わりません。"
                      : "共通の品名なので、受注台帳・納品台帳の行は変更しません。"}
                  </span>
                </div>
              ) : null}
              {removedSpellings.length > 0 ? (
                <span className="hint">
                  削除する表記：{removedSpellings.map((name) => `「${name}」`).join("、")}
                  （受注台帳・納品台帳の行はそのまま残ります）
                </span>
              ) : null}
            </div>

            <div className="field">
              <label htmlFor="item-outer">外径（mm）</label>
              <input
                id="item-outer"
                type="number"
                step="any"
                value={form.outer_diameter}
                onChange={(event) => setField("outer_diameter", event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="item-inner">内径（mm）</label>
              <input
                id="item-inner"
                type="number"
                step="any"
                value={form.inner_diameter}
                onChange={(event) => setField("inner_diameter", event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="item-length">全長（mm）</label>
              <input
                id="item-length"
                type="number"
                step="any"
                value={form.overall_length}
                onChange={(event) => setField("overall_length", event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="item-rim">リム厚（mm）</label>
              <input
                id="item-rim"
                type="number"
                step="any"
                value={form.rim_thickness}
                onChange={(event) => setField("rim_thickness", event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="item-weight">重量（kg）</label>
              <input
                id="item-weight"
                type="number"
                step="any"
                value={form.weight}
                onChange={(event) => setField("weight", event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="item-material">材質</label>
              <input
                id="item-material"
                value={form.material}
                onChange={(event) => setField("material", event.target.value)}
                placeholder="例：SCM420H"
              />
            </div>

            <div className="field">
              <label htmlFor="item-hardening">歯面焼入</label>
              <input
                id="item-hardening"
                value={form.tooth_hardening}
                onChange={(event) => setField("tooth_hardening", event.target.value)}
                placeholder="例：浸炭 / 高周波"
              />
            </div>

            <div className="field">
              <label htmlFor="item-material-form">素材</label>
              <input
                id="item-material-form"
                value={form.material_form}
                onChange={(event) => setField("material_form", event.target.value)}
                placeholder="例：型鍛 / 黒皮除去"
              />
            </div>

            <div className="field full">
              <label htmlFor="item-remarks">備考</label>
              <textarea
                id="item-remarks"
                rows={3}
                value={form.remarks}
                onChange={(event) => setField("remarks", event.target.value)}
                placeholder="加工・見積に関する注意事項など"
              />
            </div>

            <div className="checkbox-row">
              <input
                id="item-active"
                type="checkbox"
                checked={form.is_active}
                onChange={(event) => setField("is_active", event.target.checked)}
              />
              <label htmlFor="item-active">有効な品名として登録する</label>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}

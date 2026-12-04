"use client";

import { useEffect, useState } from "react";

import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { apiFetch, apiJson } from "@/lib/api";
import { yen } from "@/lib/format";
import type { Customer, Item } from "@/lib/types";

type ItemForm = {
  code: string;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  is_active: boolean;
  customer_id: number | null;
};

const EMPTY_FORM: ItemForm = {
  code: "",
  name: "",
  category: "",
  unit: "個",
  unit_price: 0,
  is_active: true,
  customer_id: null,
};

const PAGE_SIZE = 30;

export default function ItemsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("default");
  const [repeatOnly, setRepeatOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [form, setForm] = useState<ItemForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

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
    });
    setFormError("");
    setModalOpen(true);
  }

  function setField<K extends keyof ItemForm>(key: K, value: ItemForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      if (editing) {
        await apiJson<Item>(`/items/${editing.id}`, "PUT", form);
      } else {
        await apiJson<Item>("/items", "POST", form);
      }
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
          if (sortOrder === "price_asc") {
            return a.unit_price - b.unit_price || a.code.localeCompare(b.code);
          }
          return b.unit_price - a.unit_price || a.code.localeCompare(b.code);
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
        <button className="btn btn-primary" type="button" onClick={openCreate}>
          新しい品名
        </button>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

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
              placeholder="品名・品名コードで検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              value={customerFilter}
              onChange={(event) => {
                setCustomerFilter(event.target.value);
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
              <option value="default">登録順</option>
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
              <table className="items-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>コード</th>
                    <th>顧客</th>
                    <th>品名</th>
                    <th className="num">使用回数</th>
                    <th>カテゴリ</th>
                    <th>単位</th>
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
                  {pagedItems.map((item, index) => (
                    <tr
                      key={item.id}
                      className="clickable-row"
                      onClick={() => openEdit(item)}
                    >
                      <td className="mono">
                        {(safePage - 1) * PAGE_SIZE + index + 1}
                      </td>
                      <td className="mono">{item.code}</td>
                      <td>{item.customer_name || "共通"}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.name}</div>
                        {(item.display_name || "").trim() ? (
                          <div className="small muted">
                            {(item.display_name || "").split("|").join(" / ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="num">{(item.order_count ?? 0).toLocaleString("ja-JP")}</td>
                      <td>{item.category || "—"}</td>
                      <td>{item.unit}</td>
                      <td className="num">{yen(item.unit_price)}</td>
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
                  ))}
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
                onChange={(event) => setField("name", event.target.value)}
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
              <span className="hint">見積・受注の明細で初期値として使います。</span>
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

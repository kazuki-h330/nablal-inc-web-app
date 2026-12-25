"use client";

import { useEffect, useState } from "react";

import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { apiFetch, apiJson } from "@/lib/api";
import { closingDayLabel, closingDayNumber } from "@/lib/closingDay";
import { customerDisplayName, yen } from "@/lib/format";
import type { Customer } from "@/lib/types";

type CustomerForm = {
  code: string;
  name: string;
  display_name: string;
  contact_name: string;
  email: string;
  phone: string;
  address: string;
  closing_day: string;
  is_active: boolean;
};

const EMPTY_FORM: CustomerForm = {
  code: "",
  name: "",
  display_name: "",
  contact_name: "",
  email: "",
  phone: "",
  address: "",
  closing_day: "31",
  is_active: true,
};

// 締日 choices: 1-27, or 末日 (stored as "31"; blank and the 28th on also mean month end).
const CLOSING_DAY_OPTIONS = Array.from({ length: 27 }, (_, index) => String(index + 1));

function closingDayValue(value: string | null): string {
  const day = closingDayNumber(value);
  return day === null ? "31" : String(day);
}

const PAGE_SIZE = 30;

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState("amount_desc");
  const [activeFilter, setActiveFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  async function load(search = query) {
    setLoading(true);
    try {
      const data = await apiFetch<Customer[]>(`/customers?q=${encodeURIComponent(search)}`);
      setCustomers(data);
      setPage(1);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "顧客の読み込みに失敗しました。");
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
    apiFetch<{ code: string }>("/customers/next-code")
      .then((result) => setForm((prev) => (prev.code ? prev : { ...prev, code: result.code })))
      .catch(() => undefined);
  }

  function openEdit(customer: Customer) {
    setEditing(customer);
    setForm({
      code: customer.code,
      name: customer.name,
      display_name: customer.display_name ?? "",
      contact_name: customer.contact_name ?? "",
      email: customer.email ?? "",
      phone: customer.phone ?? "",
      address: customer.address ?? "",
      closing_day: closingDayValue(customer.closing_day),
      is_active: customer.is_active,
    });
    setFormError("");
    setModalOpen(true);
  }

  function setField<K extends keyof CustomerForm>(key: K, value: CustomerForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      if (editing) {
        await apiJson<Customer>(`/customers/${editing.id}`, "PUT", form);
      } else {
        await apiJson<Customer>("/customers", "POST", form);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  async function remove(customer: Customer) {
    if (!window.confirm(`「${customer.name}」を削除しますか？\nこの操作は取り消せません。`)) return;
    try {
      await apiFetch(`/customers/${customer.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  const visibleCustomers =
    activeFilter === "active"
      ? customers.filter((customer) => customer.is_active)
      : activeFilter === "inactive"
        ? customers.filter((customer) => !customer.is_active)
        : customers;
  const sortedCustomers =
    sortOrder === "code"
      ? [...visibleCustomers].sort((a, b) => a.code.localeCompare(b.code))
      : [...visibleCustomers].sort(
          (a, b) =>
            (b.total_amount ?? 0) - (a.total_amount ?? 0) ||
            a.code.localeCompare(b.code),
        );
  const totalPages = Math.max(1, Math.ceil(sortedCustomers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedCustomers = sortedCustomers.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">顧客マスタ</h1>
          <p className="page-subtitle">取引先の情報を管理します。</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={openCreate}>
          新しい顧客
        </button>
      </div>

      <div className="alert alert-info" style={{ marginBottom: 14 }}>
        <strong>有効/無効の使い方：</strong>
        有効な顧客は新しい見積・受注・納品で選択できます。無効にしても過去のデータは残り、
        新規入力の選択肢では選べなくなります。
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
              placeholder="顧客名・顧客コードで検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <span className="toolbar-label">並び順：</span>
            <select
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value);
                setPage(1);
              }}
              aria-label="並び順"
            >
              <option value="amount_desc">取引の多い順</option>
              <option value="code">コード順</option>
            </select>
            <select
              value={activeFilter}
              onChange={(event) => {
                setActiveFilter(event.target.value);
                setPage(1);
              }}
              aria-label="有効・無効で絞り込み"
            >
              <option value="all">すべての状態</option>
              <option value="active">有効のみ</option>
              <option value="inactive">無効のみ</option>
            </select>
            <button className="btn btn-secondary" type="submit">
              検索
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setQuery("");
                load("");
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : customers.length === 0 ? (
            <div className="empty">
              <div className="empty-title">顧客がまだありません</div>
              「新しい顧客」から登録してください。
            </div>
          ) : (
            <div className="table-wrap">
              <table className="customers-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>コード</th>
                    <th>顧客名</th>
                    <th className="num">売上合計</th>
                    <th>担当者</th>
                    <th>電話</th>
                    <th>メール</th>
                    <th>締日</th>
                    <th>状態</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedCustomers.map((customer, index) => (
                    <tr
                      key={customer.id}
                      className="clickable-row"
                      onClick={() => openEdit(customer)}
                    >
                      <td className="mono">
                        {(safePage - 1) * PAGE_SIZE + index + 1}
                      </td>
                      <td className="mono">{customer.code}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{customer.name}</div>
                        {customerDisplayName(customer) !== customer.name ? (
                          <div className="small muted">
                            {customerDisplayName(customer)}（納品台帳・グラフ表示）
                          </div>
                        ) : null}
                      </td>
                      <td className="num">{yen(customer.total_amount ?? 0)}</td>
                      <td>{customer.contact_name || "—"}</td>
                      <td>{customer.phone || "—"}</td>
                      <td>{customer.email || "—"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{closingDayLabel(customer.closing_day)}</td>
                      <td>
                        <span className={`badge ${customer.is_active ? "badge-done" : "badge-cancel"}`}>
                          {customer.is_active ? "有効" : "無効"}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openEdit(customer);
                            }}
                          >
                            編集
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              remove(customer);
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
            total={visibleCustomers.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editing ? "顧客を編集" : "顧客を追加"}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setModalOpen(false)}>
              キャンセル
            </button>
            <button className="btn btn-primary" type="submit" form="customer-form" disabled={saving}>
              {saving ? "保存中..." : "保存する"}
            </button>
          </>
        }
      >
        <form id="customer-form" onSubmit={save}>
          {formError ? <div className="alert alert-error">{formError}</div> : null}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="customer-code">顧客コード（自動採番）*</label>
              <input
                id="customer-code"
                value={form.code}
                onChange={(event) => setField("code", event.target.value)}
                placeholder="空欄の場合は自動採番"
              />
              <span className="hint">自動で採番します。必要に応じて変更できます。</span>
            </div>

            <div className="field">
              <label htmlFor="customer-name">顧客名 *</label>
              <input
                id="customer-name"
                value={form.name}
                onChange={(event) => setField("name", event.target.value)}
                placeholder="例：株式会社サンプル商事"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="customer-display-name">表示名（略称）</label>
              <input
                id="customer-display-name"
                value={form.display_name}
                onChange={(event) => setField("display_name", event.target.value)}
                placeholder="例：サンプル商事"
              />
              <span className="hint">
                納品台帳・グラフで使う短い名前です。空欄なら「株式会社」等を除いて自動表示します。
              </span>
            </div>

            <div className="field">
              <label htmlFor="customer-contact">担当者</label>
              <input
                id="customer-contact"
                value={form.contact_name}
                onChange={(event) => setField("contact_name", event.target.value)}
                placeholder="例：山田 太郎"
              />
            </div>

            <div className="field">
              <label htmlFor="customer-phone">電話番号</label>
              <input
                id="customer-phone"
                value={form.phone}
                onChange={(event) => setField("phone", event.target.value)}
                placeholder="例：03-1234-5678"
              />
            </div>

            <div className="field">
              <label htmlFor="customer-closing-day">締日</label>
              <select
                id="customer-closing-day"
                value={form.closing_day}
                onChange={(event) => setField("closing_day", event.target.value)}
              >
                <option value="31">末日</option>
                {CLOSING_DAY_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    {day}日
                  </option>
                ))}
              </select>
              <span className="hint">
                納品台帳の売上月に使います。例：20日締めなら、21日以降の納品は翌月の売上になります。
              </span>
            </div>

            <div className="field full">
              <label htmlFor="customer-email">メールアドレス</label>
              <input
                id="customer-email"
                type="email"
                value={form.email}
                onChange={(event) => setField("email", event.target.value)}
                placeholder="例：yamada@example.com"
              />
            </div>

            <div className="field full">
              <label htmlFor="customer-address">住所</label>
              <textarea
                id="customer-address"
                rows={3}
                value={form.address}
                onChange={(event) => setField("address", event.target.value)}
                placeholder="例：東京都千代田区丸の内1-1-1"
              />
            </div>

            <div className="checkbox-row">
              <input
                id="customer-active"
                type="checkbox"
                checked={form.is_active}
                onChange={(event) => setField("is_active", event.target.checked)}
              />
              <label htmlFor="customer-active">有効な顧客として登録する</label>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}

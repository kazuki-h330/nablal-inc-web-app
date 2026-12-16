"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";

import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { apiFetch, apiJson } from "@/lib/api";
import { formatDate, today } from "@/lib/format";
import type { Delivery, DeliveryLine, Order } from "@/lib/types";

type DeliveryFormLine = {
  order_line_id: number;
  quantity: number;
};

type DeliveryForm = {
  order_id: number;
  delivery_date: string;
  process_type: string;
  notes: string;
  lines: DeliveryFormLine[];
};

const PAGE_SIZE = 30;

function formForOrder(order: Order): DeliveryForm {
  return {
    order_id: order.id,
    delivery_date: today(),
    process_type: "加工",
    notes: "",
    lines: order.lines
      .filter((line) => line.remaining_quantity > 0)
      .map((line) => ({ order_line_id: line.id, quantity: 0 })),
  };
}

export default function DeliveriesPage() {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [page, setPage] = useState(1);
  const [orders, setOrders] = useState<Order[]>([]);
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState("date_desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<DeliveryForm | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [lastDelivery, setLastDelivery] = useState<Delivery | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [cancelingLine, setCancelingLine] = useState<number | null>(null);
  const openedOrderRef = useRef(false);

  async function loadAll(search = query) {
    setLoading(true);
    try {
      const [deliveriesData, ordersData] = await Promise.all([
        apiFetch<Delivery[]>(`/deliveries?q=${encodeURIComponent(search)}`),
        apiFetch<Order[]>("/orders"),
      ]);
      setDeliveries(deliveriesData);
      setPage(1);
      setOrders(ordersData);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "納品の読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loading || openedOrderRef.current) return;
    const orderId = Number(new URLSearchParams(window.location.search).get("order_id"));
    if (!orderId) return;
    const order = orders.find((candidate) => candidate.id === orderId);
    if (!order) return;
    openedOrderRef.current = true;
    setForm(formForOrder(order));
    setFormError("");
    setModalOpen(true);
  }, [loading, orders]);

  function openCreate() {
    const target = orders
      .filter((order) => order.remaining_quantity > 0)
      .sort((a, b) => (a.due_date ?? "9999-12-31").localeCompare(b.due_date ?? "9999-12-31"))[0];
    if (!target) {
      setError("納品できる受注がありません。");
      return;
    }
    setForm(formForOrder(target));
    setFormError("");
    setModalOpen(true);
  }

  function changeOrder(orderId: number) {
    const order = orders.find((candidate) => candidate.id === orderId);
    if (order) {
      setForm(formForOrder(order));
    }
  }

  function setLineQuantity(index: number, quantity: number) {
    setForm((prev) => {
      if (!prev) return prev;
      const lines = [...prev.lines];
      lines[index] = { ...lines[index], quantity };
      return { ...prev, lines };
    });
  }

  const selectedOrder = form ? orders.find((order) => order.id === form.order_id) : null;
  const totalQuantity = form
    ? form.lines.reduce((sum, line) => sum + Number(line.quantity), 0)
    : 0;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;

    const lines = form.lines.filter((line) => Number(line.quantity) > 0);
    if (lines.length === 0) {
      setFormError("納品数量を1つ以上入力してください。");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const created = await apiJson<Delivery>("/deliveries", "POST", {
        order_id: form.order_id,
        delivery_date: form.delivery_date,
        process_type: form.process_type,
        notes: form.notes || null,
        lines: lines.map((line) => ({
          order_line_id: line.order_line_id,
          quantity: Number(line.quantity),
        })),
      });
      setModalOpen(false);
      setLastDelivery(created);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  function duplicateDelivery(delivery: Delivery) {
    const order = orders.find((o) => o.id === delivery.order_id);
    if (!order) {
      setError("この納品に対応する受注が見つかりません。");
      return;
    }
    setForm({
      order_id: order.id,
      delivery_date: today(),
      process_type: "加工",
      notes: "",
      lines: delivery.lines.map((line) => ({
        order_line_id: line.order_line_id,
        quantity: line.quantity,
      })),
    });
    setFormError("");
    setModalOpen(true);
  }

  async function remove(delivery: Delivery) {
    if (
      !window.confirm(
        `納品「${delivery.delivery_no}」を削除しますか？\n受注の納品済数量も元に戻ります。`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/deliveries/${delivery.id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  async function undoLast() {
    if (!lastDelivery) return;
    try {
      await apiFetch(`/deliveries/${lastDelivery.id}`, { method: "DELETE" });
      setLastDelivery(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "取り消しに失敗しました。");
    }
  }

  async function cancelLine(delivery: Delivery, line: DeliveryLine) {
    if (
      !window.confirm(
        `「${line.item_name}」の納品 ${line.quantity} を取り消しますか？\n受注の納品済数量も元に戻ります。`,
      )
    ) {
      return;
    }
    setCancelingLine(line.id);
    try {
      await apiFetch(`/deliveries/${delivery.id}/lines/${line.id}`, { method: "DELETE" });
      if (lastDelivery?.id === delivery.id) setLastDelivery(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "明細の取り消しに失敗しました。");
    } finally {
      setCancelingLine(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(deliveries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const sortedDeliveries = [...deliveries].sort((a, b) => {
    switch (sortOrder) {
      case "date_asc":
        return a.delivery_date.localeCompare(b.delivery_date) || a.id - b.id;
      case "quantity_desc":
        return b.total_quantity - a.total_quantity || b.delivery_date.localeCompare(a.delivery_date);
      case "quantity_asc":
        return a.total_quantity - b.total_quantity || b.delivery_date.localeCompare(a.delivery_date);
      case "date_desc":
      default:
        return b.delivery_date.localeCompare(a.delivery_date) || b.id - a.id;
    }
  });
  const pagedDeliveries = sortedDeliveries.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function toggleDateSort() {
    setPage(1);
    setSortOrder((prev) => (prev === "date_desc" ? "date_asc" : "date_desc"));
  }

  function toggleQuantitySort() {
    setPage(1);
    setSortOrder((prev) => (prev === "quantity_desc" ? "quantity_asc" : "quantity_desc"));
  }

  const dateSortMark = sortOrder === "date_asc" ? "↑" : sortOrder === "date_desc" ? "↓" : "";
  const quantitySortMark =
    sortOrder === "quantity_asc" ? "↑" : sortOrder === "quantity_desc" ? "↓" : "";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">納品台帳</h1>
          <p className="page-subtitle">
            受注画面の「納品」から記録できます。ここでは納品履歴を確認できます。
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link className="btn btn-secondary" href="/orders">
            受注一覧へ戻る
          </Link>
          <button className="btn btn-primary" type="button" onClick={openCreate}>
            新しい納品
          </button>
        </div>
      </div>

      {lastDelivery ? (
        <div
          className="alert alert-info"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span>
            納品「{lastDelivery.delivery_no}」を記録しました。間違えた場合は取り消せます。
          </span>
          <button className="btn btn-secondary btn-sm" type="button" onClick={undoLast}>
            元に戻す
          </button>
        </div>
      ) : null}

      {error ? <div className="alert alert-error">{error}</div> : null}

      <div className="card">
        <div className="card-body">
          <form
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              loadAll(query);
            }}
          >
            <input
              type="search"
              placeholder="納品番号・受注番号・顧客名で検索"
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
              <option value="date_desc">納品日（新しい順）</option>
              <option value="date_asc">納品日（古い順）</option>
              <option value="quantity_desc">数量（多い順）</option>
              <option value="quantity_asc">数量（少ない順）</option>
            </select>
            <button className="btn btn-secondary" type="submit">
              検索
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setQuery("");
                loadAll("");
              }}
            >
              クリア
            </button>
          </form>

          {loading ? (
            <div className="empty">読み込み中...</div>
          ) : deliveries.length === 0 ? (
            <div className="empty">
              <div className="empty-title">納品記録がまだありません</div>
              「新しい納品」から登録してください。
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>納品番号</th>
                    <th>受注番号</th>
                    <th>顧客</th>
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
                    <th
                      className="num"
                      aria-sort={
                        sortOrder === "quantity_asc"
                          ? "ascending"
                          : sortOrder === "quantity_desc"
                            ? "descending"
                            : "none"
                      }
                    >
                      <button className="th-sort th-sort-num" type="button" onClick={toggleQuantitySort}>
                        数量 <span className="sort-mark">{quantitySortMark}</span>
                      </button>
                    </th>
                    <th>メモ</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedDeliveries.map((delivery, index) => (
                    <Fragment key={delivery.id}>
                      <tr>
                        <td className="mono">
                          {(safePage - 1) * PAGE_SIZE + index + 1}
                        </td>
                        <td className="mono">{delivery.delivery_no}</td>
                        <td className="mono">{delivery.order_no}</td>
                        <td style={{ fontWeight: 600 }}>{delivery.customer_name}</td>
                        <td>{formatDate(delivery.delivery_date)}</td>
                        <td className="num">{delivery.total_quantity}</td>
                        <td>{delivery.notes || "—"}</td>
                        <td>
                          <div className="table-actions">
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              aria-expanded={expandedId === delivery.id}
                              onClick={() =>
                                setExpandedId((current) =>
                                  current === delivery.id ? null : delivery.id,
                                )
                              }
                            >
                              明細
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={() => duplicateDelivery(delivery)}
                            >
                              複製
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              onClick={() => remove(delivery)}
                            >
                              納品取消
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expandedId === delivery.id ? (
                        <tr className="delivery-lines-row">
                          <td colSpan={8}>
                            <div className="delivery-lines">
                              <div className="small muted">
                                納品明細（品名ごとに取り消せます）
                              </div>
                              <table>
                                <thead>
                                  <tr>
                                    <th>No.</th>
                                    <th>品名</th>
                                    <th className="num">数量</th>
                                    <th style={{ textAlign: "right" }}>操作</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {delivery.lines.map((line, lineIndex) => (
                                    <tr key={line.id}>
                                      <td className="mono">{lineIndex + 1}</td>
                                      <td>{line.item_name}</td>
                                      <td className="num">{line.quantity}</td>
                                      <td style={{ textAlign: "right" }}>
                                        <button
                                          className="btn btn-danger btn-sm"
                                          type="button"
                                          disabled={cancelingLine === line.id}
                                          onClick={() => cancelLine(delivery, line)}
                                        >
                                          {cancelingLine === line.id
                                            ? "取消中..."
                                            : "この明細を取消"}
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            page={safePage}
            total={deliveries.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>

      <Modal
        open={modalOpen}
        title="納品を追加"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setModalOpen(false)}>
              キャンセル
            </button>
            <button className="btn btn-primary" type="submit" form="delivery-form" disabled={saving}>
              {saving ? "保存中..." : "保存する"}
            </button>
          </>
        }
      >
        {form ? (
          <form id="delivery-form" onSubmit={save}>
            {formError ? <div className="alert alert-error">{formError}</div> : null}

            <div className="form-grid">
              <div className="field full">
                <label htmlFor="delivery-order">受注 *</label>
                <select
                  id="delivery-order"
                  value={form.order_id}
                  onChange={(event) => changeOrder(Number(event.target.value))}
                  required
                >
                  {orders.map((order) => (
                    <option key={order.id} value={order.id} disabled={order.remaining_quantity <= 0}>
                      {order.order_no} — {order.customer_name}
                      {order.remaining_quantity > 0 ? `（残 ${order.remaining_quantity}）` : "（完了）"}
                    </option>
                  ))}
                </select>
                {selectedOrder ? (
                  <div className="hint" style={{ marginTop: 4 }}>
                    顧客: <strong>{selectedOrder.customer_name}</strong>
                    {selectedOrder.project_name ? ` ／ 案件: ${selectedOrder.project_name}` : ""}
                  </div>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="delivery-date">納品日 *</label>
                <input
                  id="delivery-date"
                  type="date"
                  value={form.delivery_date}
                  onChange={(event) =>
                    setForm((prev) => (prev ? { ...prev, delivery_date: event.target.value } : prev))
                  }
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="delivery-process">加工/計測</label>
                <select
                  id="delivery-process"
                  value={form.process_type}
                  onChange={(event) =>
                    setForm((prev) =>
                      prev ? { ...prev, process_type: event.target.value } : prev,
                    )
                  }
                >
                  <option value="加工">加工</option>
                  <option value="計測">計測</option>
                  <option value="測定">測定</option>
                </select>
                <span className="hint">納品台帳へこの区分で転記します。</span>
              </div>

              <div className="field">
                <label htmlFor="delivery-notes">メモ</label>
                <input
                  id="delivery-notes"
                  value={form.notes}
                  onChange={(event) =>
                    setForm((prev) => (prev ? { ...prev, notes: event.target.value } : prev))
                  }
                  placeholder="例：1回目納品"
                />
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <strong style={{ fontSize: 13 }}>納品する明細</strong>

              {selectedOrder ? (
                <table className="line-table" style={{ marginTop: 10 }}>
                  <thead>
                    <tr>
                      <th style={{ width: "40%" }}>品名</th>
                      <th className="num">注文数</th>
                      <th className="num">納品済</th>
                      <th className="num">残</th>
                      <th style={{ width: 120 }}>今回納品</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrder.lines
                      .filter((line) => line.remaining_quantity > 0)
                      .map((line) => {
                        const index = form.lines.findIndex(
                          (item) => item.order_line_id === line.id,
                        );
                        return (
                          <tr key={line.id}>
                            <td>
                              {line.item_name}
                              {line.description && line.description !== line.item_name ? (
                                <div className="small muted">{line.description}</div>
                              ) : null}
                            </td>
                            <td className="num">{line.quantity}</td>
                            <td className="num">{line.delivered_quantity}</td>
                            <td className="num">{line.remaining_quantity}</td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                max={line.remaining_quantity}
                                value={index >= 0 ? form.lines[index].quantity : 0}
                                onChange={(event) =>
                                  setLineQuantity(index, Number(event.target.value))
                                }
                                aria-label={`${line.item_name}の今回納品数量`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              ) : null}

              <div className="total-row">
                <span className="total-label">今回納品の合計数量</span>
                <span className="total-value">{totalQuantity}</span>
              </div>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";

import Modal from "@/components/Modal";
import { apiJson } from "@/lib/api";
import { closingDayLabel, salesMonthFor, salesMonthLabel } from "@/lib/closingDay";
import { customerDisplayName, today, compareItemNames, shortCustomerName } from "@/lib/format";
import type { Customer, Item, SalesRecord } from "@/lib/types";

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function QuickSalesModal({
  open,
  customers,
  items,
  record = null,
  copyFrom = null,
  onClose,
  onSaved,
}: {
  open: boolean;
  customers: Customer[];
  items: Item[];
  record?: SalesRecord | null;
  copyFrom?: SalesRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [customerId, setCustomerId] = useState(0);
  const [itemName, setItemName] = useState("");
  const [newItemMode, setNewItemMode] = useState(false);
  const [salesMonth, setSalesMonth] = useState(currentMonth());
  const [completionDate, setCompletionDate] = useState(today());
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState("個");
  const [unitPrice, setUnitPrice] = useState(0);
  const [processType, setProcessType] = useState("加工");
  const [customerOrderNo, setCustomerOrderNo] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const source = record ?? copyFrom;
    if (source) {
      const shortName = shortCustomerName(source.customer_name);
      const customer = customers.find(
        (item) =>
          (!!source.customer_code && item.code === source.customer_code) ||
          item.name === source.customer_name ||
          item.display_name === source.customer_name ||
          shortCustomerName(item.name) === shortName ||
          (item.display_name || "")
            .split("|")
            .map((part) => part.trim())
            .filter(Boolean)
            .some((part) => part === source.customer_name || shortCustomerName(part) === shortName),
      );
      setCustomerId(customer?.id ?? 0);
      setItemName(source.item_name || "");
      setNewItemMode(false);
      setSalesMonth(source.sales_month || currentMonth());
      setCompletionDate(source.completion_date || "");
      setQuantity(source.quantity || 1);
      setUnit(source.unit || "個");
      setUnitPrice(source.unit_price || 0);
      setProcessType(source.process_type || "加工");
      setCustomerOrderNo(source.customer_order_no || "");
      setNotes(source.notes || "");
      setError("");
      return;
    }
    setCustomerId(0);
    setItemName("");
    setNewItemMode(false);
    setSalesMonth(currentMonth());
    setCompletionDate(today());
    setQuantity(1);
    setUnit("個");
    setUnitPrice(0);
    setProcessType("加工");
    setCustomerOrderNo("");
    setNotes("");
    setError("");
  }, [open, customers, record, copyFrom]);

  const total = Number(quantity) * Number(unitPrice);

  // 売上月 follows 納品日 and the customer's 締日 (lib/closingDay.ts): filled in when either is
  // changed, never when a row is opened, and it can still be changed by hand.
  const selectedCustomer = customers.find((item) => item.id === customerId);
  const closingLabel = selectedCustomer ? closingDayLabel(selectedCustomer.closing_day) : "";
  const expectedMonth = selectedCustomer
    ? salesMonthFor(completionDate, selectedCustomer.closing_day)
    : null;

  function fillSalesMonth(date: string, closingDay: string | null | undefined) {
    const month = salesMonthFor(date, closingDay);
    if (month) setSalesMonth(month);
  }

  const customerItems = useMemo(
    () => items.filter((item) => item.customer_id === customerId),
    [items, customerId],
  );

  const itemOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { name: string; item: Item }[] = [];
    for (const item of customerItems) {
      const variants = (item.display_name || "")
        .split("|")
        .map((part) => part.trim())
        .filter(Boolean);
      const names = variants.length > 0 ? variants : [item.name];
      for (const name of names) {
        if (seen.has(name)) continue;
        seen.add(name);
        options.push({ name, item });
      }
    }
    options.sort((a, b) => compareItemNames(a.name, b.name));
    return options;
  }, [customerItems]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customer = customers.find((item) => item.id === customerId);
    if (!customer) {
      setError("顧客を選択してください。");
      return;
    }
    if (!itemName.trim()) {
      setError("品名・案件名を入力してください。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      let finalItemName = itemName.trim();
      if (newItemMode) {
        const created = await apiJson<Item>("/items", "POST", {
          customer_id: customer.id,
          name: finalItemName,
          unit,
          unit_price: Number(unitPrice),
        });
        finalItemName = created.name;
      }
      const payload = {
        customer_name: customerDisplayName(customer),
        item_name: finalItemName,
        sales_month: salesMonth,
        completion_date: completionDate || null,
        quantity: Number(quantity),
        unit,
        unit_price: Number(unitPrice),
        process_type: processType,
        customer_order_no: customerOrderNo.trim() || null,
        notes: notes.trim() || null,
      };
      if (record) {
        await apiJson<SalesRecord>(`/analytics/sales/record/${record.id}`, "PUT", payload);
      } else {
        await apiJson<SalesRecord>("/analytics/sales", "POST", payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      wide
      title={record ? "納品を編集" : copyFrom ? "納品をコピー" : "納品を追加"}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" type="button" onClick={onClose}>
            キャンセル
          </button>
          <button className="btn btn-primary" type="submit" form="quick-sales-form" disabled={saving}>
            {saving ? "保存中..." : record ? "更新する" : "保存する"}
          </button>
        </>
      }
    >
      <form id="quick-sales-form" onSubmit={save}>
        {error ? <div className="alert alert-error">{error}</div> : null}
        <div className="alert alert-info" style={{ marginBottom: 14 }}>
          受注の「納品」からは自動で納品台帳に転記されます。同じ内容を手入力しないでください。
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="quick-customer">顧客 *</label>
            <select
              id="quick-customer"
              value={customerId}
              onChange={(event) => {
                const nextId = Number(event.target.value);
                setCustomerId(nextId);
                const nextCustomer = customers.find((item) => item.id === nextId);
                if (nextCustomer) fillSalesMonth(completionDate, nextCustomer.closing_day);
                setItemName("");
                setNewItemMode(false);
                setUnitPrice(0);
              }}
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
            <label htmlFor="quick-month">売上月 *</label>
            <input
              id="quick-month"
              type="month"
              value={salesMonth}
              onChange={(event) => setSalesMonth(event.target.value)}
              required
            />
            {!selectedCustomer ? (
              <span className="hint">顧客の締日と納品日から自動で入ります。</span>
            ) : expectedMonth && expectedMonth !== salesMonth ? (
              <span className="hint" style={{ color: "var(--warning)" }}>
                納品日と締日（{closingLabel}締め）から計算すると{salesMonthLabel(expectedMonth)}です。
              </span>
            ) : (
              <span className="hint">{closingLabel}締め。納品日から自動で入ります（変更できます）。</span>
            )}
          </div>
          <div className="field full">
            <label htmlFor="quick-item">品名・案件名 *</label>
            <select
              id="quick-item"
              value={newItemMode ? "__new__" : itemName}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "__new__") {
                  setNewItemMode(true);
                  setItemName("");
                  return;
                }
                setNewItemMode(false);
                setItemName(value);
                const matched = itemOptions.find((option) => option.name === value);
                if (matched && unitPrice === 0) setUnitPrice(matched.item.unit_price);
                if (["測定", "計測", "スキャン"].some((word) => value.includes(word))) {
                  setProcessType("計測");
                }
              }}
              required
            >
              <option value="">品名を選択</option>
              <option value="__new__">＋新しい品名を登録</option>
              {itemOptions.map((option) => (
                <option key={`${option.item.id}-${option.name}`} value={option.name}>
                  {option.name}
                </option>
              ))}
              {itemName && !itemOptions.some((option) => option.name === itemName) ? (
                <option value={itemName}>{itemName}</option>
              ) : null}
            </select>
            {newItemMode ? (
              <input
                id="quick-new-item"
                value={itemName}
                onChange={(event) => setItemName(event.target.value)}
                placeholder="新しい品名を入力"
                required
              />
            ) : null}
            <span className="hint">
              {customerId === 0
                ? "先に顧客を選択してください。"
                : "選択した顧客の品名・案件名を五十音順で表示しています。"}
            </span>
          </div>
          <div className="field">
            <label htmlFor="quick-quantity">数量 *</label>
            <input
              id="quick-quantity"
              type="number"
              min={1}
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value))}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="quick-unit">単位</label>
            <select id="quick-unit" value={unit} onChange={(event) => setUnit(event.target.value)}>
              <option value="個">個</option>
              <option value="式">式</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="quick-price">単価（円）</label>
            <input
              id="quick-price"
              type="number"
              min={0}
              value={unitPrice}
              onChange={(event) => setUnitPrice(Number(event.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="quick-process">加工/計測</label>
            <select
              id="quick-process"
              value={processType}
              onChange={(event) => setProcessType(event.target.value)}
            >
              <option value="加工">加工</option>
              <option value="計測">計測</option>
              <option value="測定">測定</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="quick-completion">納品日</label>
            <input
              id="quick-completion"
              type="date"
              value={completionDate}
              onChange={(event) => {
                setCompletionDate(event.target.value);
                fillSalesMonth(event.target.value, selectedCustomer?.closing_day);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="quick-order-no">注番</label>
            <input
              id="quick-order-no"
              type="text"
              value={customerOrderNo}
              onChange={(event) => setCustomerOrderNo(event.target.value)}
              placeholder="例：IM921-32"
            />
            <span className="hint">客先の注番です。請求書の伝票№に転記されます。</span>
          </div>
          <div className="field full">
            <label htmlFor="quick-notes">備考（覚書）</label>
            <textarea
              id="quick-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
        </div>
        <div className="total-row">
          <span className="total-label">合計</span>
          <span className="total-value">¥{total.toLocaleString("ja-JP")}</span>
        </div>
      </form>
    </Modal>
  );
}

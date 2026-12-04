"use client";

import { useEffect, useMemo, useState } from "react";

import Modal from "@/components/Modal";
import { apiJson } from "@/lib/api";
import { today, yen } from "@/lib/format";
import type { Customer, Quote } from "@/lib/types";

type Option = { value: string; add: number };

const QUANTITY_ADDERS = [
  { min: 1, add: 0 },
  { min: 2, add: 500 },
  { min: 5, add: 1000 },
  { min: 10, add: 1500 },
];
const SIZE_OPTIONS: Option[] = [
  { value: "＜300", add: -500 },
  { value: "＜1000", add: 500 },
  { value: "＞1000", add: 1000 },
];
const MACHINE_OPTIONS: Option[] = [
  { value: "LT", add: 0 },
  { value: "SCAN", add: 0 },
  { value: "LT＋SCAN", add: 500 },
  { value: "LT×SCAN", add: 1000 },
  { value: "XM-5000", add: 1000 },
];
const SOFTWARE_OPTIONS: Option[] = [
  { value: "CAM2", add: 0 },
  { value: "GOM", add: 0 },
  { value: "GOM+Dx", add: 500 },
  { value: "GOM+Dx+SW", add: 500 },
  { value: "GOM+CAM2", add: 500 },
  { value: "Dx+SW+CAE", add: 1000 },
  { value: "XM-5000", add: 0 },
];
const BUSINESS_OPTIONS: Option[] = [
  { value: "消耗品", add: 0 },
  { value: "サプチェン", add: 1000 },
  { value: "高付加", add: 500 },
  { value: "直販", add: 500 },
  { value: "なし", add: 0 },
];
const DIFFICULTY_OPTIONS: Option[] = [
  { value: "容易", add: -500 },
  { value: "普通", add: 0 },
  { value: "難", add: 1000 },
];
const DUE_OPTIONS: Option[] = [
  { value: "長", add: 0 },
  { value: "不明", add: 0 },
  { value: "短", add: 500 },
  { value: "超短", add: 1000 },
];
const BUSY_OPTIONS: Option[] = [
  { value: "暇", add: -500 },
  { value: "普通", add: 0 },
  { value: "忙", add: 500 },
  { value: "超忙", add: 1000 },
];
const TRACK_OPTIONS: Option[] = [
  { value: "失注実績", add: -500 },
  { value: "初", add: 0 },
  { value: "受注実績", add: 250 },
];
const JUDGMENT_OPTIONS = [
  "受注",
  "特急受注",
  "失注",
  "保留",
  "見積辞退",
  "断り見積",
];
const PROCESS_OPTIONS = [
  "移動",
  "S-段取現像",
  "S-スキャン",
  "S-ノイズ穴埋",
  "S-洗浄拭取",
  "S-偏差",
  "S-寸法検査",
  "S-検査記録",
  "Dx",
  "D-領域設定",
  "D-抽出",
  "D-ソリッド修正",
  "D-偏差調整",
  "SW",
  "SW-モデリング",
  "SW-ASSY",
  "SW-図面化",
  "方案検討",
  "現場打合",
  "LT段取",
  "LT計測",
  "LTまとめ",
  "治具",
  "入構教育",
  "結果まとめ",
  "結果考察資料",
  "K-段取り",
  "K-測定",
  "K-片付 梱包等",
  "K-寸法検査",
  "K-検査記録",
  "外注費",
  "外注管理費",
];
const TRAVEL_OPTIONS = [
  "新幹線",
  "レンタカー",
  "宿",
  "高速代",
  "駐車場代",
  "食事代",
  "送料",
  "jitbox",
  "治具費",
];

type WorkRow = {
  id: number;
  process: string;
  note: string;
  roundTrip: number;
  movePeople: number;
  workPeople: number;
  workHours: number;
  travelItem: string;
  travelQuantity: number;
  travelUnitPrice: number;
};

function optionAdd(options: Option[], value: string): number {
  return options.find((option) => option.value === value)?.add ?? 0;
}

function quantityAdd(quantity: number): number {
  let add = 0;
  for (const row of QUANTITY_ADDERS) {
    if (quantity >= row.min) add = row.add;
  }
  return add;
}

function statusForJudgment(judgment: string): string {
  if (judgment === "受注" || judgment === "特急受注") return "accepted";
  if (judgment === "失注" || judgment === "見積辞退" || judgment === "断り見積") {
    return "rejected";
  }
  if (judgment === "保留") return "on_hold";
  return "draft";
}

function newRow(id: number, process: string): WorkRow {
  return {
    id,
    process,
    note: "",
    roundTrip: process === "移動" ? 2 : 0,
    movePeople: process === "移動" ? 2 : 0,
    workPeople: process === "移動" ? 0 : 2,
    workHours: process === "移動" ? 0 : 1,
    travelItem: "",
    travelQuantity: 0,
    travelUnitPrice: 0,
  };
}

export default function Quote3DForm({
  open,
  customers,
  quote = null,
  onClose,
  onSaved,
}: {
  open: boolean;
  customers: Customer[];
  quote?: Quote | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [customerId, setCustomerId] = useState(0);
  const [projectName, setProjectName] = useState("");
  const [quoteDate, setQuoteDate] = useState(today());
  const [contactPerson, setContactPerson] = useState("");
  const [orderSource, setOrderSource] = useState("");
  const [judgment, setJudgment] = useState("保留");
  const [baseCharge, setBaseCharge] = useState(7500);
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [quoteUnit, setQuoteUnit] = useState("個");
  const [size, setSize] = useState("＜1000");
  const [machine, setMachine] = useState("XM-5000");
  const [software, setSoftware] = useState("GOM");
  const [businessModel, setBusinessModel] = useState("サプチェン");
  const [difficulty, setDifficulty] = useState("普通");
  const [due, setDue] = useState("普通");
  const [busy, setBusy] = useState("普通");
  const [track, setTrack] = useState("初");
  const [rows, setRows] = useState<WorkRow[]>([
    newRow(1, "移動"),
    newRow(2, "作業"),
  ]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    if (quote) {
      const quantity = quote.quantity || quote.lines[0]?.quantity || 1;
      const charge = quote.charge || 7500;
      const hours = charge > 0 ? quote.total_amount / charge : 0;
      setCustomerId(quote.customer_id);
      setProjectName(quote.project_name || "");
      setQuoteDate(quote.quote_date.slice(0, 10));
      setContactPerson(quote.contact_person || "");
      setOrderSource(quote.order_source || "");
      setJudgment(quote.judgment || "保留");
      setBaseCharge(charge);
      setOrderQuantity(quantity);
      setQuoteUnit(quote.unit || "個");
      setSize(quote.size || "＜1000");
      setMachine(quote.machine || "XM-5000");
      setSoftware(quote.software || "GOM");
      setBusinessModel(quote.business_model || "サプチェン");
      setDifficulty(quote.difficulty || "普通");
      setDue(quote.due_term || "普通");
      setBusy(quote.busy || "普通");
      setTrack(quote.track_record || "初");
      setRows([{ ...newRow(1, "作業"), workPeople: 1, workHours: hours }]);
      setNotes(quote.notes || "");
      setError("");
      return;
    }
    setCustomerId(0);
    setProjectName("");
    setQuoteDate(today());
    setContactPerson("");
    setOrderSource("");
    setJudgment("保留");
    setBaseCharge(7500);
    setOrderQuantity(1);
    setQuoteUnit("個");
    setSize("＜1000");
    setMachine("XM-5000");
    setSoftware("GOM");
    setBusinessModel("サプチェン");
    setDifficulty("普通");
    setDue("普通");
    setBusy("普通");
    setTrack("初");
    setRows([newRow(1, "移動"), newRow(2, "作業")]);
    setNotes("");
    setError("");
  }, [open, customers, quote]);

  const timeCharge =
    baseCharge +
    quantityAdd(orderQuantity) +
    optionAdd(SIZE_OPTIONS, size) +
    optionAdd(MACHINE_OPTIONS, machine) +
    optionAdd(SOFTWARE_OPTIONS, software) +
    optionAdd(BUSINESS_OPTIONS, businessModel) +
    optionAdd(DIFFICULTY_OPTIONS, difficulty) +
    optionAdd(DUE_OPTIONS, due) +
    optionAdd(BUSY_OPTIONS, busy) +
    optionAdd(TRACK_OPTIONS, track);

  const rowResults = rows.map((row) => {
    const moveHours = row.roundTrip * row.movePeople;
    const workHours = row.workPeople * row.workHours;
    const moveCost = moveHours * timeCharge;
    const workCost = workHours * timeCharge;
    const travelCost = row.travelQuantity * row.travelUnitPrice;
    return {
      moveHours,
      workHours,
      hours: moveHours + workHours,
      moveCost,
      workCost,
      travelCost,
      total: moveCost + workCost + travelCost,
    };
  });
  const totalHours = rowResults.reduce((sum, row) => sum + row.hours, 0);
  const totalAmount = rowResults.reduce((sum, row) => sum + row.total, 0);
  const unitPrice = orderQuantity > 0 ? Math.round(totalAmount / orderQuantity) : 0;

  function updateRow<K extends keyof WorkRow>(id: number, key: K, value: WorkRow[K]) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [key]: value } : row)),
    );
  }

  function addRow() {
    setRows((prev) => [...prev, newRow(Date.now(), "作業")]);
  }

  function removeRow(id: number) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((row) => row.id !== id)));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customer = customers.find((item) => item.id === customerId);
    if (!customer) {
      setError("顧客を選択してください。");
      return;
    }
    if (!projectName.trim()) {
      setError("案件名を入力してください。");
      return;
    }
    if (totalAmount <= 0) {
      setError("作業時間または旅費を入力してください。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        customer_id: customer.id,
        project_name: projectName.trim(),
        contact_person: contactPerson.trim() || null,
        order_source: orderSource.trim() || null,
        quote_date: quoteDate,
        status: statusForJudgment(judgment),
        judgment,
        origin: "3D",
        quantity: orderQuantity,
        unit: quoteUnit,
        charge: timeCharge,
        size,
        business_model: businessModel,
        difficulty,
        due_term: due,
        busy,
        track_record: track,
        machine,
        software,
        notes: notes.trim() || null,
        lines: [
          {
            item_id: null,
            description: projectName.trim(),
            quantity: orderQuantity,
            unit_price: unitPrice,
            amount: totalAmount,
          },
        ],
      };
      if (quote) {
        await apiJson<Quote>(`/quotes/${quote.id}`, "PUT", payload);
      } else {
        await apiJson<Quote>("/quotes", "POST", payload);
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
      title="3D見積を作成"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" type="button" onClick={onClose}>
            キャンセル
          </button>
          <button className="btn btn-primary" type="submit" form="quote-3d-form" disabled={saving}>
            {saving ? "保存中..." : "見積として保存"}
          </button>
        </>
      }
    >
      <form id="quote-3d-form" className="quote3d-form" onSubmit={save}>
        {error ? <div className="alert alert-error">{error}</div> : null}

        <div className="quote3d-layout">
          <aside className="quote3d-side">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="q3-customer">顧客マスタ *</label>
            <select
              id="q3-customer"
              value={customerId}
              onChange={(event) => setCustomerId(Number(event.target.value))}
              required
            >
              <option value={0} disabled>
                顧客を選択してください
              </option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id} disabled={!customer.is_active}>
                  {customer.code} — {customer.name}
                  {customer.is_active ? "" : "（無効）"}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-project">案件名 *</label>
            <input
              id="q3-project"
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder="例：シミュレータ天井"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="q3-date">見積日</label>
            <input
              id="q3-date"
              type="date"
              value={quoteDate}
              onChange={(event) => setQuoteDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="q3-contact">担当者名</label>
            <input
              id="q3-contact"
              value={contactPerson}
              onChange={(event) => setContactPerson(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="q3-source">発注元</label>
            <input
              id="q3-source"
              value={orderSource}
              onChange={(event) => setOrderSource(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="q3-judgment">判定</label>
            <select
              id="q3-judgment"
              value={judgment}
              onChange={(event) => setJudgment(event.target.value)}
            >
              {JUDGMENT_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
        </div>

        <h3 className="report-title" style={{ fontSize: 16, marginTop: 20 }}>
          3D見積条件
        </h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="q3-base">ベース料金（円/h）</label>
            <input
              id="q3-base"
              type="number"
              min={0}
              value={baseCharge}
              onChange={(event) => setBaseCharge(Number(event.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="q3-quantity">数量（{quoteUnit}）</label>
            <input
              id="q3-quantity"
              type="number"
              min={1}
              value={orderQuantity}
              onChange={(event) => setOrderQuantity(Number(event.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="q3-unit">単位</label>
            <select id="q3-unit" value={quoteUnit} onChange={(event) => setQuoteUnit(event.target.value)}>
              <option value="個">個</option>
              <option value="式">式</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-size">サイズ</label>
            <select id="q3-size" value={size} onChange={(event) => setSize(event.target.value)}>
              {SIZE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-machine">使用機器</label>
            <select
              id="q3-machine"
              value={machine}
              onChange={(event) => setMachine(event.target.value)}
            >
              {MACHINE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-software">使用ソフト</label>
            <select
              id="q3-software"
              value={software}
              onChange={(event) => setSoftware(event.target.value)}
            >
              {SOFTWARE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-business">ビジモデ</label>
            <select
              id="q3-business"
              value={businessModel}
              onChange={(event) => setBusinessModel(event.target.value)}
            >
              {BUSINESS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-difficulty">難易度</label>
            <select
              id="q3-difficulty"
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value)}
            >
              {DIFFICULTY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-due">納期</label>
            <select id="q3-due" value={due} onChange={(event) => setDue(event.target.value)}>
              {DUE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-busy">繁忙</label>
            <select id="q3-busy" value={busy} onChange={(event) => setBusy(event.target.value)}>
              {BUSY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q3-track">実績</label>
            <select id="q3-track" value={track} onChange={(event) => setTrack(event.target.value)}>
              {TRACK_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value}
                </option>
              ))}
            </select>
          </div>
        </div>
          </aside>
          <div className="quote3d-main">
        <div className="calc-total" style={{ marginTop: 14 }}>
          <div>
            <span>時間チャージ</span>
            <strong>{yen(timeCharge)}/h</strong>
          </div>
          <div>
            <span>合計時間</span>
            <strong>{totalHours.toFixed(2)}h</strong>
          </div>
          <div>
            <span>見積金額</span>
            <strong>{yen(totalAmount)}</strong>
          </div>
          <div>
            <span>単価</span>
            <strong>{yen(unitPrice)}</strong>
          </div>
        </div>

        <div style={{ marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <strong style={{ fontSize: 13 }}>移動・作業・旅費の明細</strong>
            <button className="btn btn-secondary btn-sm" type="button" onClick={addRow}>
              行を追加
            </button>
          </div>
          <div className="table-wrap" style={{ marginTop: 8, overflowX: "auto" }}>
            <table className="line-table quote3d-table">
              <thead>
                <tr>
                  <th style={{ width: 120 }}>工程</th>
                  <th style={{ width: 120 }}>特記事項</th>
                  <th>往復</th>
                  <th>移動人数</th>
                  <th>移動h</th>
                  <th>作業人数</th>
                  <th>作業h</th>
                  <th>旅費項目</th>
                  <th>数</th>
                  <th>単価</th>
                  <th>合計</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        list="q3-process-options"
                        value={row.process}
                        onChange={(event) => updateRow(row.id, "process", event.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        value={row.note}
                        onChange={(event) => updateRow(row.id, "note", event.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={row.roundTrip}
                        onChange={(event) => updateRow(row.id, "roundTrip", Number(event.target.value))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={row.movePeople}
                        onChange={(event) => updateRow(row.id, "movePeople", Number(event.target.value))}
                      />
                    </td>
                    <td className="num">{rowResults[index].moveHours.toFixed(2)}h</td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={row.workPeople}
                        onChange={(event) => updateRow(row.id, "workPeople", Number(event.target.value))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={row.workHours}
                        onChange={(event) => updateRow(row.id, "workHours", Number(event.target.value))}
                      />
                    </td>
                    <td>
                      <input
                        list="q3-travel-options"
                        value={row.travelItem}
                        onChange={(event) => updateRow(row.id, "travelItem", event.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={row.travelQuantity}
                        onChange={(event) => updateRow(row.id, "travelQuantity", Number(event.target.value))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={row.travelUnitPrice}
                        onChange={(event) => updateRow(row.id, "travelUnitPrice", Number(event.target.value))}
                      />
                    </td>
                    <td className="num">{yen(rowResults[index].total)}</td>
                    <td>
                      <button
                        className="btn btn-danger btn-sm"
                        type="button"
                        onClick={() => removeRow(row.id)}
                        disabled={rows.length === 1}
                      >
                        削除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <datalist id="q3-process-options">
            {PROCESS_OPTIONS.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="q3-travel-options">
            {TRAVEL_OPTIONS.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>

        <div className="field" style={{ marginTop: 16 }}>
          <label htmlFor="q3-notes">メモ</label>
          <textarea
            id="q3-notes"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}

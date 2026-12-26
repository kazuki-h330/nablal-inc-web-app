"use client";

import { Fragment, useEffect, useMemo, useState } from "react";

import Modal from "@/components/Modal";
import QuoteItemField from "@/components/QuoteItemField";
import { apiJson } from "@/lib/api";
import { formatDate, today, yen } from "@/lib/format";
import { matchOption, withCurrentOption } from "@/lib/quoteOptions";
import { customerItemOptions, stepGroupFor } from "@/lib/itemOptions";
import { JUDGMENT_OPTIONS, JUDGMENT_STATUS, nameKey } from "@/lib/quoteTransfer";
import type { Customer, Item, Quote } from "@/lib/types";
import { useItemList } from "@/lib/useItems";

type Option = { value: string; add: number };

const MATERIALS = [
  { value: "炭素鋼", young: 200, expansion: 11, resistance: 1500 },
  { value: "SUS", young: 200, expansion: 18, resistance: 2300 },
  { value: "FC200", young: 150, expansion: 11, resistance: 1000 },
  { value: "FCD600", young: 130, expansion: 16, resistance: 1000 },
  { value: "銅", young: 100, expansion: 23, resistance: 700 },
  { value: "アルミ", young: 70, expansion: 23, resistance: 1000 },
  { value: "SC", young: 200, expansion: 11, resistance: 1500 },
  { value: "BC(砲金系)", young: 100, expansion: 18, resistance: 700 },
  { value: "ｲﾝｺ718", young: 200, expansion: 13, resistance: 2500 },
];

const QUANTITY_ADDERS = [
  { min: 1, add: 0 },
  { min: 2, add: 500 },
  { min: 5, add: 500 },
  { min: 10, add: 1000 },
  { min: 15, add: 1500 },
  { min: 20, add: 2000 },
  { min: 30, add: 2500 },
  { min: 40, add: 3500 },
  { min: 50, add: 4000 },
  { min: 60, add: 5000 },
];

const SIZE_OPTIONS: Option[] = [
  { value: "＜300", add: -500 },
  { value: "＜400", add: -500 },
  { value: "＜500", add: 0 },
  { value: "＜600", add: 500 },
  { value: "＜800", add: 750 },
  { value: "＜1000", add: 1000 },
];
const MACHINE_OPTIONS: Option[] = [
  { value: "汎用機", add: -1000 },
  { value: "半NC", add: -500 },
  { value: "普通NC", add: 0 },
  { value: "ターニング", add: 500 },
];
const CHUCK_OPTIONS: Option[] = [
  { value: "3爪", add: 0 },
  { value: "4爪", add: 1000 },
  { value: "6爪", add: 500 },
  { value: "治具", add: 500 },
];
const BUSINESS_OPTIONS: Option[] = [
  { value: "消耗品", add: -500 },
  { value: "数×サプチェ", add: 1000 },
  { value: "なし", add: 0 },
  { value: "高付加×5軸", add: 1000 },
  { value: "高付加＋MC", add: 0 },
  { value: "単×サプチェ", add: 500 },
];
const DIFFICULTY_OPTIONS: Option[] = [
  { value: "容易", add: -500 },
  { value: "普通", add: 0 },
  { value: "難", add: 500 },
  { value: "超難", add: 1000 },
];
const DUE_OPTIONS: Option[] = [
  { value: "長", add: -500 },
  { value: "普通", add: 0 },
  { value: "短", add: 500 },
  { value: "超短", add: 1000 },
];
const BUSY_OPTIONS: Option[] = [
  { value: "暇", add: -500 },
  { value: "普通", add: 0 },
  { value: "忙", add: 500 },
  { value: "超忙", add: 1000 },
];
const RESULT_OPTIONS: Option[] = [
  { value: "失注実績", add: -500 },
  { value: "初", add: 0 },
  { value: "受注実績", add: 500 },
  { value: "リピート", add: 0 },
];

type InitialItem = {
  id: number;
  name: string;
  amount: number;
  eligible: boolean;
};

function newInitialItem(
  id: number,
  name = "",
  amount = 0,
  eligible = false,
): InitialItem {
  return { id, name, amount, eligible };
}

function defaultInitialItems(): InitialItem[] {
  return [
    newInitialItem(1, "自社治具製作費", 0, true),
    newInitialItem(2, "外注費", 0, false),
    newInitialItem(3, "治具材料費", 0, false),
    newInitialItem(4, "購入品", 0, false),
    newInitialItem(5, "外注による治具製作費", 0, false),
  ];
}

export type SetupDetails = {
  handwriting: number;
  config: number;
  assy: number;
  diagram2d: number;
  cae: number;
  faro: number;
  material: number;
  dimension: number;
};

type ProcessRow = {
  id: number;
  category: string;
  process: string;
  sub: string;
  name: string;
  setup: number;
  setupDetails: SetupDetails;
  setupDetailsEnabled: boolean;
  setupBasis: string;
  program: number;
  post: number;
  firstCheck: number;
  processing: number;
  quantity: number;
  outsourcing: number;
  jigMaterial: number;
  jigProduction: number;
};

function emptySetupDetails(): SetupDetails {
  return {
    handwriting: 0,
    config: 0,
    assy: 0,
    diagram2d: 0,
    cae: 0,
    faro: 0,
    material: 0,
    dimension: 0,
  };
}

function setupDetailsTotal(details: SetupDetails): number {
  return Object.values(details).reduce((sum, value) => sum + (Number(value) || 0), 0);
}

// 前段取り is entered only through 前段取り内訳 and counts only while the row's box is ticked.
function effectiveSetup(row: ProcessRow): number {
  return row.setupDetailsEnabled ? Number(row.setup) || 0 : 0;
}

function optionAdd(options: Option[], value: string): number {
  return options.find((option) => option.value === value)?.add ?? 0;
}

function quantityAdd(quantity: number, pValue: number): number {
  if (quantity <= 1) return 0;
  const ratio = (Math.min(quantity, 64) - 1) / 63;
  const value = 5000 * Math.pow(ratio, pValue);
  return Math.min(5000, Math.ceil(value / 500) * 500);
}

function roundTo(value: number, unit: number): number {
  return Math.round(value / unit) * unit;
}

// Setup fields of a saved process row. Rows saved with the box unticked keep their 内訳 (so
// ticking again restores it) but count 0 h. Hours typed straight into the row before 前段取り
// became 内訳-only, and AI drafts, have no 内訳: they stay ticked so the saved total holds.
function loadedSetup(
  raw: Record<string, unknown>,
): Pick<ProcessRow, "setup" | "setupDetails" | "setupDetailsEnabled"> {
  const setupDetails: SetupDetails = {
    ...emptySetupDetails(),
    ...(raw.setupDetails as Partial<SetupDetails> | undefined),
  };
  const detailsTotal = setupDetailsTotal(setupDetails);
  const savedSetup = Number(raw.setup) || 0;
  const ticked =
    typeof raw.setupDetailsEnabled === "boolean" ? raw.setupDetailsEnabled : detailsTotal > 0;
  return {
    setup: detailsTotal > 0 ? detailsTotal : savedSetup,
    setupDetails,
    setupDetailsEnabled: ticked || (detailsTotal === 0 && savedSetup > 0),
  };
}

function newRow(id: number, index: number, quantity: number): ProcessRow {
  return {
    id,
    category: "L工程",
    process: `L${index}`,
    sub: "",
    name: "",
    setup: 0,
    setupDetails: emptySetupDetails(),
    setupDetailsEnabled: false,
    setupBasis: "",
    program: 0,
    post: 0,
    firstCheck: 0,
    processing: 0,
    quantity,
    outsourcing: 0,
    jigMaterial: 0,
    jigProduction: 0,
  };
}

/** Values to prefill a new quote with (e.g. an AI estimate). Only used when `quote` is null. */
export type QuoteDraft = {
  customerId?: number | null;
  projectName?: string;
  quantity?: number | null;
  material?: string;
  size?: string;
  machine?: string;
  chuck?: string;
  businessModel?: string;
  difficulty?: string;
  due?: string;
  busy?: string;
  trackRecord?: string;
  baseCharge?: number;
  pValue?: number;
  notes?: string;
  rows?: Array<{
    process: string;
    sub?: string;
    name?: string;
    setup?: number;
    program?: number;
    post?: number;
    firstCheck?: number;
    processing?: number;
    basis?: string;
  }>;
};

function processCategory(process: string): string {
  if (process.startsWith("MC")) return "MC工程";
  if (process.startsWith("その他")) return "その他工程";
  return "L工程";
}

function pick(options: Option[], value: string | undefined, fallback: string): string {
  return value && options.some((option) => option.value === value) ? value : fallback;
}

export default function QuoteCalculator({
  open,
  customers,
  quote = null,
  copyFrom = null,
  draft = null,
  actions = null,
  onClose,
  onSaved,
}: {
  open: boolean;
  customers: Customer[];
  quote?: Quote | null;
  /** A past quote to start a new one from (複製). Only used when `quote` is null. */
  copyFrom?: Quote | null;
  draft?: QuoteDraft | null;
  /** Shown above the form when editing: 見積PDF, 複製, 削除 and the 転記 (見積 page). */
  actions?: React.ReactNode;
  onClose: () => void;
  /** message: what else the save did (a 品名 added to 品名マスタ), for the page notice. */
  onSaved: (saved: Quote, message?: string) => void;
}) {
  const [customerId, setCustomerId] = useState(0);
  const [projectName, setProjectName] = useState("");
  const [quoteDate, setQuoteDate] = useState(today());
  const [material, setMaterial] = useState("炭素鋼");
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [quoteUnit, setQuoteUnit] = useState("個");
  const [size, setSize] = useState("＜500");
  const [machine, setMachine] = useState("普通NC");
  const [chuck, setChuck] = useState("3爪");
  const [businessModel, setBusinessModel] = useState("なし");
  const [difficulty, setDifficulty] = useState("普通");
  const [due, setDue] = useState("普通");
  const [busy, setBusy] = useState("普通");
  const [result, setResult] = useState("初");
  const [baseCharge, setBaseCharge] = useState(8000);
  const [pValue, setPValue] = useState(1);
  const [contactPerson, setContactPerson] = useState("");
  const [orderSource, setOrderSource] = useState("");
  // 判定 (受注/特急受注 asks where to transfer the quote, on the 見積 page).
  const [judgment, setJudgment] = useState("");
  const [outsourcingRate, setOutsourcingRate] = useState(0);
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<ProcessRow[]>([
    newRow(1, 1, 1),
    newRow(2, 2, 1),
    newRow(3, 3, 1),
  ]);
  const [initialRate, setInitialRate] = useState(100);
  const [initialItems, setInitialItems] = useState<InitialItem[]>(defaultInitialItems());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // 案件名（品名）: the customer's 品名マスタ spellings, and adding a new one on save.
  const [registerItem, setRegisterItem] = useState(false);
  const { items, reload: reloadItems } = useItemList(open);
  const itemOptions = useMemo(() => customerItemOptions(items, customerId), [items, customerId]);
  const matchedItem =
    itemOptions.find((option) => nameKey(option.name) === nameKey(projectName)) ?? null;
  const itemGroup =
    !matchedItem && projectName.trim() ? stepGroupFor(items, customerId, projectName.trim()) : null;

  useEffect(() => {
    if (!open) return;
    setRegisterItem(false);
    // Editing loads `quote`; copying loads `copyFrom` the same way but saves as a new quote.
    const source = quote ?? copyFrom;
    if (source) {
      const quantity = source.lines[0]?.quantity || source.quantity || 1;
      const charge = source.charge || 8000;
      const savedP = source.p_value ?? 1;
      const sizeValue = matchOption(SIZE_OPTIONS, source.size, "＜500");
      const machineValue = matchOption(MACHINE_OPTIONS, source.competitor, "普通NC");
      const chuckValue = matchOption(CHUCK_OPTIONS, source.chuck, "3爪");
      const businessValue = matchOption(BUSINESS_OPTIONS, source.business_model, "なし");
      const difficultyValue = matchOption(DIFFICULTY_OPTIONS, source.difficulty, "普通");
      const dueValue = matchOption(DUE_OPTIONS, source.due_term, "普通");
      const busyValue = matchOption(BUSY_OPTIONS, source.busy, "普通");
      const resultValue = matchOption(RESULT_OPTIONS, source.track_record, "初");
      // Work the base back from the saved time charge so the charge (and amount) reopen
      // exactly as saved, even where the saved choices didn't match the option lists.
      const derivedBase = Math.max(
        0,
        charge -
          quantityAdd(quantity, savedP) -
          optionAdd(SIZE_OPTIONS, sizeValue) -
          optionAdd(MACHINE_OPTIONS, machineValue) -
          optionAdd(CHUCK_OPTIONS, chuckValue) -
          optionAdd(BUSINESS_OPTIONS, businessValue) -
          optionAdd(DIFFICULTY_OPTIONS, difficultyValue) -
          optionAdd(DUE_OPTIONS, dueValue) -
          optionAdd(BUSY_OPTIONS, busyValue) -
          optionAdd(RESULT_OPTIONS, resultValue),
      );
      // Hours for one piece: the 見積金額 is 単価 × 数量, and 単価 = hours × time charge.
      const legacyHours = charge > 0 ? source.total_amount / quantity / charge : 0;
      const savedRows: ProcessRow[] = Array.isArray(source.process_rows)
        ? source.process_rows.map((raw, index) => {
            const rawProcess = String(raw.process || `L${index + 1}`);
            const [baseProcess, subProcess = ""] = rawProcess.split("_");
            return {
              ...newRow(index + 1, index + 1, quantity),
              ...raw,
              id: index + 1,
              process: baseProcess,
              sub: String(raw.sub ?? subProcess),
              ...loadedSetup(raw),
              setupBasis: String(raw.setupBasis || ""),
              program: Number(raw.program) || 0,
              post: Number(raw.post) || 0,
              firstCheck: Number(raw.firstCheck) || 0,
              processing: Number(raw.processing) || 0,
              quantity,
              outsourcing: Number(raw.outsourcing) || 0,
              jigMaterial: Number(raw.jigMaterial) || 0,
              jigProduction: Number(raw.jigProduction) || 0,
            };
          })
        : [];
      setCustomerId(source.customer_id);
      setProjectName(source.project_name || "");
      setQuoteDate(quote ? source.quote_date.slice(0, 10) : today());
      setMaterial("炭素鋼");
      setOrderQuantity(quantity);
      setQuoteUnit(source.unit || "個");
      setSize(sizeValue);
      setMachine(machineValue);
      setChuck(chuckValue);
      setBusinessModel(businessValue);
      setDifficulty(difficultyValue);
      setDue(dueValue);
      setBusy(busyValue);
      setResult(resultValue);
      setBaseCharge(derivedBase);
      setPValue(savedP);
      setContactPerson(source.contact_person || "");
      setOrderSource(source.order_source || "");
      // A copy starts undecided, like a new quote.
      setJudgment(quote ? source.judgment || "" : "");
      setOutsourcingRate(source.outsourcing_rate ?? 0);
      // Imported quotes keep the 元 column ("L加工") as notes; don't carry that into a copy.
      setNotes(!quote && source.notes === source.origin ? "" : source.notes || "");
      setRows(
        savedRows.length > 0
          ? savedRows
          : [
              {
                ...newRow(1, 1, quantity),
                processing: legacyHours,
                quantity,
              },
            ],
      );
      setInitialRate(source.initial_recovery_rate ?? 100);
      setInitialItems(
        source.initial_items && source.initial_items.length > 0
          ? source.initial_items.map((raw, index) => ({
              id: index + 1,
              name: String(raw.name || ""),
              amount: Number(raw.amount) || 0,
              eligible: Boolean(raw.eligible),
            }))
          : defaultInitialItems(),
      );
      setError("");
      return;
    }
    setCustomerId(0);
    setProjectName("");
    setQuoteDate(today());
    setMaterial("炭素鋼");
    setOrderQuantity(1);
    setQuoteUnit("個");
    setSize("＜500");
    setMachine("普通NC");
    setChuck("3爪");
    setBusinessModel("なし");
    setDifficulty("普通");
    setDue("普通");
    setBusy("普通");
    setResult("初");
    setBaseCharge(8000);
    setPValue(1);
    setContactPerson("");
    setOrderSource("");
    setJudgment("");
    setOutsourcingRate(0);
    setNotes("");
    setRows([newRow(1, 1, 1), newRow(2, 2, 1), newRow(3, 3, 1)]);
    setInitialRate(100);
    setInitialItems(defaultInitialItems());
    setError("");

    if (draft) {
      const quantity = Math.max(1, Math.round(Number(draft.quantity) || 1));
      if (draft.customerId && customers.some((item) => item.id === draft.customerId)) {
        setCustomerId(draft.customerId);
      }
      setProjectName(draft.projectName || "");
      setOrderQuantity(quantity);
      if (draft.material && MATERIALS.some((item) => item.value === draft.material)) {
        setMaterial(draft.material);
      }
      setSize(pick(SIZE_OPTIONS, draft.size, "＜500"));
      setMachine(pick(MACHINE_OPTIONS, draft.machine, "普通NC"));
      setChuck(pick(CHUCK_OPTIONS, draft.chuck, "3爪"));
      setBusinessModel(pick(BUSINESS_OPTIONS, draft.businessModel, "なし"));
      setDifficulty(pick(DIFFICULTY_OPTIONS, draft.difficulty, "普通"));
      setDue(pick(DUE_OPTIONS, draft.due, "普通"));
      setBusy(pick(BUSY_OPTIONS, draft.busy, "普通"));
      setResult(pick(RESULT_OPTIONS, draft.trackRecord, "初"));
      if (draft.baseCharge && draft.baseCharge > 0) setBaseCharge(draft.baseCharge);
      if (draft.pValue && draft.pValue > 0) setPValue(draft.pValue);
      setNotes(draft.notes || "");
      if (draft.rows && draft.rows.length > 0) {
        setRows(
          draft.rows.map((raw, index) => ({
            ...newRow(index + 1, index + 1, quantity),
            category: processCategory(raw.process),
            process: raw.process,
            sub: raw.sub || "",
            name: raw.name || "",
            setup: Number(raw.setup) || 0,
            setupDetailsEnabled: (Number(raw.setup) || 0) > 0,
            setupBasis: raw.basis || "",
            program: Number(raw.program) || 0,
            post: Number(raw.post) || 0,
            firstCheck: Number(raw.firstCheck) || 0,
            processing: Number(raw.processing) || 0,
          })),
        );
      }
    }
  }, [open, customers, quote, copyFrom, draft]);

  const copying = quote ? null : copyFrom;
  const materialInfo = MATERIALS.find((item) => item.value === material) ?? MATERIALS[0];

  const timeCharge = useMemo(
    () =>
      baseCharge +
      quantityAdd(orderQuantity, pValue) +
      optionAdd(SIZE_OPTIONS, size) +
      optionAdd(MACHINE_OPTIONS, machine) +
      optionAdd(CHUCK_OPTIONS, chuck) +
      optionAdd(BUSINESS_OPTIONS, businessModel) +
      optionAdd(DIFFICULTY_OPTIONS, difficulty) +
      optionAdd(DUE_OPTIONS, due) +
      optionAdd(BUSY_OPTIONS, busy) +
      optionAdd(RESULT_OPTIONS, result),
    [
      baseCharge,
      pValue,
      orderQuantity,
      size,
      machine,
      chuck,
      businessModel,
      difficulty,
      due,
      busy,
      result,
    ],
  );

  const profitRate = timeCharge > 0 ? ((timeCharge - baseCharge) / timeCharge) * 100 : 0;
  const recoveryFactor = Math.min(100, Math.max(0, Number(initialRate) || 0)) / 100;

  const rowResults = rows.map((row) => {
    const setup = effectiveSetup(row);
    const baseTime =
      setup +
      Number(row.program) +
      Number(row.post) +
      Number(row.firstCheck) +
      Number(row.processing) * orderQuantity;
    const time =
      setup * recoveryFactor +
      Number(row.program) * recoveryFactor +
      Number(row.post) +
      Number(row.firstCheck) +
      Number(row.processing) * orderQuantity;
    const processingCost = time * timeCharge;
    const baseProcessingCost = baseTime * timeCharge;
    return { time, baseTime, processingCost, baseProcessingCost };
  });

  const initialItemsBefore = initialItems.reduce(
    (sum, item) => sum + Number(item.amount),
    0,
  );
  const initialItemsAdjustment = initialItems.reduce(
    (sum, item) =>
      sum + (item.eligible ? Number(item.amount) * recoveryFactor : Number(item.amount)),
    0,
  );
  const outsourcingTotal = initialItems
    .filter((item) => item.name.includes("外注費"))
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const managementFee = Math.round((outsourcingTotal * Number(outsourcingRate)) / 100);
  const totalTime = rowResults.reduce((sum, row) => sum + row.time, 0);
  const totalCost = rowResults.reduce((sum, row) => sum + row.processingCost, 0);
  const baseProcessCost = rowResults.reduce((sum, row) => sum + row.baseProcessingCost, 0);
  const initialBefore = baseProcessCost + initialItemsBefore;
  const initialAfter = totalCost + initialItemsAdjustment + managementFee;
  const initialAdjustment = initialAfter - initialBefore;
  const finalAmount = initialAfter;
  const processGroups = useMemo(() => {
    const groups = new Map<string, { category: string; process: string; sub: string; time: number; total: number }>();
    rows.forEach((row, index) => {
      const key = `${row.category}|${row.process}|${row.sub}`;
      const current = groups.get(key) ?? {
        category: row.category,
        process: row.process,
        sub: row.sub,
        time: 0,
        total: 0,
      };
      current.time += rowResults[index].time;
      current.total += rowResults[index].processingCost;
      groups.set(key, current);
    });
    return [...groups.values()];
  }, [rows, rowResults]);
  const unitPrice = orderQuantity > 0 ? roundTo(finalAmount / orderQuantity, 100) : 0;
  const quoteUnitPrice = roundTo(unitPrice, 5000);
  const quoteTotal = quoteUnitPrice * orderQuantity;

  function updateRow<K extends keyof ProcessRow>(id: number, key: K, value: ProcessRow[K]) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [key]: value } : row)),
    );
  }

  function updateSetupDetail(id: number, key: keyof SetupDetails, value: number) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const setupDetails = { ...row.setupDetails, [key]: value };
        return { ...row, setupDetails, setup: setupDetailsTotal(setupDetails) };
      }),
    );
  }

  function addRow() {
    setRows((prev) => {
      const nextIndex = prev.length + 1;
      return [...prev, newRow(Date.now(), nextIndex, orderQuantity)];
    });
  }

  function removeRow(id: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  }

  function updateInitialItem<K extends keyof InitialItem>(
    id: number,
    key: K,
    value: InitialItem[K],
  ) {
    setInitialItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [key]: value } : item)),
    );
  }

  function addInitialItem() {
    setInitialItems((prev) => [
      ...prev,
      newInitialItem(Date.now(), "", 0, false),
    ]);
  }

  function removeInitialItem(id: number) {
    setInitialItems((prev) => prev.filter((item) => item.id !== id));
  }

  function changeOrderQuantity(value: number) {
    const next = Math.max(1, value);
    setOrderQuantity(next);
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        quantity: row.quantity === orderQuantity ? next : row.quantity,
      })),
    );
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
    if (quoteUnitPrice <= 0) {
      setError("工程の加工時間を入力してください。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      // The 品名マスタ spelling when it is one. A new name goes into 品名マスタ first (if asked),
      // so a retry after a failed save below finds it there and does not add it twice.
      const name = matchedItem ? matchedItem.name : projectName.trim();
      let itemId: number | null = matchedItem?.item.id ?? null;
      let itemMessage: string | undefined;
      if (!matchedItem && registerItem) {
        const created = await apiJson<Item>("/items", "POST", {
          customer_id: customer.id,
          name,
          unit: quoteUnit,
          unit_price: quoteUnitPrice,
          group_steps: true,
        });
        itemId = created.id;
        itemMessage = created.grouped
          ? `「${name}」を品名マスタの「${created.name}」の工程として登録しました。`
          : `「${name}」を品名マスタに登録しました。`;
        setRegisterItem(false);
        await reloadItems();
      }
      const payload = {
        customer_id: customer.id,
        project_name: name,
        quote_date: quoteDate,
        // 判定 decides the status; with none, a 下書き/提出済み quote keeps its status.
        status: judgment
          ? JUDGMENT_STATUS[judgment] ?? "draft"
          : quote && (quote.status === "draft" || quote.status === "sent")
            ? quote.status
            : "draft",
        judgment: judgment || null,
        origin: "L加工",
        contact_person: contactPerson.trim() || null,
        order_source: orderSource.trim() || null,
        quantity: orderQuantity,
        unit: quoteUnit,
        charge: timeCharge,
        size,
        competitor: machine,
        chuck,
        business_model: businessModel,
        difficulty,
        due_term: due,
        busy,
        track_record: result,
        notes: notes.trim() || null,
        base_charge: baseCharge,
        p_value: pValue,
        outsourcing_rate: outsourcingRate,
        process_rows: rows.map((row) => ({
          category: row.category,
          process: row.process,
          sub: row.sub,
          name: row.name,
          setup: effectiveSetup(row),
          setupDetails: row.setupDetails,
          setupDetailsEnabled: row.setupDetailsEnabled,
          setupBasis: row.setupBasis,
          program: Number(row.program) || 0,
          post: Number(row.post) || 0,
          firstCheck: Number(row.firstCheck) || 0,
          processing: Number(row.processing) || 0,
          quantity: orderQuantity,
        })),
        initial_items: initialItems.map((item) => ({
          name: item.name,
          amount: Number(item.amount) || 0,
          eligible: item.eligible,
        })),
        initial_recovery_rate: initialRate,
        initial_before: Math.round(initialBefore),
        initial_adjustment: Math.round(initialAdjustment),
        initial_after: Math.round(initialAfter),
        final_amount: Math.round(finalAmount),
        lines: [
          {
            item_id: itemId,
            description: name,
            quantity: orderQuantity,
            unit_price: quoteUnitPrice,
          },
        ],
      };
      const saved = quote
        ? await apiJson<Quote>(`/quotes/${quote.id}`, "PUT", payload)
        : await apiJson<Quote>("/quotes", "POST", payload);
      onSaved(saved, itemMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      extraWide
      title={copying ? "見積を複製（L加工）" : quote ? "見積条件（L加工）" : "新しい見積（L加工）"}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" type="button" onClick={onClose}>
            キャンセル
          </button>
          <button className="btn btn-primary" type="submit" form="quote-calculator-form" disabled={saving}>
            {saving ? "保存中..." : "見積として保存"}
          </button>
        </>
      }
    >
      <form id="quote-calculator-form" onSubmit={save} noValidate>
        {quote ? actions : null}
        {error ? <div className="alert alert-error">{error}</div> : null}
        {copying ? (
          <div className="alert alert-info">
            見積 {copying.quote_no}（{formatDate(copying.quote_date)}）の内容をコピーしました。
            見積日は今日になっています。保存すると新しい見積番号で登録され、元の見積は変わりません。
          </div>
        ) : null}

        <datalist id="process-options">
          {Array.from({ length: 10 }, (_, index) => (
            <option key={`L${index + 1}`} value={`L${index + 1}`} />
          ))}
          {Array.from({ length: 5 }, (_, index) => (
            <option key={`MC${index + 1}`} value={`MC${index + 1}`} />
          ))}
          {Array.from({ length: 5 }, (_, index) => (
            <option key={`他${index + 1}`} value={`その他${index + 1}`} />
          ))}
        </datalist>
        <datalist id="process-content-options">
          {[
            "4爪乗降",
            "振止乗降",
            "3爪捨て",
            "3爪荒ドナ",
            "3爪荒",
            "3爪荒仕",
            "3爪中仕",
            "3爪仕",
            "4爪荒",
            "4爪仕",
            "6爪捨て",
            "6爪荒",
            "6爪仕",
            "6爪中仕",
            "6爪荒仕",
            "治具で荒",
            "治具で中",
            "治具で仕",
            "回転テ",
            "工程設計",
            "治具設計",
            "治具製作",
            "MC",
            "MCマージン",
            "バイト製作",
            "バイト購入",
          ].map((value) => (
            <option key={value} value={value} />
          ))}
        </datalist>

        <div className="calc-layout">
          <div className="calc-conditions">
            <h3 className="calc-heading">見積条件</h3>
            <div className="calc-condition-grid">
            <div className="field full">
              <label htmlFor="calc-customer">顧客マスタ *</label>
              <select
                id="calc-customer"
                value={customerId}
                onChange={(event) => setCustomerId(Number(event.target.value))}
                required
              >
                <option value={0} disabled>
                  顧客を選択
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
            <QuoteItemField
              id="calc-project"
              className="field full"
              label="案件名（品名） *"
              placeholder="例：近鉄_H2N2978_L1"
              value={projectName}
              onChange={setProjectName}
              customerId={customerId}
              options={itemOptions}
              matched={matchedItem}
              group={itemGroup}
              register={registerItem}
              onRegisterChange={setRegisterItem}
            />
            <div className="field">
              <label htmlFor="calc-date">見積日</label>
              <input
                id="calc-date"
                type="date"
                value={quoteDate}
                onChange={(event) => setQuoteDate(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="calc-contact">担当者名</label>
              <input
                id="calc-contact"
                value={contactPerson}
                onChange={(event) => setContactPerson(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="calc-source">発注元</label>
              <input
                id="calc-source"
                value={orderSource}
                onChange={(event) => setOrderSource(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="calc-judgment">判定</label>
              <select
                id="calc-judgment"
                value={judgment}
                onChange={(event) => setJudgment(event.target.value)}
              >
                <option value="">未判定</option>
                {/* An imported quote may hold a 判定 outside the list: keep it selectable. */}
                {(judgment && !JUDGMENT_OPTIONS.includes(judgment)
                  ? [...JUDGMENT_OPTIONS, judgment]
                  : JUDGMENT_OPTIONS
                ).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-material">材質</label>
              <select
                id="calc-material"
                value={material}
                onChange={(event) => setMaterial(event.target.value)}
              >
                {MATERIALS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.value}
                  </option>
                ))}
              </select>
              <span className="hint">
                E {materialInfo.young} / 線膨張 {materialInfo.expansion} / 被削抵抗{" "}
                {materialInfo.resistance}
              </span>
            </div>
            <div className="field">
              <label htmlFor="calc-quantity">数量（{quoteUnit}）</label>
              <input
                id="calc-quantity"
                type="number"
                min={1}
                value={orderQuantity}
                onChange={(event) => changeOrderQuantity(Number(event.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="calc-unit">単位</label>
              <select id="calc-unit" value={quoteUnit} onChange={(event) => setQuoteUnit(event.target.value)}>
                <option value="個">個</option>
                <option value="式">式</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-size">サイズ</label>
              <select id="calc-size" value={size} onChange={(event) => setSize(event.target.value)}>
                {withCurrentOption(SIZE_OPTIONS, size, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-machine">対競合機</label>
              <select id="calc-machine" value={machine} onChange={(event) => setMachine(event.target.value)}>
                {withCurrentOption(MACHINE_OPTIONS, machine, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-chuck">使用チャック</label>
              <select id="calc-chuck" value={chuck} onChange={(event) => setChuck(event.target.value)}>
                {withCurrentOption(CHUCK_OPTIONS, chuck, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-business">ビジモデ</label>
              <select
                id="calc-business"
                value={businessModel}
                onChange={(event) => setBusinessModel(event.target.value)}
              >
                {withCurrentOption(BUSINESS_OPTIONS, businessModel, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-difficulty">難易度</label>
              <select
                id="calc-difficulty"
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value)}
              >
                {withCurrentOption(DIFFICULTY_OPTIONS, difficulty, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-due">納期</label>
              <select id="calc-due" value={due} onChange={(event) => setDue(event.target.value)}>
                {withCurrentOption(DUE_OPTIONS, due, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-busy">繁忙</label>
              <select id="calc-busy" value={busy} onChange={(event) => setBusy(event.target.value)}>
                {withCurrentOption(BUSY_OPTIONS, busy, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-result">実績</label>
              <select id="calc-result" value={result} onChange={(event) => setResult(event.target.value)}>
                {withCurrentOption(RESULT_OPTIONS, result, { add: 0 }).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="calc-base">ベース料金（円）</label>
              <input
                id="calc-base"
                type="number"
                min={0}
                value={baseCharge}
                onChange={(event) => setBaseCharge(Number(event.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="calc-pvalue">P値（数量加算）</label>
              <input
                id="calc-pvalue"
                type="number"
                min={0}
                step={0.1}
                value={pValue}
                onChange={(event) => setPValue(Number(event.target.value))}
              />
              <span className="hint">Excelの数量加算式の指数です。</span>
            </div>
            </div>
            <div className="calc-summary">
              <div>
                <span>最適時間チャージ</span>
                <strong>{yen(timeCharge)}</strong>
              </div>
              <div>
                <span>利益率</span>
                <strong>{profitRate.toFixed(1)}%</strong>
              </div>
            </div>
            <div className="calc-charge-breakdown">
              <div><span>ベース料金</span><strong>{yen(baseCharge)}</strong></div>
              <div><span>数量（{orderQuantity}個 / P={pValue}）</span><strong>+{yen(quantityAdd(orderQuantity, pValue))}</strong></div>
              <div><span>サイズ（{size}）</span><strong>+{yen(optionAdd(SIZE_OPTIONS, size))}</strong></div>
              <div><span>対競合機（{machine}）</span><strong>+{yen(optionAdd(MACHINE_OPTIONS, machine))}</strong></div>
              <div><span>チャック（{chuck}）</span><strong>+{yen(optionAdd(CHUCK_OPTIONS, chuck))}</strong></div>
              <div><span>ビジモデ（{businessModel}）</span><strong>+{yen(optionAdd(BUSINESS_OPTIONS, businessModel))}</strong></div>
              <div><span>難易度（{difficulty}）</span><strong>+{yen(optionAdd(DIFFICULTY_OPTIONS, difficulty))}</strong></div>
              <div><span>納期（{due}）</span><strong>+{yen(optionAdd(DUE_OPTIONS, due))}</strong></div>
              <div><span>繁忙（{busy}）</span><strong>+{yen(optionAdd(BUSY_OPTIONS, busy))}</strong></div>
              <div><span>実績（{result}）</span><strong>+{yen(optionAdd(RESULT_OPTIONS, result))}</strong></div>
            </div>
          </div>

          <div className="calc-processes">
            <div className="calc-process-header">
              <h3 className="calc-heading">工程ごとの加工時間[h]</h3>
              <button className="btn btn-secondary btn-sm" type="button" onClick={addRow}>
                工程を追加
              </button>
            </div>
            <div className="table-wrap">
              <table className="calc-table">
                <thead>
                  <tr>
                    <th>区分</th>
                    <th>工程</th>
                    <th>内容</th>
                    <th className="num">
                      前段取り
                      <span className="calc-th-hint">内訳☑</span>
                    </th>
                    <th className="num">プログラム</th>
                    <th className="num">後段取り</th>
                    <th className="num">初品</th>
                    <th className="num">加工/個</th>
                    <th className="num">数量</th>
                    <th className="num">合計時間</th>
                    <th className="num">加工費</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const resultRow = rowResults[index];
                    return (
                      <tr key={row.id}>
                        <td>
                          <select
                            value={row.category}
                            onChange={(event) =>
                              updateRow(row.id, "category", event.target.value)
                            }
                          >
                            <option value="L工程">L工程</option>
                            <option value="MC工程">MC工程</option>
                            <option value="その他工程">その他工程</option>
                          </select>
                        </td>
                        <td>
                          <div className="calc-process-pair">
                            <select
                              className="calc-process-name"
                              value={row.process}
                              onChange={(event) => updateRow(row.id, "process", event.target.value)}
                            >
                              <option value="">選択</option>
                              {Array.from({ length: 10 }, (_, index) => (
                                <option key={`L${index + 1}`} value={`L${index + 1}`}>
                                  L{index + 1}
                                </option>
                              ))}
                              {Array.from({ length: 5 }, (_, index) => (
                                <option key={`MC${index + 1}`} value={`MC${index + 1}`}>
                                  MC{index + 1}
                                </option>
                              ))}
                              {Array.from({ length: 5 }, (_, index) => (
                                <option key={`その他${index + 1}`} value={`その他${index + 1}`}>
                                  その他{index + 1}
                                </option>
                              ))}
                              {row.process &&
                              !/^(L([1-9]|10)|MC[1-5]|その他[1-5])$/.test(row.process) ? (
                                <option value={row.process}>{row.process}</option>
                              ) : null}
                            </select>
                            <span className="calc-sub-sep">_</span>
                            <select
                              className="calc-sub"
                              value={row.sub}
                              onChange={(event) => updateRow(row.id, "sub", event.target.value)}
                              aria-label={`明細${index + 1}の枝番`}
                            >
                              <option value="">-</option>
                              {Array.from({ length: 10 }, (_, index) => (
                                <option key={index + 1} value={String(index + 1)}>
                                  {index + 1}
                                </option>
                              ))}
                              {row.sub && !/^([1-9]|10)$/.test(row.sub) ? (
                                <option value={row.sub}>{row.sub}</option>
                              ) : null}
                            </select>
                          </div>
                        </td>
                        <td>
                          <input
                            list="process-content-options"
                            value={row.name}
                            onChange={(event) => updateRow(row.id, "name", event.target.value)}
                            placeholder="3爪荒 など（自由入力可）"
                          />
                        </td>
                        {(["setup", "post", "firstCheck", "processing"] as const).map((key) => (
                          <Fragment key={key}>
                            <td className={key === "setup" ? "calc-setup-cell" : undefined}>
                              {key === "setup" ? (
                                <input
                                  type="checkbox"
                                  className="calc-setup-enabled"
                                  checked={row.setupDetailsEnabled}
                                  onChange={(event) =>
                                    updateRow(
                                      row.id,
                                      "setupDetailsEnabled",
                                      event.target.checked,
                                    )
                                  }
                                  title="前段取り内訳を使用する"
                                  aria-label={`明細${index + 1}の前段取り内訳を使用`}
                                />
                              ) : null}
                              {key === "setup" ? (
                                <input
                                  type="number"
                                  className="calc-setup-value"
                                  value={effectiveSetup(row)}
                                  readOnly
                                  tabIndex={-1}
                                  title="前段取りは下の「前段取り内訳」で入力します"
                                  aria-label={`明細${index + 1}の前段取り時間（内訳の合計）`}
                                />
                              ) : (
                                <input
                                  type="number"
                                  min={0}
                                  step="0.25"
                                  value={row[key]}
                                  onFocus={(event) => event.currentTarget.select()}
                                  onChange={(event) =>
                                    updateRow(row.id, key, Number(event.target.value))
                                  }
                                />
                              )}
                            </td>
                            {key === "setup" ? (
                              <td>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.25"
                                  value={row.program}
                                  onFocus={(event) => event.currentTarget.select()}
                                  onChange={(event) =>
                                    updateRow(row.id, "program", Number(event.target.value))
                                  }
                                  aria-label={`明細${index + 1}のプログラム時間`}
                                />
                              </td>
                            ) : null}
                          </Fragment>
                        ))}
                        <td className="num">{orderQuantity.toLocaleString("ja-JP")}</td>
                        <td className="num">{resultRow.time.toFixed(2)}h</td>
                        <td className="num">{yen(resultRow.processingCost)}</td>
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
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="calc-setup-breakdown">
              <h3 className="calc-heading">前段取り内訳（h）</h3>
              <div className="table-wrap">
                <table className="calc-setup-table">
                  <thead>
                    <tr>
                      <th>工程</th>
                      <th className="num">手書き方案</th>
                      <th className="num">config</th>
                      <th className="num">Assy</th>
                      <th className="num">2D</th>
                      <th className="num">CAE</th>
                      <th className="num">FARO</th>
                      <th className="num">素材</th>
                      <th className="num">寸法</th>
                      <th className="num">合計</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.filter((row) => row.setupDetailsEnabled).length === 0 ? (
                      <tr>
                        <td colSpan={10} className="small muted">
                          前段取りは、上の表で☑を入れた工程にだけ、ここから入力します。
                        </td>
                      </tr>
                    ) : null}
                    {rows
                      .filter((row) => row.setupDetailsEnabled)
                      .map((row) => (
                      <tr key={`setup-${row.id}`}>
                        <td>{row.process}{row.sub ? `_${row.sub}` : ""}</td>
                        {(
                          [
                            "handwriting",
                            "config",
                            "assy",
                            "diagram2d",
                            "cae",
                            "faro",
                            "material",
                            "dimension",
                          ] as const
                        ).map((key) => (
                          <td key={key}>
                            <input
                              type="number"
                              min={0}
                              step="0.25"
                              value={row.setupDetails[key]}
                              onFocus={(event) => event.currentTarget.select()}
                              onChange={(event) =>
                                updateSetupDetail(row.id, key, Number(event.target.value))
                              }
                            />
                          </td>
                        ))}
                        <td className="num">{row.setup.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.some(
                (row) =>
                  row.setupDetailsEnabled &&
                  row.setup > 0 &&
                  setupDetailsTotal(row.setupDetails) === 0,
              ) ? (
                <p className="small muted calc-setup-note">
                  内訳が未入力の工程は、保存済みの前段取り時間（合計欄）をそのまま使います。内訳を入力すると、その合計に置き換わります。
                </p>
              ) : null}
            </div>

            <div className="calc-subtotals">
              <h3 className="calc-heading">工程別小計</h3>
              <table>
                <thead>
                  <tr>
                    <th>区分</th>
                    <th>工程</th>
                    <th className="num">時間</th>
                    <th className="num">金額</th>
                  </tr>
                </thead>
                <tbody>
                  {processGroups.map((group) => (
                    <tr key={`${group.category}|${group.process}|${group.sub}`}>
                      <td>{group.category}</td>
                      <td>{group.process}{group.sub ? `_${group.sub}` : ""}</td>
                      <td className="num">{group.time.toFixed(2)}h</td>
                      <td className="num">{yen(group.total)}</td>
                    </tr>
                  ))}
                  {managementFee > 0 ? (
                    <tr>
                      <td colSpan={2}>外注管理費（{outsourcingRate}%）</td>
                      <td className="num" />
                      <td className="num">{yen(managementFee)}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <td colSpan={2} style={{ fontWeight: 700 }}>
                      全工程合計
                    </td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {totalTime.toFixed(2)}h
                    </td>
<td className="num" style={{ fontWeight: 700 }}>
                      {yen(totalCost)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="calc-initials">
              <div className="calc-process-header">
                <h3 className="calc-heading">初度費・実費</h3>
                <button className="btn btn-secondary btn-sm" type="button" onClick={addInitialItem}>
                  行を追加
                </button>
              </div>
              <div className="calc-initial-rate">
                <label htmlFor="calc-initial-rate">初度回収率(%)</label>
                <input
                  id="calc-initial-rate"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={initialRate}
                  onChange={(event) =>
                    setInitialRate(Math.min(100, Math.max(0, Number(event.target.value))))
                  }
                />
                <span>前段取り時間と自社治具製作費に適用されます。</span>
              </div>
              <div className="table-wrap">
                <table className="calc-table calc-initial-table">
                  <thead>
                    <tr>
                      <th>内容</th>
                      <th className="num">金額(円)</th>
                      <th>初度回収率</th>
                      <th className="num">調整後金額(円)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {initialItems.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <input
                            value={item.name}
                            placeholder="自社治具製作費 など"
                            onChange={(event) =>
                              updateInitialItem(item.id, "name", event.target.value)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={item.amount}
                            onFocus={(event) => event.currentTarget.select()}
                            onChange={(event) =>
                              updateInitialItem(item.id, "amount", Number(event.target.value))
                            }
                          />
                        </td>
                        <td>
                          <select
                            value={item.eligible ? "yes" : "no"}
                            onChange={(event) =>
                              updateInitialItem(item.id, "eligible", event.target.value === "yes")
                            }
                          >
                            <option value="yes">対象</option>
                            <option value="no">対象外</option>
                          </select>
                        </td>
                        <td className="num">
                          {yen(
                            item.eligible
                              ? Math.round(Number(item.amount) * recoveryFactor)
                              : Number(item.amount),
                          )}
                        </td>
                        <td>
                          <button
                            className="btn btn-danger btn-sm"
                            type="button"
                            onClick={() => removeInitialItem(item.id)}
                          >
                            削除
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="calc-outsourcing-fee">
                <label htmlFor="calc-outsourcing-rate">外注管理費率(%)</label>
                <input
                  id="calc-outsourcing-rate"
                  type="number"
                  min={0}
                  step={0.1}
                  value={outsourcingRate}
                  onChange={(event) => setOutsourcingRate(Number(event.target.value))}
                />
                <span>
                  外注費合計 {yen(outsourcingTotal)} → 管理費 {yen(managementFee)}
                </span>
              </div>
            </div>

            <div className="calc-total">
              <div>
                <span>合計時間</span>
                <strong>{totalTime.toFixed(2)}h</strong>
              </div>
              <div>
                <span>初度回収率</span>
                <strong>{initialRate}%</strong>
              </div>
              <div>
                <span>初度調整前金額</span>
                <strong>{yen(Math.round(initialBefore))}</strong>
              </div>
              <div>
                <span>初度調整額</span>
                <strong>
                  {initialAdjustment < 0
                    ? `-${yen(Math.abs(Math.round(initialAdjustment)))}`
                    : yen(Math.round(initialAdjustment))}
                </strong>
              </div>
              <div>
                <span>調整後金額</span>
                <strong>{yen(Math.round(initialAfter))}</strong>
              </div>
              <div>
                <span>最終金額</span>
                <strong>{yen(Math.round(finalAmount))}</strong>
              </div>
              <div>
                <span>製品単価(100円単位)</span>
                <strong>{yen(unitPrice)}</strong>
              </div>
              <div className="calc-quote-total">
                <span>見積単価(5,000円単位)</span>
                <strong>{yen(quoteUnitPrice)}</strong>
              </div>
              <div>
                <span>見積金額({orderQuantity}個)</span>
                <strong>{yen(quoteTotal)}</strong>
              </div>
            </div>
            <div className="field calc-notes">
              <label htmlFor="calc-notes">備考（見積書に印刷）</label>
              <textarea
                id="calc-notes"
                rows={4}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="見積書の備考欄に印刷する内容を入力してください。"
              />
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}

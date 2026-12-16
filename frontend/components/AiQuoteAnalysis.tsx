"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import AiCandidateTable from "@/components/AiCandidateTable";
import AiEstimateView from "@/components/AiEstimateView";
import QuoteCalculator, { type QuoteDraft } from "@/components/QuoteCalculator";
import { apiFetch, apiJson } from "@/lib/api";
import {
  DRAWING_ACCEPT,
  PART_TYPES,
  fileSizeLabel,
  formatDateTime,
  numText,
  parseNum,
  usd,
} from "@/lib/aiQuote";
import type { AiDrawingDetail, AiStatus, Customer, Quote } from "@/lib/types";

type Busy = "" | "analyze" | "estimate" | "save" | "link";

type CorrectionForm = {
  title: string;
  drawing_no: string;
  part_type: string;
  material: string;
  outer_diameter: string;
  inner_diameter: string;
  overall_length: string;
  rim_thickness: string;
  weight: string;
  shape_summary: string;
  customer_id: number;
  quantity: string;
  user_notes: string;
};

function formFrom(analysis: AiDrawingDetail): CorrectionForm {
  return {
    title: analysis.title ?? "",
    drawing_no: analysis.drawing_no ?? "",
    part_type: analysis.part_type ?? "",
    material: analysis.material ?? "",
    outer_diameter: numText(analysis.outer_diameter),
    inner_diameter: numText(analysis.inner_diameter),
    overall_length: numText(analysis.overall_length),
    rim_thickness: numText(analysis.rim_thickness),
    weight: numText(analysis.weight),
    shape_summary: analysis.shape_summary ?? "",
    customer_id: analysis.customer_id ?? 0,
    quantity: numText(analysis.quantity),
    user_notes: analysis.user_notes ?? "",
  };
}

function payloadFrom(form: CorrectionForm) {
  const quantity = parseNum(form.quantity);
  return {
    title: form.title,
    drawing_no: form.drawing_no,
    part_type: form.part_type,
    material: form.material,
    outer_diameter: parseNum(form.outer_diameter),
    inner_diameter: parseNum(form.inner_diameter),
    overall_length: parseNum(form.overall_length),
    rim_thickness: parseNum(form.rim_thickness),
    weight: parseNum(form.weight),
    shape_summary: form.shape_summary,
    customer_id: form.customer_id || null,
    quantity: quantity && quantity >= 1 ? Math.round(quantity) : null,
    user_notes: form.user_notes,
  };
}

const BUSY_TEXT: Record<Busy, string> = {
  "": "",
  analyze: "AIが図面を読み取り、過去データを検索しています",
  estimate: "AIが過去データを比較して見積案を作成しています",
  save: "保存して類似案件を再検索しています",
  link: "見積を紐付けています",
};

export default function AiQuoteAnalysis({
  status,
  customers,
  analysis,
  onAnalysisChange,
  onUsage,
}: {
  status: AiStatus | null;
  customers: Customer[];
  analysis: AiDrawingDetail | null;
  onAnalysisChange: (detail: AiDrawingDetail | null) => void;
  onUsage: () => void;
}) {
  const enabled = Boolean(status?.enabled);
  const maxMb = status?.max_upload_mb ?? 4;

  // Upload form
  const [file, setFile] = useState<File | null>(null);
  const [customerId, setCustomerId] = useState(0);
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  // The drawing file of the current analysis (sent again with the estimate request).
  const [drawingFile, setDrawingFile] = useState<{ id: number; file: File } | null>(null);
  const estimateFileInput = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<CorrectionForm | null>(analysis ? formFrom(analysis) : null);
  const [busy, setBusy] = useState<Busy>("");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [calcOpen, setCalcOpen] = useState(false);
  const [draft, setDraft] = useState<QuoteDraft | null>(null);

  useEffect(() => {
    setForm(analysis ? formFrom(analysis) : null);
  }, [analysis]);

  useEffect(() => {
    if (busy !== "analyze" && busy !== "estimate") return;
    setElapsed(0);
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const parts = analysis?.extraction?.parts ?? [];
  const part = parts[analysis?.part_index ?? 0];
  const fileForEstimate = drawingFile && analysis && drawingFile.id === analysis.id ? drawingFile.file : null;

  const dirty = useMemo(() => {
    if (!analysis || !form) return false;
    return JSON.stringify(payloadFrom(form)) !== JSON.stringify(payloadFrom(formFrom(analysis)));
  }, [analysis, form]);

  const referenced = useMemo(
    () => new Map((analysis?.estimate?.references ?? []).map((ref) => [ref.key, ref.reason])),
    [analysis],
  );

  function chooseFile(next: File | null) {
    setError("");
    if (next && next.size > maxMb * 1024 * 1024) {
      setError(`ファイルが大きすぎます（最大 ${maxMb}MB）。必要なページだけのPDFにするか、解像度を下げてください。`);
      setFile(null);
      return;
    }
    setFile(next);
  }

  async function analyze() {
    if (!file) return;
    setBusy("analyze");
    setError("");
    setMessage("");
    try {
      const body = new FormData();
      body.append("file", file);
      if (customerId) body.append("customer_id", String(customerId));
      const qty = parseNum(quantity);
      if (qty && qty >= 1) body.append("quantity", String(Math.round(qty)));
      if (notes.trim()) body.append("notes", notes.trim());
      const detail = await apiFetch<AiDrawingDetail>("/ai-quote/analyze", { method: "POST", body });
      setDrawingFile({ id: detail.id, file });
      onAnalysisChange(detail);
      setFile(null);
      setNotes("");
      if (fileInput.current) fileInput.current.value = "";
    } catch (err) {
      setError(err instanceof Error ? err.message : "図面の解析に失敗しました。");
    } finally {
      setBusy("");
      onUsage();
    }
  }

  async function saveCorrections(): Promise<AiDrawingDetail | null> {
    if (!analysis || !form) return null;
    setBusy("save");
    setError("");
    setMessage("");
    try {
      const detail = await apiJson<AiDrawingDetail>(`/ai-quote/analyses/${analysis.id}`, "PUT", payloadFrom(form));
      onAnalysisChange(detail);
      return detail;
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました。");
      return null;
    } finally {
      setBusy("");
    }
  }

  async function changePart(index: number) {
    if (!analysis) return;
    setBusy("save");
    setError("");
    try {
      const detail = await apiJson<AiDrawingDetail>(`/ai-quote/analyses/${analysis.id}`, "PUT", {
        part_index: index,
      });
      onAnalysisChange(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "部品の切り替えに失敗しました。");
    } finally {
      setBusy("");
    }
  }

  async function estimate() {
    if (!analysis) return;
    let target = analysis;
    if (dirty) {
      const saved = await saveCorrections();
      if (!saved) return;
      target = saved;
    }
    setBusy("estimate");
    setError("");
    setMessage("");
    try {
      const body = new FormData();
      if (fileForEstimate) body.append("file", fileForEstimate);
      const detail = await apiFetch<AiDrawingDetail>(`/ai-quote/analyses/${target.id}/estimate`, {
        method: "POST",
        body,
      });
      onAnalysisChange(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "見積案の作成に失敗しました。");
    } finally {
      setBusy("");
      onUsage();
    }
  }

  function openCalculator() {
    const result = analysis?.estimate;
    if (!analysis || !result) return;
    const c = result.conditions;
    setDraft({
      customerId: analysis.customer_id,
      projectName: result.project_name,
      quantity: analysis.quantity ?? result.calc.quantity,
      material: c.material,
      size: c.size,
      machine: c.machine,
      chuck: c.chuck,
      businessModel: c.business_model,
      difficulty: c.difficulty,
      due: c.due,
      busy: c.busy,
      trackRecord: c.track_record,
      baseCharge: c.base_charge,
      pValue: c.p_value,
      rows: result.process_rows.map((row) => ({
        process: row.process,
        sub: row.sub,
        name: row.name,
        setup: row.setup_h,
        program: row.program_h,
        post: row.post_h,
        firstCheck: row.first_check_h,
        processing: row.processing_h,
        basis: row.basis,
      })),
    });
    setCalcOpen(true);
  }

  async function linkQuote(saved: Quote) {
    setCalcOpen(false);
    setDraft(null);
    if (!analysis) return;
    setBusy("link");
    try {
      const detail = await apiJson<AiDrawingDetail>(`/ai-quote/analyses/${analysis.id}`, "PUT", {
        quote_id: saved.id,
      });
      onAnalysisChange(detail);
      setMessage(`見積 ${saved.quote_no} を作成し、この図面に紐付けました。次回からはこの図面も類似検索の対象になります。`);
    } catch (err) {
      setError(
        `見積 ${saved.quote_no} は保存しましたが、図面との紐付けに失敗しました：${
          err instanceof Error ? err.message : ""
        }`,
      );
    } finally {
      setBusy("");
    }
  }

  function startOver() {
    onAnalysisChange(null);
    setError("");
    setMessage("");
  }

  function updateForm<K extends keyof CorrectionForm>(key: K, value: CorrectionForm[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  const busyBanner = busy ? (
    <div className="ai-busy" role="status">
      <span className="ai-spinner" aria-hidden="true" />
      <span>
        {BUSY_TEXT[busy]}…
        {busy === "analyze" || busy === "estimate" ? (
          <span className="ai-muted-small">（{elapsed}秒経過・通常30秒〜2分ほどかかります）</span>
        ) : null}
      </span>
    </div>
  ) : null;

  // ------------------------------------------------------------------ upload step
  if (!analysis || !form) {
    return (
      <div className="card ai-section">
        <div className="card-body">
          <div className="ai-section-head">
            <h2 className="ai-section-title">
              <span className="ai-step">1</span>新しい図面を読み込む
            </h2>
          </div>
          {error ? <div className="alert alert-error">{error}</div> : null}
          <label
            className={`ai-drop${file ? " has-file" : ""}`}
            htmlFor="ai-drawing-file"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              chooseFile(event.dataTransfer.files?.[0] ?? null);
            }}
          >
            <input
              ref={fileInput}
              id="ai-drawing-file"
              className="file-input"
              type="file"
              accept={DRAWING_ACCEPT}
              disabled={!enabled || Boolean(busy)}
              onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
            />
            {file ? (
              <>
                <span className="ai-drop-title">{file.name}</span>
                <span className="ai-muted-small">{fileSizeLabel(file.size)}・クリックで変更</span>
              </>
            ) : (
              <>
                <span className="ai-drop-title">図面ファイルを選択、またはここにドロップ</span>
                <span className="ai-muted-small">
                  PDF・PNG・JPEG（最大 {maxMb}MB、PDFは5ページまで）。DXFはPDFに出力してから選択してください。
                </span>
              </>
            )}
          </label>

          <div className="ai-form-grid" style={{ marginTop: 16 }}>
            <div className="field span-2">
              <label htmlFor="ai-customer">顧客（任意）</label>
              <select
                id="ai-customer"
                value={customerId}
                onChange={(event) => setCustomerId(Number(event.target.value))}
              >
                <option value={0}>未選択</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ai-quantity">数量</label>
              <input
                id="ai-quantity"
                type="number"
                min={1}
                inputMode="numeric"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </div>
            <div className="field span-all">
              <label htmlFor="ai-notes">メモ（任意）</label>
              <textarea
                id="ai-notes"
                rows={2}
                placeholder="例：材料支給、短納期希望、前回は治具で加工 など"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </div>

          <div className="ai-actions" style={{ marginTop: 16 }}>
            <button
              className="btn btn-primary"
              type="button"
              disabled={!enabled || !file || Boolean(busy)}
              onClick={analyze}
            >
              図面を解析する
            </button>
            <span className="ai-muted-small">
              AIが図面を読み取り、見積・納品実績・品名マスタ・過去図面から似ている案件を探します。
            </span>
          </div>
          {busyBanner}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ result steps
  const estimateResult = analysis.estimate;

  return (
    <>
      <div className="ai-current-bar">
        <div>
          <strong>{analysis.file_name}</strong>
          <span className="ai-muted-small">
            {" "}
            解析 {formatDateTime(analysis.created_at)}・{fileSizeLabel(analysis.file_size)}・AI費用 約
            {usd(analysis.cost_usd)}
          </span>
        </div>
        <button className="btn btn-secondary btn-sm" type="button" onClick={startOver} disabled={Boolean(busy)}>
          別の図面を解析
        </button>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {message ? (
        <div className="alert alert-info">
          {message} <Link href="/quotes">見積一覧を開く</Link>
        </div>
      ) : null}
      {busyBanner}

      {/* ① reading result */}
      <div className="card ai-section">
        <div className="card-body">
          <div className="ai-section-head">
            <h2 className="ai-section-title">
              <span className="ai-step">1</span>図面の読み取り結果
            </h2>
            <div className="ai-tags">
              {analysis.extraction.document_type ? (
                <span className="badge badge-cancel">{analysis.extraction.document_type}</span>
              ) : null}
              {analysis.extraction.readability ? (
                <span
                  className={`badge ${
                    analysis.extraction.readability === "良好" ? "badge-done" : "badge-progress"
                  }`}
                >
                  読みやすさ：{analysis.extraction.readability}
                </span>
              ) : null}
            </div>
          </div>
          <p className="ai-muted-small" style={{ marginTop: 0 }}>
            AIの読み取りに誤りがあれば修正してください。修正すると似ている案件を探し直します。
          </p>

          {parts.length > 1 ? (
            <div className="field" style={{ maxWidth: 520, marginBottom: 14 }}>
              <label htmlFor="ai-part">見積する部品（図面に {parts.length} 件あります）</label>
              <select
                id="ai-part"
                value={analysis.part_index}
                disabled={Boolean(busy)}
                onChange={(event) => changePart(Number(event.target.value))}
              >
                {parts.map((item, index) => (
                  <option key={index} value={index}>
                    {index + 1}. {[item.title, item.drawing_no].filter(Boolean).join(" ") || "（名称なし）"}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="ai-form-grid">
            <div className="field span-2">
              <label htmlFor="ai-title">品名</label>
              <input id="ai-title" value={form.title} onChange={(e) => updateForm("title", e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ai-drawing-no">図番</label>
              <input
                id="ai-drawing-no"
                value={form.drawing_no}
                onChange={(e) => updateForm("drawing_no", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-part-type">部品の種類</label>
              <select
                id="ai-part-type"
                value={form.part_type}
                onChange={(e) => updateForm("part_type", e.target.value)}
              >
                <option value="">—</option>
                {PART_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ai-material">材質</label>
              <input
                id="ai-material"
                value={form.material}
                onChange={(e) => updateForm("material", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-od">外径 mm</label>
              <input
                id="ai-od"
                inputMode="decimal"
                value={form.outer_diameter}
                onChange={(e) => updateForm("outer_diameter", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-id">内径 mm</label>
              <input
                id="ai-id"
                inputMode="decimal"
                value={form.inner_diameter}
                onChange={(e) => updateForm("inner_diameter", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-length">全長 mm</label>
              <input
                id="ai-length"
                inputMode="decimal"
                value={form.overall_length}
                onChange={(e) => updateForm("overall_length", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-rim">リム厚 mm</label>
              <input
                id="ai-rim"
                inputMode="decimal"
                value={form.rim_thickness}
                onChange={(e) => updateForm("rim_thickness", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-weight">重量 kg</label>
              <input
                id="ai-weight"
                inputMode="decimal"
                value={form.weight}
                onChange={(e) => updateForm("weight", e.target.value)}
              />
            </div>
            <div className="field span-2">
              <label htmlFor="ai-customer-edit">顧客</label>
              <select
                id="ai-customer-edit"
                value={form.customer_id}
                onChange={(e) => updateForm("customer_id", Number(e.target.value))}
              >
                <option value={0}>未選択</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ai-qty-edit">数量</label>
              <input
                id="ai-qty-edit"
                type="number"
                min={1}
                inputMode="numeric"
                value={form.quantity}
                onChange={(e) => updateForm("quantity", e.target.value)}
              />
            </div>
            <div className="field span-all">
              <label htmlFor="ai-shape">形状・加工の特徴</label>
              <textarea
                id="ai-shape"
                rows={2}
                value={form.shape_summary}
                onChange={(e) => updateForm("shape_summary", e.target.value)}
              />
            </div>
            <div className="field span-all">
              <label htmlFor="ai-memo">メモ（見積案の作成時にAIへ伝えます）</label>
              <textarea
                id="ai-memo"
                rows={2}
                value={form.user_notes}
                onChange={(e) => updateForm("user_notes", e.target.value)}
              />
            </div>
          </div>

          {part ? (
            <div className="ai-facts">
              {[
                ["熱処理", part.heat_treatment],
                ["素材形状", part.material_form],
                ["最小肉厚", part.min_wall_thickness_mm ? `${part.min_wall_thickness_mm} mm` : ""],
                ["最も厳しい公差", part.tightest_tolerance],
                ["表面粗さ", part.surface_roughness],
                ["加工要素", (part.machining_features ?? []).join("、")],
                ["図面上の会社名", analysis.extraction.customer_hint ?? ""],
                ["図面の注記", part.notes],
                ["読み取りの補足", analysis.extraction.overall_notes ?? ""],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className="ai-fact">
                    <div className="ai-fact-label">{label}</div>
                    <div className="ai-fact-value">{value}</div>
                  </div>
                ))}
            </div>
          ) : null}

          <div className="ai-actions" style={{ marginTop: 16 }}>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!dirty || Boolean(busy)}
              onClick={() => void saveCorrections()}
            >
              修正を保存して再検索
            </button>
            {dirty ? <span className="ai-muted-small">未保存の修正があります</span> : null}
          </div>
        </div>
      </div>

      {/* ② similar past records */}
      <div className="card ai-section">
        <div className="card-body">
          <div className="ai-section-head">
            <h2 className="ai-section-title">
              <span className="ai-step">2</span>似ている過去の案件（{analysis.candidates.length}件）
            </h2>
          </div>
          <p className="ai-muted-small" style={{ marginTop: 0 }}>
            図番・寸法・材質・形状・顧客をもとに、見積・納品実績・品名マスタ・過去図面から自動で検索しています（AI費用はかかりません）。
          </p>
          <AiCandidateTable candidates={analysis.candidates} referenced={referenced} />
        </div>
      </div>

      {/* ③ estimate */}
      <div className="card ai-section">
        <div className="card-body">
          <div className="ai-section-head">
            <h2 className="ai-section-title">
              <span className="ai-step">3</span>見積案
            </h2>
            <div className="ai-actions">
              <button
                className={`btn ${estimateResult ? "btn-secondary" : "btn-primary"}`}
                type="button"
                disabled={!enabled || Boolean(busy)}
                onClick={estimate}
              >
                {estimateResult ? "見積案を作り直す" : "見積案を作成する"}
              </button>
              {estimateResult ? (
                <button className="btn btn-primary" type="button" disabled={Boolean(busy)} onClick={openCalculator}>
                  L加工見積に反映する
                </button>
              ) : null}
            </div>
          </div>

          {!fileForEstimate ? (
            <div className="ai-file-again">
              <input
                ref={estimateFileInput}
                id="ai-estimate-file"
                className="file-input"
                type="file"
                accept={DRAWING_ACCEPT}
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  if (next) setDrawingFile({ id: analysis.id, file: next });
                }}
              />
              <span className="ai-muted-small">
                同じ図面ファイルを選択すると、AIが図面も見ながら見積案を作成します（任意）。
              </span>
              <label className="btn btn-secondary btn-sm" htmlFor="ai-estimate-file">
                図面を選択
              </label>
            </div>
          ) : (
            <p className="ai-muted-small" style={{ marginTop: 0 }}>
              図面「{fileForEstimate.name}」と過去データを見比べて見積案を作成します。
            </p>
          )}

          {analysis.quote_no ? (
            <div className="alert alert-info">
              この図面は見積 <strong>{analysis.quote_no}</strong> に紐付いています。
            </div>
          ) : null}

          {estimateResult ? (
            <AiEstimateView estimate={estimateResult} candidates={analysis.candidates} />
          ) : (
            <div className="empty">
              <div className="empty-title">まだ見積案はありません</div>
              <div>読み取り結果と似ている案件を確認してから「見積案を作成する」を押してください。</div>
            </div>
          )}
          <p className="ai-disclaimer">
            AIの見積案は参考値です。工程・時間・単価は必ず担当者が確認し、L加工計算機で修正してから見積を保存してください。
          </p>
        </div>
      </div>

      <QuoteCalculator
        open={calcOpen}
        customers={customers}
        quote={null}
        draft={draft}
        onClose={() => {
          setCalcOpen(false);
          setDraft(null);
        }}
        onSaved={(saved) => void linkQuote(saved)}
      />
    </>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import Modal from "@/components/Modal";
import { apiFetch, apiJson } from "@/lib/api";
import {
  DRAWING_ACCEPT,
  PART_TYPES,
  dimsLabel,
  fileSizeLabel,
  formatDateTime,
  numText,
  parseNum,
} from "@/lib/aiQuote";
import type { AiDrawingSummary, AiLibraryResult, AiStatus, Customer } from "@/lib/types";

type EditForm = {
  title: string;
  drawing_no: string;
  part_type: string;
  material: string;
  outer_diameter: string;
  inner_diameter: string;
  overall_length: string;
  rim_thickness: string;
  shape_summary: string;
  customer_id: number;
  price_note: string;
};

function editFormFrom(drawing: AiDrawingSummary): EditForm {
  return {
    title: drawing.title ?? "",
    drawing_no: drawing.drawing_no ?? "",
    part_type: drawing.part_type ?? "",
    material: drawing.material ?? "",
    outer_diameter: numText(drawing.outer_diameter),
    inner_diameter: numText(drawing.inner_diameter),
    overall_length: numText(drawing.overall_length),
    rim_thickness: numText(drawing.rim_thickness),
    shape_summary: drawing.shape_summary ?? "",
    customer_id: drawing.customer_id ?? 0,
    price_note: drawing.price_note ?? "",
  };
}

export default function AiDrawingLibrary({
  status,
  customers,
  onUsage,
}: {
  status: AiStatus | null;
  customers: Customer[];
  onUsage: () => void;
}) {
  const enabled = Boolean(status?.enabled);
  const maxMb = status?.max_upload_mb ?? 4;

  const [file, setFile] = useState<File | null>(null);
  const [customerId, setCustomerId] = useState(0);
  const [notes, setNotes] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState("");
  const [registering, setRegistering] = useState(false);
  const stopRequested = useRef(false);

  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<AiDrawingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [editing, setEditing] = useState<AiDrawingSummary | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");

  const load = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ kind: "library", limit: "1000" });
      if (q.trim()) params.set("q", q.trim());
      setRows(await apiFetch<AiDrawingSummary[]>(`/ai-quote/analyses?${params}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "ライブラリを読み込めませんでした。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), 300);
    return () => window.clearTimeout(timer);
  }, [query, load]);

  function chooseFile(next: File | null) {
    setError("");
    if (next && next.size > maxMb * 1024 * 1024) {
      setError(`ファイルが大きすぎます（最大 ${maxMb}MB）。PDFを分けるか、解像度を下げてください。`);
      setFile(null);
      return;
    }
    setFile(next);
  }

  async function register() {
    if (!file) return;
    setRegistering(true);
    stopRequested.current = false;
    setError("");
    setMessage("");
    let page = 1;
    let pageCount = 1;
    let created = 0;
    let skipped = 0;
    try {
      do {
        setProgress(
          pageCount > 1
            ? `${page} / ${pageCount} ページ目を読み取り中`
            : file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
              ? `${page} ページ目を読み取り中`
              : "図面を読み取り中",
        );
        const body = new FormData();
        body.append("file", file);
        body.append("page", String(page));
        if (customerId) body.append("customer_id", String(customerId));
        if (notes.trim()) body.append("notes", notes.trim());
        const result = await apiFetch<AiLibraryResult>("/ai-quote/library", { method: "POST", body });
        pageCount = result.page_count;
        created += result.created.length;
        if (result.already_registered) skipped += 1;
        page += 1;
      } while (page <= pageCount && !stopRequested.current);

      const stopped = page <= pageCount;
      setMessage(
        [
          `${created}件の部品を登録しました。`,
          skipped ? `登録済みの${skipped}ページは読み取りを省略しました。` : "",
          stopped ? `${page - 1} ページ目で中止しました。同じファイルで再度「登録」を押すと続きから読み取ります。` : "",
        ].join(""),
      );
      if (!stopped) {
        setFile(null);
        setNotes("");
        if (fileInput.current) fileInput.current.value = "";
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : "登録に失敗しました。";
      setError(
        pageCount > 1
          ? `${page} ページ目でエラーになりました：${reason}（${created}件は登録済み。同じファイルで再度「登録」を押すと、登録済みのページは飛ばして続きから読み取ります）`
          : reason,
      );
    } finally {
      setRegistering(false);
      setProgress("");
      onUsage();
      void load(query);
    }
  }

  function openEdit(drawing: AiDrawingSummary) {
    setEditing(drawing);
    setEditForm(editFormFrom(drawing));
    setEditError("");
  }

  async function saveEdit() {
    if (!editing || !editForm) return;
    setSaving(true);
    setEditError("");
    try {
      await apiJson(`/ai-quote/analyses/${editing.id}`, "PUT", {
        title: editForm.title,
        drawing_no: editForm.drawing_no,
        part_type: editForm.part_type,
        material: editForm.material,
        outer_diameter: parseNum(editForm.outer_diameter),
        inner_diameter: parseNum(editForm.inner_diameter),
        overall_length: parseNum(editForm.overall_length),
        rim_thickness: parseNum(editForm.rim_thickness),
        shape_summary: editForm.shape_summary,
        customer_id: editForm.customer_id || null,
        price_note: editForm.price_note,
      });
      setEditing(null);
      setEditForm(null);
      void load(query);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  async function remove(drawing: AiDrawingSummary) {
    const name = [drawing.title, drawing.drawing_no].filter(Boolean).join(" ") || drawing.file_name;
    if (!window.confirm(`「${name}」をライブラリから削除しますか？`)) return;
    try {
      await apiFetch(`/ai-quote/analyses/${drawing.id}`, { method: "DELETE" });
      setRows((prev) => prev.filter((row) => row.id !== drawing.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました。");
    }
  }

  function updateEdit<K extends keyof EditForm>(key: K, value: EditForm[K]) {
    setEditForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  return (
    <>
      <div className="card ai-section">
        <div className="card-body">
          <div className="ai-section-head">
            <h2 className="ai-section-title">過去図面を登録する</h2>
          </div>
          <p className="ai-muted-small" style={{ marginTop: 0 }}>
            過去に加工した部品の図面や断面図鑑（PDF）を登録すると、AIが部品ごとに品名・図番・寸法・形状を読み取り、新しい図面の類似検索に使います。
            複数ページのPDFは1ページずつ読み取ります（1ページにつきAIを1回使います）。
          </p>
          {error ? <div className="alert alert-error">{error}</div> : null}
          {message ? <div className="alert alert-info">{message}</div> : null}

          <div className="ai-form-grid">
            <div className="field span-2">
              <label htmlFor="lib-file">図面ファイル</label>
              <div className="file-row">
                <input
                  ref={fileInput}
                  id="lib-file"
                  className="file-input"
                  type="file"
                  accept={DRAWING_ACCEPT}
                  disabled={!enabled || registering}
                  onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                />
                <label
                  className={`btn btn-secondary btn-sm${!enabled || registering ? " is-disabled" : ""}`}
                  htmlFor="lib-file"
                >
                  ファイルを選択
                </label>
                <span className="file-name">
                  {file ? `${file.name}（${fileSizeLabel(file.size)}）` : `PDF・画像 最大 ${maxMb}MB`}
                </span>
              </div>
            </div>
            <div className="field span-2">
              <label htmlFor="lib-customer">顧客（任意）</label>
              <select
                id="lib-customer"
                value={customerId}
                onChange={(event) => setCustomerId(Number(event.target.value))}
                disabled={registering}
              >
                <option value={0}>未選択</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field span-all">
              <label htmlFor="lib-notes">メモ（任意）</label>
              <input
                id="lib-notes"
                placeholder="例：断面図鑑 2026年10月版"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                disabled={registering}
              />
            </div>
          </div>
          <div className="ai-actions" style={{ marginTop: 14 }}>
            <button
              className="btn btn-primary"
              type="button"
              disabled={!enabled || !file || registering}
              onClick={register}
            >
              登録する（AIで読み取り）
            </button>
            {registering ? (
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => {
                  stopRequested.current = true;
                }}
              >
                このページで中止
              </button>
            ) : null}
          </div>
          {progress ? (
            <div className="ai-busy" role="status">
              <span className="ai-spinner" aria-hidden="true" />
              <span>
                {progress}…<span className="ai-muted-small">（1ページあたり1〜3分ほどかかります）</span>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="card ai-section">
        <div className="card-body">
          <div className="ai-section-head">
            <h2 className="ai-section-title">過去図面ライブラリ（{rows.length}件）</h2>
            <input
              className="ai-search"
              type="search"
              placeholder="品名・図番・材質・形状で検索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="ライブラリを検索"
            />
          </div>
          <p className="ai-muted-small" style={{ marginTop: 0 }}>
            「価格メモ」に受注価格などを書いておくと、類似検索の結果とAIの見積案に使われます。
          </p>
          {loading && rows.length === 0 ? (
            <div className="empty">読み込み中…</div>
          ) : rows.length === 0 ? (
            <div className="empty">
              <div className="empty-title">登録された図面はありません</div>
              <div>上のフォームから過去の図面や断面図鑑を登録してください。</div>
            </div>
          ) : (
            <div className="ai-table-scroll">
              <table className="ai-library-table">
                <thead>
                  <tr>
                    <th>品名・図番</th>
                    <th>種類</th>
                    <th>寸法 mm</th>
                    <th>材質</th>
                    <th>形状</th>
                    <th>顧客</th>
                    <th>価格メモ</th>
                    <th>出典</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="ai-cell-title">
                        <div>{row.title || "—"}</div>
                        {row.drawing_no ? <div className="mono ai-muted-small">{row.drawing_no}</div> : null}
                      </td>
                      <td className="ai-cell-type">{row.part_type || "—"}</td>
                      <td className="mono ai-nowrap">{dimsLabel(row)}</td>
                      <td>{row.material || "—"}</td>
                      <td className="ai-cell-detail">{row.shape_summary || "—"}</td>
                      <td>{row.customer_name || "—"}</td>
                      <td className="ai-cell-detail">{row.price_note || "—"}</td>
                      <td className="ai-cell-detail">
                        <div>{row.file_name}</div>
                        <div className="ai-muted-small">
                          {row.source_page ? `${row.source_page}ページ・` : ""}
                          {formatDateTime(row.created_at)}
                        </div>
                      </td>
                      <td>
                        <div className="ai-row-actions">
                          <button className="btn btn-secondary btn-sm" type="button" onClick={() => openEdit(row)}>
                            編集
                          </button>
                          <button className="btn btn-danger btn-sm" type="button" onClick={() => void remove(row)}>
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
        </div>
      </div>

      <Modal
        open={Boolean(editing && editForm)}
        title="過去図面の編集"
        wide
        onClose={() => {
          setEditing(null);
          setEditForm(null);
        }}
        footer={
          <>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setEditing(null);
                setEditForm(null);
              }}
            >
              キャンセル
            </button>
            <button className="btn btn-primary" type="button" disabled={saving} onClick={saveEdit}>
              {saving ? "保存中..." : "保存"}
            </button>
          </>
        }
      >
        {editForm ? (
          <div className="form-grid">
            {editError ? <div className="alert alert-error field full">{editError}</div> : null}
            <div className="field">
              <label htmlFor="lib-edit-title">品名</label>
              <input id="lib-edit-title" value={editForm.title} onChange={(e) => updateEdit("title", e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-no">図番</label>
              <input
                id="lib-edit-no"
                value={editForm.drawing_no}
                onChange={(e) => updateEdit("drawing_no", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-type">部品の種類</label>
              <select
                id="lib-edit-type"
                value={editForm.part_type}
                onChange={(e) => updateEdit("part_type", e.target.value)}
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
              <label htmlFor="lib-edit-material">材質</label>
              <input
                id="lib-edit-material"
                value={editForm.material}
                onChange={(e) => updateEdit("material", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-od">外径 mm</label>
              <input
                id="lib-edit-od"
                inputMode="decimal"
                value={editForm.outer_diameter}
                onChange={(e) => updateEdit("outer_diameter", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-id">内径 mm</label>
              <input
                id="lib-edit-id"
                inputMode="decimal"
                value={editForm.inner_diameter}
                onChange={(e) => updateEdit("inner_diameter", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-length">全長 mm</label>
              <input
                id="lib-edit-length"
                inputMode="decimal"
                value={editForm.overall_length}
                onChange={(e) => updateEdit("overall_length", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-rim">リム厚 mm</label>
              <input
                id="lib-edit-rim"
                inputMode="decimal"
                value={editForm.rim_thickness}
                onChange={(e) => updateEdit("rim_thickness", e.target.value)}
              />
            </div>
            <div className="field full">
              <label htmlFor="lib-edit-shape">形状・加工の特徴</label>
              <textarea
                id="lib-edit-shape"
                rows={2}
                value={editForm.shape_summary}
                onChange={(e) => updateEdit("shape_summary", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lib-edit-customer">顧客</label>
              <select
                id="lib-edit-customer"
                value={editForm.customer_id}
                onChange={(e) => updateEdit("customer_id", Number(e.target.value))}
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
              <label htmlFor="lib-edit-price">価格メモ</label>
              <input
                id="lib-edit-price"
                placeholder="例：2025年 受注 ¥1,120,000（1個）"
                value={editForm.price_note}
                onChange={(e) => updateEdit("price_note", e.target.value)}
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}

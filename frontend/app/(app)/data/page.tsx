"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { apiFetch } from "@/lib/api";

type ImportSummary = {
  summary: {
    customers_added: number;
    customers_updated: number;
    items_added: number;
    items_updated: number;
    orders_created: number;
    orders_updated: number;
    orders_deleted: number;
    orders_kept: number;
    quotes_l: number;
    quotes_3d: number;
    sales_rows: number;
    sales_added: number;
    sales_updated: number;
    sales_years: string[];
    monthly_actual_months: number;
    monthly_forecast_months: number;
    warnings: string[];
  };
  files: string[];
};

type FileKey =
  | "customer_file"
  | "item_file"
  | "order_file"
  | "quote_l_file"
  | "quote_3d_file"
  | "sales_file";

const FILE_FIELDS: Array<{
  key: FileKey;
  label: string;
  description: string;
}> = [
  {
    key: "order_file",
    label: "受注台帳",
    description: "受注台帳.xlsm（受注・納品の内容）",
  },
  {
    key: "quote_l_file",
    label: "L加工見積根拠",
    description: "L加工見積根拠.xlsm（売れ筋管理表）",
  },
  {
    key: "quote_3d_file",
    label: "3D見積根拠",
    description: "3D見積根拠.xlsm（テーブル化）",
  },
  {
    key: "sales_file",
    label: "★DATABASE（当年分）",
    description: "★2026 - DATABASE★.xlsm（売上データ）",
  },
  {
    key: "customer_file",
    label: "顧客マスタ",
    description: "顧客マスタ.xlsx（変更があった場合）",
  },
  {
    key: "item_file",
    label: "品名マスタ",
    description: "品名マスタ.xlsx（変更があった場合）",
  },
];

const SUMMARY_LABELS: Array<[keyof ImportSummary["summary"], string]> = [
  ["orders_created", "追加した受注"],
  ["orders_updated", "更新した受注"],
  ["orders_deleted", "削除した受注"],
  ["orders_kept", "残した受注（納品あり）"],
  ["quotes_l", "L加工の見積"],
  ["quotes_3d", "3Dの見積"],
  ["sales_added", "追加した売上"],
  ["sales_updated", "更新した売上"],
  ["customers_added", "追加した顧客"],
  ["customers_updated", "更新した顧客"],
  ["items_added", "追加した品名"],
  ["items_updated", "更新した品名"],
  ["monthly_actual_months", "月別実績"],
  ["monthly_forecast_months", "月別予測"],
];

export default function DataUpdatePage() {
  const [files, setFiles] = useState<Partial<Record<FileKey, File>>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [error, setError] = useState("");
  const resultRef = useRef<HTMLDivElement | null>(null);

  const selectedCount = Object.values(files).filter(Boolean).length;

  function setFile(key: FileKey, file: File | null) {
    setFiles((prev) => ({ ...prev, [key]: file ?? undefined }));
    setResult(null);
    setError("");
  }

  async function runImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedCount === 0) {
      setError("取り込むファイルを1つ以上選んでください。");
      return;
    }
    if (!confirmed) {
      setError("「取り込み後の内容を確認しました」にチェックを入れてください。");
      return;
    }
    setRunning(true);
    setError("");
    setResult(null);
    try {
      const formData = new FormData();
      for (const [key, file] of Object.entries(files)) {
        if (file) formData.append(key, file);
      }
      const response = await apiFetch<ImportSummary>("/imports/run", {
        method: "POST",
        body: formData,
      });
      setResult(response);
      setFiles({});
      setConfirmed(false);
      window.setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } catch (err) {
      setError(err instanceof Error ? err.message : "取り込みに失敗しました。");
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">データ更新</h1>
          <p className="page-subtitle">
            最新のExcelファイルをWebシステムに反映します。日々の入力はExcelのままで構いません。
          </p>
        </div>
        <a className="btn btn-secondary" href="/api/imports/backup">
          バックアップをダウンロード
        </a>
      </div>

      <div className="card">
        <div className="card-body">
          <h2 className="report-title">取り込みの手順</h2>
          <p className="small muted" style={{ marginTop: 4 }}>
            1. 取り込み前にバックアップをダウンロードしてください。
            <br />
            2. 更新したExcelファイルを選んでください。
            <br />
            3. 「取り込みを実行」を押すと、受注・見積・売上・月別の画面に反映されます。
          </p>

          <form onSubmit={runImport} style={{ marginTop: 18 }}>
            <div className="upload-grid">
              {FILE_FIELDS.map((field) => (
                <div className="upload-field" key={field.key}>
                  <div className="upload-title">{field.label}</div>
                  <p>{field.description}</p>
                  <div className="file-row">
                    <input
                      id={field.key}
                      className="file-input"
                      type="file"
                      accept=".xlsx,.xlsm"
                      onChange={(event) => setFile(field.key, event.target.files?.[0] ?? null)}
                    />
                    <label className="btn btn-secondary btn-sm" htmlFor={field.key}>
                      ファイルを選択
                    </label>
                    <span className="file-name" title={files[field.key]?.name ?? ""}>
                      {files[field.key]?.name ?? "選択されていません"}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="alert alert-info" style={{ marginTop: 18 }}>
              Excelを正として更新します。Webで直接入力した受注・見積は、Excelに反映してから取り込んでください。
              顧客名・品名・日付が空の行は取り込みません。
            </div>

            <label className="check-row">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>取り込み後の内容を確認しました</span>
            </label>

            {error ? <div className="alert alert-error" style={{ marginTop: 14 }}>{error}</div> : null}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={running || selectedCount === 0}
              >
                {running ? "取り込み中..." : selectedCount > 0 ? `${selectedCount}件のファイルを取り込む` : "取り込みを実行"}
              </button>
            </div>
          </form>
        </div>
      </div>

      {result ? (
        <div className="card" style={{ marginTop: 16 }} ref={resultRef}>
          <div className="card-body">
            <h2 className="report-title">取り込み結果</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              {result.files.join("、")} を取り込みました。
            </p>
            <div className="import-summary">
              {SUMMARY_LABELS.filter(
                ([key]) => Number(result.summary[key] ?? 0) > 0,
              ).map(([key, label]) => (
                <div className="import-summary-row" key={key}>
                  <span>{label}</span>
                  <strong>{Number(result.summary[key] ?? 0).toLocaleString("ja-JP")}</strong>
                </div>
              ))}
              {result.summary.sales_years.length > 0 ? (
                <div className="import-summary-row">
                  <span>売上の対象年度</span>
                  <strong>{result.summary.sales_years.join(" / ")}</strong>
                </div>
              ) : null}
            </div>
            {result.summary.sales_rows > 0 ? (
              <p className="small muted" style={{ marginTop: 14 }}>
                売上データは既存分を残して追加・更新しました。
                年度は5月始まり（翌年4月まで）で判定しています。
              </p>
            ) : null}
            {result.summary.warnings.length > 0 ? (
              <div className="alert alert-info" style={{ marginTop: 16 }}>
                {result.summary.warnings.map((warning) => (
                  <div key={warning}>{warning}</div>
                ))}
              </div>
            ) : null}
            <p className="small muted" style={{ marginTop: 14 }}>
              内容は受注・見積・月別・売上データ・レポートの各画面に反映されています。
            </p>
          </div>
        </div>
      ) : null}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-body">
          <h2 className="report-title">Webで直接入力する場合</h2>
          <p className="small muted" style={{ marginTop: 4 }}>
            日々の受注・見積・顧客・品名・納品は、Webの画面からも登録できます。
          </p>
          <div className="quick-links">
            <Link className="btn btn-secondary" href="/orders">受注</Link>
            <Link className="btn btn-secondary" href="/quotes">見積</Link>
            <Link className="btn btn-secondary" href="/customers">顧客</Link>
            <Link className="btn btn-secondary" href="/items">品名</Link>
            <Link className="btn btn-secondary" href="/deliveries">納品</Link>
          </div>
        </div>
      </div>
    </>
  );
}

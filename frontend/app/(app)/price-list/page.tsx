"use client";

import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/api";
import { formatDate, yen } from "@/lib/format";
import type { PriceListResponse, PriceListRow } from "@/lib/types";

type SortKey = "item_name" | "quantity" | "unit_price" | "last_delivery_date" | "outer_diameter" | "weight_kg";

export default function PriceListPage() {
  const [customers, setCustomers] = useState<string[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState("");
  const [data, setData] = useState<PriceListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("unit_price");
  const [sortAsc, setSortAsc] = useState(true);
  const [importMsg, setImportMsg] = useState("");

  useEffect(() => {
    apiFetch<string[]>("/price-list/customers")
      .then(setCustomers)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedCustomer) {
      setData(null);
      return;
    }
    setLoading(true);
    setError("");
    apiFetch<PriceListResponse>(`/price-list?customer=${encodeURIComponent(selectedCustomer)}`)
      .then((result) => {
        setData(result);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "読み込みに失敗しました。");
        setLoading(false);
      });
  }, [selectedCustomer]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === "unit_price");
    }
  }

  function sortedRows(): PriceListRow[] {
    if (!data) return [];
    const rows = [...data.rows];
    rows.sort((a, b) => {
      let va: string | number | null;
      let vb: string | number | null;
      switch (sortKey) {
        case "item_name":
          va = a.item_name;
          vb = b.item_name;
          break;
        case "quantity":
          va = a.quantity;
          vb = b.quantity;
          break;
        case "unit_price":
          va = a.unit_price;
          vb = b.unit_price;
          break;
        case "last_delivery_date":
          va = a.last_delivery_date ?? "";
          vb = b.last_delivery_date ?? "";
          break;
        case "outer_diameter":
          va = a.outer_diameter ?? 0;
          vb = b.outer_diameter ?? 0;
          break;
        case "weight_kg":
          va = a.weight_kg ?? 0;
          vb = b.weight_kg ?? 0;
          break;
        default:
          return 0;
      }
      if (va === vb) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const cmp = va < vb ? -1 : 1;
      return sortAsc ? cmp : -cmp;
    });
    return rows;
  }

  function sortIcon(key: SortKey): string {
    if (sortKey !== key) return "";
    return sortAsc ? " ▲" : " ▼";
  }

  async function handleImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportMsg("");
    const form = new FormData();
    form.append("file", file);
    try {
      const result = await apiFetch<{ imported: number; skipped: number }>(
        "/price-list/import-specs",
        { method: "POST", body: form },
      );
      setImportMsg(`${result.imported}件取り込み、${result.skipped}件スキップ`);
      if (selectedCustomer) {
        const fresh = await apiFetch<PriceListResponse>(
          `/price-list?customer=${encodeURIComponent(selectedCustomer)}`,
        );
        setData(fresh);
      }
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : "取り込みに失敗しました。");
    }
    event.target.value = "";
  }

  const rows = sortedRows();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>単価一覧</h1>
          <p className="small muted">顧客別に品名・数量・単価・最終納品日を一覧表示（全年度）</p>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <div className="search-bar">
            <select
              value={selectedCustomer}
              onChange={(e) => setSelectedCustomer(e.target.value)}
              style={{ minWidth: 220 }}
            >
              <option value="">顧客を選択...</option>
              {customers.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <label className="btn btn-outline" style={{ cursor: "pointer" }}>
              Excel仕様取込
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImport}
                style={{ display: "none" }}
              />
            </label>
            {importMsg && <span className="small muted">{importMsg}</span>}
          </div>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading && <div className="empty">読み込み中...</div>}

      {data && !loading && rows.length === 0 && (
        <div className="empty">該当するデータがありません。</div>
      )}

      {data && !loading && rows.length > 0 && (
        <div className="card">
          <div className="card-body" style={{ padding: 0 }}>
            <div className="table-scroll">
              <table className="table ledger-table price-list-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th
                      onClick={() => handleSort("item_name")}
                      style={{ cursor: "pointer" }}
                    >
                      品名{sortIcon("item_name")}
                    </th>
                    <th>図番</th>
                    <th
                      onClick={() => handleSort("quantity")}
                      style={{ cursor: "pointer" }}
                    >
                      数量{sortIcon("quantity")}
                    </th>
                    <th
                      onClick={() => handleSort("unit_price")}
                      style={{ cursor: "pointer" }}
                    >
                      単価{sortIcon("unit_price")}
                    </th>
                    <th>回数</th>
                    <th
                      onClick={() => handleSort("last_delivery_date")}
                      style={{ cursor: "pointer" }}
                    >
                      最終納品日{sortIcon("last_delivery_date")}
                    </th>
                    <th
                      onClick={() => handleSort("outer_diameter")}
                      style={{ cursor: "pointer" }}
                    >
                      外径{sortIcon("outer_diameter")}
                    </th>
                    <th>内径</th>
                    <th>全長</th>
                    <th>リム厚</th>
                    <th
                      onClick={() => handleSort("weight_kg")}
                      style={{ cursor: "pointer" }}
                    >
                      重量(kg){sortIcon("weight_kg")}
                    </th>
                    <th>材質</th>
                    <th>焼入</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => (
                    <tr key={`${row.item_name}-${row.quantity}-${row.unit_price}-${idx}`}>
                      <td>{idx + 1}</td>
                      <td className="cell-wrap">{row.item_name}</td>
                      <td>{row.drawing_no ?? "—"}</td>
                      <td style={{ textAlign: "right" }}>{row.quantity.toLocaleString()}</td>
                      <td style={{ textAlign: "right" }}>{yen(row.unit_price)}</td>
                      <td style={{ textAlign: "right" }}>{row.delivery_count}</td>
                      <td>{formatDate(row.last_delivery_date)}</td>
                      <td style={{ textAlign: "right" }}>{row.outer_diameter ?? "—"}</td>
                      <td style={{ textAlign: "right" }}>{row.inner_diameter ?? "—"}</td>
                      <td style={{ textAlign: "right" }}>{row.total_length ?? "—"}</td>
                      <td style={{ textAlign: "right" }}>{row.rim_thickness ?? "—"}</td>
                      <td style={{ textAlign: "right" }}>{row.weight_kg ?? "—"}</td>
                      <td>{row.material ?? "—"}</td>
                      <td>{row.heat_treatment ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";

import Pagination from "@/components/Pagination";
import { apiFetch } from "@/lib/api";
import { compareItemNames, formatDate, yen } from "@/lib/format";
import type { Customer } from "@/lib/types";

type CustomerItem = {
  customer_name: string;
  item_name: string;
  item_id: number | null;
  quantity: number;
  unit_price: number;
  total: number;
  count: number;
  last_date: string | null;
  outer_diameter: number | null;
  inner_diameter: number | null;
  overall_length: number | null;
  rim_thickness: number | null;
  weight: number | null;
  material: string | null;
  tooth_hardening: string | null;
  material_form: string | null;
  remarks: string | null;
};

const PAGE_SIZE = 30;

function dimensionText(row: CustomerItem): string {
  const parts = [
    row.outer_diameter != null ? `外径 ${row.outer_diameter}` : "",
    row.inner_diameter != null ? `内径 ${row.inner_diameter}` : "",
    row.overall_length != null ? `全長 ${row.overall_length}` : "",
    row.rim_thickness != null ? `リム厚 ${row.rim_thickness}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" / ") : "—";
}

function dimensionNumber(value: number | null): number {
  return value == null ? Number.POSITIVE_INFINITY : value;
}

export default function CustomerItemTable({
  onEditItem,
}: {
  onEditItem?: (itemId: number) => void;
}) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState("");
  const [customerReady, setCustomerReady] = useState(false);
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState("dims");
  const [rows, setRows] = useState<CustomerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    apiFetch<Customer[]>("/customers")
      .then((data) => {
        setCustomers(data);
        const giyatech = data.find(
          (item) =>
            item.name.includes("ギヤテック") ||
            (item.display_name || "").includes("ギヤテック"),
        );
        setCustomer(giyatech?.name ?? "");
      })
      .catch(() => setCustomers([]))
      .finally(() => setCustomerReady(true));
  }, []);

  useEffect(() => {
    if (!customerReady) return;
    let ignore = false;
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (customer) params.set("customer", customer);
    apiFetch<CustomerItem[]>(`/analytics/customer-items?${params.toString()}`)
      .then((data) => {
        if (!ignore) setRows(data);
      })
      .catch((err) => {
        if (!ignore) setError(err instanceof Error ? err.message : "一覧の読み込みに失敗しました。");
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [customer, customerReady]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (row) =>
        row.customer_name.toLowerCase().includes(needle) ||
        row.item_name.toLowerCase().includes(needle),
    );
  }, [rows, query]);

  const sortedFiltered = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      if (sortOrder === "dims") {
        return (
          dimensionNumber(a.outer_diameter) - dimensionNumber(b.outer_diameter) ||
          dimensionNumber(a.overall_length) - dimensionNumber(b.overall_length) ||
          dimensionNumber(a.rim_thickness) - dimensionNumber(b.rim_thickness) ||
          compareItemNames(a.item_name, b.item_name)
        );
      }
      if (sortOrder === "price_desc") {
        return b.unit_price - a.unit_price || b.total - a.total;
      }
      if (sortOrder === "price_asc") {
        return a.unit_price - b.unit_price || b.total - a.total;
      }
      if (sortOrder === "quantity_desc") {
        return b.quantity - a.quantity || b.total - a.total;
      }
      return b.total - a.total;
    });
    return copy;
  }, [filtered, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = sortedFiltered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const totalQuantity = sortedFiltered.reduce((sum, row) => sum + row.quantity, 0);
  const totalAmount = sortedFiltered.reduce((sum, row) => sum + row.total, 0);

  return (
    <div className="card">
      <div className="card-body">
        <h2 className="report-title">顧客別品名</h2>
        <p className="small muted" style={{ marginTop: 2 }}>
          顧客ごとに取り扱った品名、数量、単価、寸法、材質を一覧表示します。行をクリックすると品名マスタを編集できます。
        </p>
        <form className="search-bar" onSubmit={(event) => event.preventDefault()}>
          <input
            type="search"
            placeholder="顧客名・品名で検索"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
          <select
            value={customer}
            onChange={(event) => {
              setCustomer(event.target.value);
              setPage(1);
            }}
            aria-label="顧客で絞り込み"
          >
            <option value="">すべての顧客</option>
            {customers.map((item) => (
              <option key={item.id} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
          <span className="toolbar-label">並び順：</span>
          <select
            value={sortOrder}
            onChange={(event) => {
              setSortOrder(event.target.value);
              setPage(1);
            }}
            aria-label="並び順"
          >
            <option value="dims">外径 → 全長 → リム厚</option>
            <option value="amount_desc">金額（高い順）</option>
            <option value="quantity_desc">数量（多い順）</option>
            <option value="price_desc">単価（高い順）</option>
            <option value="price_asc">単価（安い順）</option>
          </select>
          <span className="toolbar-label">
            {filtered.length.toLocaleString("ja-JP")}件 / 数量{" "}
            {totalQuantity.toLocaleString("ja-JP")} / {yen(totalAmount)}
          </span>
        </form>

        {error ? <div className="alert alert-error">{error}</div> : null}
        {loading ? (
          <div className="empty">読み込み中...</div>
        ) : filtered.length === 0 ? (
          <div className="empty">該当する品名がありません。</div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="ledger-table customer-item-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th className="customer-col">顧客</th>
                    <th>品名</th>
                    <th>材質</th>
                    <th>歯面焼入</th>
                    <th>素材</th>
                    <th className="remarks-col">備考</th>
                    <th className="num">数量</th>
                    <th className="num">単価</th>
                    <th>最終納品日</th>
                    <th>寸法（mm）</th>
                    <th className="num weight-col">重量</th>
                    <th className="num">金額</th>
                    <th className="num count-col">回数</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((row, index) => (
                    <tr
                      key={`${row.customer_name}-${row.item_name}-${row.unit_price}`}
                      className={row.item_id && onEditItem ? "clickable-row" : undefined}
                      onClick={
                        row.item_id && onEditItem
                          ? () => onEditItem(row.item_id as number)
                          : undefined
                      }
                    >
                      <td className="mono">{(safePage - 1) * PAGE_SIZE + index + 1}</td>
                      <td className="customer-col">{row.customer_name}</td>
                      <td className="cell-wrap">{row.item_name}</td>
                      <td>{row.material || "—"}</td>
                      <td>{row.tooth_hardening || "—"}</td>
                      <td>{row.material_form || "—"}</td>
                      <td className="remarks-col" title={row.remarks || ""}>
                        {row.remarks || "—"}
                      </td>
                      <td className="num">{row.quantity.toLocaleString("ja-JP")}</td>
                      <td className="num">{yen(row.unit_price)}</td>
                      <td>{formatDate(row.last_date)}</td>
                      <td className="cell-wrap">{dimensionText(row)}</td>
                      <td className="num weight-col">
                        {row.weight != null ? row.weight.toLocaleString("ja-JP") : "—"}
                      </td>
                      <td className="num">{yen(row.total)}</td>
                      <td className="num count-col">{row.count}</td>
                      <td style={{ textAlign: "right" }}>
                        {row.item_id && onEditItem ? (
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onEditItem(row.item_id as number);
                            }}
                          >
                            編集
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={safePage}
              total={filtered.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </>
        )}
      </div>
    </div>
  );
}

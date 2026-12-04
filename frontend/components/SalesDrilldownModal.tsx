"use client";

import { useEffect, useState } from "react";

import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import SalesRecordDetailModal from "@/components/SalesRecordDetailModal";
import { apiFetch } from "@/lib/api";
import { yen } from "@/lib/format";
import type { SalesPage, SalesRecord } from "@/lib/types";

type SalesDrilldownParams = {
  year_month?: string;
  customer?: string;
  item?: string;
};

type SalesDrilldownModalProps = {
  open: boolean;
  title: string;
  params: SalesDrilldownParams;
  onClose: () => void;
};

const PAGE_SIZE = 30;

export default function SalesDrilldownModal({
  open,
  title,
  params,
  onClose,
}: SalesDrilldownModalProps) {
  const [data, setData] = useState<SalesPage | null>(null);
  const [page, setPage] = useState(1);
  const [selectedRecord, setSelectedRecord] = useState<SalesRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setPage(1);
  }, [open, params.year_month, params.customer, params.item]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    const query = new URLSearchParams({
      page: String(page),
      page_size: String(PAGE_SIZE),
    });
    if (params.year_month) query.set("year_month", params.year_month);
    if (params.customer) query.set("customer", params.customer);
    if (params.item) query.set("item", params.item);

    apiFetch<SalesPage>(`/analytics/sales?${query.toString()}`)
      .then((result) => {
        setData(result);
        setError("");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "明細の読み込みに失敗しました。"))
      .finally(() => setLoading(false));
  }, [open, page, params.year_month, params.customer, params.item]);

  return (
    <Modal
      open={open}
      wide
      title={title}
      onClose={onClose}
      footer={
        <button className="btn btn-secondary" type="button" onClick={onClose}>
          閉じる
        </button>
      }
    >
      {error ? <div className="alert alert-error">{error}</div> : null}

      <div className="drilldown-summary">
        <span>
          全 <strong>{data ? data.total.toLocaleString("ja-JP") : "—"}</strong> 件
        </span>
        <span>
          合計 <strong>{data ? yen(data.total_amount) : "—"}</strong>
        </span>
      </div>

      {loading ? (
        <div className="empty">読み込み中...</div>
      ) : !data || data.items.length === 0 ? (
        <div className="empty">該当する明細がありません。</div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="sales-drilldown-table">
              <colgroup>
                <col style={{ width: 48 }} />
                <col style={{ width: 92 }} />
                <col style={{ width: 120 }} />
                <col />
                <col style={{ width: 64 }} />
                <col style={{ width: 88 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 82 }} />
                <col style={{ width: 64 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>売上月</th>
                  <th>顧客</th>
                  <th>品名</th>
                  <th className="num">数量</th>
                  <th className="num">単価</th>
                  <th className="num">合計</th>
                  <th>加工/計測</th>
                  <th style={{ textAlign: "right" }}>詳細</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row, index) => (
                  <tr
                    key={row.id}
                    className="clickable-row"
                    onClick={() => setSelectedRecord(row)}
                  >
                    <td className="mono">{(page - 1) * PAGE_SIZE + index + 1}</td>
                    <td>{row.sales_month || "—"}</td>
                    <td style={{ fontWeight: 600 }}>{row.customer_name || "—"}</td>
                    <td title={row.item_name || ""}>
                      <div
                        style={{
                          maxWidth: 280,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {row.item_name || "—"}
                      </div>
                    </td>
                    <td className="num">{row.quantity.toLocaleString("ja-JP")}</td>
                    <td className="num">{yen(row.unit_price)}</td>
                    <td className="num">{yen(row.total)}</td>
                    <td>{row.process_type || "—"}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedRecord(row);
                        }}
                      >
                        詳細
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            total={data.total}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </>
      )}

      <SalesRecordDetailModal
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
      />
    </Modal>
  );
}

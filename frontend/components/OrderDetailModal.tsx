"use client";

import Link from "next/link";

import Modal from "@/components/Modal";
import { OrderStatusBadge } from "@/components/StatusBadge";
import { formatDate, yen } from "@/lib/format";
import type { Order } from "@/lib/types";

export default function OrderDetailModal({
  order,
  onClose,
}: {
  order: Order | null;
  onClose: () => void;
}) {
  if (!order) return null;

  return (
    <Modal
      open
      title="受注の詳細"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" type="button" onClick={onClose}>
            閉じる
          </button>
          <Link className="btn btn-secondary" href="/deliveries">
            納品履歴・取消
          </Link>
          {order.remaining_quantity > 0 && order.status !== "completed" ? (
            <Link className="btn btn-primary" href={`/deliveries?order_id=${order.id}`}>
              納品を記録する
            </Link>
          ) : null}
          {order.project_name ? (
            <Link
              className="btn btn-secondary"
              href={`/sales?q=${encodeURIComponent(order.project_name)}`}
            >
              この案件の売上を見る
            </Link>
          ) : null}
          <Link className="btn btn-secondary" href={`/orders?q=${encodeURIComponent(order.order_no)}`}>
            受注画面で開く
          </Link>
        </>
      }
    >
      <div className="detail-grid">
        <div>
          <div className="small muted">受注番号</div>
          <div className="mono">{order.order_no}</div>
        </div>
        <div>
          <div className="small muted">顧客</div>
          <div style={{ fontWeight: 600 }}>{order.customer_name}</div>
        </div>
        <div>
          <div className="small muted">案件名</div>
          <div style={{ fontWeight: 600 }}>{order.project_name || "—"}</div>
        </div>
        <div>
          <div className="small muted">受注日</div>
          <div>{formatDate(order.order_date)}</div>
        </div>
        <div>
          <div className="small muted">開始年月</div>
          <div>{formatDate(order.start_month ?? order.order_date)}</div>
        </div>
        <div>
          <div className="small muted">納期</div>
          <div>{formatDate(order.due_date)}</div>
        </div>
        <div>
          <div className="small muted">年度</div>
          <div>{order.fiscal_year ? `${order.fiscal_year}年度` : "—"}</div>
        </div>
        <div>
          <div className="small muted">月数</div>
          <div>{order.month_count ? `${order.month_count}か月` : "—"}</div>
        </div>
        <div>
          <div className="small muted">月産</div>
          <div>{order.monthly_quantity != null ? order.monthly_quantity.toLocaleString("ja-JP") : "—"}</div>
        </div>
        <div>
          <div className="small muted">月商</div>
          <div>{order.monthly_amount != null ? yen(order.monthly_amount) : "—"}</div>
        </div>
        <div>
          <div className="small muted">状態</div>
          <OrderStatusBadge status={order.status} />
        </div>
        <div>
          <div className="small muted">合計金額</div>
          <div style={{ fontWeight: 600 }}>{yen(order.total_amount)}</div>
        </div>
        <div>
          <div className="small muted">残数量</div>
          <div>{order.remaining_quantity.toLocaleString("ja-JP")}</div>
        </div>
        <div>
          <div className="small muted">メモ</div>
          <div>{order.notes || "—"}</div>
        </div>
      </div>

      <div style={{ marginTop: 18 }}>
        <strong style={{ fontSize: 13 }}>明細</strong>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table>
            <thead>
              <tr>
                <th>No.</th>
                <th>品名</th>
                <th className="num">数量</th>
                <th className="num">納品済</th>
                <th className="num">残</th>
                <th className="num">単価</th>
                <th className="num">小計</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((line, index) => (
                <tr key={line.id}>
                  <td className="mono">{index + 1}</td>
                  <td>
                    {line.item_name}
                    {line.description && line.description !== line.item_name ? (
                      <div className="small muted">{line.description}</div>
                    ) : null}
                  </td>
                  <td className="num">{line.quantity.toLocaleString("ja-JP")}</td>
                  <td className="num">{line.delivered_quantity.toLocaleString("ja-JP")}</td>
                  <td className="num">{line.remaining_quantity.toLocaleString("ja-JP")}</td>
                  <td className="num">{yen(line.unit_price)}</td>
                  <td className="num">{yen(line.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

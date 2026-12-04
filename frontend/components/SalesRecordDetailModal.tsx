"use client";

import Link from "next/link";

import Modal from "@/components/Modal";
import { formatDate, yen } from "@/lib/format";
import type { SalesRecord } from "@/lib/types";

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="small muted">{label}</div>
      <div>{value || "—"}</div>
    </div>
  );
}

export default function SalesRecordDetailModal({
  record,
  onClose,
}: {
  record: SalesRecord | null;
  onClose: () => void;
}) {
  if (!record) return null;

  return (
    <Modal
      open
      title="売上明細の詳細"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" type="button" onClick={onClose}>
            閉じる
          </button>
          {record.customer_name ? (
            <Link
              className="btn btn-secondary"
              href={`/orders?q=${encodeURIComponent(record.customer_name)}`}
            >
              受注台帳で見る
            </Link>
          ) : null}
        </>
      }
    >
      <div className="detail-grid">
        <Field label="売上月" value={record.sales_month || "—"} />
        <Field label="納品日" value={formatDate(record.completion_date)} />
        <Field label="客先コード" value={record.customer_code} />
        <Field label="客先名" value={record.customer_name} />
        <Field label="品名・図番" value={record.item_name} />
        <Field label="数量" value={record.quantity.toLocaleString("ja-JP")} />
        <Field label="単価" value={yen(record.unit_price)} />
        <Field label="合計" value={yen(record.total)} />
        <Field label="加工/計測" value={record.process_type} />
        <Field label="注番" value={record.customer_order_no} />
        <Field label="適用" value={record.applied} />
        <Field label="締日" value={record.closing_day} />
        <Field label="3爪/4爪" value={record.claw_3_4} />
        <Field label="3爪/5爪" value={record.claw_3_5} />
        <Field
          label="段取り(h)"
          value={record.setup_hours != null ? String(record.setup_hours) : null}
        />
        <Field
          label="加工(h)"
          value={record.work_hours != null ? String(record.work_hours) : null}
        />
        <Field label="実績" value={record.actual != null ? String(record.actual) : null} />
        <Field label="収支" value={record.balance != null ? String(record.balance) : null} />
        <Field label="取込元" value={record.source_name} />
        <Field label="Check" value={record.check_flag} />
        <div className="detail-full">
          <Field label="備考" value={record.notes} />
        </div>
      </div>
    </Modal>
  );
}

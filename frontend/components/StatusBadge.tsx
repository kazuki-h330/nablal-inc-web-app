const ORDER_STATUS: Record<string, { label: string; className: string }> = {
  open: { label: "未着手", className: "badge-open" },
  in_progress: { label: "進行中", className: "badge-progress" },
  completed: { label: "完了", className: "badge-done" },
  cancelled: { label: "取消", className: "badge-cancel" },
};

const QUOTE_STATUS: Record<string, { label: string; className: string }> = {
  draft: { label: "下書き", className: "badge-cancel" },
  sent: { label: "提出済み", className: "badge-open" },
  accepted: { label: "受注", className: "badge-done" },
  rejected: { label: "失注", className: "badge-danger" },
  on_hold: { label: "保留", className: "badge-progress" },
};

export function OrderStatusBadge({ status }: { status: string }) {
  const item = ORDER_STATUS[status] ?? { label: status, className: "badge-cancel" };
  return <span className={`badge ${item.className}`}>{item.label}</span>;
}

export function QuoteStatusBadge({ status }: { status: string }) {
  const item = QUOTE_STATUS[status] ?? { label: status, className: "badge-cancel" };
  return <span className={`badge ${item.className}`}>{item.label}</span>;
}

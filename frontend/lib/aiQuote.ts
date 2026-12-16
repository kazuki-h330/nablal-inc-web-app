// Helpers shared by the AI見積支援 screens.

export const PART_TYPES = [
  "歯車・ギヤブランク",
  "リング・カラー",
  "フランジ",
  "ケーシング・カバー・ケース",
  "ダクト・ベルマウス・シュラウド",
  "軸・シャフト",
  "ディスク・円板",
  "ブッシュ・スリーブ",
  "その他",
];

export const DRAWING_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/png,image/jpeg,image/webp,image/gif";

/** USD amount for the usage display (API usage is billed in USD). */
export function usd(value: number | null | undefined): string {
  const amount = Number(value) || 0;
  return `$${amount.toFixed(amount > 0 && amount < 0.1 ? 3 : 2)}`;
}

/** Timestamps from SQLite come back without a zone; they are UTC. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function numText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

export function parseNum(text: string): number | null {
  const trimmed = text.trim().replace(/,/g, "");
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function mm(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : `${Number(value).toLocaleString("ja-JP")}`;
}

export function dimsLabel(drawing: {
  outer_diameter: number | null;
  inner_diameter: number | null;
  overall_length: number | null;
  rim_thickness?: number | null;
}): string {
  const parts = [
    mm(drawing.outer_diameter) && `φ${mm(drawing.outer_diameter)}`,
    mm(drawing.inner_diameter) && `内φ${mm(drawing.inner_diameter)}`,
    mm(drawing.overall_length) && `L${mm(drawing.overall_length)}`,
    mm(drawing.rim_thickness) && `リム${mm(drawing.rim_thickness)}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" × ") : "—";
}

export function fileSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

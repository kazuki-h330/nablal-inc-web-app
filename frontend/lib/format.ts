export function yen(value: number): string {
  return `¥${value.toLocaleString("ja-JP")}`;
}

/** 単価 of a quote line: its amount for one piece (金額 ÷ 数量). */
export function linePiecePrice(line: { line_total: number; quantity: number }): number {
  return line.quantity ? Math.round(line.line_total / line.quantity) : line.line_total;
}

const itemNameCollator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

export function compareItemNames(a: string, b: string): number {
  const aLatin = /^[0-9A-Za-z]/.test(a.trim());
  const bLatin = /^[0-9A-Za-z]/.test(b.trim());
  if (aLatin !== bLatin) return aLatin ? -1 : 1;
  return itemNameCollator.compare(a, b);
}

export function manen(value: number): string {
  return `${Math.round(value / 10000).toLocaleString("ja-JP")}万円`;
}

export function senyen(value: number): string {
  return `${Math.round(value / 1000).toLocaleString("ja-JP")}千円`;
}

export function estimatedNoteLines(text: string, charsPerLine = 52): number {
  if (!text.trim()) return 0;
  return text.split("\n").reduce((total, raw) => {
    const line = raw.trim();
    if (!line) return total + 1;
    return total + Math.max(1, Math.ceil(line.length / charsPerLine));
  }, 0);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function today(): string {
  // The local date: toISOString() is UTC, which in Japan is still yesterday before 9:00.
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const CORPORATE_AFFIXES = [
  "株式会社",
  "有限会社",
  "合同会社",
  "合資会社",
  "合名会社",
  "（株）",
  "(株)",
  "㈱",
  "（有）",
  "(有)",
];

export function shortCustomerName(name: string | null | undefined): string {
  let value = (name ?? "").trim();
  if (!value) return "";
  let changed = true;
  while (changed) {
    changed = false;
    for (const affix of CORPORATE_AFFIXES) {
      if (value.startsWith(affix) && value.length > affix.length) {
        value = value.slice(affix.length).trim();
        changed = true;
      }
      if (value.endsWith(affix) && value.length > affix.length) {
        value = value.slice(0, -affix.length).trim();
        changed = true;
      }
    }
  }
  return value.replace(/\s+/g, " ") || (name ?? "").trim();
}

export function customerDisplayName(customer: {
  name: string;
  display_name?: string | null;
}): string {
  return (customer.display_name || "").trim() || shortCustomerName(customer.name);
}

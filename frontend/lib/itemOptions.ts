import { compareItemNames } from "./format";
import type { Item } from "./types";

/** unitPrice: the 単価 of this very spelling (an L2 step can cost less than its L1). */
export type ItemOption = { name: string; item: Item; unitPrice: number };

/** 「近鉄_H2N2978」 for 「近鉄_H2N2978_L3」 (as the server's item_steps.step_base). */
export function stepBase(name: string): string | null {
  const match = name.normalize("NFKC").trim().match(/^(.*?\S)[\s_]+L(\d+)$/i);
  return match ? match[1] : null;
}

function groupKey(value: string): string {
  return value.normalize("NFKC").replace(/[\s_]/g, "").toLowerCase();
}

/**
 * The entry a new 「…_L3」 will be added to (the server decides; this is for the hint): one named
 * 「…」 or holding other 工程 of 「…」, preferring one that already has 工程, then the most used.
 */
export function stepGroupFor(items: Item[], customerId: number, name: string): Item | null {
  const base = stepBase(name);
  if (!customerId || !base) return null;
  const key = groupKey(base);
  const spellings = (item: Item) =>
    (item.display_name || "").split("|").map((part) => part.trim()).filter(Boolean);
  const candidates = items.filter((item) => {
    if (item.customer_id !== customerId) return false;
    const names = spellings(item).length ? spellings(item) : [item.name];
    return (
      groupKey(item.name) === key ||
      names.some((spelling) => {
        const other = stepBase(spelling);
        return other !== null && groupKey(other) === key;
      })
    );
  });
  candidates.sort(
    (a, b) =>
      Number(spellings(b).length >= 2) - Number(spellings(a).length >= 2) ||
      (b.order_count ?? 0) - (a.order_count ?? 0) ||
      a.id - b.id,
  );
  return candidates[0] ?? null;
}

/** The 単価 of one spelling of an item: its 工程 price if it has one, else 標準単価. */
export function spellingPrice(item: Item, name: string): number {
  return item.steps?.find((step) => step.name === name)?.unit_price ?? item.unit_price;
}

/**
 * The 品名 a form offers for one customer: each item's 納品台帳 spellings (display_name, split
 * on "|"), else its master name, without repeats, letters and digits first, then 五十音.
 *
 * The 受注台帳 and 納品台帳 forms both use this, so an order and its deliveries get the very
 * same 品名: 受注残 matches them character for character.
 */
export function customerItemOptions(items: Item[], customerId: number): ItemOption[] {
  const seen = new Set<string>();
  const options: ItemOption[] = [];
  for (const item of items) {
    if (item.customer_id !== customerId) continue;
    const variants = (item.display_name || "")
      .split("|")
      .map((part) => part.trim())
      .filter(Boolean);
    const names = variants.length > 0 ? variants : [item.name];
    for (const name of names) {
      if (seen.has(name)) continue;
      seen.add(name);
      options.push({ name, item, unitPrice: spellingPrice(item, name) });
    }
  }
  options.sort((a, b) => compareItemNames(a.name, b.name));
  return options;
}

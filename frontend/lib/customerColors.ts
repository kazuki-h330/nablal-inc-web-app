const CUSTOMER_COLORS = [
  "#b85c3e",
  "#6f8fb0",
  "#7fa36f",
  "#d4a94e",
  "#9a6b5a",
  "#8a7fb0",
  "#c98a5e",
  "#6f7f8a",
];

const MAJOR_CUSTOMER_COLORS: Array<[RegExp, string]> = [
  [/原田特殊鋼/, "#c0392b"],
  [/ギヤテック/, "#2f6f9f"],
  [/葵/, "#4f8a5b"],
];

export function customerColor(name: string, index: number): string {
  for (const [pattern, color] of MAJOR_CUSTOMER_COLORS) {
    if (pattern.test(name)) return color;
  }
  return CUSTOMER_COLORS[index % CUSTOMER_COLORS.length];
}

export const TREND_COLORS: Record<string, string> = {
  giyatech: "#2f6f9f",
  seico_harada: "#c0392b",
  tomson: "#d4a94e",
  aino: "#9a6b5a",
};

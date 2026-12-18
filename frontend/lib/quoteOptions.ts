type OptionLike = { value: string };

// Imported (legacy) quotes spell some choices with half-width symbols
// ("<800", "高付加+MC") while the forms use full-width ones ("＜800", "高付加＋MC").
function canonical(value: string): string {
  return value.replace(/＜/g, "<").replace(/＞/g, ">").replace(/＋/g, "+").trim();
}

/**
 * The form option a saved value stands for: an exact match, else the option that
 * differs only in half/full-width symbols, else the saved value unchanged
 * (shown through {@link withCurrentOption}). Empty values give the fallback.
 */
export function matchOption(
  options: readonly OptionLike[],
  value: string | null | undefined,
  fallback: string,
): string {
  const raw = (value ?? "").trim();
  if (!raw) return fallback;
  if (options.some((option) => option.value === raw)) return raw;
  const key = canonical(raw);
  return options.find((option) => canonical(option.value) === key)?.value ?? raw;
}

/** The options plus the current value when it is not one of them, so a select never shows blank. */
export function withCurrentOption<T extends OptionLike>(
  options: readonly T[],
  value: string,
  extra: Omit<T, "value">,
): readonly T[] {
  if (!value || options.some((option) => option.value === value)) return options;
  return [...options, { ...extra, value } as T];
}

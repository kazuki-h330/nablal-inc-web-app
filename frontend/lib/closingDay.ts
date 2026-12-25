// Customer 締日 (closing day): which month a 納品 is booked to.
// Same rule as backend/app/closing_day.py: after the closing day it is next month's sales;
// blank, 末日 and any day from the 28th on mean month end.

/** The closing day as 1-27, or null for month end. */
export function closingDayNumber(value: string | null | undefined): number | null {
  const match = String(value ?? "").match(/\d+/);
  if (!match) return null;
  const day = Number(match[0]);
  return day >= 1 && day < 28 ? day : null;
}

/** "20日" or "末日". */
export function closingDayLabel(value: string | null | undefined): string {
  const day = closingDayNumber(value);
  return day === null ? "末日" : `${day}日`;
}

/** The 売上月 (YYYY-MM) a 納品 on `date` (YYYY-MM-DD) counts toward; null without a date. */
export function salesMonthFor(date: string, closingDay: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  let year = Number(match[1]);
  let month = Number(match[2]);
  const day = closingDayNumber(closingDay);
  if (day !== null && Number(match[3]) > day) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** "2027-01" as "2027年1月". */
export function salesMonthLabel(value: string): string {
  const [year, month] = value.split("-");
  return `${year}年${Number(month)}月`;
}

"""Customer 締日 (closing day): which month a 納品 is booked to.

A customer that closes on the 20th is billed for the 21st of one month through the 20th of the
next, so a 納品 on 12/23 is January's sales. Blank, 末日 and any day from the 28th on mean month
end, as on the invoice screen (invoices.billing_period).
"""

import re
from datetime import date

MONTH_END_WORDS = {"末", "末日", "月末"}


def closing_day_number(value: object) -> int | None:
    """The closing day as 1-27, or None for month end."""
    match = re.search(r"\d+", str(value or ""))
    if not match:
        return None
    day = int(match.group())
    return day if 1 <= day < 28 else None


def sales_month_for(completion: date, closing_day: object) -> str:
    """The 売上月 (YYYY-MM) a 納品 on `completion` counts toward."""
    day = closing_day_number(closing_day)
    year, month = completion.year, completion.month
    if day is not None and completion.day > day:
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return f"{year:04d}-{month:02d}"


def normalize_closing_day(value: object) -> str | None:
    """What the customer form may save: None (未設定 = 末日), "1"-"31", or 末日 as "31"."""
    text = str(value or "").strip()
    if not text:
        return None
    if text in MONTH_END_WORDS:
        return "31"
    match = re.fullmatch(r"(\d{1,2})日?", text)
    if match and 1 <= int(match.group(1)) <= 31:
        return str(int(match.group(1)))
    raise ValueError("締日は1〜31の数字か「末日」で入力してください。")

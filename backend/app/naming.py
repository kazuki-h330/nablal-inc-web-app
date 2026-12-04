"""Shared display-name helpers for customers."""

import re
import unicodedata

_CORPORATE_AFFIXES = (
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
)


def short_customer_name(name: str | None) -> str:
    """Return a readable customer name without corporate suffixes."""
    value = (name or "").strip()
    if not value:
        return ""
    changed = True
    while changed:
        changed = False
        for affix in _CORPORATE_AFFIXES:
            if value.startswith(affix) and len(value) > len(affix):
                value = value[len(affix) :].strip()
                changed = True
            if value.endswith(affix) and len(value) > len(affix):
                value = value[: -len(affix)].strip()
                changed = True
    value = re.sub(r"\s+", " ", value)
    return value or (name or "").strip()


def customer_display_name(customer) -> str:
    """Prefer the explicit short name; otherwise derive it from the official name."""
    explicit = (getattr(customer, "display_name", None) or "").strip()
    if explicit:
        return explicit
    return short_customer_name(getattr(customer, "name", None))


def norm_name(value) -> str:
    if value is None:
        return ""
    return unicodedata.normalize("NFKC", str(value)).strip()


def customer_name_keys(customer) -> set[str]:
    """All spellings used by sales rows for this customer (full, short, variants)."""
    keys: set[str] = set()
    raw_values = [
        getattr(customer, "name", None),
        getattr(customer, "display_name", None),
    ]
    raw_values.extend(str(getattr(customer, "name_variants", None) or "").split("|"))
    for value in raw_values:
        key = norm_name(value)
        if key:
            keys.add(key)
    for key in list(keys):
        short = norm_name(short_customer_name(key))
        if short:
            keys.add(short)
    return {key for key in keys if key}

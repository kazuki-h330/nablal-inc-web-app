"""Extract customer order numbers from the free-text sales memo."""

import re

_LEADING_TOKEN = re.compile(r"^([A-Za-z0-9][A-Za-z0-9,._&-]*)")

_MATERIAL_PREFIXES = re.compile(
    r"^(SS|SUS|SCM|SC|SKD|SKH|SKS|FC|FCD|ADC|AC|BC|A[0-9]|C[0-9]|S[0-9]|"
    r"STKM|SPCC|SPHC|SGP|HT|NAK)"
)


def split_customer_order_no(value: str | None) -> tuple[str | None, str | None]:
    """Return (customer_order_no, memo).

    The client's DATABASE notes usually start with the customer's order number
    (e.g. IM921-32, G340-1A, NPS6H01).  Only a leading alphanumeric token is
    treated as an order number, so Japanese memos and dates are left alone.
    """
    text = (value or "").strip()
    if not text:
        return None, None

    match = _LEADING_TOKEN.match(text)
    if not match:
        return None, text

    token = match.group(1).rstrip(",.")
    if not re.search(r"\d", token):
        return None, text

    if _MATERIAL_PREFIXES.match(token):
        return None, text

    if not re.search(r"[A-Za-z]", token):
        if len(token) < 4:
            return None, text
        if re.fullmatch(r"(19|20)\d{2}", token):
            return None, text
        if "," in token:
            return None, text

    memo = text[match.end() :].lstrip(" ,、，.　")
    return token, memo or None

"""Per-step 単価 for a 品名マスタ entry that holds several 納品台帳 spellings.

One entry stands for one gear. Its display_name lists the spelling the 納品台帳 uses for each
工程, e.g. "近鉄_H2N2978_L1|近鉄_H2N2978_L2", and each 工程 has its own price, as in the
client's 鉄道ギヤ一覧 (L1 35,000 / L2 20,000). A step's 単価 is:

1. the price set for it in 品名マスタ (items.step_prices, JSON {spelling: price}),
2. else the latest 納品台帳 price for that customer and spelling,
3. else the entry's 標準単価.

Nothing is written on read: until someone saves a step price, it follows the 納品台帳.
"""

from __future__ import annotations

import json
from datetime import date
from typing import Iterable

from sqlalchemy.orm import Session

from .models import Item, SalesRecord
from .naming import customer_display_name, customer_name_keys, norm_name


def item_spellings(item: Item) -> list[str]:
    """The entry's 納品台帳 spellings (display_name split on "|"), else its master name."""
    names: list[str] = []
    for part in (item.display_name or "").split("|"):
        name = part.strip()
        if name and name not in names:
            names.append(name)
    return names or [item.name]


def stored_step_prices(item: Item) -> dict[str, int]:
    try:
        data = json.loads(item.step_prices or "{}")
    except (TypeError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    prices: dict[str, int] = {}
    for name, value in data.items():
        try:
            prices[str(name)] = max(0, int(value))
        except (TypeError, ValueError):
            continue
    return prices


def clean_step_prices(item: Item, prices: dict[str, int] | None) -> str | None:
    """JSON for items.step_prices: only the entry's current spellings, and only if it has 2+."""
    spellings = item_spellings(item)
    if len(spellings) < 2 or not prices:
        return None
    kept = {name: max(0, int(prices[name])) for name in spellings if prices.get(name) is not None}
    return json.dumps(kept, ensure_ascii=False) if kept else None


def _customer_matcher(item: Item):
    customer = item.customer
    if customer is None:
        return lambda code, name: True
    names = customer_name_keys(customer) | {
        norm_name(value) for value in (customer.name, customer_display_name(customer)) if value
    }
    customer_code = customer.code

    def matches(code: str | None, name: str | None) -> bool:
        if customer_code and code == customer_code:
            return True
        return norm_name(name) in names

    return matches


def attach_steps(db: Session, items: Iterable[Item]) -> None:
    """Give each entry with 2+ spellings its step list (Item.steps), in one 納品台帳 query."""
    multi: list[tuple[Item, list[str]]] = []
    for item in items:
        spellings = item_spellings(item)
        if len(spellings) >= 2:
            multi.append((item, spellings))
        else:
            item.__dict__["_steps"] = []
    if not multi:
        return

    names = {name for _, spellings in multi for name in spellings}
    rows_by_name: dict[str, list] = {}
    rows = (
        db.query(
            SalesRecord.customer_code,
            SalesRecord.customer_name,
            SalesRecord.item_name,
            SalesRecord.unit_price,
            SalesRecord.completion_date,
            SalesRecord.id,
        )
        .filter(SalesRecord.item_name.in_(names), SalesRecord.unit_price > 0)
        .all()
    )
    for row in rows:
        rows_by_name.setdefault(row.item_name, []).append(row)

    for item, spellings in multi:
        stored = stored_step_prices(item)
        matches = _customer_matcher(item)
        steps = []
        for name in spellings:
            if name in stored:
                steps.append({"name": name, "unit_price": stored[name], "source": "set", "sales_date": None})
                continue
            candidates = [
                row for row in rows_by_name.get(name, []) if matches(row.customer_code, row.customer_name)
            ]
            if candidates:
                latest = max(candidates, key=lambda row: (row.completion_date or date.min, row.id))
                steps.append(
                    {
                        "name": name,
                        "unit_price": int(latest.unit_price),
                        "source": "sales",
                        "sales_date": latest.completion_date,
                    }
                )
            else:
                steps.append(
                    {"name": name, "unit_price": item.unit_price or 0, "source": "item", "sales_date": None}
                )
        item.__dict__["_steps"] = steps

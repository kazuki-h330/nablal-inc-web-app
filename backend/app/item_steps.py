"""Per-step 単価 for a 品名マスタ entry that holds several 納品台帳 spellings.

One entry stands for one gear. Its display_name lists the spelling the 納品台帳 uses for each
工程, e.g. "近鉄_H2N2978_L1|近鉄_H2N2978_L2", and each 工程 has its own price, as in the
client's 鉄道ギヤ一覧 (L1 35,000 / L2 20,000). A step's 単価 is:

1. the price set for it in 品名マスタ (items.step_prices, JSON {spelling: price}),
2. else the latest 納品台帳 price for that customer and spelling,
3. else the entry's 標準単価.

Nothing is written on read: until someone saves a step price, it follows the 納品台帳.

The spellings themselves can be edited in 品名マスタ (client request 2026-12-26: they were
typed in by hand for years and are mixed). Renaming one can also rename the customer's
受注台帳/納品台帳 rows that use it, so 受注残 (exact name match) keeps working. A first-time
「…_L3」 registered from a ledger or a quote joins the entry that already has its L1/L2.
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import date
from typing import Iterable

from sqlalchemy import func
from sqlalchemy.orm import Session

from .models import Customer, Item, Order, OrderLine, SalesRecord
from .naming import customer_display_name, customer_name_keys, norm_name
from .order_progress import _customer_rows, recount_item

# 「…_L2」, 「… L2」: the 工程 suffix of a spelling (a separator is required, so 「COIL1」 is not).
_STEP_SUFFIX = re.compile(r"^(.*?\S)[\s_]+L(\d+)$", re.IGNORECASE)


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


# ---------------------------------------------------------------- a new 工程 joins its gear


def step_base(name: str | None) -> str | None:
    """「近鉄_H2N2978」 for 「近鉄_H2N2978_L3」; None when the name has no 工程 suffix."""
    match = _STEP_SUFFIX.match(unicodedata.normalize("NFKC", name or "").strip())
    return match.group(1) if match else None


def _group_key(value: str | None) -> str:
    # Spaces and 「_」 are used both ways in the old spellings (「NMG519 N87」/「NMG519_N87」).
    return re.sub(r"[\s_]", "", unicodedata.normalize("NFKC", value or "")).lower()


def find_spelling_owner(db: Session, customer_id: int, name: str) -> Item | None:
    """The customer's entry that already lists this exact spelling, if any."""
    for item in db.query(Item).filter(Item.customer_id == customer_id).all():
        if name in item_spellings(item):
            return item
    return None


def find_step_group(db: Session, customer_id: int | None, name: str) -> Item | None:
    """The customer's entry a new 「…_L3」 belongs to: one whose name is 「…」, or whose
    spellings are other 工程 of 「…」. Prefers an entry that already has 工程, then the most used."""
    base = step_base(name)
    if not customer_id or not base:
        return None
    key = _group_key(base)
    candidates = []
    for item in db.query(Item).filter(Item.customer_id == customer_id).all():
        bases = {_group_key(step_base(spelling)) for spelling in item_spellings(item) if step_base(spelling)}
        if key in bases or _group_key(item.name) == key:
            candidates.append(item)
    if not candidates:
        return None
    return max(
        candidates,
        key=lambda item: (len(item_spellings(item)) >= 2, item.order_count or 0, -item.id),
    )


def add_spelling(item: Item, name: str, price: int | None) -> None:
    """Add a 工程 spelling to an entry, with its own 単価 when one was given."""
    spellings = item_spellings(item)
    if name not in spellings:
        spellings.append(name)
    item.display_name = "|".join(spellings)
    prices = stored_step_prices(item)
    if price:
        prices[name] = max(0, int(price))
    item.step_prices = clean_step_prices(item, prices)


# ---------------------------------------------------------------- renaming a spelling


def _order_ids_using(db: Session, customer: Customer | None, name: str) -> set[int]:
    lines = db.query(OrderLine.order_id).join(Order, Order.id == OrderLine.order_id).filter(
        OrderLine.description == name
    )
    projects = db.query(Order.id).filter(Order.project_name == name)
    if customer is not None:
        lines = lines.filter(Order.customer_id == customer.id)
        projects = projects.filter(Order.customer_id == customer.id)
    return {row[0] for row in lines.all()} | {row[0] for row in projects.all()}


def spelling_usage(db: Session, item: Item) -> list[dict]:
    """How many 納品台帳 rows and 受注 use each spelling (for the 品名マスタ edit screen)."""
    customer = item.customer
    usage = []
    for name in item_spellings(item):
        sales = db.query(func.count(SalesRecord.id)).filter(SalesRecord.item_name == name)
        if customer is not None:
            sales = sales.filter(_customer_rows(customer))
        usage.append(
            {"name": name, "sales": sales.scalar() or 0, "orders": len(_order_ids_using(db, customer, name))}
        )
    return usage


def rename_spelling_rows(
    db: Session, customer: Customer, renames: list[tuple[str, str]]
) -> list[tuple[int, int]]:
    """Rename the customer's 納品台帳 rows and 受注 (明細の品名・案件名) from old spellings to
    new ones, then recount 受注残. Invoices keep their own text. Every row is picked before any
    is renamed, so a shift (L1→L2 with L2→L3) or a swap moves each row once.
    Returns (rows, orders) per rename."""
    picked = []
    for old, new in renames:
        records = (
            db.query(SalesRecord)
            .filter(_customer_rows(customer), SalesRecord.item_name == old)
            .all()
        )
        order_ids = _order_ids_using(db, customer, old)
        lines: list[OrderLine] = []
        orders: list[Order] = []
        if order_ids:
            lines = (
                db.query(OrderLine)
                .filter(OrderLine.order_id.in_(order_ids), OrderLine.description == old)
                .all()
            )
            orders = db.query(Order).filter(Order.id.in_(order_ids), Order.project_name == old).all()
        picked.append((new, records, lines, orders, len(order_ids)))
    for new, records, lines, orders, _count in picked:
        for record in records:
            record.item_name = new
        for line in lines:
            line.description = new
        for order in orders:
            order.project_name = new
    for new in dict.fromkeys(new for _old, new in renames):
        recount_item(db, customer.id, new)
    return [(len(records), count) for _new, records, _lines, _orders, count in picked]

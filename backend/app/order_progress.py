"""Keep each order line's 納品済 count in step with the 納品台帳.

The 納品台帳 is the record of what was delivered. A row there that is not tied to a 納品
record counts against the orders for the same customer and 品名, oldest order first, so
one row can finish an older order and start the next one (rule approved by the client on
2026-12-22). Before this, a row typed into the 納品台帳 only counted when its 数量 equalled
the whole remaining 残, so monthly part-deliveries never lowered an order's 残.

The counts are worked out again from scratch for the affected 品名 after every change, so
editing or deleting a row needs no bookkeeping:

- A 納品 record (DeliveryLine) counts for the order line it was entered against. The
  「完了処理」 delivery written when an order is set to 完了 is not a delivery: it is left out.
- A row counts only for orders taken on or before its date (完了日, else the 1st of 売上月).
  A row with neither (old memo rows like 「…残」) cannot be placed and counts for none.
- A completed order keeps its counts and status, but still takes the rows dated up to its
  「完了処理」, so rows delivered while it ran do not spill into the next order. One with no
  「完了処理」 (imported as 完了, or completed by its deliveries) takes rows up to its quantity.
- Cancelled orders take nothing.
- Until a 品名 has such a row (typed in or imported, not written by a 納品 record), its lines
  keep the count they have: the 受注残 import's 納品数 plus later 納品 records. Callers force
  a recount when a change removes or ties up the last such row.
"""

from collections import defaultdict
from datetime import date

from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from .models import Customer, Delivery, Order, OrderLine, SalesRecord
from .naming import customer_display_name, customer_name_keys, norm_name

COMPLETION_NOTE = "完了処理"
OPEN_STATUSES = ("open", "in_progress")
COUNTED_STATUSES = ("open", "in_progress", "completed")


def row_date(record: SalesRecord) -> date | None:
    """The day a 納品台帳 row was delivered: its 完了日, else the 1st of its 売上月."""
    if record.completion_date:
        return record.completion_date
    if record.sales_month:
        try:
            year, month = (int(part) for part in record.sales_month.split("-")[:2])
            return date(year, month, 1)
        except ValueError:
            return None
    return None


def set_order_status(order: Order) -> None:
    if not order.lines:
        return
    if all(line.delivered_quantity >= line.quantity for line in order.lines):
        order.status = "completed"
    elif any(line.delivered_quantity > 0 for line in order.lines):
        order.status = "in_progress"
    else:
        order.status = "open"


def find_customer(db: Session, name: str | None) -> Customer | None:
    """The customer a 納品台帳 name means: its full or short name, or any spelling the 納品台帳
    uses for it (the form sends the short name, which is often derived, not stored)."""
    if not name or not name.strip():
        return None
    exact = (
        db.query(Customer)
        .filter(or_(Customer.name == name, Customer.display_name == name))
        .first()
    )
    if exact is not None:
        return exact
    key = norm_name(name)
    return next(
        (customer for customer in db.query(Customer).order_by(Customer.id) if key in customer_name_keys(customer)),
        None,
    )


def customer_for_record(db: Session, record: SalesRecord) -> Customer | None:
    """The customer a 納品台帳 row belongs to (by code, else by name)."""
    if record.customer_code:
        customer = db.query(Customer).filter(Customer.code == record.customer_code).first()
        if customer:
            return customer
    return find_customer(db, record.customer_name)


def _customer_rows(customer: Customer):
    # Every spelling the 納品台帳 uses for the customer, as its own customer filter does.
    names = customer_name_keys(customer) | {
        name for name in (customer.name, customer_display_name(customer)) if name
    }
    conditions = [SalesRecord.customer_name.in_(names)]
    if customer.code:
        conditions.append(SalesRecord.customer_code == customer.code)
    return or_(*conditions)


def recount_item(db: Session, customer_id: int | None, item_name: str | None, force: bool = False) -> None:
    """Recount 納品済 on every open order line of one customer and 品名."""
    if not customer_id or not item_name:
        return
    customer = db.get(Customer, customer_id)
    if customer is None:
        return
    db.flush()
    # populate_existing: orders already loaded in this request may hold delivery lists from
    # before a 納品 was added or deleted (by order_id, not through the relationship).
    orders = (
        db.query(Order)
        .options(
            selectinload(Order.lines).selectinload(OrderLine.item),
            selectinload(Order.deliveries).selectinload(Delivery.lines),
        )
        .filter(Order.customer_id == customer_id, Order.status.in_(COUNTED_STATUSES))
        .execution_options(populate_existing=True)
        .all()
    )
    pairs = sorted(
        ((order, line) for order in orders for line in order.lines if line.item_name == item_name),
        key=lambda pair: (pair[0].order_date or date.min, pair[0].id, pair[1].id),
    )
    if not any(order.status in OPEN_STATUSES for order, _ in pairs):
        return
    unlinked: list[tuple[date, SalesRecord]] = []
    for record in (
        db.query(SalesRecord)
        .filter(
            _customer_rows(customer),
            SalesRecord.item_name == item_name,
            SalesRecord.delivery_line_id.is_(None),
            SalesRecord.quantity > 0,
        )
        .all()
    ):
        day = row_date(record)
        if day is not None:
            unlinked.append((day, record))
    if not unlinked and not force:
        return
    unlinked.sort(key=lambda pair: (pair[0], pair[1].id))

    recorded: dict[int, int] = defaultdict(int)
    completed_on: dict[int, date] = {}
    for order in orders:
        for delivery in order.deliveries:
            if delivery.notes == COMPLETION_NOTE:
                if order.id not in completed_on or delivery.delivery_date > completed_on[order.id]:
                    completed_on[order.id] = delivery.delivery_date
                continue
            for delivery_line in delivery.lines:
                recorded[delivery_line.order_line_id] += delivery_line.quantity
    room = {line.id: max(0, line.quantity - recorded[line.id]) for _, line in pairs}

    taken: dict[int, int] = defaultdict(int)
    for day, record in unlinked:
        left = record.quantity
        for order, line in pairs:
            if left <= 0:
                break
            if order.order_date and day < order.order_date:
                continue
            if order.status == "completed" and order.id in completed_on and day > completed_on[order.id]:
                continue
            share = min(left, room[line.id] - taken[line.id])
            if share > 0:
                taken[line.id] += share
                left -= share

    touched: dict[int, Order] = {}
    for order, line in pairs:
        if order.status not in OPEN_STATUSES:
            continue
        line.delivered_quantity = min(line.quantity, recorded[line.id] + taken[line.id])
        touched[order.id] = order
    for order in touched.values():
        set_order_status(order)


def recount_order(db: Session, order: Order, force: bool = False) -> None:
    for name in {line.item_name for line in order.lines if line.item_name}:
        recount_item(db, order.customer_id, name, force=force)


def recount_all(db: Session) -> None:
    """Recount every open order (after an import, and once when this rule went live)."""
    db.flush()
    groups = {
        (order.customer_id, line.item_name)
        for order in db.query(Order)
        .options(selectinload(Order.lines).selectinload(OrderLine.item))
        .filter(Order.status.in_(OPEN_STATUSES))
        for line in order.lines
        if line.item_name
    }
    for customer_id, item_name in sorted(groups, key=lambda group: (group[0], group[1])):
        recount_item(db, customer_id, item_name)

"""Transfer (転記) of an accepted quote to the 受注台帳 or the 納品台帳 (client request 2026-12-26).

Setting a quote's 判定 to 受注 or 特急受注 no longer writes a 受注 by itself. The 見積 screen asks
where it goes (受注台帳へ転記 / 納品台帳へ転記 / 転記しない) and opens that form filled in from the
quote, and the row saved there keeps the quote's id (Order.quote_id, SalesRecord.quote_id). So the
ledgers hold no duplicates:

- A quote is transferred once, to one 受注 or one 納品台帳 row (check_transferable).
- A 受注 or 納品 entered by hand is checked against the customer's accepted quotes for the same
  品名 that are not transferred yet (open_quotes); the form offers to transfer one instead.
- A transfer is checked against the rows of that customer and 品名 entered by hand (existing_rows);
  the form offers to tie the quote to one of them (link) instead of adding another.
- Changing the 判定 back asks before the transferred row is removed (undo_transfer). A row the
  quote was only tied to is kept: undoing just unties it.
"""

from datetime import date, datetime, timezone
import unicodedata

from fastapi import HTTPException
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, selectinload

from .models import Customer, Delivery, Order, OrderLine, Quote, QuoteLine, SalesRecord
from .order_progress import OPEN_STATUSES, _customer_rows, customer_for_record, recount_item, row_date

ACCEPTED_JUDGMENTS = ("受注", "特急受注")
ROW_LIMIT = 10


def name_key(value) -> str:
    """A 品名 for comparing: full-width/half-width, spaces and letter case ignored."""
    return "".join(unicodedata.normalize("NFKC", str(value or "")).split()).lower()


def quote_name_keys(quote: Quote) -> set[str]:
    """Every spelling the quote's 品名 can have: its 案件名, its lines, and the 品名マスタ
    spellings (name and 納品台帳 display_name variants) of an item a line points to."""
    names = [quote.project_name]
    for line in quote.lines:
        names.append(line.item_name)
        if line.item is not None:
            names.append(line.item.name)
            names.extend((line.item.display_name or "").split("|"))
    return {key for key in (name_key(name) for name in names) if key}


def transferred_row(db: Session, quote_id: int) -> Order | SalesRecord | None:
    order = db.query(Order).filter(Order.quote_id == quote_id).first()
    if order is not None:
        return order
    return db.query(SalesRecord).filter(SalesRecord.quote_id == quote_id).first()


def describe_row(row: Order | SalesRecord) -> str:
    if isinstance(row, Order):
        return f"受注台帳 {row.order_no}"
    day = row.completion_date.strftime("%Y/%m/%d") if row.completion_date else row.sales_month or ""
    return f"納品台帳 {day} {row.item_name or ''}".strip()


def check_transferable(db: Session, quote_id: int) -> Quote:
    quote = db.get(Quote, quote_id)
    if quote is None:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    row = transferred_row(db, quote.id)
    if row is not None:
        raise HTTPException(
            status_code=409,
            detail=f"見積 {quote.quote_no} はすでに転記されています（{describe_row(row)}）。",
        )
    return quote


def mark_transferred(quote: Quote, linked: bool) -> None:
    quote.transfer_declined_at = None
    quote.transfer_linked_at = datetime.now(timezone.utc) if linked else None


def open_quotes(db: Session, customer_id: int, item_name: str) -> list[Quote]:
    """Accepted quotes of this customer and 品名 that are not transferred yet.

    Imported (legacy) quotes are left out: they were never transferred, and asking about them on
    every repeat order would only get in the way. So are quotes marked 「転記しない」.
    """
    key = name_key(item_name)
    if not customer_id or not key:
        return []
    ordered = select(Order.quote_id).where(Order.quote_id.is_not(None))
    delivered = select(SalesRecord.quote_id).where(SalesRecord.quote_id.is_not(None))
    candidates = (
        db.query(Quote)
        .options(selectinload(Quote.lines).selectinload(QuoteLine.item))
        .filter(
            Quote.customer_id == customer_id,
            Quote.judgment.in_(ACCEPTED_JUDGMENTS),
            Quote.source != "legacy",
            Quote.transfer_declined_at.is_(None),
            Quote.id.not_in(ordered),
            Quote.id.not_in(delivered),
        )
        .order_by(Quote.quote_date.desc(), Quote.id.desc())
        .all()
    )
    return [quote for quote in candidates if key in quote_name_keys(quote)]


def existing_rows(db: Session, quote: Quote, target: str, customer_id: int, item_name: str) -> list[dict]:
    """Rows of this customer and 品名 in the target ledger that no quote is tied to.

    受注台帳: open orders. 納品台帳: rows dated on or after the quote date (older ones are earlier
    deliveries of a repeat item, not this quote's).
    """
    key = name_key(item_name)
    if not customer_id or not key:
        return []
    rows: list[dict] = []
    if target == "order":
        orders = (
            db.query(Order)
            .options(selectinload(Order.lines).selectinload(OrderLine.item))
            .filter(
                Order.customer_id == customer_id,
                Order.quote_id.is_(None),
                Order.status.in_(OPEN_STATUSES),
            )
            .order_by(Order.order_date.desc(), Order.id.desc())
            .all()
        )
        for order in orders:
            lines = [line for line in order.lines if name_key(line.item_name) == key]
            if not lines:
                continue
            rows.append(
                {
                    "kind": "order",
                    "id": order.id,
                    "label": f"{order.order_no} {order.project_name or lines[0].item_name}",
                    "day": order.order_date,
                    "quantity": sum(line.quantity for line in lines),
                    "amount": order.total_amount,
                }
            )
            if len(rows) >= ROW_LIMIT:
                break
        return rows

    customer = db.get(Customer, customer_id)
    if customer is None:
        return []
    since: date = quote.quote_date
    records = (
        db.query(SalesRecord)
        .filter(
            _customer_rows(customer),
            SalesRecord.quote_id.is_(None),
            or_(
                SalesRecord.completion_date >= since,
                and_(
                    SalesRecord.completion_date.is_(None),
                    SalesRecord.sales_month >= since.strftime("%Y-%m"),
                ),
            ),
        )
        .all()
    )
    matches = [record for record in records if name_key(record.item_name) == key]
    matches.sort(key=lambda record: (row_date(record) or date.min, record.id), reverse=True)
    for record in matches[:ROW_LIMIT]:
        rows.append(
            {
                "kind": "sales",
                "id": record.id,
                "label": record.item_name or "",
                "day": row_date(record),
                "quantity": record.quantity,
                "amount": record.total,
            }
        )
    return rows


def link_row(db: Session, quote: Quote, target: str, row_id: int) -> Order | SalesRecord:
    """Tie the quote to a row entered by hand, instead of adding another."""
    check_transferable(db, quote.id)
    row: Order | SalesRecord | None
    if target == "order":
        row = db.get(Order, row_id)
        if row is None:
            raise HTTPException(status_code=404, detail="受注が見つかりません。")
    elif target == "sales":
        row = db.get(SalesRecord, row_id)
        if row is None:
            raise HTTPException(status_code=404, detail="納品台帳の行が見つかりません。")
    else:
        raise HTTPException(status_code=400, detail="転記先が正しくありません。")
    if row.quote_id is not None:
        raise HTTPException(status_code=409, detail="この行はすでに別の見積に紐づいています。")
    row.quote_id = quote.id
    mark_transferred(quote, linked=True)
    return row


def undo_transfer(db: Session, quote: Quote) -> str:
    """Remove the row the quote was transferred to; returns what was done, for the screen.

    A 受注 with 納品 records is set to 取消 instead of deleted, as before. A 納品台帳 row already
    on an invoice is kept. A row the quote was only tied to (link_row) is kept and untied.
    """
    row = transferred_row(db, quote.id)
    if row is None:
        raise HTTPException(status_code=404, detail="この見積から転記した行はありません。")
    linked = quote.transfer_linked_at is not None
    quote.transfer_linked_at = None
    if linked:
        row.quote_id = None
        return f"見積と{describe_row(row)} の紐づけを解除しました（行はそのまま残っています）。"

    if isinstance(row, Order):
        groups = {(row.customer_id, line.item_name) for line in row.lines if line.item_name}
        if db.query(Delivery).filter(Delivery.order_id == row.id).first() is not None:
            row.status = "cancelled"
            message = f"受注 {row.order_no} は納品記録があるため削除せず、状態を「取消」にしました。"
        else:
            db.delete(row)
            message = f"受注 {row.order_no} を削除しました。"
        db.flush()
        # The 納品台帳 rows that counted for it now count for the next order.
        for customer_id, item_name in groups:
            recount_item(db, customer_id, item_name)
        return message

    if row.is_invoiced:
        raise HTTPException(
            status_code=400,
            detail="転記した納品台帳の行は請求済みのため取り消せません。納品台帳で確認してください。",
        )
    if row.delivery_line_id is not None:
        # Written by a 納品 record: it belongs to that record, so only the tie is removed.
        row.quote_id = None
        return f"見積と{describe_row(row)} の紐づけを解除しました（納品記録の行のため残しています）。"
    label = describe_row(row)
    customer = customer_for_record(db, row)
    item_name = row.item_name
    db.delete(row)
    if customer is not None:
        # It counted against the customer's orders for this 品名: recount without it.
        recount_item(db, customer.id, item_name, force=True)
    return f"{label} を削除しました。"

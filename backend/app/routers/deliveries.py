from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..closing_day import sales_month_for
from ..database import get_db
from ..models import Customer, Delivery, DeliveryLine, Order, OrderLine, SalesRecord, User
from ..naming import customer_display_name
from ..operation_log import log_operation
from ..order_progress import recount_order
from ..schemas import DeliveryCreate, DeliveryRead

router = APIRouter(
    prefix="/deliveries",
    tags=["deliveries"],
    dependencies=[Depends(get_current_user)],
)


def next_delivery_no(db: Session, delivery_date) -> str:
    prefix = f"D-{delivery_date.strftime('%Y%m%d')}-"
    last = (
        db.query(Delivery)
        .filter(Delivery.delivery_no.like(f"{prefix}%"))
        .order_by(Delivery.delivery_no.desc())
        .first()
    )
    sequence = int(last.delivery_no.rsplit("-", 1)[-1]) + 1 if last else 1
    return f"{prefix}{sequence:03d}"


def update_order_status(order: Order) -> None:
    if not order.lines:
        return
    if all(line.delivered_quantity >= line.quantity for line in order.lines):
        order.status = "completed"
    elif any(line.delivered_quantity > 0 for line in order.lines):
        order.status = "in_progress"
    else:
        order.status = "open"


def sales_date_distance(record: SalesRecord, delivery_date) -> int:
    if record.completion_date:
        return abs((record.completion_date - delivery_date).days)
    if record.sales_month:
        year, month = (int(part) for part in record.sales_month.split("-"))
        return abs(
            (delivery_date.year * 12 + delivery_date.month)
            - (year * 12 + month)
        ) * 30
    return 10**6


def find_existing_sales(
    db: Session,
    order: Order,
    order_line: OrderLine,
    quantity: int,
    total: int,
    delivery_date,
) -> SalesRecord | None:
    customer_name = customer_display_name(order.customer) if order.customer else None
    full_name = order.customer.name if order.customer else None
    customer_filter = (
        or_(SalesRecord.customer_name == customer_name, SalesRecord.customer_name == full_name)
        if full_name and full_name != customer_name
        else SalesRecord.customer_name == customer_name
    )
    candidates = (
        db.query(SalesRecord)
        .filter(
            customer_filter,
            SalesRecord.item_name == order_line.item_name,
            SalesRecord.quantity == quantity,
            SalesRecord.total == total,
            SalesRecord.source_name != "納品連携",
            SalesRecord.delivery_line_id.is_(None),
        )
        .all()
    )
    candidates = [
        record
        for record in candidates
        if sales_date_distance(record, delivery_date) <= 60
    ]
    if not candidates:
        fallback = (
            db.query(SalesRecord)
            .filter(
                customer_filter,
                SalesRecord.item_name == order_line.item_name,
                SalesRecord.completion_date == delivery_date,
                SalesRecord.source_name != "納品連携",
                SalesRecord.delivery_line_id.is_(None),
            )
            .all()
        )
        if len(fallback) == 1:
            return fallback[0]
        return None
    return min(candidates, key=lambda record: sales_date_distance(record, delivery_date))


@router.get("", response_model=list[DeliveryRead])
def list_deliveries(q: str | None = None, db: Session = Depends(get_db)) -> list[Delivery]:
    query = db.query(Delivery)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Delivery.delivery_no.ilike(needle),
                Delivery.order.has(Order.order_no.ilike(needle)),
                Delivery.order.has(Order.customer.has(Customer.name.ilike(needle))),
            )
        )
    return query.order_by(Delivery.delivery_date.desc(), Delivery.id.desc()).all()


@router.post("", response_model=DeliveryRead, status_code=status.HTTP_201_CREATED)
def create_delivery(payload: DeliveryCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Delivery:
    order = db.get(Order, payload.order_id)
    if not order:
        raise HTTPException(status_code=404, detail="受注が見つかりません。")

    seen: set[int] = set()
    delivery_lines: list[DeliveryLine] = []
    line_pairs: list[tuple[DeliveryLine, OrderLine]] = []
    for item in payload.lines:
        if item.order_line_id in seen:
            raise HTTPException(status_code=400, detail="同じ明細が重複しています。")
        seen.add(item.order_line_id)

        order_line = db.get(OrderLine, item.order_line_id)
        if not order_line or order_line.order_id != order.id:
            raise HTTPException(status_code=400, detail="受注明細が見つかりません。")

        remaining = order_line.quantity - order_line.delivered_quantity
        if item.quantity > remaining:
            raise HTTPException(
                status_code=400,
                detail=f"「{order_line.item_name}」の残数量は {remaining} です。",
            )

        order_line.delivered_quantity += item.quantity
        delivery_line = DeliveryLine(order_line_id=order_line.id, quantity=item.quantity)
        delivery_lines.append(delivery_line)
        line_pairs.append((delivery_line, order_line))

    delivery = Delivery(
        delivery_no=next_delivery_no(db, payload.delivery_date),
        order_id=order.id,
        delivery_date=payload.delivery_date,
        notes=payload.notes,
        lines=delivery_lines,
    )
    db.add(delivery)
    db.flush()
    tied_existing = False
    # After the customer's 締日 a 納品 is next month's sales (closing_day.py).
    closing_day = order.customer.closing_day if order.customer else None
    sales_month = sales_month_for(payload.delivery_date, closing_day)
    for delivery_line, order_line in line_pairs:
        total = delivery_line.quantity * order_line.unit_price
        existing = find_existing_sales(
            db,
            order,
            order_line,
            delivery_line.quantity,
            total,
            payload.delivery_date,
        )
        if existing:
            existing.delivery_line_id = delivery_line.id
            tied_existing = True
            continue
        db.add(
            SalesRecord(
                source_name="納品連携",
                customer_code=order.customer.code if order.customer else None,
                customer_name=customer_display_name(order.customer) if order.customer else None,
                sales_month=sales_month,
                closing_day=closing_day,
                completion_date=payload.delivery_date,
                item_name=order_line.item_name,
                quantity=delivery_line.quantity,
                unit=order_line.item.unit if order_line.item else "個",
                unit_price=order_line.unit_price,
                total=total,
                process_type=payload.process_type or "加工",
                notes=f"納品連携 {delivery.delivery_no}",
                delivery_line_id=delivery_line.id,
            )
        )
    update_order_status(order)
    # A 納品台帳 row now tied to this 納品 counts through it instead of against the oldest order
    # (order_progress.py); force, in case it was the 品名's last untied row.
    recount_order(db, order, force=tied_existing)
    log_operation(db, user=current_user, action="create_delivery", target_type="delivery", target_id=delivery.id, target_label=delivery.delivery_no, request=request)
    db.commit()
    db.refresh(delivery)
    return delivery


@router.get("/{delivery_id}", response_model=DeliveryRead)
def get_delivery(delivery_id: int, db: Session = Depends(get_db)) -> Delivery:
    delivery = db.get(Delivery, delivery_id)
    if not delivery:
        raise HTTPException(status_code=404, detail="納品記録が見つかりません。")
    return delivery


@router.delete("/{delivery_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_delivery(delivery_id: int, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    delivery = db.get(Delivery, delivery_id)
    if not delivery:
        raise HTTPException(status_code=404, detail="納品記録が見つかりません。")

    order = delivery.order
    untied = False
    for line in delivery.lines:
        order_line = db.get(OrderLine, line.order_line_id)
        if order_line:
            order_line.delivered_quantity = max(0, order_line.delivered_quantity - line.quantity)
        linked_sales = (
            db.query(SalesRecord)
            .filter(SalesRecord.delivery_line_id == line.id)
            .all()
        )
        for sales in linked_sales:
            if sales.source_name == "納品連携":
                db.delete(sales)
            else:
                sales.delivery_line_id = None
                untied = True

    log_operation(db, user=current_user, action="delete_delivery", target_type="delivery", target_id=delivery.id, target_label=delivery.delivery_no, request=request)
    db.delete(delivery)
    update_order_status(order)
    # Untied 納品台帳 rows count against the oldest order again (order_progress.py).
    recount_order(db, order, force=untied)
    db.commit()


@router.delete("/{delivery_id}/lines/{line_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_delivery_line(
    delivery_id: int, line_id: int, db: Session = Depends(get_db)
) -> None:
    delivery = db.get(Delivery, delivery_id)
    if not delivery:
        raise HTTPException(status_code=404, detail="納品記録が見つかりません。")

    line = db.get(DeliveryLine, line_id)
    if not line or line.delivery_id != delivery.id:
        raise HTTPException(status_code=404, detail="納品明細が見つかりません。")

    order = delivery.order
    order_line = db.get(OrderLine, line.order_line_id)
    if order_line:
        order_line.delivered_quantity = max(0, order_line.delivered_quantity - line.quantity)

    linked_sales = (
        db.query(SalesRecord).filter(SalesRecord.delivery_line_id == line.id).all()
    )
    untied = False
    for sales in linked_sales:
        if sales.source_name == "納品連携":
            db.delete(sales)
        else:
            sales.delivery_line_id = None
            untied = True
    db.delete(line)
    db.flush()
    remaining_lines = (
        db.query(DeliveryLine).filter(DeliveryLine.delivery_id == delivery.id).count()
    )
    if remaining_lines == 0:
        db.delete(delivery)

    update_order_status(order)
    # Untied 納品台帳 rows count against the oldest order again (order_progress.py).
    recount_order(db, order, force=untied)
    db.commit()

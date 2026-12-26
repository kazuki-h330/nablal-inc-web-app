from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Customer, Delivery, DeliveryLine, Item, Order, OrderLine, User
from ..operation_log import log_operation
from ..order_progress import recount_item, recount_order
from ..quote_transfer import check_transferable, mark_transferred
from ..schemas import OrderCreate, OrderRead, OrderUpdate
from .deliveries import next_delivery_no

router = APIRouter(
    prefix="/orders",
    tags=["orders"],
    dependencies=[Depends(get_current_user)],
)


def next_order_no(db: Session) -> str:
    year = date.today().year
    prefix = f"ORD-{year}-"
    last = (
        db.query(Order)
        .filter(Order.order_no.like(f"{prefix}%"))
        .order_by(Order.order_no.desc())
        .first()
    )
    sequence = int(last.order_no.rsplit("-", 1)[-1]) + 1 if last else 1
    return f"{prefix}{sequence:04d}"


def validate_customer(db: Session, customer_id: int) -> Customer:
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    return customer


def build_lines(db: Session, lines_data: list) -> list[OrderLine]:
    lines: list[OrderLine] = []
    for line in lines_data:
        if isinstance(line, dict):
            item_id = line.get("item_id")
            description = line.get("description")
            quantity = line["quantity"]
            unit_price = line["unit_price"]
            delivered_quantity = line.get("delivered_quantity", 0)
        else:
            item_id = line.item_id
            description = line.description
            quantity = line.quantity
            unit_price = line.unit_price
            delivered_quantity = line.delivered_quantity

        if item_id:
            item = db.get(Item, item_id)
            if not item:
                raise HTTPException(status_code=404, detail=f"品名ID {item_id} が見つかりません。")
        elif not description:
            raise HTTPException(status_code=400, detail="品名または内容を入力してください。")

        lines.append(
            OrderLine(
                item_id=item_id,
                description=description,
                quantity=quantity,
                unit_price=unit_price,
                delivered_quantity=delivered_quantity,
            )
        )
    return lines


def complete_order(db: Session, order: Order) -> None:
    remaining = [
        (line, line.quantity - line.delivered_quantity)
        for line in order.lines
        if line.delivered_quantity < line.quantity
    ]
    if not remaining:
        return
    db.flush()
    delivery = Delivery(
        delivery_no=next_delivery_no(db, date.today()),
        order_id=order.id,
        delivery_date=date.today(),
        notes="完了処理",
        lines=[
            DeliveryLine(order_line_id=line.id, quantity=quantity)
            for line, quantity in remaining
        ],
    )
    db.add(delivery)
    for line, _ in remaining:
        line.delivered_quantity = line.quantity
    db.flush()


@router.get("", response_model=list[OrderRead])
def list_orders(
    q: str | None = None,
    status_filter: str | None = None,
    db: Session = Depends(get_db),
) -> list[Order]:
    query = db.query(Order)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Order.order_no.ilike(needle),
                Order.project_name.ilike(needle),
                Order.customer.has(Customer.name.ilike(needle)),
            )
        )
    if status_filter:
        query = query.filter(Order.status == status_filter)
    return query.order_by(Order.order_date.desc(), Order.id.desc()).all()


@router.post("", response_model=OrderRead, status_code=status.HTTP_201_CREATED)
def create_order(payload: OrderCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Order:
    validate_customer(db, payload.customer_id)
    # Transferred (転記) from a quote: once per quote (quote_transfer.py).
    quote = check_transferable(db, payload.quote_id) if payload.quote_id else None
    lines = build_lines(db, payload.lines)
    project_name = payload.project_name
    if not project_name:
        first = lines[0]
        project_name = first.item.name if first.item_id and first.item else first.description
    order = Order(
        order_no=next_order_no(db),
        quote_id=quote.id if quote else None,
        customer_id=payload.customer_id,
        project_name=project_name,
        order_date=payload.order_date,
        due_date=payload.due_date,
        status=payload.status,
        notes=payload.notes,
        start_month=payload.start_month,
        monthly_quantity=payload.monthly_quantity,
        monthly_amount=payload.monthly_amount,
        month_count=payload.month_count,
        fiscal_year=payload.fiscal_year,
        total_amount=sum(line.quantity * line.unit_price for line in lines),
        lines=lines,
    )
    db.add(order)
    if quote is not None:
        mark_transferred(quote, linked=False)
    db.flush()
    if order.status == "completed":
        complete_order(db, order)
    # 納品台帳 rows newer than older orders can fill can now count for this one.
    recount_order(db, order)
    log_operation(db, user=current_user, action="create_order", target_type="order", target_id=order.id, target_label=order.order_no, detail=f"見積 {quote.quote_no} から転記" if quote else None, request=request)
    db.commit()
    db.refresh(order)
    return order


@router.get("/{order_id}", response_model=OrderRead)
def get_order(order_id: int, db: Session = Depends(get_db)) -> Order:
    order = db.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="受注が見つかりません。")
    return order


@router.put("/{order_id}", response_model=OrderRead)
def update_order(order_id: int, payload: OrderUpdate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Order:
    order = db.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="受注が見つかりません。")

    data = payload.model_dump(exclude_unset=True)
    if "customer_id" in data:
        validate_customer(db, data["customer_id"])

    if "lines" in data:
        lines_data = data.pop("lines")
        has_delivery = (
            db.query(Delivery).filter(Delivery.order_id == order.id).first() is not None
            or any(line.delivered_quantity > 0 for line in order.lines)
        )
        if has_delivery:
            raise HTTPException(
                status_code=400,
                detail="納品記録があるため、明細は変更できません。納品は「納品」画面で記録してください。",
            )
        if not lines_data:
            raise HTTPException(status_code=400, detail="明細を1行以上入力してください。")
        order.lines.clear()
        new_lines = build_lines(db, lines_data)
        for line in new_lines:
            order.lines.append(line)
        order.total_amount = sum(line.quantity * line.unit_price for line in new_lines)

    for key, value in data.items():
        setattr(order, key, value)

    db.flush()
    if order.status == "completed":
        complete_order(db, order)
    # A new 受注日, status or 明細 changes which order each 納品台帳 row counts for.
    recount_order(db, order)

    log_operation(db, user=current_user, action="update_order", target_type="order", target_id=order.id, target_label=order.order_no, request=request)
    db.commit()
    db.refresh(order)
    return order


@router.delete("/{order_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_order(order_id: int, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    order = db.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="受注が見つかりません。")
    if db.query(Delivery).filter(Delivery.order_id == order_id).first():
        raise HTTPException(
            status_code=400,
            detail="納品記録があるため削除できません。先に納品記録を削除してください。",
        )
    log_operation(db, user=current_user, action="delete_order", target_type="order", target_id=order.id, target_label=order.order_no, request=request)
    groups = {(order.customer_id, line.item_name) for line in order.lines if line.item_name}
    db.delete(order)
    # The 納品台帳 rows that counted for it now count for the next order.
    for customer_id, item_name in groups:
        recount_item(db, customer_id, item_name)
    db.commit()

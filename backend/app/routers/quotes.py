from datetime import date
import json

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload, selectinload

from ..auth import get_current_user
from ..database import get_db
from ..models import Customer, Delivery, Item, Order, OrderLine, Quote, QuoteLine, User
from ..operation_log import log_operation
from ..order_progress import recount_order
from ..schemas import OrderRead, QuoteCreate, QuoteListRead, QuoteRead, QuoteUpdate
from .orders import next_order_no

router = APIRouter(
    prefix="/quotes",
    tags=["quotes"],
    dependencies=[Depends(get_current_user)],
)


def next_quote_no(db: Session) -> str:
    year = date.today().year
    prefix = f"Q-{year}-"
    last = (
        db.query(Quote)
        .filter(Quote.quote_no.like(f"{prefix}%"))
        .order_by(Quote.quote_no.desc())
        .first()
    )
    sequence = int(last.quote_no.rsplit("-", 1)[-1]) + 1 if last else 1
    return f"{prefix}{sequence:04d}"


def validate_customer(db: Session, customer_id: int) -> Customer:
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    return customer


def judgment_for_status(status: str | None) -> str | None:
    return {
        "accepted": "受注",
        "rejected": "失注",
        "on_hold": "保留",
    }.get(status or "")


def build_lines(db: Session, lines_data: list) -> list[QuoteLine]:
    lines: list[QuoteLine] = []
    for line in lines_data:
        if isinstance(line, dict):
            item_id = line.get("item_id")
            description = line.get("description")
            quantity = line["quantity"]
            unit_price = line["unit_price"]
            amount = line.get("amount")
        else:
            item_id = line.item_id
            description = line.description
            quantity = line.quantity
            unit_price = line.unit_price
            amount = line.amount

        if item_id:
            item = db.get(Item, item_id)
            if not item:
                raise HTTPException(status_code=404, detail=f"品名ID {item_id} が見つかりません。")
        elif not description:
            raise HTTPException(status_code=400, detail="品名または内容を入力してください。")

        lines.append(
            QuoteLine(
                item_id=item_id,
                description=description,
                quantity=quantity,
                unit_price=unit_price,
                amount=amount,
            )
        )
    return lines


def ensure_order_for_quote(quote: Quote, db: Session) -> Order | None:
    """Create (or reuse) the order for an accepted quote."""
    if quote.status != "accepted":
        return None

    existing = db.query(Order).filter(Order.quote_id == quote.id).first()
    if existing is None:
        existing = db.query(Order).filter(Order.notes.like(f"%{quote.quote_no}%")).first()
        if existing is not None:
            existing.quote_id = quote.id
    if existing is not None:
        return existing

    order_lines: list[OrderLine] = []
    for line in quote.lines:
        quantity = line.quantity or 1
        total = line.line_total
        unit_price = round(total / quantity) if quantity else total
        order_lines.append(
            OrderLine(
                item_id=line.item_id,
                description=line.item_name or quote.project_name or quote.quote_no,
                quantity=quantity,
                unit_price=unit_price,
                delivered_quantity=0,
            )
        )
    if not order_lines:
        quantity = quote.quantity or 1
        unit_price = round(quote.total_amount / quantity) if quantity else quote.total_amount
        order_lines.append(
            OrderLine(
                item_id=None,
                description=quote.project_name or quote.quote_no,
                quantity=quantity,
                unit_price=unit_price,
                delivered_quantity=0,
            )
        )

    order = Order(
        order_no=next_order_no(db),
        customer_id=quote.customer_id,
        project_name=quote.project_name,
        order_date=quote.quote_date,
        due_date=None,
        status="open",
        notes=f"見積 {quote.quote_no} から自動転記",
        total_amount=quote.total_amount,
        quote_id=quote.id,
        lines=order_lines,
    )
    db.add(order)
    # 納品台帳 rows for this customer and 品名 since the quote date can count for it.
    recount_order(db, order)
    return order


@router.get("", response_model=list[QuoteListRead])
def list_quotes(
    q: str | None = None,
    status_filter: str | None = None,
    origin: str | None = None,
    judgment: str | None = None,
    db: Session = Depends(get_db),
) -> list[Quote]:
    # Lines load in one extra query for piece_price (見積単価) instead of one per quote.
    query = db.query(Quote).options(joinedload(Quote.customer), selectinload(Quote.lines))
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Quote.quote_no.ilike(needle),
                Quote.project_name.ilike(needle),
                Quote.customer.has(Customer.name.ilike(needle)),
            )
        )
    if status_filter:
        query = query.filter(Quote.status == status_filter)
    if origin:
        query = query.filter(Quote.origin == origin)
    if judgment:
        query = query.filter(Quote.judgment == judgment)
    return query.order_by(Quote.quote_date.desc(), Quote.id.desc()).all()


@router.post("", response_model=QuoteRead, status_code=status.HTTP_201_CREATED)
def create_quote(payload: QuoteCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Quote:
    validate_customer(db, payload.customer_id)
    lines = build_lines(db, payload.lines)
    project_name = payload.project_name
    if not project_name:
        first = lines[0]
        project_name = first.item.name if first.item_id and first.item else first.description
    quote = Quote(
        quote_no=next_quote_no(db),
        customer_id=payload.customer_id,
        project_name=project_name,
        contact_person=payload.contact_person,
        order_source=payload.order_source,
        quote_date=payload.quote_date,
        status=payload.status,
        notes=payload.notes,
        origin=payload.origin,
        judgment=payload.judgment or judgment_for_status(payload.status),
        quantity=payload.quantity,
        charge=payload.charge,
        size=payload.size,
        competitor=payload.competitor,
        chuck=payload.chuck,
        business_model=payload.business_model,
        difficulty=payload.difficulty,
        due_term=payload.due_term,
        busy=payload.busy,
        track_record=payload.track_record,
        machine=payload.machine,
        software=payload.software,
        travel=payload.travel,
        base_charge=payload.base_charge,
        p_value=payload.p_value,
        outsourcing_rate=payload.outsourcing_rate,
        process_rows_json=json.dumps(payload.process_rows or [], ensure_ascii=False),
        initial_items_json=json.dumps(payload.initial_items or [], ensure_ascii=False),
        initial_recovery_rate=payload.initial_recovery_rate or 100,
        initial_before=payload.initial_before or 0,
        initial_adjustment=payload.initial_adjustment or 0,
        initial_after=payload.initial_after or 0,
        final_amount=payload.final_amount or sum(line.line_total for line in lines),
        total_amount=sum(line.line_total for line in lines),
        lines=lines,
    )
    db.add(quote)
    db.flush()
    ensure_order_for_quote(quote, db)
    log_operation(db, user=current_user, action="create_quote", target_type="quote", target_id=quote.id, target_label=quote.quote_no, request=request)
    db.commit()
    db.refresh(quote)
    return quote


@router.get("/{quote_id}", response_model=QuoteRead)
def get_quote(quote_id: int, db: Session = Depends(get_db)) -> Quote:
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    return quote


@router.put("/{quote_id}", response_model=QuoteRead)
def update_quote(quote_id: int, payload: QuoteUpdate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Quote:
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")

    old_status = quote.status
    data = payload.model_dump(exclude_unset=True)
    if "customer_id" in data:
        validate_customer(db, data["customer_id"])

    if "lines" in data:
        lines_data = data.pop("lines")
        if not lines_data:
            raise HTTPException(status_code=400, detail="明細を1行以上入力してください。")
        quote.lines.clear()
        new_lines = build_lines(db, lines_data)
        for line in new_lines:
            quote.lines.append(line)
        quote.total_amount = sum(line.line_total for line in new_lines)

    if "process_rows" in data:
        quote.process_rows_json = json.dumps(data.pop("process_rows") or [], ensure_ascii=False)
    if "initial_items" in data:
        quote.initial_items_json = json.dumps(data.pop("initial_items") or [], ensure_ascii=False)

    for key, value in data.items():
        setattr(quote, key, value)

    if "status" in data and "judgment" not in data:
        mapped = judgment_for_status(quote.status)
        if mapped:
            quote.judgment = mapped

    if old_status != "accepted" and quote.status == "accepted":
        ensure_order_for_quote(quote, db)
    if quote.status in {"rejected", "on_hold", "lost"}:
        linked = db.query(Order).filter(Order.quote_id == quote.id).first()
        if linked is not None and "自動転記" in (linked.notes or ""):
            has_delivery = db.query(Delivery).filter(Delivery.order_id == linked.id).first()
            if has_delivery is None:
                db.delete(linked)
            else:
                linked.status = "cancelled"
    log_operation(db, user=current_user, action="update_quote", target_type="quote", target_id=quote.id, target_label=quote.quote_no, request=request)
    db.commit()
    db.refresh(quote)
    return quote


@router.delete("/{quote_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quote(quote_id: int, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    log_operation(db, user=current_user, action="delete_quote", target_type="quote", target_id=quote.id, target_label=quote.quote_no, request=request)
    db.delete(quote)
    db.commit()


@router.post("/{quote_id}/convert-to-order", response_model=OrderRead, status_code=status.HTTP_201_CREATED)
def convert_quote_to_order(quote_id: int, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Order:
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    quote.status = "accepted"
    if quote.judgment not in ("受注", "特急受注"):
        quote.judgment = "受注"
    order = ensure_order_for_quote(quote, db)
    if order is None:
        raise HTTPException(status_code=400, detail="受注に転記できませんでした。")
    log_operation(db, user=current_user, action="convert_quote_to_order", target_type="order", target_id=order.id, target_label=order.order_no, detail=f"見積 {quote.quote_no} → 受注転記", request=request)
    db.commit()
    db.refresh(order)
    return order

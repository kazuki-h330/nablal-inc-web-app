from datetime import date, datetime, timezone
import json

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload, selectinload

from ..auth import get_current_user
from ..database import get_db
from ..models import Customer, Item, Quote, QuoteLine, SalesRecord, User
from ..operation_log import log_operation
from ..quote_transfer import (
    ACCEPTED_JUDGMENTS,
    describe_row,
    existing_rows,
    link_row,
    open_quotes,
    undo_transfer,
)
from ..schemas import (
    QuoteCreate,
    QuoteLinkRequest,
    QuoteListRead,
    QuoteMatchRead,
    QuoteRead,
    QuoteUpdate,
    TransferRowRead,
    TransferUndoRead,
)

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


@router.get("", response_model=list[QuoteListRead])
def list_quotes(
    q: str | None = None,
    status_filter: str | None = None,
    origin: str | None = None,
    judgment: str | None = None,
    db: Session = Depends(get_db),
) -> list[Quote]:
    # Lines load in one extra query for piece_price (見積単価) instead of one per quote, and the
    # 受注 each was transferred (転記) to in another.
    query = db.query(Quote).options(
        joinedload(Quote.customer), selectinload(Quote.lines), selectinload(Quote.order)
    )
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
    quotes = query.order_by(Quote.quote_date.desc(), Quote.id.desc()).all()
    delivered = {
        record.quote_id: record
        for record in db.query(SalesRecord).filter(SalesRecord.quote_id.is_not(None))
    }
    for quote in quotes:
        quote._sales_transfer = delivered.get(quote.id)
    return quotes


@router.get("/open-for-transfer", response_model=list[QuoteMatchRead])
def list_open_for_transfer(customer_id: int, item_name: str, db: Session = Depends(get_db)) -> list[Quote]:
    """Accepted quotes of this customer and 品名 not transferred yet: asked about when a 受注 or
    納品 is entered by hand, so the same order is not entered twice (quote_transfer.py)."""
    return open_quotes(db, customer_id, item_name)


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
    # 受注/特急受注 no longer writes a 受注 here: the screen asks where to transfer it.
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

    data = payload.model_dump(exclude_unset=True)
    if "transfer_declined" in data:
        declined = data.pop("transfer_declined")
        quote.transfer_declined_at = datetime.now(timezone.utc) if declined else None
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

    # 判定 no longer adds or removes a 受注 by itself: the screen asks (quote_transfer.py). A quote
    # no longer accepted forgets 「転記しない」, so accepting it again asks again.
    if quote.judgment not in ACCEPTED_JUDGMENTS:
        quote.transfer_declined_at = None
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
    # A 納品台帳 row transferred from it stays, untied (SQLite does not apply ON DELETE SET NULL).
    db.query(SalesRecord).filter(SalesRecord.quote_id == quote.id).update({SalesRecord.quote_id: None})
    db.delete(quote)
    db.commit()


@router.get("/{quote_id}/existing-rows", response_model=list[TransferRowRead])
def list_existing_rows(
    quote_id: int,
    target: str,
    customer_id: int,
    item_name: str,
    db: Session = Depends(get_db),
) -> list[dict]:
    """Rows of this customer and 品名 entered by hand in the ledger the quote is being transferred
    to: the screen offers to tie the quote to one instead of adding another."""
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    return existing_rows(db, quote, target, customer_id, item_name)


@router.post("/{quote_id}/link", response_model=QuoteRead)
def link_quote(
    quote_id: int,
    payload: QuoteLinkRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Quote:
    """Tie the quote to a 受注 or 納品台帳 row entered by hand (counts as its transfer)."""
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    row = link_row(db, quote, payload.target, payload.id)
    log_operation(db, user=current_user, action="link_quote", target_type="quote", target_id=quote.id, target_label=quote.quote_no, detail=f"見積 {quote.quote_no} → {describe_row(row)} に紐づけ", request=request)
    db.commit()
    db.refresh(quote)
    return quote


@router.delete("/{quote_id}/transfer", response_model=TransferUndoRead)
def delete_transfer(
    quote_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict:
    """Undo the quote's transfer, asked when its 判定 is changed back from 受注/特急受注."""
    quote = db.get(Quote, quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    message = undo_transfer(db, quote)
    log_operation(db, user=current_user, action="undo_quote_transfer", target_type="quote", target_id=quote.id, target_label=quote.quote_no, detail=message, request=request)
    db.commit()
    return {"message": message}

from datetime import date
import calendar
import unicodedata

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..closing_day import closing_day_number
from ..database import get_db
from ..models import Customer, Invoice, InvoiceLine, SalesRecord, User
from ..operation_log import log_operation
from ..schemas import (
    InvoiceCreate,
    InvoiceRead,
    InvoiceSalesLine,
    InvoiceSalesLines,
    InvoiceUpdate,
)

router = APIRouter(
    prefix="/invoices",
    tags=["invoices"],
    dependencies=[Depends(get_current_user)],
)


def norm(value) -> str:
    if value is None:
        return ""
    return unicodedata.normalize("NFKC", str(value)).strip()


CORPORATE_AFFIXES = ("株式会社", "有限会社", "合同会社", "合資会社", "合名会社")


def customer_name_keys(customer: Customer) -> set[str]:
    keys: set[str] = set()
    raw_values = [customer.name, customer.display_name]
    raw_values.extend(str(customer.name_variants or "").split("|"))
    for value in raw_values:
        key = norm(value)
        if key:
            keys.add(key)
    for key in list(keys):
        for affix in CORPORATE_AFFIXES:
            if key.startswith(affix) and len(key) > len(affix):
                keys.add(key[len(affix) :].strip())
            if key.endswith(affix) and len(key) > len(affix):
                keys.add(key[: -len(affix)].strip())
    return {key for key in keys if key}


def billing_period(customer: Customer, year_month: str) -> tuple[date, date]:
    year = int(year_month[:4])
    month = int(year_month[5:7])
    last_day = calendar.monthrange(year, month)[1]
    # Same rule as the 売上月 of a new 納品 (closing_day.sales_month_for).
    closing = closing_day_number(customer.closing_day)
    if closing is None:
        return date(year, month, 1), date(year, month, last_day)
    end = date(year, month, closing)
    if month == 1:
        start = date(year - 1, 12, closing + 1)
    else:
        start = date(year, month - 1, closing + 1)
    return start, end


def next_invoice_no(db: Session, issue_date: date) -> str:
    prefix = f"INV-{issue_date:%Y%m}-"
    last = (
        db.query(Invoice)
        .filter(Invoice.invoice_no.like(f"{prefix}%"))
        .order_by(Invoice.invoice_no.desc())
        .first()
    )
    sequence = int(last.invoice_no.rsplit("-", 1)[-1]) + 1 if last else 1
    return f"{prefix}{sequence:03d}"


def validate_customer(db: Session, customer_id: int) -> Customer:
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    return customer


def build_lines(lines_data: list) -> list[InvoiceLine]:
    lines: list[InvoiceLine] = []
    for index, line in enumerate(lines_data):
        if isinstance(line, dict):
            line_date = line.get("line_date")
            slip_no = line.get("slip_no")
            description = line.get("description")
            quantity = line.get("quantity", 0)
            unit = line.get("unit") or "個"
            unit_price = line.get("unit_price", 0)
            amount = line.get("amount", 0)
        else:
            line_date = line.line_date
            slip_no = line.slip_no
            description = line.description
            quantity = line.quantity
            unit = line.unit or "個"
            unit_price = line.unit_price
            amount = line.amount
        if not amount and quantity and unit_price:
            amount = quantity * unit_price
        lines.append(
            InvoiceLine(
                line_date=line_date,
                slip_no=slip_no,
                description=description,
                quantity=quantity,
                unit=unit,
                unit_price=unit_price,
                amount=amount,
                sort_order=index,
            )
        )
    return lines


def link_sales_records(invoice: Invoice, db: Session) -> None:
    """Mark the sales rows used by this invoice as invoiced."""
    if not invoice.customer:
        return
    keys = customer_name_keys(invoice.customer)
    month = invoice.billing_month or invoice.issue_date.strftime("%Y-%m")
    for line in invoice.lines:
        record = (
            db.query(SalesRecord)
            .filter(
                SalesRecord.customer_name.in_(keys),
                SalesRecord.sales_month == month,
                SalesRecord.item_name == line.description,
                SalesRecord.total == line.amount,
                SalesRecord.invoice_id.is_(None),
            )
            .first()
        )
        if record:
            record.invoice_id = invoice.id


def unlink_sales_records(invoice_id: int, db: Session) -> None:
    db.query(SalesRecord).filter(SalesRecord.invoice_id == invoice_id).update(
        {SalesRecord.invoice_id: None}
    )


def totals(lines: list, tax_rate: int, rounding: int) -> tuple[int, int, int]:
    subtotal = sum(line.amount for line in lines)
    tax_amount = int(subtotal * tax_rate / 100 + 0.5)
    total = subtotal + tax_amount + rounding
    return subtotal, tax_amount, total


@router.get("", response_model=list[InvoiceRead])
def list_invoices(
    q: str | None = None,
    status_filter: str | None = None,
    db: Session = Depends(get_db),
) -> list[Invoice]:
    query = db.query(Invoice)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Invoice.invoice_no.ilike(needle),
                Invoice.subject.ilike(needle),
                Invoice.customer.has(Customer.name.ilike(needle)),
            )
        )
    if status_filter:
        query = query.filter(Invoice.status == status_filter)
    return query.order_by(Invoice.issue_date.desc(), Invoice.id.desc()).all()


@router.get("/sales-lines", response_model=InvoiceSalesLines)
def sales_lines(
    customer_id: int,
    year_month: str = Query(pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
) -> InvoiceSalesLines:
    customer = validate_customer(db, customer_id)
    names = customer_name_keys(customer)
    period_start, period_end = billing_period(customer, year_month)

    records = (
        db.query(SalesRecord)
        .filter(
            or_(
                and_(
                    SalesRecord.completion_date >= period_start,
                    SalesRecord.completion_date <= period_end,
                ),
                and_(
                    SalesRecord.completion_date.is_(None),
                    SalesRecord.sales_month == year_month,
                ),
            )
        )
        .order_by(SalesRecord.completion_date.asc(), SalesRecord.id.asc())
        .all()
    )
    matched = [record for record in records if norm(record.customer_name) in names]
    if not matched:
        matched = [
            record
            for record in records
            if any(
                len(name) >= 3
                and (
                    name in norm(record.customer_name)
                    or norm(record.customer_name) in name
                )
                for name in names
            )
        ]

    lines: list[InvoiceSalesLine] = []
    for record in matched:
        line_date = record.completion_date or date(
            int(year_month[:4]), int(year_month[5:7]), 1
        )
        lines.append(
            InvoiceSalesLine(
                line_date=line_date,
                slip_no=record.customer_order_no or None,
                description=record.item_name or "(品名なし)",
                quantity=record.quantity or 0,
                unit=record.unit or "個",
                unit_price=record.unit_price or 0,
                amount=record.total or 0,
            )
        )
    return InvoiceSalesLines(
        lines=lines,
        subtotal=sum(line.amount for line in lines),
        closing_day=customer.closing_day,
        period_start=period_start,
        period_end=period_end,
    )


@router.post("", response_model=InvoiceRead, status_code=status.HTTP_201_CREATED)
def create_invoice(payload: InvoiceCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> Invoice:
    validate_customer(db, payload.customer_id)
    lines = build_lines(payload.lines)
    subtotal, tax_amount, total = totals(lines, payload.tax_rate, payload.rounding)
    invoice = Invoice(
        invoice_no=next_invoice_no(db, payload.issue_date),
        customer_id=payload.customer_id,
        issue_date=payload.issue_date,
        billing_month=payload.billing_month or payload.issue_date.strftime("%Y-%m"),
        due_date=payload.due_date,
        subject=payload.subject,
        contact_name=payload.contact_name,
        delivery_place=payload.delivery_place,
        transaction_method=payload.transaction_method,
        tax_rate=payload.tax_rate,
        subtotal=subtotal,
        tax_amount=tax_amount,
        rounding=payload.rounding,
        total_amount=total,
        quote_amount=payload.quote_amount,
        registration_number=payload.registration_number,
        status=payload.status,
        notes=payload.notes,
        lines=lines,
    )
    db.add(invoice)
    db.flush()
    link_sales_records(invoice, db)
    log_operation(db, user=current_user, action="create_invoice", target_type="invoice", target_id=invoice.id, target_label=invoice.invoice_no, request=request)
    db.commit()
    db.refresh(invoice)
    return invoice


@router.get("/{invoice_id}", response_model=InvoiceRead)
def get_invoice(invoice_id: int, db: Session = Depends(get_db)) -> Invoice:
    invoice = db.get(Invoice, invoice_id)
    if not invoice:
        raise HTTPException(status_code=404, detail="請求書が見つかりません。")
    return invoice


@router.put("/{invoice_id}", response_model=InvoiceRead)
def update_invoice(
    invoice_id: int,
    payload: InvoiceUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Invoice:
    invoice = db.get(Invoice, invoice_id)
    if not invoice:
        raise HTTPException(status_code=404, detail="請求書が見つかりません。")

    data = payload.model_dump(exclude_unset=True)
    if "customer_id" in data and data["customer_id"] is not None:
        validate_customer(db, data["customer_id"])

    if "lines" in data:
        lines_data = data.pop("lines")
        invoice.lines.clear()
        new_lines = build_lines(lines_data or [])
        for line in new_lines:
            invoice.lines.append(line)

    for key, value in data.items():
        setattr(invoice, key, value)

    subtotal, tax_amount, total = totals(invoice.lines, invoice.tax_rate, invoice.rounding)
    invoice.subtotal = subtotal
    invoice.tax_amount = tax_amount
    invoice.total_amount = total
    db.flush()
    unlink_sales_records(invoice.id, db)
    link_sales_records(invoice, db)

    log_operation(db, user=current_user, action="update_invoice", target_type="invoice", target_id=invoice.id, target_label=invoice.invoice_no, request=request)
    db.commit()
    db.refresh(invoice)
    return invoice


@router.delete("/{invoice_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_invoice(invoice_id: int, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    invoice = db.get(Invoice, invoice_id)
    if not invoice:
        raise HTTPException(status_code=404, detail="請求書が見つかりません。")
    log_operation(db, user=current_user, action="delete_invoice", target_type="invoice", target_id=invoice.id, target_label=invoice.invoice_no, request=request)
    unlink_sales_records(invoice.id, db)
    db.delete(invoice)
    db.commit()

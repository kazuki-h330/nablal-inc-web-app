"""Copy the local SQLite data into the Uppcoder PostgreSQL database.

Run on the server after uploading the SQLite file to /tmp/phase1.db:
    DATABASE_URL=... python migrate_sqlite_to_postgres.py
"""

import os
import sys
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base  # noqa: E402
from app.models import (  # noqa: E402
    Customer,
    Delivery,
    DeliveryLine,
    Invoice,
    InvoiceLine,
    Item,
    MonthlyRecord,
    Order,
    OrderLine,
    Quote,
    QuoteLine,
    SalesRecord,
    User,
)

SOURCE = "sqlite:////tmp/phase1.db"
TARGET = os.environ["DATABASE_URL"]
if TARGET.startswith("postgresql://"):
    TARGET = TARGET.replace("postgresql://", "postgresql+psycopg://", 1)


def main() -> None:
    source = create_engine(SOURCE)
    target = create_engine(TARGET)
    Base.metadata.create_all(target)

    with Session(source) as src, Session(target) as dst:
        for model in [InvoiceLine, Invoice, DeliveryLine, Delivery, QuoteLine, Quote, OrderLine, Order, MonthlyRecord, SalesRecord, Item, Customer]:
            dst.query(model).delete()
        dst.commit()

        if dst.query(User).count() == 0:
            for user in src.query(User).all():
                if user.email == "dev-check":
                    continue
                dst.add(
                    User(
                        id=user.id,
                        email=user.email,
                        name=user.name,
                        password_hash=user.password_hash,
                        role=user.role,
                        is_active=user.is_active,
                        created_at=user.created_at,
                    )
                )
        else:
            print("users existing on target:", dst.query(User).count(), "(kept as-is)")
        for customer in src.query(Customer).all():
            dst.add(
                Customer(
                    id=customer.id,
                    code=customer.code,
                    name=customer.name,
                    contact_name=customer.contact_name,
                    email=customer.email,
                    phone=customer.phone,
                    address=customer.address,
                    is_active=customer.is_active,
                    created_at=customer.created_at,
                    legacy_code=customer.legacy_code,
                    code_history=customer.code_history,
                    name_variants=customer.name_variants,
                    closing_day=customer.closing_day,
                    first_year=customer.first_year,
                    last_year=customer.last_year,
                    total_quantity=customer.total_quantity,
                    total_amount=customer.total_amount,
                    master_source=customer.master_source,
                )
            )
        for item in src.query(Item).all():
            dst.add(
                Item(
                    id=item.id,
                    code=item.code,
                    name=item.name,
                    unit=item.unit,
                    category=item.category,
                    unit_price=item.unit_price,
                    is_active=item.is_active,
                    created_at=item.created_at,
                    customer_id=item.customer_id,
                    display_name=item.display_name,
                    order_count=item.order_count,
                    total_quantity=item.total_quantity,
                    total_amount=item.total_amount,
                    first_year=item.first_year,
                    last_year=item.last_year,
                    process_type=item.process_type,
                )
            )
        for order in src.query(Order).all():
            dst.add(
                Order(
                    id=order.id,
                    order_no=order.order_no,
                    customer_id=order.customer_id,
                    order_date=order.order_date,
                    due_date=order.due_date,
                    status=order.status,
                    notes=order.notes,
                    total_amount=order.total_amount,
                    numbering_status=order.numbering_status,
                    created_at=order.created_at,
                    project_name=order.project_name,
                    start_month=order.start_month,
                    monthly_quantity=order.monthly_quantity,
                    monthly_amount=order.monthly_amount,
                    month_count=order.month_count,
                    fiscal_year=order.fiscal_year,
                )
            )
        for line in src.query(OrderLine).all():
            dst.add(
                OrderLine(
                    id=line.id,
                    order_id=line.order_id,
                    item_id=line.item_id,
                    description=line.description,
                    quantity=line.quantity,
                    unit_price=line.unit_price,
                    delivered_quantity=line.delivered_quantity,
                )
            )
        for delivery in src.query(Delivery).all():
            dst.add(
                Delivery(
                    id=delivery.id,
                    delivery_no=delivery.delivery_no,
                    order_id=delivery.order_id,
                    delivery_date=delivery.delivery_date,
                    notes=delivery.notes,
                    created_at=delivery.created_at,
                )
            )
        for line in src.query(DeliveryLine).all():
            dst.add(
                DeliveryLine(
                    id=line.id,
                    delivery_id=line.delivery_id,
                    order_line_id=line.order_line_id,
                    quantity=line.quantity,
                )
            )
        for invoice in src.query(Invoice).all():
            dst.add(
                Invoice(
                    id=invoice.id,
                    invoice_no=invoice.invoice_no,
                    customer_id=invoice.customer_id,
                    issue_date=invoice.issue_date,
                    due_date=invoice.due_date,
                    subject=invoice.subject,
                    contact_name=invoice.contact_name,
                    delivery_place=invoice.delivery_place,
                    transaction_method=invoice.transaction_method,
                    tax_rate=invoice.tax_rate,
                    subtotal=invoice.subtotal,
                    tax_amount=invoice.tax_amount,
                    rounding=invoice.rounding,
                    total_amount=invoice.total_amount,
                    quote_amount=invoice.quote_amount,
                    registration_number=invoice.registration_number,
                    status=invoice.status,
                    notes=invoice.notes,
                    created_at=invoice.created_at,
                )
            )
        for line in src.query(InvoiceLine).all():
            dst.add(
                InvoiceLine(
                    id=line.id,
                    invoice_id=line.invoice_id,
                    line_date=line.line_date,
                    slip_no=line.slip_no,
                    description=line.description,
                    quantity=line.quantity,
                    unit=line.unit,
                    unit_price=line.unit_price,
                    amount=line.amount,
                    sort_order=line.sort_order,
                )
            )
        for quote in src.query(Quote).all():
            dst.add(
                Quote(
                    id=quote.id,
                    quote_no=quote.quote_no,
                    customer_id=quote.customer_id,
                    quote_date=quote.quote_date,
                    status=quote.status,
                    notes=quote.notes,
                    total_amount=quote.total_amount,
                    source=quote.source,
                    created_at=quote.created_at,
                    project_name=quote.project_name,
                    contact_person=quote.contact_person,
                    order_source=quote.order_source,
                    origin=quote.origin,
                    judgment=quote.judgment,
                    quantity=quote.quantity,
                    charge=quote.charge,
                    size=quote.size,
                    competitor=quote.competitor,
                    chuck=quote.chuck,
                    business_model=quote.business_model,
                    difficulty=quote.difficulty,
                    due_term=quote.due_term,
                    busy=quote.busy,
                    track_record=quote.track_record,
                    machine=quote.machine,
                    software=quote.software,
                    travel=quote.travel,
                )
            )
        for line in src.query(QuoteLine).all():
            dst.add(
                QuoteLine(
                    id=line.id,
                    quote_id=line.quote_id,
                    item_id=line.item_id,
                    description=line.description,
                    quantity=line.quantity,
                    unit_price=line.unit_price,
                    amount=line.amount,
                )
            )
        for record in src.query(MonthlyRecord).all():
            dst.add(
                MonthlyRecord(
                    id=record.id,
                    year_month=record.year_month,
                    kind=record.kind,
                    sales=record.sales,
                )
            )
        for record in src.query(SalesRecord).all():
            dst.add(
                SalesRecord(
                    id=record.id,
                    source_name=record.source_name,
                    check_flag=record.check_flag,
                    customer_code=record.customer_code,
                    customer_name=record.customer_name,
                    sales_month=record.sales_month,
                    completion_date=record.completion_date,
                    item_name=record.item_name,
                    quantity=record.quantity,
                    unit_price=record.unit_price,
                    total=record.total,
                    applied=record.applied,
                    notes=record.notes,
                    customer_order_no=record.customer_order_no,
                    process_type=record.process_type,
                    setup_hours=record.setup_hours,
                    work_hours=record.work_hours,
                    actual=record.actual,
                    balance=record.balance,
                    claw_3_4=record.claw_3_4,
                    claw_3_5=record.claw_3_5,
                    closing_day=record.closing_day,
                )
            )
        dst.commit()

        for table in [
            "users",
            "customers",
            "items",
            "orders",
            "order_lines",
            "deliveries",
            "delivery_lines",
            "invoices",
            "invoice_lines",
            "quotes",
            "quote_lines",
            "monthly_records",
            "sales_records",
        ]:
            dst.execute(
                text(
                    f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {table}), 1))"
                )
            )
        dst.commit()

        print("users", dst.query(User).count())
        print("customers", dst.query(Customer).count())
        print("items", dst.query(Item).count())
        print("orders", dst.query(Order).count())
        print("order_lines", dst.query(OrderLine).count())
        print("invoices", dst.query(Invoice).count())
        print("quotes", dst.query(Quote).count())
        print("monthly", dst.query(MonthlyRecord).count())
        print("sales_records", dst.query(SalesRecord).count())


if __name__ == "__main__":
    main()

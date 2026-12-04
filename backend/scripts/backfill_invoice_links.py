from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.models import Invoice, SalesRecord
from app.naming import customer_name_keys

db = SessionLocal()
try:
    linked = 0
    for invoice in db.query(Invoice).all():
        if not invoice.customer:
            continue
        keys = customer_name_keys(invoice.customer)
        month = invoice.issue_date.strftime("%Y-%m")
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
                linked += 1
    db.commit()
    print("linked", linked)
finally:
    db.close()

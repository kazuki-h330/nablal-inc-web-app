"""Remove duplicate auto-transferred sales rows and link existing rows.

For each 納品連携 row, find the closest non-auto sales row with the same
customer, item, quantity and total within 60 days. If found, link that row to
the delivery line and delete the duplicate auto row.
"""

import sys
from pathlib import Path

from sqlalchemy.orm import Session

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import SessionLocal  # noqa: E402
from app.models import Delivery, DeliveryLine, SalesRecord  # noqa: E402


def distance(record: SalesRecord, delivery_date) -> int:
    if record.completion_date:
        return abs((record.completion_date - delivery_date).days)
    if record.sales_month:
        year, month = (int(part) for part in record.sales_month.split("-"))
        return abs(
            (delivery_date.year * 12 + delivery_date.month) - (year * 12 + month)
        ) * 30
    return 10**6


def main() -> None:
    db: Session = SessionLocal()
    try:
        auto_rows = db.query(SalesRecord).filter(SalesRecord.source_name == "納品連携").all()
        print("auto rows:", len(auto_rows))
        for auto in auto_rows:
            line = db.get(DeliveryLine, auto.delivery_line_id) if auto.delivery_line_id else None
            if not line:
                continue
            delivery = db.get(Delivery, line.delivery_id)
            if not delivery:
                continue
            candidates = (
                db.query(SalesRecord)
                .filter(
                    SalesRecord.id != auto.id,
                    SalesRecord.source_name != "納品連携",
                    SalesRecord.customer_name == auto.customer_name,
                    SalesRecord.item_name == auto.item_name,
                    SalesRecord.quantity == auto.quantity,
                    SalesRecord.total == auto.total,
                    SalesRecord.delivery_line_id.is_(None),
                )
                .all()
            )
            candidates = [
                record
                for record in candidates
                if distance(record, delivery.delivery_date) <= 60
            ]
            if not candidates:
                print("keep auto", auto.id, auto.item_name, auto.sales_month)
                continue
            match = min(candidates, key=lambda record: distance(record, delivery.delivery_date))
            line_id = line.id
            auto.delivery_line_id = None
            db.flush()
            match.delivery_line_id = line_id
            db.delete(auto)
            db.flush()
            print(
                "linked",
                match.id,
                match.sales_month,
                "->",
                delivery.delivery_no,
                "/ removed auto",
                auto.id,
            )
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    main()

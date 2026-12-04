from pathlib import Path
import sys

from sqlalchemy import or_

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.models import Customer, Order, SalesRecord
from app.naming import customer_display_name

db = SessionLocal()
apply = "--apply" in sys.argv
try:
    linked = 0
    for order in db.query(Order).filter(Order.status.in_(("open", "in_progress"))).all():
        customer = order.customer
        if customer is None:
            continue
        names = {customer.name, customer_display_name(customer)}
        for line in order.lines:
            remaining = max(0, line.quantity - line.delivered_quantity)
            if remaining <= 0:
                continue
            query = db.query(SalesRecord).filter(
                SalesRecord.customer_name.in_(names),
                SalesRecord.item_name == line.item_name,
                SalesRecord.quantity == remaining,
                SalesRecord.delivery_line_id.is_(None),
            )
            if order.order_date:
                query = query.filter(
                    or_(
                        SalesRecord.completion_date.is_(None),
                        SalesRecord.completion_date >= order.order_date,
                    )
                )
            candidates = query.all()
            if len(candidates) != 1:
                continue
            print(
                "match",
                order.order_no,
                line.item_name,
                remaining,
                candidates[0].id,
                candidates[0].completion_date,
            )
            if not apply:
                continue
            line.delivered_quantity += remaining
            linked += 1
        if not apply:
            continue
        if all(line.delivered_quantity >= line.quantity for line in order.lines):
            order.status = "completed"
        elif any(line.delivered_quantity > 0 for line in order.lines):
            order.status = "in_progress"
    db.commit()
    print("linked lines", linked)
finally:
    db.close()

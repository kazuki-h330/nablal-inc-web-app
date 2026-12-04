import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.models import Order
from app.routers.orders import complete_order

db = SessionLocal()
try:
    fixed = 0
    for order in db.query(Order).filter(Order.status == "completed").all():
        if any(line.delivered_quantity < line.quantity for line in order.lines):
            complete_order(db, order)
            fixed += 1
    db.commit()
    print("completed orders fixed:", fixed)
finally:
    db.close()

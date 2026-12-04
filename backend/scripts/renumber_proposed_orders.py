from collections import defaultdict

from app.database import SessionLocal
from app.models import Order


def main() -> None:
    db = SessionLocal()
    try:
        proposed = (
            db.query(Order)
            .filter(Order.numbering_status == "proposed")
            .order_by(Order.order_date, Order.id)
            .all()
        )
        counters = defaultdict(int)
        changed = 0
        for order in proposed:
            if not order.order_date:
                continue
            key = order.order_date.strftime("%Y%m%d")
            counters[key] += 1
            new_no = f"TMP-{key}-{counters[key]:02d}"
            if order.order_no != new_no:
                order.order_no = new_no
                changed += 1
        db.commit()
        print({"proposed": len(proposed), "changed": changed})
    finally:
        db.close()


if __name__ == "__main__":
    main()

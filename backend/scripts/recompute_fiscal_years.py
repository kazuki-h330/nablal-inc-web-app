"""Recompute order fiscal years for the May–April fiscal year.

Safe to run repeatedly.
"""

import re
import sys
from pathlib import Path

from sqlalchemy import select

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import SessionLocal  # noqa: E402
from app.models import Order  # noqa: E402


def fiscal_year_of(value) -> int | None:
    if value is None:
        return None
    return value.year if value.month >= 5 else value.year - 1


def main() -> None:
    db = SessionLocal()
    changed = 0
    try:
        for order in db.scalars(select(Order)).all():
            basis = order.due_date or order.start_month or order.order_date
            fiscal_year = fiscal_year_of(basis)
            if fiscal_year is None or order.fiscal_year == fiscal_year:
                continue
            order.fiscal_year = fiscal_year
            if order.notes:
                order.notes = re.sub(r"年度 \d{4}", f"年度 {fiscal_year}", order.notes)
            changed += 1
        db.commit()
        print("updated orders:", changed)
    finally:
        db.close()


if __name__ == "__main__":
    main()

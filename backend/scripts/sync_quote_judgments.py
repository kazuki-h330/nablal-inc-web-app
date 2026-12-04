"""Align legacy quote judgments with their status.

Safe to run repeatedly.
"""

import sys
from pathlib import Path

from sqlalchemy import select

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import SessionLocal  # noqa: E402
from app.models import Quote  # noqa: E402


def main() -> None:
    db = SessionLocal()
    changed = 0
    try:
        for quote in db.scalars(select(Quote)).all():
            if quote.status == "rejected" and quote.judgment not in (
                "失注",
                "見積辞退",
                "断り見積",
            ):
                quote.judgment = "失注"
                changed += 1
            elif quote.status == "on_hold" and quote.judgment != "保留":
                quote.judgment = "保留"
                changed += 1
            elif quote.status == "accepted" and quote.judgment not in ("受注", "特急受注"):
                quote.judgment = "受注"
                changed += 1
        db.commit()
        print("updated quotes:", changed)
    finally:
        db.close()


if __name__ == "__main__":
    main()

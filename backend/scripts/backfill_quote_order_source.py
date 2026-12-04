from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

from app.database import SessionLocal
from app.import_service import norm
from app.models import Quote


def main() -> None:
    path = Path(sys.argv[1])
    rows = json.loads(path.read_text(encoding="utf-8"))
    exact: dict[tuple[str, str, str], dict] = {}
    by_date_project: dict[tuple[str, str], list[dict]] = {}
    by_date_customer: dict[tuple[str, str], list[dict]] = {}
    for row in rows:
        key = (row["date"], norm(row["customer"]), norm(row["project"]))
        exact[key] = row
        by_date_project.setdefault((row["date"], norm(row["project"])), []).append(row)
        by_date_customer.setdefault((row["date"], norm(row["customer"])), []).append(row)

    db = SessionLocal()
    updated = 0
    already = 0
    unmatched = 0
    try:
        for quote in db.query(Quote).all():
            date_key = quote.quote_date.strftime("%Y%m%d")
            project = norm(quote.project_name)
            customer = norm(quote.customer_name)
            source = exact.get((date_key, customer, project))
            if not source:
                candidates = by_date_project.get((date_key, project), [])
                if len(candidates) == 1:
                    source = candidates[0]
            if not source:
                candidates = by_date_customer.get((date_key, customer), [])
                if len(candidates) == 1:
                    source = candidates[0]
            if not source:
                unmatched += 1
                continue
            changed = False
            if not quote.order_source and source.get("order_source"):
                quote.order_source = source["order_source"]
                changed = True
            if not quote.contact_person and source.get("prime_contractor"):
                quote.contact_person = source["prime_contractor"]
                changed = True
            if changed:
                updated += 1
            else:
                already += 1
        db.commit()
        print(
            json.dumps(
                {
                    "updated": updated,
                    "already": already,
                    "unmatched": unmatched,
                    "quotes": db.query(Quote).count(),
                },
                ensure_ascii=False,
            )
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()

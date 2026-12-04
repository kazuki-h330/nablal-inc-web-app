"""Split the customer order number out of the sales memo.

Safe to run repeatedly.
"""

import sys
from pathlib import Path

from sqlalchemy import inspect, text

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import engine  # noqa: E402
from app.order_numbers import split_customer_order_no  # noqa: E402


def main() -> None:
    with engine.begin() as connection:
        inspector = inspect(connection)
        columns = {column["name"] for column in inspector.get_columns("sales_records")}
        if "customer_order_no" not in columns:
            connection.execute(
                text("ALTER TABLE sales_records ADD COLUMN customer_order_no VARCHAR(200)")
            )
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_sales_records_customer_order_no "
                    "ON sales_records (customer_order_no)"
                )
            )
            print("added sales_records.customer_order_no")
        else:
            print("sales_records.customer_order_no already exists")

        rows = connection.execute(
            text(
                "SELECT id, notes FROM sales_records "
                "WHERE notes IS NOT NULL AND notes <> '' AND customer_order_no IS NULL"
            )
        ).all()
        updated = 0
        for row in rows:
            order_no, memo = split_customer_order_no(row.notes)
            if not order_no:
                continue
            connection.execute(
                text(
                    "UPDATE sales_records "
                    "SET customer_order_no = :order_no, notes = :memo "
                    "WHERE id = :id"
                ),
                {"order_no": order_no, "memo": memo, "id": row.id},
            )
            updated += 1
        print("split sales rows:", updated)


if __name__ == "__main__":
    main()

"""Add the delivery-line link to sales records and fill missing process types.

Safe to run repeatedly.
"""

import sys
from pathlib import Path

from sqlalchemy import inspect, text

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import engine  # noqa: E402


def main() -> None:
    with engine.begin() as connection:
        inspector = inspect(connection)
        columns = {column["name"] for column in inspector.get_columns("sales_records")}
        if "delivery_line_id" not in columns:
            connection.execute(
                text("ALTER TABLE sales_records ADD COLUMN delivery_line_id INTEGER")
            )
            print("added sales_records.delivery_line_id")
        connection.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS "
                "ix_sales_records_delivery_line_id "
                "ON sales_records (delivery_line_id)"
            )
        )
        result = connection.execute(
            text(
                "UPDATE sales_records SET process_type = '加工' "
                "WHERE process_type IS NULL OR process_type = ''"
            )
        )
        print("filled process_type rows:", result.rowcount)


if __name__ == "__main__":
    main()

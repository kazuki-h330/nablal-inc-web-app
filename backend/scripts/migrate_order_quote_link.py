"""Link orders back to the quote they came from.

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
        columns = {column["name"] for column in inspector.get_columns("orders")}
        if "quote_id" not in columns:
            connection.execute(text("ALTER TABLE orders ADD COLUMN quote_id INTEGER"))
            print("added orders.quote_id")
        else:
            print("orders.quote_id already exists")
        connection.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_orders_quote_id "
                "ON orders (quote_id)"
            )
        )


if __name__ == "__main__":
    main()

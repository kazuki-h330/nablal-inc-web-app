"""Add a short display name for customers.

Safe to run repeatedly. The official name stays in customers.name; the
display name is used in the delivery ledger and graphs.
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
        columns = {column["name"] for column in inspector.get_columns("customers")}
        if "display_name" not in columns:
            connection.execute(text("ALTER TABLE customers ADD COLUMN display_name VARCHAR(200)"))
            print("added customers.display_name")
        else:
            print("customers.display_name already exists")


if __name__ == "__main__":
    main()

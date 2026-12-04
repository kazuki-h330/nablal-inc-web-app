"""Add contact person and order source to quotes.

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
        columns = {column["name"] for column in inspector.get_columns("quotes")}
        for name in ("contact_person", "order_source"):
            if name not in columns:
                connection.execute(text(f"ALTER TABLE quotes ADD COLUMN {name} VARCHAR(200)"))
                print("added quotes." + name)
            else:
                print("quotes." + name + " already exists")


if __name__ == "__main__":
    main()

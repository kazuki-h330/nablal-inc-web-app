"""Add the columns introduced for 案件名 and the full quote detail.

Usage (from webapp/backend):
    .venv\\Scripts\\python.exe scripts\\migrate_schema.py

Safe to run more than once: only missing columns are added.
"""

from __future__ import annotations

import sys
from pathlib import Path

from sqlalchemy import inspect, text

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import engine  # noqa: E402

NEW_COLUMNS: dict[str, list[tuple[str, str]]] = {
    "orders": [
        ("project_name", "VARCHAR(500)"),
        ("start_month", "DATE"),
        ("monthly_quantity", "INTEGER"),
        ("monthly_amount", "INTEGER"),
        ("month_count", "INTEGER"),
        ("fiscal_year", "INTEGER"),
    ],
    "quotes": [
        ("project_name", "VARCHAR(500)"),
        ("origin", "VARCHAR(20)"),
        ("judgment", "VARCHAR(30)"),
        ("quantity", "INTEGER"),
        ("charge", "INTEGER"),
        ("size", "VARCHAR(50)"),
        ("competitor", "VARCHAR(100)"),
        ("chuck", "VARCHAR(100)"),
        ("business_model", "VARCHAR(100)"),
        ("difficulty", "VARCHAR(50)"),
        ("due_term", "VARCHAR(50)"),
        ("busy", "VARCHAR(50)"),
        ("track_record", "VARCHAR(50)"),
        ("machine", "VARCHAR(100)"),
        ("software", "VARCHAR(100)"),
        ("travel", "VARCHAR(100)"),
    ],
}


def main() -> None:
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    added: list[str] = []
    with engine.begin() as connection:
        for table, columns in NEW_COLUMNS.items():
            if table not in existing_tables:
                print(f"skip {table}: table does not exist yet")
                continue
            current = {column["name"] for column in inspector.get_columns(table)}
            for name, ddl_type in columns:
                if name in current:
                    continue
                connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl_type}"))
                added.append(f"{table}.{name}")
    if added:
        print("added columns:")
        for item in added:
            print("  " + item)
    else:
        print("schema already up to date")


if __name__ == "__main__":
    main()

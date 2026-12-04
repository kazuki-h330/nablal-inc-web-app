from pathlib import Path
import sys

from sqlalchemy import inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import engine

COLUMNS = {
    "base_charge": "INTEGER",
    "p_value": "FLOAT",
    "outsourcing_rate": "FLOAT",
    "process_rows_json": "TEXT",
    "initial_items_json": "TEXT",
    "initial_recovery_rate": "INTEGER DEFAULT 100 NOT NULL",
    "initial_before": "INTEGER DEFAULT 0 NOT NULL",
    "initial_adjustment": "INTEGER DEFAULT 0 NOT NULL",
    "initial_after": "INTEGER DEFAULT 0 NOT NULL",
    "final_amount": "INTEGER DEFAULT 0 NOT NULL",
}

with engine.begin() as conn:
    existing = {column["name"] for column in inspect(conn).get_columns("quotes")}
    for name, definition in COLUMNS.items():
        if name in existing:
            continue
        conn.execute(text(f"ALTER TABLE quotes ADD COLUMN {name} {definition}"))
        print("added", name)
    conn.execute(text("UPDATE quotes SET initial_recovery_rate = 100 WHERE initial_recovery_rate IS NULL"))
    conn.execute(text("UPDATE quotes SET final_amount = total_amount WHERE final_amount = 0"))
print("done")

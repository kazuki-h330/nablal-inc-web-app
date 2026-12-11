from pathlib import Path
import sys

from sqlalchemy import inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import engine

COLUMNS = {
    "outer_diameter": "FLOAT",
    "inner_diameter": "FLOAT",
    "overall_length": "FLOAT",
    "rim_thickness": "FLOAT",
    "weight": "FLOAT",
}

with engine.begin() as conn:
    existing = {column["name"] for column in inspect(conn).get_columns("items")}
    for name, definition in COLUMNS.items():
        if name in existing:
            continue
        conn.execute(text(f"ALTER TABLE items ADD COLUMN {name} {definition}"))
        print("added", name)
print("done")

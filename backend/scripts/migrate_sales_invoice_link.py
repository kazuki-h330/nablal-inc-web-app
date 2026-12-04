from pathlib import Path
import sys

from sqlalchemy import inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import engine

with engine.begin() as conn:
    columns = {column["name"] for column in inspect(conn).get_columns("sales_records")}
    if "invoice_id" not in columns:
        conn.execute(text("ALTER TABLE sales_records ADD COLUMN invoice_id INTEGER"))
        print("added invoice_id")
    conn.execute(
        text(
            "CREATE INDEX IF NOT EXISTS ix_sales_records_invoice_id "
            "ON sales_records (invoice_id)"
        )
    )
print("done")

from pathlib import Path
import sys

from sqlalchemy import inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import engine

with engine.begin() as conn:
    columns = {column["name"] for column in inspect(conn).get_columns("invoices")}
    if "billing_month" not in columns:
        conn.execute(text("ALTER TABLE invoices ADD COLUMN billing_month VARCHAR(7)"))
        print("added billing_month")
    conn.execute(
        text(
            "UPDATE invoices SET billing_month = substr(CAST(issue_date AS TEXT), 1, 7) "
            "WHERE billing_month IS NULL"
        )
    )
print("done")

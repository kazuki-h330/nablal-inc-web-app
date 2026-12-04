from pathlib import Path
import sys

from sqlalchemy import or_, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import engine

with engine.begin() as conn:
    conn.execute(
        text(
            "UPDATE sales_records SET process_type = '計測' "
            "WHERE item_name LIKE '%測定%' OR item_name LIKE '%計測%' OR item_name LIKE '%スキャン%'"
        )
    )
    conn.execute(
        text("UPDATE sales_records SET process_type = '計測' WHERE process_type = '測定'")
    )
    conn.execute(
        text(
            "UPDATE sales_records SET process_type = 'その他' "
            "WHERE process_type IS NULL OR trim(process_type) = '' "
            "OR process_type NOT IN ('加工','計測','その他')"
        )
    )
print("done")

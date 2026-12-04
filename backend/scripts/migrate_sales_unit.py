from sqlalchemy import inspect, text

from app.database import engine


def main() -> None:
    with engine.begin() as connection:
        inspector = inspect(connection)
        columns = {column["name"] for column in inspector.get_columns("sales_records")}
        if "unit" not in columns:
            connection.execute(
                text("ALTER TABLE sales_records ADD COLUMN unit VARCHAR(20) NOT NULL DEFAULT '個'")
            )
            print("added sales_records.unit")
        else:
            print("sales_records.unit already exists")
        connection.execute(text("UPDATE sales_records SET unit = '個' WHERE unit IS NULL OR unit = ''"))


if __name__ == "__main__":
    main()

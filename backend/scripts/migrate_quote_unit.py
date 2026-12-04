from sqlalchemy import inspect, text

from app.database import engine


def main() -> None:
    with engine.begin() as connection:
        inspector = inspect(connection)
        columns = {column["name"] for column in inspector.get_columns("quotes")}
        if "unit" not in columns:
            connection.execute(
                text("ALTER TABLE quotes ADD COLUMN unit VARCHAR(20) NOT NULL DEFAULT '個'")
            )
            print("added quotes.unit")
        else:
            print("quotes.unit already exists")
        connection.execute(text("UPDATE quotes SET unit = '個' WHERE unit IS NULL OR unit = ''"))


if __name__ == "__main__":
    main()

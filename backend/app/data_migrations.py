"""One-time data fixes, run at startup.

Each fix runs once: its name goes into data_migrations in the same transaction as the fix.
If two instances start together, the second blocks on that insert until the first commits,
then fails on the key and rolls back, so a fix that is not idempotent (like multiplying a
total) never runs twice.
"""

from collections.abc import Callable

from sqlalchemy import Engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .models import DataMigration, Quote
from .order_progress import recount_all


def legacy_quote_totals(db: Session) -> None:
    """Excel-imported quotes held the 見積金額 for one piece as the line amount and the quote
    total. Make them 単価 × 数量 like every other quote (client approved 2026-12-22). Lines
    without an amount were rebuilt in the app and already hold 単価 × 数量."""
    quotes = (
        db.query(Quote)
        .options(selectinload(Quote.lines))
        .filter(Quote.source == "legacy")
        .all()
    )
    for quote in quotes:
        changed = False
        for line in quote.lines:
            if line.amount is not None and line.quantity and line.quantity > 1:
                line.amount *= line.quantity
                changed = True
        if changed:
            quote.total_amount = sum(line.line_total for line in quote.lines)


def order_counts_from_sales(db: Session) -> None:
    """Orders' 納品済 now follow the 納品台帳, oldest order first (client approved 2026-12-22)."""
    recount_all(db)


MIGRATIONS: list[tuple[str, Callable[[Session], None]]] = [
    ("2026-12-22 legacy quote totals", legacy_quote_totals),
    ("2026-12-22 order counts from sales", order_counts_from_sales),
]


def run_data_migrations(engine: Engine) -> None:
    for name, migrate in MIGRATIONS:
        with Session(engine) as db:
            if db.get(DataMigration, name) is not None:
                continue
            try:
                db.add(DataMigration(name=name))
                db.flush()
                migrate(db)
                db.commit()
            except IntegrityError:
                # Another instance ran this fix first.
                db.rollback()

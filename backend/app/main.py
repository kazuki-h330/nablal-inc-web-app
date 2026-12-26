from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import unquote

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware

from .cache import clear_cache
from .config import settings
from .data_migrations import run_data_migrations
from .database import Base, engine
from .quote_choices import normalize_quote_choices
from .routers import (
    ai_quote,
    analytics,
    auth,
    customers,
    dashboard,
    deliveries,
    imports,
    invoices,
    items,
    logs,
    monthly,
    notifications,
    orders,
    quotes,
)
from .seed import seed

PENDING_COLUMNS: dict[str, list[tuple[str, str]]] = {
    "items": [
        ("customer_id", "INTEGER REFERENCES customers(id)"),
        ("display_name", "VARCHAR(2000)"),
        ("order_count", "INTEGER"),
        ("total_quantity", "INTEGER"),
        ("total_amount", "INTEGER"),
        ("first_year", "INTEGER"),
        ("last_year", "INTEGER"),
        ("process_type", "VARCHAR(50)"),
        ("outer_diameter", "FLOAT"),
        ("inner_diameter", "FLOAT"),
        ("overall_length", "FLOAT"),
        ("rim_thickness", "FLOAT"),
        ("weight", "FLOAT"),
        ("material", "VARCHAR(100)"),
        ("tooth_hardening", "VARCHAR(100)"),
        ("material_form", "VARCHAR(100)"),
        ("remarks", "TEXT"),
        ("step_prices", "TEXT"),
    ],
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
        ("contact_person", "VARCHAR(200)"),
        ("order_source", "VARCHAR(200)"),
        ("origin", "VARCHAR(20)"),
        ("judgment", "VARCHAR(30)"),
        ("quantity", "INTEGER"),
        ("unit", "VARCHAR(20) DEFAULT '個' NOT NULL"),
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
        ("base_charge", "INTEGER"),
        ("p_value", "FLOAT"),
        ("outsourcing_rate", "FLOAT"),
        ("process_rows_json", "TEXT"),
        ("initial_items_json", "TEXT"),
        ("initial_recovery_rate", "INTEGER DEFAULT 100 NOT NULL"),
        ("initial_before", "INTEGER DEFAULT 0 NOT NULL"),
        ("initial_adjustment", "INTEGER DEFAULT 0 NOT NULL"),
        ("initial_after", "INTEGER DEFAULT 0 NOT NULL"),
        ("final_amount", "INTEGER DEFAULT 0 NOT NULL"),
        ("transfer_declined_at", "TIMESTAMPTZ"),
        ("transfer_linked_at", "TIMESTAMPTZ"),
    ],
    "invoice_lines": [
        ("unit", "VARCHAR(20) DEFAULT '個' NOT NULL"),
    ],
    "invoices": [
        ("billing_month", "VARCHAR(7)"),
    ],
    "sales_records": [
        ("delivery_line_id", "INTEGER"),
        ("process_type", "VARCHAR(100)"),
        ("setup_hours", "FLOAT"),
        ("work_hours", "FLOAT"),
        ("actual", "FLOAT"),
        ("balance", "FLOAT"),
        ("claw_3_4", "VARCHAR(20)"),
        ("claw_3_5", "VARCHAR(20)"),
        ("closing_day", "VARCHAR(20)"),
        ("quote_id", "INTEGER REFERENCES quotes(id) ON DELETE SET NULL"),
    ],
    "customers": [
        ("legacy_code", "VARCHAR(50)"),
        ("code_history", "VARCHAR(1000)"),
        ("name_variants", "VARCHAR(2000)"),
        ("closing_day", "VARCHAR(20)"),
        ("first_year", "INTEGER"),
        ("last_year", "INTEGER"),
        ("total_quantity", "INTEGER"),
        ("total_amount", "INTEGER"),
        ("master_source", "VARCHAR(50)"),
    ],
    "ai_drawings": [
        ("source_page", "INTEGER"),
    ],
    "users": [
        ("position", "VARCHAR(200)"),
        ("last_login_at", "TIMESTAMPTZ"),
        ("last_active_at", "TIMESTAMPTZ"),
        ("avatar", "TEXT"),
        ("notifications_seen_at", "TIMESTAMPTZ"),
        ("otp_secret", "VARCHAR(64)"),
        ("otp_enabled_at", "TIMESTAMPTZ"),
        ("otp_last_step", "INTEGER"),
        ("otp_recovery", "TEXT"),
        ("failed_logins", "INTEGER DEFAULT 0 NOT NULL"),
        ("locked_until", "TIMESTAMPTZ"),
    ],
}


def _auto_migrate() -> None:
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table, columns in PENDING_COLUMNS.items():
            if table not in existing_tables:
                continue
            current = {c["name"] for c in inspector.get_columns(table)}
            for name, ddl_type in columns:
                if name not in current:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl_type}"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _auto_migrate()
    # Idempotent: rewrites imported "<800"-style choices once, then matches no rows.
    with engine.begin() as conn:
        normalize_quote_choices(conn)
    run_data_migrations(engine)
    seed()
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.secret_key,
    same_site="lax",
    https_only=settings.frontend_origin.startswith("https://"),
    max_age=12 * 60 * 60,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=700)


@app.middleware("http")
async def clear_cache_on_write(request, call_next):
    response = await call_next(request)
    path = request.url.path
    # Marking notifications read changes no business data, so cached reports stay valid.
    if (
        request.method in {"POST", "PUT", "PATCH", "DELETE"}
        and path.startswith("/api")
        and not path.startswith("/api/notifications")
    ):
        clear_cache()
    return response

app.include_router(auth.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(customers.router, prefix="/api")
app.include_router(items.router, prefix="/api")
app.include_router(orders.router, prefix="/api")
app.include_router(deliveries.router, prefix="/api")
app.include_router(quotes.router, prefix="/api")
app.include_router(invoices.router, prefix="/api")
app.include_router(monthly.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(imports.router, prefix="/api")
app.include_router(logs.router, prefix="/api")
app.include_router(notifications.router, prefix="/api")
app.include_router(ai_quote.router, prefix="/api")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "app": settings.app_name}


class ExportStaticFiles(StaticFiles):
    """Serve Next.js export files, including its dotted RSC prefetch paths."""

    @staticmethod
    def _with_cache(response, path: str):
        if path.startswith("_next/static/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path.endswith((".html", ".txt", "/")) or path in {"", "/"}:
            response.headers["Cache-Control"] = "no-cache"
        elif path.endswith((".woff2", ".woff", ".ico", ".png", ".svg")):
            response.headers["Cache-Control"] = "public, max-age=86400"
        return response

    async def get_response(self, path: str, scope):
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404:
                raise
            response = None

        if response is not None and response.status_code != 404:
            return self._with_cache(response, path)

        decoded = unquote(path)
        if "__next.!" in decoded and decoded.endswith(".txt"):
            before, after = decoded.split("__next.!", 1)
            directory, separator, rest = after.partition(".")
            if separator:
                candidate = (
                    f"{before}__next.!{directory}/"
                    f"{rest.replace('.__PAGE__', '/__PAGE__').replace('.__not-found__', '/__not-found__')}"
                )
                candidate_response = await super().get_response(candidate, scope)
                return self._with_cache(candidate_response, candidate)

        if response is not None:
            return self._with_cache(response, path)
        raise StarletteHTTPException(status_code=404)


STATIC_DIR = Path(__file__).resolve().parents[1] / "static"
if STATIC_DIR.exists():
    app.mount("/", ExportStaticFiles(directory=STATIC_DIR, html=True), name="static")

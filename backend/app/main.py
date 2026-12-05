from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import unquote

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware

from .cache import clear_cache
from .config import settings
from .database import Base, engine
from .routers import (
    analytics,
    auth,
    customers,
    dashboard,
    deliveries,
    imports,
    invoices,
    items,
    monthly,
    orders,
    price_list,
    quotes,
)
from .seed import seed


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    seed()
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.secret_key,
    same_site="lax",
    https_only=settings.frontend_origin.startswith("https://"),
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
    if request.method in {"POST", "PUT", "PATCH", "DELETE"} and request.url.path.startswith("/api"):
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
app.include_router(price_list.router, prefix="/api")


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

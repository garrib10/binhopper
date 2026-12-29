import os
from typing import Annotated

from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session
from fastapi.middleware.cors import CORSMiddleware
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.config import settings
from app.csrf import CSRFMiddleware
from app.db import get_session
from app.monitoring import setup_logging
from app.origin_secret import OriginSecretMiddleware
from app.routers import stock
from app.routers.auth import router as auth_router
from app.routers.route import router as route_router
from app.routers.drop_day import router as drop_day_router
from app.routers.wishlist import router as wishlist_router
from app.routers.collection import router as collection_router
from app.routers.reports import router as reports_router
from app.routers.me import router as me_router
from app.routers.photo import router as photo_router
from app.routers.zips import router as zips_router
from app.routers.handoff import router as handoff_router
from app.routers.discogs_import import router as discogs_import_router
from app.routers.search import router as search_router
from app.routers.albums import router as albums_router
from app.routers.artists import router as artists_router
from app.routers.stores import router as stores_router
from app.routers.holds import router as holds_router
from app.routers.scan import router as scan_router
from app.routers.notifications import router as notifications_router

setup_logging("api")

app = FastAPI(
    title="Binhopper API",
    version="0.1.0",
    description="Catalog, nearby stock, wishlist and collection. Try endpoints at /docs.",
)



# Defined before the add_middleware calls below, so it runs innermost.
@app.middleware("http")
async def no_store_for_auth(request, call_next):
    """Sign-in responses carry cookies and account data: never cache them."""
    response = await call_next(request)
    if request.url.path.startswith("/api/auth/"):
        response.headers["Cache-Control"] = "no-store"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
# POST/PUT/PATCH/DELETE need the app's X-Binhopper-CSRF header and origin (#38).
app.add_middleware(CSRFMiddleware)
# Direct calls to the Railway URL (not through Vercel's proxy) get 403 on /api (#122).
app.add_middleware(OriginSecretMiddleware)
# Requests arrive via Vercel's /api proxy and Railway's edge: take the visitor's IP
# and https scheme from X-Forwarded-For / X-Forwarded-Proto (for rate limits and
# secure cookies). Added last, so it runs before every other middleware.
app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=settings.forwarded_allow_ips)

app.include_router(auth_router)
app.include_router(route_router)
app.include_router(drop_day_router)
app.include_router(wishlist_router)
app.include_router(collection_router)
app.include_router(reports_router)
app.include_router(me_router)
app.include_router(photo_router)
app.include_router(zips_router)
app.include_router(handoff_router)
app.include_router(discogs_import_router)
app.include_router(stock.router)
app.include_router(search_router)
app.include_router(albums_router)
app.include_router(artists_router)
app.include_router(stores_router)
app.include_router(notifications_router)
app.include_router(holds_router)
app.include_router(scan_router)


@app.get("/api/health", tags=["health"])
def health() -> dict[str, str]:
    return {"status": "ok", "commit": os.getenv("RAILWAY_GIT_COMMIT_SHA", "local")}


class AppAddress(BaseModel):
    app_url: str


@app.get("/api/app-address", tags=["health"])
def app_address() -> AppAddress:
    """The app's real address, the only one the API accepts changes from (csrf.py). The app
    compares it with where it's open and, on a preview or per-deployment address, says so (#180 B1)."""
    return AppAddress(app_url=settings.public_app_url.rstrip("/"))


@app.get("/api/health/db", tags=["health"])
def health_db(db: Annotated[Session, Depends(get_session)]):
    """For uptime monitors (#84): also checks the database answers. Deploys use /api/health."""
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse({"status": "database unavailable"}, status_code=503)
    return {"status": "ok"}

"""Barcode scan (SPEC.md › Barcode scan; #50): which record has this barcode, and what the
collector already has of it."""

from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from app import barcode_lookup
from app.config import settings
from app.db import get_session
from app.discogs import RequestQueue
from app.models import Album, CollectionItem, Pressing, User, WishlistItem
from app.rate_limit import SEARCH, Limit, per_ip
from app.routers.search import fresh_image, visible
from app.routers.stock import get_now
from app.scan import barcode_digits, candidates
from app.sessions import optional_user

router = APIRouter(prefix="/api", tags=["scan"])

# Everyone shares about 60 Discogs calls a minute, so one account can't use them all.
DISCOGS_SCANS = Limit("discogs-scan", 30, timedelta(hours=1))


def get_scan_queue(db: Annotated[Session, Depends(get_session)]) -> Iterator[RequestQueue | None]:
    """Discogs, without waiting for quota; None when the server has no token (search needs one).
    Tests replace it with a fake transport."""
    if not settings.discogs_token:
        yield None
        return
    queue = RequestQueue(db, settings.discogs_token, settings.discogs_user_agent,
                         patient=False, timeout=barcode_lookup.CALL_TIMEOUT)
    try:
        yield queue
    finally:
        queue.close()


class ScanAlbum(BaseModel):
    id: int
    title: str
    year: int | None
    artist: str
    cover_url: str | None


class ScanPressing(BaseModel):
    id: int
    note: str | None
    label: str | None
    format: str
    catalog_no: str | None


class OwnedCopy(BaseModel):
    id: int
    media_grade: str | None
    sleeve_grade: str | None


class ScanMatch(BaseModel):
    album: ScanAlbum
    pressing: ScanPressing
    owned: list[OwnedCopy]
    on_wishlist: bool


class ScanResult(BaseModel):
    code: str
    matches: list[ScanMatch]
    # Why there's no match, when Discogs could have helped (rule 5): it has none either, it
    # couldn't be asked just now, or only signed-in scans ask. None: found, or not set up here.
    discogs: Literal["none", "unavailable", "sign_in"] | None = None


@router.get("/barcode/{code}", response_model=ScanResult, dependencies=[per_ip(SEARCH)])
def lookup(code: Annotated[str, Path(max_length=40)], db: Annotated[Session, Depends(get_session)],
           now: Annotated[datetime, Depends(get_now)],
           user: Annotated[User | None, Depends(optional_user)],
           queue: Annotated[RequestQueue | None, Depends(get_scan_queue)]) -> ScanResult:
    """Rule 2: the official pressings with this barcode (UPC or its EAN form), up to 10. When the catalog
    has none, a signed-in scan asks Discogs and saves what it returns (rule 5)."""
    digits = barcode_digits(code) or ""
    if not 8 <= len(digits) <= 14:
        raise HTTPException(422, "A barcode has 8 to 14 digits")

    def in_catalog(condition):
        return db.scalars(select(Pressing).join(Pressing.album).where(
            condition, visible(Pressing, now), visible(Album, now),
            or_(Pressing.variant_note.is_(None), Pressing.variant_note.not_like(f"%{barcode_lookup.UNOFFICIAL}%")))
            .options(joinedload(Pressing.album).joinedload(Album.artist)).order_by(Pressing.id).limit(10)).all()

    pressings, discogs = in_catalog(Pressing.barcode_digits.in_(candidates(digits))), None
    if not pressings and queue is not None:
        if user is None:
            discogs = "sign_in"
        elif barcode_lookup.known_miss(db, digits, now):
            discogs = "none"
        elif DISCOGS_SCANS.hit(db, str(user.id), now):
            discogs = "unavailable"
        else:
            try:
                pressings = in_catalog(Pressing.id.in_(barcode_lookup.lookup(queue, digits, now)))
                discogs = None if pressings else "none"
            except barcode_lookup.Unavailable:
                discogs = "unavailable"
    owned: dict[int, list[CollectionItem]] = {}
    wanted: set[int] = set()
    if user is not None and pressings:
        for copy in db.scalars(select(CollectionItem).where(
                CollectionItem.user_id == user.id, CollectionItem.pressing_id.in_([p.id for p in pressings]))
                .order_by(CollectionItem.id)):
            owned.setdefault(copy.pressing_id, []).append(copy)
        wanted = {w.album_id for w in db.scalars(select(WishlistItem).where(WishlistItem.user_id == user.id))
                  if w.pressing_id in (None, *[p.id for p in pressings if p.album_id == w.album_id])}
    return ScanResult(code=digits, discogs=discogs, matches=[ScanMatch(
        album=ScanAlbum(id=p.album.id, title=p.album.title, year=p.album.year, artist=p.album.artist.name,
                        cover_url=fresh_image(p.album.cover_url, getattr(p.album, "cover_fetched_at", None), now)),
        pressing=ScanPressing(id=p.id, note=p.variant_note, label=p.label, format=p.format, catalog_no=p.catalog_no),
        owned=[OwnedCopy(id=c.id, media_grade=c.media_grade, sleeve_grade=c.sleeve_grade) for c in owned.get(p.id, [])],
        on_wishlist=p.album_id in wanted) for p in pressings])

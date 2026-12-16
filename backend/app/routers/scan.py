"""Barcode scan (SPEC.md › Barcode scan; #50): which record has this barcode, and what the
collector already has of it."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.db import get_session
from app.models import Album, CollectionItem, Pressing, User, WishlistItem
from app.rate_limit import SEARCH, per_ip
from app.routers.search import fresh_image, visible
from app.routers.stock import get_now
from app.scan import barcode_digits, candidates
from app.sessions import optional_user

router = APIRouter(prefix="/api", tags=["scan"])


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


@router.get("/barcode/{code}", response_model=ScanResult, dependencies=[per_ip(SEARCH)])
def lookup(code: Annotated[str, Path(max_length=40)], db: Annotated[Session, Depends(get_session)],
           now: Annotated[datetime, Depends(get_now)],
           user: Annotated[User | None, Depends(optional_user)]) -> ScanResult:
    """Rule 2: the pressings with this barcode (UPC or its EAN form), up to 10."""
    digits = barcode_digits(code) or ""
    if not 8 <= len(digits) <= 14:
        raise HTTPException(422, "A barcode has 8 to 14 digits")
    pressings = db.scalars(select(Pressing).join(Pressing.album).where(
        Pressing.barcode_digits.in_(candidates(digits)), visible(Pressing, now), visible(Album, now))
        .options(joinedload(Pressing.album).joinedload(Album.artist)).order_by(Pressing.id).limit(10)).all()
    owned: dict[int, list[CollectionItem]] = {}
    wanted: set[int] = set()
    if user is not None and pressings:
        for copy in db.scalars(select(CollectionItem).where(
                CollectionItem.user_id == user.id, CollectionItem.pressing_id.in_([p.id for p in pressings]))
                .order_by(CollectionItem.id)):
            owned.setdefault(copy.pressing_id, []).append(copy)
        wanted = {w.album_id for w in db.scalars(select(WishlistItem).where(WishlistItem.user_id == user.id))
                  if w.pressing_id in (None, *[p.id for p in pressings if p.album_id == w.album_id])}
    return ScanResult(code=digits, matches=[ScanMatch(
        album=ScanAlbum(id=p.album.id, title=p.album.title, year=p.album.year, artist=p.album.artist.name,
                        cover_url=fresh_image(p.album.cover_url, getattr(p.album, "cover_fetched_at", None), now)),
        pressing=ScanPressing(id=p.id, note=p.variant_note, label=p.label, format=p.format, catalog_no=p.catalog_no),
        owned=[OwnedCopy(id=c.id, media_grade=c.media_grade, sleeve_grade=c.sleeve_grade) for c in owned.get(p.id, [])],
        on_wishlist=p.album_id in wanted) for p in pressings])

"""Store profiles, follow and new arrivals (SPEC.md › Store profiles; #53)."""

from collections import Counter
from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from app.db import get_session
from app.geo import display_miles, haversine_mi
from app.hours import weekly_hours
from app.inventory import visible_inventory
from app.models import (
    Album, AlbumGenre, Pressing, StockListing, Store, StoreFollow, User, WishlistItem, ZipCode,
)
from app.routers.stock import get_now
from app.sessions import current_user, optional_user

router = APIRouter(prefix="/api", tags=["stores"])

DB = Annotated[Session, Depends(get_session)]
Now = Annotated[datetime, Depends(get_now)]
NEW_FOR = timedelta(days=14)
MAX_ARRIVALS = 24


class StoreRecord(BaseModel):
    listing_id: int
    album_id: int
    title: str
    artist: str
    cover_url: str | None
    pressing_note: str | None
    condition: str
    price: float
    first_seen_at: datetime | None
    on_wishlist: bool


class StoreProfile(BaseModel):
    id: int
    name: str
    area: str | None
    address: str | None
    phone: str | None
    website: str | None
    lat: float
    lng: float
    distance_mi: float | None
    # Monday first: [open, close] pairs per day, [] closed. None: hours unknown or unreadable.
    hours_week: list[list[list[str]]] | None
    hours_text: str | None
    stock_source: str  # discogs | reports | none
    in_stock: int
    top_genres: list[str]
    new_arrivals: list[StoreRecord]
    wishlist_matches: list[StoreRecord]
    following: bool


def _in_stock(db: Session, store_id: int, now: datetime) -> list[StockListing]:
    """What the shop has now, under the Nearby stock freshness rules (Discogs: six hours)."""
    fresh = now - timedelta(hours=6)
    return db.scalars(
        select(StockListing).join(StockListing.pressing).join(Pressing.album)
        .where(StockListing.store_id == store_id, StockListing.quantity > 0, visible_inventory(now),
               or_(Pressing.api_fetched_at.is_(None), Pressing.api_fetched_at > fresh),
               or_(Album.api_fetched_at.is_(None), Album.api_fetched_at > fresh))
        .options(joinedload(StockListing.pressing).joinedload(Pressing.album).joinedload(Album.artist))
    ).unique().all()


def _wanted(listing: StockListing, wishes: list[WishlistItem]) -> bool:
    """Wishlist rule: a wish for any pressing, or for this one."""
    return any(w.album_id == listing.pressing.album_id and w.pressing_id in (None, listing.pressing_id)
               for w in wishes)


def _record(listing: StockListing, wishes: list[WishlistItem]) -> StoreRecord:
    album = listing.pressing.album
    return StoreRecord(listing_id=listing.id, album_id=album.id, title=album.title, artist=album.artist.name,
                       cover_url=album.cover_url, pressing_note=listing.pressing.variant_note,
                       condition=listing.condition, price=float(listing.price),
                       first_seen_at=listing.first_seen_at, on_wishlist=_wanted(listing, wishes))


def _follow(db: Session, user_id: int, store_id: int) -> StoreFollow | None:
    return db.scalar(select(StoreFollow).where(StoreFollow.user_id == user_id, StoreFollow.store_id == store_id))


def _store(db: Session, store_id: int) -> Store:
    store = db.get(Store, store_id)
    if store is None or not store.active:
        raise HTTPException(404, "Shop not found")
    return store


@router.get("/stores/{store_id}", response_model=StoreProfile)
def store_profile(store_id: int, db: DB, now: Now,
                  user: Annotated[User | None, Depends(optional_user)],
                  zip: Annotated[str | None, Query(pattern=r"^\d{5}$")] = None) -> StoreProfile:
    """Rules 1–4. Wishlist matches and "following" only for the signed-in collector."""
    store = _store(db, store_id)
    stock = _in_stock(db, store.id, now)
    wishes = db.scalars(select(WishlistItem).where(WishlistItem.user_id == user.id)).all() if user else []
    origin = db.get(ZipCode, zip) if zip else None
    # Top genres by how many different albums in stock carry them.
    album_ids = {s.pressing.album_id for s in stock}
    genres = Counter(genre for _, genre in db.execute(
        select(AlbumGenre.album_id, AlbumGenre.genre).where(AlbumGenre.album_id.in_(album_ids)).distinct()
    ).all() if genre) if album_ids else Counter()
    new = sorted((s for s in stock if s.first_seen_at and s.first_seen_at > now - NEW_FOR),
                 key=lambda s: (s.first_seen_at, s.id), reverse=True)[:MAX_ARRIVALS]
    text = (store.hours or {}).get("text") if isinstance(store.hours, dict) else None
    return StoreProfile(
        id=store.id, name=store.name, area=store.area, address=store.address, phone=store.phone,
        website=store.website, lat=store.lat, lng=store.lng,
        distance_mi=display_miles(haversine_mi(origin.lat, origin.lng, store.lat, store.lng)) if origin else None,
        hours_week=weekly_hours(text), hours_text=text,
        stock_source="discogs" if store.discogs_seller_name else ("reports" if stock else "none"),
        in_stock=sum(s.quantity for s in stock),
        top_genres=[g for g, _ in genres.most_common(3)],
        new_arrivals=[_record(s, wishes) for s in new],
        wishlist_matches=[_record(s, wishes) for s in sorted(stock, key=lambda s: s.pressing.album.title)
                          if _wanted(s, wishes)],
        following=bool(user and _follow(db, user.id, store.id)),
    )


Me = Annotated[User, Depends(current_user)]


@router.post("/me/follows/{store_id}", status_code=204)
def follow(store_id: int, user: Me, db: DB, now: Now) -> Response:
    """Rule 4. Following twice is fine."""
    store = _store(db, store_id)
    if _follow(db, user.id, store.id) is None:
        db.add(StoreFollow(user_id=user.id, store_id=store.id, created_at=now))
        db.commit()
    return Response(status_code=204)


@router.delete("/me/follows/{store_id}", status_code=204)
def unfollow(store_id: int, user: Me, db: DB) -> Response:
    follow_row = _follow(db, user.id, store_id)
    if follow_row is not None:
        db.delete(follow_row)
        db.commit()
    return Response(status_code=204)

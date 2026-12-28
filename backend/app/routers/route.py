"""Crate-digging route (SPEC.md › Crate-digging route; #56). Signed-in only, and only ever
the user's own wishlist."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.db import get_session
from app.freshness import Freshness, classify
from app.geo import ALLOWED_RADII_MI, bounding_box, display_miles, haversine_mi, within_radius
from app.grades import GRADES, grade_rank
from app.hours import weekly_hours
from app.inventory import visible_inventory
from app.models import Album, Pressing, StockListing, Store, User, WishlistItem, ZipCode
from app.route_plan import FEWEST_STOPS, MOST_STOPS, Shop, legs, plan
from app.routers.search import visible
from app.routers.stock import _missing_reports_last_24h, get_now
from app.sessions import current_user

router = APIRouter(prefix="/api/me/wishlist", tags=["wishlist"])


class RouteFind(BaseModel):
    item_id: int
    album_id: int
    title: str
    artist: str
    listing_id: int
    price: float
    condition: str
    out_of_date: bool  # last updated over a week ago: call first
    discogs_url: str | None


class RouteStop(BaseModel):
    store_id: int
    name: str
    phone: str | None
    lat: float
    lng: float
    leg_mi: float  # from the start, or from the stop before
    hours_week: list[list[list[str]]] | None
    finds: list[RouteFind]


class RouteLeftOut(BaseModel):
    item_id: int
    title: str
    # elsewhere: in stock in range, but not at these shops. missing: reported missing today.
    reason: Literal["elsewhere", "missing", "out_of_stock"]
    store_name: str | None = None
    distance_mi: float | None = None


class RoutePlan(BaseModel):
    total_mi: float
    stops: list[RouteStop]
    left_out: list[RouteLeftOut]


class RouteNearest(BaseModel):
    """The closest wishlist copy outside the radius, when there's nothing inside it."""

    title: str
    store_name: str
    distance_mi: float
    radius_mi: int | None  # the smallest radius that reaches it; None past 100 miles


class CrateRoute(BaseModel):
    zip: str
    radius_mi: int
    start_lat: float
    start_lng: float
    wishlist_count: int
    fewest: RoutePlan | None
    most: RoutePlan | None
    missing: list[str]  # with no route: records whose only copies were reported missing today
    nearest: RouteNearest | None


def wanted(item: WishlistItem, listing: StockListing) -> bool:
    """Wishlist rule 3: only copies that fit the wish's pressing, price and condition."""
    if item.pressing_id is not None and listing.pressing_id != item.pressing_id:
        return False
    if item.max_price is not None and listing.price > item.max_price:
        return False
    if item.min_condition:
        rank = grade_rank(listing.condition)
        return rank is not None and rank >= GRADES.index(item.min_condition)
    return True


@router.get("/route", response_model=CrateRoute)
def crate_route(user: Annotated[User, Depends(current_user)], db: Annotated[Session, Depends(get_session)],
                now: Annotated[datetime, Depends(get_now)],
                zip: Annotated[str, Query(pattern=r"^\d{5}$", description="5-digit US ZIP code")],
                radius: Annotated[int, Query(description="Search radius in miles: 10, 25, 50 or 100")] = 25,
                ) -> CrateRoute:
    if radius not in ALLOWED_RADII_MI:
        raise HTTPException(422, f"radius must be one of {list(ALLOWED_RADII_MI)}")
    origin = db.get(ZipCode, zip)
    if origin is None:
        raise HTTPException(404, "Unknown ZIP code")
    items = db.scalars(select(WishlistItem).where(WishlistItem.user_id == user.id)
                       .options(joinedload(WishlistItem.album).joinedload(Album.artist))
                       .order_by(WishlistItem.created_at.desc(), WishlistItem.id.desc())).unique().all()
    by_album: dict[int, list[WishlistItem]] = {}
    for item in items:
        by_album.setdefault(item.album_id, []).append(item)

    base = (select(StockListing).join(StockListing.pressing).join(StockListing.store)
            .where(Pressing.album_id.in_(by_album), StockListing.quantity > 0, Store.active.is_(True),
                   visible_inventory(now), visible(Pressing, now))
            .options(joinedload(StockListing.store), joinedload(StockListing.pressing)))
    min_lat, max_lat, min_lng, max_lng = bounding_box(origin.lat, origin.lng, radius)
    rows = db.scalars(base.where(Store.lat.between(min_lat, max_lat),
                                 Store.lng.between(min_lng, max_lng))).all() if items else []

    def miles(store: Store) -> float:
        return haversine_mi(origin.lat, origin.lng, store.lat, store.lng)

    in_range = [r for r in rows if within_radius(miles(r.store), radius)]
    reports = _missing_reports_last_24h(db, [r.id for r in in_range], now)
    fresh = {r.id: classify(now, r.last_synced_at, r.last_verified_at, reports.get(r.id, 0)) for r in in_range}

    # The best copy of each wish at each shop: an up-to-date one before an old one, then the cheapest.
    def rank(listing: StockListing):
        return (fresh[listing.id] == Freshness.OUT_OF_DATE, listing.price, listing.id)

    copies: dict[tuple[int, int], StockListing] = {}  # (shop, wish) -> copy
    missing: set[int] = set()
    stores: dict[int, Store] = {}
    for listing in in_range:
        for item in by_album[listing.pressing.album_id]:
            if not wanted(item, listing):
                continue
            if fresh[listing.id] == Freshness.REPORTED_MISSING:  # don't send anyone for it today
                missing.add(item.id)
                continue
            stores[listing.store_id] = listing.store
            key = (listing.store_id, item.id)
            if key not in copies or rank(listing) < rank(copies[key]):
                copies[key] = listing
    wishes: dict[int, set[int]] = {}
    for store_id, item_id in copies:
        wishes.setdefault(store_id, set()).add(item_id)
    shops = [Shop(id=s.id, lat=s.lat, lng=s.lng, distance_mi=miles(s), wishes=frozenset(wishes[s.id]))
             for s in stores.values()]
    start = (origin.lat, origin.lng)

    def describe(stops: tuple[Shop, ...]) -> RoutePlan:
        # A record two of the shops have is listed once, at the shop with the better copy.
        at: dict[int, StockListing] = {}
        for shop in stops:
            for item_id in shop.wishes:
                listing = copies[shop.id, item_id]
                if item_id not in at or rank(listing) < rank(at[item_id]):
                    at[item_id] = listing
        rounded = [display_miles(leg) for leg in legs(start, stops)]
        out = []
        for n, shop in enumerate(stops):
            store = stores[shop.id]
            text = store.hours.get("text") if isinstance(store.hours, dict) else None
            out.append(RouteStop(
                store_id=store.id, name=store.name, phone=store.phone, lat=store.lat, lng=store.lng,
                leg_mi=rounded[n], hours_week=weekly_hours(text),
                finds=[RouteFind(
                    item_id=i.id, album_id=i.album_id, title=i.album.title, artist=i.album.artist.name,
                    listing_id=c.id, price=float(c.price), condition=c.condition,
                    out_of_date=fresh[c.id] == Freshness.OUT_OF_DATE,
                    discogs_url=(f"https://www.discogs.com/sell/item/{c.discogs_listing_id}"
                                 if c.source == "discogs" and c.discogs_listing_id else None))
                    for i in items if (c := at.get(i.id)) is not None and c.store_id == shop.id]))
        left = []
        for item in items:
            if item.id in at:
                continue
            others = [s for s in shops if item.id in s.wishes]
            if others:
                nearest = min(others, key=lambda s: (s.distance_mi, s.id))
                left.append(RouteLeftOut(item_id=item.id, title=item.album.title, reason="elsewhere",
                                         store_name=stores[nearest.id].name,
                                         distance_mi=display_miles(nearest.distance_mi)))
            else:
                left.append(RouteLeftOut(item_id=item.id, title=item.album.title,
                                         reason="missing" if item.id in missing else "out_of_stock"))
        return RoutePlan(total_mi=round(sum(rounded), 1), stops=out, left_out=left)

    nearest = None
    if items and not shops:
        outside = [(d, r.id, r, i) for r in db.scalars(base).all()
                   if not within_radius(d := miles(r.store), radius)
                   for i in by_album[r.pressing.album_id] if wanted(i, r)]
        if outside:
            d, _, listing, item = min(outside, key=lambda o: o[:2])
            nearest = RouteNearest(title=item.album.title, store_name=listing.store.name, distance_mi=display_miles(d),
                                   radius_mi=next((r for r in ALLOWED_RADII_MI if within_radius(d, r)), None))
    return CrateRoute(
        zip=zip, radius_mi=radius, start_lat=origin.lat, start_lng=origin.lng, wishlist_count=len(items),
        fewest=describe(plan(start, shops, FEWEST_STOPS)) if shops else None,
        most=describe(plan(start, shops, MOST_STOPS)) if shops else None,
        missing=[i.album.title for i in items if i.id in missing] if not shops else [],
        nearest=nearest)

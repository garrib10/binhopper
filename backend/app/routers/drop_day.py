"""Record Store Day (SPEC.md › Record Store Day; #57): the releases, the shops taking part near
you, your own list and a route for the day. Everything shown comes from files a person loads
(scripts/load_drop_day.py); nothing is guessed about a shop that hasn't told us."""

from collections.abc import Sequence
from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.db import delete_where, get_session
from app.geo import ALLOWED_RADII_MI, display_miles, haversine_mi, within_radius
from app.models import DropDay, DropPick, DropRelease, DropShop, Store, User, ZipCode
from app.route_plan import MOST_STOPS, Shop, in_order, legs, plan
from app.routers.stock import get_now
from app.sessions import current_user, optional_user

router = APIRouter(prefix="/api", tags=["record store day"])

DB = Annotated[Session, Depends(get_session)]
Now = Annotated[datetime, Depends(get_now)]
Me = Annotated[User, Depends(current_user)]
MaybeMe = Annotated[User | None, Depends(optional_user)]
Zip = Annotated[str, Query(pattern=r"^\d{5}$", description="5-digit US ZIP code")]
Radius = Annotated[int, Query(description="Search radius in miles: 10, 25, 50 or 100")]

SHOWN_FROM = timedelta(weeks=6)
# The day isn't over in the US until it's over in Hawaii, ten hours behind UTC.
LAST_US_CLOCK = timedelta(hours=10)


class DropDayView(BaseModel):
    name: str
    day: date
    releases: int  # 0: the list isn't out yet


class DropDayAnswer(BaseModel):
    """`drop_day` is null except from six weeks before the day until it's over."""
    drop_day: DropDayView | None


class DropReleaseView(BaseModel):
    id: int
    artist: str
    title: str
    format: str | None
    details: str | None


class DropShopView(BaseModel):
    store_id: int
    name: str
    phone: str | None
    lat: float
    lng: float
    distance_mi: float
    doors: str | None
    expects: list[int] | None  # release ids; null: the shop hasn't shared its stock


class DropNearest(BaseModel):
    name: str
    distance_mi: float
    radius_mi: int | None  # the smallest radius that reaches it; None past 100 miles


class DropPlan(BaseModel):
    drop_day: DropDayView | None
    zip: str
    radius_mi: int
    releases: list[DropReleaseView]
    picks: list[int]  # your own list, newest first; empty when signed out
    shops: list[DropShopView]  # taking part in range, closest first
    nearest: DropNearest | None  # the closest shop taking part, when none is in range


class DropStop(BaseModel):
    store_id: int
    name: str
    phone: str | None
    lat: float
    lng: float
    leg_mi: float
    doors: str | None
    stock_shared: bool
    picks: list[str]  # titles on your list this shop expects


class DropRoute(BaseModel):
    drop_day: DropDayView | None
    zip: str
    radius_mi: int
    start_lat: float
    start_lng: float
    total_mi: float
    stops: list[DropStop]
    unplaced: list[str]  # titles on your list no stop has said it expects
    nearest: DropNearest | None


def current_day(db: Session, now: datetime) -> DropDay | None:
    """The drop day being shown: the next one, from six weeks before until the day is over."""
    return db.scalar(select(DropDay).where(DropDay.day >= (now - LAST_US_CLOCK).date(),
                                           DropDay.day <= (now + SHOWN_FROM).date())
                     .order_by(DropDay.day).limit(1))


def day_view(db: Session, day: DropDay) -> DropDayView:
    return DropDayView(name=day.name, day=day.day, releases=db.scalar(
        select(func.count()).select_from(DropRelease).where(DropRelease.drop_day_id == day.id)) or 0)


def find_zip(db: Session, code: str, radius: int) -> ZipCode:
    if radius not in ALLOWED_RADII_MI:
        raise HTTPException(422, f"radius must be one of {list(ALLOWED_RADII_MI)}")
    origin = db.get(ZipCode, code)
    if origin is None:
        raise HTTPException(404, "Unknown ZIP code")
    return origin


def shops_near(db: Session, day: DropDay, origin: ZipCode, radius: int):
    """Shops taking part within the radius as (miles, shop), closest first; and the nearest one
    outside it when there are none."""
    taking_part = sorted(((haversine_mi(origin.lat, origin.lng, s.store.lat, s.store.lng), s) for s in db.scalars(
        select(DropShop).join(DropShop.store).where(DropShop.drop_day_id == day.id, Store.active.is_(True))
        .options(joinedload(DropShop.store)))), key=lambda x: (x[0], x[1].store_id))
    near = [x for x in taking_part if within_radius(x[0], radius)]
    if near or not taking_part:
        return near, None
    miles, shop = taking_part[0]
    return [], DropNearest(name=shop.store.name, distance_mi=display_miles(miles),
                           radius_mi=next((r for r in ALLOWED_RADII_MI if within_radius(miles, r)), None))


def picks_of(db: Session, user: User | None, day: DropDay) -> list[DropRelease]:
    if user is None:
        return []
    return list(db.scalars(select(DropRelease).join(DropPick, DropPick.release_id == DropRelease.id)
                           .where(DropPick.user_id == user.id, DropRelease.drop_day_id == day.id)
                           .order_by(DropPick.created_at.desc(), DropPick.id.desc())))


def choose_stops(start: tuple[float, float], shops: Sequence[Shop]) -> tuple[Shop, ...]:
    """Up to four shops: the ones that together expect the most of your picks, then others that
    expect some, then the closest. Shops expecting your picks are visited first, since records sell
    out in the morning; within each part, in the order with the fewest miles."""
    first = plan(start, shops, MOST_STOPS)
    rest = [s for s in shops if s not in first]
    rest.sort(key=lambda s: (-len(s.wishes), s.distance_mi, s.id))
    chosen = [*first, *rest[:MOST_STOPS - len(first)]]
    expecting = in_order(start, [s for s in chosen if s.wishes])
    here = (expecting[-1].lat, expecting[-1].lng) if expecting else start
    return (*expecting, *in_order(here, [s for s in chosen if not s.wishes]))


@router.get("/drop-day", response_model=DropDayAnswer)
def drop_day(db: DB, now: Now) -> DropDayAnswer:
    """For the card on Search: is there a drop day to show?"""
    day = current_day(db, now)
    return DropDayAnswer(drop_day=day_view(db, day) if day else None)


@router.get("/drop-day/plan", response_model=DropPlan)
def drop_plan(db: DB, now: Now, user: MaybeMe, zip: Zip, radius: Radius = 25) -> DropPlan:
    """The whole page: every release, the shops taking part near this ZIP, and your own list."""
    origin = find_zip(db, zip, radius)
    day = current_day(db, now)
    if day is None:
        return DropPlan(drop_day=None, zip=zip, radius_mi=radius, releases=[], picks=[], shops=[], nearest=None)
    releases = db.scalars(select(DropRelease).where(DropRelease.drop_day_id == day.id)).all()
    releases = sorted(releases, key=lambda r: (r.artist.casefold(), r.title.casefold(), r.id))
    near, nearest = shops_near(db, day, origin, radius)
    return DropPlan(
        drop_day=DropDayView(name=day.name, day=day.day, releases=len(releases)), zip=zip, radius_mi=radius,
        releases=[DropReleaseView(id=r.id, artist=r.artist, title=r.title, format=r.format, details=r.details)
                  for r in releases],
        picks=[r.id for r in picks_of(db, user, day)],
        shops=[DropShopView(store_id=s.store_id, name=s.store.name, phone=s.store.phone, lat=s.store.lat,
                            lng=s.store.lng, distance_mi=display_miles(miles), doors=s.doors, expects=s.expects)
               for miles, s in near],
        nearest=nearest)


@router.get("/drop-day/route", response_model=DropRoute)
def drop_route(db: DB, now: Now, user: MaybeMe, zip: Zip, radius: Radius = 25) -> DropRoute:
    """Up to four shops taking part, the ones expecting your picks first."""
    origin = find_zip(db, zip, radius)
    day = current_day(db, now)
    blank = dict(zip=zip, radius_mi=radius, start_lat=origin.lat, start_lng=origin.lng)
    if day is None:
        return DropRoute(**blank, drop_day=None, total_mi=0, stops=[], unplaced=[], nearest=None)
    picks = picks_of(db, user, day)
    wanted = {r.id for r in picks}
    near, nearest = shops_near(db, day, origin, radius)
    by_store = {s.store_id: s for _, s in near}
    start = (origin.lat, origin.lng)
    stops = choose_stops(start, [Shop(id=s.store_id, lat=s.store.lat, lng=s.store.lng, distance_mi=miles,
                                      wishes=frozenset(wanted & set(s.expects or []))) for miles, s in near])
    rounded = [display_miles(leg) for leg in legs(start, stops)]
    expected = set().union(*(s.wishes for s in stops))
    views = []
    for n, stop in enumerate(stops):  # `zip` is the ZIP code here
        shop, store = by_store[stop.id], by_store[stop.id].store
        views.append(DropStop(
            store_id=store.id, name=store.name, phone=store.phone, lat=store.lat, lng=store.lng, leg_mi=rounded[n],
            doors=shop.doors, stock_shared=shop.expects is not None,
            picks=[r.title for r in picks if r.id in stop.wishes]))
    return DropRoute(**blank, drop_day=day_view(db, day), total_mi=round(sum(rounded), 1), stops=views,
                     unplaced=[r.title for r in picks if r.id not in expected], nearest=nearest)


@router.post("/me/drop-day/picks/{release_id}", status_code=204)
def add_pick(release_id: int, user: Me, db: DB, now: Now) -> Response:
    """Adding twice is fine. Only releases of the drop day being shown."""
    day = current_day(db, now)
    release = db.get(DropRelease, release_id)
    if day is None or release is None or release.drop_day_id != day.id:
        raise HTTPException(404, "That release isn't on the list any more")
    user_id = user.id
    if db.scalar(select(DropPick.id).where(DropPick.user_id == user_id, DropPick.release_id == release_id)) is None:
        db.add(DropPick(user_id=user_id, release_id=release_id, created_at=now))
        try:
            db.commit()
        except IntegrityError:  # two quick taps at once: the other one saved it
            db.rollback()
    return Response(status_code=204)


@router.delete("/me/drop-day/picks/{release_id}", status_code=204)
def remove_pick(release_id: int, user: Me, db: DB) -> Response:
    """Removing one that isn't there is fine."""
    delete_where(db, DropPick, DropPick.user_id == user.id, DropPick.release_id == release_id)
    db.commit()
    return Response(status_code=204)

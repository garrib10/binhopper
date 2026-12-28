"""Holds (SPEC.md › Holds; #52).

Shops aren't in the app, so a hold is the collector's own note: "I asked this shop to hold
this copy until …". The app keeps the time, reminds them before it ends, shows when it has
ended, and turns a pickup into a collection copy. Only the collector ever sees their holds.
"""

from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.db import get_session
from app.models import Hold, Pressing, StockListing, Store, User, WishlistItem
from app.routers.handoff import add_from_shop
from app.routers.reports import visible_listing
from app.routers.search import fresh_image
from app.routers.stock import get_now
from app.inventory import visible_inventory
from app.routers.search import visible
from app.sessions import current_user

router = APIRouter(prefix="/api/me/holds", tags=["holds"])

DB = Annotated[Session, Depends(get_session)]
Me = Annotated[User, Depends(current_user)]
Now = Annotated[datetime, Depends(get_now)]

OPEN_LIMIT = 20
LONGEST = timedelta(days=14)  # from when it was made (#249): a hold is the shop's favor
EXTEND_BY = timedelta(days=1)
AGAIN_FOR = timedelta(hours=48)
PAST_SHOWN = 50


class NewHold(BaseModel):
    listing_id: int
    hours: Literal[24, 48, 72, 168] = 48


class Extend(BaseModel):
    hours: Literal[24, 48] = 24


class PickedUp(BaseModel):
    another_copy: bool = False


class HoldAlbum(BaseModel):
    id: int
    title: str
    artist: str
    cover_url: str | None


class HoldStore(BaseModel):
    id: int
    name: str
    area: str | None
    phone: str | None
    lat: float
    lng: float


class HoldView(BaseModel):
    id: int
    state: Literal["held", "expired", "picked_up", "cancelled"]
    album: HoldAlbum
    pressing_note: str | None
    store: HoldStore
    price: float
    condition: str
    held_until: datetime
    created_at: datetime
    closed_at: datetime | None
    listing_id: int | None
    still_listed: bool
    price_now: float | None
    wishlist_item_id: int | None
    copy_id: int | None
    extensions_left: int  # how many more days "Extend a day" can add (rule 4)


class HoldList(BaseModel):
    waiting: list[HoldView]
    past: list[HoldView]


class HoldCount(BaseModel):
    waiting: int


def state(hold: Hold, now: datetime) -> str:
    """Rule 2: held until the time passes, then expired; picked up and cancelled are final."""
    if hold.status == "held":
        return "held" if hold.held_until > now else "expired"
    return hold.status


def extensions_left(hold: Hold, now: datetime) -> int:
    """Rule 4: whole days left before two weeks from when it was made. Holds that were already
    longer when the limit came in keep their end time and get none."""
    if state(hold, now) != "held":
        return 0
    return max(0, (hold.created_at + LONGEST - hold.held_until) // EXTEND_BY)


def _listed(db: Session, hold: Hold, now: datetime) -> StockListing | None:
    """The same copy, if the shop still lists it."""
    if hold.listing_id is None:
        return None
    return db.scalar(select(StockListing).join(StockListing.store).join(StockListing.pressing).where(
        StockListing.id == hold.listing_id, StockListing.quantity > 0, Store.active.is_(True),
        visible_inventory(now), visible(Pressing, now)))


def view(db: Session, hold: Hold, now: datetime) -> dict:
    album, store = hold.pressing.album, hold.store
    listed = _listed(db, hold, now)
    wish = db.scalar(select(WishlistItem.id).where(WishlistItem.user_id == hold.user_id,
                                                   WishlistItem.album_id == album.id).limit(1))
    return {
        "id": hold.id, "state": state(hold, now),
        "album": {"id": album.id, "title": album.title, "artist": album.artist.name,
                  "cover_url": fresh_image(album.cover_url, getattr(album, "cover_fetched_at", None), now)},
        "pressing_note": hold.pressing.variant_note,
        "store": {"id": store.id, "name": store.name, "area": store.area, "phone": store.phone,
                  "lat": store.lat, "lng": store.lng},
        "price": float(hold.price), "condition": hold.condition,
        "held_until": hold.held_until, "created_at": hold.created_at, "closed_at": hold.closed_at,
        "listing_id": hold.listing_id,
        "still_listed": listed is not None,
        "price_now": float(listed.price) if listed is not None else None,
        "wishlist_item_id": wish, "copy_id": hold.copy_id,
        "extensions_left": extensions_left(hold, now),
    }


def own_hold(db: Session, user: User, hold_id: int) -> Hold:
    hold = db.get(Hold, hold_id, options=[joinedload(Hold.store), joinedload(Hold.pressing)])
    if hold is None or hold.user_id != user.id:
        raise HTTPException(404, "Hold not found")
    return hold


@router.post("", status_code=201, response_model=HoldView)
def create(body: NewHold, user: Me, db: DB, now: Now) -> dict:
    """Rule 1: record a hold on a copy that's listed now."""
    listing = visible_listing(db, body.listing_id, now)
    held = db.scalars(select(Hold).where(Hold.user_id == user.id, Hold.status == "held")).all()
    if any(h.listing_id == listing.id and h.held_until > now for h in held):
        raise HTTPException(409, "You already have a hold on this copy")
    if sum(1 for h in held if h.held_until > now) >= OPEN_LIMIT:
        raise HTTPException(422, f"You can have up to {OPEN_LIMIT} holds at once")
    hold = Hold(user_id=user.id, listing_id=listing.id, store_id=listing.store_id, pressing_id=listing.pressing_id,
                price=listing.price, condition=listing.condition, status="held",
                held_until=now + timedelta(hours=body.hours), created_at=now)
    db.add(hold)
    db.commit()
    return view(db, own_hold(db, user, hold.id), now)


@router.get("", response_model=HoldList)
def holds(user: Me, db: DB, now: Now) -> dict:
    """Rule 3: waiting for pickup (soonest first), then the past (newest first)."""
    rows = db.scalars(select(Hold).where(Hold.user_id == user.id)
                      .options(joinedload(Hold.store), joinedload(Hold.pressing))).all()
    waiting = sorted((h for h in rows if state(h, now) == "held"), key=lambda h: h.held_until)
    past = sorted((h for h in rows if state(h, now) != "held"),
                  key=lambda h: h.closed_at or h.held_until, reverse=True)[:PAST_SHOWN]
    return {"waiting": [view(db, h, now) for h in waiting], "past": [view(db, h, now) for h in past]}


@router.get("/count", response_model=HoldCount)
def count(user: Me, db: DB, now: Now) -> dict:
    n = db.scalar(select(func.count()).select_from(Hold).where(
        Hold.user_id == user.id, Hold.status == "held", Hold.held_until > now))
    return {"waiting": n or 0}


@router.get("/{hold_id}", response_model=HoldView)
def one(hold_id: int, user: Me, db: DB, now: Now) -> dict:
    return view(db, own_hold(db, user, hold_id), now)


@router.post("/{hold_id}/extend", response_model=HoldView)
def extend(hold_id: int, body: Extend, user: Me, db: DB, now: Now) -> dict:
    """Rule 4: the shop agreed to longer. Only while it's held, and up to two weeks
    from when it was made."""
    hold = own_hold(db, user, hold_id)
    if state(hold, now) != "held":
        raise HTTPException(409, "This hold has ended. Hold it again instead.")
    until = hold.held_until + timedelta(hours=body.hours)
    if until > hold.created_at + LONGEST:
        raise HTTPException(422, "A hold can last up to two weeks from when you made it. "
                                 "Ask the shop if you need longer.")
    hold.held_until = until
    db.commit()
    return view(db, hold, now)


@router.post("/{hold_id}/again", response_model=HoldView)
def again(hold_id: int, user: Me, db: DB, now: Now) -> dict:
    """Rule 5: an expired hold, held again for 48 hours, while the shop still lists the copy.
    It counts as made now, so it gets its own two weeks (rule 4)."""
    hold = own_hold(db, user, hold_id)
    if state(hold, now) != "expired":
        raise HTTPException(409, "Only an expired hold can be held again")
    listed = _listed(db, hold, now)
    if listed is None:
        raise HTTPException(409, f"{hold.store.name} no longer lists this copy")
    hold.created_at, hold.held_until, hold.price = now, now + AGAIN_FOR, listed.price
    db.commit()
    return view(db, hold, now)


@router.post("/{hold_id}/cancel", response_model=HoldView)
def cancel(hold_id: int, user: Me, db: DB, now: Now) -> dict:
    hold = own_hold(db, user, hold_id)
    if state(hold, now) not in ("held", "expired"):
        raise HTTPException(409, "This hold is already closed")
    hold.status, hold.closed_at = "cancelled", now
    db.commit()
    return view(db, hold, now)


@router.post("/{hold_id}/picked-up")
def picked_up(hold_id: int, body: PickedUp, user: Me, db: DB, now: Now) -> dict:
    """Rule 6: picked up adds the copy to the collection, like "Got it?" (AC-10). Late is fine."""
    hold = own_hold(db, user, hold_id)
    if state(hold, now) not in ("held", "expired"):
        raise HTTPException(409, "This hold is already closed")
    copy = add_from_shop(db, user, hold.pressing, hold.price, hold.condition, hold.store.name, now,
                         body.another_copy)
    hold.status, hold.closed_at, hold.copy_id = "picked_up", now, copy["id"]
    db.commit()
    return {"hold": view(db, hold, now), "copy": copy}

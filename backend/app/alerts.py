"""Alerts and notifications (SPEC.md › Alerts and notifications; #51).

Matching runs when the collector opens the app (the unread count) or the inbox, at most once a
minute each, so alerts work without the background worker. Notifications are in-app only.
"""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.db import delete_where
from app.geo import display_miles, haversine_mi, within_radius
from app.grades import GRADES, grade_rank
from app.inventory import visible_inventory
from app.models import (
    AlertListing, Hold, Notification, Pressing, StockListing, Store, StoreFollow, User, UserSettings, WishlistItem, ZipCode,
)
from app.routers.search import visible

CHECK_EVERY = timedelta(minutes=1)
KEEP_FOR = timedelta(days=90)
NEW_FOR = timedelta(days=14)
REMIND_BEFORE = timedelta(hours=24)
EASTERN = ZoneInfo("America/New_York")
HOLD_ENDED_FOR = timedelta(days=7)  # an older ended hold isn't news any more


def deliver_at(frequency: str, now: datetime) -> datetime:
    """Instantly, or held for the digest: 6 pm Eastern, summer and winter. Weekly goes out on Sunday."""
    if frequency == "instant":
        return now
    local = now.replace(tzinfo=UTC).astimezone(EASTERN)
    at = local.replace(hour=18, minute=0, second=0, microsecond=0)
    if frequency == "weekly":
        at += timedelta(days=(6 - at.weekday()) % 7)  # Sunday
    if at <= local:
        at += timedelta(days=7 if frequency == "weekly" else 1)
    return at.astimezone(UTC).replace(tzinfo=None)


def _name(text: str) -> str:
    """An album or shop name, cut so a whole notification title always fits its column."""
    return text if len(text) <= 200 else text[:199].rstrip() + "…"


def _notify(db: Session, user: User, prefs: UserSettings, kind: str, key: str, title: str, body: str,
            link: str, now: datetime, instant: bool = False) -> None:
    if db.scalar(select(Notification.id).where(Notification.user_id == user.id, Notification.key == key)):
        return
    now = now.replace(microsecond=0)  # MySQL DATETIME rounds, which could put it a moment in the future
    db.add(Notification(user_id=user.id, kind=kind, key=key, title=title, body=body, link=link,
                        created_at=now, deliver_at=now if instant else deliver_at(prefs.notify_frequency or "instant", now)))


def _price(value) -> str:
    return f"${float(value):,.0f}" if float(value) == int(value) else f"${float(value):,.2f}"


def _wish_alerts(db: Session, user: User, prefs: UserSettings, now: datetime) -> None:
    origin = db.get(ZipCode, user.home_zip) if user.home_zip else None
    wishes = db.scalars(select(WishlistItem).where(WishlistItem.user_id == user.id, WishlistItem.alert_on.is_(True))
                        .options(joinedload(WishlistItem.album))).all()
    if origin is None or not wishes:
        return
    for wish in wishes:
        terms = [Pressing.album_id == wish.album_id, StockListing.quantity > 0, Store.active.is_(True),
                 visible_inventory(now), visible(Pressing, now)]
        if wish.pressing_id is not None:
            terms.append(StockListing.pressing_id == wish.pressing_id)
        listings = db.scalars(select(StockListing).join(StockListing.pressing).join(StockListing.store)
                              .where(*terms).options(joinedload(StockListing.store))).all()
        floor = GRADES.index(wish.min_condition) if wish.min_condition else None
        for listing in listings:
            rank = grade_rank(listing.condition)
            if floor is not None and (rank is None or rank < floor):
                continue
            d = haversine_mi(origin.lat, origin.lng, listing.store.lat, listing.store.lng)
            if wish.alert_radius_mi is not None and not within_radius(d, wish.alert_radius_mi):
                continue
            seen = db.scalar(select(AlertListing).where(AlertListing.user_id == user.id,
                                                        AlertListing.listing_id == listing.id))
            under = wish.max_price is None or listing.price <= wish.max_price
            if seen is None:
                seen = AlertListing(user_id=user.id, listing_id=listing.id, first_price=listing.price)
                db.add(seen)
            if under and seen.notified_at is None:
                dropped = wish.max_price is not None and seen.first_price > wish.max_price
                if (prefs.notify_price if dropped else prefs.notify_stock):
                    where = f"{listing.store.name} · {display_miles(d)} mi · {_price(listing.price)} · {listing.condition}"
                    if dropped:
                        _notify(db, user, prefs, "price", f"listing:{listing.id}", f"Price drop on {_name(wish.album.title)}",
                                f"{listing.store.name} dropped it to {_price(listing.price)}, under your "
                                f"{_price(wish.max_price)} alert", f"/albums/{wish.album_id}/stores", now)
                    else:
                        _notify(db, user, prefs, "stock", f"listing:{listing.id}", f"{_name(wish.album.title)} is in stock nearby",
                                where, f"/albums/{wish.album_id}/stores", now)
                seen.notified_at = now


def _store_arrivals(db: Session, user: User, prefs: UserSettings, now: datetime) -> None:
    follows = db.scalars(select(StoreFollow).where(StoreFollow.user_id == user.id)
                         .options(joinedload(StoreFollow.store))).all()
    if not follows:
        return
    wanted = db.scalars(select(WishlistItem).where(WishlistItem.user_id == user.id)).all()
    for follow in follows:
        since = max(follow.checked_at or follow.created_at, now - NEW_FOR)
        follow.checked_at = now
        if not prefs.notify_stores or not follow.store.active:
            continue
        new = db.scalars(select(StockListing).join(StockListing.pressing).where(
            StockListing.store_id == follow.store_id, StockListing.quantity > 0, StockListing.first_seen_at > since,
            StockListing.first_seen_at <= now, visible_inventory(now), visible(Pressing, now))
            .options(joinedload(StockListing.pressing))).all()
        if not new:
            continue
        on_list = sum(1 for listing in new if any(
            w.album_id == listing.pressing.album_id and w.pressing_id in (None, listing.pressing_id) for w in wanted))
        n = len(new)
        _notify(db, user, prefs, "store", f"store:{follow.store_id}:{now.isoformat(timespec='minutes')}",
                f"{_name(follow.store.name)}: {n} new arrival{'' if n == 1 else 's'}",
                f"{on_list} on your wishlist" if on_list else "See what came in",
                f"/stores/{follow.store_id}", now)


def _hold_news(db: Session, user: User, prefs: UserSettings, now: datetime) -> None:
    """Holds rule 7: a reminder the day before a hold ends, and a note once it has ended. Always
    instant: a digest would arrive too late to act on."""
    if prefs.notify_holds is False:
        return
    holds = db.scalars(select(Hold).where(Hold.user_id == user.id, Hold.status == "held",
                                          Hold.held_until > now - HOLD_ENDED_FOR, Hold.held_until <= now + REMIND_BEFORE)
                       .options(joinedload(Hold.store), joinedload(Hold.pressing))).all()
    for hold in holds:
        title, shop = _name(hold.pressing.album.title), hold.store.name
        stamp = hold.held_until.strftime("%Y%m%d%H%M")  # a new end time can remind again
        if hold.held_until > now:
            if hold.held_until - hold.created_at <= REMIND_BEFORE:
                continue  # a hold shorter than a day needs no reminder
            _notify(db, user, prefs, "hold", f"hold-soon:{hold.id}:{stamp}", f"Your hold on {title} ends soon",
                    f"{shop} holds it for less than a day more", "/holds", now, instant=True)
        else:
            _notify(db, user, prefs, "hold", f"hold-ended:{hold.id}:{stamp}", f"Your hold on {title} has ended",
                    f"Hold it again at {shop} or see other shops", f"/holds/{hold.id}", now, instant=True)


def check(db: Session, user: User, prefs: UserSettings, now: datetime) -> None:
    """Find what's new for this collector, at most once a minute."""
    if prefs.notifications_checked_at and now - prefs.notifications_checked_at < CHECK_EVERY:
        return
    # The bell and the inbox ask at the same moment. One looks; the other waits for it here, then
    # starts a new transaction, so it sees what the first one found instead of saving it twice (#311).
    db.refresh(prefs, with_for_update=True)
    if prefs.notifications_checked_at and now - prefs.notifications_checked_at < CHECK_EVERY:
        db.commit()
        return
    prefs.notifications_checked_at = now
    _wish_alerts(db, user, prefs, now)
    _store_arrivals(db, user, prefs, now)
    _hold_news(db, user, prefs, now)
    delete_where(db, Notification, Notification.user_id == user.id, Notification.created_at < now - KEEP_FOR)
    db.commit()

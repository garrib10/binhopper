"""Made-up stock and holds that give one account one of each notification (#311), for checking them by hand.

For local work and STAGING ONLY. It refuses in production, and when the sample shops
(scripts/seed_sample.py) aren't there. Everything it adds is named "Alert test", belongs to the
given account or to its own two shops, and is replaced on the next run.

Run from backend/:  python -m scripts.seed_notifications <username>            (add, or start over)
                    python -m scripts.seed_notifications <username> --remove
"""

import argparse
import os
from datetime import timedelta

from sqlalchemy import delete, select

from app.db import SessionLocal
from app.models import (
    Album, AlertListing, Artist, CollectionItem, Hold, Notification, Pressing, StockListing, StockReport, Store, StoreFollow, User,
    UserSettings, WishlistItem, ZipCode, utcnow,
)

ARTIST = "Alert Test Band"
NEAR, FAR = "Alert Test Shop", "Alert Test Far Shop"
SAMPLE_SHOP = "Spin Cycle Records"
MAX_PRICE, RADIUS_MI, MIN_CONDITION = 30, 25, "VG+"

# album, shop, price, condition, price first seen at (None: never seen), new arrival
STOCK = [
    ("Alert test: in stock", NEAR, 20, "NM", None, True),
    ("Alert test: price drop", NEAR, 22, "NM", 45, False),
    ("Alert test: new arrival", NEAR, 24, "NM", None, True),          # not on the wishlist
    ("Alert test: WRONG, too far", FAR, 20, "NM", None, True),
    ("Alert test: WRONG, too expensive", NEAR, 60, "NM", None, False),
    ("Alert test: WRONG, too worn", NEAR, 20, "G", None, False),
    ("Alert test: WRONG, sold", NEAR, 20, "NM", None, False),
    ("Alert test: hold ends soon", NEAR, 20, "NM", None, False),
    ("Alert test: hold has ended", NEAR, 20, "NM", None, False),
]
NO_ALERT = {"Alert test: new arrival", "Alert test: hold ends soon", "Alert test: hold has ended"}
EXPECTED = [
    "Alert test: in stock is in stock nearby",
    "Price drop on Alert test: price drop",
    f"{NEAR}: 2 new arrivals",
    "Your hold on Alert test: hold ends soon ends soon",
    "Your hold on Alert test: hold has ended has ended",
]


def remove(session, user: User) -> None:
    """Everything a run added. The notifications go too, so the next run can send them again."""
    stores = session.scalars(select(Store.id).where(Store.name.in_([NEAR, FAR]), Store.source == "alert-test")).all()
    albums = session.scalars(select(Album.id).join(Artist).where(Artist.name == ARTIST)).all()
    pressings = session.scalars(select(Pressing.id).where(Pressing.album_id.in_(albums))).all()
    listings = session.scalars(select(StockListing.id).where(StockListing.store_id.in_(stores))).all()
    for note in session.scalars(select(Notification).where(Notification.user_id == user.id)):
        if "Alert test:" in note.title or note.title.startswith(NEAR):
            session.delete(note)
    session.flush()
    for statement in (delete(CollectionItem).where(CollectionItem.pressing_id.in_(pressings)), delete(StockReport).where(StockReport.listing_id.in_(listings)),
                      delete(AlertListing).where(AlertListing.listing_id.in_(listings)), delete(Hold).where(Hold.store_id.in_(stores)),
                      delete(StoreFollow).where(StoreFollow.store_id.in_(stores)), delete(StockListing).where(StockListing.id.in_(listings)),
                      delete(WishlistItem).where(WishlistItem.album_id.in_(albums)), delete(Pressing).where(Pressing.id.in_(pressings)),
                      delete(Album).where(Album.id.in_(albums)), delete(Artist).where(Artist.name == ARTIST),
                      delete(Store).where(Store.id.in_(stores))):
        session.execute(statement)
    session.commit()


def seed(session, username: str, now=None) -> User:
    now = (now or utcnow()).replace(microsecond=0)
    user = account(session, username)
    home = session.get(ZipCode, user.home_zip) if user.home_zip else None
    if home is None:
        raise SystemExit("That account has no home ZIP. Set one in You > Settings, then run this again.")
    remove(session, user)
    artist = Artist(name=ARTIST)
    near = Store(name=NEAR, area="Alert test", lat=home.lat + 0.02, lng=home.lng, source="alert-test")
    far = Store(name=FAR, area="Alert test", lat=home.lat + 0.6, lng=home.lng, source="alert-test")  # about 41 mi
    session.add_all([artist, near, far])
    session.flush()
    shops, copies = {NEAR: near, FAR: far}, {}
    for title, shop, price, condition, first_price, arrival in STOCK:
        album = Album(artist_id=artist.id, title=title, year=2026)
        session.add(album)
        session.flush()
        pressing = Pressing(album_id=album.id, variant_note="Made up")
        session.add(pressing)
        session.flush()
        copies[title] = copy = StockListing(
            store_id=shops[shop].id, pressing_id=pressing.id, price=price, condition=condition, source="manual",
            quantity=0 if title.endswith("sold") else 1, last_verified_at=now, first_seen_at=now if arrival else None)
        session.add(copy)
        session.flush()
        if title not in NO_ALERT:
            session.add(WishlistItem(user_id=user.id, album_id=album.id, created_at=now, alert_on=True,
                                     max_price=MAX_PRICE, alert_radius_mi=RADIUS_MI, min_condition=MIN_CONDITION))
        if first_price is not None:
            session.add(AlertListing(user_id=user.id, listing_id=copy.id, first_price=first_price))
    session.add(StoreFollow(user_id=user.id, store_id=near.id, created_at=now - timedelta(days=1)))
    for title, made, until in (("Alert test: hold ends soon", timedelta(days=-2), timedelta(hours=5)),
                               ("Alert test: hold has ended", timedelta(days=-2), timedelta(hours=-1))):
        copy = copies[title]
        session.add(Hold(user_id=user.id, listing_id=copy.id, store_id=near.id, pressing_id=copy.pressing_id, price=20,
                         condition="NM", status="held", created_at=now + made, held_until=now + until))
    settings = session.get(UserSettings, user.id)
    if settings is not None:
        settings.notifications_checked_at = None  # look the next time the app opens
    session.commit()
    return user


def account(session, username: str) -> User:
    if os.environ.get("RAILWAY_ENVIRONMENT_NAME", "").lower() == "production":
        raise SystemExit("Never in production.")
    if session.scalar(select(Store.id).where(Store.name == SAMPLE_SHOP, Store.osm_id.is_(None)).limit(1)) is None:
        raise SystemExit("The sample shops aren't here, so this may be real data. Nothing changed.")
    user = session.scalar(select(User).where(User.username == username))
    if user is None:
        raise SystemExit("No account has that username. Nothing changed.")
    return user


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("username")
    parser.add_argument("--remove", action="store_true")
    args = parser.parse_args()
    with SessionLocal() as s:
        if args.remove:
            remove(s, account(s, args.username))
            print("Removed the alert test data.")
        else:
            seed(s, args.username)
            print("Open the app. The inbox should have exactly these, and nothing that says WRONG:")
            print("\n".join(f"  - {title}" for title in EXPECTED))

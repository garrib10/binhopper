"""Concurrent sign-ups on real MySQL must not deadlock (#38 follow-up).

InnoDB locks index gaps on UPDATE/DELETE that match nothing; two requests that then
insert into those gaps deadlock (1213). These tests run only in the MySQL
`integration` job (TEST_DATABASE_URL); SQLite has no such locks.
"""

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from starlette.responses import Response

from app.alerts import check
from app.models import (
    Album, Artist, Notification, Pressing, RateLimitHit, StockListing, Store, StoreFollow, User, UserSession, UserSettings, WishlistItem, ZipCode,
)
from app.rate_limit import Limit
from app.routers.me import user_settings
from app.sessions import start_session
from tests.helpers import NOW

pytestmark = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="MySQL only")
THREADS = 16
CALLERS = 6  # fewer than the connection pool, because they hold their connections and wait for each other


def run_together(work):
    with ThreadPoolExecutor(THREADS) as pool:
        return list(pool.map(work, range(THREADS)))


def test_concurrent_new_rate_limit_buckets_do_not_deadlock(integration_engine):
    limit = Limit(f"concurrency-{uuid4().hex[:8]}", 5, timedelta(hours=1))

    def hit(n):
        with Session(integration_engine) as db:
            return limit.record(db, f"203.0.113.{n}", NOW)

    try:
        for _ in range(3):  # new rows, then increments of the same rows
            assert set(run_together(hit)) <= {1, 2, 3}
    finally:
        with integration_engine.begin() as conn:
            conn.execute(delete(RateLimitHit).where(RateLimitHit.bucket.like(f"{limit.name}:%")))


def test_concurrent_sign_ins_do_not_deadlock(integration_engine):
    tag = uuid4().hex[:8]
    with Session(integration_engine) as db:
        users = [User(username=f"conc-{tag}-{n}", email=f"conc-{tag}-{n}@example.com") for n in range(THREADS)]
        db.add_all(users)
        db.commit()
        ids = [u.id for u in users]

    def sign_in(n):
        with Session(integration_engine) as db:
            request = SimpleNamespace(cookies={}, url=SimpleNamespace(scheme="https"))
            start_session(db, db.get(User, ids[n]), request, Response(), NOW)

    try:
        run_together(sign_in)
        run_together(sign_in)  # second round also clears expired/presented sessions
    finally:
        with integration_engine.begin() as conn:
            conn.execute(delete(UserSession).where(UserSession.user_id.in_(ids)))
            conn.execute(delete(User).where(User.id.in_(ids)))


def test_311_the_bell_and_the_inbox_ask_for_news_at_the_same_moment(integration_engine):
    """Opening the inbox sends both requests at once. Each finds the same news: it must be saved
    once, and neither may fail."""
    tag = uuid4().hex[:8]
    with Session(integration_engine) as db:
        db.merge(ZipCode(zip="00311", lat=40.7418, lng=-74.0002))  # not a real one: other tests add theirs
        artist, store = Artist(name=f"conc-{tag}"), Store(name=f"conc-{tag}", lat=40.75, lng=-74.0)
        user = User(username=f"conc-{tag}", email=f"conc-{tag}@example.com", home_zip="00311")
        db.add_all([artist, store, user])
        db.flush()
        album = Album(artist_id=artist.id, title="Blue")
        db.add(album)
        db.flush()
        pressing = Pressing(album_id=album.id)
        db.add(pressing)
        db.flush()
        db.add_all([UserSettings(user_id=user.id, privacy_profile="private", privacy_collection="private", privacy_wishlist="private"),
                    WishlistItem(user_id=user.id, album_id=album.id, created_at=NOW, alert_on=True),
                    StoreFollow(user_id=user.id, store_id=store.id, created_at=NOW - timedelta(days=1)),
                    StockListing(store_id=store.id, pressing_id=pressing.id, price=20, condition="NM", quantity=1, source="manual", first_seen_at=NOW)])
        db.commit()
        user_id, artist_id, store_id, album_id, pressing_id = user.id, artist.id, store.id, album.id, pressing.id
    together = Barrier(CALLERS, timeout=20)

    def look(_):
        with Session(integration_engine) as db:
            me = db.get(User, user_id)
            prefs = user_settings(db, me)
            together.wait()
            check(db, me, prefs, NOW + timedelta(minutes=5))

    try:
        with ThreadPoolExecutor(CALLERS) as pool:
            list(pool.map(look, range(CALLERS)))
        with Session(integration_engine) as db:
            assert sorted(db.scalars(select(Notification.kind).where(Notification.user_id == user_id))) == ["stock", "store"]
    finally:
        with integration_engine.begin() as conn:
            conn.execute(delete(User).where(User.id == user_id))
            conn.execute(delete(StockListing).where(StockListing.store_id == store_id))
            for model, key in ((Pressing, pressing_id), (Album, album_id), (Artist, artist_id), (Store, store_id)):
                conn.execute(delete(model).where(model.id == key))
            conn.execute(delete(ZipCode).where(ZipCode.zip == "00311"))

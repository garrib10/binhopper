"""Privacy sweep (#305): every route under /api/me needs an account, and nobody can reach
another person's things by number. New routes are picked up by themselves."""
import re
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.main import app
from app.models import (Album, Artist, CollectionItem, Hold, Notification, Pressing, StockListing, Store,
                        WishlistItem)
from tests.helpers import NOW, ZIP_10011

PRIVATE = sorted((method, path) for path, methods in app.openapi()["paths"].items()
                 for method in methods if path.startswith("/api/me"))
# Tied to a person, but living elsewhere in the API.
PRIVATE += [("post", "/api/stock/{listing_id}/reports"), ("post", "/api/stores/{store_id}/sightings"),
            ("get", "/api/stores/{store_id}/sighting"), ("get", "/api/discogs/connect"), ("get", "/api/auth/me")]


@pytest.mark.parametrize("method, path", PRIVATE)
def test_private_routes_refuse_signed_out_visitors(client, method, path):
    client.headers["X-Binhopper-CSRF"] = "1"  # so it's the sign-in check that answers, not the CSRF one
    answer = client.request(method, re.sub(r"{\w+}", "1", path), follow_redirects=False)
    assert answer.status_code == 401, f"{method} {path} answered {answer.status_code}"


@pytest.fixture
def owners_things(client, sign_in, session):
    """One of everything that has a number, belonging to someone else; the client is a stranger."""
    owner = sign_in("owner@example.com")
    artist = Artist(name="Joni Mitchell")
    session.add(artist)
    session.flush()
    album = Album(artist_id=artist.id, title="Blue")
    store = Store(name="Spin Cycle Records", lat=ZIP_10011[0], lng=ZIP_10011[1])
    session.add_all([album, store])
    session.flush()
    pressing = Pressing(album_id=album.id, variant_note="Reissue")
    session.add(pressing)
    session.flush()
    listing = StockListing(store_id=store.id, pressing_id=pressing.id, source="manual", price=20,
                           condition="VG+", quantity=1)
    session.add(listing)
    session.flush()
    things = {
        "copy_id": CollectionItem(user_id=owner.id, pressing_id=pressing.id, notes="private note"),
        "item_id": WishlistItem(user_id=owner.id, album_id=album.id),
        "hold_id": Hold(user_id=owner.id, listing_id=listing.id, store_id=store.id, pressing_id=pressing.id, price=20,
                        condition="VG+", status="held", held_until=NOW + timedelta(days=1), created_at=NOW),
        "notification_id": Notification(user_id=owner.id, kind="stock", key="stock:1", title="Blue is in stock nearby",
                                        body="private note", link="/albums/1/stores", created_at=NOW, deliver_at=NOW),
    }
    session.add_all(things.values())
    session.commit()
    ids = {name: thing.id for name, thing in things.items()}
    sign_in("stranger@example.com")
    return ids, things


NUMBERED = [(m, p) for m, p in PRIVATE if re.search(r"{(copy|item|hold|notification)_id}", p)]
# Complete, valid requests: it must be the ownership check that refuses them.
BODIES = {("patch", "/api/me/collection/{copy_id}"): {"pressing_id": 1, "notes": "mine now"},
          ("post", "/api/me/holds/{hold_id}/extend"): {}, ("post", "/api/me/holds/{hold_id}/picked-up"): {},
          ("patch", "/api/me/wishlist/{item_id}"): {"max_price": 1},
          ("post", "/api/me/wishlist/{item_id}/alert"): {"on": True}}


def test_the_numbered_routes_are_all_known():
    """A new kind of numbered thing must be added to the sweep below."""
    numbers = {n for _, p in PRIVATE for n in re.findall(r"{(\w+)}", p)}
    # Shops, listings and releases are public things; following one is your own.
    assert numbers == {"copy_id", "item_id", "hold_id", "notification_id", "store_id", "release_id", "listing_id"}


@pytest.mark.parametrize("method, path", NUMBERED)
def test_someone_elses_things_cannot_be_read_changed_or_deleted(client, session, owners_things, method, path):
    ids, things = owners_things
    session.expire_all()  # as the database keeps them: MySQL rounds times to the second
    before = {name: {c.name: getattr(t, c.name) for c in t.__table__.columns} for name, t in things.items()}
    url = re.sub(r"{(\w+)}", lambda m: str(ids[m[1]]), path)
    answer = client.request(method, url, json=BODIES.get((method, path)))
    assert answer.status_code == 404, answer.text  # the same as one that doesn't exist
    assert "private note" not in answer.text
    session.expire_all()
    for name, thing in things.items():
        row = session.scalar(select(type(thing)).where(type(thing).id == ids[name]))
        assert row is not None and {c.name: getattr(row, c.name) for c in row.__table__.columns} == before[name]

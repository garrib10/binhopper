"""Holds (#52): AC-29 to AC-32."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.main import app
from app.models import Album, Artist, CollectionItem, Hold, Notification, Pressing, StockListing, Store, WishlistItem
from app.routers.stock import get_now
from tests.helpers import NOW


def at(when):
    app.dependency_overrides[get_now] = lambda: when


@pytest.fixture
def world(session, sign_in):
    """A collector who wants Blue, and Second Pressing listing one copy for $24."""
    artist = Artist(name="Joni Mitchell")
    session.add(artist)
    session.flush()
    blue = Album(artist_id=artist.id, title="Blue", year=1971)
    session.add(blue)
    session.flush()
    original = Pressing(album_id=blue.id, variant_note="Original press")
    shop = Store(name="Second Pressing", area="Williamsburg", lat=40.7, lng=-74.0, phone="555-0100")
    session.add_all([original, shop])
    session.flush()
    listing = StockListing(store_id=shop.id, pressing_id=original.id, price=24, condition="VG+", quantity=1,
                           source="manual", first_seen_at=NOW, last_verified_at=NOW)
    session.add(listing)
    user = sign_in()
    wish = WishlistItem(user_id=user.id, album_id=blue.id, pressing_id=None, created_at=NOW)
    session.add(wish)
    session.commit()
    return {"user": user, "blue": blue, "original": original, "shop": shop, "listing": listing, "wish": wish,
            "session": session}


def hold(client, w, hours=48):
    return client.post("/api/me/holds", json={"listing_id": w["listing"].id, "hours": hours})


def test_AC_29_a_hold_on_a_listed_copy_is_held_then_expires(client, world):
    w = world
    at(NOW)
    made = hold(client, w)
    assert made.status_code == 201
    body = made.json()
    assert (body["state"], body["price"], body["condition"], body["store"]["name"], body["album"]["title"]) == (
        "held", 24.0, "VG+", "Second Pressing", "Blue")
    assert body["held_until"].startswith((NOW + timedelta(hours=48)).isoformat()[:16])
    assert body["still_listed"] is True and body["wishlist_item_id"] == w["wish"].id
    assert hold(client, w).status_code == 409                       # one hold per copy
    listing = client.get("/api/me/holds").json()
    assert [h["id"] for h in listing["waiting"]] == [body["id"]] and listing["past"] == []
    assert client.get("/api/me/holds/count").json() == {"waiting": 1}

    at(NOW + timedelta(hours=49))
    later = client.get("/api/me/holds").json()
    assert later["waiting"] == [] and [h["state"] for h in later["past"]] == ["expired"]
    assert client.get("/api/me/holds/count").json() == {"waiting": 0}


def test_AC_29_only_listed_copies_and_only_set_lengths(client, world, session):
    w = world
    assert client.post("/api/me/holds", json={"listing_id": w["listing"].id, "hours": 5}).status_code == 422
    w["listing"].quantity = 0
    session.commit()
    assert hold(client, w).status_code == 404


def test_AC_30_extend_while_held_up_to_two_weeks(client, world):
    w = world
    at(NOW)
    hold_id = hold(client, w, hours=168).json()["id"]
    assert client.post(f"/api/me/holds/{hold_id}/extend", json={"hours": 48}).json()["held_until"].startswith(
        (NOW + timedelta(hours=216)).isoformat()[:16])
    for _ in range(3):
        client.post(f"/api/me/holds/{hold_id}/extend", json={"hours": 48})
    capped = client.post(f"/api/me/holds/{hold_id}/extend", json={"hours": 48})
    assert capped.status_code == 422 and "two weeks" in capped.json()["detail"]
    at(NOW + timedelta(days=15))                                    # ended at 13 days
    assert client.post(f"/api/me/holds/{hold_id}/extend", json={"hours": 24}).status_code == 409


def test_AC_30_the_two_weeks_count_from_when_the_hold_was_made(client, world, session):
    """#249: a day at a time, it used to be possible to extend forever."""
    w = world
    at(NOW)
    made = hold(client, w, hours=168).json()
    assert made["extensions_left"] == 7
    for day in range(1, 8):                                         # one press a day, as time passes
        at(NOW + timedelta(days=day - 1))
        extended = client.post(f"/api/me/holds/{made['id']}/extend", json={"hours": 24}).json()
        assert extended["extensions_left"] == 7 - day
    assert extended["held_until"].startswith((NOW + timedelta(days=14)).isoformat()[:16])  # exactly two weeks is fine
    at(NOW + timedelta(days=10))
    refused = client.post(f"/api/me/holds/{made['id']}/extend", json={"hours": 24})
    assert refused.status_code == 422
    assert refused.json()["detail"] == ("A hold can last up to two weeks from when you made it. "
                                        "Ask the shop if you need longer.")
    assert client.get(f"/api/me/holds/{made['id']}").json()["held_until"] == extended["held_until"]


def test_AC_30_a_hold_already_past_the_limit_keeps_its_end(client, world, session):
    w = world
    at(NOW)
    hold_id = hold(client, w).json()["id"]
    row = session.get(Hold, hold_id)
    row.created_at, row.held_until = NOW - timedelta(days=20), NOW + timedelta(days=3)  # extended before #249
    session.commit()
    view = client.get(f"/api/me/holds/{hold_id}").json()
    assert (view["state"], view["extensions_left"]) == ("held", 0)
    assert view["held_until"].startswith((NOW + timedelta(days=3)).isoformat()[:16])
    assert client.post(f"/api/me/holds/{hold_id}/extend", json={"hours": 24}).status_code == 422


def test_AC_30_hold_it_again_gets_its_own_two_weeks(client, world):
    w = world
    at(NOW)
    hold_id = hold(client, w, hours=168).json()["id"]
    at(NOW + timedelta(days=13))
    assert client.get(f"/api/me/holds/{hold_id}").json()["extensions_left"] == 0  # expired
    assert client.post(f"/api/me/holds/{hold_id}/again").json()["extensions_left"] == 12


def test_AC_30_hold_again_only_when_expired_and_still_listed(client, world, session):
    w = world
    at(NOW)
    hold_id = hold(client, w, hours=24).json()["id"]
    assert client.post(f"/api/me/holds/{hold_id}/again").status_code == 409  # still held
    at(NOW + timedelta(hours=30))
    w["listing"].price = 22
    session.commit()
    again = client.post(f"/api/me/holds/{hold_id}/again").json()
    assert again["state"] == "held" and again["price"] == 22.0
    assert again["held_until"].startswith((NOW + timedelta(hours=78)).isoformat()[:16])

    at(NOW + timedelta(hours=100))
    w["listing"].quantity = 0
    session.commit()
    gone = client.post(f"/api/me/holds/{hold_id}/again")
    assert gone.status_code == 409 and "no longer lists" in gone.json()["detail"]
    assert client.get(f"/api/me/holds/{hold_id}").json()["still_listed"] is False


def test_AC_30_cancel_closes_it(client, world):
    w = world
    at(NOW)
    hold_id = hold(client, w).json()["id"]
    cancelled = client.post(f"/api/me/holds/{hold_id}/cancel").json()
    assert cancelled["state"] == "cancelled" and cancelled["closed_at"]
    assert client.post(f"/api/me/holds/{hold_id}/cancel").status_code == 409
    assert client.post(f"/api/me/holds/{hold_id}/picked-up", json={}).status_code == 409
    assert [h["state"] for h in client.get("/api/me/holds").json()["past"]] == ["cancelled"]


def test_AC_31_picked_up_adds_the_copy_and_leaves_the_wishlist(client, world, session):
    w = world
    at(NOW)
    hold_id = hold(client, w).json()["id"]
    w["listing"].quantity = 0                                       # sold to them: the listing goes
    session.commit()
    done = client.post(f"/api/me/holds/{hold_id}/picked-up", json={}).json()
    assert done["hold"]["state"] == "picked_up" and done["hold"]["copy_id"] == done["copy"]["id"]
    copy = session.get(CollectionItem, done["copy"]["id"])
    assert (float(copy.price_paid), copy.bought_at, copy.media_grade) == (24.0, "Second Pressing", "VG+")
    assert done["copy"]["removed_from_wishlist"] is True
    assert session.scalar(select(WishlistItem).where(WishlistItem.user_id == w["user"].id)) is None


def test_AC_31_a_late_pickup_counts_and_a_second_copy_asks_first(client, world, session):
    w = world
    session.add(CollectionItem(user_id=w["user"].id, pressing_id=w["original"].id, added_at=NOW))
    session.commit()
    at(NOW)
    hold_id = hold(client, w, hours=24).json()["id"]
    at(NOW + timedelta(hours=26))                                   # expired, but they made it
    asked = client.post(f"/api/me/holds/{hold_id}/picked-up", json={})
    assert asked.status_code == 409 and asked.json()["detail"]["copies"] == 1
    assert client.post(f"/api/me/holds/{hold_id}/picked-up", json={"another_copy": True}).status_code == 200


def news(session, user):
    return [(n.kind, n.title, n.link, n.deliver_at) for n in session.scalars(
        select(Notification).where(Notification.user_id == user.id).order_by(Notification.id))]


def test_AC_32_reminder_the_day_before_and_a_note_when_it_ends(client, world, session):
    w = world
    w["user"].settings.notify_frequency = "weekly"                  # holds don't wait for the digest
    session.commit()
    at(NOW)
    hold_id = hold(client, w, hours=72).json()["id"]
    client.get("/api/me/notifications/unread")
    assert news(session, w["user"]) == []

    soon = NOW + timedelta(hours=50)
    at(soon)
    client.get("/api/me/notifications/unread")
    assert news(session, w["user"]) == [("hold", "Your hold on Blue ends soon", "/holds", soon)]

    ended = NOW + timedelta(hours=73)
    at(ended)
    client.get("/api/me/notifications/unread")
    assert news(session, w["user"])[1:] == [("hold", "Your hold on Blue has ended", f"/holds/{hold_id}", ended)]
    at(ended + timedelta(minutes=5))
    client.get("/api/me/notifications/unread")
    assert len(news(session, w["user"])) == 2                       # once each


def test_AC_32_no_reminder_for_a_one_day_hold_or_when_turned_off(client, world, session):
    w = world
    at(NOW)
    hold(client, w, hours=24)
    at(NOW + timedelta(hours=2))
    client.get("/api/me/notifications/unread")
    assert news(session, w["user"]) == []

    assert client.patch("/api/me/settings", json={"notify_holds": False}).json()["notify_holds"] is False
    at(NOW + timedelta(hours=25))
    client.get("/api/me/notifications/unread")
    assert news(session, w["user"]) == []


def test_holds_are_private(client, world, sign_in):
    w = world
    at(NOW)
    hold_id = hold(client, w).json()["id"]
    sign_in("someone@example.com")
    assert client.get(f"/api/me/holds/{hold_id}").status_code == 404
    assert client.post(f"/api/me/holds/{hold_id}/cancel").status_code == 404
    assert client.get("/api/me/holds").json() == {"waiting": [], "past": []}


def test_holds_need_sign_in(client, world):
    client.cookies.clear()
    assert client.get("/api/me/holds").status_code == 401


def test_holds_in_data_download_and_deleted_with_the_account(client, world, session):
    w = world
    at(NOW)
    hold(client, w)
    data = client.get("/api/me/data").json()
    assert [(h["album"], h["shop"], h["status"]) for h in data["holds"]] == [("Blue", "Second Pressing", "held")]
    assert client.delete("/api/me").status_code == 204
    assert session.scalars(select(Hold)).all() == []

"""Alerts and notifications (#51): AC-25 to AC-28."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.alerts import deliver_at
from app.main import app
from app.models import (
    Album, AlertListing, Artist, Notification, Pressing, StockListing, Store, StoreFollow, WishlistItem, ZipCode,
)
from app.routers.stock import get_now
from tests.helpers import NOW, ZIP_10011, point_north


def at(when):
    app.dependency_overrides[get_now] = lambda: when


@pytest.fixture
def world(session, sign_in):
    """A collector at 10011 wanting Blue (any pressing), and shops 3 mi and 40 mi away."""
    session.add(ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]))
    artist = Artist(name="Joni Mitchell")
    session.add(artist)
    session.flush()
    blue, court = Album(artist_id=artist.id, title="Blue", year=1971), Album(artist_id=artist.id, title="Court and Spark")
    session.add_all([blue, court])
    session.flush()
    original, reissue = Pressing(album_id=blue.id, variant_note="Original press"), Pressing(album_id=blue.id, variant_note="Reissue")
    court_lp = Pressing(album_id=court.id, variant_note="LP")
    near = Store(name="Second Pressing", area="Williamsburg", lat=point_north(*ZIP_10011, 3)[0], lng=ZIP_10011[1])
    far = Store(name="Far Out", area="Beacon", lat=point_north(*ZIP_10011, 40)[0], lng=ZIP_10011[1])
    session.add_all([original, reissue, court_lp, near, far])
    session.flush()
    user = sign_in()
    user.home_zip = "10011"
    wish = WishlistItem(user_id=user.id, album_id=blue.id, pressing_id=None, created_at=NOW)
    session.add(wish)
    session.commit()
    return {"user": user, "wish": wish, "blue": blue, "court": court, "original": original, "reissue": reissue,
            "court_lp": court_lp, "near": near, "far": far, "session": session}


def stock(w, store, pressing, price, condition="NM", **extra):
    row = StockListing(store_id=w[store].id, pressing_id=w[pressing].id, price=price, condition=condition, quantity=1,
                       source="manual", first_seen_at=NOW, **extra)
    w["session"].add(row)
    w["session"].commit()
    return row


def alert(client, w, **body):
    return client.post(f"/api/me/wishlist/{w['wish'].id}/alert", json={"on": True, **body})


def inbox(client):
    return client.get("/api/me/notifications").json()


def test_AC_25_a_matching_copy_notifies_once_and_others_never(client, world):
    w = world
    assert alert(client, w, max_price=30, radius_mi=25, min_condition="VG+").status_code == 200
    stock(w, "far", "original", 20)                       # 40 mi: outside the alert's distance
    stock(w, "near", "reissue", 45)                       # over the price
    stock(w, "near", "original", 25, condition="VG")      # below the condition
    at(NOW)
    assert inbox(client)["items"] == []
    stock(w, "near", "original", 29, condition="NM")      # the one that matches
    at(NOW + timedelta(minutes=2))
    first = inbox(client)
    assert [(n["kind"], n["title"], n["body"], n["link"], n["read"]) for n in first["items"]] == [
        ("stock", "Blue is in stock nearby", "Second Pressing · 3.0 mi · $29 · NM", f"/albums/{w['blue'].id}/stores", False)]
    assert first["unread"] == 1
    at(NOW + timedelta(minutes=4))
    assert len(inbox(client)["items"]) == 1               # once, not on every check


def test_AC_25_any_distance_and_the_pressing_rule(client, world, session):
    w = world
    w["wish"].pressing_id = w["reissue"].id
    session.commit()
    alert(client, w, radius_mi=None)
    stock(w, "far", "original", 20)                       # another pressing: never
    stock(w, "far", "reissue", 20)                        # any distance: yes
    at(NOW)
    assert [n["body"] for n in inbox(client)["items"]] == ["Far Out · 40.0 mi · $20 · NM"]


def test_AC_26_a_copy_that_drops_under_the_alert_price_is_a_price_drop(client, world, session):
    w = world
    alert(client, w, max_price=30, radius_mi=25)
    row = stock(w, "near", "original", 40)
    at(NOW)
    assert inbox(client)["items"] == []
    row.price = 22
    session.commit()
    at(NOW + timedelta(minutes=2))
    assert [(n["kind"], n["title"], n["body"]) for n in inbox(client)["items"]] == [
        ("price", "Price drop on Blue", "Second Pressing dropped it to $22, under your $30 alert")]


def test_AC_27_a_followed_shop_tells_its_new_arrivals_once_per_batch(client, world, session):
    w = world
    session.add(StoreFollow(user_id=w["user"].id, store_id=w["near"].id, created_at=NOW - timedelta(days=1)))
    session.commit()
    stock(w, "near", "original", 30)                      # on the wishlist
    stock(w, "near", "court_lp", 18)
    stock(w, "far", "court_lp", 18)                       # not followed
    at(NOW + timedelta(minutes=1))
    items = inbox(client)["items"]
    assert [(n["kind"], n["title"], n["body"], n["link"]) for n in items] == [
        ("store", "Second Pressing: 2 new arrivals", "1 on your wishlist", f"/stores/{w['near'].id}")]
    at(NOW + timedelta(minutes=3))
    assert len(inbox(client)["items"]) == 1


def test_AC_28_settings_choose_kinds_and_hold_digests_until_evening(client, world, session):
    w = world
    assert client.patch("/api/me/settings", json={"notify_stock": False}).json()["notify_stock"] is False
    alert(client, w, radius_mi=25)
    stock(w, "near", "original", 25)
    at(NOW)
    assert inbox(client)["items"] == []                   # wishlist-in-stock turned off
    client.patch("/api/me/settings", json={"notify_stock": True, "notify_frequency": "digest"})
    session.execute(AlertListing.__table__.delete())
    session.commit()
    at(NOW + timedelta(minutes=2))                        # 12:02 UTC: held for the 23:00 UTC digest
    assert inbox(client)["items"] == [] and client.get("/api/me/notifications/unread").json() == {"unread": 0}
    at(NOW.replace(hour=23, minute=1))
    assert [n["title"] for n in inbox(client)["items"]] == ["Blue is in stock nearby"]


def test_deliver_at_for_each_frequency():
    monday_noon = NOW.replace(year=2026, month=12, day=14, hour=12)
    assert deliver_at("instant", monday_noon) == monday_noon
    assert deliver_at("digest", monday_noon) == monday_noon.replace(hour=23)
    assert deliver_at("digest", monday_noon.replace(hour=23, minute=30)) == monday_noon.replace(day=15, hour=23)
    assert deliver_at("weekly", monday_noon) == monday_noon.replace(day=20, hour=23)   # Sunday


def test_reading_one_or_all_and_privacy(client, world, session, sign_in):
    w = world
    alert(client, w, radius_mi=25)
    stock(w, "near", "original", 25)
    stock(w, "near", "reissue", 26)
    at(NOW)
    items = inbox(client)["items"]
    assert client.get("/api/me/notifications/unread").json() == {"unread": 2}
    assert client.post(f"/api/me/notifications/{items[0]['id']}/read").json() == {"unread": 1}
    assert client.post("/api/me/notifications/read").json() == {"unread": 0}
    assert all(n["read"] for n in inbox(client)["items"])
    sign_in("someone-else@example.com")
    assert inbox(client)["items"] == []
    assert client.post(f"/api/me/notifications/{items[0]['id']}/read").status_code == 404
    assert client.post(f"/api/me/wishlist/{w['wish'].id}/alert", json={"on": True}).status_code == 404


def test_an_alert_needs_a_home_zip_and_can_be_turned_off(client, world, session):
    w = world
    w["user"].home_zip = None
    session.commit()
    response = alert(client, w, radius_mi=25)
    assert response.status_code == 422 and "home ZIP" in response.json()["detail"]
    w["user"].home_zip = "10011"
    session.commit()
    assert alert(client, w, max_price=30, radius_mi=None, min_condition="VG").json() == {
        "on": True, "max_price": 30.0, "radius_mi": None, "min_condition": "VG", "home_zip": "10011"}
    item = client.get("/api/me/wishlist").json()["items"][0]
    assert (item["alert_on"], item["max_price"], item["min_condition"]) == (True, 30.0, "VG")  # one source of truth
    assert client.post(f"/api/me/wishlist/{w['wish'].id}/alert", json={"on": False}).json()["on"] is False
    assert alert(client, w, radius_mi=30).status_code == 422


def test_data_download_and_account_deletion_include_notifications(client, world, session):
    w = world
    alert(client, w, radius_mi=25)
    stock(w, "near", "original", 25)
    at(NOW)
    inbox(client)
    data = client.get("/api/me/data").json()
    assert [n["title"] for n in data["notifications"]] == ["Blue is in stock nearby"]
    assert data["wishlist"][0]["alert"] == {"on": True, "radius_mi": 25}
    assert client.delete("/api/me").status_code == 204
    assert session.scalars(select(Notification)).all() == [] and session.scalars(select(AlertListing)).all() == []


def test_news_counts_at_once_even_late_in_a_second(client, world):
    """MySQL rounds DATETIME to whole seconds: 12:00:00.6 would be stored as 12:00:01, after "now"."""
    w = world
    alert(client, w, radius_mi=25)
    stock(w, "near", "original", 25)
    at(NOW + timedelta(minutes=5, microseconds=600_000))
    assert client.get("/api/me/notifications/unread").json() == {"unread": 1}
    assert inbox(client)["items"][0]["created_at"].endswith(":00")


def test_old_inbox_entries_go_after_90_days(client, world, session):
    w = world
    session.add(Notification(user_id=w["user"].id, kind="stock", key="old", title="Old", body="", link="/",
                             created_at=NOW - timedelta(days=91), deliver_at=NOW - timedelta(days=91)))
    session.commit()
    at(NOW)
    assert inbox(client)["items"] == []


def test_saving_an_alert_looks_again_at_once(client, world):
    w = world
    stock(w, "near", "original", 25)
    at(NOW)
    assert inbox(client)["items"] == []                   # no alert yet; checked just now
    alert(client, w, radius_mi=25)
    at(NOW + timedelta(seconds=10))                       # inside the once-a-minute window
    assert [n["title"] for n in inbox(client)["items"]] == ["Blue is in stock nearby"]

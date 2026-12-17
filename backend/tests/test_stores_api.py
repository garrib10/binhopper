"""Store profiles, follow and new arrivals (#53): AC-22, AC-23, AC-24."""

from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select

from app.hours import weekly_hours
from app.inventory import sync_store
from app.models import Album, AlbumGenre, Artist, Pressing, StockListing, Store, StoreFollow, WishlistItem, ZipCode
from tests.helpers import NOW, ZIP_10011, point_north
from tests.test_inventory import listing as discogs_listing, queue_for


@pytest.fixture
def shop(session):
    """A shop 2 mi north of 10011 with five records, of different ages and sources."""
    session.add(ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]))
    artist = Artist(name="Fleetwood Mac")
    session.add(artist)
    session.flush()
    albums = [Album(artist_id=artist.id, title=t, year=1977) for t in ("Rumours", "Tusk", "Mirage", "Tango", "Kiln")]
    session.add_all(albums)
    session.flush()
    session.add_all([AlbumGenre(album_id=a.id, genre=g) for a, g in zip(albums, ["Rock", "Rock", "Pop", "Rock", "Jazz"], strict=True)])
    pressings = [Pressing(album_id=a.id, variant_note="LP") for a in albums]
    other_rumours = Pressing(album_id=albums[0].id, variant_note="180g reissue")
    store = Store(name="Spin Cycle Records", area="Chelsea", lat=point_north(*ZIP_10011, 2)[0], lng=ZIP_10011[1],
                  phone="(212) 555-0101", hours={"text": "Mo-Sa 10:00-20:00; Su off"})
    session.add_all([*pressings, other_rumours, store])
    session.flush()
    rows = {
        "today": StockListing(store_id=store.id, pressing_id=pressings[0].id, price=26, condition="New", quantity=1,
                              source="manual", first_seen_at=NOW - timedelta(hours=2)),
        "week": StockListing(store_id=store.id, pressing_id=pressings[1].id, price=18, condition="VG+", quantity=2,
                             source="manual", first_seen_at=NOW - timedelta(days=7)),
        "old": StockListing(store_id=store.id, pressing_id=pressings[2].id, price=12, condition="VG", quantity=1,
                            source="manual", first_seen_at=NOW - timedelta(days=15)),
        "before_53": StockListing(store_id=store.id, pressing_id=pressings[3].id, price=9, condition="G+", quantity=1,
                                  source="manual", first_seen_at=None),
        # A Discogs listing last synced seven hours ago may not show at all (Nearby stock rule 5).
        "stale_discogs": StockListing(store_id=store.id, pressing_id=pressings[4].id, price=30, condition="NM",
                                      quantity=1, source="discogs", discogs_listing_id=5,
                                      last_synced_at=NOW - timedelta(hours=7), first_seen_at=NOW - timedelta(days=1)),
        "sold": StockListing(store_id=store.id, pressing_id=other_rumours.id, price=40, condition="NM", quantity=0,
                             source="manual", first_seen_at=NOW - timedelta(days=1)),
    }
    session.add_all(rows.values())
    session.commit()
    return {"store": store, "albums": albums, "pressings": pressings, "other_rumours": other_rumours, "rows": rows}


def profile(client, store_id, **params):
    return client.get(f"/api/stores/{store_id}", params=params)


def test_profile_shows_the_shop_its_stock_and_hours(client, shop):
    body = profile(client, shop["store"].id, zip="10011").json()
    assert body["name"] == "Spin Cycle Records" and body["area"] == "Chelsea" and body["distance_mi"] == 2.0
    assert body["hours_week"][0] == [["10:00", "20:00"]] and body["hours_week"][6] == []
    # In stock now: today + week + old + before_53 (quantities 1 + 2 + 1 + 1); not sold, not stale Discogs.
    assert body["in_stock"] == 5
    assert body["top_genres"] == ["Rock", "Pop"]
    assert body["stock_source"] == "reports" and body["following"] is False and body["wishlist_matches"] == []
    assert profile(client, shop["store"].id).json()["distance_mi"] is None


def test_AC_22_new_arrivals_are_in_stock_now_first_seen_in_14_days_newest_first(client, shop):
    titles = [r["title"] for r in profile(client, shop["store"].id).json()["new_arrivals"]]
    # Not "old" (15 days), not "before_53" (no first-seen time), not sold, not a stale Discogs listing.
    assert titles == ["Rumours", "Tusk"]


def test_AC_22_a_shops_first_discogs_sync_is_its_starting_stock_not_new_arrivals(session, client, shop):
    store = shop["store"]
    store.discogs_seller_name = "spin.cycle"
    shop["pressings"][0].discogs_release_id = 123
    session.delete(shop["rows"]["stale_discogs"])   # no Discogs stock yet: the next sync is its first
    session.commit()
    rows = [discogs_listing(1)]
    queue = queue_for(session, lambda request: httpx.Response(200, json={"pagination": {"pages": 1}, "listings": rows}))
    sync_store(queue, store, now=lambda: NOW)
    rows.append(discogs_listing(2))
    sync_store(queue, store, now=lambda: NOW + timedelta(hours=1))
    queue.close()
    seen = dict(session.execute(select(StockListing.discogs_listing_id, StockListing.first_seen_at)
                                .where(StockListing.discogs_listing_id.in_([1, 2]))).all())
    assert seen == {1: None, 2: NOW + timedelta(hours=1)}


def test_AC_24_wishlist_matches_follow_the_pressing_rule(client, shop, session, sign_in):
    user = sign_in()
    rumours, tusk, mirage = shop["albums"][:3]
    session.add_all([
        WishlistItem(user_id=user.id, album_id=rumours.id, pressing_id=shop["other_rumours"].id),  # another pressing
        WishlistItem(user_id=user.id, album_id=tusk.id, pressing_id=None),                        # any pressing
        WishlistItem(user_id=user.id, album_id=mirage.id, pressing_id=shop["pressings"][2].id),  # this pressing
    ])
    session.commit()
    body = profile(client, shop["store"].id).json()
    assert [r["title"] for r in body["wishlist_matches"]] == ["Mirage", "Tusk"]
    assert {r["title"]: r["on_wishlist"] for r in body["new_arrivals"]} == {"Rumours": False, "Tusk": True}


def test_AC_23_follow_is_private_and_needs_an_account(client, shop, session, sign_in):
    store_id = shop["store"].id
    assert client.post(f"/api/me/follows/{store_id}", headers={"X-Binhopper-CSRF": "1"}).status_code == 401
    me = sign_in("me@example.com")
    assert client.post(f"/api/me/follows/{store_id}").status_code == 204
    assert client.post(f"/api/me/follows/{store_id}").status_code == 204      # twice is fine
    assert profile(client, store_id).json()["following"] is True
    sign_in("someone-else@example.com")
    assert profile(client, store_id).json()["following"] is False             # only you see your follows
    assert "follow" not in str(profile(client, store_id).json()).replace("following", "")
    assert session.scalars(select(StoreFollow.user_id)).all() == [me.id]


def test_AC_23_unfollow_data_export_and_account_deletion(client, shop, session, sign_in):
    store_id = shop["store"].id
    sign_in()
    client.post(f"/api/me/follows/{store_id}")
    assert client.get("/api/me/data").json()["following"] == [
        {"shop": "Spin Cycle Records", "area": "Chelsea", "since": NOW.isoformat()}]
    assert client.delete(f"/api/me/follows/{store_id}").status_code == 204
    assert profile(client, store_id).json()["following"] is False
    client.post(f"/api/me/follows/{store_id}")
    assert client.delete("/api/me").status_code == 204
    assert session.scalars(select(StoreFollow)).all() == []


def test_unknown_or_closed_shops_are_not_found(client, shop, session, sign_in):
    assert profile(client, 999).status_code == 404
    shop["store"].active = False
    session.commit()
    assert profile(client, shop["store"].id).status_code == 404
    sign_in()
    assert client.post(f"/api/me/follows/{shop['store'].id}").status_code == 404


def test_a_shop_with_no_stock_makes_no_stock_claim(client, session):
    store = Store(name="Side B", lat=ZIP_10011[0], lng=ZIP_10011[1])
    session.add(store)
    session.commit()
    body = profile(client, store.id).json()
    assert (body["stock_source"], body["in_stock"], body["new_arrivals"], body["hours_week"]) == ("none", 0, [], None)


@pytest.mark.parametrize(("text", "monday", "sunday"), [
    ("Mo-Sa 10:00-20:00; Su off", [["10:00", "20:00"]], []),
    ("Mo,Tu,Th 11:00-19:00; We 15:00-19:00", [["11:00", "19:00"]], []),
    ("Mo-Th 11:00-18:00, Fr-Sa 11:00-19:00, Su 11:00-17:00", [["11:00", "18:00"]], [["11:00", "17:00"]]),
    ("Sa-Mo 12:00-14:00,15:00-18:00", [["12:00", "14:00"], ["15:00", "18:00"]], [["12:00", "14:00"], ["15:00", "18:00"]]),
])
def test_opening_hours_read_the_common_osm_forms(text, monday, sunday):
    week = weekly_hours(text)
    assert (week[0], week[6]) == (monday, sunday)


@pytest.mark.parametrize("text", ["We-Sa 12:00-18:00; Tu by appointment", "24/7", "", None, "Mo 9-5"])
def test_unreadable_hours_are_shown_as_written(text):
    assert weekly_hours(text) is None

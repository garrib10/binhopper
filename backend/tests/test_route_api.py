"""Crate-digging route API (SPEC.md › Crate-digging route; #56)."""

from datetime import timedelta

import pytest
from sqlalchemy import event

from app.models import Album, Artist, Pressing, StockListing, StockReport, Store, WishlistItem, ZipCode
from tests.helpers import NOW, ZIP_10011, point_north

URL = "/api/me/wishlist/route"


@pytest.fixture(autouse=True)
def zip_10011(session):
    session.add(ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]))
    session.commit()


@pytest.fixture
def add(session):
    """add.album("Blue"), add.wish(user, album), add.shop("Spin", 3.2), add.copy(shop, album)."""
    class Add:
        def album(self, title):
            artist = Artist(name=f"{title} artist")
            session.add(artist)
            session.flush()
            album = Album(artist_id=artist.id, title=title, year=1977)
            session.add(album)
            session.flush()
            session.add(Pressing(album_id=album.id, variant_note="Original press"))
            session.commit()
            return album

        def wish(self, user, album, **target):
            item = WishlistItem(user_id=user.id, album_id=album.id, created_at=NOW, **target)
            session.add(item)
            session.commit()
            return item

        def shop(self, name, miles, **more):
            lat, lng = point_north(*ZIP_10011, miles)
            store = Store(name=name, area="Test", lat=lat, lng=lng, **more)
            session.add(store)
            session.commit()
            return store

        def copy(self, store, album, price=25, condition="New", **more):
            values = {"source": "manual", "quantity": 1, "last_synced_at": NOW - timedelta(hours=2), **more}
            values.setdefault("pressing_id", album.pressings[0].id)
            listing = StockListing(store_id=store.id, price=price, condition=condition, **values)
            session.add(listing)
            session.commit()
            return listing

    return Add()


def get(client, **params):
    return client.get(URL, params={"zip": "10011", "radius": 25, **params})


def names(plan):
    return [s["name"] for s in plan["stops"]]


def finds(plan):
    return {s["name"]: [f["title"] for f in s["finds"]] for s in plan["stops"]}


def test_AC_52_fewest_stops_and_most_finds(client, sign_in, add):
    me = sign_in()
    rumours, rain, blue, blonde, low = (add.album(t) for t in ("Rumours", "Purple Rain", "Blue", "Blonde", "Low"))
    for album in (rumours, rain, blue, blonde, low):
        add.wish(me, album)
    spin, second, groove = add.shop("Spin", 3.2), add.shop("Second", 8.7), add.shop("Groove", 21.4)
    add.copy(spin, rumours), add.copy(spin, rain), add.copy(second, blue), add.copy(groove, blonde)
    body = get(client).json()
    assert body["wishlist_count"] == 5 and body["nearest"] is None and body["missing"] == []
    assert (body["start_lat"], body["start_lng"]) == ZIP_10011
    assert names(body["fewest"]) == ["Spin", "Second"] and names(body["most"]) == ["Spin", "Second", "Groove"]
    assert {k: set(v) for k, v in finds(body["most"]).items()} == {
        "Spin": {"Rumours", "Purple Rain"}, "Second": {"Blue"}, "Groove": {"Blonde"}}
    # AC-53: miles between stops add up to the total shown
    assert [s["leg_mi"] for s in body["most"]["stops"]] == [3.2, 5.5, 12.7] and body["most"]["total_mi"] == 21.4
    left = {x["title"]: (x["reason"], x["store_name"], x["distance_mi"]) for x in body["fewest"]["left_out"]}
    assert left == {"Blonde": ("elsewhere", "Groove", 21.4), "Low": ("out_of_stock", None, None)}
    assert [x["title"] for x in body["most"]["left_out"]] == ["Low"]


def test_AC_54_only_copies_that_fit_the_wish(client, sign_in, add, session):
    me = sign_in()
    a, b, c, d = (add.album(t) for t in ("Too dear", "Too worn", "Wrong pressing", "Fits"))
    other = Pressing(album_id=c.id, variant_note="Reissue")
    session.add(other)
    session.commit()
    add.wish(me, a, max_price=20), add.wish(me, b, min_condition="NM"), add.wish(me, c, pressing_id=other.id)
    add.wish(me, d, max_price=20, min_condition="VG+")
    shop = add.shop("Spin", 3)
    add.copy(shop, a, price=20.01), add.copy(shop, b, condition="VG+"), add.copy(shop, c)
    add.copy(shop, d, price=20, condition="VG+")  # exactly the price and grade asked for
    plan = get(client).json()["most"]
    assert finds(plan) == {"Spin": ["Fits"]}
    assert {x["reason"] for x in plan["left_out"]} == {"out_of_stock"} and len(plan["left_out"]) == 3


def test_AC_54_an_unknown_condition_never_passes_a_minimum(client, sign_in, add):
    me, album = sign_in(), add.album("Blue")
    add.wish(me, album, min_condition="G")
    add.copy(add.shop("Spin", 3), album, condition="Unavailable")
    assert get(client).json()["most"] is None


@pytest.mark.parametrize("copy", [
    {"quantity": 0},
    {"source": "discogs", "discogs_listing_id": 5, "last_synced_at": NOW - timedelta(hours=6)},
    {"source": "discogs", "discogs_listing_id": None},
])
def test_AC_54_sold_and_expired_copies_dont_count(client, sign_in, add, copy):
    me, album = sign_in(), add.album("Blue")
    add.wish(me, album)
    add.copy(add.shop("Spin", 3), album, **copy)
    body = get(client).json()
    assert body["fewest"] is None and body["most"] is None and body["nearest"] is None


def test_AC_54_closed_down_shops_dont_count(client, sign_in, add):
    me, album = sign_in(), add.album("Blue")
    add.wish(me, album)
    add.copy(add.shop("Gone", 3, active=False), album)
    assert get(client).json()["most"] is None


def test_AC_54_a_copy_reported_missing_today_is_left_out(client, sign_in, add, session):
    me, blue, low = sign_in(), add.album("Blue"), add.album("Low")
    add.wish(me, blue), add.wish(me, low)
    spin = add.shop("Spin", 3)
    gone = add.copy(spin, blue)
    session.add_all([StockReport(listing_id=gone.id, result="missing", created_at=NOW - timedelta(hours=h)) for h in (1, 2)])
    session.commit()
    body = get(client).json()
    assert body["most"] is None and body["missing"] == ["Blue"]  # nothing else to visit: say why
    add.copy(spin, low)
    body = get(client).json()
    assert finds(body["most"]) == {"Spin": ["Low"]} and body["missing"] == []
    assert body["most"]["left_out"][0]["reason"] == "missing"
    add.copy(add.shop("Second", 5), blue)  # another shop still has it
    assert finds(get(client).json()["most"]) == {"Spin": ["Low"], "Second": ["Blue"]}


def test_AC_54_old_stock_is_flagged_and_a_fresh_copy_is_preferred(client, sign_in, add):
    me, album = sign_in(), add.album("Blue")
    add.wish(me, album)
    spin = add.shop("Spin", 3)
    add.copy(spin, album, price=10, last_synced_at=NOW - timedelta(days=8))
    [find] = get(client).json()["most"]["stops"][0]["finds"]
    assert find["out_of_date"] is True and find["price"] == 10
    add.copy(spin, album, price=30), add.copy(spin, album, price=28)
    [find] = get(client).json()["most"]["stops"][0]["finds"]
    assert find["out_of_date"] is False and find["price"] == 28  # the cheapest of the fresh ones


def test_a_record_two_stops_have_is_listed_once_at_the_cheaper(client, sign_in, add):
    me = sign_in()
    both, a, b = add.album("Both"), add.album("A"), add.album("B")
    for album in (both, a, b):
        add.wish(me, album)
    one, two = add.shop("One", 3), add.shop("Two", 6)
    add.copy(one, a), add.copy(two, b), add.copy(one, both, price=30), add.copy(two, both, price=20)
    plan = get(client).json()["fewest"]
    assert finds(plan)["One"] == ["A"] and set(finds(plan)["Two"]) == {"Both", "B"}


def test_AC_55_nothing_in_range_gives_the_nearest_copy_and_the_radius_that_reaches_it(client, sign_in, add):
    me, album = sign_in(), add.album("Blue")
    add.wish(me, album)
    assert get(client).json()["nearest"] is None  # in no shop at all
    add.copy(add.shop("Far", 130), album)
    assert get(client).json()["nearest"]["radius_mi"] is None  # past the widest search
    add.copy(add.shop("Edge", 25.04), album)  # shows as 25.0, but 25 mi doesn't reach it
    assert get(client).json()["nearest"] == {
        "title": "Blue", "store_name": "Edge", "distance_mi": 25.0, "radius_mi": 50}
    assert names(get(client, radius=50).json()["most"]) == ["Edge"]


def test_AC_02_a_shop_exactly_on_the_radius_counts(client, sign_in, add):
    me, album = sign_in(), add.album("Blue")
    add.wish(me, album)
    add.copy(add.shop("Edge", 10), album)
    assert names(get(client, radius=10).json()["fewest"]) == ["Edge"]


def test_AC_55_an_empty_wishlist(client, sign_in, add):
    sign_in()
    add.copy(add.shop("Spin", 3), add.album("Blue"))
    body = get(client).json()
    assert body["wishlist_count"] == 0
    assert (body["fewest"], body["most"], body["nearest"], body["missing"]) == (None, None, None, [])


def test_AC_13_only_my_own_wishlist(client, sign_in, add):
    other = sign_in("other@example.com")
    album = add.album("Theirs")
    add.wish(other, album)
    add.copy(add.shop("Spin", 3), album)
    sign_in("me@example.com")
    assert get(client).json()["wishlist_count"] == 0 and "Theirs" not in get(client).text


def test_signed_out_is_refused(client):
    assert get(client).status_code == 401


@pytest.mark.parametrize(("params", "status"), [
    ({"zip": "99999"}, 404), ({"zip": "1001"}, 422), ({"zip": "abcde"}, 422), ({"zip": ""}, 422),
    ({"radius": 30}, 422), ({"radius": -10}, 422), ({"radius": "far"}, 422)])
def test_AC_04_bad_zip_or_radius(client, sign_in, params, status):
    sign_in()
    assert get(client, **params).status_code == status


def test_hours_phone_and_the_discogs_link(client, sign_in, add):
    me, album, second = sign_in(), add.album("Blue"), add.album("Low")
    add.wish(me, album), add.wish(me, second)
    add.copy(add.shop("Spin", 3, phone="+1 212 555 0100", hours={"text": "Mo-Sa 11:00-21:00; Su off"}), album,
             source="discogs", discogs_listing_id=77)
    add.copy(add.shop("Second", 5, hours={"text": "by appointment"}), second)
    spin, other = get(client).json()["most"]["stops"]
    assert spin["phone"] == "+1 212 555 0100" and spin["hours_week"][0] == [["11:00", "21:00"]] and spin["hours_week"][6] == []
    assert spin["finds"][0]["discogs_url"] == "https://www.discogs.com/sell/item/77"
    assert other["phone"] is None and other["hours_week"] is None and other["finds"][0]["discogs_url"] is None


def test_a_big_wishlist_takes_the_same_number_of_queries(client, sign_in, add, session):
    me = sign_in()
    shops = [add.shop(f"Shop {i}", i) for i in range(1, 6)]

    def queries(count):
        for i in range(count):
            album = add.album(f"Album {i} of {count}")
            add.wish(me, album)
            add.copy(shops[i % 5], album)
        session.expire_all()
        seen = []
        listen = lambda *args: seen.append(args[2])  # noqa: E731
        event.listen(session.get_bind(), "before_cursor_execute", listen)
        try:
            assert get(client).status_code == 200
        finally:
            event.remove(session.get_bind(), "before_cursor_execute", listen)
        return len([q for q in seen if q.lstrip().upper().startswith("SELECT")])

    few = queries(3)
    assert queries(40) <= few + 1

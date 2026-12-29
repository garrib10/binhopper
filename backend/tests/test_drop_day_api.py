"""Record Store Day API (SPEC.md › Record Store Day; #57). All data is made up."""

from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.main import app
from app.models import DropDay, DropPick, DropRelease, DropShop, Store, ZipCode
from app.route_plan import Shop
from app.routers.drop_day import choose_stops
from app.routers.stock import get_now
from tests.helpers import NOW, ZIP_10011, point_north

DAY = (NOW + timedelta(days=12)).date()
AT = {"zip": "10011", "radius": 25}


@pytest.fixture(autouse=True)
def zip_10011(session):
    session.add(ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]))
    session.commit()


@pytest.fixture
def add(session):
    class Add:
        def day(self, day=DAY):
            row = DropDay(day=day, name="Record Store Day")
            session.add(row)
            session.commit()
            return row

        def release(self, day, title, artist="Someone", **more):
            row = DropRelease(drop_day_id=day.id, key=title.lower().replace(" ", "-"), title=title, artist=artist, **more)
            session.add(row)
            session.commit()
            return row

        def shop(self, day, name, miles, doors=None, expects=None, **store):
            lat, lng = point_north(*ZIP_10011, miles)
            shop = Store(name=name, lat=lat, lng=lng, **store)
            session.add(shop)
            session.flush()
            session.add(DropShop(drop_day_id=day.id, store_id=shop.id, doors=doors,
                                 expects=None if expects is None else [r.id for r in expects]))
            session.commit()
            return shop

    return Add()


def at(moment):
    app.dependency_overrides[get_now] = lambda: moment


def plan(client, **params):
    response = client.get("/api/drop-day/plan", params={**AT, **params})
    assert response.status_code == 200
    return response.json()


def route(client, **params):
    response = client.get("/api/drop-day/route", params={**AT, **params})
    assert response.status_code == 200
    return response.json()


def pick(client, *releases):
    for release in releases:
        assert client.post(f"/api/me/drop-day/picks/{release.id}").status_code == 204


def test_AC_60_shown_from_six_weeks_before_until_the_day_is_over(client, add):
    day = add.day(date(2027, 4, 17))
    add.release(day, "Night Garden")

    def shown(moment):
        at(datetime.fromisoformat(moment))
        answer = client.get("/api/drop-day").json()["drop_day"]
        assert (plan(client)["drop_day"] is not None) == (route(client)["drop_day"] is not None) == (answer is not None)
        return answer

    assert shown("2027-03-05T23:59") is None
    assert shown("2027-03-06T00:00") == {"name": "Record Store Day", "day": "2027-04-17", "releases": 1}
    assert shown("2027-04-17T12:00") is not None
    assert shown("2027-04-18T03:00") is not None  # still the evening of the 17th in the US
    assert shown("2027-04-18T10:00") is None  # over in Hawaii too


def test_AC_60_with_nothing_loaded_or_only_last_years_there_is_no_drop_day(client, add):
    assert client.get("/api/drop-day").json() == {"drop_day": None}
    add.release(add.day(date(NOW.year - 1, 4, 18)), "Old news")
    assert client.get("/api/drop-day").json() == {"drop_day": None}
    body = plan(client)
    assert (body["drop_day"], body["releases"], body["shops"], body["nearest"]) == (None, [], [], None)
    assert route(client)["stops"] == []


def test_AC_60_the_soonest_day_wins(client, add):
    add.day(DAY + timedelta(days=20))
    add.day(DAY)
    assert client.get("/api/drop-day").json()["drop_day"]["day"] == DAY.isoformat()


def test_AC_61_releases_by_artist_and_shops_closest_first_with_only_what_they_told_us(client, add):
    day = add.day()
    garden = add.release(day, "Night Garden", "lowlight Choir", format="2×LP", details="Smoke vinyl")
    demos = add.release(day, "Demos", "Marisol Kane")
    paradise = add.release(day, "Aardvark", "The Velvet Hours")
    add.shop(day, "Groove", 21.4)
    spin = add.shop(day, "Spin", 3.2, "Doors 7 am", [garden, demos], phone="555-0101")
    add.shop(day, "Nothing", 5, None, [])
    add.shop(day, "Edge", 25)
    add.shop(day, "Outside", 25.1)
    add.shop(day, "Closed down", 1, active=False)
    body = plan(client)
    assert body["drop_day"] == {"name": "Record Store Day", "day": DAY.isoformat(), "releases": 3}
    assert [r["title"] for r in body["releases"]] == ["Night Garden", "Demos", "Aardvark"]
    assert body["releases"][0] == {"id": garden.id, "artist": "lowlight Choir", "title": "Night Garden", "format": "2×LP", "details": "Smoke vinyl"}
    assert body["releases"][2]["id"] == paradise.id and body["releases"][2]["format"] is None
    assert [(s["name"], s["distance_mi"], s["doors"], s["expects"]) for s in body["shops"]] == [
        ("Spin", 3.2, "Doors 7 am", [garden.id, demos.id]), ("Nothing", 5.0, None, []), ("Groove", 21.4, None, None), ("Edge", 25.0, None, None)]
    assert (body["shops"][0]["store_id"], body["shops"][0]["phone"]) == (spin.id, "555-0101")
    assert body["nearest"] is None and body["picks"] == []


def test_AC_61_before_the_list_is_out_shops_still_show(client, add):
    add.shop(add.day(), "Spin", 3)
    body = plan(client)
    assert body["drop_day"]["releases"] == 0 and body["releases"] == [] and len(body["shops"]) == 1


@pytest.mark.parametrize(("miles", "radius"), [(30, 50), (80, 100), (140, None)])
def test_AC_61_no_shop_in_range_names_the_nearest_and_the_radius_that_reaches_it(client, add, miles, radius):
    day = add.day()
    add.shop(day, "Far", miles)
    add.shop(day, "Further", miles + 1)
    expected = {"name": "Far", "distance_mi": float(miles), "radius_mi": radius}
    assert plan(client)["shops"] == [] and plan(client)["nearest"] == expected
    assert route(client)["stops"] == [] and route(client)["nearest"] == expected


@pytest.mark.parametrize("path", ["plan", "route"])
def test_AC_61_bad_places_are_refused(client, add, path):
    add.day()
    url = f"/api/drop-day/{path}"
    assert client.get(url, params={"zip": "99999"}).status_code == 404
    assert client.get(url, params={"zip": "abc"}).status_code == 422
    assert client.get(url).status_code == 422
    assert client.get(url, params={"zip": "10011", "radius": 30}).status_code == 422


def test_AC_62_my_list_is_saved_private_and_forgiving(client, sign_in, add, session):
    day = add.day()
    a, b = add.release(day, "Night Garden"), add.release(day, "Demos")
    url = f"/api/me/drop-day/picks/{a.id}"
    client.headers["X-Binhopper-CSRF"] = "1"
    assert client.post(url).status_code == 401 and client.delete(url).status_code == 401
    sign_in()
    pick(client, a, a)  # twice is fine
    at(NOW + timedelta(minutes=1))
    pick(client, b)
    assert plan(client)["picks"] == [b.id, a.id]  # newest first
    assert client.delete(url).status_code == 204 and client.delete(url).status_code == 204
    assert plan(client)["picks"] == [b.id]
    sign_in("someone.else@example.com")
    assert plan(client)["picks"] == []
    client.delete(f"/api/me/drop-day/picks/{b.id}")
    assert session.scalar(select(func.count()).select_from(DropPick)) == 1  # not someone else's to remove
    client.cookies.clear()
    assert plan(client)["picks"] == []


def test_AC_62_only_releases_of_the_day_being_shown_can_be_added(client, sign_in, add):
    sign_in()
    old = add.release(add.day(date(NOW.year - 1, 4, 18)), "Old news")
    assert client.post(f"/api/me/drop-day/picks/{old.id}").status_code == 404
    add.day()
    assert client.post(f"/api/me/drop-day/picks/{old.id}").status_code == 404
    assert client.post("/api/me/drop-day/picks/999999").status_code == 404
    assert client.post("/api/me/drop-day/picks/abc").status_code == 422


def test_AC_62_my_list_is_in_the_download_and_goes_with_the_account(client, sign_in, add, session):
    release = add.release(add.day(), "Night Garden", "Lowlight Choir")
    sign_in()
    pick(client, release)
    assert client.get("/api/me/data").json()["record_store_day"] == [
        {"day": DAY.isoformat(), "title": "Night Garden", "artist": "Lowlight Choir", "added": NOW.isoformat()}]
    assert client.delete("/api/me").status_code == 204
    assert session.scalar(select(func.count()).select_from(DropPick)) == 0
    assert session.scalar(select(func.count()).select_from(DropRelease)) == 1


def test_AC_63_shops_expecting_your_picks_come_first_then_the_closest(client, sign_in, add):
    day = add.day()
    a, b, c = (add.release(day, t) for t in ("Night Garden", "Demos", "Nobody has it"))
    add.shop(day, "Close", 1)
    add.shop(day, "Also close", 2, expects=[])
    add.shop(day, "Has Demos", 9, "Doors 8 am", [b])
    add.shop(day, "Has Garden", 6, expects=[a])
    add.shop(day, "Further", 12)
    sign_in()
    pick(client, a, b, c)
    body = route(client)
    assert [(s["name"], s["picks"], s["stock_shared"]) for s in body["stops"]] == [
        ("Has Garden", ["Night Garden"], True), ("Has Demos", ["Demos"], True), ("Also close", [], True), ("Close", [], False)]
    assert body["unplaced"] == ["Nobody has it"]
    assert [s["leg_mi"] for s in body["stops"]] == [6.0, 3.0, 7.0, 1.0] and body["total_mi"] == 17.0
    assert (body["start_lat"], body["start_lng"]) == ZIP_10011 and body["stops"][1]["doors"] == "Doors 8 am"


def test_AC_63_signed_out_or_with_no_picks_its_the_closest_four(client, sign_in, add):
    day = add.day()
    release = add.release(day, "Night Garden")
    for miles in (9, 2, 7, 4, 5):
        add.shop(day, f"{miles} mi", miles, expects=[release])
    for signed_in in (False, True):
        if signed_in:
            sign_in()
        body = route(client)
        assert [s["name"] for s in body["stops"]] == ["2 mi", "4 mi", "5 mi", "7 mi"]
        assert body["unplaced"] == [] and all(s["picks"] == [] for s in body["stops"])


def shop(n, miles, *wishes):
    lat, lng = point_north(*ZIP_10011, miles)
    return Shop(id=n, lat=lat, lng=lng, distance_mi=miles, wishes=frozenset(wishes))


def test_AC_63_choosing_stops():
    def ids(*shops):
        return [s.id for s in choose_stops(ZIP_10011, shops)]

    assert ids() == [] and ids(shop(1, 3)) == [1]
    # Three shops cover every pick; the fourth is another that expects one, before a closer one that doesn't.
    assert ids(shop(1, 1), shop(2, 5, 1), shop(3, 6, 2), shop(4, 7, 3), shop(5, 20, 1)) == [2, 3, 4, 5]
    # Never more than four, and the ones covering the most picks win.
    assert ids(shop(1, 1, 1), shop(2, 2, 2), shop(3, 3, 3), shop(4, 4, 4), shop(5, 9, 4, 5)) == [1, 2, 3, 5]


def test_AC_62_two_quick_taps_save_one_pick(client, sign_in, add, session, monkeypatch):  # #305
    sign_in()
    release = add.release(add.day(), "Live at Home")
    pick(client, release)
    real = session.scalar

    def not_saved_yet(statement, *args, **kwargs):  # what the second tap sees: nothing saved yet
        return None if "drop_picks" in str(statement) else real(statement, *args, **kwargs)
    monkeypatch.setattr(session, "scalar", not_saved_yet)
    pick(client, release)  # answers as usual, not with an error
    monkeypatch.undo()
    assert session.scalar(select(func.count()).select_from(DropPick)) == 1

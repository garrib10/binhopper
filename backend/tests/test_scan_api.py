"""Barcode scan (#50, #247): AC-33, AC-34 and AC-42 to AC-44. Discogs is always a fake transport."""

from datetime import timedelta

import httpx
import pytest
from sqlalchemy import func, select

from app import barcode_lookup
from app.discogs import RequestQueue
from app.main import app
from app.models import (Album, Artist, BarcodeMiss, CatalogJob, CollectionItem, DiscogsCall, Pressing, WishlistItem)
from app.routers import scan
from app.routers.stock import get_now
from tests.helpers import NOW


@pytest.fixture
def catalog(session):
    artist = Artist(name="Joni Mitchell")
    session.add(artist)
    session.flush()
    blue, court = Album(artist_id=artist.id, title="Blue", year=1971), Album(artist_id=artist.id, title="Court and Spark")
    session.add_all([blue, court])
    session.flush()
    original = Pressing(album_id=blue.id, label="Reprise", variant_note="Original press", catalog_no="MS 2038",
                        barcode="0 7599-27199-2 3", barcode_digits="075992719923")
    reissue = Pressing(album_id=blue.id, label="Rhino", variant_note="2022 reissue", barcode_digits="0081227882021")
    court_lp = Pressing(album_id=court.id, variant_note="LP", barcode_digits="075992719923")  # a shared code
    session.add_all([original, reissue, court_lp])
    session.commit()
    return {"blue": blue, "court": court, "original": original, "reissue": reissue, "court_lp": court_lp,
            "session": session}


def test_AC_33_a_barcode_finds_its_pressing_however_it_is_written(client, catalog):
    c = catalog
    for code in ("075992719923", "0075992719923", "0-75992-71992-3"):  # UPC, its EAN form, with dashes
        found = client.get(f"/api/barcode/{code}").json()
        assert [(m["album"]["title"], m["pressing"]["note"]) for m in found["matches"]] == [
            ("Blue", "Original press"), ("Court and Spark", "LP")]
    first = client.get("/api/barcode/075992719923").json()["matches"][0]
    assert first["pressing"] == {"id": c["original"].id, "note": "Original press", "label": "Reprise", "format": "LP",
                                 "catalog_no": "MS 2038"}
    assert first["album"]["artist"] == "Joni Mitchell" and first["owned"] == [] and first["on_wishlist"] is False
    # a 13-digit EAN stored with its leading 0 is found by the 12-digit UPC too
    assert [m["pressing"]["note"] for m in client.get("/api/barcode/081227882021").json()["matches"]] == ["2022 reissue"]


def test_AC_33_signed_in_it_says_what_you_own_and_want(client, catalog, sign_in):
    c = catalog
    user = sign_in()
    s = c["session"]
    s.add(CollectionItem(user_id=user.id, pressing_id=c["original"].id, media_grade="VG+", sleeve_grade="VG", added_at=NOW))
    s.add(WishlistItem(user_id=user.id, album_id=c["court"].id, pressing_id=None, created_at=NOW))
    s.commit()
    blue, court = client.get("/api/barcode/075992719923").json()["matches"]
    assert [(o["media_grade"], o["sleeve_grade"]) for o in blue["owned"]] == [("VG+", "VG")]
    assert blue["on_wishlist"] is False and court["on_wishlist"] is True and court["owned"] == []


def test_AC_34_no_match_and_bad_codes(client, catalog):
    assert client.get("/api/barcode/012345678905").json() == {
        "code": "012345678905", "matches": [], "discogs": None}  # no Discogs token on this server
    assert client.get("/api/barcode/1234").status_code == 422
    assert client.get("/api/barcode/not-a-code").status_code == 422


def test_stale_catalog_rows_are_not_matched(client, catalog):
    c = catalog
    c["original"].api_fetched_at = NOW - timedelta(hours=7)
    c["session"].commit()
    assert [m["album"]["title"] for m in client.get("/api/barcode/075992719923").json()["matches"]] == ["Court and Spark"]


RUMOURS = "093624979357"  # the owner's copy: 0 93624 97935 7


class FakeDiscogs:
    """Answers the two endpoints a scan uses, and records what was asked."""

    def __init__(self):
        self.asked, self.failure = [], None
        self.results = [
            {"id": 501, "master_id": 77, "title": "Fleetwood Mac - Rumours", "year": "2009", "format": ["Vinyl", "LP", "Album"],
             "formats": [{"name": "Vinyl", "qty": "1", "text": "180g", "descriptions": ["LP", "Album", "Reissue"]}],
             "label": ["Warner Bros. Records", "Reprise"], "catno": "517787-1", "cover_image": "https://i.discogs.com/search.jpg",
             "barcode": ["BSK-1-3010 LW1", "0 93624 97935 7"]},
            {"id": 502, "master_id": 77, "title": "Fleetwood Mac - Rumours", "format": ["Vinyl", "LP", "Repress"],
             "label": ["Warner Records"], "catno": "517787-1", "barcode": ["093624979357"]},
            {"id": 503, "master_id": 77, "title": "Fleetwood Mac - Rumours", "format": ["CD", "Album"], "barcode": ["093624979357"]}]
        self.master = {"id": 77, "title": "Rumours", "year": 1977, "artists": [{"id": 9, "name": "Fleetwood Mac"}],
                       "genres": ["Rock"], "tracklist": [{"position": "A1", "title": "Second Hand News"}],
                       "images": [{"uri": "https://i.discogs.com/rumours.jpg"}]}

    def __call__(self, request):
        self.asked.append(request.url.path + ("?" + request.url.query.decode() if request.url.query else ""))
        if self.failure is not None:
            return self.failure(request)
        if request.url.path == "/database/search":
            return httpx.Response(200, json={"results": self.results})
        if request.url.path == "/masters/77":
            return httpx.Response(200, json=self.master)
        if request.url.path == "/releases/601":
            return httpx.Response(200, json={**self.master, "id": 601, "title": "Private press", "artists": [{"id": 10, "name": "Local Band"}]})
        return httpx.Response(404, json={})


@pytest.fixture
def discogs(client, session):
    fake = FakeDiscogs()

    def never_wait(_):
        raise AssertionError("a scan must not wait for Discogs")

    def queue():
        q = RequestQueue(session, "test-only", "Binhopper/test", transport=httpx.MockTransport(fake), sleep=never_wait, patient=False)
        yield q
        q.close()

    app.dependency_overrides[scan.get_scan_queue] = queue
    return fake


def scan_it(client, code=RUMOURS):
    response = client.get(f"/api/barcode/{code}")
    assert response.status_code == 200
    return response.json()


def test_AC_42_a_barcode_only_discogs_knows_is_found_and_saved(client, session, discogs, sign_in):
    sign_in()
    found = scan_it(client, "0 93624 97935 7")
    assert found["discogs"] is None
    assert [m["pressing"] | {"id": 0} for m in found["matches"]] == [
        {"id": 0, "note": "LP, Album, Reissue, 180g", "label": "Warner Bros. Records", "format": "LP", "catalog_no": "517787-1"},
        {"id": 0, "note": "LP, Repress", "label": "Warner Records", "format": "LP", "catalog_no": "517787-1"}]  # no CD
    assert found["matches"][0]["album"] | {"id": 0} == {"id": 0, "title": "Rumours", "year": 1977, "artist": "Fleetwood Mac",
                                                        "cover_url": "https://i.discogs.com/rumours.jpg"}
    assert discogs.asked == [f"/database/search?barcode={RUMOURS}&type=release", "/masters/77"]  # one album, one lookup

    saved = session.scalars(select(Pressing).order_by(Pressing.discogs_release_id)).all()
    assert [(p.discogs_release_id, p.barcode, p.barcode_digits, p.api_fetched_at is not None) for p in saved] == [
        (501, "0 93624 97935 7", RUMOURS, True), (502, RUMOURS, RUMOURS, True)]
    assert saved[0].album.tracklist == [{"position": "A1", "title": "Second Hand News"}]
    jobs = set(session.execute(select(CatalogJob.kind, CatalogJob.discogs_id)).all())
    assert {("releases", 501), ("releases", 502), ("masters", 77)} <= jobs  # the worker keeps them fresh

    # From then on it's in the catalog: no more calls, and it can be added like any other.
    assert len(scan_it(client, "0" + RUMOURS)["matches"]) == 2 and len(discogs.asked) == 2
    added = client.post("/api/me/collection", json={"pressing_id": found["matches"][0]["pressing"]["id"]})
    assert added.status_code == 201
    assert scan_it(client)["matches"][0]["owned"][0]["id"] == added.json()["id"]


def test_AC_42_after_six_hours_the_saved_rows_are_asked_for_again(client, session, discogs, sign_in):
    sign_in()
    scan_it(client)
    for row in [*session.scalars(select(Pressing)), *session.scalars(select(Album))]:
        row.api_fetched_at -= timedelta(hours=7)
    session.commit()
    assert len(scan_it(client)["matches"]) == 2
    assert discogs.asked[2:] == [f"/database/search?barcode={RUMOURS}&type=release", "/masters/77"]
    assert session.scalar(select(func.count()).select_from(Pressing)) == 2  # refreshed, not doubled


def test_AC_42_a_release_without_a_master_and_an_album_already_in_the_catalog(client, session, discogs, sign_in):
    sign_in()
    artist = Artist(name="Fleetwood Mac", discogs_artist_id=9)
    session.add(artist)
    session.flush()
    session.add(Album(artist_id=artist.id, title="Rumours (dump)", year=1977, discogs_master_id=77))
    session.commit()
    discogs.results = [{**discogs.results[1], "id": 601, "master_id": 0}, discogs.results[1]]
    found = scan_it(client)["matches"]
    assert [(m["album"]["title"], m["album"]["artist"]) for m in found] == [
        ("Private press", "Local Band"), ("Rumours (dump)", "Fleetwood Mac")]  # monthly-dump rows aren't overwritten
    assert "/masters/77" not in discogs.asked


def test_AC_43_an_empty_answer_is_remembered_for_24_hours(client, session, discogs, sign_in):
    sign_in()
    discogs.results = [discogs.results[2]]  # only a CD
    assert scan_it(client) == {"code": RUMOURS, "matches": [], "discogs": "none"}
    assert scan_it(client, "0" + RUMOURS)["discogs"] == "none"  # its EAN form is the same barcode
    assert len(discogs.asked) == 1
    miss = session.scalar(select(BarcodeMiss))
    assert miss.code == RUMOURS
    app.dependency_overrides[get_now] = lambda: NOW + timedelta(hours=23, minutes=59)
    scan_it(client)
    assert len(discogs.asked) == 1
    discogs.results = FakeDiscogs().results  # someone added it to Discogs meanwhile
    app.dependency_overrides[get_now] = lambda: NOW + timedelta(hours=24)
    # The session lasts 30 days, so the same sign-in still counts.
    assert len(scan_it(client)["matches"]) == 2


BOOTLEG = {"id": 700, "master_id": 77, "title": "Fleetwood Mac - Rumours", "format": ["Vinyl", "LP", "Unofficial Release"],
           "label": ["Not On Label"], "barcode": [RUMOURS]}


def test_AC_42_bootlegs_are_left_out_and_do_not_crowd_out_the_real_ones(client, session, discogs, sign_in):
    sign_in()
    only_in_formats = {**BOOTLEG, "id": 699, "format": ["Vinyl", "LP"],
                       "formats": [{"name": "Vinyl", "descriptions": ["LP", "Unofficial Release"]}]}
    discogs.results = [only_in_formats, *({**BOOTLEG, "id": 700 + n} for n in range(12)), *discogs.results]
    assert [m["pressing"]["label"] for m in scan_it(client)["matches"]] == ["Warner Bros. Records", "Warner Records"]
    assert set(session.scalars(select(Pressing.discogs_release_id))) == {501, 502}  # not saved either


def test_AC_43_a_barcode_with_only_bootlegs_is_no_match(client, session, discogs, sign_in):
    sign_in()
    discogs.results = [BOOTLEG]
    assert scan_it(client) == {"code": RUMOURS, "matches": [], "discogs": "none"}
    assert session.scalar(select(func.count()).select_from(Pressing)) == 0


def test_AC_33_a_bootleg_already_in_the_catalog_is_not_matched(client, catalog):
    c = catalog
    c["court_lp"].variant_note = "LP, Album, Unofficial Release"
    c["original"].variant_note = None  # no note at all still matches
    c["session"].commit()
    assert [m["album"]["title"] for m in client.get("/api/barcode/075992719923").json()["matches"]] == ["Blue"]


def time_out(request):
    raise httpx.ReadTimeout("slow", request=request)


@pytest.mark.parametrize("failure", [
    time_out,
    lambda request: httpx.Response(429, json={}),
    lambda request: httpx.Response(503, json={}),
    lambda request: httpx.Response(200, text="<html>maintenance</html>"),
    lambda request: httpx.Response(200, json={"message": "unexpected"}),
], ids=["timeout", "rate-limited", "down", "not-json", "unexpected"])
def test_AC_44_a_failure_says_so_without_waiting_and_is_not_remembered(client, session, discogs, sign_in, failure):
    sign_in()
    discogs.failure = failure
    assert scan_it(client) == {"code": RUMOURS, "matches": [], "discogs": "unavailable"}
    assert session.scalar(select(func.count()).select_from(BarcodeMiss)) == 0
    discogs.failure = None
    assert len(scan_it(client)["matches"]) == 2  # the next scan tries again


def test_AC_44_out_of_calls_or_out_of_time_or_over_the_account_limit(client, session, discogs, sign_in, monkeypatch):
    from app.models import utcnow
    sign_in()
    session.add_all([DiscogsCall(reserved_at=utcnow()) for _ in range(60)])  # the worker used this minute's calls
    session.commit()
    assert scan_it(client)["discogs"] == "unavailable" and discogs.asked == []
    for call in session.scalars(select(DiscogsCall)):
        session.delete(call)
    session.commit()

    with monkeypatch.context() as patch:
        patch.setattr(barcode_lookup, "BUDGET", -1)  # the search used up the time: no second call
        assert scan_it(client)["discogs"] == "unavailable" and len(discogs.asked) == 1
    assert session.scalar(select(func.count()).select_from(Album)) == 0

    monkeypatch.setattr(scan.DISCOGS_SCANS, "limit", 0)
    assert scan_it(client)["discogs"] == "unavailable" and len(discogs.asked) == 1


def test_AC_42_signed_out_checks_the_catalog_only(client, discogs, catalog):
    assert scan_it(client) == {"code": RUMOURS, "matches": [], "discogs": "sign_in"}
    assert scan_it(client, "075992719923")["discogs"] is None  # found here: nothing to offer
    assert discogs.asked == []

"""Estimated value and "you paid" (SPEC.md › Collection rule 5; #55). Discogs is always a fake."""

import json
import logging

import httpx
import pytest
from sqlalchemy import select

from app.config import Settings, settings
from app.discogs import RequestQueue
from app.main import app
from app.models import Album, Artist, DiscogsCall, Pressing, utcnow
from app.routers import collection
from app.routers.scan import get_scan_queue

URL = "/api/me/collection"
PRICES = {"Mint (M)": {"currency": "USD", "value": 60.0}, "Near Mint (NM or M-)": {"currency": "USD", "value": 48.126},
          "Very Good Plus (VG+)": {"currency": "USD", "value": 32.5}, "Very Good (VG)": {"currency": "USD", "value": 20},
          "Good Plus (G+)": {"currency": "USD", "value": 9.0}, "Good (G)": {"currency": "USD", "value": 6.0},
          "Fair (F)": {"currency": "USD", "value": 4.0}, "Poor (P)": {"currency": "USD", "value": 2.0}}


class FakeDiscogs:
    def __init__(self):
        self.asked, self.answer = [], lambda request: httpx.Response(200, json=PRICES)

    def __call__(self, request):
        self.asked.append(str(request.url))
        return self.answer(request)


@pytest.fixture
def discogs(client, session, monkeypatch):
    fake = FakeDiscogs()
    monkeypatch.setattr(settings, "discogs_token", "test-only")
    monkeypatch.setattr(settings, "discogs_price_estimates", True)

    def never_wait(_):
        raise AssertionError("a page must not wait for Discogs")

    def queue():
        q = RequestQueue(session, "test-only", "Binhopper/test", transport=httpx.MockTransport(fake), sleep=never_wait, patient=False)
        yield q
        q.close()

    app.dependency_overrides[get_scan_queue] = queue
    return fake


@pytest.fixture
def pressings(session):
    artist = Artist(name="Miles Davis")
    session.add(artist)
    session.flush()
    album = Album(artist_id=artist.id, title="Kind of Blue", year=1959)
    session.add(album)
    session.flush()
    rows = [Pressing(album_id=album.id, variant_note="180g reissue", format="LP", discogs_release_id=501),
            Pressing(album_id=album.id, variant_note="Added by hand", format="LP")]
    session.add_all(rows)
    session.commit()
    return rows


def add(client, pressing, **details):
    response = client.post(URL, json={"pressing_id": pressing.id, "another_copy": True, **details})
    assert response.status_code == 201
    return response.json()["id"]


def value(client, copy_id):
    response = client.get(f"{URL}/{copy_id}/value")
    assert response.status_code == 200
    return response.json()


@pytest.mark.parametrize(("grade", "amount"), [("M", 60), ("NM", 48.13), ("VG+", 32.5), ("VG", 20), ("G+", 9), ("G", 6), ("P", 2)])
def test_AC_57_the_estimate_is_for_the_copys_own_pressing_and_media_condition(client, discogs, sign_in, pressings, grade, amount):
    sign_in()
    # The sleeve's condition doesn't change it.
    copy = add(client, pressings[0], media_grade=grade, sleeve_grade="P")
    assert value(client, copy) == {"status": "ok", "amount": amount, "media_grade": grade, "pressing_note": "180g reissue",
                                   "discogs_url": "https://www.discogs.com/release/501"}
    # Only the release's number is sent.
    assert discogs.asked == ["https://api.discogs.com/marketplace/price_suggestions/501"]


def test_AC_57_only_the_owner_can_ask_and_the_amount_is_never_kept(client, discogs, sign_in, pressings, caplog):
    sign_in()
    copy = add(client, pressings[0], media_grade="VG+")
    with caplog.at_level(logging.DEBUG):
        response = client.get(f"{URL}/{copy}/value")
    assert response.json()["amount"] == 32.5 and response.headers["cache-control"] == "no-store"
    assert "32.5" not in caplog.text
    assert "32.5" not in json.dumps(client.get(URL).json()) + json.dumps(client.get(f"{URL}/{copy}").json())
    value(client, copy)
    assert len(discogs.asked) == 2  # asked again, not remembered

    client.cookies.clear()
    assert client.get(f"{URL}/{copy}/value").status_code == 401
    sign_in("someone.else@example.com")
    assert client.get(f"{URL}/{copy}/value").status_code == 404
    assert client.get(f"{URL}/999999/value").status_code == 404
    assert len(discogs.asked) == 2


def test_AC_58_no_condition_or_no_discogs_release_says_so_without_asking(client, discogs, sign_in, pressings):
    sign_in()
    assert value(client, add(client, pressings[0], sleeve_grade="NM"))["status"] == "no_condition"
    assert value(client, add(client, pressings[1], media_grade="NM"))["status"] == "none"
    assert discogs.asked == []


@pytest.mark.parametrize("answer", [
    lambda request: httpx.Response(200, json={}),
    lambda request: httpx.Response(200, json={"Mint (M)": {"currency": "USD", "value": 60}}),
    lambda request: httpx.Response(404, json={"message": "Release not found."}),
], ids=["no-suggestions", "not-this-condition", "unknown-release"])
def test_AC_58_when_discogs_has_no_estimate_there_is_none(client, discogs, sign_in, pressings, answer):
    sign_in()
    discogs.answer = answer
    result = value(client, add(client, pressings[0], media_grade="VG"))
    assert (result["status"], result["amount"], result["discogs_url"]) == ("none", None, None)


def time_out(request):
    raise httpx.ReadTimeout("slow", request=request)


def one(price):
    return lambda request: httpx.Response(200, json={**PRICES, "Very Good (VG)": price})


@pytest.mark.parametrize("answer", [
    time_out,
    lambda request: httpx.Response(429, json={}),
    lambda request: httpx.Response(503, json={}),
    lambda request: httpx.Response(401, json={}),
    lambda request: httpx.Response(403, json={"message": "You must fill out your seller settings first."}),
    lambda request: httpx.Response(404, json={"message": "You must fill out your seller settings first."}),  # the real answer
    lambda request: httpx.Response(302, headers={"Location": "https://example.com"}),
    lambda request: httpx.Response(200, text="<html>maintenance</html>"),
    lambda request: httpx.Response(200, json=[]),
    lambda request: httpx.Response(200, json=None),
    lambda request: httpx.Response(200, json={"message": "unexpected"}),
    one({"currency": "EUR", "value": 20}),
    one({"value": 20}),
    one({"currency": "USD"}),
    one({"currency": "USD", "value": "20"}),
    one({"currency": "USD", "value": True}),
    one({"currency": "USD", "value": 0}),
    one({"currency": "USD", "value": -5}),
    one(20),
    lambda request: httpx.Response(200, text='{"Very Good (VG)": {"currency": "USD", "value": NaN}}'),
], ids=["timeout", "rate-limited", "down", "bad-token", "no-seller-settings-403", "no-seller-settings-404", "redirect", "not-json", "list", "null", "unexpected",
        "euros", "no-currency", "no-value", "text", "true", "zero", "negative", "bare-number", "nan"])
def test_AC_58_a_failure_or_an_odd_answer_never_shows_an_amount(client, discogs, sign_in, pressings, answer):
    sign_in()
    copy = add(client, pressings[0], media_grade="VG")
    discogs.answer = answer
    result = value(client, copy)
    assert (result["status"], result["amount"]) == ("unavailable", None)
    discogs.answer = FakeDiscogs().answer
    assert value(client, copy)["amount"] == 20  # Try again works


def test_AC_58_out_of_calls_or_over_the_account_limit(client, session, discogs, sign_in, pressings, monkeypatch):
    sign_in()
    copy = add(client, pressings[0], media_grade="VG")
    session.add_all([DiscogsCall(reserved_at=utcnow()) for _ in range(60)])  # the worker used this minute's calls
    session.commit()
    assert value(client, copy)["status"] == "unavailable" and discogs.asked == []
    for call in session.scalars(select(DiscogsCall)):
        session.delete(call)
    session.commit()
    monkeypatch.setattr(collection.ESTIMATES, "limit", 0)
    assert value(client, copy)["status"] == "unavailable" and discogs.asked == []


def test_AC_58_without_a_discogs_token_estimates_are_off(client, sign_in, pressings, monkeypatch):
    sign_in()
    monkeypatch.setattr(settings, "discogs_price_estimates", True)
    monkeypatch.setattr(settings, "discogs_token", "")
    copy = add(client, pressings[0], media_grade="VG")
    assert value(client, copy)["status"] == "off"
    assert client.get(f"{URL}/{copy}").json()["estimates"] is False  # so the page leaves the card out
    monkeypatch.setattr(settings, "discogs_token", "test-only")
    assert client.get(f"{URL}/{copy}").json()["estimates"] is True


def test_AC_58_estimates_stay_off_until_switched_on_even_with_a_token(client, discogs, sign_in, pressings, monkeypatch):
    # Barcode scans need the token too, so having one must not turn estimates on.
    assert Settings(_env_file=None).discogs_price_estimates is False
    sign_in()
    monkeypatch.setattr(settings, "discogs_price_estimates", False)
    copy = add(client, pressings[0], media_grade="VG")
    assert client.get(f"{URL}/{copy}").json()["estimates"] is False
    assert value(client, copy) == {"status": "off", "amount": None, "media_grade": None, "pressing_note": None, "discogs_url": None}
    assert discogs.asked == []


def test_AC_58_missing_seller_settings_are_named_in_the_log(client, discogs, sign_in, pressings, caplog):
    sign_in()
    discogs.answer = lambda request: httpx.Response(404, json={"message": "You must fill out your seller settings first."})
    assert value(client, add(client, pressings[0], media_grade="VG"))["status"] == "unavailable"
    assert "HTTP 404 (seller settings not filled in)" in caplog.text


def test_AC_59_you_paid_adds_up_your_own_prices_only(client, sign_in, pressings):
    sign_in()
    stats = client.get(URL).json()["stats"]
    assert (stats["paid_total"], stats["paid_copies"]) == (0, 0)
    first = add(client, pressings[0], price_paid=19.99)
    add(client, pressings[0], price_paid=0.02)
    add(client, pressings[0], price_paid=0)  # a gift is a price
    add(client, pressings[1])  # no price written down
    stats = client.get(URL).json()["stats"]
    assert (stats["paid_total"], stats["paid_copies"], stats["records"]) == (20.01, 3, 4)
    client.delete(f"{URL}/{first}")
    assert client.get(URL).json()["stats"]["paid_total"] == 0.02
    client.cookies.clear()
    sign_in("someone.else@example.com")
    assert client.get(URL).json()["stats"]["paid_copies"] == 0

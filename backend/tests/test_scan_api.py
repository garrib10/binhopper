"""Barcode scan (#50): AC-33 and AC-34."""

from datetime import timedelta

import pytest

from app.models import Album, Artist, CollectionItem, Pressing, WishlistItem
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
    assert client.get("/api/barcode/012345678905").json() == {"code": "012345678905", "matches": []}
    assert client.get("/api/barcode/1234").status_code == 422
    assert client.get("/api/barcode/not-a-code").status_code == 422


def test_stale_catalog_rows_are_not_matched(client, catalog):
    c = catalog
    c["original"].api_fetched_at = NOW - timedelta(hours=7)
    c["session"].commit()
    assert [m["album"]["title"] for m in client.get("/api/barcode/075992719923").json()["matches"]] == ["Court and Spark"]

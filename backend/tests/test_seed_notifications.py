"""The staging script that gives an account one of each notification (#311)."""

import pytest
from sqlalchemy import func, select

from app.main import app
from app.models import (
    Album, AlertListing, Artist, CollectionItem, Hold, Notification, Pressing, StockListing, Store, StoreFollow, WishlistItem, ZipCode,
)
from app.routers.stock import get_now
from scripts import seed_notifications as script
from tests.helpers import NOW, ZIP_10011

TABLES = (Album, AlertListing, Artist, CollectionItem, Hold, Notification, Pressing, StockListing, Store, StoreFollow, WishlistItem)


@pytest.fixture
def collector(session, sign_in):
    session.add_all([ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]),
                     Store(name=script.SAMPLE_SHOP, lat=ZIP_10011[0], lng=ZIP_10011[1])])
    user = sign_in()
    user.home_zip = "10011"
    session.commit()
    app.dependency_overrides[get_now] = lambda: NOW
    return user


def rows(session):
    return {t.__name__: session.scalar(select(func.count()).select_from(t)) for t in TABLES}


def test_311_one_of_each_kind_and_none_that_should_stay_quiet(client, session, collector):
    script.seed(session, collector.username, NOW)
    inbox = client.get("/api/me/notifications").json()
    assert sorted(n["title"] for n in inbox["items"]) == sorted(script.EXPECTED)
    assert {n["kind"] for n in inbox["items"]} == {"stock", "price", "store", "hold"}
    assert not any("WRONG" in n["title"] + n["body"] for n in inbox["items"])
    assert inbox["unread"] == len(script.EXPECTED)
    for n in inbox["items"]:  # each one leads to something that's there
        path = n["link"]
        ask = {"/albums": f"/api{path.removesuffix('/stores')}", "/stores": f"/api{path}", "/holds": f"/api/me{path}"}
        assert client.get(next(url for start, url in ask.items() if path.startswith(start))).status_code == 200, path


def test_311_running_it_again_starts_over_and_remove_leaves_nothing(client, session, collector):
    before = rows(session)
    script.seed(session, collector.username, NOW)
    client.get("/api/me/notifications")
    hold = session.scalar(select(Hold).where(Hold.held_until > NOW))
    assert client.post(f"/api/me/holds/{hold.id}/picked-up", json={}).status_code < 300  # a copy in the collection
    once = rows(session)
    script.seed(session, collector.username, NOW)
    client.get("/api/me/notifications")
    again = rows(session)
    assert again["Notification"] == once["Notification"] and again["StockListing"] == once["StockListing"]
    script.remove(session, collector)
    assert rows(session) == before


def test_311_it_refuses_production_real_data_and_unknown_accounts(session, collector, monkeypatch):
    before = rows(session)
    monkeypatch.setenv("RAILWAY_ENVIRONMENT_NAME", "production")
    with pytest.raises(SystemExit, match="Never in production"):
        script.seed(session, collector.username, NOW)
    monkeypatch.setenv("RAILWAY_ENVIRONMENT_NAME", "staging")
    with pytest.raises(SystemExit, match="No account"):
        script.seed(session, "nobody", NOW)
    collector.home_zip = None
    with pytest.raises(SystemExit, match="home ZIP"):
        script.seed(session, collector.username, NOW)
    session.query(Store).filter(Store.name == script.SAMPLE_SHOP).update({"osm_id": "node/1"})  # a real shop's name
    with pytest.raises(SystemExit, match="real data"):
        script.seed(session, collector.username, NOW)
    assert rows(session) == before

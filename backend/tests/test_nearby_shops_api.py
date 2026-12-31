"""Record shops near a ZIP, for the Nearby tab before any album is opened (#258): AC-46."""

import pytest

from app.models import Store, ZipCode
from tests.helpers import ZIP_10011, point_north


@pytest.fixture
def shops(session):
    def shop(name, miles, **extra):
        lat, lng = point_north(*ZIP_10011, miles)
        return Store(name=name, lat=lat, lng=lng, **extra)

    session.add_all([
        ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]),
        shop("Far", 25.1), shop("Edge", 25), shop("Seller", 3, discogs_seller_name="seller", area="Chelsea"),
        shop("Corner", 1), shop("Closed", 2, active=False)])
    session.commit()


def names(client, **params):
    response = client.get("/api/stores", params={"zip": "10011", **params})
    assert response.status_code == 200
    return [s["name"] for s in response.json()["shops"]]


def test_AC_46_active_shops_in_the_radius_closest_first(client, shops):
    body = client.get("/api/stores", params={"zip": "10011", "radius": 25}).json()
    assert [(s["name"], s["distance_mi"], s["area"]) for s in body["shops"]] == [
        ("Corner", 1.0, None), ("Seller", 3.0, "Chelsea"), ("Edge", 25.0, None)]
    assert (body["zip"], body["radius_mi"], body["total"]) == ("10011", 25, 3)
    assert names(client, radius=10) == ["Corner", "Seller"]
    assert names(client, radius=50)[-1] == "Far"


@pytest.mark.parametrize(("miles", "radius"), [(20, 25), (38, 50), (75.9, 100), (130, None)])
def test_AC_46_none_in_the_radius_gives_the_nearest_and_the_radius_that_reaches_it(client, session, miles, radius):
    session.add(ZipCode(zip="10011", lat=ZIP_10011[0], lng=ZIP_10011[1]))
    session.commit()
    params = {"zip": "10011", "radius": 10}
    body = client.get("/api/stores", params=params).json()
    assert (body["shops"], body["nearest_outside_mi"], body["nearest_outside_radius_mi"]) == ([], None, None)  # no shops at all
    for name, away, active in [("Nearest", miles, True), ("Closed", 12, False)]:
        lat, lng = point_north(*ZIP_10011, away)
        session.add(Store(name=name, lat=lat, lng=lng, active=active))
    session.commit()
    body = client.get("/api/stores", params=params).json()
    assert (body["shops"], body["nearest_outside_mi"], body["nearest_outside_radius_mi"]) == ([], miles, radius)


def test_AC_46_only_the_fifty_closest_are_listed(client, session, shops):
    session.add_all([Store(name=f"Shop {n:02}", lat=ZIP_10011[0], lng=ZIP_10011[1]) for n in range(60)])
    session.commit()
    body = client.get("/api/stores", params={"zip": "10011", "radius": 10}).json()
    assert body["total"] == 62 and len(body["shops"]) == 50
    assert body["shops"][0]["name"] == "Shop 00"


@pytest.mark.parametrize(("params", "status"), [
    ({"zip": "1001"}, 422), ({"zip": "10011", "radius": 30}, 422), ({"zip": "99999"}, 404), ({}, 422)])
def test_AC_46_bad_zip_or_radius(client, shops, params, status):
    assert client.get("/api/stores", params=params).status_code == status

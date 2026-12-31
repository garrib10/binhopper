from app.geo import bounding_box, display_miles, haversine_mi, smallest_radius, within_radius
from tests.helpers import ZIP_10011, point_north


def test_known_distance_nyc_to_philadelphia():
    # City-hall to city-hall is about 80 miles in a straight line.
    d = haversine_mi(40.7128, -74.0060, 39.9526, -75.1652)
    assert 79 < d < 82


def test_point_north_is_exact_distance():
    lat, lng = point_north(*ZIP_10011, 25)
    assert abs(haversine_mi(*ZIP_10011, lat, lng) - 25) < 1e-6


def test_store_exactly_on_radius_is_included():  # AC-02
    assert within_radius(25.0, 25)
    assert not within_radius(25.01, 25)


def test_smallest_radius_that_reaches_a_distance():  # AC-03
    assert [smallest_radius(d) for d in (0, 10, 10.01, 25, 38, 75.9, 100)] == [10, 10, 25, 25, 50, 100, 100]
    assert smallest_radius(100.01) is None


def test_bounding_box_contains_the_whole_circle():
    lat0, lng0 = ZIP_10011
    min_lat, max_lat, min_lng, max_lng = bounding_box(lat0, lng0, 25)
    north_lat, _ = point_north(lat0, lng0, 25)
    assert min_lat < lat0 < north_lat <= max_lat + 1e-9
    assert min_lng < lng0 < max_lng


def test_bounding_box_reaches_the_circles_east_and_west_edges():  # #335
    for lat in (25.8, 40.74, 61.2):
        for radius in (10, 25, 50, 100):
            box = bounding_box(lat, -74, radius)
            edges = [(lat + dy / 100, -74 + dx / 1000) for dy in range(-30, 80, 2) for dx in range(0, 4000, 5)]
            for at in edges:
                if within_radius(haversine_mi(lat, -74, *at), radius):
                    assert box[0] <= at[0] <= box[1] and box[2] <= at[1] <= box[3]


def test_display_rounds_to_one_decimal():
    assert display_miles(3.24) == 3.2
    assert display_miles(8.75) == 8.8

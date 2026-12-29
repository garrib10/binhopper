"""Crate-digging route: which shops, in what order (SPEC.md › Crate-digging route rules 3 and 4; #56)."""

import random
import time
from itertools import combinations, permutations

import pytest

from app.geo import haversine_mi
from app.route_plan import FEWEST_STOPS, MAX_CANDIDATES, MOST_STOPS, Shop, candidates, legs, plan
from tests.helpers import ZIP_10011, point_north


def shop(id, miles, *wishes, lng=0.0):
    lat, _ = point_north(*ZIP_10011, miles)
    at = (lat, ZIP_10011[1] + lng)
    return Shop(id, *at, haversine_mi(*ZIP_10011, *at), frozenset(wishes))


def ids(stops):
    return [s.id for s in stops]


def test_AC_52_two_stops_at_most_or_four():
    shops = [shop(i, i, i) for i in range(1, 7)]  # six shops, each with one different record
    assert ids(plan(ZIP_10011, shops, FEWEST_STOPS)) == [1, 2]
    assert ids(plan(ZIP_10011, shops, MOST_STOPS)) == [1, 2, 3, 4]


def test_AC_52_the_most_records_win_over_the_closest_shops():
    shops = [shop(1, 1, 1), shop(2, 2, 1), shop(3, 20, 2, 3, 4)]
    assert set(ids(plan(ZIP_10011, shops, FEWEST_STOPS))) == {1, 3}


def test_AC_52_never_an_extra_stop_that_adds_nothing():
    shops = [shop(1, 1, 1), shop(2, 2, 2), shop(3, 9, 1, 2)]
    assert ids(plan(ZIP_10011, shops, MOST_STOPS)) == [3]  # one shop has both, though two are closer


def test_AC_52_equal_finds_take_the_shorter_trip():
    shops = [shop(1, -4, 1), shop(2, 5, 1), shop(3, 6, 2)]  # 1 is closer, but the other way
    assert ids(plan(ZIP_10011, shops, FEWEST_STOPS)) == [2, 3]


def test_AC_53_stops_are_in_the_order_with_the_fewest_miles():
    shops = [shop(1, 9, 1), shop(2, 3, 2), shop(3, 6, 3), shop(4, -1, 4)]  # one lies the other way
    stops = plan(ZIP_10011, shops, MOST_STOPS)
    assert ids(stops) == [4, 2, 3, 1]
    assert sum(legs(ZIP_10011, stops)) == min(sum(legs(ZIP_10011, p)) for p in permutations(shops))


@pytest.mark.parametrize("shops", [[], [shop(1, 1)]])
def test_nothing_to_find_is_an_empty_route(shops):
    assert plan(ZIP_10011, shops, MOST_STOPS) == ()


def test_two_shops_at_the_same_spot_and_a_shop_at_the_start():
    stops = plan(ZIP_10011, [shop(1, 0, 1), shop(2, 0, 2)], MOST_STOPS)
    assert ids(stops) == [1, 2] and sum(legs(ZIP_10011, stops)) == pytest.approx(0, abs=1e-6)


def test_the_same_stock_always_gives_the_same_route():
    shops = [shop(i, 5, i % 3) for i in range(1, 9)]
    first = ids(plan(ZIP_10011, shops, MOST_STOPS))
    for seed in range(5):
        random.Random(seed).shuffle(shops)
        assert ids(plan(ZIP_10011, shops, MOST_STOPS)) == first


@pytest.mark.parametrize("seed", range(25))
def test_AC_52_matches_checking_every_group_by_hand(seed):
    rnd = random.Random(seed)
    shops = [shop(i, rnd.uniform(-20, 20), *rnd.sample(range(8), rnd.randint(1, 4)), lng=rnd.uniform(-.3, .3))
             for i in range(1, 9)]
    for limit in (FEWEST_STOPS, MOST_STOPS):
        def score(order):
            return (-len(set().union(*(s.wishes for s in order))), len(order), round(sum(legs(ZIP_10011, order)), 6))
        best = min(score(o) for n in range(1, limit + 1) for g in combinations(shops, n) for o in permutations(g))
        assert score(plan(ZIP_10011, shops, limit)) == best


def test_many_shops_keep_the_only_one_with_a_record_and_stay_quick():
    shops = [shop(i, i / 10, i % 3) for i in range(1, 301)] + [shop(999, 95, 77)]  # the farthest, the only one
    assert len(candidates(shops)) == MAX_CANDIDATES and 999 in ids(candidates(shops))
    started = time.perf_counter()
    stops = plan(ZIP_10011, shops, MOST_STOPS)
    assert set().union(*(s.wishes for s in stops)) == {0, 1, 2, 77}  # 999 is worth the drive
    assert time.perf_counter() - started < 5

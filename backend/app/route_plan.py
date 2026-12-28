"""Crate-digging route: which shops to visit, and in what order (SPEC.md › Crate-digging route).

Pure logic with no database, so every rule can be tested on its own. Distances are straight
lines, like the rest of the app; Google Maps works out the real drive.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from itertools import combinations, permutations

from app.geo import haversine_mi

FEWEST_STOPS = 2
MOST_STOPS = 4  # Google Maps links opened in a phone's browser take 3 stops plus the destination
MAX_CANDIDATES = 40  # every group of 4 from 40 shops is about 100,000, still quick to compare
MAX_TIES = 200


@dataclass(frozen=True)
class Shop:
    id: int
    lat: float
    lng: float
    distance_mi: float  # from the start
    wishes: frozenset[int]  # the wishlist items it can fill


Point = tuple[float, float]


def legs(start: Point, stops: Sequence[Shop]) -> list[float]:
    out, here = [], start
    for shop in stops:
        out.append(haversine_mi(*here, shop.lat, shop.lng))
        here = (shop.lat, shop.lng)
    return out


def in_order(start: Point, stops: Iterable[Shop]) -> tuple[Shop, ...]:
    """The order with the fewest miles from the start to the last shop."""
    return min(permutations(sorted(stops, key=lambda s: s.id)), key=lambda order: round(sum(legs(start, order)), 6))


def candidates(shops: Iterable[Shop]) -> list[Shop]:
    """At most MAX_CANDIDATES shops, picked so as many wishes as possible stay reachable."""
    left = sorted((s for s in shops if s.wishes), key=lambda s: (s.distance_mi, s.id))
    if len(left) <= MAX_CANDIDATES:
        return left
    picked: list[Shop] = []
    missing: set[int] = set()
    while left and len(picked) < MAX_CANDIDATES:
        if not any(s.wishes & missing for s in left):
            missing = set().union(*(s.wishes for s in left))  # all covered: start another round
        best = max(left, key=lambda s: len(s.wishes & missing))  # the closest wins a tie
        picked.append(best)
        left.remove(best)
        missing -= best.wishes
    return picked


def plan(start: Point, shops: Iterable[Shop], max_stops: int) -> tuple[Shop, ...]:
    """The shops that fill the most wishes in max_stops or fewer; then the fewest shops; then the
    fewest miles. Empty when no shop has anything."""
    pool = candidates(shops)
    if not pool:
        return ()
    bits = {wish: 1 << i for i, wish in enumerate(sorted(set().union(*(s.wishes for s in pool))))}
    masks = [sum(bits[w] for w in s.wishes) for s in pool]
    best, ties = 0, []
    for size in range(1, min(max_stops, len(pool)) + 1):
        for group in combinations(range(len(pool)), size):
            mask = 0
            for i in group:
                mask |= masks[i]
            found = mask.bit_count()
            if found > best:
                best, ties = found, [group]
            elif found == best and size == len(ties[0]):
                ties.append(group)
    ties.sort(key=lambda g: (sum(pool[i].distance_mi for i in g), g))
    routes = [in_order(start, [pool[i] for i in g]) for g in ties[:MAX_TIES]]
    return min(routes, key=lambda r: (round(sum(legs(start, r)), 6), [s.id for s in r]))

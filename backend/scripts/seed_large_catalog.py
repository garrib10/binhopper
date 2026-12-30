"""A large made-up catalog, to measure search on (#260). Never for staging or production.

50,000 albums (a third of them Rock), one or two pressings each, 30 shops around ZIP 10011
and 30,000 listings. The same numbers every run, so timings can be compared.

    DATABASE_URL=mysql+pymysql://binhopper:binhopper@127.0.0.1:3306/binhopper_bench alembic upgrade head
    DATABASE_URL=… python -m scripts.seed_large_catalog          # fill it (about a minute)
    DATABASE_URL=… python -m scripts.seed_large_catalog --time   # time the broadest searches

It only touches a database whose name ends in `_bench`.
"""

import argparse
import random
import statistics
import time
from datetime import timedelta

from sqlalchemy import insert
from sqlalchemy.orm import Session

from app.db import SessionLocal, engine
from app.models import Album, AlbumGenre, Artist, Pressing, StockListing, Store, ZipCode, utcnow
from app.routers import search
from app.search_words import index_everything

ALBUMS, ARTISTS, STORES, LISTINGS = 50_000, 5_000, 30, 30_000
ZIP, LAT, LNG = "10011", 40.7418, -74.0040
GENRES = ["Rock", "Rock", "Rock", "Jazz", "Electronic", "Soul", "Folk", "Hip Hop", "Reggae"]
WORDS = ["Blue", "Night", "Gold", "River", "Paper", "Static", "Velvet", "Moon", "Glass", "Echo", "Summer", "Wire"]
GRADES = ["New", "NM", "VG+", "VG"]


def seed(session: Session, albums=ALBUMS, artists=ARTISTS, stores=STORES, listings=LISTINGS, now=None) -> None:
    now = now or utcnow()
    pick = random.Random(260)

    def rows(model, values, size=2_000):
        for start in range(0, len(values), size):
            session.execute(insert(model), values[start:start + size])

    if session.get(ZipCode, ZIP) is None:
        session.add(ZipCode(zip=ZIP, lat=LAT, lng=LNG))
        session.flush()
    rows(Artist, [{"id": i, "name": f"{pick.choice(WORDS)} Artist {i}"} for i in range(1, artists + 1)])
    rows(Album, [{"id": i, "artist_id": pick.randint(1, artists), "title": f"{pick.choice(WORDS)} {pick.choice(WORDS)} {i}",
                  "year": pick.randint(1955, 2025), "tracklist": []} for i in range(1, albums + 1)])
    rows(AlbumGenre, [{"album_id": i, "genre": pick.choice(GENRES), "style": None} for i in range(1, albums + 1)])
    pressings = [{"album_id": i, "label": f"{pick.choice(WORDS)} Records", "format": "LP"}
                 for i in range(1, albums + 1) for _ in range(pick.randint(1, 2))]
    rows(Pressing, [{"id": n, **row} for n, row in enumerate(pressings, 1)])
    # About 0 to 45 mi out, so every radius leaves some shops outside.
    rows(Store, [{"id": i, "name": f"Shop {i}", "shop_key": f"bench-{i}", "lat": LAT + pick.uniform(-0.45, 0.45),
                  "lng": LNG + pick.uniform(-0.6, 0.6), "active": True} for i in range(1, stores + 1)])
    rows(StockListing, [{"store_id": pick.randint(1, stores), "pressing_id": pick.randint(1, len(pressings)),
                         "price": pick.randint(5, 80), "condition": pick.choice(GRADES), "quantity": 1, "source": "manual",
                         "last_synced_at": now - timedelta(hours=pick.randint(1, 200))} for _ in range(listings)])
    index_everything(session.connection())
    session.commit()


CASES = {
    "browse Rock, popular": {"genre": ["Rock"]},
    "browse Rock, in stock near me": {"genre": ["Rock"], "sort": "near"},
    "browse Rock, popular, in stock nearby": {"genre": ["Rock"], "in_stock_nearby": True},
    "browse Rock, near, page 20": {"genre": ["Rock"], "sort": "near", "offset": 950},
    "browse 1970s, in stock near me": {"year_from": 1970, "year_to": 1979, "sort": "near"},
    "search 'bl', popular": {"q": "bl"},
    "search 'bl', in stock nearby": {"q": "bl", "in_stock_nearby": True},
}


def timings(session: Session, runs: int = 5) -> dict[str, float]:
    """Median milliseconds for each of the broadest searches."""
    center = search.origin(session, ZIP, 25)
    result = {}
    for name, case in CASES.items():
        rest = {key: case[key] for key in ("q", "sort", "offset") if key in case}
        filters = search.Filters(**{key: value for key, value in case.items() if key not in rest})
        took = []
        for _ in range(runs):
            session.expunge_all()
            start = time.perf_counter()
            search.albums(session, utcnow(), center, 25, filters, **rest)
            took.append((time.perf_counter() - start) * 1000)
        result[name] = statistics.median(took)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--time", action="store_true", help="time the searches instead of filling the database")
    args = parser.parse_args()
    if not (engine.url.database or "").endswith("_bench"):
        raise SystemExit("Refusing: DATABASE_URL must name a database ending in _bench")
    with SessionLocal() as db:
        if args.time:
            for label, ms in timings(db).items():
                print(f"{ms:8.0f} ms  {label}")
        else:
            seed(db)
            print(f"Loaded {ALBUMS:,} albums, {STORES} shops and {LISTINGS:,} listings")

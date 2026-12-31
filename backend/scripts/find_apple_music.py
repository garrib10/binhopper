"""Look up each album once on Apple Music and keep the link when it's surely the same album (#351).

Run from backend/:  python -m scripts.find_apple_music [--limit N] [--again]
Sends Apple only the artist and title. About 18 albums a minute; stop it and run it again whenever you like.
"""
import argparse
import time

import httpx
from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.apple_music import best_match
from app.db import SessionLocal
from app.models import Album, utcnow

SEARCH = "https://itunes.apple.com/search"
PAUSE = 3.3  # seconds; Apple allows about 20 calls a minute
WAITS = (60, 180)  # seconds, when Apple says "too many" or doesn't answer


class NoAnswer(Exception):
    """Apple can't be asked right now."""


def ask(client, term, sleep):
    problem = None
    for wait in (*WAITS, None):
        try:
            response = client.get(SEARCH, params={"term": term, "media": "music", "entity": "album", "country": "US", "limit": 10})
            if response.status_code in range(400, 500) and response.status_code not in (403, 429):
                return []  # it can't search for this one; don't let it stop the rest
            response.raise_for_status()
            results = response.json()["results"]
            if isinstance(results, list):
                return results
            problem = "an answer without results"
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            status = getattr(getattr(error, "response", None), "status_code", None)
            problem = f"status {status}" if status else type(error).__name__
        if wait:
            sleep(wait)
    raise NoAnswer(problem)


def find(session, client, limit=None, again=False, say=print, sleep=time.sleep):
    """Returns (albums asked about, links found). Albums Apple didn't answer for are asked again next time."""
    statement = select(Album.id).where(Album.api_fetched_at.is_(None)).order_by(Album.id).limit(limit)
    if not again:
        statement = statement.where(Album.apple_music_checked_at.is_(None))
    ids, found = session.scalars(statement).all(), 0
    say(f"{len(ids)} albums to look up, about {round(len(ids) * PAUSE / 60)} minutes")
    for done, album_id in enumerate(ids):
        if done:
            sleep(PAUSE)
        album = session.get(Album, album_id, options=[joinedload(Album.artist)])
        try:
            results = ask(client, album.other_names or f"{album.artist.name} {album.title}", sleep)
        except NoAnswer as problem:
            say(f"Apple isn't answering ({problem}). Stopped after {done} albums, {found} links. Run it again later.")
            return done, found
        album.apple_music_url = best_match(results, album.artist.name, album.title, album.year, album.other_names)
        album.apple_music_checked_at = utcnow()
        found += album.apple_music_url is not None
        session.commit()
        if (done + 1) % 50 == 0:
            say(f"{done + 1} albums, {found} links")
    say(f"Done: {len(ids)} albums, {found} links. The rest keep the search.")
    return len(ids), found


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--limit", type=int, help="at most this many albums")
    parser.add_argument("--again", action="store_true", help="also albums that were looked up before")
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be 1 or more")
    with SessionLocal() as session, httpx.Client(timeout=20, headers={"User-Agent": "catalog-links/1.0"}) as client:
        find(session, client, args.limit, args.again, say=lambda text: print(text, flush=True))


if __name__ == "__main__":
    main()

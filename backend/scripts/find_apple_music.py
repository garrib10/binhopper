"""Look up each album once on Apple Music and keep the link when it's surely the same album (#351).

Run from backend/:  python -m scripts.find_apple_music [--limit N] [--again]
Sends Apple only the artist and title. About 18 albums a minute; stop it and run it again whenever you like.
Run one at a time: two together would go over Apple's limit.
"""
import argparse
import time

import httpx
from sqlalchemy import select, update

from app.apple_music import best_match
from app.db import SessionLocal
from app.models import Album, Artist, utcnow

SEARCH = "https://itunes.apple.com/search"
PAUSE = 3.3  # seconds; Apple allows about 20 calls a minute
WAITS = (60, 180)  # seconds, when Apple says "too many" or doesn't answer
GIVE_UP = 3  # albums in a row without an answer: it's Apple, not the album


class NoAnswer(Exception):
    """Apple can't be asked right now."""


def ask(client, term, sleep):
    problem = None
    for wait in (*WAITS, None):
        try:
            response = client.get(SEARCH, params={"term": term, "media": "music", "entity": "album", "country": "US", "limit": 10})
            if response.status_code in (400, 414, 422):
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
    # Without a year there's no telling two albums with one title apart.
    statement = (select(Album.id).where(Album.api_fetched_at.is_(None), Album.year.is_not(None))
                 .order_by(Album.apple_music_checked_at, Album.id).limit(limit))
    if not again:
        statement = statement.where(Album.apple_music_checked_at.is_(None))
    ids = session.scalars(statement).all()
    session.commit()
    say(f"{len(ids)} albums to look up, about {round(len(ids) * PAUSE / 60)} minutes")
    done = found = unanswered = in_a_row = 0
    for place, album_id in enumerate(ids):
        if place:
            sleep(PAUSE)
        album = session.execute(select(Artist.name, Album.artist_id, Album.title, Album.year, Album.other_names, Album.apple_music_url)
                                .join(Artist).where(Album.id == album_id)).one_or_none()
        session.commit()  # nothing stays open while Apple is asked or waited for
        if album is None:
            continue  # deleted since
        try:
            results = ask(client, album.other_names or f"{album.name} {album.title}", sleep)
        except NoAnswer as problem:
            unanswered, in_a_row = unanswered + 1, in_a_row + 1
            if in_a_row == GIVE_UP:
                say(f"Apple isn't answering ({problem}). Stopped after {done} albums, {found} links. Run it again later.")
                return done, found
            continue
        in_a_row = 0
        link = best_match(results, album.name, album.title, album.year, album.other_names)
        if not results:
            link = album.apple_music_url  # an empty answer is no reason to drop a link
        # Only if it's still the album Apple was asked about: an import may have changed it meanwhile.
        saved = session.execute(update(Album).where(
            Album.id == album_id, Album.artist_id == album.artist_id, Album.title == album.title, Album.year == album.year,
            Album.other_names.is_not_distinct_from(album.other_names),
        ).values(apple_music_url=link, apple_music_checked_at=utcnow())).rowcount
        session.commit()
        done += saved
        found += bool(saved and link)
        if (place + 1) % 50 == 0:
            say(f"{place + 1} albums, {found} links")
    say(f"Done: {done} albums, {found} links. The rest keep the search."
        + (f" No answer for {unanswered}: run it again later." if unanswered else ""))
    return done, found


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

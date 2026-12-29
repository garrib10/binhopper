"""A scanned barcode that isn't in the catalog: ask Discogs, and keep what it returns
(SPEC.md › Barcode scan rule 5; #247).

Someone is waiting with a record in their hand, so nothing here waits for Discogs' rate limit
and the whole lookup has a time budget. Rows it adds are API data: they go stale after six
hours like any other, and the worker's queue refreshes them.
"""

import logging
import time
from collections.abc import Callable
from datetime import datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.catalog_refresh import apply_response, fresh, image_url
from app.discogs import DiscogsBusy, RequestQueue, enqueue
from app.models import Album, BarcodeMiss, Pressing
from app.scan import barcode_digits, candidates

log = logging.getLogger(__name__)

MISS_LASTS = timedelta(hours=24)
MAX_RELEASES = 10
CALL_TIMEOUT = 4.0  # seconds, each request
BUDGET = 8.0  # seconds, all of them
UNOFFICIAL = "Unofficial Release"  # Discogs' name for a bootleg or counterfeit


class Unavailable(Exception):
    """Discogs couldn't be asked, or didn't answer properly. Never remembered as a miss."""


def official_vinyl(result: dict) -> bool:
    """Scans leave out bootlegs: they copy the real record's barcode (rule 2)."""
    names = [*(result.get("format") or []),
             *(d for f in result.get("formats") or [] for d in f.get("descriptions") or [])]
    return "Vinyl" in names and UNOFFICIAL not in names


def miss_key(digits: str) -> str:
    """A UPC and its EAN form are one barcode, so they share a miss."""
    return digits[1:] if len(digits) == 13 and digits.startswith("0") else digits


def known_miss(db: Session, digits: str, now: datetime) -> bool:
    row = db.get(BarcodeMiss, miss_key(digits))
    return row is not None and now - row.checked_at < MISS_LASTS


def remember_miss(db: Session, digits: str, now: datetime) -> None:
    for old in db.scalars(select(BarcodeMiss).where(BarcodeMiss.checked_at < now - MISS_LASTS).limit(100)):
        if old.code != miss_key(digits):
            db.delete(old)
    db.merge(BarcodeMiss(code=miss_key(digits), checked_at=now))
    db.commit()


def lookup(queue: RequestQueue, digits: str, now: datetime,
           clock: Callable[[], float] = time.monotonic) -> list[int]:
    """Ids of the pressings Discogs has for this barcode, saved to the catalog. An empty list
    means Discogs answered and has none; that answer is remembered for a day."""
    db = queue.session
    try:
        found = _lookup(queue, digits, now, clock() + BUDGET, clock)
        if not found:
            remember_miss(db, digits, now)
        return found
    except (DiscogsBusy, httpx.HTTPError, IntegrityError, OperationalError, KeyError, TypeError, ValueError,
            AttributeError) as error:
        # IntegrityError: the same record scanned twice at once; the next try finds it saved.
        db.rollback()
        log.warning("Discogs barcode lookup failed: %s", type(error).__name__)
        raise Unavailable from error


def _lookup(queue, digits, now, deadline, clock) -> list[int]:
    db = queue.session
    results = queue.search_barcode(miss_key(digits))["results"]
    releases = [r for r in results if official_vinyl(r)][:MAX_RELEASES]
    if not releases:
        return []
    ids, problem = [], None
    unreachable = set()
    for result in releases:
        release_id = int(result["id"])
        # A release with no master is its own album, under the negative of its id (as in the CC0 import).
        album_key = int(result.get("master_id") or 0) or -release_id
        if album_key in unreachable:
            continue
        album = db.scalar(select(Album).where(Album.discogs_master_id == album_key))
        if album is None or not fresh(album, now):
            # The search result has no artist id, tracklist or original year: one call per new album.
            try:
                if clock() > deadline:
                    raise DiscogsBusy("Out of time")
                details = queue.get("masters", album_key) if album_key > 0 else queue.get("releases", release_id)
            except (DiscogsBusy, httpx.HTTPError) as error:
                problem = error
                unreachable.add(album_key)
                continue
            album = apply_response(db, "masters", {**details, "id": album_key}, now)
            if album is None:  # no artist credit: the importer skips these too
                continue
            if album.cover_url is None:
                album.cover_url = image_url(result.get("cover_image"))
        pressing = apply_response(db, "releases", as_release(result, digits), now)
        if pressing is not None:
            ids.append(pressing.id)
    if not ids and problem is not None:
        raise problem
    db.commit()
    for pressing in db.scalars(select(Pressing).where(Pressing.id.in_(ids), Pressing.api_fetched_at.is_not(None))):
        # Like the worker's own rows: looked up again before the six hours are over.
        enqueue(db, "releases", pressing.discogs_release_id, now=lambda: now + timedelta(hours=5))
        album = pressing.album
        if album.api_fetched_at is not None and album.discogs_master_id > 0:
            enqueue(db, "masters", album.discogs_master_id, now=lambda: now + timedelta(hours=5))
    return ids


def as_release(result: dict, digits: str) -> dict:
    """A search result in the shape of Discogs' release details, for the shared importer."""
    names = result.get("format") or []
    formats = result.get("formats") or [{"name": "Vinyl", "descriptions": [n for n in names if n != "Vinyl"]}]
    # Discogs lists matrix numbers here too; keep the one that was scanned, as printed.
    printed = next((b for b in result.get("barcode") or [] if barcode_digits(b) in candidates(digits)), digits)
    return {"id": result["id"], "master_id": result.get("master_id") or None, "title": result.get("title"),
            "formats": formats, "labels": [{"name": name, "catno": result.get("catno") or ""}
                                           for name in (result.get("label") or [])[:1]],
            "identifiers": [{"type": "Barcode", "value": printed}]}

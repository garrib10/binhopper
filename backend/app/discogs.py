"""One durable, quota-aware request queue, shared by app.worker, barcode scans (#247) and
copy value estimates (#55)."""
from datetime import timedelta
import time
from urllib.parse import quote

import httpx
from sqlalchemy import select

from app.db import delete_where
from app.models import CatalogJob, DiscogsCall, utcnow


class DiscogsBusy(Exception):
    """Out of calls for this minute, for a caller that can't wait."""


class RequestQueue:
    """`patient=False` is for requests someone is waiting on: where the worker would sleep
    until there's quota again, it raises DiscogsBusy instead."""

    def __init__(self, session, token, user_agent, *, transport=None, now=utcnow, sleep=time.sleep,
                 patient=True, timeout=20):
        self.patient = patient
        self.session, self.now, self.sleep = session, now, sleep
        self.limit = 60 if token else 25
        self.remaining = None
        self.client = httpx.Client(base_url="https://api.discogs.com", timeout=timeout,
                                   headers={"User-Agent": user_agent,
                                            **({"Authorization": f"Discogs token={token}"} if token else {})},
                                   transport=transport, follow_redirects=False)

    def close(self):
        self.client.close()

    def reserve(self):
        while True:
            now = self.now()
            delete_where(self.session, DiscogsCall, DiscogsCall.reserved_at < now - timedelta(seconds=61))
            calls = self.session.scalars(select(DiscogsCall.reserved_at).where(
                DiscogsCall.reserved_at >= now - timedelta(seconds=60)).order_by(DiscogsCall.reserved_at)).all()
            if len(calls) < self.limit:
                self.session.add(DiscogsCall(reserved_at=now))
                self.session.commit()  # A failed request still consumes a reservation.
                return
            self.wait(max(0.001, 60.001 - (now - calls[0]).total_seconds()))

    def wait(self, seconds):
        if not self.patient:
            raise DiscogsBusy("No Discogs calls left this minute")
        self.sleep(seconds)

    def search_barcode(self, digits):
        if not digits.isdigit() or not 8 <= len(digits) <= 14:
            raise ValueError("A barcode has 8 to 14 digits")
        return self.request("/database/search", params={"barcode": digits, "type": "release"})

    def get(self, kind, identifier):
        if kind not in {"artists", "masters", "releases"} or not isinstance(identifier, int) or identifier < 1:
            raise ValueError("Only positive catalog IDs are allowed")
        return self.request(f"/{kind}/{identifier}")

    def price_suggestions(self, release_id):
        if not isinstance(release_id, int) or release_id < 1:
            raise ValueError("Only positive release IDs are allowed")
        return self.request(f"/marketplace/price_suggestions/{release_id}")

    def inventory(self, seller, page):
        if not seller or len(seller) > 120 or page < 1:
            raise ValueError("Invalid inventory request")
        return self.request(f"/users/{quote(seller, safe='')}/inventory",
                            params={"status": "For Sale", "per_page": 100, "page": page})

    def request(self, path, **kwargs):
        self.reserve()
        response = self.client.get(path, **kwargs)
        try:
            self.limit = min(self.limit, max(1, int(response.headers.get("X-Discogs-Ratelimit", self.limit))))
            self.remaining = int(response.headers.get("X-Discogs-Ratelimit-Remaining", "1"))
            used = int(response.headers.get("X-Discogs-Ratelimit-Used", "0"))
            if response.status_code == 429 or (self.patient and (self.remaining <= 0 or used >= self.limit)):
                self.wait(60.001)
        except ValueError:
            # Missing/malformed headers never lift our local cap, nor skip a 429 wait.
            if response.status_code == 429:
                self.wait(60.001)
        response.raise_for_status()
        return response.json()


def enqueue(session, kind, identifier, *, now=utcnow):
    if kind not in {"artists", "masters", "releases"} or identifier < 1:
        raise ValueError("Invalid catalog job")
    existing = session.scalar(select(CatalogJob).where(CatalogJob.kind == kind,
                                                     CatalogJob.discogs_id == identifier))
    if existing is None:
        session.add(CatalogJob(kind=kind, discogs_id=identifier, next_fetch=now()))
        session.commit()

"""The background worker's passes (#305): what one bad answer from Discogs does, and doesn't, stop."""
import sys
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select

from app import worker
from app.discogs import RequestQueue, enqueue
from app.models import Album, CatalogJob
from tests.helpers import NOW

MASTER = {"title": "Blue", "year": 1971, "artists": [{"id": 9, "name": "Joni Mitchell"}], "genres": ["Folk"], "styles": []}


def queue_for(session, handler):
    return RequestQueue(session, "", "Binhopper tests", transport=httpx.MockTransport(handler), sleep=lambda _: None)


def test_one_failed_lookup_is_retried_soon_and_the_others_still_run(session):
    for identifier in (1, 2):
        enqueue(session, "masters", identifier, now=lambda: NOW)
    broken = {"/masters/1"}

    def discogs(request):
        return httpx.Response(500) if request.url.path in broken else httpx.Response(200, json={
            **MASTER, "id": int(request.url.path.rsplit("/", 1)[1])})

    worker.drain(queue_for(session, discogs), now=lambda: NOW)
    jobs = {j.discogs_id: j for j in session.scalars(select(CatalogJob).where(CatalogJob.kind == "masters"))}
    assert jobs[1].next_fetch == NOW + timedelta(minutes=5)
    assert jobs[2].next_fetch == NOW + timedelta(hours=5)
    assert session.scalars(select(Album.discogs_master_id)).all() == [2]

    broken.clear()  # Discogs is back
    worker.drain(queue_for(session, discogs), now=lambda: NOW + timedelta(minutes=5))
    assert set(session.scalars(select(Album.discogs_master_id))) == {1, 2}


@pytest.fixture
def run_main(monkeypatch, session):
    """worker.main() with a fake queue, on the test's own database."""
    passes, closed = [], []

    class Queue:
        def __init__(self, s, *_):
            self.session = s

        def close(self):
            closed.append(True)

    class Lease:
        lock = 1
        released = 0

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def scalar(self, _):
            return self.lock

        def execute(self, _):
            Lease.released += 1

    class Database:
        class dialect:
            name = "mysql"

        connect = staticmethod(Lease)

    class Scope:
        def __enter__(self):
            return session

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(worker, "engine", Database)
    monkeypatch.setattr(worker, "SessionLocal", Scope)
    monkeypatch.setattr(worker, "RequestQueue", Queue)
    monkeypatch.setattr(worker, "tick", lambda queue: passes.append(queue))

    def run(*args, lock=1):
        Lease.lock, Lease.released = lock, 0
        monkeypatch.setattr(sys, "argv", ["worker", *args])
        worker.main()
        return Lease.released
    return run, passes, closed


def test_once_queues_what_you_ask_for_runs_one_pass_and_lets_go_of_the_lock(run_main, session):
    run, passes, closed = run_main
    assert run("--once", "--enqueue", "masters:123") == 1
    assert (len(passes), closed) == (1, [True])
    job = session.scalar(select(CatalogJob))
    assert (job.kind, job.discogs_id) == ("masters", 123)


def test_a_second_worker_stops_before_doing_anything(run_main):
    """Two at once would each spend the whole Discogs limit."""
    run, passes, _ = run_main
    with pytest.raises(SystemExit, match="Another catalog worker"):
        run("--once", lock=0)
    assert passes == []


def test_a_bad_request_still_lets_go_of_the_lock(run_main):
    run, passes, _ = run_main
    with pytest.raises(ValueError):
        run("--once", "--enqueue", "posters:1")
    assert passes == []
    assert worker.engine.connect.released == 1

"""The background worker's passes (#305): what one bad answer from Discogs does, and doesn't, stop."""
import os
import sys
import time
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import OperationalError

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

    class Connection:
        lock = 1
        released = 0

        def execution_options(self, **_):
            return self

        def scalar(self, *_):
            return self.lock

        def invalidate(self):
            Connection.released += 1  # MySQL lets go of the lock with the connection

        def close(self):
            pass

    class Database:
        class dialect:
            name = "mysql"

        connect = staticmethod(Connection)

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
        Connection.lock, Connection.released = lock, 0
        monkeypatch.setattr(sys, "argv", ["worker", *args])
        worker.main()
        return Connection.released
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


@pytest.fixture
def scheduled(monkeypatch, run_main):
    """Runs main() with the five-minute timer replaced: each item is what hold() finds before that pass."""
    run, passes, _ = run_main
    beats, stopped = [], []

    def go(*finds):
        class Timer:
            def __init__(self, **_):
                pass

            def add_job(self, job, *_, **__):
                self.job = job

            def start(self):
                for _ in finds:
                    if not stopped:
                        self.job()

            def shutdown(self, wait):
                stopped.append(True)

        answers = iter([True, *finds])

        def hold(self, wait=0):
            answer = next(answers)
            if isinstance(answer, Exception):
                raise answer
            return answer

        monkeypatch.setattr(worker, "BlockingScheduler", Timer)
        monkeypatch.setattr(worker.Lease, "hold", hold)
        monkeypatch.setattr(worker, "beat", lambda ok=True: beats.append(ok))
        run()
    return go, passes, beats


def test_the_lock_is_checked_before_every_pass(scheduled):  # #215
    go, passes, _ = scheduled
    go(True, True)
    assert len(passes) == 3


def test_a_worker_that_lost_the_lock_to_another_stops(scheduled):  # #215
    go, passes, _ = scheduled
    with pytest.raises(SystemExit, match="Another catalog worker"):
        go(True, False, True)
    assert len(passes) == 2


def test_a_pass_with_no_database_is_skipped_and_the_next_one_runs(scheduled):  # #215
    go, passes, beats = scheduled
    go(OperationalError("SELECT", {}, Exception("gone")), True)
    assert (len(passes), beats) == (2, [False])


def test_no_transaction_stays_open_between_passes(monkeypatch, session):  # #215
    monkeypatch.setattr(worker, "beat", lambda ok=True: None)
    worker.tick(queue_for(session, lambda _: httpx.Response(404)), now=lambda: NOW)
    assert not session.in_transaction()


@pytest.fixture
def leases(monkeypatch):
    """Two workers' leases on a real MySQL, under a name of their own."""
    engine = create_engine(os.environ["TEST_DATABASE_URL"])
    monkeypatch.setattr(worker, "engine", engine)
    monkeypatch.setattr(worker.Lease, "NAME", "binhopper-test-lease")
    mine, theirs = worker.Lease(), worker.Lease()
    yield mine, theirs
    mine.drop()
    theirs.drop()
    engine.dispose()


mysql_only = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="MySQL only")


@mysql_only
def test_one_worker_at_a_time_holds_the_real_lock(leases):  # #215
    mine, theirs = leases
    assert mine.hold() and mine.hold()
    assert not theirs.hold()
    mine.drop()
    assert theirs.hold()


@mysql_only
def test_the_lock_is_taken_again_after_mysql_drops_an_idle_connection(leases):  # #215
    mine, theirs = leases
    assert mine.hold()
    mine.connection.execute(text("SET SESSION wait_timeout = 1"))  # eight hours, in one second
    time.sleep(2)
    assert mine.hold()
    assert not theirs.hold()


@mysql_only
def test_a_lock_another_worker_took_meanwhile_is_not_taken_back(leases):  # #215
    mine, theirs = leases
    assert mine.hold()
    mine.connection.execute(text("SET SESSION wait_timeout = 1"))
    time.sleep(2)
    assert theirs.hold()
    assert not mine.hold()

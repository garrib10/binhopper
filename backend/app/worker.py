"""Run separately: python -m app.worker [--enqueue masters:123] [--once]."""
import argparse
import logging
from datetime import timedelta

from apscheduler.schedulers.blocking import BlockingScheduler
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.catalog_refresh import apply_response, expire
from app.config import settings
from app.db import SessionLocal, engine
from app.discogs import RequestQueue, enqueue
from app.discogs_import import drain_imports
from app.inventory import drain_inventory
from app.monitoring import beat, setup_logging
from app.models import CatalogJob, utcnow

log = logging.getLogger(__name__)
ANOTHER_WORKER = "Another catalog worker owns the queue"


class Lease:
    """The MySQL lock that keeps a second worker from running its own quota queue.

    The lock lives as long as its connection, and MySQL drops a connection that has been
    idle for eight hours (`wait_timeout`) or when it restarts. So every pass calls `hold()`
    first: it keeps the connection in use, and takes the lock again if it was lost (#215).
    """

    NAME = "binhopper-discogs-worker"

    def __init__(self):
        self.connection = None

    def hold(self, wait: int = 0) -> bool:
        """Whether this worker has the lock, waiting up to `wait` seconds for another to let go."""
        if engine.dialect.name != "mysql":
            return True
        if self.connection is not None:
            try:
                if self.connection.scalar(text("SELECT IS_USED_LOCK(:name) = CONNECTION_ID()"), {"name": self.NAME}) == 1:
                    return True
            except DBAPIError:
                log.info("The worker's lock connection was closed; taking the lock again")
            self.drop()
        # Autocommit: no transaction stays open between passes.
        self.connection = engine.connect().execution_options(isolation_level="AUTOCOMMIT")
        if self.connection.scalar(text("SELECT GET_LOCK(:name, :wait)"), {"name": self.NAME, "wait": wait}) == 1:
            return True
        self.drop()
        return False

    def drop(self):
        """Close the connection for real (not back to the pool), which also releases the lock."""
        if self.connection is not None:
            self.connection.invalidate()
            self.connection.close()
            self.connection = None


def drain(queue, now=utcnow):
    s = queue.session
    expire(s, now())
    drain_inventory(queue, now)
    drain_imports(queue, now)
    jobs = s.scalars(select(CatalogJob).where(CatalogJob.next_fetch <= now()).order_by(CatalogJob.id)).all()
    for job in jobs:
        try:
            payload = queue.get(job.kind, job.discogs_id)
            apply_response(s, job.kind, payload, now())
            job.next_fetch = now() + timedelta(hours=5)
            s.commit()
        except Exception:
            s.rollback()
            log.warning("Catalog job %s failed; retry scheduled", job.id)
            job.next_fetch = now() + timedelta(minutes=5)
            s.commit()
    expire(s, now())


def tick(queue, now=utcnow):
    """One scheduled pass, then a heartbeat; a failed pass reports /fail and the next one retries."""
    try:
        drain(queue, now)
        queue.session.commit()  # hand the connection back, rather than leave a transaction open until the next pass
    except Exception:
        queue.session.rollback()
        log.exception("Worker pass failed")
        beat(ok=False)
        return
    beat()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--enqueue", action="append", default=[], metavar="KIND:ID")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    # The lease prevents overlapping Railway worker instances from running separate quota
    # queues during deployment/restart. Never run the worker in the API.
    lease, lost = Lease(), False
    try:
        if not lease.hold(wait=30):  # a deploy starts the new worker just before it stops the old one
            raise SystemExit(ANOTHER_WORKER)
        with SessionLocal() as session:
            for task in args.enqueue:
                kind, identifier = task.split(":", 1)
                enqueue(session, kind, int(identifier))
            queue = RequestQueue(session, settings.discogs_token, settings.discogs_user_agent)
            try:
                tick(queue)
                if not args.once:
                    scheduler = BlockingScheduler(timezone="UTC")

                    def scheduled_pass():
                        nonlocal lost
                        try:
                            lost = not lease.hold()
                        except DBAPIError:
                            log.exception("Worker pass skipped: no database")
                            beat(ok=False)
                            return
                        if lost:
                            scheduler.shutdown(wait=False)
                        else:
                            tick(queue)

                    scheduler.add_job(scheduled_pass, "interval", minutes=5, max_instances=1, coalesce=True)
                    scheduler.start()
            finally:
                queue.close()
    finally:
        lease.drop()
    if lost:
        raise SystemExit(ANOTHER_WORKER)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    setup_logging("worker")
    main()

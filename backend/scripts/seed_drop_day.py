"""Add a FICTIONAL Record Store Day, 12 days from now, to the sample data (#57).

For local work, the system tests and a hand check on staging. Never run it in production: it
refuses when the sample shops (scripts/seed_sample.py) aren't there.

Run from backend/, after seed_sample:  python -m scripts.seed_drop_day
"""

from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import DropDay, DropRelease, DropShop, Store, utcnow

RELEASES = [
    ("Lowlight Choir", "Night Garden", "2×LP", "Smoke vinyl · 3,000 copies"),
    ("The Velvet Hours", "Live at the Paradise", "LP", "First vinyl release"),
    ("Marisol Kane", "Demos & Detours", "10″", "Picture disc"),
    ("Copper Static", "Tidal (Remixes)", "12″", "Clear vinyl"),
    ("Ada Brennan", "Hollow Pines", "LP", "Numbered"),
    ("The Late Trains", "Porch Songs", "LP", "Yellow vinyl"),
]
SHOPS = [  # name, doors, which of RELEASES it expects (None: hasn't said)
    ("Spin Cycle Records", "Doors 7 am · Line wristbands at 6", [0, 2, 3]),
    ("Second Pressing", "Doors 8 am · Limit 1 per title", [0]),
    ("Groove Merchant", None, None),
]


def seed(session) -> bool:
    stores = {s.name: s for s in session.scalars(select(Store).where(Store.name.in_([n for n, *_ in SHOPS])))}
    if len(stores) < len(SHOPS):
        raise SystemExit("The sample shops aren't here. Run scripts.seed_sample first (never in production).")
    today = utcnow().date()
    if session.scalar(select(DropDay.id).where(DropDay.day >= today).limit(1)) is not None:
        return False
    day = DropDay(day=today + timedelta(days=12), name="Record Store Day")
    session.add(day)
    session.flush()
    releases = [DropRelease(drop_day_id=day.id, key=f"sample-{n}", artist=artist, title=title, format=form, details=details)
                for n, (artist, title, form, details) in enumerate(RELEASES)]
    session.add_all(releases)
    session.flush()
    session.add_all(DropShop(drop_day_id=day.id, store_id=stores[name].id, doors=doors,
                             expects=None if expects is None else [releases[i].id for i in expects])
                    for name, doors, expects in SHOPS)
    session.commit()
    return True


if __name__ == "__main__":
    with SessionLocal() as s:
        print("Added a sample Record Store Day." if seed(s) else "A Record Store Day is already loaded; nothing changed.")

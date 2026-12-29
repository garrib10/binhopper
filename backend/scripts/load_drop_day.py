"""Load a Record Store Day from two spreadsheets saved as CSV (docs/DROP_DAY.md; #57).

Run from backend/:
  python -m scripts.load_drop_day 2027-04-17 --releases releases.csv --shops shops.csv --check
  python -m scripts.load_drop_day 2027-04-17 --releases releases.csv --shops shops.csv

Each file is the complete list: run it again after any change. Leave a file out to keep what's
loaded. Everything is checked before anything changes, and --check changes nothing at all.
"""

import argparse
import csv
import re
import sys
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import DropDay, DropPick, DropRelease, DropShop, Store

NAME = "Record Store Day"
RELEASE_COLUMNS = {"key": 80, "artist": 255, "title": 255, "format": 40, "details": 255}
SHOP_COLUMNS = {"shop_key": 255, "doors": 160, "expects": 100_000}
KEY = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


class BadFile(ValueError):
    """Something to fix in a file; the message says where."""


@dataclass
class Result:
    releases: int
    shops: int
    picks_removed: int


def read_rows(path: Path, columns: dict[str, int], key: str) -> list[dict[str, str]]:
    try:
        with path.open(newline="", encoding="utf-8-sig") as source:
            reader = csv.DictReader(source, strict=True)
            if reader.fieldnames != list(columns):
                raise BadFile(f"{path.name}: the first row must be exactly {','.join(columns)}")
            rows, seen = [], set()
            for number, raw in enumerate(reader, 2):
                if None in raw or None in raw.values():
                    raise BadFile(f"{path.name} row {number}: wrong number of columns")
                row = {name: value.strip() for name, value in raw.items()}
                for name, limit in columns.items():
                    if len(row[name]) > limit:
                        raise BadFile(f"{path.name} row {number}: {name} is longer than {limit} characters")
                if not KEY.fullmatch(row[key]):
                    raise BadFile(f"{path.name} row {number}: {key} must be small letters, numbers and dashes")
                if row[key] in seen:
                    raise BadFile(f"{path.name} row {number}: {row[key]} is in the file twice")
                seen.add(row[key])
                rows.append(row)
            return rows
    except (UnicodeDecodeError, csv.Error) as error:
        raise BadFile(f"{path.name}: not a CSV file saved as UTF-8 ({error})") from error


def load(session, day: date, releases: Path | None, shops: Path | None, *, name: str = NAME,
         remove_picks: bool = False, check: bool = False) -> Result:
    release_rows = read_rows(releases, RELEASE_COLUMNS, "key") if releases else None
    shop_rows = read_rows(shops, SHOP_COLUMNS, "shop_key") if shops else None
    for number, row in enumerate(release_rows or [], 2):
        if not row["artist"] or not row["title"]:
            raise BadFile(f"{releases.name} row {number}: artist and title are required")
    try:
        result = _load(session, day, name, release_rows, shop_rows, shops, remove_picks)
        if check:
            session.rollback()
        else:
            session.commit()
        return result
    except Exception:
        session.rollback()
        raise


def _load(session, day, name, release_rows, shop_rows, shops_path, remove_picks) -> Result:
    drop = session.scalar(select(DropDay).where(DropDay.day == day))
    if drop is None:
        drop = DropDay(day=day, name=name)
        session.add(drop)
        session.flush()
    drop.name = name
    known = {r.key: r for r in session.scalars(select(DropRelease).where(DropRelease.drop_day_id == drop.id))}
    picks_removed = 0
    if release_rows is not None:
        gone = [r for key, r in known.items() if key not in {row["key"] for row in release_rows}]
        if gone:
            picks_removed = session.scalar(select(func.count()).select_from(DropPick).where(
                DropPick.release_id.in_([r.id for r in gone])))
            if picks_removed and not remove_picks:
                raise BadFile(f"{len(gone)} releases are no longer in the file ({', '.join(sorted(r.key for r in gone)[:5])}…) and "
                              f"people have them on their lists ({picks_removed} picks). If a key was changed, change it "
                              "back. If they really are off the list, run again with --remove-picks")
        for row in release_rows:
            release = known.get(row["key"])
            if release is None:
                release = known[row["key"]] = DropRelease(drop_day_id=drop.id, key=row["key"])
                session.add(release)
            release.artist, release.title = row["artist"], row["title"]
            release.format, release.details = row["format"] or None, row["details"] or None
        for release in gone:
            for pick in session.scalars(select(DropPick).where(DropPick.release_id == release.id)):
                session.delete(pick)
            session.flush()
            session.delete(known.pop(release.key))
        session.flush()
        if gone and shop_rows is None:  # shops keep only releases that are still on the list
            left = {r.id for r in known.values()}
            for shop in session.scalars(select(DropShop).where(DropShop.drop_day_id == drop.id)):
                if shop.expects is not None:
                    shop.expects = [i for i in shop.expects if i in left]
    if shop_rows is not None:
        stores = {s.shop_key: s for s in session.scalars(select(Store))}
        entries = {s.store_id: s for s in session.scalars(select(DropShop).where(DropShop.drop_day_id == drop.id))}
        for number, row in enumerate(shop_rows, 2):
            where = f"{shops_path.name} row {number}"
            store = stores.get(row["shop_key"])
            if store is None:
                raise BadFile(f"{where}: no shop has the key {row['shop_key']}")
            if not store.active:
                raise BadFile(f"{where}: {row['shop_key']} is marked closed in the shop list")
            words = row["expects"].split()
            expects = None if not words else [] if words == ["none"] else list(dict.fromkeys(words))
            for key in expects or []:
                if key not in known:
                    raise BadFile(f"{where}: no release has the key {key}")
            shop = entries.pop(store.id, None)
            if shop is None:
                shop = DropShop(drop_day_id=drop.id, store_id=store.id)
                session.add(shop)
            shop.doors = row["doors"] or None
            shop.expects = None if expects is None else [known[key].id for key in expects]
        for shop in entries.values():
            session.delete(shop)
    session.flush()
    return Result(releases=len(known), picks_removed=picks_removed, shops=session.scalar(
        select(func.count()).select_from(DropShop).where(DropShop.drop_day_id == drop.id)))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("day", type=date.fromisoformat, help="the date, as YYYY-MM-DD")
    parser.add_argument("--releases", type=Path)
    parser.add_argument("--shops", type=Path)
    parser.add_argument("--name", default=NAME)
    parser.add_argument("--remove-picks", action="store_true", help="also remove dropped releases from people's lists")
    parser.add_argument("--check", action="store_true", help="check the files and change nothing")
    args = parser.parse_args(argv)
    try:
        with SessionLocal() as session:
            result = load(session, args.day, args.releases, args.shops, name=args.name,
                          remove_picks=args.remove_picks, check=args.check)
    except (BadFile, OSError) as error:
        print(f"Nothing was changed. {error}", file=sys.stderr)
        return 1
    print(f"{'Checked, nothing changed' if args.check else 'Loaded'}: {args.name} {args.day}, "
          f"{result.releases} releases, {result.shops} shops taking part"
          + (f", {result.picks_removed} picks removed" if result.picks_removed else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

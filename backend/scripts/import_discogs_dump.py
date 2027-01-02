"""Offline CC0 import of Discogs' monthly dumps: every vinyl release, with its album and artist.

Never downloads files. Only artists and albums that a vinyl release needs are stored. Memory is
bounded: the artists and masters files are staged in a temporary SQLite file (about 2 GB for a
full month), and the releases file is streamed. Safe to run again: only what changed is written.
"""
import argparse
import csv
import gzip
import html
import json
import re
import sqlite3
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from xml.etree import ElementTree as ET

from sqlalchemy import delete, insert, select, update

from app.bios import ids_in, plain_bio, stored_bio
from app.db import SessionLocal
from app.models import Album, AlbumGenre, Artist, Pressing
from app.scan import barcode_digits
from app.search_words import analyze, index_albums, index_artists, without_number, words

BATCH = 1000
ALBUM_COLUMNS = ["discogs_master_id", "artist", "title"]


def records(path: Path, tag: str, containing: bytes = b"", keep=None):
    """Each <tag> element of a dump, one at a time. `containing`, and `keep` (which gets the raw text),
    skip the others without parsing them.

    Yields None for a record that isn't valid XML, so one bad record doesn't end an import.
    """
    opener = gzip.open if path.suffix == ".gz" else open
    start, end = f"<{tag} ".encode(), f"</{tag}>".encode()
    plain = f"<{tag}>".encode()  # artists have no attributes
    rest = b""
    with opener(path, "rb") as stream:
        while chunk := stream.read(1 << 20):
            *found, rest = (rest + chunk).split(end)
            for text in found:
                if containing not in text or (keep and not keep(text)):
                    continue
                at = min((k for k in (text.find(start), text.find(plain)) if k >= 0), default=0)
                try:
                    yield ET.fromstring(text[at:] + end)
                except ET.ParseError:
                    yield None


def upsert(s, model, key, value, **fields):
    row = s.scalar(select(model).where(getattr(model, key) == value))
    if row is None:
        row = model(**{key: value}, **fields)
        s.add(row)
    else:
        for name, item in fields.items():
            setattr(row, name, item)
    s.flush()
    return row


def number(value):
    """A Discogs id or year, or None: some credits have a name and no id."""
    return int(value) if value and value.strip().isdecimal() else None


def clip(value, size):
    return value[:size] if value else None


def artist_name(node):
    return clip(without_number(node.findtext("name") or ""), 255)


def artist(s, node, *, from_api=False):
    identifier = number(node.findtext("id") or node.get("id"))
    if identifier is None:
        return None
    # A credit may not contain profile; do not erase an artist dump's richer profile.
    fields = {"name": artist_name(node) or f"Artist {identifier}", "api_fetched_at": None}
    old = s.scalar(select(Artist).where(Artist.discogs_artist_id == identifier))
    if from_api and old is not None and old.api_fetched_at is None:
        return old
    if old is not None and old.api_fetched_at is not None:
        fields["bio"] = None
        fields["origin"] = None
    if node.find("profile") is not None:
        fields["bio"] = stored_bio(s, node.findtext("profile"))
    return upsert(s, Artist, "discogs_artist_id", identifier, **fields)


def tracks(node):
    return [{"position": t.findtext("position") or "", "title": t.findtext("title") or ""}
            for t in node.findall("tracklist/track")]


def genre_rows(node):
    """(genre, style) pairs: each genre alone, then each style under the first genre."""
    first = (node.findtext("genres/genre") or "Other")[:60]
    return [(g.text[:60], None) for g in node.findall("genres/genre") if g.text] + [
        (first, style.text[:60]) for style in node.findall("styles/style") if style.text]


def album(s, node, identifier, *, from_api=False):
    credit = node.find("artists/artist")
    a = artist(s, credit, from_api=from_api) if credit is not None else None
    if a is None:
        return None
    row = upsert(s, Album, "discogs_master_id", identifier, artist_id=a.id,
                 title=clip(node.findtext("title"), 255) or "Untitled", year=number(node.findtext("year")) or None,
                 tracklist=tracks(node), api_fetched_at=None)
    s.execute(delete(AlbumGenre).where(AlbumGenre.album_id == row.id))
    s.add_all(AlbumGenre(album_id=row.id, genre=genre, style=style) for genre, style in genre_rows(node))
    s.flush()
    return row


def is_vinyl(node):
    return any(f.get("name") == "Vinyl" for f in node.findall("formats/format"))


def descriptions(node):
    formats = node.findall("formats/format")
    found = [d.text for f in formats for d in f.findall("descriptions/description") if d.text]
    return found + [f.get("text") for f in formats if f.get("text")]


def places(country):
    """The places in a Discogs country: "USA, Canada & Europe" is US, Canada and Europe."""
    found = {part.strip() for part in re.split("[,&]", country or "")} - {""}
    return {"US" if place in ("USA", "North America (inc Mexico)") else place for place in found}


def id_in(pattern: bytes, identifiers):
    """A `keep` for records(): the first id the pattern finds is one of these."""
    find, wanted = re.compile(pattern).search, {str(identifier).encode() for identifier in identifiers}
    return lambda text: bool(found := find(text)) and found[1] in wanted


def read_albums(path):
    """A list of albums to import (docs/CATALOG.md): Discogs master id -> the artist and title people know."""
    with path.open(newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source, strict=True)
        if reader.fieldnames != ALBUM_COLUMNS:
            raise ValueError(f"The columns must be {','.join(ALBUM_COLUMNS)}")
        albums = {}
        for row in reader:
            identifier = number(row["discogs_master_id"])
            named = None not in row and all((row[name] or "").strip() for name in ("artist", "title"))
            if not identifier or identifier in albums or not named or "\n" in row["artist"] + row["title"]:
                raise ValueError(f"Line {reader.line_num}: needs a new Discogs master id, an artist and a title")
            albums[identifier] = f"{row['artist'].strip()} {row['title'].strip()}"
    if not albums:
        raise ValueError("No albums in the list")
    return albums


@dataclass(frozen=True)
class Filter:
    """Which vinyl releases to import. The full files don't fit a small database (docs/CATALOG.md)."""

    lps_only: bool = False
    countries: frozenset[str] = frozenset()  # none = everywhere; "Worldwide" releases always count
    bootlegs: bool = True
    albums: dict[int, str] = field(default_factory=dict)  # Discogs master id -> its common name; none = every album

    def takes(self, node):
        found = descriptions(node)
        if self.lps_only and not {"LP", "Album"} & set(found):
            return False
        if not self.bootlegs and "Unofficial Release" in found:
            return False
        return not self.countries or bool(places(node.findtext("country")) & (self.countries | {"Worldwide"}))


EVERYTHING = Filter()


def release_type(node):
    """What this release says its album is, or None."""
    found = descriptions(node)
    return "Compilations" if "Compilation" in found else "Live" if "Live" in found else None


def released_year(node):
    return number((node.findtext("released") or "")[:4]) or None


def pressing_fields(node):
    found = descriptions(node)
    details = ", ".join(found)
    exclusive = next((kind for text, kind in [("Artist Store Exclusive", "artist"),
                                              ("Retailer Exclusive", "retailer")]
                      if text.lower() in details.lower()), None)
    label = node.find("labels/label")
    barcode = next((b.get("value") for b in node.findall("identifiers/identifier")
                    if b.get("type") == "Barcode"), None)
    return dict(label=label.get("name", "")[:255] if label is not None else None,
                catalog_no=label.get("catno", "")[:100] if label is not None else None,
                barcode=barcode[:32] if barcode else None, barcode_digits=barcode_digits(barcode),
                format="LP" if "LP" in found else "Vinyl",
                variant_note=details[:255] or None, exclusive_kind=exclusive,
                exclusive_to=details[:120] if exclusive else None, api_fetched_at=None)


def release(s, node, *, from_api=False):
    if not is_vinyl(node):
        return False
    master_id = int(node.findtext("master_id") or 0)
    # Releases without a master get a deterministic negative identity in the master column.
    identifier = master_id or -int(node.get("id"))
    a = s.scalar(select(Album).where(Album.discogs_master_id == identifier))
    if a is None:
        a = album(s, node, identifier, from_api=from_api)
    if a is None:
        return False
    if not from_api:
        a.tracklist = a.tracklist or tracks(node)
        a.year = a.year or released_year(node)
        a.release_type = release_type(node) or a.release_type
    upsert(s, Pressing, "discogs_release_id", int(node.get("id")), album_id=a.id, **pressing_fields(node))
    return True


class Staged:
    """The artists, masters and labels files in a temporary SQLite file, to look up by Discogs id."""

    def __init__(self, folder):
        self.db = sqlite3.connect(Path(folder) / "staged.sqlite")
        self.db.execute("PRAGMA journal_mode = OFF")
        self.db.execute("PRAGMA synchronous = OFF")

    def fill(self, table, rows):
        self.db.execute(f"CREATE TABLE IF NOT EXISTS {table} (id INTEGER PRIMARY KEY, body TEXT)")
        self.db.executemany(f"INSERT OR REPLACE INTO {table} VALUES (?, ?)",
                            ((identifier, json.dumps(body, ensure_ascii=False)) for identifier, body in rows))
        self.db.commit()

    def album_artists(self):
        """The Discogs ids of the staged albums' main artists."""
        return {json.loads(body)[0] for (body,) in self.db.execute("SELECT body FROM masters")} - {None}

    def ids_in_bios(self):
        """The Discogs ids the staged artists' bios mention."""
        found = ids_in("")
        for (body,) in self.db.execute("SELECT body FROM artists"):
            for kind, ids in ids_in(json.loads(body)[1]).items():
                found[kind] |= ids
        return found

    def plain_bios(self, bios):
        """Bios with names instead of Discogs' codes, in one lookup for each kind."""
        wanted = [ids_in(bio) for bio in bios]
        names = {kind: {identifier: body[column] for identifier, body in
                        self.get(kind, set().union(*(ids[kind] for ids in wanted))).items()}
                 for kind, column in (("artists", 0), ("masters", 2), ("labels", 0))}
        return [plain_bio(bio, names) for bio in bios]

    def get(self, table, identifiers):
        marks = ",".join("?" * len(identifiers))
        return {key: json.loads(body) for key, body in
                self.db.execute(f"SELECT id, body FROM {table} WHERE id IN ({marks})", list(identifiers))}


def credit(node):
    """(Discogs id, name) of the first credited artist; the id is None when Discogs gives none."""
    found = node.find("artists/artist")
    if found is None:
        return None, None
    return number(found.findtext("id")) or None, artist_name(found)


def artist_rows(path, only=None):
    for node in records(path, "artist", keep=None if only is None else id_in(rb"<id>(\d+)</id>", only)):
        identifier = number(node.findtext("id")) if node is not None else None
        if identifier:
            yield identifier, [artist_name(node), node.findtext("profile")]


def master_rows(path, only=None):
    for node in records(path, "master", keep=None if only is None else id_in(rb'<master id="(\d+)"', only)):
        identifier = number(node.get("id")) if node is not None else None
        if identifier:
            yield identifier, [*credit(node), clip(node.findtext("title"), 255), number(node.findtext("year")) or None,
                               tracks(node), genre_rows(node)]


def label_rows(path, only=None):
    """Only names. Labels hold labels, so records() can't split this file."""
    named, rest = re.compile(rb"<label><id>(\d+)</id><name>([^<]*)</name>"), b""
    with (gzip.open if path.suffix == ".gz" else open)(path, "rb") as stream:
        while chunk := stream.read(1 << 20):
            text = rest + chunk
            at = 0
            for found in named.finditer(text):
                at = found.end()
                if only is None or int(found[1]) in only:
                    yield int(found[1]), [without_number(html.unescape(found[2].decode()))]
            rest = text[max(at, len(text) - 2000):]


def sync(s, model, key, wanted):
    """Insert or update many rows in a few queries. `wanted` maps each key to its columns.

    Rows that already match aren't written. Returns {key: row id} and the keys that already existed.
    """
    if not wanted:
        return {}, set()
    column = getattr(model, key)
    names = list(dict.fromkeys(name for fields in wanted.values() for name in fields))
    existing = {row[1]: row for row in s.execute(
        select(model.id, column, *(getattr(model, name) for name in names)).where(column.in_(wanted)))}
    changed = {}
    for identifier, fields in wanted.items():
        if identifier in existing:
            row = existing[identifier]
            new = {name: value for name, value in fields.items() if getattr(row, name) != value}  # only what changed
            if model is Album and new.keys() & {"title", "artist_id", "year", "other_names"}:
                new |= {"apple_music_url": None, "apple_music_checked_at": None}  # look it up again (#351)
            if new:
                changed.setdefault(tuple(sorted(new)), []).append({"id": row.id, **new})
    for rows in changed.values():
        s.execute(update(model), rows)
    missing = [{key: identifier, **fields} for identifier, fields in wanted.items() if identifier not in existing]
    ids = {identifier: row.id for identifier, row in existing.items()}
    if missing:
        # Same columns together and NULLs spelled out, or SQLAlchemy splits this into many small INSERTs.
        missing.sort(key=lambda row: sorted(row))
        s.execute(insert(model).execution_options(render_nulls=True), missing)
        ids.update((identifier, row_id) for row_id, identifier in
                   s.execute(select(model.id, column).where(column.in_([row[key] for row in missing]))))
    return ids, set(existing)


class Importer:
    def __init__(self, s, staged, common_names):
        self.s, self.staged, self.common_names = s, staged, common_names
        self.artists = {}  # Discogs id -> row id, for what this run has stored
        self.albums = {}  # Discogs master id -> [row id, has tracks, has a year, pressings, live ones, compilations]
        self.counts = {"artists": 0, "masters": 0, "releases": 0}
        self.skipped = 0

    def add(self, nodes):
        """Store one batch of vinyl releases and everything they need, then commit."""
        firsts, later = {}, []
        for node in nodes:
            identifier = number(node.findtext("master_id")) or -int(node.get("id"))
            if identifier in self.albums or identifier in firsts:
                later.append((identifier, node))
            else:
                firsts[identifier] = node
        self.add_albums(firsts)
        for identifier, node in later:
            self.fill_gaps(identifier, node)
        wanted = {}
        for node in nodes:
            known = self.albums.get(number(node.findtext("master_id")) or -int(node.get("id")))
            if known is None:
                self.skipped += 1
            else:
                wanted[int(node.get("id"))] = {"album_id": known[0], **pressing_fields(node)}
        sync(self.s, Pressing, "discogs_release_id", wanted)
        index_albums(self.s.connection(), {fields["album_id"] for fields in wanted.values()})
        self.counts["releases"] += len(wanted)
        self.s.commit()
        self.s.expunge_all()
        for identifier in [k for k in firsts if k < 0]:
            self.albums.pop(identifier, None)  # no other release can belong to it

    def add_albums(self, firsts):
        masters = self.staged.get("masters", [k for k in firsts if k > 0])
        albums, genres = {}, {}
        for identifier, node in firsts.items():
            master = masters.get(identifier)
            artist_id, name = credit(node)
            if master and master[0]:
                artist_id, name = master[0], master[1]
            if artist_id is None:
                continue  # nobody to file it under; a later release of the same album may say
            _, _, title, year, played, tags = master or [
                None, None, clip(node.findtext("title"), 255), None, [], genre_rows(node)]
            albums[identifier] = dict(artist=(artist_id, name), title=title or "Untitled",
                                      year=year or released_year(node), tracklist=played or tracks(node),
                                      kind=release_type(node))
            genres[identifier] = [tuple(tag) for tag in tags]
        self.add_artists(dict(fields["artist"] for fields in albums.values()))
        wanted = {identifier: dict(artist_id=self.artists[fields["artist"][0]], title=fields["title"],
                                   tracklist=fields["tracklist"], api_fetched_at=None,
                                   **({"year": fields["year"]} if fields["year"] else {}),  # keep one a later pressing gave
                                   **({"release_type": fields["kind"]} if identifier < 0 and fields["kind"] else {}),
                                   **({"other_names": self.other_names(identifier, fields)} if self.common_names else {}))
                  for identifier, fields in albums.items()}
        ids, old = sync(self.s, Album, "discogs_master_id", wanted)
        for identifier, fields in wanted.items():
            self.albums[identifier] = [ids[identifier], bool(fields["tracklist"]), "year" in fields, 0, 0, 0]
            self.count_type(identifier, albums[identifier]["kind"])
        self.set_genres({ids[k]: genres[k] for k in wanted}, {ids[k] for k in old})
        self.counts["masters"] += len(wanted)

    def other_names(self, identifier, fields):
        """What people call this album, when that has words its Discogs title and artist don't (#353)."""
        common = self.common_names.get(identifier)
        return clip(common, 255) if set(words(common)) - set(words(f"{fields['artist'][1]} {fields['title']}")) else None

    def add_artists(self, credits):
        new = {identifier: name for identifier, name in credits.items() if identifier not in self.artists}
        staged = self.staged.get("artists", new)
        bios = dict(zip(staged, self.staged.plain_bios([bio for _, bio in staged.values()]), strict=True))
        wanted = {}
        for identifier, name in new.items():
            full_name = staged.get(identifier, (None,))[0]
            wanted[identifier] = {"name": full_name or name or f"Artist {identifier}", "api_fetched_at": None,
                                  **({"bio": bios[identifier]} if identifier in bios else {})}
        ids, _ = sync(self.s, Artist, "discogs_artist_id", wanted)
        index_artists(self.s.connection(), ids.values())
        self.artists.update(ids)
        self.counts["artists"] += len(wanted)

    def set_genres(self, wanted, existing):
        if existing:
            stored = {}
            for album_id, genre, style in self.s.execute(select(AlbumGenre.album_id, AlbumGenre.genre, AlbumGenre.style)
                                                         .where(AlbumGenre.album_id.in_(existing))):
                stored.setdefault(album_id, []).append((genre, style))
            same = {k for k in existing if set(stored.get(k, [])) == set(wanted[k])}
            if existing - same:
                self.s.execute(delete(AlbumGenre).where(AlbumGenre.album_id.in_(existing - same)))
            wanted = {k: v for k, v in wanted.items() if k not in same}
        rows = [dict(album_id=k, genre=genre, style=style) for k, pairs in wanted.items() for genre, style in pairs]
        if rows:
            self.s.execute(insert(AlbumGenre).execution_options(render_nulls=True), rows)

    def fill_gaps(self, identifier, node):
        """A later pressing adds what the album's first one didn't say."""
        known = self.albums.get(identifier)
        if known is None:
            self.add_albums({identifier: node})
            return
        new = {}
        if not known[1] and (played := tracks(node)):
            new["tracklist"] = played
        if not known[2] and (year := released_year(node)):
            new["year"] = year
        self.count_type(identifier, release_type(node))
        if new:
            sync(self.s, Album, "discogs_master_id", {identifier: new})
            known[1:3] = known[1] or "tracklist" in new, known[2] or "year" in new

    def count_type(self, identifier, kind):
        known = self.albums[identifier]
        known[3] += 1
        known[4] += kind == "Live"
        known[5] += kind == "Compilations"

    def set_types(self):
        """An album is live or a compilation when most of its pressings say so: one odd pressing doesn't count."""
        types = [(identifier, "Compilations" if 2 * compilations > pressings else "Live" if 2 * live > pressings else "Studio")
                 for identifier, (_, _, _, pressings, live, compilations) in self.albums.items()]
        for start in range(0, len(types), BATCH):
            sync(self.s, Album, "discogs_master_id",
                 {identifier: {"release_type": kind} for identifier, kind in types[start:start + BATCH]})
            self.s.commit()


def import_path(s, path: Path, limit: int | None = None, say=lambda _: None, only: Filter = EVERYTHING):
    """Import a folder with one artists, masters and releases dump, and labels if it's there (only for names in
    artists' bios). `limit`: only the first N releases taken."""
    files = {}
    for kind in ("artists", "masters", "releases", "labels"):
        found = sorted(path.glob(f"*{kind}.xml*"))
        if kind == "labels" and not found:
            continue
        if len(found) != 1:
            raise ValueError(f"Expected exactly one {kind}.xml[.gz] file in {path}")
        files[kind] = found[0]
    with tempfile.TemporaryDirectory() as folder:
        staged = Staged(folder)
        try:
            say("Reading albums")
            staged.fill("masters", master_rows(files["masters"], only.albums or None))
            say("Reading artists")
            staged.fill("artists", artist_rows(files["artists"], staged.album_artists() if only.albums else None))
            staged.fill("labels", ())
            mentioned = ids_in("")
            if only.albums:  # the artists and albums in their bios aren't on the list
                say("Reading names for the artists' bios")
                mentioned = staged.ids_in_bios()
                for kind, rows in (("artists", artist_rows), ("masters", master_rows)):
                    if missing := mentioned[kind] - staged.get(kind, mentioned[kind]).keys():
                        staged.fill(kind, rows(files[kind], missing))
            if "labels" not in files:
                say("No labels file: a label that a bio links to by number reads \"a label\"")
            elif mentioned["labels"] or not only.albums:
                staged.fill("labels", label_rows(files["labels"], mentioned["labels"] if only.albums else None))
            say("Reading releases")
            importer, batch, taken, left_out, began = Importer(s, staged, only.albums), [], 0, 0, time.monotonic()
            for node in records(files["releases"], "release", containing=b'"Vinyl"',
                                keep=only.albums and id_in(rb"<master_id[^>]*>(\d+)<", only.albums)):
                if node is None:
                    importer.skipped += 1
                    continue
                if not is_vinyl(node):
                    continue
                if not only.takes(node):
                    left_out += 1
                    continue
                batch.append(node)
                taken += 1
                if len(batch) == BATCH or taken == limit:
                    importer.add(batch)
                    batch = []
                    if taken % (100 * BATCH) == 0:
                        say(f"{taken:,} vinyl releases, {taken / (time.monotonic() - began):,.0f} a second")
                if taken == limit:
                    break
            if batch:
                importer.add(batch)
            importer.set_types()
        finally:
            staged.db.close()
    if left_out:
        say(f"Left out {left_out:,} vinyl releases you didn't ask for")
    if taken != limit and (missing := only.albums.keys() - importer.albums.keys()):
        say(f"No release to import for {len(missing)} of the listed albums: {', '.join(map(str, sorted(missing)))}")
    if importer.skipped:
        say(f"Skipped {importer.skipped:,} releases that can't be read or have no artist id")
    return importer.counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--path", type=Path)
    parser.add_argument("--sample", action="store_true")
    parser.add_argument("--limit", type=int, help="only the first N vinyl releases, for a trial")
    parser.add_argument("--lps-only", action="store_true", help="leave out singles and EPs")
    parser.add_argument("--countries", default="", metavar="LIST",
                        help='only releases from these, as Discogs names them, e.g. "US, Canada, UK, Europe"')
    parser.add_argument("--no-bootlegs", action="store_true", help="leave out Discogs' \"Unofficial Release\"")
    parser.add_argument("--albums", type=Path, metavar="FILE",
                        help="only the albums in this list, e.g. ../data/catalog/well-known-albums.csv")
    args = parser.parse_args()
    if bool(args.path) == args.sample or (args.limit is not None and args.limit < 1):
        parser.error("Choose --path DIR or --sample, with optional positive --limit")
    path = Path(__file__).resolve().parents[1] / "tests/fixtures/discogs_cc0" if args.sample else args.path
    try:
        albums = read_albums(args.albums) if args.albums else {}
    except (OSError, ValueError, csv.Error) as problem:
        parser.error(f"--albums: {problem}")
    with SessionLocal() as session:
        print(import_path(session, path, args.limit, say=lambda text: print(text, flush=True),
                          only=Filter(args.lps_only, frozenset(places(args.countries)), not args.no_bootlegs, albums)))
        analyze(session.connection())


if __name__ == "__main__":
    main()

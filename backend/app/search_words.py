"""The words Search looks things up by, kept in `album_words` and `artist_words` (#215).

Reading every title for "contains these letters" takes minutes on a full catalog. Looking up
words by how they start uses an index. The tables follow the ORM by themselves (`follow` below);
bulk writes that skip it, like the monthly import, call `index_albums` and `index_artists`.
"""

import re
import unicodedata

from sqlalchemy import delete, event, insert, inspect, select, tuple_
from sqlalchemy.orm import Session

from app.models import Album, AlbumWord, Artist, ArtistWord, Pressing

LONGEST = 40
CHUNK = 1000
MOST_TERMS = 8  # each one is a join, and MySQL stops at 61
# Letters Unicode doesn't split into a plain letter and an accent.
PLAIN = str.maketrans({"ø": "o", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i"})
SMALL = {"a", "an", "and", "of", "the"}  # in so many titles that they only count on their own


def without_number(name):
    """Discogs numbers artists who share a name; "Adele (3)" is just Adele to everyone else (#353)."""
    return re.sub(r"(?<=\S) \(\d+\)$", "", name.strip())


def every_word(text):
    """The words in a name, without case, accents or apostrophes: "Don't Störe" is dont, store."""
    folded = unicodedata.normalize("NFKD", (text or "").casefold())
    folded = "".join(c for c in folded if not unicodedata.combining(c)).casefold().translate(PLAIN)
    return re.findall(r"[^\W_]+", re.sub("['’‘`´]", "", folded))


def words(text):
    """The different words in a name, as Search keeps them."""
    return list(dict.fromkeys(word[:LONGEST] for word in every_word(text)))


def terms(q):
    """What a search looks up: (word, whole). A word matches from its start; `whole` ones only exactly."""
    found = words(without_number(q))  # a name copied from Discogs
    telling = [w for w in found if w not in SMALL and len(w) > 1]
    if telling:
        return [(w, False) for w in telling[:MOST_TERMS]]
    return [(w, True) for w in found[:MOST_TERMS]]


def having(table, term):
    word, whole = term
    return table.word == word if whole else table.word.startswith(word)


def index_albums(conn, ids):
    """Bring the words of these albums (title, other names and labels) up to date."""
    for some in chunks(ids):
        wanted = {id: set(words(f"{title} {other or ''}")) for id, title, other in
                  conn.execute(select(Album.id, Album.title, Album.other_names).where(Album.id.in_(some)))}
        for id, label in conn.execute(select(Pressing.album_id, Pressing.label).distinct()
                                      .where(Pressing.album_id.in_(some), Pressing.label.is_not(None))):
            if id in wanted:
                wanted[id].update(words(label))
        store(conn, AlbumWord, "album_id", some, wanted)


def index_artists(conn, ids):
    for some in chunks(ids):
        wanted = {id: set(words(name)) for id, name in conn.execute(select(Artist.id, Artist.name).where(Artist.id.in_(some)))}
        store(conn, ArtistWord, "artist_id", some, wanted)


def chunks(ids):
    ids = sorted(ids)
    return [ids[start:start + CHUNK] for start in range(0, len(ids), CHUNK)]


def store(conn, table, key, ids, wanted):
    owner = getattr(table, key)
    before = {(word, id) for word, id in conn.execute(select(table.word, owner).where(owner.in_(ids)))}
    after = {(word, id) for id, found in wanted.items() for word in found}
    for some in chunks(before - after):
        conn.execute(delete(table).where(tuple_(table.word, owner).in_(some)))
    if after - before:
        # Two requests may add the same record at once: whoever is second has nothing to add.
        conn.execute(insert(table).prefix_with("IGNORE", dialect="mysql").prefix_with("OR IGNORE", dialect="sqlite"),
                     [{"word": word, key: id} for word, id in sorted(after - before)])


def index_everything(conn):
    """Every album and artist, for a migration. It reads today's columns, so only the newest one may call it."""
    for model, index in ((Artist, index_artists), (Album, index_albums)):
        last = 0
        while ids := conn.scalars(select(model.id).where(model.id > last).order_by(model.id).limit(CHUNK)).all():
            index(conn, ids)
            last = ids[-1]


def changed(row, name):
    return inspect(row).attrs[name].history.has_changes()


def analyze(conn):
    """Tell MySQL how big the catalog tables are now. It picks slow ways to search on old figures, and this
    ends the transaction, so it's for after a bulk load only."""
    if conn.dialect.name == "mysql":
        conn.exec_driver_sql("ANALYZE TABLE artists, albums, album_genres, pressings, album_words, artist_words").all()


@event.listens_for(Session, "after_flush")
def follow(session, _):
    """Whatever adds, renames or removes a record also updates its words, in the same transaction."""
    albums, artists = set(), set()
    for row in [*session.new, *session.dirty, *session.deleted]:
        gone = row in session.deleted
        if isinstance(row, Album) and (gone or changed(row, "title") or changed(row, "other_names")):
            albums.add(row.id)
        elif isinstance(row, Artist) and (gone or changed(row, "name")):
            artists.add(row.id)
        elif isinstance(row, Pressing) and (gone or changed(row, "label") or changed(row, "album_id")):
            albums.update({row.album_id, *inspect(row).attrs.album_id.history.deleted} - {None})
    if albums:
        index_albums(session.connection(), albums)
    if artists:
        index_artists(session.connection(), artists)

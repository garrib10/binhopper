"""Artist bios without Discogs' codes (#355)."""
import time

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, select, text

from app.bios import ids_in, plain_bio
from app.catalog_refresh import apply_response
from app.config import settings
from app.models import Album, Artist, utcnow
from scripts import import_discogs_dump as dump
from scripts.seed_sample import load as load_sample
from tests.helpers import NOW
from tests.test_catalog_dump import artist, load, master, release, writes  # noqa: F401  (load is a fixture)
from tests.test_migrations import BACKEND

NAMES = {"artists": {46481: "John Lennon"}, "masters": {28578: "Free Jazz"}, "labels": {1866: "Columbia"}}


@pytest.mark.parametrize("bio, plain", [
    ("featuring [a46481] (vocals)", "featuring John Lennon (vocals)"),
    ("His album \"[m=28578]\" and [m28578]", "His album \"Free Jazz\" and Free Jazz"),
    ("signed to [l1866] in 1953", "signed to Columbia in 1953"),
    ("[a=Justice (3)] and [A=David Kendrick]", "Justice and David Kendrick"),
    ("[l=MCA Records], [a=311], [a=Neu!], [a=Name [UK]]", "MCA Records, 311, Neu!, Name [UK]"),
    ("ex-[url=http://www.discogs.com/artist/Utopia+(5)]Utopia[/url] [url]https://example.com[/url]", "ex-Utopia https://example.com"),
    ("[url=https://example.com][a=Oasis (2)][/url]", "Oasis"),
    ("[b]Bass[/b]\n[I]Ron[/I] [u]x[/u]", "Bass\nRon x"),
    # Ids nobody can name still read as a sentence.
    ("with [a9], on [l9], after [m9]", "with another artist, on a label, after an album"),
    ("the single \"[r=1222236]\", '[i][r=5][/i]' and [r7]", "the single a record, a record and a record"),
    # Ordinary brackets stay.
    ("born Saul [Slash] Hudson [passed away 1987], side [A1]", "born Saul [Slash] Hudson [passed away 1987], side [A1]"),
    ("the pEneLOpe[s], What [i] Am, [S]he, sax [S], bass [B]", "the pEneLOpe[s], What [i] Am, [S]he, sax [S], bass [B]"),
    ("[b]Bass[/b]: Bob [b]", "Bass: Bob [b]"),
    # Codes that were cut off or never closed.
    ("Open and [a=Unclosed", "Open and Unclosed"), ("cut [a464", "cut"), ("cut [url=http://exam", "cut"), ("stray[/url] [/b]", "stray"),
    ("[a=] x [quote=Bob]hi[/quote]", "x hi"), ("[url=http://a.com/x[1]]T[/url]", "T"),
    ("[M=28578], [R=12]", "Free Jazz, a record"),
    ("\"Hello\"[a9]\"World\" and '[a9]'s", "\"Hello\"another artist\"World\" and 'another artist's"),
    ("[a" + "9" * 5000 + "] and [m=99999999999999999999]", "another artist and an album"),  # too long to be ids
    ("<script>alert(1)</script>", "<script>alert(1)</script>"),  # shown as text by the page
    ("", ""), (None, None),
])
def test_plain_bio(bio, plain):
    assert plain_bio(bio, NAMES) == plain
    assert plain_bio(plain, NAMES) == plain  # again changes nothing


def test_a_name_that_looks_like_a_code_stays():
    assert plain_bio("[a1] made [m2]", {"artists": {1: "Foo [m9] Bar"}, "masters": {2: "Rio [b]"}}) == "Foo [m9] Bar made Rio [b]"


@pytest.mark.parametrize("piece", ["[url]", "[url=", "[url=a ", "[a=", "[a=x", "[a=x [y", "[b]", "\"[i]", "'", "[", "[a1", "[a1]", "[quote=x"])
def test_a_broken_bio_is_not_slow(piece):  # it's cleaned on each visit when it came from the API
    bio = (piece * 65000)[:65000]
    began = time.perf_counter()
    plain_bio(bio, {})
    ids_in(bio)
    assert time.perf_counter() - began < 2  # the first version took up to 15 seconds


def test_ids_in():
    assert ids_in("[a" + "1" * 20 + "]")["artists"] == set()
    assert ids_in("[a1] [a=2] [l3] [m=4] [m5] [r6]") == {"artists": {1}, "labels": {3}, "masters": {4, 5}, "releases": {6}}
    assert not any(ids_in(None).values())


BIO = "By [a2] and [a=Tool (2)], on [l7] &amp; [l8], after [m=20], [a99]."
DUMP = ([artist(1, "One", BIO), artist(2, "Two (4)")], [master(10, 1), master(20, 2, "Second")], [release(100, 1, 10)])
LABELS = ('<labels>\n<label><id>7</id><name>Rock &amp; Roll (2)</name><sublabels><label id="8">Wrong</label></sublabels></label>\n'
          '<label><id>8</id><name>Eight</name></label>\n</labels>')


@pytest.mark.parametrize("only", [dump.EVERYTHING, dump.Filter(albums={10: "One Album"})])
@pytest.mark.parametrize("labels, on", [(LABELS, "Rock & Roll & Eight"), (None, "a label & a label")])
def test_the_import_stores_bios_with_names(session, load, tmp_path, only, labels, on):  # noqa: F811
    if labels:
        (tmp_path / "labels.xml").write_text(labels, encoding="utf-8")
    _, said = load(*DUMP, only=only)
    assert any("No labels file" in text for text in said) == (labels is None)
    assert dict(session.execute(select(Artist.name, Artist.bio)).all()) == {
        "One": f"By Two and Tool, on {on}, after Second, another artist."}
    sent = writes(session)
    load(*DUMP, only=only)
    assert sent == []


def test_label_names_split_across_reads(tmp_path, monkeypatch):
    path = tmp_path / "labels.xml"
    many = "".join(f"<label><id>{n}</id><name>Label {n}</name><profile>{'x' * 700}</profile></label>" for n in range(1, 4001))
    path.write_text(f"<labels>{many}</labels>")  # over two 1 MB reads
    assert [row for row in dump.label_rows(path)] == [(n, [f"Label {n}"]) for n in range(1, 4001)]
    assert list(dump.label_rows(path, {5})) == [(5, ["Label 5"])]


def test_a_very_long_bio_still_fits(session, load):  # noqa: F811
    load([artist(1, "One", "[a2]" * 16000), artist(2, "A much longer name")], [master(10, 1)], [release(100, 1, 10)])
    assert len(session.scalar(select(Artist.bio)).encode()) <= 65000


def test_a_bio_from_the_api_is_cleaned_when_it_is_stored(client, session):
    load_sample(session)
    session.scalar(select(Album)).discogs_master_id = 20
    session.add_all([Artist(name="Stevie Nicks", discogs_artist_id=2),
                     Artist(name="From the API", discogs_artist_id=3, api_fetched_at=NOW)])  # may not be kept
    row = apply_response(session, "artists", {"id": 9, "name": "New (2)", "profile": "With [a2], [a3], made [m=20] for [l5]."}, utcnow())
    session.commit()
    assert client.get(f"/api/artists/{row.id}").json()["bio"] == "With Stevie Nicks, another artist, made Rumours for a label."
    apply_response(session, "artists", {"id": 9, "name": "New (2)"}, utcnow())
    assert row.bio == ""


def test_the_page_shows_a_stored_bio_as_it_is(client, session):  # a name can look like a code
    load_sample(session)
    row = session.scalar(select(Artist))
    for bio in ("Made Reborn [r331] with Atmo[S]phere", None):
        row.bio = bio
        session.commit()
        assert client.get(f"/api/artists/{row.id}").json()["bio"] == bio


def test_the_migration_cleans_stored_bios(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'legacy.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    command.upgrade(cfg, "c35301")
    engine = create_engine(url)
    bios = {1: "With [a12] and [a99]", 2: None, 3: "Plain [passed away 1987]", 4: "On [m=20] by [a=Tool (2)]" + "x" * 40000}
    with engine.begin() as conn:
        for id, bio in bios.items():
            conn.execute(text("INSERT INTO artists (id, name, bio, discogs_artist_id) VALUES (:id, :name, :bio, :discogs)"),
                         {"id": id, "name": f"Artist {id}", "bio": bio, "discogs": 10 + id})
        conn.execute(text("INSERT INTO albums (id, artist_id, title, tracklist, cached_at, discogs_master_id) "
                          "VALUES (1, 1, 'Second', '[]', '2026-01-01', 20)"))
    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        assert dict(conn.execute(text("SELECT id, bio FROM artists")).all()) == {
            1: "With Artist 2 and another artist", 2: None, 3: bios[3], 4: "On Second by Tool" + "x" * 40000}

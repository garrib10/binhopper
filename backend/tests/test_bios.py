"""Artist bios without Discogs' codes (#355)."""
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.bios import ids_in, plain_bio
from app.models import Album, Artist
from scripts import import_discogs_dump as dump
from scripts.seed_sample import load as load_sample
from tests.helpers import NOW
from tests.test_catalog_dump import artist, load, master, release, writes  # noqa: F401  (load is a fixture)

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
    # Codes that were cut off or never closed.
    ("[b]Open and [a=Unclosed", "Open and Unclosed"), ("cut [a464", "cut"), ("cut [url=http://exam", "cut"), ("stray[/url] [/b]", "stray"),
    ("<script>alert(1)</script>", "<script>alert(1)</script>"),  # shown as text by the page
    ("", ""), (None, None),
])
def test_plain_bio(bio, plain):
    assert plain_bio(bio, NAMES) == plain
    assert plain_bio(plain, NAMES) == plain  # again changes nothing


def test_ids_in():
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
    load(*DUMP, only=only)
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


def test_the_artist_page_cleans_bios_stored_with_codes(client, session):
    load_sample(session)
    row = session.scalar(select(Artist))
    gone = Artist(name="Expired", discogs_artist_id=3, api_fetched_at=NOW - timedelta(hours=7))
    session.add_all([Artist(name="Stevie Nicks", discogs_artist_id=2), gone])
    session.scalar(select(Album)).discogs_master_id = 20
    row.bio = "With [a2], [a3] and [a4], made [m=20] for [l5]."
    session.commit()
    assert client.get(f"/api/artists/{row.id}").json()["bio"] == (
        "With Stevie Nicks, another artist and another artist, made Rumours for a label.")
    row.bio = None
    session.commit()
    assert client.get(f"/api/artists/{row.id}").json()["bio"] is None

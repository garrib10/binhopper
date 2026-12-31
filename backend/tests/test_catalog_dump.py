"""The monthly Discogs dump import on the shapes the full files have and the 30-release sample doesn't (#215)."""
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from sqlalchemy import event, func, select

from app.catalog_refresh import apply_response
from app.models import Album, AlbumGenre, AlbumWord, Artist, CollectionItem, Pressing, User, WishlistItem
from app.search_words import words
from scripts import import_discogs_dump as dump, seed_sample
from tests.helpers import NOW
from tests.test_catalog_import import SAMPLE

WELL_KNOWN = Path(__file__).resolve().parents[2] / "data/catalog/well-known-albums.csv"


def artist(identifier, name="Someone", profile=""):
    return f"<artist><id>{identifier}</id><name>{name}</name><profile>{profile}</profile></artist>"


def credit(identifier, name="Someone"):
    return f"<artists><artist>{f'<id>{identifier}</id>' if identifier else ''}<name>{name}</name></artist></artists>"


def master(identifier, by, title="Album", year=1971, genres="<genre>Rock</genre>"):
    return (f'<master id="{identifier}">{credit(by)}<genres>{genres}</genres><styles><style>Folk Rock</style></styles>'
            f"<year>{year}</year><title>{title}</title></master>")


def release(identifier, by, master_id=0, title="Album", fmt="Vinyl", says=("LP",), tracks=("One",), released="1975-03-01",
            country="US"):
    return (f'<release id="{identifier}" status="Accepted">{credit(by)}<title>{title}</title>'
            f'<labels><label name="Label" catno="CAT 1"/></labels>'
            f'<formats><format name="{fmt}" qty="1" text=""><descriptions>'
            f'{"".join(f"<description>{d}</description>" for d in says)}</descriptions></format></formats>'
            f"<genres><genre>Jazz</genre></genres><country>{country}</country><released>{released}</released>"
            + (f'<master_id is_main_release="true">{master_id}</master_id>' if master_id else "")
            + f'<tracklist>{"".join(f"<track><position>A{i}</position><title>{t}</title></track>" for i, t in enumerate(tracks, 1))}'
              "</tracklist></release>")


@pytest.fixture
def load(session, tmp_path):
    def run(artists=(), masters=(), releases=(), **options):
        for kind, found in (("artists", artists), ("masters", masters), ("releases", releases)):
            (tmp_path / f"{kind}.xml").write_text(f"<{kind}>\n" + "\n".join(found) + f"\n</{kind}>", encoding="utf-8")
        said = []
        return dump.import_path(session, tmp_path, say=said.append, **options), said
    return run


def titles(session):
    return dict(session.execute(select(Album.discogs_master_id, Album.title)).all())


def writes(session):
    """Counts the INSERT, UPDATE and DELETE statements sent from here on."""
    sent = []

    @event.listens_for(session.get_bind(), "before_cursor_execute")
    def note(conn, cursor, statement, *_):
        if statement.split()[0] in ("INSERT", "UPDATE", "DELETE"):
            sent.append(statement)
    return sent


def test_an_album_whose_artist_has_no_id_does_not_stop_the_import(session, load):
    """One in about 13,000 albums has it, and it ended the whole import."""
    counts, said = load([artist(1)], [master(10, None, "No id"), master(20, 1, "Fine")],
                        [release(100, None, 10), release(200, 1, 20), release(300, None),
                         release(400, "0"), release(500, "²")])
    assert titles(session) == {20: "Fine"}
    assert counts["releases"] == 1
    assert said[-1] == "Skipped 4 releases that can't be read or have no artist id"


def test_the_release_can_name_the_artist_its_album_has_no_id_for(session, load):
    load([artist(1, "Known")], [master(10, None, "Kept")], [release(100, None, 10), release(101, 1, 10)])
    album = session.scalar(select(Album))
    assert (album.title, album.artist.name) == ("Kept", "Known")
    assert session.scalars(select(Pressing.discogs_release_id).order_by(Pressing.discogs_release_id)).all() == [100, 101]


def test_only_what_a_vinyl_release_needs_is_stored(session, load):
    counts, _ = load([artist(1, "On vinyl", "Bio"), artist(2, "Only on CD"), artist(3, "Never credited")],
                     [master(10, 1), master(20, 2)],
                     [release(100, 1, 10), release(200, 2, 20, fmt="CD"), release(201, 2, 20, fmt="CD", says=("Vinyl",))])
    assert counts == {"artists": 1, "masters": 1, "releases": 1}
    assert session.execute(select(Artist.name, Artist.bio)).all() == [("On vinyl", "Bio")]
    assert titles(session) == {10: "Album"}


def test_a_broken_record_and_very_long_text_do_not_stop_the_import(session, load):
    counts, said = load([artist(1, "N" * 300, "é" * 60000)], [master(10, 1, "T" * 300)],
                        ['<release id="1"><formats><format name="Vinyl"/></oops></release>', release(100, 1, 10)])
    assert counts["releases"] == 1 and "Skipped 1 " in said[-1]
    album = session.scalar(select(Album))
    assert (len(album.title), len(album.artist.name)) == (255, 255)
    assert len(album.artist.bio.encode()) <= 65535  # MySQL TEXT


@pytest.mark.parametrize("batch", [1, 2, 1000])
def test_later_pressings_fill_in_the_album_in_any_batch(session, load, monkeypatch, batch):
    monkeypatch.setattr(dump, "BATCH", batch)
    load([artist(1)], [master(10, 1, year=0)],
         [release(100, 1, 10, tracks=(), released=""), release(101, 1, 10, tracks=("Side one",), released="1980",
                                                                          says=("LP", "Compilation")),
          release(102, 1, 10, tracks=("Other",), released="1999", says=("LP", "Compilation"))])
    album = session.scalar(select(Album))
    assert (album.tracklist, album.year, album.release_type) == ([{"position": "A1", "title": "Side one"}], 1980, "Compilations")
    assert session.scalar(select(func.count()).select_from(Pressing)) == 3


@pytest.mark.parametrize("batch", [1, 1000])
def test_a_year_from_a_later_pressing_survives_the_next_import(session, load, monkeypatch, batch):  # #351
    monkeypatch.setattr(dump, "BATCH", batch)
    first, later = release(100, 1, 10, released=""), [release(101, 1, 10, released=year) for year in ("1980", "1981")]
    load([artist(1)], [master(10, 1, year=0)], [first, later[0]])
    album = session.scalar(select(Album))
    album.apple_music_url = "https://music.apple.com/us/album/x/1"
    session.commit()
    sent = writes(session)
    load([artist(1)], [master(10, 1, year=0)], [first, later[0]])
    assert sent == []
    load([artist(1)], [master(10, 1, year=0)], [first, later[1]])
    assert session.execute(select(Album.year, Album.apple_music_url)).one() == (1981, None)  # another year: look it up again


@pytest.mark.parametrize("batch", [1, 1000])
def test_one_odd_pressing_does_not_make_an_album_a_compilation(session, load, monkeypatch, batch):  # #344
    monkeypatch.setattr(dump, "BATCH", batch)
    odd, plain, live = ("LP", "Compilation"), ("LP",), ("LP", "Live")
    dump_of = ([artist(1)], [master(10, 1), master(20, 1), master(30, 1)],
               [release(100 * m + i, 1, m, says=says) for m, pressings in
                ((10, [odd, plain, plain]), (20, [plain, odd, odd]), (30, [live, live, odd])) for i, says in enumerate(pressings)]
               + [release(1, 1, says=odd)])
    load(*dump_of)
    kinds = dict(session.execute(select(Album.discogs_master_id, Album.release_type)).all())
    assert kinds == {10: "Studio", 20: "Compilations", 30: "Live", -1: "Compilations"}
    sent = writes(session)
    load(*dump_of)
    assert sent == []


def test_a_release_without_a_master_is_its_own_album(session, load):
    load([artist(1)], [], [release(100, 1, title="Private press")])
    album = session.scalar(select(Album))
    assert (album.discogs_master_id, album.title, album.year) == (-100, "Private press", 1975)
    assert session.execute(select(AlbumGenre.genre, AlbumGenre.style)).all() == [("Jazz", None)]


def test_next_months_import_writes_only_what_changed(session, load):
    artists, releases = [artist(1), artist(2)], [release(100, 1, 10), release(200, 2, 20), release(300, 2)]
    load(artists, [master(10, 1), master(20, 2)], releases)
    sent = writes(session)
    load(artists, [master(10, 1), master(20, 2)], releases)
    assert sent == []
    load(artists, [master(10, 1, "Retitled", genres="<genre>Folk</genre>"), master(20, 2)], releases)
    assert titles(session) == {10: "Retitled", 20: "Album", -300: "Album"}
    assert set(session.execute(select(AlbumGenre.genre, AlbumGenre.style).join(Album, Album.id == AlbumGenre.album_id)
                               .where(Album.discogs_master_id == 10)).all()) == {("Folk", None), ("Folk", "Folk Rock")}
    assert session.scalar(select(func.count()).select_from(Pressing)) == 3


def test_an_album_a_scan_added_becomes_permanent_and_keeps_its_cover(session, load):
    row = apply_response(session, "masters", {"id": 10, "title": "From Discogs' API", "artists": [{"id": 1, "name": "Someone"}],
                                              "images": [{"uri": "https://i.discogs.com/cover.jpg"}]}, NOW)
    session.commit()
    kept = row.id
    load([artist(1, "Someone", "Bio")], [master(10, 1, "From the dump")], [release(100, 1, 10)])
    album = session.scalar(select(Album))
    assert (album.id, album.title, album.api_fetched_at) == (kept, "From the dump", None)
    assert album.cover_url == "https://i.discogs.com/cover.jpg"
    assert (album.artist.api_fetched_at, album.artist.bio) == (None, "Bio")


def test_the_number_of_queries_does_not_grow_with_the_number_of_releases(session):
    """It asked the database about every record in turn, which is days for the full files."""
    sent = []
    event.listen(session.get_bind(), "before_cursor_execute", lambda *a: sent.append(a[2]))
    dump.import_path(session, SAMPLE)
    assert session.scalar(select(func.count()).select_from(Pressing)) == 30
    assert len(sent) < 25  # one for each of the 30 releases would be more


def test_you_can_import_part_of_the_catalog(session, load):
    """The full one is about 8 GB; Railway Hobby allows 5."""
    near = dump.Filter(lps_only=True, countries=frozenset({"US", "Canada", "UK", "Europe"}), bootlegs=False)
    counts, said = load([artist(1), artist(2, "Only on a single")], [master(10, 1), master(20, 2)], [
        release(1, 1, 10), release(2, 1, 10, says=("Album",), country="USA, Canada &amp; Europe"),
        release(3, 1, 10, country="Worldwide"), release(4, 1, 10, country="UK &amp; Ireland"),
        release(5, 2, 20, says=("7\"", "Single")), release(6, 1, 10, country="Japan"), release(7, 1, 10, country=""),
        release(8, 1, 10, says=("LP", "Unofficial Release")), release(9, 1, 10, fmt="CD")], only=near)
    assert session.scalars(select(Pressing.discogs_release_id).order_by(Pressing.discogs_release_id)).all() == [1, 2, 3, 4]
    assert session.scalars(select(Artist.name)).all() == ["Someone"]
    assert counts == {"artists": 1, "masters": 1, "releases": 4}
    assert said[-1] == "Left out 4 vinyl releases you didn't ask for"


def test_you_can_import_a_list_of_albums(session, load):  # #344
    counts, said = load([artist(1, "Wanted", "A bio"), artist(2, "Not wanted"), artist(3, "No vinyl")],
                        [master(10, 1, "Rumours"), master(20, 2, "Other"), master(100, 2, "Starts the same"), master(30, 3)],
                        [release(1, 1, 10), release(2, 1, 10), release(3, 2, 20), release(4, 2, 100), release(5, 1),
                         release(6, 1, 10, says=("LP", "Unofficial Release")), release(7, 3, 30, fmt="CD")],
                        only=dump.Filter(albums=dict.fromkeys([10, 30, 40], "x"), bootlegs=False))
    assert titles(session) == {10: "Rumours"}
    assert session.execute(select(Artist.name, Artist.bio)).all() == [("Wanted", "A bio")]
    assert counts == {"artists": 1, "masters": 1, "releases": 2}
    assert "No release to import for 2 of the listed albums: 30, 40" in said


def test_a_trial_run_does_not_call_albums_it_never_reached_missing(session, load):  # #344
    _, said = load([artist(1)], [master(10, 1), master(20, 1)], [release(1, 1, 10), release(2, 1, 20)],
                   only=dump.Filter(albums=dict.fromkeys([10, 20], "x")), limit=1)
    assert not [text for text in said if "No release" in text]


def test_a_list_of_albums_leaves_everything_else_alone_and_can_run_again(session, load, monkeypatch):  # #344
    user = User(username="digger", email="digger@example.com")
    session.add(user)
    load([artist(1)], [master(20, 1, "Already here")], [release(3, 1, 20)])
    here = session.scalar(select(Album))
    pressing = here.pressings[0]
    session.add_all([WishlistItem(user_id=user.id, album_id=here.id),
                     CollectionItem(user_id=user.id, pressing_id=pressing.id)])
    session.commit()
    kept = (here.id, pressing.id)
    dump_of = ([artist(1), artist(2)], [master(10, 2, "Rumours"), master(20, 1, "Already here")], [release(1, 2, 10), release(3, 1, 20)])
    only = dump.Filter(albums=dict.fromkeys([10], "x"))
    load(*dump_of, only=only)
    assert titles(session) == {10: "Rumours", 20: "Already here"}
    assert (session.scalars(select(WishlistItem.album_id)).one(), session.scalars(select(CollectionItem.pressing_id)).one()) == kept
    sent = writes(session)
    load(*dump_of, only=only)
    assert not [s for s in sent if "albums" in s or "pressings" in s or "artists" in s]


@pytest.mark.parametrize("name, shown", [("Adele (3)", "Adele"), ("E.B.E. (12)", "E.B.E."), ("Sunn O)))", "Sunn O)))"),
                                         ("Blink-182", "Blink-182"), ("Up (3) Down", "Up (3) Down"), ("Live (Band)", "Live (Band)"),
                                         ("(4)", "(4)"), ("Twice (2) (3)", "Twice (2)")])
def test_discogs_number_is_not_part_of_an_artists_name(session, load, name, shown):  # #353
    load([artist(1, name)], [master(10, 1)], [release(100, 1, 10)])
    assert session.scalars(select(Artist.name)).all() == [shown]


def test_a_name_from_a_credit_or_the_api_has_no_number_either(session, load):  # #353
    load([], [], [release(100, 7).replace("Someone", "Oasis (2)")])
    apply_response(session, "artists", {"id": 8, "name": "Tool (2)"}, NOW)
    apply_response(session, "masters", {"id": 10, "title": "Holy Diver", "artists": [{"id": 9, "name": "Dio (2)"}]}, NOW)
    assert set(session.scalars(select(Artist.name))) == {"Oasis", "Tool", "Dio"}


def test_artists_with_the_same_name_stay_apart(session, load):  # #353
    load([artist(1, "Adele"), artist(2, "Adele (3)")], [master(10, 1, "Other"), master(20, 2, "21")],
         [release(100, 1, 10), release(200, 2, 20)])
    assert session.execute(select(Artist.discogs_artist_id, Artist.name, Album.title).join(Album).order_by(
        Artist.discogs_artist_id)).all() == [(1, "Adele", "Other"), (2, "Adele", "21")]


def test_other_names_come_from_the_list_and_stay(session, load):  # #353
    dump_of = ([artist(1, "Led Zeppelin")],
               [master(10, 1, "Untitled").replace("Someone", "Led Zeppelin"),
                master(20, 1, "Houses Of The Holy").replace("Someone", "Led Zeppelin")],
               [release(100, 1, 10), release(200, 1, 20)])
    names = {10: "Led Zeppelin Led Zeppelin IV", 20: "Led Zeppelin Houses Of The Holy"}
    load(*dump_of, only=dump.Filter(albums=names))
    def stored():
        return dict(session.execute(select(Album.discogs_master_id, Album.other_names)).all())
    assert stored() == {10: names[10], 20: None}  # only where it adds a word
    sent = writes(session)
    load(*dump_of)  # next month, without the list
    assert (stored(), sent) == ({10: names[10], 20: None}, [])
    assert {w for w in session.scalars(select(AlbumWord.word))} >= {"untitled", "iv"}


# What people search for, what Discogs calls it (artist, title), and its master id in the list.
KNOWN_AS = [("led zeppelin iv", "Led Zeppelin", "Untitled", 4300), ("the white album", "The Beatles", "The Beatles", 46402),
            ("gza", "The Genius", "Liquid Swords", 25167), ("man-machine", "Kraftwerk", "Die Mensch•Maschine", 4010),
            ("justice cross", "Justice (3)", "†", 35065), ("superfly", "Curtis Mayfield", "Super Fly", 126717),
            ("norman fucking rockwell", "Lana Del Rey", "Norman F*****g Rockwell!", 1597875),
            ("bob marley catch a fire", "The Wailers", "Catch A Fire", 65824),
            ("iggy and the stooges", "The Stooges", "Raw Power", 38175)]


def test_well_known_albums_are_found_by_the_name_people_use(client, session, load):  # #353
    seed_sample.load(session)  # the ZIP search starts from
    load([artist(master_id, by) for _, by, _, master_id in KNOWN_AS],
         [master(master_id, master_id, title).replace("Someone", by) for _, by, title, master_id in KNOWN_AS],
         [release(n, master_id, master_id) for n, (*_, master_id) in enumerate(KNOWN_AS, 1)],
         only=dump.Filter(albums=dump.read_albums(WELL_KNOWN)))
    def found(q):
        return [a["title"] for a in client.get("/api/search", params={"q": q, "type": "all"}).json()["albums"]]
    for q, _, title, _ in KNOWN_AS:
        assert found(q) == [title], q
        if words(title):  # Discogs' own name still works; "†" has no words to search for
            assert title in found(title), title
    assert found("justice") == ["†"]


def test_the_well_known_albums_list_can_be_read():  # #344
    albums = dump.read_albums(WELL_KNOWN)
    assert 300 <= len(albums) <= 600 and albums[38722] == "Fleetwood Mac Rumours"


@pytest.mark.parametrize("text, problem", [
    ("id,artist,title\n1,A,B\n", "columns"), ("discogs_master_id,artist,title\n", "No albums"),
    ("discogs_master_id,artist,title\n1,A,B\n1,A,C\n", "Line 3"), ("discogs_master_id,artist,title\nx,A,B\n", "Line 2"),
    ("discogs_master_id,artist,title\n1,A\n", "Line 2"), ("discogs_master_id,artist,title\n1,A,B,C\n", "Line 2"),
    ("discogs_master_id,artist,title\n1,A,\"B\n2,C,D\n", "unexpected end"), ("discogs_master_id,artist,title\n1, ,B\n", "Line 2"),
    ("discogs_master_id,artist,title\n1,A,\"B\n2,C,D\"\n", "Line 3")])
def test_a_bad_list_of_albums_stops_before_the_import(monkeypatch, tmp_path, capsys, text, problem):  # #344
    (tmp_path / "list.csv").write_text(text, encoding="utf-8")
    monkeypatch.setattr(dump, "SessionLocal", MagicMock(side_effect=AssertionError("opened the database")))
    monkeypatch.setattr("sys.argv", ["import_discogs_dump", "--path", str(tmp_path), "--albums", str(tmp_path / "list.csv")])
    with pytest.raises(SystemExit):
        dump.main()
    assert problem in capsys.readouterr().err


@pytest.mark.parametrize("typed, expected", [
    ("US, Canada, UK, Europe", {"US", "Canada", "UK", "Europe"}), ("USA & Canada", {"US", "Canada"}),
    ("North America (inc Mexico)", {"US"}), ("", set()), (None, set())])
def test_countries_as_discogs_writes_them(typed, expected):
    assert dump.places(typed) == expected


def test_the_filter_options_reach_the_import(monkeypatch, tmp_path):
    asked = []
    monkeypatch.setattr(dump, "SessionLocal", MagicMock())  # never the database in .env
    monkeypatch.setattr(dump, "analyze", lambda _: asked.append("statistics"))  # once the import is done (#215)
    monkeypatch.setattr(dump, "import_path", lambda s, path, limit, say, only: asked.append(only))
    for options in ([], ["--lps-only", "--no-bootlegs", "--countries", "US, UK"]):
        monkeypatch.setattr("sys.argv", ["import_discogs_dump", "--path", str(tmp_path), *options])
        dump.main()
    assert asked == [dump.Filter(), "statistics", dump.Filter(True, frozenset({"US", "UK"}), False), "statistics"]

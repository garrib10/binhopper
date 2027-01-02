"""The Apple Music button opens the album when we're sure of it (#351). Apple is always faked."""
import httpx
import pytest
from sqlalchemy import select, update

from app.apple_music import album_link, best_match
from app.models import Album, Artist, utcnow
from scripts import find_apple_music as script
from scripts.import_discogs_dump import sync

BASE = "https://music.apple.com/us/album/"


def result(artist, title, year, link="x/1"):
    return {"artistName": artist, "collectionName": title, "releaseDate": f"{year}-02-04T08:00:00Z",
            "collectionViewUrl": f"{BASE}{link}?uo=4", "artworkUrl100": "https://example.com/cover.jpg"}


@pytest.mark.parametrize("artist, title, year, other, results, link", [
    ("Fleetwood Mac", "Rumours", 1977, None, [result("Fleetwood Mac", "Rumours", 1977)], "x/1"),
    ("The Beatles", "Abbey Road", 1969, None, [result("Beatles", "Abbey Road (2019 Mix) [Remastered]", 1969)], None),
    ("The Beatles", "Abbey Road", 1969, None, [result("The Beatles", "Abbey Road (Remastered)", 1969)], "x/1"),
    ("Simon & Garfunkel", "Bookends", 1968, None, [result("Simon and Garfunkel", "Bookends", 1968)], "x/1"),
    ("Mötley Crüe", "Dr. Feelgood", 1989, None, [result("Motley Crue", "dr feelgood", 1989)], "x/1"),
    # The plainest edition wins, wherever it is in the list.
    ("Nirvana", "Nevermind", 1991, None, [result("Nirvana", "Nevermind (Super Deluxe Edition)", 1991, "d/2"),
                                          result("Nirvana", "Nevermind", 1991, "n/3")], "n/3"),
    # Not this album.
    ("Pink Floyd", "The Dark Side Of The Moon", 1973, None, [result("Pink Floyd", "The Wall", 1979)], None),
    ("Fleetwood Mac", "Fleetwood Mac", 1975, None, [result("Fleetwood Mac", "Fleetwood Mac", 1968)], None),
    ("Weezer", "Weezer", 1994, None, [result("Weezer", "Weezer (Teal Album)", 2019), result("Weezer", "Weezer (Blue Album)", 1994)], None),
    ("Moby", "Play", 1999, None, [result("Moby", "Play: The B Sides", 1999), result("Tribute Band", "Play", 1999)], None),
    ("Olivia Rodrigo", "Sour", 2021, None, [result("Olivia Rodrigo", "Sour - Single", 2021)], None),
    ("Fleetwood Mac", "Rumours", None, None, [result("Fleetwood Mac", "Rumours", 1977)], None),  # no year to check
    # The name people use works too (#353).
    ("Led Zeppelin", "Untitled", 1971, "Led Zeppelin Led Zeppelin IV", [result("Led Zeppelin", "Led Zeppelin IV (Remaster)", 1971)], "x/1"),
    ("Justice", "†", 2007, None, [result("Justice", "Justice", 2007), result("Justice", "", 2007)], None),
    ("Justice", "†", 2007, None, [result("Justice", "†", 2007)], "x/1"),
    # Other recordings, whatever their brackets say.
    *[("Olivia Rodrigo", "Sour", 2021, None, [result("Olivia Rodrigo", f"SOUR ({what})", 2021)], None)
      for what in ("Video Version", "Live Version", "Instrumental Version", "Karaoke Version", "Commentary Version",
                   "A Cappella Version", "Remix Edition", "Acoustic Edition", "Bonus Disc", "Deluxe Demos Edition",
                   "Spanish Version", "Piano Version", "Sped Up Version", "Version", "Volume 2 Deluxe Edition")],
    *[("Olivia Rodrigo", "Sour", 2021, None, [result("Olivia Rodrigo", f"SOUR{what}", 2021)], "x/1")
      for what in (" (2021 Remaster)", " [Super Deluxe Edition]", " (Collector's Edition)", " - 20th Anniversary Edition",
                   " (Deluxe Edition) [2021 Remaster]", " (Expanded & Remastered)", " (Bonus Track Version)")],
    ("Queen", "Greatest Hits", 1981, None, [result("Queen", "Greatest Hits - Volume 2 - Remastered", 1982)], None),
    # Two albums with one title, a year apart: the nearest year, whatever its edition or place.
    ("X", "X", 1977, None, [result("X", "X", 1978, "x/78"), result("X", "X (Remastered)", 1977, "x/77")], "x/77"),
    ("Taylor Swift", "Fearless (Taylor's Version)", 2021, None, [result("Taylor Swift", "Fearless (Taylor's Version)", 2021)], "x/1"),
    # Repeated words count, and names without words have to be written alike.
    ("Duran Duran", "Rio", 1982, None, [result("Duran", "Rio", 1982)], None),
    ("Richard Berry", "Louie Louie", 1957, None, [result("Richard Berry", "Louie", 1957)], None),
    ("The The", "Dusk", 1993, None, [result("!!!", "Dusk", 1993), result("", "Dusk", 1993)], None),
    ("The The", "Dusk", 1993, None, [result("The The", "Dusk", 1993)], "x/1"),
    # The original over a "clean" one, then Apple's order.
    ("SZA", "Ctrl", 2017, None, [{**result("SZA", "Ctrl", 2017, "clean/1"), "collectionExplicitness": "cleaned"},
                                 result("SZA", "Ctrl", 2017, "z/2"), result("SZA", "Ctrl", 2017, "a/3")], "z/2"),
    ("Justice", "†", 2007, "Justice Cross", [result("Justice", "Justice", 2007), result("Justice", "Cross", 2007, "c/2")], "c/2"),
    ("A", "B", 2000, None, [], None),
    ("A", "B", 2000, None, [None, "x", {}, {"artistName": "A", "collectionName": "B", "releaseDate": None},
                             {**result("A", "B", 2000), "artistName": 5}, {**result("A", "B", 2000), "collectionViewUrl": 7},
                             {**result("A", "B", 2000), "collectionViewUrl": "https://[x/us/album/1"}], None),
])
def test_best_match(artist, title, year, other, results, link):
    assert best_match(results, artist, title, year, other) == (link and BASE + link)


@pytest.mark.parametrize("url", ["http://music.apple.com/us/album/x/1", "https://evil.example/us/album/x/1", "javascript:alert(1)",
                                 "https://music.apple.com.evil.example/us/album/x/1", "https://user@music.apple.com/us/album/x/1",
                                 "https://music.apple.com/us/artist/x/1", "", None,
                                 "https://music.apple.com/us/album/", "https://music.apple.com/us/album/../../../evil",
                                 "https://music.apple.com/us/album/" + "%E3%81%82" * 40 + "/1"])  # cut off, it wouldn't open
def test_only_apple_album_pages_are_kept(url):
    assert album_link(url) is None


def add(session, *titles):
    artist = Artist(name="Fleetwood Mac")
    session.add(artist)
    session.flush()
    albums = [Album(artist_id=artist.id, title=title, year=1977) for title in titles]
    session.add_all(albums)
    session.commit()
    return albums


def run(session, answer, **options):
    """Runs the lookup against `answer(term)`; returns its result, the terms asked for, the waits and what it said."""
    asked, waits, said = [], [], []

    def handler(request):
        assert request.url.host == "itunes.apple.com"
        asked.append(request.url.params["term"])
        return answer(asked[-1])

    def sleep(seconds):
        assert not session.in_transaction()  # a wait of minutes mustn't hold up a deploy
        waits.append(seconds)
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        done = script.find(session, client, say=said.append, sleep=sleep, **options)
    return done, asked, waits, said


def links(session):
    session.expire_all()
    return dict(session.execute(select(Album.title, Album.apple_music_url)).all())


def test_each_album_is_looked_up_once_and_only_the_link_is_kept(session):
    add(session, "Rumours", "Tusk", "Mirage")
    session.scalar(select(Album).where(Album.title == "Mirage")).api_fetched_at = utcnow()  # not ours to keep
    session.commit()

    def answer(term):
        return httpx.Response(200, json={"results": [result("Fleetwood Mac", "Rumours", 1977)]})
    done, asked, waits, _ = run(session, answer)
    assert (done, asked, waits) == ((2, 1), ["Fleetwood Mac Rumours", "Fleetwood Mac Tusk"], [script.PAUSE])
    assert links(session) == {"Rumours": BASE + "x/1", "Tusk": None, "Mirage": None}
    assert run(session, answer)[1] == []  # Tusk isn't asked about every time
    assert len(run(session, answer, again=True)[1]) == 2
    assert len(run(session, answer, again=True, limit=1)[1]) == 1


@pytest.mark.parametrize("bad", [httpx.Response(401), httpx.Response(403), httpx.Response(404), httpx.Response(429), httpx.Response(503), httpx.Response(200, text="<html>"),
                                 httpx.Response(200, json=[]), httpx.Response(200, json={"results": None})])
def test_it_stops_when_apple_does_not_answer_and_goes_on_next_time(session, bad):
    add(session, "Rumours", "Tusk", "Mirage", "Tango", "Penguin")
    good = httpx.Response(200, json={"results": [result("Fleetwood Mac", "Rumours", 1977)]})
    done, asked, waits, said = run(session, lambda term: good if "Rumours" in term else bad)
    assert done == (1, 1) and len(asked) == 1 + 3 * script.GIVE_UP  # three albums, three times each; never Penguin
    assert waits == [script.PAUSE, *script.WAITS] * script.GIVE_UP
    assert "Run it again later" in said[-1]
    assert links(session)["Rumours"] == BASE + "x/1"  # what was found stays
    assert run(session, lambda term: good)[1] == [f"Fleetwood Mac {title}" for title in ("Tusk", "Mirage", "Tango", "Penguin")]


def test_one_album_apple_never_answers_for_does_not_hold_up_the_rest(session):
    add(session, "Tusk", "Rumours", "Mirage")
    good = httpx.Response(200, json={"results": [result("Fleetwood Mac", "Rumours", 1977)]})
    done, _, _, said = run(session, lambda term: httpx.Response(500) if "Tusk" in term else good)
    assert done == (2, 1) and "No answer for 1" in said[-1]
    assert run(session, lambda term: good)[1] == ["Fleetwood Mac Tusk"]


@pytest.mark.parametrize("change", [{"title": "Tusk"}, {"year": 1979}, {"other_names": "X"}])
def test_an_album_changed_while_apple_answers_is_left_for_next_time(session, change):
    album, = add(session, "Rumours")
    album_id = album.id

    def answer(term):
        session.execute(update(Album).where(Album.id == album_id).values(**change))
        session.commit()
        return httpx.Response(200, json={"results": [result("Fleetwood Mac", "Rumours", 1977)]})
    assert run(session, answer)[0] == (0, 0)
    session.expire_all()
    assert (album.apple_music_url, album.apple_music_checked_at) == (None, None)


def test_no_connection(session):
    add(session, "Rumours")

    def answer(term):
        raise httpx.ConnectError("offline")
    assert run(session, answer)[0] == (0, 0)
    assert session.scalar(select(Album.apple_music_checked_at)) is None


def test_one_busy_moment_is_waited_out_and_one_odd_album_does_not_stop_the_rest(session):
    add(session, "Rumours", "Tusk")
    answers = iter([httpx.Response(429), httpx.Response(200, json={"results": [result("Fleetwood Mac", "Rumours", 1977)]}), httpx.Response(400)])
    assert run(session, lambda term: next(answers))[0] == (2, 1)


def test_the_common_name_is_what_apple_is_asked_for(session):
    album, = add(session, "Untitled")
    album.other_names = "Led Zeppelin Led Zeppelin IV"
    session.commit()
    assert run(session, lambda term: httpx.Response(200, json={"results": []}))[1] == ["Led Zeppelin Led Zeppelin IV"]


@pytest.mark.parametrize("answer", [httpx.Response(404), httpx.Response(200, json={"results": []})])
def test_a_bad_day_at_apple_does_not_drop_links(session, answer):
    album, = add(session, "Rumours")
    album.apple_music_url = BASE + "x/1"
    session.commit()
    run(session, lambda term: answer, again=True)
    assert links(session) == {"Rumours": BASE + "x/1"}
    run(session, lambda term: httpx.Response(200, json={"results": [result("Someone Else", "Rumours", 1977)]}), again=True)
    assert links(session) == {"Rumours": None}  # a real answer without it does


def test_albums_without_a_year_wait_and_deleted_ones_are_passed_over(session):
    gone, stays, unknown = add(session, "Gone", "Tusk", "No Year")
    unknown.year = None
    session.commit()

    def answer(term):
        session.query(Album).filter(Album.title == "Tusk").delete()
        session.commit()
        return httpx.Response(200, json={"results": []})
    assert run(session, answer)[1] == ["Fleetwood Mac Gone"]


@pytest.mark.parametrize("change, kept", [({}, True), ({"title": "Tusk"}, False), ({"year": 1979}, False), ({"other_names": "X"}, False),
                                          ({"tracklist": [{"position": "A1", "title": "Dreams"}]}, True)])
def test_an_import_that_changes_the_album_drops_its_link(session, change, kept):
    album, = add(session, "Rumours")
    album.discogs_master_id, album.apple_music_url, album.apple_music_checked_at = 10, BASE + "x/1", utcnow()
    session.commit()
    sync(session, Album, "discogs_master_id", {10: {"title": "Rumours", "year": 1977, **change}})
    session.expire_all()
    assert (album.apple_music_url is not None, album.apple_music_checked_at is not None) == (kept, kept)


def test_nothing_to_look_up(session):
    assert run(session, None)[0] == (0, 0)


def test_the_album_api_has_the_link(client, session):
    from scripts.seed_sample import load
    load(session)
    album = session.scalar(select(Album))
    assert client.get(f"/api/albums/{album.id}").json()["apple_music_url"] is None
    album.apple_music_url = BASE + "x/1"
    session.commit()
    assert client.get(f"/api/albums/{album.id}").json()["apple_music_url"] == BASE + "x/1"


@pytest.mark.parametrize("arguments", [["--limit", "0"], ["--limit", "x"]])
def test_a_bad_limit_is_refused(monkeypatch, arguments):
    monkeypatch.setattr("sys.argv", ["find_apple_music", *arguments])
    with pytest.raises(SystemExit):
        script.main()

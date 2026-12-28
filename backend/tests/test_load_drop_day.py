"""Loading a Record Store Day from files (docs/DROP_DAY.md; #57). All data is made up."""

from datetime import date

import pytest
from sqlalchemy import select

from app.models import DropDay, DropPick, DropRelease, DropShop, Store, User
from scripts import load_drop_day, seed_drop_day, seed_sample
from scripts.load_drop_day import BadFile, load

DAY = date(2027, 4, 17)
RELEASES = "key,artist,title,format,details\n"
SHOPS = "shop_key,doors,expects\n"
TWO = RELEASES + 'night-garden,Lowlight Choir,Night Garden,2×LP,"Smoke vinyl, 3,000 copies"\ndemos,Marisol Kane,Demos & Detours,,\n'


@pytest.fixture
def file(tmp_path):
    def write(text, name="file.csv", encoding="utf-8"):
        path = tmp_path / name
        path.write_bytes(text.encode(encoding))
        return path
    return write


@pytest.fixture
def stores(session):
    session.add_all([Store(name="Spin", lat=41, lng=-72, shop_key="spin"), Store(name="Second", lat=41, lng=-72, shop_key="second"),
                     Store(name="Gone", lat=41, lng=-72, shop_key="gone", active=False)])
    session.commit()


def titles(session):
    return {r.key: r.title for r in session.scalars(select(DropRelease))}


def expects(session):
    names = {r.id: r.key for r in session.scalars(select(DropRelease))}
    return {s.store.shop_key: (s.doors, None if s.expects is None else [names[i] for i in s.expects])
            for s in session.scalars(select(DropShop))}


def test_AC_64_loads_releases_and_shops_and_loads_again_after_a_change(session, stores, file):
    shops = SHOPS + "spin,Doors 7 am,night-garden demos night-garden\nsecond,,\n"
    first = load(session, DAY, file(TWO, "r.csv", "utf-8-sig"), file(shops, "s.csv"))  # with Excel's marker
    assert (first.releases, first.shops, first.picks_removed) == (2, 2, 0)
    release = session.scalar(select(DropRelease).where(DropRelease.key == "night-garden"))
    assert (release.artist, release.format, release.details) == ("Lowlight Choir", "2×LP", "Smoke vinyl, 3,000 copies")
    assert expects(session) == {"spin": ("Doors 7 am", ["night-garden", "demos"]), "second": (None, None)}
    user = User(username="a", email="a@example.com")
    session.add(user)
    session.flush()
    session.add(DropPick(user_id=user.id, release_id=release.id))
    session.commit()

    # A corrected title keeps the pick, a new release is added, a shop that said "none" is not "hasn't said".
    changed = TWO.replace("Night Garden", "Night Garden (Deluxe)") + "porch,The Late Trains,Porch Songs,LP,\n"
    again = load(session, DAY, file(changed, "r.csv"), file(SHOPS + "second,,none\n", "s.csv"))
    assert (again.releases, again.shops) == (3, 1)
    assert titles(session)["night-garden"] == "Night Garden (Deluxe)"
    assert session.scalar(select(DropPick)).release_id == release.id
    assert expects(session) == {"second": (None, [])}
    assert len(session.scalars(select(DropDay)).all()) == 1


def test_AC_64_a_file_left_out_keeps_what_is_loaded(session, stores, file):
    load(session, DAY, file(TWO), None)
    load(session, DAY, None, file(SHOPS + "spin,,demos\n"))
    assert set(titles(session)) == {"night-garden", "demos"} and expects(session) == {"spin": (None, ["demos"])}
    load(session, DAY, file(TWO.replace("demos,", "other,")), None)
    assert expects(session) == {"spin": (None, [])}  # no link to a release that's gone


def test_AC_64_a_release_on_someones_list_is_never_dropped_by_accident(session, file):
    load(session, DAY, file(TWO), None)
    user = User(username="a", email="a@example.com")
    session.add(user)
    session.flush()
    session.add(DropPick(user_id=user.id, release_id=session.scalar(select(DropRelease.id).where(DropRelease.key == "demos"))))
    session.commit()
    only_one = file("\n".join(TWO.splitlines()[:2]) + "\n")
    with pytest.raises(BadFile, match="demos.*1 picks.*--remove-picks"):
        load(session, DAY, only_one, None)
    assert set(titles(session)) == {"night-garden", "demos"}
    assert load(session, DAY, only_one, None, remove_picks=True).picks_removed == 1
    assert set(titles(session)) == {"night-garden"} and session.scalar(select(DropPick)) is None


@pytest.mark.parametrize(("releases", "shops", "message"), [
    ("artist,title\na,b\n", None, "first row must be exactly key,artist"),
    ("", None, "first row"),
    (RELEASES + "a,b\n", None, "row 2: wrong number"),
    (RELEASES + "a,b,c,d,e,f\n", None, "row 2: wrong number"),
    (RELEASES + "a,,Title,,\n", None, "row 2: artist and title"),
    (RELEASES + "a,Artist,,,\n", None, "row 2: artist and title"),
    (RELEASES + "Not A Key,A,B,,\n", None, "row 2: key must be"),
    (RELEASES + "a,A,B,,\na,C,D,,\n", None, "row 3: a is in the file twice"),
    (RELEASES + f"a,A,{'x' * 256},,\n", None, "row 2: title is longer than 255"),
    (TWO, SHOPS + "nowhere,,\n", "row 2: no shop has the key nowhere"),
    (TWO, SHOPS + "gone,,\n", "row 2: gone is marked closed"),
    (TWO, SHOPS + "spin,,demos typo\n", "row 2: no release has the key typo"),
    (TWO, SHOPS + "spin,,\nspin,,\n", "row 3: spin is in the file twice"),
])
def test_AC_64_a_mistake_says_where_and_changes_nothing(session, stores, file, releases, shops, message):
    load(session, DAY, file(RELEASES + "kept,A,Kept,,\n"), file(SHOPS + "spin,,kept\n", "s.csv"))
    with pytest.raises(BadFile, match=message):
        load(session, DAY, file(releases), file(shops, "s.csv") if shops else None)
    assert titles(session) == {"kept": "Kept"} and expects(session) == {"spin": (None, ["kept"])}


def test_AC_64_a_file_saved_in_the_wrong_encoding_is_refused(session, file):
    with pytest.raises(BadFile, match="UTF-8"):
        load(session, DAY, file(RELEASES + "a,Björk,Début,,\n", encoding="latin-1"), None)


def test_AC_64_check_changes_nothing(session, file):
    assert load(session, DAY, file(TWO), None, check=True).releases == 2
    assert session.scalar(select(DropDay)) is None


def test_the_command_reports_and_exits(session, file, monkeypatch, capsys):
    class Same:
        def __enter__(self):
            return session

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(load_drop_day, "SessionLocal", Same)
    assert load_drop_day.main(["2027-04-17", "--releases", str(file(TWO))]) == 0
    assert "Loaded: Record Store Day 2027-04-17, 2 releases, 0 shops" in capsys.readouterr().out
    assert load_drop_day.main(["2027-04-17", "--releases", "/nowhere.csv"]) == 1
    assert "Nothing was changed" in capsys.readouterr().err
    with pytest.raises(SystemExit):
        load_drop_day.main(["April 17"])


def test_the_sample_day_needs_the_sample_shops_and_loads_once(session):
    with pytest.raises(SystemExit):
        seed_drop_day.seed(session)
    seed_sample.load(session)
    assert seed_drop_day.seed(session) is True and seed_drop_day.seed(session) is False
    assert len(session.scalars(select(DropShop)).all()) == 3

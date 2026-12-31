"""Search on a full catalog (#215): words match from their start, by index, and the pages around it
don't ask more of the database as the catalog grows."""
import pytest
from sqlalchemy import event, select, update

from app.models import Album, AlbumGenre, AlbumWord, Artist, ArtistWord, Pressing
from app.search_words import index_everything, terms, words
from scripts.seed_sample import load
from tests.helpers import NOW


@pytest.mark.parametrize('text, expected', [
    ("Don't Störe", ['dont', 'store']), ('AC/DC', ['ac', 'dc']), ('Sigur Rós – Ágætis byrjun', ['sigur', 'ros', 'agaetis', 'byrjun']),
    ('Mø', ['mo']), ('The Rumours (5)', ['the', 'rumours', '5']), ('snake_case Snake', ['snake', 'case']),
    ('宇多田ヒカル', ['宇多田ヒカル']), ('!!!', []), ('', []), (None, []), ('x' * 60, ['x' * 40]),
])
def test_words(text, expected):
    assert words(text) == expected


@pytest.mark.parametrize('q, expected', [
    ('kind of blue', [('kind', False), ('blue', False)]),  # small words don't count next to others
    ('the the', [('the', True)]), ('U2', [('u2', False)]), ('R.E.M.', [('r', True), ('e', True), ('m', True)]),
    ('dark side o', [('dark', False), ('side', False)]), ('%%', []),
    ('Nirvana (12)', [('nirvana', False)]), ('(12)', [('12', False)]),  # copied from Discogs (#353)
])
def test_terms(q, expected):
    assert terms(q) == expected


def add(session, artist, title, label=None):
    by = session.scalar(select(Artist).where(Artist.name == artist)) or Artist(name=artist)
    session.add(by)
    session.flush()
    album = Album(artist_id=by.id, title=title)
    session.add(album)
    session.flush()
    pressing = Pressing(album_id=album.id, label=label)
    session.add(pressing)
    session.commit()
    return by, album, pressing


def found(client, q, **params):
    data = client.get('/api/search', params={'q': q, 'type': 'all', **params}).json()
    return [a['title'] for a in data['albums']], [a['name'] for a in data['artists']]


@pytest.mark.parametrize('q, albums, artists', [  # AC-12, Search rule 1
    ('fleet', ['Rumours', 'Tusk'], ['Fleetwood Mac']),
    ('wood', [], []),                                # words match from their start only
    ('mac fleet', ['Rumours', 'Tusk'], ['Fleetwood Mac']),
    ('fleetwood tusk', ['Tusk'], []),                # artist and title together
    ('bjork', ['Début'], ['Björk']), ('BJÖRK debut', ['Début'], []),
    ('u2', ['War'], ['U2']), ('the the', ['Soul Mining', 'The Wall'], ['The The']),
    ('the wall', ['The Wall'], []), ('dont', ["Don't Look Back"], []), ("don't look", ["Don't Look Back"], []),
    ('island', ['War'], []), ('r.e.m.', ['Murmur'], ['R.E.M.']), ('_ar', [], []), ('!!', [], []),
])
def test_words_match_from_their_start_in_any_order(client, session, q, albums, artists):
    load(session)
    for artist, title, label in [('Fleetwood Mac', 'Tusk', None), ('Björk', 'Début', 'One Little Indian'), ('U2', 'War', 'Island'),
                                 ('The The', 'Soul Mining', None), ('Pink Floyd', 'The Wall', 'Harvest'), ('Boston', "Don't Look Back", 'Epic'),
                                 ('R.E.M.', 'Murmur', 'I.R.S.')]:
        add(session, artist, title, label)
    assert found(client, q) == (albums, artists)


def test_a_very_long_search_still_answers(client, session):  # MySQL joins 61 tables at most
    load(session)
    long = ' '.join(f'{a}{b}' for a in 'abcdefgh' for b in 'xyzwvuts')
    assert found(client, long) == ([], [])
    assert found(client, 'fleetwood mac rumours warner bros fleet ma rum nothing')[0] == ['Rumours']  # the ninth is left out


def test_words_follow_every_change(client, session):
    load(session)
    artist, album, pressing = add(session, 'Old Name', 'Old Title', 'Old Label')
    artist.name, album.title, pressing.label = 'Unavailable artist', 'Brand New', 'Fresh Records'
    session.commit()
    assert found(client, 'old') == ([], [])
    album.other_names = 'Known As'  # #353
    session.commit()
    assert found(client, 'known')[0] == ['Brand New']
    assert found(client, 'fresh')[0] == found(client, 'brand')[0] == ['Brand New']
    other = add(session, 'Someone', 'Elsewhere')[1]
    pressing.album_id = other.id
    session.commit()
    assert found(client, 'fresh')[0] == ['Elsewhere']  # the label moved with its pressing
    session.delete(pressing)
    session.commit()
    assert found(client, 'fresh')[0] == []


def test_index_everything_repairs_the_words(session):  # what the migration runs
    load(session)
    add(session, 'Björk', 'Début', 'Island')
    def stored():
        return (set(session.execute(select(AlbumWord.word, AlbumWord.album_id)).all()),
                set(session.execute(select(ArtistWord.word, ArtistWord.artist_id)).all()))
    before = stored()
    assert before[0] and before[1]
    session.execute(update(AlbumWord).where(AlbumWord.word == 'debut').values(word='wrong'))
    session.query(ArtistWord).delete()
    index_everything(session.connection())
    assert stored() == before


def test_expired_api_records_stay_out_of_genres_and_lists(client, session):
    from datetime import timedelta
    load(session)
    artist, album, _ = add(session, 'Passing', 'Passing Through')
    session.add(AlbumGenre(album_id=album.id, genre='Skiffle'))
    session.commit()
    assert found(client, 'passing') == (['Passing Through'], ['Passing'])
    assert client.get('/api/search?q=skif').json()['genres'] == [{'name': 'Skiffle', 'genre': 'Skiffle'}]
    for row in (album, artist):
        row.api_fetched_at = NOW - timedelta(hours=6)
        session.commit()
        assert found(client, 'passing')[0] == []
        row.api_fetched_at = None if row is album else row.api_fetched_at
        session.commit()
    assert found(client, 'passing') == ([], [])
    album.api_fetched_at = NOW - timedelta(hours=6)
    session.commit()
    assert client.get('/api/search?q=skif').json()['genres'] == []
    assert 'Skiffle' not in [g['name'] for g in client.get('/api/genres').json()['genres']]


def test_an_artist_page_asks_no_more_for_more_albums(client, session, monkeypatch):
    load(session)
    artist = session.scalar(select(Artist))
    seen = []

    def queries():
        session.expunge_all()
        seen.clear()
        assert client.get(f'/api/artists/{artist.id}?zip=10011').status_code == 200
        return len(seen)

    def count(conn, cursor, statement, *_):
        if statement.lstrip().upper().startswith('SELECT'):
            seen.append(statement)
    event.listen(session.get_bind(), 'before_cursor_execute', count)
    try:
        few = queries()
        for n in range(30):
            add(session, 'Fleetwood Mac', f'Another {n}', 'Label')
        assert queries() == few
    finally:
        event.remove(session.get_bind(), 'before_cursor_execute', count)
    assert client.get(f'/api/artists/{artist.id}?zip=99999').status_code == 404

import pytest
from scripts.seed_sample import load


@pytest.mark.parametrize('q', ['Rumours', 'fleetwood', 'Warner'])
def test_search_matches_title_artist_and_label(client, session, q):  # AC-12
    load(session)
    data = client.get('/api/search', params={'q': q}).json()
    assert [a['title'] for a in data['albums']] == ['Rumours']
    assert data['albums'][0]['store_count'] == 4


def test_search_short_query_artist_type_and_literal_wildcards(client, session):  # AC-12
    load(session)
    assert client.get('/api/search?q=R').json()['albums'] == []
    assert client.get('/api/search?q=%25%25').json()['albums'] == []
    assert client.get('/api/search?q=Fleet&type=artists').json()['artists'][0]['name'] == 'Fleetwood Mac'
    assert client.get('/api/search?q=aa&type=wrong').status_code == 422


def test_search_filters_apply_to_same_pressing_listing_and_location(client, session):
    load(session)
    data = client.get('/api/search?q=Rumours&lp=true&new=true&under_30=true&in_stock_nearby=true&radius=10').json()
    assert len(data['albums']) == 1
    assert data['albums'][0]['store_count'] == 1
    assert data['albums'][0]['lowest_price'] == 26
    assert client.get('/api/search?q=Rumours&used=true&under_30=true').json()['albums'][0]['lowest_price'] == 18
    assert client.get('/api/search?q=Rumours&zip=99999').status_code == 404
    assert client.get('/api/search?q=Rumours&radius=7').status_code == 422


def test_genre_decade_year_browse_and_validation(client, session):
    load(session)
    assert client.get('/api/browse?genre=Rock&decade=1970&year=1977').json()['albums'][0]['title'] == 'Rumours'
    assert client.get('/api/browse?genre=Rock&year=1980').json()['albums'] == []
    assert client.get('/api/browse?genre=Rock&decade=1971').status_code == 422
    assert client.get('/api/browse?genre=Rock&decade=1970&year=1980').status_code == 422
    assert client.get('/api/browse?genre=Rock&sort=near').json()['albums'][0]['store_count'] == 4


def test_filters_cannot_match_different_pressings_of_the_same_album(client, session):
    from sqlalchemy import select
    from app.models import Album, Artist, Pressing, StockListing, Store
    load(session)
    artist = session.scalar(select(Artist))
    shop = session.scalar(select(Store))
    album = Album(artist_id=artist.id, title='Cross pressing case')
    session.add(album)
    session.flush()
    vinyl = Pressing(album_id=album.id, format='LP')
    cd = Pressing(album_id=album.id, format='CD')
    session.add_all([vinyl, cd])
    session.flush()
    session.add_all([StockListing(source="manual", store_id=shop.id, pressing_id=vinyl.id, price=40, condition='VG+'),
                     StockListing(source="manual", store_id=shop.id, pressing_id=cd.id, price=20, condition='New')])
    session.commit()
    assert client.get('/api/search?q=Cross&lp=true&new=true&under_30=true').json()['albums'] == []


def add_genres(session, *rows):
    from sqlalchemy import select
    from app.models import Album, AlbumGenre, Artist
    artist = session.scalar(select(Artist))
    for title, genre, styles in rows:
        album = Album(artist_id=artist.id, title=title)
        session.add(album)
        session.flush()
        session.add_all([AlbumGenre(album_id=album.id, genre=genre, style=s) for s in styles] or
                        [AlbumGenre(album_id=album.id, genre=genre, style=None)])
    session.commit()


def test_genres_list_every_genre_with_its_styles(client, session):  # Search rule 3
    load(session)
    add_genres(session, ('Loveless', 'Rock', ['Shoegaze', 'Noise']), ('Souvlaki', 'Rock', ['Shoegaze']),
               ('Kind of Blue', 'Jazz', ['Modal']), ('Brass album', 'Brass & Military', []))
    data = client.get('/api/genres').json()['genres']
    assert [g['name'] for g in data] == ['Rock', 'Brass & Military', 'Jazz']  # most albums first, then A–Z
    rock = data[0]
    assert rock['albums'] == 3  # Rumours has two styles but counts once
    assert rock['styles'][0] == 'Shoegaze'
    assert set(rock['styles']) == {'Shoegaze', 'Noise', 'Pop Rock', 'Soft Rock'}
    assert data[1]['styles'] == []


def test_search_suggests_matching_genres_and_styles(client, session):  # Search rule 1
    load(session)
    add_genres(session, ('Loveless', 'Rock', ['Shoegaze']), ('Shoegaze pop', 'Pop', ['Shoegaze']),
               ('Souvlaki', 'Rock', ['Shoegaze']))
    data = client.get('/api/search', params={'q': 'shoe'}).json()
    assert data['genres'] == [{'name': 'Shoegaze', 'genre': 'Rock'}]  # filed under Rock most
    assert client.get('/api/search', params={'q': 'rock'}).json()['genres'][:2] == [
        {'name': 'Rock', 'genre': 'Rock'}, {'name': 'Pop Rock', 'genre': 'Rock'}]  # starts-with first
    assert client.get('/api/search', params={'q': '%%'}).json()['genres'] == []
    assert client.get('/api/search', params={'q': 'shoe', 'offset': 50}).json()['genres'] == []
    assert client.get('/api/search', params={'q': 'shoe', 'type': 'artists'}).json()['genres'] == []


def test_browse_by_style(client, session):  # Search rule 3
    load(session)
    add_genres(session, ('Loveless', 'Rock', ['Shoegaze']))
    assert [a['title'] for a in client.get('/api/browse?genre=Shoegaze').json()['albums']] == ['Loveless']


def test_browse_several_genres_or_a_year_alone(client, session):  # Search rule 3 (#179)
    load(session)
    add_genres(session, ('Loveless', 'Rock', ['Shoegaze']))
    both = client.get('/api/browse', params=[('genre', 'Shoegaze'), ('genre', 'Jazz')]).json()['albums']
    assert [a['title'] for a in both] == ['Loveless']
    rock_or_shoegaze = client.get('/api/browse', params=[('genre', 'Shoegaze'), ('genre', 'rock')]).json()['albums']
    assert {a['title'] for a in rock_or_shoegaze} >= {'Rumours', 'Loveless'}
    assert [a['title'] for a in client.get('/api/browse?decade=1970&year=1977').json()['albums']] == ['Rumours']
    assert client.get('/api/browse').status_code == 422                       # nothing picked
    assert client.get('/api/browse?genre=%20').status_code == 422             # blank only
    assert client.get('/api/browse', params=[('genre', f'G{i}') for i in range(11)]).status_code == 422
    assert client.get('/api/browse', params={'genre': 'x' * 61}).status_code == 422


def stocked_catalog(session, count):
    """`count` Rock albums, each at 0 to 3 of three shops nearby, plus one shop past 25 mi."""
    from app.models import Album, AlbumGenre, Artist, Pressing, StockListing, Store, ZipCode
    from tests.helpers import ZIP_10011, point_north
    if session.get(ZipCode, '10011') is None:
        session.add(ZipCode(zip='10011', lat=ZIP_10011[0], lng=ZIP_10011[1]))
    artist = Artist(name='Stock Artist')
    shops = [Store(name=f'Shop {miles}', lat=lat, lng=lng) for miles, (lat, lng) in
             ((m, point_north(*ZIP_10011, m)) for m in (1, 2, 25, 25.1))]
    session.add_all([artist, *shops])
    session.flush()
    for n in range(count):
        # Mixed case: Python and SQL must agree on the order of ties.
        album = Album(artist_id=artist.id, title=f'{"abBA"[n % 4]} side {n % 7}', year=1970 + n % 10)
        session.add(album)
        session.flush()
        session.add(AlbumGenre(album_id=album.id, genre='Rock'))
        pressing = Pressing(album_id=album.id, format='LP')
        session.add(pressing)
        session.flush()
        for shop in [*shops[:n % 4], shops[3]]:
            session.add_all([StockListing(source='manual', store_id=shop.id, pressing_id=pressing.id, price=10 + n, condition='VG+')
                             for _ in range(1 + n % 2)])  # two copies in one shop still count as one store
    session.commit()


def test_260_stock_sort_ranks_every_match_by_exact_radius_before_paging(client, session):  # #260
    stocked_catalog(session, 60)
    url = '/api/browse?genre=Rock&sort=near&radius=25'
    everything = client.get(url + '&limit=100').json()['albums']
    assert len(everything) == 45  # the 15 stocked only at the 25.1 mi shop are left out; exactly 25 mi counts
    assert [a['store_count'] for a in everything] == [3] * 15 + [2] * 15 + [1] * 15
    assert everything == sorted(everything, key=lambda a: (-a['store_count'], a['title'], a['id']))
    paged = [a for offset in range(0, 60, 10) for a in client.get(f'{url}&limit=10&offset={offset}').json()['albums']]
    assert paged == everything
    nearby = client.get('/api/browse?genre=Rock&in_stock_nearby=true&radius=25&limit=100').json()['albums']
    assert {a['id'] for a in nearby} == {a['id'] for a in everything}


@pytest.mark.parametrize('query', ['sort=near', 'in_stock_nearby=true', 'sort=popular'])
def test_260_the_number_of_queries_does_not_grow_with_the_catalog(client, session, query, monkeypatch):  # #260
    from sqlalchemy import event
    # The rate limiter sweeps old rows on a random 2% of requests: one more query, unrelated to search.
    monkeypatch.setattr('app.rate_limit.SWEEP_CHANCE', 0)

    def queries():
        seen = []
        bind = session.get_bind()
        def count(conn, cursor, statement, *_):
            if statement.lstrip().upper().startswith(('SELECT', 'WITH')):
                seen.append(statement)
        event.listen(bind, 'before_cursor_execute', count)
        try:
            session.expunge_all()
            assert client.get(f'/api/browse?genre=Rock&{query}&limit=100').status_code == 200
        finally:
            event.remove(bind, 'before_cursor_execute', count)
        return len(seen)

    stocked_catalog(session, 8)
    few = queries()
    stocked_catalog(session, 80)
    assert queries() == few

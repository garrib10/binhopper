"""AC-47: one search endpoint takes words, filters and a sort in any combination (#275)."""
from datetime import UTC, datetime

import pytest
from sqlalchemy import event

from app.models import Album, AlbumGenre, Artist, Pressing, StockListing, Store, ZipCode
from tests.helpers import ZIP_10011, point_north


@pytest.fixture
def catalog(session):
    """Albums by year, genre and one copy each: (price, condition, miles away)."""
    session.add(ZipCode(zip='10011', lat=ZIP_10011[0], lng=ZIP_10011[1]))
    shops = {}
    for miles in (1, 24, 40):
        lat, lng = point_north(*ZIP_10011, miles)
        shops[miles] = Store(name=f'Shop {miles}', lat=lat, lng=lng)
    artists = {name: Artist(name=name) for name in ('Echo Park', 'Echoes', 'Someone Else')}
    session.add_all([*shops.values(), *artists.values()])
    session.flush()
    for title, artist, year, genre, price, condition, miles in [
        ('Echo One', 'Echo Park', 1990, 'Rock', 20, 'New', 1),
        ('Echo Two', 'Echo Park', 1991, 'Rock', 30, 'VG+', 1),
        ('Echo Three', 'Echo Park', 1995, 'Jazz', 30.01, 'VG', 24),
        ('Echo Four', 'Echoes', 1996, 'Jazz', 50, 'NM', 40),
        ('Other', 'Someone Else', 1999, 'Rock', 100, 'G+', 1),
        ('Undated', 'Someone Else', None, 'Rock', 15, 'M', 1),
    ]:
        album = Album(artist_id=artists[artist].id, title=title, year=year)
        session.add(album)
        session.flush()
        pressing = Pressing(album_id=album.id, format='LP')
        session.add_all([AlbumGenre(album_id=album.id, genre=genre), pressing])
        session.flush()
        session.add(StockListing(source='manual', store_id=shops[miles].id, pressing_id=pressing.id,
                                 price=price, condition=condition))
    session.commit()


def titles(client, path='/api/search', **params):
    response = client.get(path, params=params)
    assert response.status_code == 200, response.text
    return {a['title'] for a in response.json()['albums']}


@pytest.mark.parametrize('filters, expected', [  # AC-47
    ({'genre': 'Rock'}, {'Echo One', 'Echo Two'}),
    ({'genre': ['Rock', 'Jazz'], 'year_from': 1995}, {'Echo Three', 'Echo Four'}),
    ({'in_stock_nearby': True}, {'Echo One', 'Echo Two', 'Echo Three'}),
    ({'new': True}, {'Echo One'}),
    ({'used': True, 'max_price': 30}, {'Echo Two'}),
    ({'lp': True, 'genre': 'Jazz'}, {'Echo Three', 'Echo Four'}),
])
def test_ac47_words_can_be_narrowed_by_every_filter(client, catalog, filters, expected):
    assert titles(client, q='echo', **filters) == expected


@pytest.mark.parametrize('years, expected', [  # AC-47: both ends count
    ({'year_from': 1991, 'year_to': 1995}, {'Echo Two', 'Echo Three'}),
    ({'year_from': 1996, 'year_to': 1996}, {'Echo Four'}),
    ({'year_from': 1996}, {'Echo Four', 'Other'}),
    ({'year_to': 1990}, {'Echo One'}),
    ({'year_from': 1900, 'year_to': 2027}, {'Echo One', 'Echo Two', 'Echo Three', 'Echo Four', 'Other'}),  # no longest range
    ({'decade': 1990}, {'Echo One', 'Echo Two', 'Echo Three', 'Echo Four', 'Other'}),  # older links
    ({'year': 1995}, {'Echo Three'}),
    ({'decade': 1990, 'year': 1995}, {'Echo Three'}),
])
@pytest.mark.parametrize('path', ['/api/search', '/api/browse'])
def test_ac47_year_ranges_and_older_year_links(client, catalog, path, years, expected):
    assert titles(client, path, **years) == expected


def test_ac47_highest_price_includes_that_price_and_the_older_link_does_not(client, catalog):
    assert titles(client, max_price=30) == {'Echo One', 'Echo Two', 'Undated'}
    assert titles(client, under_30=True) == {'Echo One', 'Undated'}
    assert titles(client, max_price=100) >= {'Other'}


def test_ac47_used_condition_is_that_grade_or_better_and_leaves_new_copies_in(client, catalog):
    new_or_mint = {'Echo One', 'Undated'}
    assert titles(client, min_condition='NM') == new_or_mint | {'Echo Four'}
    assert titles(client, min_condition='VG+') == new_or_mint | {'Echo Four', 'Echo Two'}
    assert titles(client, min_condition='VG') == new_or_mint | {'Echo Four', 'Echo Two', 'Echo Three'}
    assert titles(client, min_condition='VG+', used=True) == {'Undated', 'Echo Four', 'Echo Two'}


def test_ac47_one_copy_must_pass_every_filter(client, session, catalog):
    # A cheap worn copy and a dear clean one don't add up to a cheap clean one.
    pressing = session.query(Pressing).join(Album).filter(Album.title == 'Echo Four').one()
    shop = session.query(Store).filter(Store.name == 'Shop 1').one()
    session.add(StockListing(source='manual', store_id=shop.id, pressing_id=pressing.id, price=10, condition='G'))
    session.commit()
    assert 'Echo Four' not in titles(client, max_price=20, min_condition='NM')


def test_ac47_no_words_and_no_filters_shows_popular_records_in_stock_nearby(client, session, catalog):
    everything_near = {'Echo One', 'Echo Two', 'Echo Three', 'Other', 'Undated'}
    assert titles(client) == everything_near
    assert titles(client, sort='near') == everything_near
    assert titles(client, radius=10) == everything_near - {'Echo Three'}
    assert client.get('/api/search').json()['genres'] == []


def test_ac47_sort_by_nearby_stock_works_with_words(client, session, catalog):
    pressing = session.query(Pressing).join(Album).filter(Album.title == 'Echo Two').one()
    shop = session.query(Store).filter(Store.name == 'Shop 24').one()
    session.add(StockListing(source='manual', store_id=shop.id, pressing_id=pressing.id, price=25, condition='VG'))
    session.commit()
    data = client.get('/api/search?q=echo&sort=near').json()['albums']
    assert [(a['title'], a['store_count']) for a in data] == [('Echo Two', 2), ('Echo One', 1), ('Echo Three', 1)]


def test_ac47_type_all_puts_matching_artists_with_the_albums(client, catalog):
    data = client.get('/api/search?q=echo&type=all').json()
    assert [a['name'] for a in data['artists']] == ['Echo Park', 'Echoes']
    assert len(data['albums']) == 4
    assert client.get('/api/search?q=echo&type=all&offset=2').json()['artists'] == []  # first page only
    assert client.get('/api/search?type=all').json()['artists'] == []
    assert client.get('/api/search?q=echo').json()['artists'] == []


@pytest.mark.parametrize('query, message', [  # AC-47
    ('year_from=1899', 'Pick years from 1900'), ('year_to=2200', 'Pick years from 1900'),
    ('year_from=1995&year_to=1991', "can't be after"), ('max_price=31', 'highest price'),
    ('decade=1995', 'decade'), ('genre=' + 'x' * 61, 'genres'),
])
@pytest.mark.parametrize('path', ['/api/search', '/api/browse'])
def test_ac47_bad_filters_are_refused_in_plain_words(client, catalog, path, query, message):
    response = client.get(f'{path}?{query}')
    assert response.status_code == 422
    assert message in response.json()['detail']


def test_ac47_other_bad_input(client, catalog):
    assert client.get('/api/search?min_condition=Bad').status_code == 422
    assert client.get('/api/search?sort=price').status_code == 422
    assert client.get('/api/search', params=[('genre', f'G{i}') for i in range(11)]).status_code == 422
    assert client.get('/api/search?zip=99999').status_code == 404


def test_ac47_next_year_is_allowed_and_no_later(client, catalog):
    from app.main import app
    from app.routers.stock import get_now
    app.dependency_overrides[get_now] = lambda: datetime(2026, 12, 27, tzinfo=UTC).replace(tzinfo=None)
    try:
        assert client.get('/api/search?year_to=2027').status_code == 200
        assert client.get('/api/search?year_to=2028').status_code == 422
    finally:
        app.dependency_overrides.pop(get_now)


def test_ac47_genres_say_where_the_years_start(client, session, catalog):
    assert client.get('/api/genres').json()['first_year'] == 1990
    session.query(Album).filter(Album.title == 'Undated').one().year = 0  # Discogs' "unknown" isn't a year
    session.commit()
    assert client.get('/api/genres').json()['first_year'] == 1990


@pytest.mark.parametrize('query', ['', 'q=stock&type=all&min_condition=VG&max_price=100', 'q=stock&sort=near&genre=Rock'])
def test_ac47_the_number_of_queries_does_not_grow_with_the_catalog(client, session, query, monkeypatch):  # #260
    from tests.test_search_api import stocked_catalog
    monkeypatch.setattr('app.rate_limit.SWEEP_CHANCE', 0)

    def queries():
        seen = []
        def count(conn, cursor, statement, *_):
            if statement.lstrip().upper().startswith(('SELECT', 'WITH')):
                seen.append(statement)
        event.listen(session.get_bind(), 'before_cursor_execute', count)
        try:
            session.expunge_all()
            response = client.get(f'/api/search?{query}&limit=100')
            assert response.status_code == 200 and response.json()['albums']
        finally:
            event.remove(session.get_bind(), 'before_cursor_execute', count)
        return len(seen)

    stocked_catalog(session, 8)
    few = queries()
    stocked_catalog(session, 80)
    assert queries() == few

"""Local catalog search/browse only: never calls Discogs from a request."""
from datetime import datetime, timedelta
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Annotated, Literal
from urllib.parse import urlencode, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import collate, exists, func, or_, select, true, union
from sqlalchemy.orm import Session, joinedload, selectinload

from app.db import get_session
from app.geo import bounding_box, haversine_mi, within_radius
from app.grades import GRADES
from app.models import (Album, AlbumGenre, AlbumWord, Artist, ArtistWord, Pressing, StockListing, Store, WishlistItem,
                        ZipCode)
from app.inventory import visible_inventory
from app.rate_limit import SEARCH, per_ip
from app.routers.stock import get_now
from app.search_words import having, terms

router = APIRouter(prefix="/api", tags=["catalog"])


def visible(model, now):
    column = getattr(model, "api_fetched_at", None)
    return true() if column is None else or_(column.is_(None), column > now - timedelta(hours=6))


def expired(model, now):
    """Ids of the few rows that came from Discogs' API too long ago to show. Leaving these out is much
    quicker than checking every row with `visible`."""
    index = f'FORCE INDEX (ix_{model.__tablename__}_api_fetched_at)'  # or MySQL may read every row for it
    return select(model.id).with_hint(model, index, 'mysql').where(model.api_fetched_at <= now - timedelta(hours=6))


def fresh_image(url, fetched, now):
    parsed = urlsplit(url or "")
    return url if (fetched and now - fetched < timedelta(hours=6) and parsed.scheme == "https"
                   and parsed.hostname and (parsed.hostname == "discogs.com" or parsed.hostname.endswith(".discogs.com"))) else None


def origin(session, zip, radius):
    if radius not in {10, 25, 50, 100}:
        raise HTTPException(422, "Invalid radius")
    row = session.get(ZipCode, zip)
    if row is None:
        raise HTTPException(404, "Unknown ZIP code")
    return row


MAX_GENRES = 10
MAX_PRICES = (20, 30, 50, 100)


@dataclass
class Filters:
    """Everything Search can be narrowed by (Search rule 3). Shared by /search and /browse."""
    genre: list[str] = field(default_factory=list)
    year_from: int | None = None
    year_to: int | None = None
    lp: bool = False
    new: bool = False
    used: bool = False
    under_30: bool = False
    max_price: int | None = None
    min_condition: str | None = None
    in_stock_nearby: bool = False

    @property
    def by_copy(self) -> bool:
        """Only albums with a copy that matches, so stock has to be checked."""
        return bool(self.new or self.used or self.under_30 or self.max_price or self.min_condition)

    @property
    def any(self) -> bool:
        return bool(self.genre or self.year_from or self.year_to or self.lp or self.in_stock_nearby or self.by_copy)


def read_filters(now: Annotated[datetime, Depends(get_now)],
                 genre: Annotated[list[str] | None, Query()] = None,
                 year_from: int | None = None, year_to: int | None = None,
                 decade: Annotated[int | None, Query(ge=1900, le=2100)] = None,
                 year: Annotated[int | None, Query(ge=1900, le=2109)] = None,
                 lp: bool = False, new: bool = False, used: bool = False, under_30: bool = False,
                 max_price: int | None = None, min_condition: Literal['VG', 'VG+', 'NM'] | None = None,
                 in_stock_nearby: bool = False) -> Filters:
    """Check the filters in the URL. `decade`, `year` and `under_30` are the older spellings, kept for old links."""
    genre = list(dict.fromkeys(g.strip() for g in genre or [] if g.strip()))
    if len(genre) > MAX_GENRES or any(len(g) > 60 for g in genre):
        raise HTTPException(422, f'Pick up to {MAX_GENRES} genres')
    if decade is not None and (decade % 10 or (year is not None and not decade <= year < decade + 10)):
        raise HTTPException(422, 'Choose a decade boundary and a year inside that decade')
    newest = now.year + 1
    if any(y is not None and not 1900 <= y <= newest for y in (year_from, year_to)):
        raise HTTPException(422, f'Pick years from 1900 to {newest}')
    if year_from is not None and year_to is not None and year_from > year_to:
        raise HTTPException(422, "The From year can't be after the To year")
    if year_from is None and year_to is None:
        if year is not None:
            year_from = year_to = year
        elif decade is not None:
            year_from, year_to = decade, decade + 9
    if max_price is not None and max_price not in MAX_PRICES:
        raise HTTPException(422, 'Pick a highest price of $20, $30, $50 or $100')
    return Filters(genre, year_from, year_to, lp, new, used, under_30, max_price, min_condition, in_stock_nearby)


def listing_terms(filters: Filters, now):
    """What a copy must match: one copy has to pass every filter, not one copy each."""
    terms = [StockListing.quantity > 0, Store.active.is_(True), visible(Pressing, now), visible_inventory(now)]
    if filters.lp:
        terms.append(Pressing.format.ilike("%LP%"))
    if filters.new != filters.used:
        terms.append(StockListing.condition == "New" if filters.new else StockListing.condition != "New")
    if filters.min_condition:  # used copies only: a new copy always passes
        terms.append(StockListing.condition.in_(["New", *GRADES[GRADES.index(filters.min_condition):]]))
    if filters.under_30:
        terms.append(StockListing.price < 30)
    if filters.max_price:
        terms.append(StockListing.price <= filters.max_price)
    return terms


def stores_within(session, center, radius):
    """Ids of the active stores inside the radius: a bounding box in SQL, then the exact distance."""
    min_lat, max_lat, min_lng, max_lng = bounding_box(center.lat, center.lng, radius)
    rows = session.execute(select(Store.id, Store.lat, Store.lng).where(
        Store.active.is_(True), Store.lat.between(min_lat, max_lat), Store.lng.between(min_lng, max_lng))).all()
    return [id for id, lat, lng in rows if within_radius(haversine_mi(center.lat, center.lng, lat, lng), radius)]


def summaries(session, albums, center, radius, terms, now):
    """One page of results with their stock lines. One stock query for the whole page (#260)."""
    stock = defaultdict(list)
    rows = session.execute(select(Pressing.album_id, StockListing.store_id, StockListing.price, Store.lat, Store.lng)
                           .select_from(StockListing).join(Pressing).join(Store)
                           .where(Pressing.album_id.in_([a.id for a in albums]), *terms)).all() if albums else []
    for album_id, store_id, price, lat, lng in rows:
        stock[album_id].append((store_id, price, haversine_mi(center.lat, center.lng, lat, lng)))
    return [summary(album, stock[album.id], radius, now) for album in albums]


def summary(album, stock, radius, now):
    nearby = [(store_id, price) for store_id, price, distance in stock if within_radius(distance, radius)]
    outside = [distance for _, _, distance in stock if not within_radius(distance, radius)]
    artist = album.artist
    pressings = [p for p in album.pressings if getattr(p, "api_fetched_at", None) is None
                 or now - p.api_fetched_at < timedelta(hours=6)]
    master_id = album.discogs_master_id
    return {"id": album.id, "title": album.title, "artist": {"id": artist.id, "name": artist.name},
            "year": album.year, "format": next((p.format for p in pressings), "Vinyl"),
            "cover_url": fresh_image(album.cover_url, getattr(album, "cover_fetched_at", None), now),
            "label": next((p.label for p in pressings if p.label), None),
            "store_count": len({store_id for store_id, _ in nearby}),
            "lowest_price": min((float(price) for _, price in nearby), default=None),
            "nearest_outside_mi": round(min(outside), 1) if outside else None,
            "discogs_url": (f"https://www.discogs.com/master/{master_id}" if master_id and master_id > 0
                             else "https://www.discogs.com/search/?" + urlencode({"q": album.title}))}


STYLES_PER_GENRE = 40


def genre_counts(session, now, *where):
    """(genre, style, albums) for visible albums."""
    count = func.count(func.distinct(AlbumGenre.album_id))
    return session.execute(select(AlbumGenre.genre, AlbumGenre.style, count).where(
        AlbumGenre.album_id.not_in(expired(Album, now)), *where).group_by(AlbumGenre.genre, AlbumGenre.style)).all()


def genre_names(session, matches):
    """The genres and the styles whose name passes `matches`. There are few names, so this reads them all."""
    names = session.execute(select(AlbumGenre.genre, AlbumGenre.style).distinct()).all()
    return ({genre for genre, _ in names if matches(genre)}, {style for _, style in names if style and matches(style)})


def genre_matches(session, now, q, limit=3):
    """Genres and styles named like the search, for "Browse Shoegaze →" (SPEC › Search rule 1)."""
    genres, styles = genre_names(session, lambda name: q.lower() in name.lower())
    totals, parents = Counter(), defaultdict(Counter)
    for genre, _, albums in genre_counts(session, now, AlbumGenre.genre.in_(genres)) if genres else []:
        totals[genre] += albums
        parents[genre][genre] += albums
    for genre, style, albums in genre_counts(session, now, AlbumGenre.style.in_(styles)) if styles else []:
        totals[style] += albums
        parents[style][genre] += albums
    ranked = sorted(totals, key=lambda name: (not name.lower().startswith(q.lower()), -totals[name], name))
    # A style's parent is the genre it's filed under most, so "Change genre or year" lands on it.
    return [{'name': name, 'genre': parents[name].most_common(1)[0][0]} for name in ranked[:limit]]


def albums_with(term):
    """Ids of the albums with this word in the title, a label or the artist's name."""
    return union(select(AlbumWord.album_id.label('id')).where(having(AlbumWord, term)),
                 select(Album.id).join(ArtistWord, ArtistWord.artist_id == Album.artist_id)
                 .where(having(ArtistWord, term))).subquery()


def albums(session, now, center, radius, filters: Filters, q=None, sort="popular", limit=50, offset=0):
    copies = listing_terms(filters, now)
    # Ids first, then the page's albums: sorting whole rows (tracklists and all) is what's slow (#260).
    # The index holds all this needs; left alone, MySQL reads the whole rows to get it (#215).
    statement = (select(Album.id).with_hint(Album, 'FORCE INDEX (ix_albums_list)', 'mysql')
                 .where(Album.id.not_in(expired(Album, now)), Album.artist_id.not_in(expired(Artist, now))))
    if q:
        wanted = terms(q)
        if not wanted:
            return []
        for term in wanted:  # every word has to match, each anywhere
            found = albums_with(term)
            statement = statement.join(found, found.c.id == Album.id)
    if filters.genre:
        # Any of the picked genres or styles (Search rule 3): "Punk + Metal" shows both.
        picked = {g.lower() for g in filters.genre}
        genres, styles = genre_names(session, lambda name: name.lower() in picked)
        filed = union(select(AlbumGenre.album_id.label('id')).where(AlbumGenre.genre.in_(genres)),
                      select(AlbumGenre.album_id).where(AlbumGenre.style.in_(styles))).subquery()
        statement = statement.join(filed, filed.c.id == Album.id)
    if filters.year_from is not None:
        statement = statement.where(Album.year >= filters.year_from)
    if filters.year_to is not None:
        statement = statement.where(Album.year <= filters.year_to)
    if filters.lp:
        statement = statement.where(exists(select(Pressing.id).where(Pressing.album_id == Album.id,
                                    visible(Pressing, now), Pressing.format.ilike('%LP%'))))
    if filters.in_stock_nearby or sort == 'near':
        # Nearby store counts for every album at once, so ranking and paging happen in the
        # database instead of one album at a time (#260).
        nearby = stores_within(session, center, radius)
        if not nearby:
            return []
        stocked = (select(Pressing.album_id, func.count(func.distinct(StockListing.store_id)).label('stores'))
                   .select_from(StockListing).join(Pressing).join(Store)
                   .where(StockListing.store_id.in_(nearby), *copies).group_by(Pressing.album_id).subquery())
        statement = statement.join(stocked, stocked.c.album_id == Album.id)
    elif filters.by_copy:
        statement = statement.where(exists(
            select(StockListing.id).join(Pressing).join(Store).where(Pressing.album_id == Album.id, *copies)))
    if sort == 'near':
        statement = statement.order_by(stocked.c.stores.desc(), by_code_point(session, Album.title), Album.id)
    else:
        # Aggregate popularity is only an ordering signal; no private wishlist rows/counts leave the API.
        wished = (select(WishlistItem.album_id, func.count(WishlistItem.id).label('times'))
                  .group_by(WishlistItem.album_id).subquery())
        statement = statement.outerjoin(wished, wished.c.album_id == Album.id).order_by(
            func.coalesce(wished.c.times, 0).desc(), Album.title, Album.id)
    ids = session.scalars(statement.limit(limit).offset(offset)).all()
    rows = session.scalars(select(Album).where(Album.id.in_(ids)).options(
        joinedload(Album.artist), selectinload(Album.pressings))).all() if ids else []
    page = sorted(rows, key=lambda album: ids.index(album.id))
    return summaries(session, page, center, radius, copies, now)


def by_code_point(session, column):
    """Sort text the way Python does ("Zuma" before "abba"), whatever the column's collation.
    SQLite already does; MySQL's default ignores case and accents."""
    return collate(column, 'utf8mb4_0900_bin') if session.get_bind().dialect.name == 'mysql' else column


ARTIST_MATCHES = 6


def artist_matches(session, now, q, limit, offset=0):
    wanted = terms(q)
    if not wanted:
        return []
    statement = select(Artist).where(visible(Artist, now))
    for term in wanted:
        statement = statement.where(Artist.id.in_(select(ArtistWord.artist_id).where(having(ArtistWord, term))))
    rows = session.scalars(statement.order_by(Artist.name, Artist.id).limit(limit).offset(offset)).all()
    return [{'id': a.id, 'name': a.name,
             'image_url': fresh_image(a.image_url, getattr(a, 'image_fetched_at', None), now)} for a in rows]


@router.get('/search', dependencies=[per_ip(SEARCH)])
def search(session: Annotated[Session, Depends(get_session)], now: Annotated[datetime, Depends(get_now)],
           filters: Annotated[Filters, Depends(read_filters)],
           q: Annotated[str, Query(max_length=200)] = '', type: Literal['albums', 'artists', 'all'] = 'albums',
           sort: Literal['popular', 'near'] = 'popular',
           zip: Annotated[str, Query(pattern=r'^\d{5}$')] = '10011', radius: int = 25,
           limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0, le=10000)] = 0):
    """One search for words, filters or both (Search rules 1 and 3). With neither, popular records in
    stock nearby. `type=all` adds the first few matching artists to the albums."""
    q = q.strip()
    if len(q) == 1 or (not q and type == 'artists'):
        return {'albums': [], 'artists': [], 'genres': []}
    center = origin(session, zip, radius)
    if type == 'artists':
        return {'albums': [], 'genres': [], 'artists': artist_matches(session, now, q, limit, offset)}
    if not q and not filters.any:
        filters.in_stock_nearby = True
    first = q and offset == 0
    return {'artists': artist_matches(session, now, q, ARTIST_MATCHES) if first and type == 'all' else [],
            'genres': genre_matches(session, now, q) if first else [],
            'albums': albums(session, now, center, radius, filters, q=q, sort=sort, limit=limit, offset=offset)}


@router.get('/browse', dependencies=[per_ip(SEARCH)])
def browse(session: Annotated[Session, Depends(get_session)], now: Annotated[datetime, Depends(get_now)],
           filters: Annotated[Filters, Depends(read_filters)], sort: Literal['popular', 'near'] = 'popular',
           zip: Annotated[str, Query(pattern=r'^\d{5}$')] = '10011', radius: int = 25,
           limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0, le=10000)] = 0):
    """Albums in any of the picked genres or styles, in the picked years, or both (Search rule 3)."""
    if not filters.genre and filters.year_from is None and filters.year_to is None:
        raise HTTPException(422, 'Pick a genre or a year')
    center = origin(session, zip, radius)
    return {'artists': [], 'albums': albums(session, now, center, radius, filters, sort=sort, limit=limit, offset=offset)}


@router.get('/genres', dependencies=[per_ip(SEARCH)])
def genres(response: Response, session: Annotated[Session, Depends(get_session)],
           now: Annotated[datetime, Depends(get_now)]):
    """Every genre in the catalog, most albums first, each with its most common styles (Search rule 3)."""
    albums = func.count(func.distinct(AlbumGenre.album_id))
    totals = session.execute(select(AlbumGenre.genre, albums).where(AlbumGenre.album_id.not_in(expired(Album, now)))
                             .group_by(AlbumGenre.genre)).all()
    response.headers['Cache-Control'] = 'public, max-age=600'  # the catalog changes slowly
    styles = defaultdict(Counter)
    for genre, style, count in genre_counts(session, now, AlbumGenre.style.is_not(None)):
        styles[genre][style] += count
    first_year = session.scalar(select(Album.year).where(Album.id.not_in(expired(Album, now)), Album.year >= 1900)
                                .order_by(Album.year).limit(1))
    return {'first_year': first_year,  # where Search's From and To lists start
            'genres': [{'name': g, 'albums': n,
                        'styles': [s for s, _ in sorted(styles[g].items(), key=lambda kv: (-kv[1], kv[0]))[:STYLES_PER_GENRE]]}
                       for g, n in sorted(totals, key=lambda row: (-row[1], row[0]))]}

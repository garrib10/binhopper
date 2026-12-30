"""Catalog reader contract, compatible with the separate CC0 migration PR."""
from collections import defaultdict
from datetime import timedelta
from urllib.parse import urlencode, urlsplit

from fastapi import HTTPException
from sqlalchemy import or_, select

from app.geo import ALLOWED_RADII_MI, display_miles, haversine_mi, within_radius
from app.inventory import visible_inventory
from app.models import AlbumGenre, Pressing, StockListing, Store, ZipCode, utcnow


def is_fresh(row, now):
    fetched = getattr(row, "api_fetched_at", None)
    return fetched is None or now - fetched < timedelta(hours=6)


def safe_image(url, fetched, now):
    parsed = urlsplit(url or "")
    if (fetched is None or now - fetched >= timedelta(hours=6) or parsed.scheme != "https"
            or not parsed.hostname or not (parsed.hostname == "discogs.com" or parsed.hostname.endswith(".discogs.com"))):
        return None
    return url


def stock_summaries(session, album_ids, zip, radius, now):
    """Each album's "3 stores · from $18" line. The same two queries, however many albums (#215)."""
    if radius not in ALLOWED_RADII_MI:
        raise HTTPException(422, f"radius must be one of {list(ALLOWED_RADII_MI)}")
    center = session.get(ZipCode, zip)
    if center is None:
        raise HTTPException(404, "Unknown ZIP code")
    copies = defaultdict(list)
    for album_id, store_id, price, lat, lng in session.execute(
            select(Pressing.album_id, StockListing.store_id, StockListing.price, Store.lat, Store.lng)
            .select_from(StockListing).join(Pressing).join(Store)
            .where(Pressing.album_id.in_(album_ids), StockListing.quantity > 0, Store.active.is_(True), visible_inventory(now),
                   or_(Pressing.api_fetched_at.is_(None), Pressing.api_fetched_at > now - timedelta(hours=6)))):
        copies[album_id].append((store_id, float(price), haversine_mi(center.lat, center.lng, lat, lng)))
    found = {}
    for album_id in album_ids:
        near = [(store_id, price) for store_id, price, miles in copies[album_id] if within_radius(miles, radius)]
        found[album_id] = {"store_count": len({store_id for store_id, _ in near}),
                           "lowest_price": min((price for _, price in near), default=None),
                           "nearest_outside_mi": display_miles(min(miles for *_, miles in copies[album_id]))
                           if copies[album_id] and not near else None}
    return found


def album_view(session, album, zip, radius, now=None):
    return album_views(session, [album], zip, radius, now)[0]


def album_views(session, albums, zip, radius, now=None):
    if not albums:
        return []
    now = now or utcnow()
    ids = [album.id for album in albums]
    genres = defaultdict(set)
    for album_id, genre, style in session.execute(select(AlbumGenre.album_id, AlbumGenre.genre, AlbumGenre.style)
                                                  .where(AlbumGenre.album_id.in_(ids))):
        genres[album_id].update({genre, style} - {None, ""})
    stock = stock_summaries(session, ids, zip, radius, now)
    return [one_album(album, genres[album.id], stock[album.id], now) for album in albums]


def one_album(album, genres, stock, now):
    a = album.artist
    artist_fresh = is_fresh(a, now)
    name = a.name if artist_fresh else "Unavailable artist"
    pressings = [p for p in album.pressings if is_fresh(p, now)]
    master_id = album.discogs_master_id
    source = (f"https://www.discogs.com/master/{master_id}" if master_id and master_id > 0 else
              next((f"https://www.discogs.com/release/{p.discogs_release_id}" for p in pressings if p.discogs_release_id),
                   "https://www.discogs.com/search/?" + urlencode({"q": f"{name} {album.title}", "type": "master"})))
    return {"id": album.id, "title": album.title, "artist": {"id": a.id, "name": name},
            "year": album.year, "cover_url": safe_image(album.cover_url, getattr(album, "cover_fetched_at", None), now),
            "genres": sorted(genres),
            "label": next((p.label for p in pressings if p.label), None),
            "tracklist": album.tracklist, "release_type": getattr(album, "release_type", "Studio"),
            "pressings": [{"id": p.id, "label": p.label, "format": p.format,
                           "variant_note": p.variant_note, "exclusive_to": p.exclusive_to,
                           "exclusive_kind": getattr(p, "exclusive_kind", None)} for p in pressings],
            "discogs_url": source, **stock}

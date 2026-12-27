"""Load sample data for local development.

Everything here is FICTIONAL sample data matching the mockups (made-up shop
names, approximate NYC-area coordinates). Replace it with real shops from the
launch metro before any real use.

Run from backend/:  python -m scripts.seed_sample
"""

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import Album, AlbumGenre, Artist, Pressing, StockListing, Store, ZipCode, utcnow

ZIPS = [("10011", 40.7418, -74.0040)]

STORES = [
    # name, area, lat, lng
    ("Spin Cycle Records", "Chelsea", 40.7465, -74.0014),
    ("Second Pressing", "Williamsburg", 40.7081, -73.9571),
    ("Groove Merchant", "Montclair, NJ", 40.8259, -74.2090),
    ("Dead Wax Exchange", "White Plains", 41.0340, -73.7629),
]
# No Discogs seller account and no listings: shows under "Other record shops nearby" (#138).
CALL_TO_CHECK = dict(name="Side B Listening Room", area="Hoboken, NJ", lat=40.7440, lng=-74.0324,
                     phone="(201) 555-0142", shop_key="sample-side-b-listening-room")
# A made-up barcode (a valid UPC check digit), so a scan of "012345678905" finds the sample (#50).
REISSUE = "180g reissue"
REISSUE_BARCODE = dict(barcode="0 12345-67890 5", barcode_digits="012345678905")


def add_call_to_check_shop(s: Session) -> bool:
    """Added on its own so databases seeded before #138 get it too."""
    if s.scalar(select(Store.id).where(Store.shop_key == CALL_TO_CHECK["shop_key"])) is not None:
        return False
    s.add(Store(**CALL_TO_CHECK))
    s.commit()
    return True


def add_reissue_barcode(s: Session) -> bool:
    """Added on its own so databases seeded before #50 get it too (#238)."""
    reissue = s.scalar(
        select(Pressing).join(Album, Album.id == Pressing.album_id).join(Artist, Artist.id == Album.artist_id)
        .where(Artist.name == "Fleetwood Mac", Album.title == "Rumours", Pressing.variant_note == REISSUE,
               Pressing.barcode.is_(None)).limit(1))
    if reissue is None:
        return False
    for field, value in REISSUE_BARCODE.items():
        setattr(reissue, field, value)
    s.commit()
    return True


def load(s: Session) -> bool:
    now = utcnow()
    if s.scalar(select(Store.id).where(Store.name == STORES[0][0])) is not None:
        added = [add_call_to_check_shop(s), add_reissue_barcode(s)]
        return any(added)
    for z, lat, lng in ZIPS:
        if s.get(ZipCode, z) is None:
            s.add(ZipCode(zip=z, lat=lat, lng=lng))

    artist = Artist(name="Fleetwood Mac", bio="British-American rock band formed in London in 1967.")
    s.add(artist)
    s.flush()
    album = Album(
        artist_id=artist.id,
        title="Rumours",
        year=1977,
        tracklist=[
            {"position": p, "title": t}
            for p, t in [
                ("A1", "Second Hand News"), ("A2", "Dreams"), ("A3", "Never Going Back Again"),
                ("A4", "Don't Stop"), ("A5", "Go Your Own Way"), ("A6", "Songbird"),
                ("B1", "The Chain"), ("B2", "You Make Loving Fun"), ("B3", "I Don't Want to Know"),
                ("B4", "Oh Daddy"), ("B5", "Gold Dust Woman"),
            ]
        ],
    )
    s.add(album)
    s.flush()
    s.add_all(
        [
            AlbumGenre(album_id=album.id, genre="Rock", style="Pop Rock"),
            AlbumGenre(album_id=album.id, genre="Rock", style="Soft Rock"),
        ]
    )
    original = Pressing(album_id=album.id, label="Warner Bros.", variant_note="Original press")
    reissue = Pressing(album_id=album.id, label="Warner Bros.", variant_note=REISSUE, **REISSUE_BARCODE)
    s.add_all([original, reissue])
    s.flush()

    stores = [Store(name=n, area=a, lat=lat, lng=lng) for n, a, lat, lng in STORES]
    s.add_all(stores)
    s.flush()
    s.add_all(
        [
            StockListing(source="manual", store_id=stores[0].id, pressing_id=reissue.id, price=26, condition="New",
                         quantity=2, last_synced_at=now - timedelta(hours=3), first_seen_at=now - timedelta(hours=3)),
            StockListing(source="manual", store_id=stores[1].id, pressing_id=original.id, price=18, condition="VG+",
                         quantity=1, last_synced_at=now - timedelta(hours=20),
                         last_verified_at=now - timedelta(hours=2), first_seen_at=now - timedelta(days=2)),
            StockListing(source="manual", store_id=stores[2].id, pressing_id=reissue.id, price=28, condition="New",
                         quantity=3, last_synced_at=now - timedelta(days=9), first_seen_at=now - timedelta(days=30)),
            StockListing(source="manual", store_id=stores[3].id, pressing_id=original.id, price=22, condition="NM",
                         quantity=1, last_synced_at=now - timedelta(days=1), first_seen_at=now - timedelta(days=1)),
        ]
    )
    s.commit()
    add_call_to_check_shop(s)
    return True

def main() -> None:
    with SessionLocal() as s:
        print("Loaded sample data." if load(s) else "Sample data already loaded.")


if __name__ == "__main__":
    main()

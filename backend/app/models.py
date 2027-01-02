"""Database tables (SPEC.md › Data model).

Times are stored as naive UTC datetimes. Store locations are plain lat/lng
columns (DOUBLE: MySQL's FLOAT keeps only ~7 digits, enough to push a store
at exactly 25.0 mi outside a 25 mi radius) with a composite index: the nearby search filters by a bounding box
in SQL, then checks exact distance in Python (see app/geo.py).
"""

from datetime import UTC, date, datetime
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    BigInteger,
    Date,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import DATETIME as MYSQL_DATETIME, MEDIUMBLOB
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(40), unique=True)
    email: Mapped[str] = mapped_column(String(255), unique=True)
    auth_provider: Mapped[str] = mapped_column(String(20), default="email")  # email | google
    # Argon2id; None for accounts that only sign in with Google.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime)
    # Email sign-ups confirm their address by link before the first sign-in.
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True)
    home_zip: Mapped[str | None] = mapped_column(String(5))
    default_radius_mi: Mapped[int] = mapped_column(Integer, default=25)
    theme: Mapped[str] = mapped_column(String(10), default="system")  # light | dark | system
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    settings: Mapped["UserSettings"] = relationship(back_populates="user", cascade="all, delete-orphan")
    photo: Mapped["ProfilePhoto | None"] = relationship(cascade="all, delete-orphan", passive_deletes=True)

    @property
    def photo_version(self) -> int | None:
        """The profile photo's version, or None without one."""
        return self.photo.version if self.photo else None


class UserSettings(Base):
    __tablename__ = "user_settings"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    use_current_location: Mapped[bool] = mapped_column(Boolean, default=False)
    # Private by default (SPEC.md › Privacy): public | friends | private
    privacy_profile: Mapped[str] = mapped_column(String(10), default="private")
    privacy_collection: Mapped[str] = mapped_column(String(10), default="private")
    privacy_wishlist: Mapped[str] = mapped_column(String(10), default="private")
    favorite_genres: Mapped[list[str]] = mapped_column(JSON, default=list)
    # Notification settings (Alerts rule 4): instant | digest | weekly, and which kinds.
    notify_frequency: Mapped[str] = mapped_column(String(10), default="instant", server_default="instant")
    notify_stock: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    notify_price: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    notify_stores: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    notify_holds: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    notifications_checked_at: Mapped[datetime | None] = mapped_column(DateTime)

    user: Mapped[User] = relationship(back_populates="settings")


class ProfilePhoto(Base):
    """A user's profile photo (Account settings rule 3; #145): already cropped to a square,
    resized and re-encoded as WebP with no metadata, so it holds no location data. Only its
    owner can see it; deleted with the account."""

    __tablename__ = "profile_photos"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    # Deferred: knowing a photo exists (User.photo) doesn't load the image itself.
    image: Mapped[bytes] = mapped_column(LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), deferred=True)
    content_type: Mapped[str] = mapped_column(String(20), default="image/webp")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # Goes up with every new photo; the photo's URL carries it so browsers never show an old one.
    version: Mapped[int] = mapped_column(BigInteger, default=1)


class UserSession(Base):
    """A signed-in browser. Only the SHA-256 of the cookie token is stored."""

    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuthToken(Base):
    """Single-use emailed link: verify_email (24 h) or reset_password (1 h)."""

    __tablename__ = "auth_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(20))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime)


class OAuthState(Base):
    """A Google sign-in in progress (state, nonce and PKCE verifier), kept 10 minutes."""

    __tablename__ = "oauth_states"

    id: Mapped[int] = mapped_column(primary_key=True)
    state_hash: Mapped[str] = mapped_column(String(64), unique=True)
    code_verifier: Mapped[str] = mapped_column(String(128))
    nonce: Mapped[str] = mapped_column(String(64))
    return_to: Mapped[str] = mapped_column(String(500))
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class RateLimitHit(Base):
    """Fixed-window request counters, in the database so they survive restarts and sleep."""

    __tablename__ = "rate_limit_hits"

    bucket: Mapped[str] = mapped_column(String(120), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime, primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)


class Artist(Base):
    __tablename__ = "artists"

    id: Mapped[int] = mapped_column(primary_key=True)
    discogs_artist_id: Mapped[int | None] = mapped_column(Integer, unique=True)
    name: Mapped[str] = mapped_column(String(255), index=True)
    bio: Mapped[str | None] = mapped_column(Text)
    origin: Mapped[str | None] = mapped_column(String(120))
    image_fetched_at: Mapped[datetime | None] = mapped_column(DateTime)
    api_fetched_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    image_url: Mapped[str | None] = mapped_column(String(500))


class Album(Base):
    """A Discogs "master": the album, across all its pressings."""

    __tablename__ = "albums"
    # All that lists need to sort and filter by, so they don't read every tracklist (#215).
    __table_args__ = (Index("ix_albums_list", "id", "title", "year", "artist_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    discogs_master_id: Mapped[int | None] = mapped_column(Integer, unique=True)
    artist_id: Mapped[int] = mapped_column(ForeignKey("artists.id"))
    title: Mapped[str] = mapped_column(String(255), index=True)
    # What people call it when Discogs doesn't: "Led Zeppelin IV" for "Untitled" (#353). Only for Search.
    other_names: Mapped[str | None] = mapped_column(String(255))
    # Its page on Apple Music, when scripts/find_apple_music.py was sure; else the button searches (#351).
    apple_music_url: Mapped[str | None] = mapped_column(String(300))
    apple_music_checked_at: Mapped[datetime | None] = mapped_column(DateTime)
    year: Mapped[int | None] = mapped_column(Integer, index=True)
    cover_url: Mapped[str | None] = mapped_column(String(500))
    cover_fetched_at: Mapped[datetime | None] = mapped_column(DateTime)
    api_fetched_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    release_type: Mapped[str] = mapped_column(String(20), default="Studio", server_default="Studio")
    # [{"position": "A1", "title": "Second Hand News"}, ...]
    tracklist: Mapped[list[dict]] = mapped_column(JSON, default=list)
    cached_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    artist: Mapped[Artist] = relationship()
    pressings: Mapped[list["Pressing"]] = relationship(back_populates="album")


class AlbumGenre(Base):
    __tablename__ = "album_genres"
    __table_args__ = (Index("ix_album_genres_genre_style_album", "genre", "style", "album_id"),
                      Index("ix_album_genres_style_genre_album", "style", "genre", "album_id"))

    id: Mapped[int] = mapped_column(primary_key=True)
    album_id: Mapped[int] = mapped_column(ForeignKey("albums.id", ondelete="CASCADE"), index=True)
    genre: Mapped[str] = mapped_column(String(60))
    style: Mapped[str | None] = mapped_column(String(60))


# Compared byte by byte: the words are already without case and accents (app/search_words.py).
Word = String(40).with_variant(mysql.VARCHAR(40, charset="utf8mb4", collation="utf8mb4_bin"), "mysql")


class AlbumWord(Base):
    """One word of an album's title or labels, for Search (app/search_words.py keeps these)."""

    __tablename__ = "album_words"

    word: Mapped[str] = mapped_column(Word, primary_key=True)
    album_id: Mapped[int] = mapped_column(ForeignKey("albums.id", ondelete="CASCADE"), primary_key=True, index=True)


class ArtistWord(Base):
    """One word of an artist's name, for Search."""

    __tablename__ = "artist_words"

    word: Mapped[str] = mapped_column(Word, primary_key=True)
    artist_id: Mapped[int] = mapped_column(ForeignKey("artists.id", ondelete="CASCADE"), primary_key=True, index=True)


class Pressing(Base):
    """A Discogs "release": one specific vinyl edition of an album."""

    __tablename__ = "pressings"
    # Holds what the LP filter needs, besides finding an album's pressings (#215).
    __table_args__ = (Index("ix_pressings_album_format", "album_id", "format", "api_fetched_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    discogs_release_id: Mapped[int | None] = mapped_column(Integer, unique=True)
    album_id: Mapped[int] = mapped_column(ForeignKey("albums.id"))
    api_fetched_at: Mapped[datetime | None] = mapped_column(DateTime)
    exclusive_kind: Mapped[str | None] = mapped_column(String(20))
    label: Mapped[str | None] = mapped_column(String(255), index=True)
    catalog_no: Mapped[str | None] = mapped_column(String(100))
    barcode: Mapped[str | None] = mapped_column(String(32), index=True)
    # The barcode's digits only ("0 7599-27313-2 9" → "075992731329"), what a scan looks up (#50).
    barcode_digits: Mapped[str | None] = mapped_column(String(20), index=True)
    format: Mapped[str] = mapped_column(String(60), default="LP")
    variant_note: Mapped[str | None] = mapped_column(String(255))  # "180g", "Clear vinyl"
    exclusive_to: Mapped[str | None] = mapped_column(String(120))  # "Urban Outfitters"

    album: Mapped[Album] = relationship(back_populates="pressings")


class Store(Base):
    __tablename__ = "stores"
    __table_args__ = (Index("ix_stores_lat_lng", "lat", "lng"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    area: Mapped[str | None] = mapped_column(String(120))  # neighborhood or town shown in lists
    address: Mapped[str | None] = mapped_column(String(255))
    lat: Mapped[float] = mapped_column(Double)
    lng: Mapped[float] = mapped_column(Double)
    phone: Mapped[str | None] = mapped_column(String(40))
    website: Mapped[str | None] = mapped_column(String(500))
    hours: Mapped[dict | None] = mapped_column(JSON)
    discogs_seller_name: Mapped[str | None] = mapped_column(String(120), unique=True)
    source: Mapped[str] = mapped_column(String(30), default="manual")  # manual | places
    inventory_next_sync: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    shop_key: Mapped[str] = mapped_column(String(255), unique=True, default=lambda: "unmapped-" + uuid4().hex)
    osm_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    verified_at: Mapped[datetime | None] = mapped_column(DateTime)


class StockListing(Base):
    __tablename__ = "stock_listings"

    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), index=True)
    pressing_id: Mapped[int] = mapped_column(ForeignKey("pressings.id"), index=True)
    price: Mapped[float] = mapped_column(Numeric(8, 2))
    condition: Mapped[str] = mapped_column(String(20))  # "New" or a grade like "VG+"
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    source: Mapped[str] = mapped_column(String(30), default="discogs")  # discogs | manual | report
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    discogs_listing_id: Mapped[int | None] = mapped_column(BigInteger, unique=True)
    # When the shop first had this copy: "New arrivals" (Store profiles rule 3). Our own time,
    # not Discogs data, set where a listing is made. Rows from before #53 have none and never count as new.
    first_seen_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)

    store: Mapped[Store] = relationship()
    pressing: Mapped[Pressing] = relationship()


class StoreFollow(Base):
    """A collector follows a shop for its new arrivals (Store profiles rule 4). Private to them."""

    __tablename__ = "store_follows"
    __table_args__ = (UniqueConstraint("user_id", "store_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime)  # new arrivals told up to here (#51)

    store: Mapped[Store] = relationship()


class Notification(Base):
    """An inbox entry (Alerts rule 3). `key` stops the same news arriving twice."""

    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("user_id", "key"), Index("ix_notifications_user_deliver", "user_id", "deliver_at"))

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20))  # stock | price | store | hold
    key: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(255))
    body: Mapped[str] = mapped_column(String(500))
    link: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    deliver_at: Mapped[datetime] = mapped_column(DateTime)  # later than created_at for digests
    read_at: Mapped[datetime | None] = mapped_column(DateTime)


class AlertListing(Base):
    """A copy an alert has seen: its first price (to tell a price drop) and when it notified."""

    __tablename__ = "alert_listings"
    __table_args__ = (UniqueConstraint("user_id", "listing_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    listing_id: Mapped[int] = mapped_column(ForeignKey("stock_listings.id", ondelete="CASCADE"), index=True)
    first_price: Mapped[float] = mapped_column(Numeric(8, 2))
    notified_at: Mapped[datetime | None] = mapped_column(DateTime)


class StockReport(Base):
    __tablename__ = "stock_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(
        ForeignKey("stock_listings.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    result: Mapped[str] = mapped_column(String(20))  # present | missing | different_price
    reported_price: Mapped[float | None] = mapped_column(Numeric(8, 2))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)

    listing: Mapped["StockListing"] = relationship()


class WishlistItem(Base):
    __tablename__ = "wishlist_items"
    __table_args__ = (UniqueConstraint("user_id", "album_id", "pressing_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    album_id: Mapped[int] = mapped_column(ForeignKey("albums.id"))
    pressing_id: Mapped[int | None] = mapped_column(ForeignKey("pressings.id"))  # None = any pressing
    max_price: Mapped[float | None] = mapped_column(Numeric(8, 2))
    min_condition: Mapped[str | None] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # Alert me (Alerts rule 1): price and condition are the fields above; distance from home ZIP.
    alert_on: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    alert_radius_mi: Mapped[int | None] = mapped_column(Integer)  # None: any distance

    album: Mapped["Album"] = relationship()


class Hold(Base):
    """A copy the collector asked a shop to hold (SPEC.md › Holds; #52). The shop isn't in the app,
    so the collector records it. Album, shop, price and condition are copied from the listing,
    because a listing row goes away when the copy sells. Expired is `held` past `held_until`."""

    __tablename__ = "holds"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    listing_id: Mapped[int | None] = mapped_column(Integer)  # no FK: the listing may be gone later
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id"))
    pressing_id: Mapped[int] = mapped_column(ForeignKey("pressings.id"))
    price: Mapped[float] = mapped_column(Numeric(8, 2))
    condition: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(12))  # held | picked_up | cancelled
    held_until: Mapped[datetime] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime)
    copy_id: Mapped[int | None] = mapped_column(Integer)  # the collection copy it became, if any

    store: Mapped["Store"] = relationship()
    pressing: Mapped["Pressing"] = relationship()


class CollectionItem(Base):
    """One copy a user owns. Owning the same pressing twice = two rows."""

    __tablename__ = "collection_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    pressing_id: Mapped[int] = mapped_column(ForeignKey("pressings.id"))
    media_grade: Mapped[str | None] = mapped_column(String(4))  # M, NM, VG+, VG, G+, G, P
    sleeve_grade: Mapped[str | None] = mapped_column(String(4))
    price_paid: Mapped[float | None] = mapped_column(Numeric(8, 2))
    bought_at: Mapped[str | None] = mapped_column(String(255))
    notes: Mapped[str | None] = mapped_column(Text)
    added_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    pressing: Mapped["Pressing"] = relationship()


class DiscogsAccount(Base):
    """A user's connected Discogs account. OAuth tokens are encrypted at rest (#44)."""

    __tablename__ = "discogs_accounts"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    username: Mapped[str] = mapped_column(String(120))
    token_enc: Mapped[str] = mapped_column(Text)
    secret_enc: Mapped[str] = mapped_column(Text)
    connected_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ImportJob(Base):
    """A Discogs collection/wantlist import, run page by page by the worker."""

    __tablename__ = "import_jobs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10), default="queued", index=True)  # queued|running|done|failed
    collection_page: Mapped[int | None] = mapped_column(Integer)  # next page to fetch; None = finished/not asked
    wantlist_page: Mapped[int | None] = mapped_column(Integer)
    added: Mapped[int] = mapped_column(Integer, default=0)
    wishlisted: Mapped[int] = mapped_column(Integer, default=0)
    skipped: Mapped[int] = mapped_column(Integer, default=0)
    unmatched: Mapped[int] = mapped_column(Integer, default=0)
    bad_passes: Mapped[int] = mapped_column(Integer, default=0, server_default="0")  # in a row that couldn't be read
    error: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)


class ImportPending(Base):
    """A release not in the catalog yet: waits for the worker's catalog lookup."""

    __tablename__ = "import_pending"

    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("import_jobs.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # collection | wantlist
    release_id: Mapped[int] = mapped_column(Integer)
    media_grade: Mapped[str | None] = mapped_column(String(4))
    sleeve_grade: Mapped[str | None] = mapped_column(String(4))
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ZipCode(Base):
    """ZIP code center points, loaded once at setup."""

    __tablename__ = "zip_codes"

    zip: Mapped[str] = mapped_column(String(5), primary_key=True)
    lat: Mapped[float] = mapped_column(Double)
    lng: Mapped[float] = mapped_column(Double)


class CatalogJob(Base):
    """Durable API-gap/image refresh queue, consumed only by the separate worker."""
    __tablename__ = "catalog_jobs"
    __table_args__ = (UniqueConstraint("kind", "discogs_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))
    discogs_id: Mapped[int] = mapped_column(Integer)
    next_fetch: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class BarcodeMiss(Base):
    """A scanned barcode Discogs had no vinyl for, so scans don't ask again for a day (#247).
    Only a real empty answer is kept, never a failure. Not linked to who scanned it."""
    __tablename__ = "barcode_misses"
    code: Mapped[str] = mapped_column(String(14), primary_key=True)
    checked_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class DropDay(Base):
    """Record Store Day (#57): one row a year, loaded from files by scripts/load_drop_day.py."""
    __tablename__ = "drop_days"
    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, unique=True)
    name: Mapped[str] = mapped_column(String(80))


class DropRelease(Base):
    """A record coming out that day. `key` is its stable name in the file, so a corrected title
    keeps everyone's picks."""
    __tablename__ = "drop_releases"
    __table_args__ = (UniqueConstraint("drop_day_id", "key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    drop_day_id: Mapped[int] = mapped_column(ForeignKey("drop_days.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(80))
    artist: Mapped[str] = mapped_column(String(255))
    title: Mapped[str] = mapped_column(String(255))
    format: Mapped[str | None] = mapped_column(String(40))
    details: Mapped[str | None] = mapped_column(String(255))


class DropShop(Base):
    """A shop taking part, with only what the shop has told us. `expects`: release ids it expects
    to have; None until it has said."""
    __tablename__ = "drop_shops"
    __table_args__ = (UniqueConstraint("drop_day_id", "store_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    drop_day_id: Mapped[int] = mapped_column(ForeignKey("drop_days.id", ondelete="CASCADE"))
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), index=True)
    doors: Mapped[str | None] = mapped_column(String(160))
    expects: Mapped[list | None] = mapped_column(JSON(none_as_null=True))

    store: Mapped[Store] = relationship()


class DropPick(Base):
    """A release on someone's own list for the day. Private to them."""
    __tablename__ = "drop_picks"
    __table_args__ = (UniqueConstraint("user_id", "release_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    release_id: Mapped[int] = mapped_column(ForeignKey("drop_releases.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    release: Mapped[DropRelease] = relationship()


class DiscogsCall(Base):
    """Persist reservations so a worker restart cannot reset its rolling quota."""
    __tablename__ = "discogs_calls"
    id: Mapped[int] = mapped_column(primary_key=True)
    reserved_at: Mapped[datetime] = mapped_column(
        DateTime().with_variant(MYSQL_DATETIME(fsp=6), "mysql"), index=True)


import app.search_words  # noqa: E402, F401  (keeps the word tables in step with the rows above)

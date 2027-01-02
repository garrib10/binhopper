"""Artist bios without Discogs' codes (#355): cleans the ones already stored, with the names the database has.

An import from the monthly files gives a bio its full names (docs/CATALOG.md). No columns change, so a
downgrade has nothing to do; the codes come back with an import of the older version.
"""
from alembic import op
import sqlalchemy as sa

from app.bios import ids_in, plain_bio

revision = "c35501"
down_revision = "c35301"
branch_labels = None
depends_on = None

BATCH = 500


def upgrade():
    conn = op.get_bind()
    artists = sa.table("artists", *map(sa.column, ("id", "name", "bio", "discogs_artist_id", "api_fetched_at")))
    albums = sa.table("albums", *map(sa.column, ("title", "discogs_master_id", "api_fetched_at")))
    last = 0
    while rows := conn.execute(sa.select(artists.c.id, artists.c.bio).where(artists.c.id > last, artists.c.bio.like("%[%"))
                               .order_by(artists.c.id).limit(BATCH)).all():
        last = rows[-1].id
        names = {}
        for kind, table, key, name in (("artists", artists, artists.c.discogs_artist_id, artists.c.name),
                                       ("masters", albums, albums.c.discogs_master_id, albums.c.title)):
            if ids := set().union(*(ids_in(row.bio)[kind] for row in rows)):
                names[kind] = dict(conn.execute(sa.select(key, name).where(key.in_(ids), table.c.api_fetched_at.is_(None))).all())
        plain = [{"row": row.id, "plain": text} for row in rows if (text := plain_bio(row.bio, names)) != row.bio]
        if plain:
            conn.execute(sa.update(artists).where(artists.c.id == sa.bindparam("row")).values(bio=sa.bindparam("plain")), plain)


def downgrade():
    pass

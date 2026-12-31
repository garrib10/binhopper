"""Names people know (#353): other names for albums, and artists without Discogs' number.

Adds albums.other_names. "Adele (3)" becomes "Adele"; the Discogs id still tells artists apart. The
number isn't kept, so a downgrade doesn't bring it back; an import of the older version does.
"""
import re

from alembic import op
import sqlalchemy as sa

from app.search_words import analyze, index_everything

revision = "c35301"
down_revision = "c21501"
branch_labels = None
depends_on = None


def upgrade():
    conn = op.get_bind()
    # MySQL keeps the column even if a later step fails, so a second try has to get past it.
    if "other_names" not in {column["name"] for column in sa.inspect(conn).get_columns("albums")}:
        op.add_column("albums", sa.Column("other_names", sa.String(255)))
    artists = sa.table("artists", sa.column("id"), sa.column("name"), sa.column("discogs_artist_id"))
    numbered = conn.execute(sa.select(artists.c.id, artists.c.name).where(
        artists.c.discogs_artist_id.is_not(None), artists.c.name.like("% (%)"))).all()
    plain = [{"row": id, "plain": re.sub(r"(?<=\S) \(\d+\)$", "", name)} for id, name in numbered]
    if plain:
        conn.execute(sa.update(artists).where(artists.c.id == sa.bindparam("row")).values(name=sa.bindparam("plain")), plain)
    index_everything(conn)
    analyze(conn)


def downgrade():
    op.drop_column("albums", "other_names")

"""Fast search on a full catalog (#215): word tables, and indexes that hold what lists need.

Adds album_words and artist_words and fills them from what's stored. No data is removed; two
indexes are replaced by wider ones.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from app.search_words import analyze, index_everything

revision = "c21501"
down_revision = "c32001"
branch_labels = None
depends_on = None

WORD = sa.String(40).with_variant(mysql.VARCHAR(40, charset="utf8mb4", collation="utf8mb4_bin"), "mysql")


def upgrade():
    for table, owner in (("album_words", "album"), ("artist_words", "artist")):
        op.create_table(
            table, sa.Column("word", WORD, primary_key=True),
            sa.Column(f"{owner}_id", sa.Integer(), sa.ForeignKey(f"{owner}s.id", ondelete="CASCADE"), primary_key=True))
        op.create_index(f"ix_{table}_{owner}_id", table, [f"{owner}_id"])
    op.create_index("ix_albums_list", "albums", ["id", "title", "year", "artist_id"])
    op.create_index("ix_albums_api_fetched_at", "albums", ["api_fetched_at"])
    op.create_index("ix_artists_api_fetched_at", "artists", ["api_fetched_at"])
    op.create_index("ix_album_genres_genre_style_album", "album_genres", ["genre", "style", "album_id"])
    op.create_index("ix_album_genres_style_genre_album", "album_genres", ["style", "genre", "album_id"])
    op.drop_index("ix_album_genres_genre_style", "album_genres")
    op.create_index("ix_pressings_album_format", "pressings", ["album_id", "format", "api_fetched_at"])
    op.drop_index("ix_pressings_album_id", "pressings")
    index_everything(op.get_bind())
    analyze(op.get_bind())


def downgrade():
    op.create_index("ix_album_genres_genre_style", "album_genres", ["genre", "style"])
    op.create_index("ix_pressings_album_id", "pressings", ["album_id"])
    op.drop_index("ix_pressings_album_format", "pressings")
    op.drop_index("ix_album_genres_style_genre_album", "album_genres")
    op.drop_index("ix_album_genres_genre_style_album", "album_genres")
    op.drop_index("ix_artists_api_fetched_at", "artists")
    op.drop_index("ix_albums_api_fetched_at", "albums")
    op.drop_index("ix_albums_list", "albums")
    op.drop_table("artist_words")
    op.drop_table("album_words")

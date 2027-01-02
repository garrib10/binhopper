"""Apple Music links (#351): an album's page on Apple Music, and when it was looked up.

Adds two empty columns. scripts/find_apple_music.py fills them.
"""
from alembic import op
import sqlalchemy as sa

revision = "c35102"
down_revision = "c35501"
branch_labels = None
depends_on = None


def upgrade():
    # MySQL keeps the first column if the second fails, so a second try has to get past it.
    there = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("albums")}
    for column in (sa.Column("apple_music_url", sa.String(300)), sa.Column("apple_music_checked_at", sa.DateTime())):
        if column.name not in there:
            op.add_column("albums", column)


def downgrade():
    op.drop_column("albums", "apple_music_checked_at")
    op.drop_column("albums", "apple_music_url")

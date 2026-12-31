"""Apple Music links (#351): an album's page on Apple Music, and when it was looked up.

Adds two empty columns. scripts/find_apple_music.py fills them.
"""
from alembic import op
import sqlalchemy as sa

revision = "c35102"
down_revision = "c35301"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("albums", sa.Column("apple_music_url", sa.String(300)))
    op.add_column("albums", sa.Column("apple_music_checked_at", sa.DateTime()))


def downgrade():
    op.drop_column("albums", "apple_music_checked_at")
    op.drop_column("albums", "apple_music_url")

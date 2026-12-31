"""Discogs import (#320): how many passes in a row couldn't be read, so an import can give up."""
from alembic import op
import sqlalchemy as sa

revision = "c32001"
down_revision = "c57001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("import_jobs", sa.Column("bad_passes", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("import_jobs", "bad_passes")

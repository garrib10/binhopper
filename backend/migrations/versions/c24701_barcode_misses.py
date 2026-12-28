"""Barcode scan asks Discogs (#247): barcode_misses, the barcodes Discogs had nothing for."""
from alembic import op
import sqlalchemy as sa

revision = "c24701"
down_revision = "c45001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "barcode_misses",
        sa.Column("code", sa.String(14), primary_key=True),
        sa.Column("checked_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_barcode_misses_checked_at", "barcode_misses", ["checked_at"])


def downgrade():
    op.drop_table("barcode_misses")

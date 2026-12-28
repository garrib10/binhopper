"""Record Store Day (#57): drop_days, drop_releases, drop_shops, drop_picks."""
from alembic import op
import sqlalchemy as sa

revision = "c57001"
down_revision = "c24701"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "drop_days",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("day", sa.Date(), nullable=False, unique=True),
        sa.Column("name", sa.String(80), nullable=False),
    )
    op.create_table(
        "drop_releases",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("drop_day_id", sa.Integer(), sa.ForeignKey("drop_days.id", ondelete="CASCADE"), nullable=False),
        sa.Column("key", sa.String(80), nullable=False),
        sa.Column("artist", sa.String(255), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("format", sa.String(40)),
        sa.Column("details", sa.String(255)),
        sa.UniqueConstraint("drop_day_id", "key"),
    )
    op.create_table(
        "drop_shops",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("drop_day_id", sa.Integer(), sa.ForeignKey("drop_days.id", ondelete="CASCADE"), nullable=False),
        sa.Column("store_id", sa.Integer(), sa.ForeignKey("stores.id", ondelete="CASCADE"), nullable=False),
        sa.Column("doors", sa.String(160)),
        sa.Column("expects", sa.JSON(none_as_null=True)),
        sa.UniqueConstraint("drop_day_id", "store_id"),
    )
    op.create_index("ix_drop_shops_store_id", "drop_shops", ["store_id"])
    op.create_table(
        "drop_picks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("release_id", sa.Integer(), sa.ForeignKey("drop_releases.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", "release_id"),
    )
    op.create_index("ix_drop_picks_release_id", "drop_picks", ["release_id"])


def downgrade():
    for table in ("drop_picks", "drop_shops", "drop_releases", "drop_days"):
        op.drop_table(table)

"""Holds (#52): copies a collector asked a shop to hold, and the hold reminder setting."""
from alembic import op
import sqlalchemy as sa

revision = "c52001"
down_revision = "c51001"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("user_settings") as batch:
        batch.add_column(sa.Column("notify_holds", sa.Boolean(), nullable=False, server_default="1"))
    op.create_table(
        "holds",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("listing_id", sa.Integer(), nullable=True),
        sa.Column("store_id", sa.Integer(), sa.ForeignKey("stores.id"), nullable=False),
        sa.Column("pressing_id", sa.Integer(), sa.ForeignKey("pressings.id"), nullable=False),
        sa.Column("price", sa.Numeric(8, 2), nullable=False),
        sa.Column("condition", sa.String(20), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("held_until", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("closed_at", sa.DateTime(), nullable=True),
        sa.Column("copy_id", sa.Integer(), nullable=True),
    )
    op.create_index("ix_holds_user_id", "holds", ["user_id"])


def downgrade():
    op.drop_index("ix_holds_user_id", table_name="holds")
    op.drop_table("holds")
    with op.batch_alter_table("user_settings") as batch:
        batch.drop_column("notify_holds")

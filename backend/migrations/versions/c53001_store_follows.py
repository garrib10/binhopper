"""Store profiles (#53): follows, and when a shop first had each listing (new arrivals)."""
from alembic import op
import sqlalchemy as sa

revision = "c53001"
down_revision = "c44001"
branch_labels = None
depends_on = None


def upgrade():
    # Existing listings get no first_seen_at, so they never show as "new" all at once.
    op.add_column("stock_listings", sa.Column("first_seen_at", sa.DateTime(), nullable=True))
    op.create_index("ix_stock_listings_first_seen_at", "stock_listings", ["first_seen_at"])
    op.create_table(
        "store_follows",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("store_id", sa.Integer(), sa.ForeignKey("stores.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", "store_id"),
    )
    op.create_index("ix_store_follows_store_id", "store_follows", ["store_id"])


def downgrade():
    op.drop_index("ix_store_follows_store_id", "store_follows")
    op.drop_table("store_follows")
    op.drop_index("ix_stock_listings_first_seen_at", "stock_listings")
    op.drop_column("stock_listings", "first_seen_at")

"""Alerts and notifications (#51): alert fields on wishlist items, the inbox, settings."""
from alembic import op
import sqlalchemy as sa

revision = "c51001"
down_revision = "c53001"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("wishlist_items") as batch:
        batch.add_column(sa.Column("alert_on", sa.Boolean(), nullable=False, server_default="0"))
        batch.add_column(sa.Column("alert_radius_mi", sa.Integer(), nullable=True))
    with op.batch_alter_table("user_settings") as batch:
        batch.add_column(sa.Column("notify_frequency", sa.String(10), nullable=False, server_default="instant"))
        batch.add_column(sa.Column("notify_stock", sa.Boolean(), nullable=False, server_default="1"))
        batch.add_column(sa.Column("notify_price", sa.Boolean(), nullable=False, server_default="1"))
        batch.add_column(sa.Column("notify_stores", sa.Boolean(), nullable=False, server_default="1"))
        batch.add_column(sa.Column("notifications_checked_at", sa.DateTime(), nullable=True))
    op.add_column("store_follows", sa.Column("checked_at", sa.DateTime(), nullable=True))
    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("key", sa.String(80), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("body", sa.String(500), nullable=False),
        sa.Column("link", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("deliver_at", sa.DateTime(), nullable=False),
        sa.Column("read_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("user_id", "key"),
    )
    op.create_index("ix_notifications_user_deliver", "notifications", ["user_id", "deliver_at"])
    op.create_table(
        "alert_listings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("listing_id", sa.Integer(), sa.ForeignKey("stock_listings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("first_price", sa.Numeric(8, 2), nullable=False),
        sa.Column("notified_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("user_id", "listing_id"),
    )
    op.create_index("ix_alert_listings_listing_id", "alert_listings", ["listing_id"])


def downgrade():
    op.drop_index("ix_alert_listings_listing_id", "alert_listings")
    op.drop_table("alert_listings")
    op.drop_index("ix_notifications_user_deliver", "notifications")
    op.drop_table("notifications")
    op.drop_column("store_follows", "checked_at")
    with op.batch_alter_table("user_settings") as batch:
        for name in ("notifications_checked_at", "notify_stores", "notify_price", "notify_stock", "notify_frequency"):
            batch.drop_column(name)
    with op.batch_alter_table("wishlist_items") as batch:
        batch.drop_column("alert_radius_mi")
        batch.drop_column("alert_on")

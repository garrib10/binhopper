"""Profile photo upload (#145): profile_photos, one cropped WebP per user."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision = "c45001"
down_revision = "c50001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "profile_photos",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("image", sa.LargeBinary().with_variant(mysql.MEDIUMBLOB(), "mysql"), nullable=False),
        sa.Column("content_type", sa.String(20), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("version", sa.BigInteger(), nullable=False),
    )


def downgrade():
    op.drop_table("profile_photos")

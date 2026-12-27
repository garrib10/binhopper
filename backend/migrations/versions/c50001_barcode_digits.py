"""Barcode scan (#50): pressings.barcode_digits, the barcode as digits only, filled from barcode."""
import re

from alembic import op
import sqlalchemy as sa

revision = "c50001"
down_revision = "c52001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("pressings", sa.Column("barcode_digits", sa.String(20), nullable=True))
    op.create_index("ix_pressings_barcode_digits", "pressings", ["barcode_digits"])
    bind = op.get_bind()
    if bind.dialect.name == "mysql":
        bind.execute(sa.text("UPDATE pressings SET barcode_digits = NULLIF(LEFT(REGEXP_REPLACE(barcode, '[^0-9]', ''), 20), '') "
                             "WHERE barcode IS NOT NULL"))
    else:
        rows = bind.execute(sa.text("SELECT id, barcode FROM pressings WHERE barcode IS NOT NULL")).all()
        for id_, barcode in rows:
            digits = re.sub(r"\D", "", barcode)[:20] or None
            bind.execute(sa.text("UPDATE pressings SET barcode_digits = :d WHERE id = :i"), {"d": digits, "i": id_})


def downgrade():
    op.drop_index("ix_pressings_barcode_digits", table_name="pressings")
    op.drop_column("pressings", "barcode_digits")

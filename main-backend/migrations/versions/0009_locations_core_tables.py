"""locations_core_tables

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-13 12:00:00.000000

M9 Phase 2 Migration:
- Creates core.locations recursive table with constraints and indexes.
- Creates core.location_team_assignments with partial unique index for PRIMARY team.
- Creates core.location_attachments referencing core.locations and core.file_objects.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create locations, location_team_assignments, and location_attachments tables."""
    # ── 1. Create core.locations ───────────────────────────────────────────────
    op.create_table(
        "locations",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("location_code", sa.String(40), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column(
            "location_type_id",
            sa.Uuid(),
            sa.ForeignKey("core.location_types.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "parent_location_id",
            sa.Uuid(),
            sa.ForeignKey("core.locations.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'ACTIVE'"),
        ),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("timezone", sa.String(64), nullable=True),
        sa.Column(
            "department_id",
            sa.Uuid(),
            sa.ForeignKey("core.departments.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("barcode_value", sa.String(160), nullable=True),
        sa.Column(
            "sort_order",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "archived_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.CheckConstraint(
            "parent_location_id != id",
            name="ck_locations_parent_not_self",
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')",
            name="ck_locations_status",
        ),
        schema="core",
    )

    # Unique index on lower(location_code)
    op.create_index(
        "uq_locations_location_code_lower",
        "locations",
        [sa.text("lower(location_code)")],
        unique=True,
        schema="core",
    )

    # Partial unique index on barcode_value
    op.create_index(
        "uq_locations_barcode_value",
        "locations",
        ["barcode_value"],
        unique=True,
        postgresql_where=sa.text("barcode_value IS NOT NULL"),
        schema="core",
    )

    # Filtering and hierarchy indexes
    op.create_index(
        "ix_locations_parent_location_id",
        "locations",
        ["parent_location_id"],
        schema="core",
    )
    op.create_index(
        "ix_locations_type_status",
        "locations",
        ["location_type_id", "status"],
        schema="core",
    )
    op.create_index(
        "ix_locations_status",
        "locations",
        ["status"],
        schema="core",
    )
    op.create_index(
        "ix_locations_department_id",
        "locations",
        ["department_id"],
        schema="core",
    )

    # ── 2. Create core.location_team_assignments ───────────────────────────────
    op.create_table(
        "location_team_assignments",
        sa.Column(
            "location_id",
            sa.Uuid(),
            sa.ForeignKey("core.locations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "team_id",
            sa.Uuid(),
            sa.ForeignKey("core.teams.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "responsibility_type",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'SUPPORTING'"),
        ),
        sa.PrimaryKeyConstraint(
            "location_id",
            "team_id",
            name="pk_location_team_assignments",
        ),
        sa.CheckConstraint(
            "responsibility_type IN ('PRIMARY', 'SUPPORTING')",
            name="ck_location_teams_responsibility",
        ),
        schema="core",
    )

    # Partial unique index: at most one PRIMARY team per location
    op.create_index(
        "uq_location_team_primary",
        "location_team_assignments",
        ["location_id"],
        unique=True,
        postgresql_where=sa.text("responsibility_type = 'PRIMARY'"),
        schema="core",
    )
    op.create_index(
        "ix_location_team_assignments_team_id",
        "location_team_assignments",
        ["team_id"],
        schema="core",
    )

    # ── 3. Create core.location_attachments ───────────────────────────────────
    op.create_table(
        "location_attachments",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "location_id",
            sa.Uuid(),
            sa.ForeignKey("core.locations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "file_object_id",
            sa.Uuid(),
            sa.ForeignKey("core.file_objects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "category",
            sa.String(50),
            nullable=False,
            server_default=sa.text("'DOCUMENT'"),
        ),
        sa.Column("caption", sa.Text(), nullable=True),
        sa.Column(
            "sort_order",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        schema="core",
    )

    op.create_index(
        "uq_location_attachments_loc_file",
        "location_attachments",
        ["location_id", "file_object_id"],
        unique=True,
        schema="core",
    )
    op.create_index(
        "ix_location_attachments_location_id",
        "location_attachments",
        ["location_id"],
        schema="core",
    )


def downgrade() -> None:
    """Drop location_attachments, location_team_assignments, and locations tables."""
    op.drop_table("location_attachments", schema="core")
    op.drop_table("location_team_assignments", schema="core")
    op.drop_table("locations", schema="core")


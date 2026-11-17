"""locations_and_file_storage

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-13 10:00:00.000000

M9 Phase 1 Migration:
- Creates core.location_types and seeds 7 default location types
  (Site, Plant, Area, Building, Floor, Zone, Room).
- Creates core.location_type_transitions and seeds default allowed parent-child type transitions.
- Creates sequence core.location_code_seq.
- Creates core.file_objects (metadata) and core.file_contents (PostgreSQL BYTEA binary storage).
- Seeds 15 location management permissions and maps canonical role grants to built-in roles.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DEFAULT_LOCATION_TYPES = [
    # (code, name, description, is_root_type, is_site_level, sort_order)
    ("SITE", "Site", "Physical geographic site or campus", True, True, 1),
    ("PLANT", "Plant", "Production plant or industrial facility", True, False, 2),
    ("AREA", "Area", "Operational or functional area", False, False, 3),
    ("BUILDING", "Building", "Physical building structure", False, False, 4),
    ("FLOOR", "Floor", "Floor or elevation level", False, False, 5),
    ("ZONE", "Zone", "Maintenance, safety or logical zone", False, False, 6),
    ("ROOM", "Room", "Specific room or enclosure", False, False, 7),
]

DEFAULT_TRANSITIONS = [
    # (parent_code, child_code)
    ("SITE", "PLANT"),
    ("SITE", "AREA"),
    ("SITE", "BUILDING"),
    ("PLANT", "AREA"),
    ("PLANT", "BUILDING"),
    ("AREA", "BUILDING"),
    ("AREA", "FLOOR"),
    ("AREA", "ROOM"),
    ("AREA", "ZONE"),
    ("BUILDING", "FLOOR"),
    ("BUILDING", "ROOM"),
    ("BUILDING", "ZONE"),
    ("FLOOR", "ROOM"),
    ("ZONE", "ROOM"),
]

NEW_PERMISSIONS = [
    # (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
    (
        "locations.read",
        "locations",
        "locations",
        "read",
        "View location hierarchy, details, and picker lists",
        True,
    ),
    (
        "locations.create",
        "locations",
        "locations",
        "create",
        "Create new root or child locations",
        True,
    ),
    (
        "locations.update",
        "locations",
        "locations",
        "update",
        "Edit location names, descriptions, and metadata",
        True,
    ),
    (
        "locations.move",
        "locations",
        "locations",
        "move",
        "Change parent location in hierarchy",
        True,
    ),
    (
        "locations.deactivate",
        "locations",
        "locations",
        "deactivate",
        "Deactivate a single terminal location",
        True,
    ),
    (
        "locations.deactivate_subtree",
        "locations",
        "locations",
        "deactivate_subtree",
        "Bulk deactivate a location subtree with dry-run",
        False,
    ),
    (
        "locations.reactivate",
        "locations",
        "locations",
        "reactivate",
        "Reactivate an inactive location",
        True,
    ),
    (
        "locations.archive",
        "locations",
        "locations",
        "archive",
        "Archive a location whose children are archived",
        False,
    ),
    (
        "locations.archive_subtree",
        "locations",
        "locations",
        "archive_subtree",
        "Bulk archive a location subtree with dry-run",
        False,
    ),
    (
        "locations.import",
        "locations",
        "locations",
        "import",
        "Execute CSV/XLSX bulk location import",
        False,
    ),
    (
        "locations.change_code",
        "locations",
        "locations",
        "change_code",
        "Edit an existing location code",
        False,
    ),
    (
        "locations.manage_responsibility",
        "locations",
        "responsibility",
        "manage",
        "Assign departments and teams to locations",
        True,
    ),
    (
        "locations.documents.read",
        "locations",
        "documents",
        "read",
        "View and stream location document attachments",
        True,
    ),
    (
        "locations.documents.upload",
        "locations",
        "documents",
        "upload",
        "Upload documents and drawings to a location",
        True,
    ),
    (
        "location_types.manage",
        "locations",
        "types",
        "manage",
        "Edit location types and transition matrix",
        False,
    ),
]

ROLE_PERMISSIONS_GRANTS = {
    "ADMIN": [
        "locations.read",
        "locations.create",
        "locations.update",
        "locations.move",
        "locations.deactivate",
        "locations.deactivate_subtree",
        "locations.reactivate",
        "locations.archive",
        "locations.archive_subtree",
        "locations.import",
        "locations.change_code",
        "locations.manage_responsibility",
        "locations.documents.read",
        "locations.documents.upload",
        "location_types.manage",
    ],
    "MANAGER": [
        "locations.read",
        "locations.create",
        "locations.update",
        "locations.move",
        "locations.deactivate",
        "locations.deactivate_subtree",
        "locations.reactivate",
        "locations.import",
        "locations.manage_responsibility",
        "locations.documents.read",
        "locations.documents.upload",
    ],
    "SUPERVISOR": [
        "locations.read",
        "locations.documents.read",
    ],
    "TECHNICIAN": [
        "locations.read",
        "locations.documents.read",
    ],
}


def upgrade() -> None:
    """Create location types, transitions, code sequence, and file storage tables."""
    # ── 1. Create core.location_types ──────────────────────────────────────────
    op.create_table(
        "location_types",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "is_root_type",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column(
            "is_site_level",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column(
            "sort_order",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.UniqueConstraint("code", name=op.f("uq_location_types_code")),
        schema="core",
    )

    # Seed 7 default location types
    for code, name, desc, is_root, is_site, sort_ord in DEFAULT_LOCATION_TYPES:
        op.execute(
            f"""
            INSERT INTO core.location_types (
                code, name, description, is_root_type, is_site_level, is_active, sort_order
            )
            VALUES ('{code}', '{name}', '{desc}', {is_root}, {is_site}, TRUE, {sort_ord})
            ON CONFLICT (code) DO NOTHING;
            """
        )

    # ── 2. Create core.location_type_transitions ───────────────────────────────
    op.create_table(
        "location_type_transitions",
        sa.Column(
            "parent_type_id",
            sa.Uuid(),
            sa.ForeignKey("core.location_types.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "child_type_id",
            sa.Uuid(),
            sa.ForeignKey("core.location_types.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint(
            "parent_type_id",
            "child_type_id",
            name=op.f("pk_location_type_transitions"),
        ),
        schema="core",
    )

    # Seed default transitions (allowed-rows-only)
    for parent_code, child_code in DEFAULT_TRANSITIONS:
        op.execute(
            f"""
            INSERT INTO core.location_type_transitions (parent_type_id, child_type_id)
            SELECT p.id, c.id
            FROM core.location_types p, core.location_types c
            WHERE p.code = '{parent_code}' AND c.code = '{child_code}'
            ON CONFLICT (parent_type_id, child_type_id) DO NOTHING;
            """
        )

    # ── 3. Create sequence core.location_code_seq ─────────────────────────────
    op.execute("CREATE SEQUENCE IF NOT EXISTS core.location_code_seq START WITH 1;")

    # ── 4. Create core.file_objects ───────────────────────────────────────────
    op.create_table(
        "file_objects",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("file_name", sa.String(255), nullable=False),
        sa.Column("content_type", sa.String(100), nullable=False),
        sa.Column("file_size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("checksum_sha256", sa.String(64), nullable=False),
        sa.Column(
            "uploaded_by_user_id",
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
        schema="core",
    )

    # ── 5. Create core.file_contents (PostgreSQL BYTEA) ───────────────────────
    op.create_table(
        "file_contents",
        sa.Column(
            "file_object_id",
            sa.Uuid(),
            sa.ForeignKey("core.file_objects.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("binary_data", sa.LargeBinary(), nullable=False),
        schema="core",
    )

    # ── 6. Seed 15 Permissions in core.permissions ────────────────────────────
    for code, mod, res, act, desc, assignable in NEW_PERMISSIONS:
        op.execute(
            f"""
            INSERT INTO core.permissions (
                code, module_code, resource_code, action_code, description,
                assignable_to_custom_roles
            )
            VALUES ('{code}', '{mod}', '{res}', '{act}', '{desc}', {assignable})
            ON CONFLICT (code) DO NOTHING;
            """
        )

    # ── 7. Map Role Grants ───────────────────────────────────────────────────
    for role_code, perm_codes in ROLE_PERMISSIONS_GRANTS.items():
        for perm_code in perm_codes:
            op.execute(
                f"""
                INSERT INTO core.role_permissions (role_id, permission_id)
                SELECT r.id, p.id
                FROM core.roles r, core.permissions p
                WHERE r.code = '{role_code}' AND p.code = '{perm_code}'
                ON CONFLICT (role_id, permission_id) DO NOTHING;
                """
            )


def downgrade() -> None:
    """Revert location types, transitions, file storage tables, and permissions."""
    # 1. Remove permission grants and permissions
    perm_codes_str = ", ".join(f"'{p[0]}'" for p in NEW_PERMISSIONS)
    op.execute(
        f"""
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code IN ({perm_codes_str})
        );
        """
    )
    op.execute(f"DELETE FROM core.permissions WHERE code IN ({perm_codes_str});")

    # 2. Drop file tables
    op.drop_table("file_contents", schema="core")
    op.drop_table("file_objects", schema="core")

    # 3. Drop sequence
    op.execute("DROP SEQUENCE IF EXISTS core.location_code_seq;")

    # 4. Drop transitions and types
    op.drop_table("location_type_transitions", schema="core")
    op.drop_table("location_types", schema="core")


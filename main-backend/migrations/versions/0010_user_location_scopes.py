"""user_location_scopes

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-13 15:00:00.000000

M9 Stage 3A Migration:
- Creates core.user_location_scopes table with composite PK (user_id, location_id).
- Adds indexes on user_id and location_id.
- Seeds permission locations.manage_scopes (assignable_to_custom_roles=FALSE).
- Grants locations.manage_scopes exclusively to canonical ADMIN system role.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create user_location_scopes table and seed locations.manage_scopes permission."""
    # ── 1. Create core.user_location_scopes ────────────────────────────────────
    op.create_table(
        "user_location_scopes",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "location_id",
            sa.Uuid(),
            sa.ForeignKey("core.locations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.PrimaryKeyConstraint(
            "user_id",
            "location_id",
            name="pk_user_location_scopes",
        ),
        schema="core",
    )

    op.create_index(
        "ix_user_location_scopes_user",
        "user_location_scopes",
        ["user_id"],
        schema="core",
    )
    op.create_index(
        "ix_user_location_scopes_location",
        "user_location_scopes",
        ["location_id"],
        schema="core",
    )

    # ── 2. Add locations.manage_scopes permission ─────────────────────────────
    op.execute(
        """
        INSERT INTO core.permissions (
            code, module_code, resource_code, action_code, description,
            assignable_to_custom_roles
        )
        VALUES (
            'locations.manage_scopes',
            'LOCATIONS',
            'location_scopes',
            'manage',
            'Manage user location access scopes.',
            FALSE
        )
        ON CONFLICT (code) DO NOTHING;
        """
    )

    # ── 3. Grant exclusively to ADMIN role ────────────────────────────────────
    op.execute(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r, core.permissions p
        WHERE r.code = 'ADMIN' AND p.code = 'locations.manage_scopes'
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )


def downgrade() -> None:
    """Revert user_location_scopes table, indexes, and permission grant."""
    # 1. Remove permission grant and permission
    op.execute(
        """
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code = 'locations.manage_scopes'
        );
        """
    )
    op.execute("DELETE FROM core.permissions WHERE code = 'locations.manage_scopes';")

    # 2. Drop user_location_scopes table (indexes dropped automatically)
    op.drop_table("user_location_scopes", schema="core")


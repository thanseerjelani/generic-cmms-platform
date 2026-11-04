"""custom_roles_and_organization_scoping

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-02 14:00:00.000000

Schema changes:
- Adds organization_id column to core.roles (FK to core.organizations.id ON DELETE CASCADE).
- Preserves existing system roles with organization_id = NULL.
- Drops the global unique constraint uq_roles_code.
- Adds partial unique index uq_roles_system_code on core.roles (code) WHERE organization_id IS NULL.
- Adds partial unique index uq_roles_org_code on core.roles (organization_id, code) WHERE organization_id IS NOT NULL.
- Adds partial unique index uq_roles_org_name_lower on core.roles (organization_id, lower(name)) WHERE organization_id IS NOT NULL.
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply custom role organization scoping and update uniqueness constraints."""
    # 1. Add organization_id column to core.roles
    op.add_column(
        "roles",
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        schema="core",
    )
    op.create_foreign_key(
        "fk_roles_organization_id_organizations",
        "roles",
        "organizations",
        ["organization_id"],
        ["id"],
        source_schema="core",
        referent_schema="core",
        ondelete="CASCADE",
    )

    # 2. Drop global unique constraint on role code
    op.drop_constraint("uq_roles_code", "roles", schema="core", type_="unique")

    # 3. Create partial unique index for global system roles (organization_id IS NULL)
    op.create_index(
        "uq_roles_system_code",
        "roles",
        ["code"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("organization_id IS NULL"),
    )

    # 4. Create partial unique index for custom role codes within organization
    op.create_index(
        "uq_roles_org_code",
        "roles",
        ["organization_id", "code"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("organization_id IS NOT NULL"),
    )

    # 5. Create partial unique index for custom role names within organization (case-insensitive)
    op.execute("""
        CREATE UNIQUE INDEX uq_roles_org_name_lower
        ON core.roles (organization_id, lower(name))
        WHERE organization_id IS NOT NULL;
    """)


def downgrade() -> None:
    """Revert custom role organization scoping and restore global code uniqueness."""
    # 1. Drop partial indexes
    op.execute("DROP INDEX IF EXISTS core.uq_roles_org_name_lower;")
    op.drop_index("uq_roles_org_code", table_name="roles", schema="core")
    op.drop_index("uq_roles_system_code", table_name="roles", schema="core")

    # 2. Re-create global unique constraint on role code
    op.create_unique_constraint(
        "uq_roles_code",
        "roles",
        ["code"],
        schema="core",
    )

    # 3. Drop foreign key and column
    op.drop_constraint(
        "fk_roles_organization_id_organizations",
        "roles",
        schema="core",
        type_="foreignkey",
    )
    op.drop_column("roles", "organization_id", schema="core")

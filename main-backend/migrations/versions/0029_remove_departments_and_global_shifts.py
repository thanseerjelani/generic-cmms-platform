"""remove_departments_and_global_shifts

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-03 15:00:00.000000

Remove the departments module and all department_id foreign keys across
users, teams, shifts, locations, and assets, making shifts global to the
organization. Also revokes deprecated department permissions.
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0029"
down_revision: str | Sequence[str] | None = "0028"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Drop department_id columns/indexes, drop core.departments, and clean permissions."""
    op.execute("""
        DROP INDEX IF EXISTS core.ix_locations_department_id;
        DROP INDEX IF EXISTS core.ix_assets_department_id;

        ALTER TABLE core.users DROP COLUMN IF EXISTS department_id CASCADE;
        ALTER TABLE core.teams DROP COLUMN IF EXISTS department_id CASCADE;
        ALTER TABLE core.shifts DROP COLUMN IF EXISTS department_id CASCADE;
        ALTER TABLE core.locations DROP COLUMN IF EXISTS department_id CASCADE;
        ALTER TABLE core.assets DROP COLUMN IF EXISTS department_id CASCADE;

        DROP TABLE IF EXISTS core.departments CASCADE;

        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code IN ('departments.read', 'departments.manage')
        );
        DELETE FROM core.permissions WHERE code IN ('departments.read', 'departments.manage');
    """)


def downgrade() -> None:
    """Recreate core.departments and department_id columns."""
    op.execute("""
        CREATE TABLE IF NOT EXISTS core.departments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,
            department_code VARCHAR(40) NOT NULL,
            name VARCHAR(120) NOT NULL,
            description TEXT,
            default_location_id UUID REFERENCES core.locations(id) ON DELETE SET NULL,
            address TEXT,
            status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT departments_org_code_uq UNIQUE (organization_id, department_code),
            CONSTRAINT departments_org_name_uq UNIQUE (organization_id, name)
        );

        ALTER TABLE core.users
            ADD COLUMN IF NOT EXISTS department_id UUID
                REFERENCES core.departments(id) ON DELETE SET NULL;
        ALTER TABLE core.teams
            ADD COLUMN IF NOT EXISTS department_id UUID
                REFERENCES core.departments(id) ON DELETE SET NULL;
        ALTER TABLE core.shifts
            ADD COLUMN IF NOT EXISTS department_id UUID
                REFERENCES core.departments(id) ON DELETE SET NULL;
        ALTER TABLE core.locations
            ADD COLUMN IF NOT EXISTS department_id UUID
                REFERENCES core.departments(id) ON DELETE SET NULL;
        ALTER TABLE core.assets
            ADD COLUMN IF NOT EXISTS department_id UUID
                REFERENCES core.departments(id) ON DELETE SET NULL;

        CREATE INDEX IF NOT EXISTS ix_locations_department_id ON core.locations(department_id);
        CREATE INDEX IF NOT EXISTS ix_assets_department_id ON core.assets(department_id);
    """)

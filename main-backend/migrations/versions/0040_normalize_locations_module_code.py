"""normalize_locations_module_code

Revision ID: 0040
Revises: 0039
Create Date: 2026-12-10 10:30:00.000000

Merge duplicate Locations rows in the Roles matrix by normalizing
permissions.module_code from 'LOCATIONS' to 'locations' (seeded
incorrectly in 0010 for locations.manage_scopes).
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0040"
down_revision: str | Sequence[str] | None = "0039"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Normalize uppercase LOCATIONS module_code to lowercase locations."""
    op.execute(
        """
        UPDATE core.permissions
        SET module_code = 'locations'
        WHERE module_code = 'LOCATIONS';
        """
    )


def downgrade() -> None:
    """Restore LOCATIONS casing only for manage_scopes (as originally seeded)."""
    op.execute(
        """
        UPDATE core.permissions
        SET module_code = 'LOCATIONS'
        WHERE code = 'locations.manage_scopes'
          AND module_code = 'locations';
        """
    )

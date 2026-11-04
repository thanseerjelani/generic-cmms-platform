"""rename_operator_technician_to_technician

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-04 15:00:00.000000

System-wide role identity rename:
- Renames the built-in system role code from 'OPERATOR_TECHNICIAN' to 'TECHNICIAN'.
- Updates display name from 'Operator/Technician' to 'Technician'.
- Preserves the role UUID, foreign keys, user assignments, permission grants, and scope.
- Enforces strict collision and safety checks before mutating records.
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Rename built-in system role OPERATOR_TECHNICIAN -> TECHNICIAN with safety checks."""
    bind = op.get_bind()

    # 1. Check for custom role code conflict
    custom_conflict = bind.execute(
        sa.text("SELECT id, organization_id FROM core.roles WHERE code = 'TECHNICIAN' AND is_system = FALSE")
    ).fetchone()
    if custom_conflict:
        raise RuntimeError(
            f"Cannot rename OPERATOR_TECHNICIAN to TECHNICIAN: A custom role with code 'TECHNICIAN' already exists "
            f"(id={custom_conflict[0]}, organization_id={custom_conflict[1]})."
        )

    # 2. Inspect old and new role records
    old_role = bind.execute(
        sa.text("SELECT id, is_system, name FROM core.roles WHERE code = 'OPERATOR_TECHNICIAN'")
    ).fetchone()

    new_role = bind.execute(
        sa.text("SELECT id, is_system, name FROM core.roles WHERE code = 'TECHNICIAN'")
    ).fetchone()

    # Collision check: both exist
    if old_role and new_role:
        raise RuntimeError(
            f"Database collision: Both 'OPERATOR_TECHNICIAN' (id={old_role[0]}) and 'TECHNICIAN' (id={new_role[0]}) "
            "exist in core.roles. Manual resolution required; automatic merge or deletion is forbidden."
        )

    # Inconsistent check: neither exists
    if not old_role and not new_role:
        raise RuntimeError(
            "Inconsistent database state: Neither 'OPERATOR_TECHNICIAN' nor 'TECHNICIAN' exists in core.roles. "
            "Built-in role catalogue is incomplete."
        )

    # Idempotent check: old is absent, new already exists as a system role
    if not old_role and new_role:
        if not new_role.is_system:
            raise RuntimeError(
                f"Existing role 'TECHNICIAN' (id={new_role[0]}) is not a system role (is_system=False). "
                "Cannot proceed with migration."
            )
        # Already upgraded safely
        return

    # Old role exists: must be a system role
    if not old_role.is_system:
        raise RuntimeError(
            f"Role 'OPERATOR_TECHNICIAN' (id={old_role[0]}) is not a system role (is_system=False). "
            "Only the built-in system role may be renamed."
        )

    # 3. Perform in-place rename preserving UUID primary key, relationships, and permissions
    bind.execute(
        sa.text("""
            UPDATE core.roles
            SET code = 'TECHNICIAN',
                name = 'Technician',
                description = 'Performs assigned operational and maintenance work.',
                updated_at = now()
            WHERE id = :role_id AND code = 'OPERATOR_TECHNICIAN' AND is_system = TRUE;
        """),
        {"role_id": old_role[0]},
    )


def downgrade() -> None:
    """Revert built-in system role TECHNICIAN -> OPERATOR_TECHNICIAN with safety checks."""
    bind = op.get_bind()

    # 1. Check for custom role code conflict
    custom_conflict = bind.execute(
        sa.text("SELECT id, organization_id FROM core.roles WHERE code = 'OPERATOR_TECHNICIAN' AND is_system = FALSE")
    ).fetchone()
    if custom_conflict:
        raise RuntimeError(
            f"Cannot revert TECHNICIAN to OPERATOR_TECHNICIAN: A custom role with code 'OPERATOR_TECHNICIAN' already exists "
            f"(id={custom_conflict[0]}, organization_id={custom_conflict[1]})."
        )

    # 2. Inspect old and new role records
    current_tech = bind.execute(
        sa.text("SELECT id, is_system, name FROM core.roles WHERE code = 'TECHNICIAN'")
    ).fetchone()

    old_role = bind.execute(
        sa.text("SELECT id, is_system, name FROM core.roles WHERE code = 'OPERATOR_TECHNICIAN'")
    ).fetchone()

    # Collision check: both exist
    if current_tech and old_role:
        raise RuntimeError(
            f"Database collision: Both 'TECHNICIAN' (id={current_tech[0]}) and 'OPERATOR_TECHNICIAN' (id={old_role[0]}) "
            "exist in core.roles. Downgrade cannot safely proceed."
        )

    # Inconsistent check: neither exists
    if not current_tech and not old_role:
        raise RuntimeError(
            "Inconsistent database state: Neither 'TECHNICIAN' nor 'OPERATOR_TECHNICIAN' exists in core.roles."
        )

    # Idempotent check: already at old role
    if not current_tech and old_role:
        if not old_role.is_system:
            raise RuntimeError(
                f"Role 'OPERATOR_TECHNICIAN' (id={old_role[0]}) is not a system role (is_system=False)."
            )
        return

    # Current role must be a system role
    if not current_tech.is_system:
        raise RuntimeError(
            f"Role 'TECHNICIAN' (id={current_tech[0]}) is not a system role (is_system=False). Cannot revert."
        )

    # 3. Perform in-place revert preserving UUID primary key, relationships, and permissions
    bind.execute(
        sa.text("""
            UPDATE core.roles
            SET code = 'OPERATOR_TECHNICIAN',
                name = 'Operator/Technician',
                description = 'Performs assigned operational and maintenance work.',
                updated_at = now()
            WHERE id = :role_id AND code = 'TECHNICIAN' AND is_system = TRUE;
        """),
        {"role_id": current_tech[0]},
    )


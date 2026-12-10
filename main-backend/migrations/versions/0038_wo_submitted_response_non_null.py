"""Add submitted_requires_typed_value CheckConstraint on work_order_checkpoint_responses."""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0038"
down_revision: str | None = "0037"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Ensure SUBMITTED checkpoint responses cannot have all typed values NULL."""
    op.create_check_constraint(
        "submitted_requires_typed_value",
        "work_order_checkpoint_responses",
        "status <> 'SUBMITTED' OR ("
        "boolean_value IS NOT NULL OR numeric_value IS NOT NULL OR text_value IS NOT NULL"
        ")",
        schema="core",
    )


def downgrade() -> None:
    """Drop submitted_requires_typed_value CheckConstraint."""
    op.drop_constraint(
        "submitted_requires_typed_value",
        "work_order_checkpoint_responses",
        type_="check",
        schema="core",
    )

"""allow_per_cycle_open_occurrences

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-14 11:10:00.000000

Replaces the single-open-occurrence-per-rule partial unique index on
``pm.occurrence_checkpoint_rules`` with a per-due-cycle partial unique index
``(pm_schedule_id, schedule_checkpoint_rule_id, rule_due_at) WHERE is_open = TRUE``.
This allows daily/recurring occurrences for subsequent cycles to be generated
even while an earlier cycle's occurrence / Work Order remains open or overdue.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_index(
        "uq_occ_cp_rules_single_open_per_rule",
        table_name="occurrence_checkpoint_rules",
        schema="pm",
    )
    op.create_index(
        "uq_occ_cp_rules_open_per_rule_cycle",
        "occurrence_checkpoint_rules",
        ["pm_schedule_id", "schedule_checkpoint_rule_id", "rule_due_at"],
        unique=True,
        schema="pm",
        postgresql_where=sa.text("is_open = TRUE"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_occ_cp_rules_open_per_rule_cycle",
        table_name="occurrence_checkpoint_rules",
        schema="pm",
    )
    op.create_index(
        "uq_occ_cp_rules_single_open_per_rule",
        "occurrence_checkpoint_rules",
        ["pm_schedule_id", "schedule_checkpoint_rule_id"],
        unique=True,
        schema="pm",
        postgresql_where=sa.text("is_open = TRUE"),
    )

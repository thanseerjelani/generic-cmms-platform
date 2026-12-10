"""pm_batch_common_checkpoint_rules

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-08 16:20:00.000000

Phase 2 Closeout Additive PM Migration:
- Adds ``pm.assignment_batch_checkpoint_rules`` as the single authoritative
  batch-level source of truth for selected checkpoints and their common
  Time Based frequencies across all assets in an Assignment Batch.
- Preserves ``pm.pm_schedules`` and ``pm.schedule_checkpoint_rules`` as
  independent asset-level instantiated copies for Phase 3 due evaluation,
  occurrences, Work Orders, and maintenance history.
- Preserves applied PM migration ``0001`` completely untouched.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create ``pm.assignment_batch_checkpoint_rules``."""
    op.create_table(
        "assignment_batch_checkpoint_rules",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "assignment_batch_id",
            sa.Uuid(),
            sa.ForeignKey("pm.assignment_batches.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_version_id", sa.Uuid(), nullable=False),
        sa.Column("template_group_id", sa.Uuid(), nullable=False),
        sa.Column("template_checkpoint_id", sa.Uuid(), nullable=False),
        sa.Column("checkpoint_code_snapshot", sa.String(length=80), nullable=False),
        sa.Column("group_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("prompt_snapshot", sa.Text(), nullable=False),
        sa.Column("response_type_snapshot", sa.String(length=20), nullable=False),
        sa.Column(
            "is_required_snapshot",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column("instructions_snapshot", sa.Text(), nullable=True),
        sa.Column("unit_snapshot", sa.String(length=40), nullable=True),
        sa.Column("expected_value_snapshot", sa.String(length=120), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False),
        sa.Column(
            "frequency_type",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'TIME_BASED'"),
        ),
        sa.Column("interval_value", sa.Integer(), nullable=False),
        sa.Column("interval_unit", sa.String(length=16), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=False),
        sa.Column("updated_by_user_id", sa.Uuid(), nullable=False),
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
        sa.CheckConstraint(
            "btrim(checkpoint_code_snapshot) <> ''",
            name="ck_assignment_batch_cp_rules_cp_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(group_name_snapshot) <> ''",
            name="ck_assignment_batch_cp_rules_group_name_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(prompt_snapshot) <> ''",
            name="ck_assignment_batch_cp_rules_prompt_not_empty",
        ),
        sa.CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="ck_assignment_batch_cp_rules_response_type_valid",
        ),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_assignment_batch_cp_rules_display_order_positive",
        ),
        sa.CheckConstraint(
            "frequency_type = 'TIME_BASED'",
            name="ck_assignment_batch_cp_rules_frequency_type_time_based_only",
        ),
        sa.CheckConstraint(
            "interval_value >= 1 AND interval_value <= 9999",
            name="ck_assignment_batch_cp_rules_interval_value_range",
        ),
        sa.CheckConstraint(
            "interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')",
            name="ck_assignment_batch_cp_rules_interval_unit_valid",
        ),
        sa.UniqueConstraint(
            "assignment_batch_id",
            "template_checkpoint_id",
            name="uq_assignment_batch_cp_rules_batch_cp",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batch_cp_rules_batch_order",
        "assignment_batch_checkpoint_rules",
        ["assignment_batch_id", "display_order"],
        schema="pm",
    )


def downgrade() -> None:
    """Drop ``pm.assignment_batch_checkpoint_rules`` only."""
    op.drop_index(
        "ix_assignment_batch_cp_rules_batch_order",
        table_name="assignment_batch_checkpoint_rules",
        schema="pm",
    )
    op.drop_table("assignment_batch_checkpoint_rules", schema="pm")

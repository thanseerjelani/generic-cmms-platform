"""pm_multi_checklist_sources_and_rule_provenance

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-10 10:00:00.000000

PM Assignment Rework Migration (Multi-Checklist Sources & Rule Provenance):
- Creates ``pm.assignment_batch_checklist_sources`` so one Assignment Batch can
  reference multiple published Checklists / template versions while preserving
  primary header columns on ``pm.assignment_batches`` for single-source compatibility.
- Adds per-rule source provenance columns (``checklist_template_id``,
  ``checklist_template_code_snapshot``, ``checklist_template_name_snapshot``,
  ``checklist_version_number_snapshot``) to ``pm.assignment_batch_checkpoint_rules``
  and ``pm.schedule_checkpoint_rules``.
- Backfills existing single-source batches and checkpoint rules losslessly.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "assignment_batch_checklist_sources",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("assignment_batch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("checklist_template_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("checklist_template_version_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("checklist_template_code_snapshot", sa.String(length=32), nullable=False),
        sa.Column("checklist_template_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("checklist_version_number_snapshot", sa.Integer(), nullable=False),
        sa.Column("display_order", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "checklist_version_number_snapshot >= 1",
            name="ck_pm_batch_checklist_sources_version_pos",
        ),
        sa.ForeignKeyConstraint(
            ["assignment_batch_id"],
            ["pm.assignment_batches.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "assignment_batch_id",
            "checklist_template_version_id",
            name="uq_pm_batch_checklist_sources_batch_ver",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_pm_batch_checklist_sources_batch",
        "assignment_batch_checklist_sources",
        ["assignment_batch_id"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_batch_checklist_sources_org_template",
        "assignment_batch_checklist_sources",
        ["organization_id", "checklist_template_id"],
        schema="pm",
    )

    # Add source provenance columns to assignment_batch_checkpoint_rules & schedule_checkpoint_rules
    for table_name in ("assignment_batch_checkpoint_rules", "schedule_checkpoint_rules"):
        op.add_column(
            table_name,
            sa.Column("checklist_template_id", postgresql.UUID(as_uuid=True), nullable=True),
            schema="pm",
        )
        op.add_column(
            table_name,
            sa.Column("checklist_template_code_snapshot", sa.String(length=32), nullable=True),
            schema="pm",
        )
        op.add_column(
            table_name,
            sa.Column("checklist_template_name_snapshot", sa.String(length=160), nullable=True),
            schema="pm",
        )
        op.add_column(
            table_name,
            sa.Column("checklist_version_number_snapshot", sa.Integer(), nullable=True),
            schema="pm",
        )

    # Backfill assignment_batch_checklist_sources from existing assignment_batches
    op.execute(
        """
        INSERT INTO pm.assignment_batch_checklist_sources (
            id,
            assignment_batch_id,
            organization_id,
            checklist_template_id,
            checklist_template_version_id,
            checklist_template_code_snapshot,
            checklist_template_name_snapshot,
            checklist_version_number_snapshot,
            display_order,
            created_at
        )
        SELECT
            gen_random_uuid(),
            b.id,
            b.organization_id,
            b.checklist_template_id,
            b.checklist_template_version_id,
            b.checklist_template_code_snapshot,
            b.checklist_template_name_snapshot,
            b.checklist_version_number_snapshot,
            1,
            b.created_at
        FROM pm.assignment_batches b
        ON CONFLICT (assignment_batch_id, checklist_template_version_id) DO NOTHING
        """
    )

    # Backfill assignment_batch_checkpoint_rules from parent assignment_batches
    op.execute(
        """
        UPDATE pm.assignment_batch_checkpoint_rules r
        SET
            checklist_template_id = b.checklist_template_id,
            checklist_template_code_snapshot = b.checklist_template_code_snapshot,
            checklist_template_name_snapshot = b.checklist_template_name_snapshot,
            checklist_version_number_snapshot = b.checklist_version_number_snapshot
        FROM pm.assignment_batches b
        WHERE r.assignment_batch_id = b.id
          AND r.checklist_template_id IS NULL
        """
    )

    # Backfill schedule_checkpoint_rules from parent pm_schedules
    op.execute(
        """
        UPDATE pm.schedule_checkpoint_rules r
        SET
            checklist_template_id = s.checklist_template_id,
            checklist_template_code_snapshot = s.checklist_template_code_snapshot,
            checklist_template_name_snapshot = s.checklist_template_name_snapshot,
            checklist_version_number_snapshot = s.checklist_version_number_snapshot
        FROM pm.pm_schedules s
        WHERE r.pm_schedule_id = s.id
          AND r.checklist_template_id IS NULL
        """
    )

    for table_name in ("assignment_batch_checkpoint_rules", "schedule_checkpoint_rules"):
        op.alter_column(table_name, "checklist_template_id", nullable=False, schema="pm")
        op.alter_column(
            table_name, "checklist_template_code_snapshot", nullable=False, schema="pm"
        )
        op.alter_column(
            table_name, "checklist_template_name_snapshot", nullable=False, schema="pm"
        )
        op.alter_column(
            table_name, "checklist_version_number_snapshot", nullable=False, schema="pm"
        )

    op.create_index(
        "ix_pm_batch_cp_rules_template",
        "assignment_batch_checkpoint_rules",
        ["organization_id", "checklist_template_id"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_sched_cp_rules_template",
        "schedule_checkpoint_rules",
        ["organization_id", "checklist_template_id"],
        schema="pm",
    )


def downgrade() -> None:
    op.drop_index(
        "ix_pm_sched_cp_rules_template",
        table_name="schedule_checkpoint_rules",
        schema="pm",
    )
    op.drop_index(
        "ix_pm_batch_cp_rules_template",
        table_name="assignment_batch_checkpoint_rules",
        schema="pm",
    )

    for table_name in ("schedule_checkpoint_rules", "assignment_batch_checkpoint_rules"):
        op.drop_column(table_name, "checklist_version_number_snapshot", schema="pm")
        op.drop_column(table_name, "checklist_template_name_snapshot", schema="pm")
        op.drop_column(table_name, "checklist_template_code_snapshot", schema="pm")
        op.drop_column(table_name, "checklist_template_id", schema="pm")

    op.drop_index(
        "ix_pm_batch_checklist_sources_org_template",
        table_name="assignment_batch_checklist_sources",
        schema="pm",
    )
    op.drop_index(
        "ix_pm_batch_checklist_sources_batch",
        table_name="assignment_batch_checklist_sources",
        schema="pm",
    )
    op.drop_table("assignment_batch_checklist_sources", schema="pm")

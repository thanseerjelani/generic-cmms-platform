"""pm_assignment_batches_and_schedules

Revision ID: 0001
Revises:
Create Date: 2026-12-08 16:00:00.000000

Initial PM Scheduler migration (Phase 2 — schema ``pm`` ONLY):
- Creates schema ``pm`` safely (``CREATE SCHEMA IF NOT EXISTS pm``).
- Creates sequences ``pm.assignment_batch_code_seq`` (PMB-000001) and
  ``pm.schedule_code_seq`` (PMS-000001).
- Creates 4 PM-owned tables:
  1. ``pm.assignment_batches``
  2. ``pm.assignment_batch_assets``
  3. ``pm.pm_schedules``
  4. ``pm.schedule_checkpoint_rules``
- Zero cross-service foreign keys to ``core``, ``inventory``, or ``notifications``.
- Strictly enforces assignee cardinality (Technician OR Team), Time Based
  frequency only (DAY/WEEK/MONTH/YEAR, 1..9999), 1 schedule per asset per batch,
  and unique checkpoint rules per schedule.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create schema ``pm``, code sequences, and Phase 2 assignment/schedule tables."""
    op.execute(sa.text("CREATE SCHEMA IF NOT EXISTS pm;"))

    op.execute(
        sa.text(
            "CREATE SEQUENCE IF NOT EXISTS pm.assignment_batch_code_seq "
            "START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;"
        )
    )
    op.execute(
        sa.text(
            "CREATE SEQUENCE IF NOT EXISTS pm.schedule_code_seq "
            "START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;"
        )
    )

    # ── 1. pm.assignment_batches ──────────────────────────────────────────────
    op.create_table(
        "assignment_batches",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("batch_code", sa.String(length=32), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("checklist_template_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_version_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_code_snapshot", sa.String(length=32), nullable=False),
        sa.Column("checklist_template_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("checklist_version_number_snapshot", sa.Integer(), nullable=False),
        sa.Column("assignee_type", sa.String(length=20), nullable=False),
        sa.Column("assignee_user_id", sa.Uuid(), nullable=True),
        sa.Column("assignee_team_id", sa.Uuid(), nullable=True),
        sa.Column("assignee_name_snapshot", sa.String(length=160), nullable=True),
        sa.Column("effective_start_date", sa.Date(), nullable=False),
        sa.Column(
            "status",
            sa.String(length=24),
            nullable=False,
            server_default=sa.text("'DRAFT'"),
        ),
        sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("activated_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("paused_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paused_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_by_user_id", sa.Uuid(), nullable=True),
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
            "btrim(batch_code) <> ''",
            name="ck_assignment_batches_batch_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(name) <> ''",
            name="ck_assignment_batches_name_not_empty",
        ),
        sa.CheckConstraint(
            "checklist_version_number_snapshot >= 1",
            name="ck_assignment_batches_version_number_positive",
        ),
        sa.CheckConstraint(
            "assignee_type IN ('TECHNICIAN', 'TEAM')",
            name="ck_assignment_batches_assignee_type_valid",
        ),
        sa.CheckConstraint(
            "(assignee_type = 'TECHNICIAN' AND assignee_user_id IS NOT NULL "
            "AND assignee_team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND assignee_team_id IS NOT NULL "
            "AND assignee_user_id IS NULL)",
            name="ck_assignment_batches_assignee_cardinality_valid",
        ),
        sa.CheckConstraint(
            "status IN ('DRAFT', 'ACTIVE', 'PARTIALLY_ACTIVE', 'PAUSED', 'ARCHIVED')",
            name="ck_assignment_batches_status_valid",
        ),
        sa.UniqueConstraint("batch_code", name="uq_assignment_batches_code"),
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batches_org_status",
        "assignment_batches",
        ["organization_id", "status"],
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batches_org_assignee_user",
        "assignment_batches",
        ["organization_id", "assignee_type", "assignee_user_id"],
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batches_org_assignee_team",
        "assignment_batches",
        ["organization_id", "assignee_type", "assignee_team_id"],
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batches_template_ver",
        "assignment_batches",
        ["checklist_template_version_id"],
        schema="pm",
    )

    # ── 2. pm.pm_schedules ────────────────────────────────────────────────────
    op.create_table(
        "pm_schedules",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("schedule_code", sa.String(length=32), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column(
            "assignment_batch_id",
            sa.Uuid(),
            sa.ForeignKey("pm.assignment_batches.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("asset_code_snapshot", sa.String(length=40), nullable=True),
        sa.Column("asset_name_snapshot", sa.String(length=180), nullable=True),
        sa.Column("checklist_template_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_version_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_code_snapshot", sa.String(length=32), nullable=False),
        sa.Column("checklist_template_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("checklist_version_number_snapshot", sa.Integer(), nullable=False),
        sa.Column("assignee_type", sa.String(length=20), nullable=False),
        sa.Column("assignee_user_id", sa.Uuid(), nullable=True),
        sa.Column("assignee_team_id", sa.Uuid(), nullable=True),
        sa.Column("assignee_name_snapshot", sa.String(length=160), nullable=True),
        sa.Column("effective_start_date", sa.Date(), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column(
            "timezone_source",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'ORGANIZATION_FALLBACK'"),
        ),
        sa.Column(
            "status",
            sa.String(length=24),
            nullable=False,
            server_default=sa.text("'DRAFT'"),
        ),
        sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paused_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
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
            "btrim(schedule_code) <> ''",
            name="ck_pm_schedules_schedule_code_not_empty",
        ),
        sa.CheckConstraint(
            "checklist_version_number_snapshot >= 1",
            name="ck_pm_schedules_version_number_positive",
        ),
        sa.CheckConstraint(
            "assignee_type IN ('TECHNICIAN', 'TEAM')",
            name="ck_pm_schedules_assignee_type_valid",
        ),
        sa.CheckConstraint(
            "(assignee_type = 'TECHNICIAN' AND assignee_user_id IS NOT NULL "
            "AND assignee_team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND assignee_team_id IS NOT NULL "
            "AND assignee_user_id IS NULL)",
            name="ck_pm_schedules_assignee_cardinality_valid",
        ),
        sa.CheckConstraint(
            "btrim(timezone) <> ''",
            name="ck_pm_schedules_timezone_not_empty",
        ),
        sa.CheckConstraint(
            "timezone_source IN ('ASSET_LOCATION', 'ANCESTOR_LOCATION', 'ORGANIZATION_FALLBACK')",
            name="ck_pm_schedules_timezone_source_valid",
        ),
        sa.CheckConstraint(
            "status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED', 'REJECTED')",
            name="ck_pm_schedules_status_valid",
        ),
        sa.UniqueConstraint("schedule_code", name="uq_pm_schedules_code"),
        sa.UniqueConstraint(
            "assignment_batch_id",
            "asset_id",
            name="uq_pm_schedules_batch_asset",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_pm_schedules_org_status",
        "pm_schedules",
        ["organization_id", "status"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_schedules_org_asset",
        "pm_schedules",
        ["organization_id", "asset_id"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_schedules_batch_id",
        "pm_schedules",
        ["assignment_batch_id"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_schedules_org_assignee_user",
        "pm_schedules",
        ["organization_id", "assignee_type", "assignee_user_id"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_schedules_org_assignee_team",
        "pm_schedules",
        ["organization_id", "assignee_type", "assignee_team_id"],
        schema="pm",
    )

    # ── 3. pm.assignment_batch_assets ─────────────────────────────────────────
    op.create_table(
        "assignment_batch_assets",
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
        sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("asset_code_snapshot", sa.String(length=40), nullable=True),
        sa.Column("asset_name_snapshot", sa.String(length=180), nullable=True),
        sa.Column(
            "validation_status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PENDING'"),
        ),
        sa.Column(
            "activation_status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PENDING'"),
        ),
        sa.Column("validation_error", sa.Text(), nullable=True),
        sa.Column(
            "pm_schedule_id",
            sa.Uuid(),
            sa.ForeignKey(
                "pm.pm_schedules.id",
                name="fk_assignment_batch_assets_pm_schedule",
                ondelete="SET NULL",
            ),
            nullable=True,
        ),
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
            "validation_status IN ('PENDING', 'VALID', 'INVALID')",
            name="ck_assignment_batch_assets_validation_status_valid",
        ),
        sa.CheckConstraint(
            "activation_status IN ('PENDING', 'ACTIVE', 'REJECTED', 'PAUSED', 'ARCHIVED')",
            name="ck_assignment_batch_assets_activation_status_valid",
        ),
        sa.UniqueConstraint(
            "assignment_batch_id",
            "asset_id",
            name="uq_assignment_batch_assets_batch_asset",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batch_assets_org_asset",
        "assignment_batch_assets",
        ["organization_id", "asset_id"],
        schema="pm",
    )
    op.create_index(
        "ix_assignment_batch_assets_schedule_id",
        "assignment_batch_assets",
        ["pm_schedule_id"],
        schema="pm",
    )

    # ── 4. pm.schedule_checkpoint_rules ───────────────────────────────────────
    op.create_table(
        "schedule_checkpoint_rules",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "pm_schedule_id",
            sa.Uuid(),
            sa.ForeignKey("pm.pm_schedules.id", ondelete="CASCADE"),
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
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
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
            name="ck_schedule_checkpoint_rules_cp_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(group_name_snapshot) <> ''",
            name="ck_schedule_checkpoint_rules_group_name_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(prompt_snapshot) <> ''",
            name="ck_schedule_checkpoint_rules_prompt_not_empty",
        ),
        sa.CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="ck_schedule_checkpoint_rules_response_type_valid",
        ),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_schedule_checkpoint_rules_display_order_positive",
        ),
        sa.CheckConstraint(
            "frequency_type = 'TIME_BASED'",
            name="ck_schedule_checkpoint_rules_frequency_type_time_based_only",
        ),
        sa.CheckConstraint(
            "interval_value >= 1 AND interval_value <= 9999",
            name="ck_schedule_checkpoint_rules_interval_value_range",
        ),
        sa.CheckConstraint(
            "interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')",
            name="ck_schedule_checkpoint_rules_interval_unit_valid",
        ),
        sa.UniqueConstraint(
            "pm_schedule_id",
            "template_checkpoint_id",
            name="uq_schedule_checkpoint_rules_schedule_cp",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_schedule_checkpoint_rules_schedule_active",
        "schedule_checkpoint_rules",
        ["pm_schedule_id", "is_active", "display_order"],
        schema="pm",
    )


def downgrade() -> None:
    """Drop ONLY PM-owned tables and sequences (never touches core/inventory/notifications)."""
    op.drop_index(
        "ix_schedule_checkpoint_rules_schedule_active",
        table_name="schedule_checkpoint_rules",
        schema="pm",
    )
    op.drop_table("schedule_checkpoint_rules", schema="pm")

    op.drop_index(
        "ix_assignment_batch_assets_schedule_id",
        table_name="assignment_batch_assets",
        schema="pm",
    )
    op.drop_index(
        "ix_assignment_batch_assets_org_asset",
        table_name="assignment_batch_assets",
        schema="pm",
    )
    op.drop_table("assignment_batch_assets", schema="pm")

    op.drop_index("ix_pm_schedules_org_assignee_team", table_name="pm_schedules", schema="pm")
    op.drop_index("ix_pm_schedules_org_assignee_user", table_name="pm_schedules", schema="pm")
    op.drop_index("ix_pm_schedules_batch_id", table_name="pm_schedules", schema="pm")
    op.drop_index("ix_pm_schedules_org_asset", table_name="pm_schedules", schema="pm")
    op.drop_index("ix_pm_schedules_org_status", table_name="pm_schedules", schema="pm")
    op.drop_table("pm_schedules", schema="pm")

    op.drop_index(
        "ix_assignment_batches_template_ver",
        table_name="assignment_batches",
        schema="pm",
    )
    op.drop_index(
        "ix_assignment_batches_org_assignee_team",
        table_name="assignment_batches",
        schema="pm",
    )
    op.drop_index(
        "ix_assignment_batches_org_assignee_user",
        table_name="assignment_batches",
        schema="pm",
    )
    op.drop_index(
        "ix_assignment_batches_org_status",
        table_name="assignment_batches",
        schema="pm",
    )
    op.drop_table("assignment_batches", schema="pm")

    op.execute(sa.text("DROP SEQUENCE IF EXISTS pm.schedule_code_seq;"))
    op.execute(sa.text("DROP SEQUENCE IF EXISTS pm.assignment_batch_code_seq;"))

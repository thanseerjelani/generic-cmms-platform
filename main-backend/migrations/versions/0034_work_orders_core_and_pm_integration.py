"""work_orders_core_and_pm_integration

Revision ID: 0034
Revises: 0033
Create Date: 2026-12-09 12:45:00.000000

Phase 4 Core Backend Migration (Minimum Core Work Order Vertical Slice & PM Integration):
- Adds independent ``require_work_order_verification`` toggle (default FALSE) to
  ``core.organization_settings`` (strictly distinct from ``require_work_order_approval``).
- Creates sequence ``core.work_order_code_seq`` for concurrency-safe ``WO-000001`` numbers.
- Creates Core-owned tables (zero cross-service foreign keys to ``pm.*``):
  1. ``core.work_orders``
  2. ``core.work_order_origins`` (unique PM occurrence provenance & idempotency boundary)
  3. ``core.work_order_assignments`` (single primary USER or TEAM cardinality)
  4. ``core.work_order_checklists`` (immutable pinned template version & checkpoint snapshot)
  5. ``core.work_order_status_history`` (append-only lifecycle audit log)
  6. ``core.inbox_events`` (atomic inbound AMQP event deduplication & SHA-256 fingerprinting)
- Seeds additive permissions:
  - ``work_orders.update``, ``work_orders.cancel`` (MANAGER, SUPERVISOR)
  - ``pm.occurrences.retry_generation``, ``pm.occurrences.reissue``, ``pm.occurrences.skip``
    (ADMIN, MANAGER; assignable to custom roles)
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0034"
down_revision: str | Sequence[str] | None = "0033"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PHASE4_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "work_orders.update",
        "work_orders",
        "work_orders",
        "update",
        "Update work order fields when lifecycle state permits",
        True,
    ),
    (
        "work_orders.cancel",
        "work_orders",
        "work_orders",
        "cancel",
        "Cancel an open or in-progress work order with required reason",
        True,
    ),
    (
        "pm.occurrences.retry_generation",
        "pm",
        "occurrences",
        "retry_generation",
        "Retry Work Order generation for a failed or stalled PM occurrence",
        True,
    ),
    (
        "pm.occurrences.reissue",
        "pm",
        "occurrences",
        "reissue",
        "Reissue a replacement PM occurrence after Core Work Order cancellation",
        True,
    ),
    (
        "pm.occurrences.skip",
        "pm",
        "occurrences",
        "skip",
        "Explicitly skip/waive an open or cancelled PM occurrence cycle",
        True,
    ),
)

PHASE4_ROLE_GRANTS: dict[str, tuple[str, ...]] = {
    "ADMIN": (
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
        "pm.occurrences.skip",
    ),
    "MANAGER": (
        "work_orders.update",
        "work_orders.cancel",
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
        "pm.occurrences.skip",
    ),
    "SUPERVISOR": (
        "work_orders.update",
        "work_orders.cancel",
    ),
}


def upgrade() -> None:
    """Create Phase 4 Core Work Order tables, inbox ledger, verification toggle & permissions."""
    # 1. Independent Work Order verification toggle on core.organization_settings
    op.add_column(
        "organization_settings",
        sa.Column(
            "require_work_order_verification",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        schema="core",
    )

    # 2. Concurrency-safe Work Order code sequence
    op.execute(
        "CREATE SEQUENCE IF NOT EXISTS core.work_order_code_seq "
        "START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;"
    )

    # 3. core.work_orders
    op.create_table(
        "work_orders",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("work_order_number", sa.String(length=32), nullable=False),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("work_type", sa.String(length=24), nullable=False),
        sa.Column(
            "priority",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'MEDIUM'"),
        ),
        sa.Column("source_type", sa.String(length=32), nullable=False),
        sa.Column(
            "asset_id",
            sa.Uuid(),
            sa.ForeignKey("core.assets.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "location_id",
            sa.Uuid(),
            sa.ForeignKey("core.locations.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "status",
            sa.String(length=24),
            nullable=False,
            server_default=sa.text("'OPEN'"),
        ),
        sa.Column(
            "requires_verification",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column(
            "requires_approval",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "approved_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("scheduled_start_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancellation_reason", sa.Text(), nullable=True),
        sa.Column("completion_notes", sa.Text(), nullable=True),
        sa.Column("verification_notes", sa.Text(), nullable=True),
        sa.Column("closure_notes", sa.Text(), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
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
            "btrim(work_order_number) <> ''",
            name="ck_work_orders_number_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(title) <> ''",
            name="ck_work_orders_title_not_empty",
        ),
        sa.CheckConstraint(
            "work_type IN ('PM', 'CBM', 'PDM', 'CORRECTIVE', 'BREAKDOWN', "
            "'EMERGENCY', 'INSPECTION')",
            name="ck_work_orders_work_type_valid",
        ),
        sa.CheckConstraint(
            "priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')",
            name="ck_work_orders_priority_valid",
        ),
        sa.CheckConstraint(
            "source_type IN ('MANUAL', 'WORK_REQUEST', 'PM_OCCURRENCE', "
            "'CBM_ALARM', 'PDM_PREDICTION', 'INSPECTION', 'EMERGENCY')",
            name="ck_work_orders_source_type_valid",
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', "
            "'COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED')",
            name="ck_work_orders_status_valid",
        ),
        sa.CheckConstraint(
            "status <> 'CANCELLED' OR (cancelled_at IS NOT NULL "
            "AND cancellation_reason IS NOT NULL AND btrim(cancellation_reason) <> '')",
            name="ck_work_orders_cancellation_requires_reason",
        ),
        sa.UniqueConstraint("work_order_number", name="uq_work_orders_number"),
        schema="core",
    )
    op.create_index(
        "ix_work_orders_org_status_due",
        "work_orders",
        ["organization_id", "status", "due_at"],
        schema="core",
    )
    op.create_index(
        "ix_work_orders_org_asset",
        "work_orders",
        ["organization_id", "asset_id"],
        schema="core",
    )
    op.create_index(
        "ix_work_orders_org_location",
        "work_orders",
        ["organization_id", "location_id"],
        schema="core",
    )
    op.create_index(
        "ix_work_orders_org_work_type",
        "work_orders",
        ["organization_id", "work_type"],
        schema="core",
    )

    # 4. core.work_order_origins (typed provenance + PM occurrence uniqueness boundary)
    op.create_table(
        "work_order_origins",
        sa.Column(
            "work_order_id",
            sa.Uuid(),
            sa.ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source_type", sa.String(length=32), nullable=False),
        sa.Column("pm_occurrence_id", sa.Uuid(), nullable=True),
        sa.Column("pm_schedule_id", sa.Uuid(), nullable=True),
        sa.Column("pm_assignment_batch_id", sa.Uuid(), nullable=True),
        sa.Column("idempotency_key", sa.String(length=200), nullable=True),
        sa.Column(
            "origin_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "source_type IN ('MANUAL', 'WORK_REQUEST', 'PM_OCCURRENCE', "
            "'CBM_ALARM', 'PDM_PREDICTION', 'INSPECTION', 'EMERGENCY')",
            name="ck_work_order_origins_source_type_valid",
        ),
        sa.CheckConstraint(
            "source_type <> 'PM_OCCURRENCE' OR ("
            "pm_occurrence_id IS NOT NULL "
            "AND pm_schedule_id IS NOT NULL "
            "AND pm_assignment_batch_id IS NOT NULL "
            "AND idempotency_key IS NOT NULL AND btrim(idempotency_key) <> '')",
            name="ck_work_order_origins_pm_fields_required",
        ),
        schema="core",
    )
    op.create_index(
        "uq_work_order_origins_pm_occurrence_id",
        "work_order_origins",
        ["pm_occurrence_id"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("pm_occurrence_id IS NOT NULL"),
    )
    op.create_index(
        "uq_work_order_origins_idempotency_key",
        "work_order_origins",
        ["idempotency_key"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
    )
    op.create_index(
        "ix_work_order_origins_org_pm_schedule",
        "work_order_origins",
        ["organization_id", "pm_schedule_id"],
        schema="core",
    )

    # 5. core.work_order_assignments (one primary USER or TEAM assignment)
    op.create_table(
        "work_order_assignments",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "work_order_id",
            sa.Uuid(),
            sa.ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("assignee_type", sa.String(length=20), nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "team_id",
            sa.Uuid(),
            sa.ForeignKey("core.teams.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column(
            "assigned_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "assigned_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "assignee_type IN ('USER', 'TEAM')",
            name="ck_work_order_assignments_assignee_type_valid",
        ),
        sa.CheckConstraint(
            "(assignee_type = 'USER' AND user_id IS NOT NULL AND team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND team_id IS NOT NULL AND user_id IS NULL)",
            name="ck_work_order_assignments_cardinality",
        ),
        schema="core",
    )
    op.create_index(
        "uq_wo_assignments_single_active_primary",
        "work_order_assignments",
        ["work_order_id"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("is_active = TRUE"),
    )
    op.create_index(
        "ix_wo_assignments_org_user_active",
        "work_order_assignments",
        ["organization_id", "user_id"],
        schema="core",
        postgresql_where=sa.text("is_active = TRUE AND user_id IS NOT NULL"),
    )
    op.create_index(
        "ix_wo_assignments_org_team_active",
        "work_order_assignments",
        ["organization_id", "team_id"],
        schema="core",
        postgresql_where=sa.text("is_active = TRUE AND team_id IS NOT NULL"),
    )

    # 6. core.work_order_checklists (Phase 4 snapshot contract for Phase 5 execution)
    op.create_table(
        "work_order_checklists",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "work_order_id",
            sa.Uuid(),
            sa.ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "checklist_template_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_templates.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "checklist_template_version_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_template_versions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("template_code_snapshot", sa.String(length=32), nullable=False),
        sa.Column("template_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("version_number_snapshot", sa.Integer(), nullable=False),
        sa.Column(
            "checkpoint_rules_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "version_number_snapshot >= 1",
            name="ck_work_order_checklists_version_positive",
        ),
        sa.UniqueConstraint("work_order_id", name="uq_wo_checklists_work_order_id"),
        schema="core",
    )
    op.create_index(
        "ix_wo_checklists_template_version",
        "work_order_checklists",
        ["checklist_template_version_id"],
        schema="core",
    )

    # 7. core.work_order_status_history (append-only lifecycle audit)
    op.create_table(
        "work_order_status_history",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "work_order_id",
            sa.Uuid(),
            sa.ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("from_status", sa.String(length=24), nullable=True),
        sa.Column("to_status", sa.String(length=24), nullable=False),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column(
            "actor_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("actor_system", sa.String(length=64), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        schema="core",
    )
    op.create_index(
        "ix_wo_status_history_wo_created",
        "work_order_status_history",
        ["work_order_id", "created_at"],
        schema="core",
    )

    # 8. core.inbox_events (inbound AMQP event deduplication & fingerprinting)
    op.create_table(
        "inbox_events",
        sa.Column("event_id", sa.Uuid(), primary_key=True),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column(
            "event_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("producer", sa.String(length=64), nullable=False),
        sa.Column("aggregate_type", sa.String(length=100), nullable=False),
        sa.Column("aggregate_id", sa.String(length=100), nullable=False),
        sa.Column("payload_sha256", sa.String(length=64), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PROCESSED'"),
        ),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "status IN ('PROCESSED', 'IGNORED', 'REJECTED', 'FAILED')",
            name="ck_inbox_events_status_valid",
        ),
        sa.CheckConstraint(
            "event_version >= 1",
            name="ck_inbox_events_version_positive",
        ),
        schema="core",
    )
    op.create_index(
        "ix_core_inbox_events_type_received",
        "inbox_events",
        ["event_type", "received_at"],
        schema="core",
    )
    op.create_index(
        "ix_core_inbox_events_aggregate",
        "inbox_events",
        ["aggregate_type", "aggregate_id"],
        schema="core",
    )

    # 9. Seed Phase 4 Work Order & PM Occurrence action permissions
    conn = op.get_bind()
    for (
        code,
        module_code,
        resource_code,
        action_code,
        description,
        assignable,
    ) in PHASE4_PERMISSIONS:
        conn.execute(
            sa.text(
                """
                INSERT INTO core.permissions (
                    code, module_code, resource_code, action_code, description,
                    assignable_to_custom_roles
                ) VALUES (
                    :code, :module_code, :resource_code, :action_code, :description, :assignable
                )
                ON CONFLICT (code) DO NOTHING;
                """
            ),
            {
                "code": code,
                "module_code": module_code,
                "resource_code": resource_code,
                "action_code": action_code,
                "description": description,
                "assignable": assignable,
            },
        )

    for role_code, perm_codes in PHASE4_ROLE_GRANTS.items():
        for perm_code in perm_codes:
            conn.execute(
                sa.text(
                    """
                    INSERT INTO core.role_permissions (role_id, permission_id)
                    SELECT r.id, p.id
                    FROM core.roles r
                    JOIN core.permissions p ON p.code = :perm_code
                    WHERE r.code = :role_code
                      AND r.is_system = TRUE
                      AND r.organization_id IS NULL
                    ON CONFLICT DO NOTHING;
                    """
                ),
                {"role_code": role_code, "perm_code": perm_code},
            )


def downgrade() -> None:
    """Remove Phase 4 Work Order tables, inbox, verification column, sequence & permissions."""
    conn = op.get_bind()
    perm_codes = [row[0] for row in PHASE4_PERMISSIONS]
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions
            WHERE permission_id IN (
                SELECT id FROM core.permissions WHERE code = ANY(:codes)
            );
            """
        ),
        {"codes": perm_codes},
    )
    conn.execute(
        sa.text("DELETE FROM core.permissions WHERE code = ANY(:codes);"),
        {"codes": perm_codes},
    )

    op.drop_index("ix_core_inbox_events_aggregate", table_name="inbox_events", schema="core")
    op.drop_index("ix_core_inbox_events_type_received", table_name="inbox_events", schema="core")
    op.drop_table("inbox_events", schema="core")

    op.drop_index(
        "ix_wo_status_history_wo_created",
        table_name="work_order_status_history",
        schema="core",
    )
    op.drop_table("work_order_status_history", schema="core")

    op.drop_index(
        "ix_wo_checklists_template_version",
        table_name="work_order_checklists",
        schema="core",
    )
    op.drop_table("work_order_checklists", schema="core")

    op.drop_index(
        "ix_wo_assignments_org_team_active",
        table_name="work_order_assignments",
        schema="core",
    )
    op.drop_index(
        "ix_wo_assignments_org_user_active",
        table_name="work_order_assignments",
        schema="core",
    )
    op.drop_index(
        "uq_wo_assignments_single_active_primary",
        table_name="work_order_assignments",
        schema="core",
    )
    op.drop_table("work_order_assignments", schema="core")

    op.drop_index(
        "ix_work_order_origins_org_pm_schedule",
        table_name="work_order_origins",
        schema="core",
    )
    op.drop_index(
        "uq_work_order_origins_idempotency_key",
        table_name="work_order_origins",
        schema="core",
    )
    op.drop_index(
        "uq_work_order_origins_pm_occurrence_id",
        table_name="work_order_origins",
        schema="core",
    )
    op.drop_table("work_order_origins", schema="core")

    op.drop_index("ix_work_orders_org_work_type", table_name="work_orders", schema="core")
    op.drop_index("ix_work_orders_org_location", table_name="work_orders", schema="core")
    op.drop_index("ix_work_orders_org_asset", table_name="work_orders", schema="core")
    op.drop_index("ix_work_orders_org_status_due", table_name="work_orders", schema="core")
    op.drop_table("work_orders", schema="core")

    op.execute("DROP SEQUENCE IF EXISTS core.work_order_code_seq;")

    op.drop_column("organization_settings", "require_work_order_verification", schema="core")

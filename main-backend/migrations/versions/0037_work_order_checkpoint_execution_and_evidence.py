"""Core Work Order checkpoint execution responses & BYTEA evidence associations (Stage 5.1)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037"
down_revision: str | None = "0036"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create core.work_order_checkpoint_responses and core.work_order_checkpoint_evidence."""
    op.create_table(
        "work_order_checkpoint_responses",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("work_order_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("work_order_checklist_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("occurrence_checkpoint_rule_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("checklist_template_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("checklist_template_version_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("template_checkpoint_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("checkpoint_code_snapshot", sa.String(length=64), nullable=False),
        sa.Column("response_type_snapshot", sa.String(length=20), nullable=False),
        sa.Column("boolean_value", sa.Boolean(), nullable=True),
        sa.Column("numeric_value", sa.Numeric(precision=18, scale=6), nullable=True),
        sa.Column("text_value", sa.Text(), nullable=True),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'DRAFT'"),
            nullable=False,
        ),
        sa.Column("responded_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="response_type_valid",
        ),
        sa.CheckConstraint(
            "status IN ('DRAFT', 'SUBMITTED')",
            name="status_valid",
        ),
        sa.CheckConstraint("version >= 1", name="version_positive"),
        sa.CheckConstraint(
            "btrim(checkpoint_code_snapshot) <> ''",
            name="checkpoint_code_not_empty",
        ),
        sa.CheckConstraint(
            "(CASE WHEN boolean_value IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN numeric_value IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN text_value IS NOT NULL THEN 1 ELSE 0 END) <= 1",
            name="at_most_one_typed_value",
        ),
        sa.CheckConstraint(
            "(response_type_snapshot = 'BOOLEAN' AND numeric_value IS NULL AND text_value IS NULL) OR "
            "(response_type_snapshot = 'NUMERIC' AND boolean_value IS NULL AND text_value IS NULL) OR "
            "(response_type_snapshot = 'TEXT' AND boolean_value IS NULL AND numeric_value IS NULL)",
            name="typed_value_matches_response_type",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["core.organizations.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["work_order_id"],
            ["core.work_orders.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["work_order_checklist_id"],
            ["core.work_order_checklists.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["responded_by_user_id"],
            ["core.users.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "work_order_id",
            "checklist_template_version_id",
            "template_checkpoint_id",
            name="uq_wo_cp_resp_wo_ver_cp",
        ),
        schema="core",
    )
    op.create_index(
        "ix_wo_cp_resp_org_wo",
        "work_order_checkpoint_responses",
        ["organization_id", "work_order_id"],
        unique=False,
        schema="core",
    )
    op.create_index(
        "ix_wo_cp_resp_wo_status",
        "work_order_checkpoint_responses",
        ["work_order_id", "status"],
        unique=False,
        schema="core",
    )

    op.create_table(
        "work_order_checkpoint_evidence",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("work_order_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("work_order_checklist_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("checklist_template_version_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("template_checkpoint_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("occurrence_checkpoint_rule_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("evidence_type", sa.String(length=16), nullable=False),
        sa.Column("file_object_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("uploaded_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.CheckConstraint(
            "evidence_type IN ('PHOTO', 'VIDEO', 'DOCUMENT')",
            name="evidence_type_valid",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["core.organizations.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["work_order_id"],
            ["core.work_orders.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["work_order_checklist_id"],
            ["core.work_order_checklists.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["file_object_id"],
            ["core.file_objects.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["uploaded_by_user_id"],
            ["core.users.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["deleted_by_user_id"],
            ["core.users.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        schema="core",
    )
    op.create_index(
        "ix_wo_cp_ev_org_wo",
        "work_order_checkpoint_evidence",
        ["organization_id", "work_order_id"],
        unique=False,
        schema="core",
    )
    op.create_index(
        "ix_wo_cp_ev_wo_ver_cp_active",
        "work_order_checkpoint_evidence",
        [
            "work_order_id",
            "checklist_template_version_id",
            "template_checkpoint_id",
            "deleted_at",
        ],
        unique=False,
        schema="core",
    )


def downgrade() -> None:
    """Drop Stage 5.1 execution response and evidence tables."""
    op.drop_index(
        "ix_wo_cp_ev_wo_ver_cp_active",
        table_name="work_order_checkpoint_evidence",
        schema="core",
    )
    op.drop_index(
        "ix_wo_cp_ev_org_wo",
        table_name="work_order_checkpoint_evidence",
        schema="core",
    )
    op.drop_table("work_order_checkpoint_evidence", schema="core")

    op.drop_index(
        "ix_wo_cp_resp_wo_status",
        table_name="work_order_checkpoint_responses",
        schema="core",
    )
    op.drop_index(
        "ix_wo_cp_resp_org_wo",
        table_name="work_order_checkpoint_responses",
        schema="core",
    )
    op.drop_table("work_order_checkpoint_responses", schema="core")

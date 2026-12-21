"""tool_issues

Revision ID: 0053
Revises: 0052
Create Date: 2026-12-15 11:00:00.000000

Technician tool defect reports with optional image/video attachments.
Accepted issues write off quantity (not restored to stock).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0053"
down_revision: str | Sequence[str] | None = "0052"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "stock_requests",
        sa.Column(
            "issue_quantity",
            sa.Numeric(14, 3),
            nullable=False,
            server_default=sa.text("0"),
        ),
        schema="inventory",
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "ADD CONSTRAINT ck_stock_requests_issue_non_negative "
            "CHECK (issue_quantity >= 0)"
        )
    )

    op.create_table(
        "tool_issues",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("stock_request_id", sa.Uuid(), nullable=False),
        sa.Column("material_id", sa.Uuid(), nullable=False),
        sa.Column("quantity", sa.Numeric(14, 3), nullable=False),
        sa.Column("category", sa.String(length=80), nullable=False),
        sa.Column("custom_category", sa.String(length=120), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PENDING'"),
        ),
        sa.Column("reported_by_user_id", sa.Uuid(), nullable=False),
        sa.Column("reviewed_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("quantity > 0", name="ck_tool_issues_quantity_positive"),
        sa.CheckConstraint(
            "status IN ('PENDING', 'ACCEPTED', 'REJECTED')",
            name="ck_tool_issues_status",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["core.organizations.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["stock_request_id"],
            ["inventory.stock_requests.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["material_id"],
            ["inventory.materials.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["reported_by_user_id"],
            ["core.users.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"],
            ["core.users.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        schema="inventory",
    )
    op.create_index(
        "ix_tool_issues_organization_id",
        "tool_issues",
        ["organization_id"],
        schema="inventory",
    )
    op.create_index(
        "ix_tool_issues_org_status",
        "tool_issues",
        ["organization_id", "status"],
        schema="inventory",
    )
    op.create_index(
        "ix_tool_issues_stock_request_id",
        "tool_issues",
        ["stock_request_id"],
        schema="inventory",
    )

    op.create_table(
        "tool_issue_attachments",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("tool_issue_id", sa.Uuid(), nullable=False),
        sa.Column("file_object_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["tool_issue_id"],
            ["inventory.tool_issues.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["file_object_id"],
            ["core.file_objects.id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "tool_issue_id",
            "file_object_id",
            name="uq_tool_issue_attachments_issue_file",
        ),
        schema="inventory",
    )
    op.create_index(
        "ix_tool_issue_attachments_issue_id",
        "tool_issue_attachments",
        ["tool_issue_id"],
        schema="inventory",
    )


def downgrade() -> None:
    op.drop_index(
        "ix_tool_issue_attachments_issue_id",
        table_name="tool_issue_attachments",
        schema="inventory",
    )
    op.drop_table("tool_issue_attachments", schema="inventory")
    op.drop_index("ix_tool_issues_stock_request_id", table_name="tool_issues", schema="inventory")
    op.drop_index("ix_tool_issues_org_status", table_name="tool_issues", schema="inventory")
    op.drop_index("ix_tool_issues_organization_id", table_name="tool_issues", schema="inventory")
    op.drop_table("tool_issues", schema="inventory")
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "DROP CONSTRAINT IF EXISTS ck_stock_requests_issue_non_negative"
        )
    )
    op.drop_column("stock_requests", "issue_quantity", schema="inventory")

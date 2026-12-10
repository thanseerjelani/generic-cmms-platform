"""wo_multi_checklist_sources_snapshot

Revision ID: 0036
Revises: 0035
Create Date: 2026-12-10 10:45:00.000000

Stage S2 — Core Work Order Multi-Checklist Snapshot Support:
- Adds ``is_multi_checklist`` (NOT NULL, default FALSE) and
  ``checklist_sources_snapshot`` (JSONB NOT NULL, default '[]') to
  ``core.work_order_checklists`` while preserving the 1:1 relationship with
  ``core.work_orders`` and existing scalar header columns.
- Backfills existing ``core.work_order_checklists`` rows with a deterministic
  single-element ``checklist_sources_snapshot`` and ``is_multi_checklist = FALSE``.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0036"
down_revision: str | Sequence[str] | None = "0035"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "work_order_checklists",
        sa.Column(
            "is_multi_checklist",
            sa.Boolean(),
            server_default=sa.text("FALSE"),
            nullable=False,
        ),
        schema="core",
    )
    op.add_column(
        "work_order_checklists",
        sa.Column(
            "checklist_sources_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        schema="core",
    )

    # Backfill existing single-Checklist Work Order snapshots deterministically
    op.execute(
        """
        UPDATE core.work_order_checklists woc
        SET
            checklist_sources_snapshot = jsonb_build_array(
                jsonb_build_object(
                    'checklist_template_id', woc.checklist_template_id::text,
                    'checklist_template_version_id', woc.checklist_template_version_id::text,
                    'checklist_template_code', woc.template_code_snapshot,
                    'checklist_template_name', woc.template_name_snapshot,
                    'checklist_version_number', woc.version_number_snapshot,
                    'display_order', 1
                )
            ),
            is_multi_checklist = FALSE
        WHERE woc.checklist_sources_snapshot = '[]'::jsonb
        """
    )


def downgrade() -> None:
    op.drop_column("work_order_checklists", "checklist_sources_snapshot", schema="core")
    op.drop_column("work_order_checklists", "is_multi_checklist", schema="core")

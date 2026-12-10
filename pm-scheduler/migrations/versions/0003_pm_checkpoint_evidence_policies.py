"""pm_checkpoint_evidence_policies

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-09 10:15:00.000000

Phase 2.1A Additive PM Migration:
- Adds assignment-level Photo, Video, and Document evidence policy columns
  (``VARCHAR(16) NOT NULL DEFAULT 'DISABLED'`` with strict CHECK constraints
  allowing ``DISABLED | OPTIONAL | REQUIRED``) to both:
  1. ``pm.assignment_batch_checkpoint_rules`` (authoritative batch-level config)
  2. ``pm.schedule_checkpoint_rules`` (instantiated asset-level schedule copies)
- Backfills existing Phase 2 records cleanly to ``'DISABLED'`` via server default.
- Touches ONLY PostgreSQL schema ``pm``; preserves ``0001``, ``0002``, and all
  Core/Inventory tables completely untouched.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

EVIDENCE_COLUMNS: tuple[str, ...] = (
    "photo_evidence_policy",
    "video_evidence_policy",
    "document_evidence_policy",
)


def upgrade() -> None:
    """Add Photo, Video, and Document evidence policy columns and checks to PM rule tables."""
    for table_name, ck_prefix in (
        ("assignment_batch_checkpoint_rules", "ck_assignment_batch_cp_rules"),
        ("schedule_checkpoint_rules", "ck_schedule_checkpoint_rules"),
    ):
        for col_name in EVIDENCE_COLUMNS:
            op.add_column(
                table_name,
                sa.Column(
                    col_name,
                    sa.String(length=16),
                    nullable=False,
                    server_default=sa.text("'DISABLED'"),
                ),
                schema="pm",
            )
            op.create_check_constraint(
                f"{ck_prefix}_{col_name}_valid",
                table_name,
                f"{col_name} IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
                schema="pm",
            )


def downgrade() -> None:
    """Remove only the evidence policy constraints and columns added in 0003."""
    for table_name, ck_prefix in (
        ("schedule_checkpoint_rules", "ck_schedule_checkpoint_rules"),
        ("assignment_batch_checkpoint_rules", "ck_assignment_batch_cp_rules"),
    ):
        for col_name in reversed(EVIDENCE_COLUMNS):
            op.drop_constraint(
                f"{ck_prefix}_{col_name}_valid",
                table_name,
                type_="check",
                schema="pm",
            )
            op.drop_column(table_name, col_name, schema="pm")

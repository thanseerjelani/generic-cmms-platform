"""pm_occurrence_multi_checklist_snapshots

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-10 10:35:00.000000

Stage S1 — PM Occurrence Multi-Checklist Provenance & Immutable Source Snapshots:
- Adds ``is_multi_checklist`` (NOT NULL, default FALSE) and
  ``checklist_sources_snapshot`` (JSONB NOT NULL, default '[]') to
  ``pm.schedule_occurrences``.
- Adds per-checkpoint source provenance columns (``checklist_template_id``,
  ``checklist_template_version_id``, ``checklist_template_code_snapshot``,
  ``checklist_template_name_snapshot``, ``checklist_version_number_snapshot``)
  to ``pm.occurrence_checkpoint_rules``.
- Backfills existing occurrence checkpoint memberships from linked
  ``pm.schedule_checkpoint_rules`` (with parent ``pm.schedule_occurrences``
  fallback) and deterministically backfills parent ``checklist_sources_snapshot``
  and ``is_multi_checklist``.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Add parent source snapshot columns to pm.schedule_occurrences
    op.add_column(
        "schedule_occurrences",
        sa.Column(
            "is_multi_checklist",
            sa.Boolean(),
            server_default=sa.text("FALSE"),
            nullable=False,
        ),
        schema="pm",
    )
    op.add_column(
        "schedule_occurrences",
        sa.Column(
            "checklist_sources_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        schema="pm",
    )

    # 2. Add per-checkpoint source provenance columns to pm.occurrence_checkpoint_rules
    op.add_column(
        "occurrence_checkpoint_rules",
        sa.Column("checklist_template_id", postgresql.UUID(as_uuid=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "occurrence_checkpoint_rules",
        sa.Column("checklist_template_version_id", postgresql.UUID(as_uuid=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "occurrence_checkpoint_rules",
        sa.Column("checklist_template_code_snapshot", sa.String(length=32), nullable=True),
        schema="pm",
    )
    op.add_column(
        "occurrence_checkpoint_rules",
        sa.Column("checklist_template_name_snapshot", sa.String(length=160), nullable=True),
        schema="pm",
    )
    op.add_column(
        "occurrence_checkpoint_rules",
        sa.Column("checklist_version_number_snapshot", sa.Integer(), nullable=True),
        schema="pm",
    )

    # 3. Backfill pm.occurrence_checkpoint_rules from pm.schedule_checkpoint_rules + fallback
    op.execute(
        """
        UPDATE pm.occurrence_checkpoint_rules ocr
        SET
            checklist_template_id = scr.checklist_template_id,
            checklist_template_version_id = scr.checklist_template_version_id,
            checklist_template_code_snapshot = scr.checklist_template_code_snapshot,
            checklist_template_name_snapshot = scr.checklist_template_name_snapshot,
            checklist_version_number_snapshot = scr.checklist_version_number_snapshot
        FROM pm.schedule_checkpoint_rules scr
        WHERE scr.id = ocr.schedule_checkpoint_rule_id
          AND ocr.checklist_template_id IS NULL
        """
    )
    op.execute(
        """
        UPDATE pm.occurrence_checkpoint_rules ocr
        SET
            checklist_template_id = occ.checklist_template_id,
            checklist_template_version_id = occ.checklist_template_version_id,
            checklist_template_code_snapshot = occ.checklist_template_code_snapshot,
            checklist_template_name_snapshot = occ.checklist_template_name_snapshot,
            checklist_version_number_snapshot = occ.checklist_version_number_snapshot
        FROM pm.schedule_occurrences occ
        WHERE ocr.occurrence_id = occ.id
          AND ocr.checklist_template_id IS NULL
        """
    )

    op.alter_column(
        "occurrence_checkpoint_rules",
        "checklist_template_id",
        nullable=False,
        schema="pm",
    )
    op.alter_column(
        "occurrence_checkpoint_rules",
        "checklist_template_version_id",
        nullable=False,
        schema="pm",
    )
    op.alter_column(
        "occurrence_checkpoint_rules",
        "checklist_template_code_snapshot",
        nullable=False,
        schema="pm",
    )
    op.alter_column(
        "occurrence_checkpoint_rules",
        "checklist_template_name_snapshot",
        nullable=False,
        schema="pm",
    )
    op.alter_column(
        "occurrence_checkpoint_rules",
        "checklist_version_number_snapshot",
        nullable=False,
        schema="pm",
    )
    op.create_check_constraint(
        "version_pos",
        "occurrence_checkpoint_rules",
        "checklist_version_number_snapshot >= 1",
        schema="pm",
    )
    op.create_index(
        "ix_occ_cp_rules_template",
        "occurrence_checkpoint_rules",
        ["organization_id", "checklist_template_id"],
        schema="pm",
    )

    # 4. Deterministically backfill checklist_sources_snapshot & is_multi_checklist
    op.execute(
        """
        WITH distinct_sources AS (
            SELECT
                ocr.occurrence_id,
                ocr.checklist_template_id,
                ocr.checklist_template_version_id,
                ocr.checklist_template_code_snapshot,
                ocr.checklist_template_name_snapshot,
                ocr.checklist_version_number_snapshot,
                MIN(ocr.display_order) AS min_order
            FROM pm.occurrence_checkpoint_rules ocr
            GROUP BY
                ocr.occurrence_id,
                ocr.checklist_template_id,
                ocr.checklist_template_version_id,
                ocr.checklist_template_code_snapshot,
                ocr.checklist_template_name_snapshot,
                ocr.checklist_version_number_snapshot
        ),
        ordered_sources AS (
            SELECT
                ds.*,
                ROW_NUMBER() OVER (
                    PARTITION BY ds.occurrence_id
                    ORDER BY ds.min_order ASC, ds.checklist_template_version_id ASC
                ) AS source_order
            FROM distinct_sources ds
        ),
        aggregated_sources AS (
            SELECT
                os.occurrence_id,
                COUNT(*) AS source_count,
                jsonb_agg(
                    jsonb_build_object(
                        'checklist_template_id', os.checklist_template_id::text,
                        'checklist_template_version_id', os.checklist_template_version_id::text,
                        'checklist_template_code', os.checklist_template_code_snapshot,
                        'checklist_template_name', os.checklist_template_name_snapshot,
                        'checklist_version_number', os.checklist_version_number_snapshot,
                        'display_order', os.source_order
                    )
                    ORDER BY os.source_order ASC
                ) AS sources_json
            FROM ordered_sources os
            GROUP BY os.occurrence_id
        )
        UPDATE pm.schedule_occurrences occ
        SET
            checklist_sources_snapshot = COALESCE(
                agg.sources_json,
                jsonb_build_array(
                    jsonb_build_object(
                        'checklist_template_id', occ.checklist_template_id::text,
                        'checklist_template_version_id', occ.checklist_template_version_id::text,
                        'checklist_template_code', occ.checklist_template_code_snapshot,
                        'checklist_template_name', occ.checklist_template_name_snapshot,
                        'checklist_version_number', occ.checklist_version_number_snapshot,
                        'display_order', 1
                    )
                )
            ),
            is_multi_checklist = (COALESCE(agg.source_count, 1) > 1)
        FROM aggregated_sources agg
        WHERE agg.occurrence_id = occ.id
        """
    )

    # Fallback for any occurrence rows without child checkpoint rows
    op.execute(
        """
        UPDATE pm.schedule_occurrences occ
        SET
            checklist_sources_snapshot = jsonb_build_array(
                jsonb_build_object(
                    'checklist_template_id', occ.checklist_template_id::text,
                    'checklist_template_version_id', occ.checklist_template_version_id::text,
                    'checklist_template_code', occ.checklist_template_code_snapshot,
                    'checklist_template_name', occ.checklist_template_name_snapshot,
                    'checklist_version_number', occ.checklist_version_number_snapshot,
                    'display_order', 1
                )
            ),
            is_multi_checklist = FALSE
        WHERE occ.checklist_sources_snapshot = '[]'::jsonb
        """
    )


def downgrade() -> None:
    op.drop_index(
        "ix_occ_cp_rules_template",
        table_name="occurrence_checkpoint_rules",
        schema="pm",
    )
    op.drop_constraint(
        "version_pos",
        "occurrence_checkpoint_rules",
        schema="pm",
        type_="check",
    )
    op.drop_column("occurrence_checkpoint_rules", "checklist_version_number_snapshot", schema="pm")
    op.drop_column("occurrence_checkpoint_rules", "checklist_template_name_snapshot", schema="pm")
    op.drop_column("occurrence_checkpoint_rules", "checklist_template_code_snapshot", schema="pm")
    op.drop_column("occurrence_checkpoint_rules", "checklist_template_version_id", schema="pm")
    op.drop_column("occurrence_checkpoint_rules", "checklist_template_id", schema="pm")

    op.drop_column("schedule_occurrences", "checklist_sources_snapshot", schema="pm")
    op.drop_column("schedule_occurrences", "is_multi_checklist", schema="pm")

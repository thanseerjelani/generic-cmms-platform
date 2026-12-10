"""Checklist Module Rework — Activity-based flat Checklist -> Version -> Checkpoint model.

Additive schema and idempotent data migration:
1. Extends ``core.checklist_templates`` with:
   - ``source_group_catalog_id`` (nullable FK to ``core.checklist_group_catalog``)
   - ``is_system_seeded`` (boolean, default FALSE)
   - Partial unique index ``uq_checklist_templates_org_source_group`` on
     ``(organization_id, source_group_catalog_id) WHERE source_group_catalog_id IS NOT NULL``
2. Extends ``core.checklist_template_checkpoints`` with direct version ownership:
   - ``template_version_id`` (NOT NULL FK to ``core.checklist_template_versions``)
     backfilled from ``core.checklist_template_groups.template_version_id``
   - ``template_group_id`` altered to NULLABLE so flat checklists attach checkpoints
     directly to a Checklist Version without a user-facing group layer
   - PostgreSQL BEFORE INSERT/UPDATE trigger ``trg_sync_checklist_checkpoint_version_id``
     so legacy grouped inserts that supply only ``template_group_id`` automatically
     populate ``template_version_id``
   - Index ``ix_checklist_template_checkpoints_version_order``
   - Partial unique indexes ``uq_checklist_checkpoints_flat_version_code`` and
     ``uq_checklist_checkpoints_flat_version_order`` for flat checkpoints
     (``WHERE template_group_id IS NULL``)
3. Idempotently seeds organization-owned copies of the 9 canonical activity-based
   Checklists and their 119 canonical checkpoints (preserving exact wording,
   canonical ``CHKLIB-001``..``CHKLIB-119`` codes, sequence, and provenance)
   for every existing organization in ``core.organizations``.

Zero historical tables are dropped, zero historical rows are deleted, and zero
frequency/scheduling fields are introduced.

Revision ID: 0035
Revises: 0034
Create Date: 2026-12-09
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035"
down_revision: str | None = "0034"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DEFAULT_ACTIVITY_DESCRIPTIONS: dict[str, str] = {
    "CLEANING_HOUSEKEEPING": (
        "Standard preventive maintenance checklist for cleaning and housekeeping activities."
    ),
    "LUBRICATION_GREASING": (
        "Standard preventive maintenance checklist for lubrication and greasing activities."
    ),
    "OIL_COOLANT_FLUID_MANAGEMENT": (
        "Standard preventive maintenance checklist for oil, coolant, and fluid management."
    ),
    "FILTRATION_STRAINERS": (
        "Standard preventive maintenance checklist for filtration and strainer inspection."
    ),
    "MECHANICAL_INSPECTION_WEAR_REPLACEMENT": (
        "Standard preventive maintenance checklist for mechanical wear inspection "
        "and replacement."
    ),
    "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION": (
        "Standard preventive maintenance checklist for alignment, leveling, geometry, "
        "and calibration."
    ),
    "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS": (
        "Standard preventive maintenance checklist for hydraulic and pneumatic system checks."
    ),
    "ELECTRICAL_CONTROLS_SAFETY_DEVICES": (
        "Standard preventive maintenance checklist for electrical, controls, and safety devices."
    ),
    "FUNCTIONAL_GENERAL_CONDITION_CHECKS": (
        "Standard preventive maintenance checklist for functional and general condition checks."
    ),
}


def _compute_flat_content_hash(
    title_snapshot: str,
    description_snapshot: str | None,
    checkpoints: list[dict[str, Any]],
) -> str:
    payload: dict[str, Any] = {
        "title_snapshot": title_snapshot,
        "description_snapshot": description_snapshot,
        "checkpoints": [
            {
                "code": cp["code"],
                "source_library_item_code": cp["source_library_item_code"],
                "prompt_snapshot": cp["prompt_snapshot"],
                "response_type": cp["response_type"],
                "is_required": cp["is_required"],
                "display_order": cp["display_order"],
                "instructions": cp["instructions"],
                "unit": cp["unit"],
                "expected_value": cp["expected_value"],
            }
            for cp in checkpoints
        ],
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _seed_existing_organizations(conn: sa.Connection) -> None:
    """Idempotently provision the 9 canonical activity Checklists (119 checkpoints) per org."""
    org_rows = conn.execute(
        sa.text("SELECT id FROM core.organizations ORDER BY created_at ASC")
    ).fetchall()
    if not org_rows:
        return

    group_rows = conn.execute(
        sa.text(
            """
            SELECT id, code, name, description, display_order
            FROM core.checklist_group_catalog
            WHERE is_active = TRUE
            ORDER BY display_order ASC
            """
        )
    ).mappings().all()
    if not group_rows:
        return

    lib_rows = conn.execute(
        sa.text(
            """
            SELECT id, group_catalog_id, code, description, display_order
            FROM core.checkpoint_library_items
            WHERE is_active = TRUE
            ORDER BY group_catalog_id, display_order ASC
            """
        )
    ).mappings().all()

    items_by_group: dict[Any, list[Any]] = {}
    for row in lib_rows:
        items_by_group.setdefault(row["group_catalog_id"], []).append(row)

    now_utc = datetime.now(timezone.utc)

    for (org_id,) in org_rows:
        for grp in group_rows:
            already_seeded = conn.execute(
                sa.text(
                    """
                    SELECT id FROM core.checklist_templates
                    WHERE organization_id = :org_id
                      AND (
                          source_group_catalog_id = :group_id
                          OR lower(btrim(name)) = lower(btrim(:name))
                      )
                    LIMIT 1
                    """
                ),
                {"org_id": org_id, "group_id": grp["id"], "name": grp["name"]},
            ).scalar_one_or_none()
            if already_seeded is not None:
                continue

            seq_val = int(
                conn.execute(
                    sa.text("SELECT nextval('core.checklist_template_code_seq')")
                ).scalar_one()
            )
            template_code = f"CHK-{seq_val:06d}"
            template_id = uuid4()
            version_id = uuid4()
            description = (
                grp["description"]
                or DEFAULT_ACTIVITY_DESCRIPTIONS.get(grp["code"])
                or f"Standard preventive maintenance checklist for {grp['name']}."
            )

            group_items = items_by_group.get(grp["id"], [])
            hash_inputs = [
                {
                    "code": item["code"],
                    "source_library_item_code": item["code"],
                    "prompt_snapshot": item["description"],
                    "response_type": "BOOLEAN",
                    "is_required": True,
                    "display_order": int(item["display_order"]),
                    "instructions": None,
                    "unit": None,
                    "expected_value": "Yes",
                }
                for item in group_items
            ]
            content_hash = _compute_flat_content_hash(grp["name"], description, hash_inputs)

            conn.execute(
                sa.text(
                    """
                    INSERT INTO core.checklist_templates (
                        id, organization_id, template_code, name, description,
                        source_group_catalog_id, is_system_seeded, is_active,
                        created_at, updated_at
                    ) VALUES (
                        :id, :org_id, :template_code, :name, :description,
                        :source_group_catalog_id, TRUE, TRUE,
                        :now_utc, :now_utc
                    )
                    """
                ),
                {
                    "id": template_id,
                    "org_id": org_id,
                    "template_code": template_code,
                    "name": grp["name"],
                    "description": description,
                    "source_group_catalog_id": grp["id"],
                    "now_utc": now_utc,
                },
            )

            conn.execute(
                sa.text(
                    """
                    INSERT INTO core.checklist_template_versions (
                        id, template_id, version_number, state,
                        title_snapshot, description_snapshot, content_hash,
                        published_at, created_at, updated_at
                    ) VALUES (
                        :id, :template_id, 1, 'PUBLISHED',
                        :title_snapshot, :description_snapshot, :content_hash,
                        :now_utc, :now_utc, :now_utc
                    )
                    """
                ),
                {
                    "id": version_id,
                    "template_id": template_id,
                    "title_snapshot": grp["name"],
                    "description_snapshot": description,
                    "content_hash": content_hash,
                    "now_utc": now_utc,
                },
            )

            conn.execute(
                sa.text(
                    """
                    UPDATE core.checklist_templates
                    SET current_published_version_id = :version_id
                    WHERE id = :template_id
                    """
                ),
                {"version_id": version_id, "template_id": template_id},
            )

            for item in group_items:
                conn.execute(
                    sa.text(
                        """
                        INSERT INTO core.checklist_template_checkpoints (
                            id, template_version_id, template_group_id,
                            source_library_item_id, code, prompt_snapshot,
                            response_type, is_required, display_order,
                            instructions, unit, expected_value,
                            created_at, updated_at
                        ) VALUES (
                            :id, :template_version_id, NULL,
                            :source_library_item_id, :code, :prompt_snapshot,
                            'BOOLEAN', TRUE, :display_order,
                            NULL, NULL, 'Yes',
                            :now_utc, :now_utc
                        )
                        """
                    ),
                    {
                        "id": uuid4(),
                        "template_version_id": version_id,
                        "source_library_item_id": item["id"],
                        "code": item["code"],
                        "prompt_snapshot": item["description"],
                        "display_order": int(item["display_order"]),
                        "now_utc": now_utc,
                    },
                )


def upgrade() -> None:
    # 1. Extend core.checklist_templates with canonical activity provenance & seed marker
    op.add_column(
        "checklist_templates",
        sa.Column(
            "source_group_catalog_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        schema="core",
    )
    op.add_column(
        "checklist_templates",
        sa.Column(
            "is_system_seeded",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        schema="core",
    )
    op.create_foreign_key(
        "fk_checklist_templates_source_group_catalog",
        "checklist_templates",
        "checklist_group_catalog",
        ["source_group_catalog_id"],
        ["id"],
        source_schema="core",
        referent_schema="core",
        ondelete="RESTRICT",
    )
    op.create_index(
        "uq_checklist_templates_org_source_group",
        "checklist_templates",
        ["organization_id", "source_group_catalog_id"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("source_group_catalog_id IS NOT NULL"),
    )

    # 2. Extend core.checklist_template_checkpoints with direct template_version_id ownership
    op.add_column(
        "checklist_template_checkpoints",
        sa.Column(
            "template_version_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        schema="core",
    )
    op.create_foreign_key(
        "fk_checklist_template_checkpoints_version",
        "checklist_template_checkpoints",
        "checklist_template_versions",
        ["template_version_id"],
        ["id"],
        source_schema="core",
        referent_schema="core",
        ondelete="CASCADE",
    )

    # Backfill template_version_id from existing template_group_id rows
    op.execute(
        sa.text(
            """
            UPDATE core.checklist_template_checkpoints AS cp
            SET template_version_id = grp.template_version_id
            FROM core.checklist_template_groups AS grp
            WHERE cp.template_group_id = grp.id
              AND cp.template_version_id IS NULL
            """
        )
    )

    op.alter_column(
        "checklist_template_checkpoints",
        "template_version_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
        schema="core",
    )
    op.alter_column(
        "checklist_template_checkpoints",
        "template_group_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
        schema="core",
    )

    # Compatibility trigger: legacy inserts with template_group_id auto-fill template_version_id
    op.execute(
        sa.text(
            """
            CREATE OR REPLACE FUNCTION core.sync_checklist_checkpoint_version_id()
            RETURNS TRIGGER AS $$
            BEGIN
                IF NEW.template_version_id IS NULL AND NEW.template_group_id IS NOT NULL THEN
                    SELECT template_version_id INTO NEW.template_version_id
                    FROM core.checklist_template_groups
                    WHERE id = NEW.template_group_id;
                END IF;
                RETURN NEW;
            END;
            $$ LANGUAGE plpgsql;
            """
        )
    )
    op.execute(
        sa.text(
            """
            CREATE TRIGGER trg_sync_checklist_checkpoint_version_id
            BEFORE INSERT OR UPDATE ON core.checklist_template_checkpoints
            FOR EACH ROW
            EXECUTE FUNCTION core.sync_checklist_checkpoint_version_id();
            """
        )
    )

    op.create_index(
        "ix_checklist_template_checkpoints_version_order",
        "checklist_template_checkpoints",
        ["template_version_id", "display_order"],
        unique=False,
        schema="core",
    )
    op.create_index(
        "uq_checklist_checkpoints_flat_version_code",
        "checklist_template_checkpoints",
        ["template_version_id", "code"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("template_group_id IS NULL"),
    )
    op.create_index(
        "uq_checklist_checkpoints_flat_version_order",
        "checklist_template_checkpoints",
        ["template_version_id", "display_order"],
        unique=True,
        schema="core",
        postgresql_where=sa.text("template_group_id IS NULL"),
    )

    # 3. Idempotently seed the 9 activity-based Checklists (119 checkpoints) for existing orgs
    conn = op.get_bind()
    _seed_existing_organizations(conn)


def downgrade() -> None:
    # Remove flat-only seeded checklists & flat checkpoints before restoring NOT NULL group FK
    op.execute(
        sa.text(
            """
            DELETE FROM core.checklist_templates
            WHERE is_system_seeded = TRUE
            """
        )
    )
    op.execute(
        sa.text(
            """
            DELETE FROM core.checklist_template_checkpoints
            WHERE template_group_id IS NULL
            """
        )
    )

    op.drop_index(
        "uq_checklist_checkpoints_flat_version_order",
        table_name="checklist_template_checkpoints",
        schema="core",
    )
    op.drop_index(
        "uq_checklist_checkpoints_flat_version_code",
        table_name="checklist_template_checkpoints",
        schema="core",
    )
    op.drop_index(
        "ix_checklist_template_checkpoints_version_order",
        table_name="checklist_template_checkpoints",
        schema="core",
    )

    op.execute(
        sa.text(
            "DROP TRIGGER IF EXISTS trg_sync_checklist_checkpoint_version_id "
            "ON core.checklist_template_checkpoints;"
        )
    )
    op.execute(
        sa.text("DROP FUNCTION IF EXISTS core.sync_checklist_checkpoint_version_id();")
    )

    op.alter_column(
        "checklist_template_checkpoints",
        "template_group_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
        schema="core",
    )
    op.drop_constraint(
        "fk_checklist_template_checkpoints_version",
        "checklist_template_checkpoints",
        schema="core",
        type_="foreignkey",
    )
    op.drop_column(
        "checklist_template_checkpoints",
        "template_version_id",
        schema="core",
    )

    op.drop_index(
        "uq_checklist_templates_org_source_group",
        table_name="checklist_templates",
        schema="core",
    )
    op.drop_constraint(
        "fk_checklist_templates_source_group_catalog",
        "checklist_templates",
        schema="core",
        type_="foreignkey",
    )
    op.drop_column("checklist_templates", "is_system_seeded", schema="core")
    op.drop_column("checklist_templates", "source_group_catalog_id", schema="core")

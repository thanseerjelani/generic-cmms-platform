"""checklist_catalogue_and_templates

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-08 14:25:00.000000

Phase 1 MaintOps Checklist Catalogue, Templates and Immutable Versions:
- Creates PostgreSQL sequence ``core.checklist_template_code_seq`` for
  canonical ``CHK-000001`` template codes.
- Creates six tables in schema ``core``:
  1. ``core.checklist_group_catalog`` (global standard maintenance groups)
  2. ``core.checkpoint_library_items`` (global reusable checkpoint library)
  3. ``core.checklist_templates`` (organization-scoped template identity)
  4. ``core.checklist_template_versions`` (DRAFT/PUBLISHED/RETIRED snapshots)
  5. ``core.checklist_template_groups`` (ordered groups per version)
  6. ``core.checklist_template_checkpoints`` (ordered checkpoints per group)
- Idempotently seeds exactly 9 canonical groups and 119 checkpoint library rows
  from ``01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md`` with ZERO frequency data.
- Idempotently seeds the 8 Phase 1 Checklist permissions and grants them to
  built-in ADMIN, MANAGER, SUPERVISOR, and TECHNICIAN roles.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.modules.checklists.catalogue_seed_data import (
    STANDARD_CHECKLIST_GROUPS,
    STANDARD_CHECKPOINT_LIBRARY_ITEMS,
)
from app.modules.checklists.permissions import BUILTIN_ROLE_CHECKLIST_GRANTS

# revision identifiers, used by Alembic.
revision: str = "0030"
down_revision: str | Sequence[str] | None = "0029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Phase 1 Checklist permissions:
# (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
PHASE1_CHECKLIST_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "checklists.catalogue.view",
        "checklists",
        "catalogue",
        "view",
        "View standard checklist group catalogue and checkpoint library",
        True,
    ),
    (
        "checklists.catalogue.manage",
        "checklists",
        "catalogue",
        "manage",
        "Manage checklist group catalogue and checkpoint library entries",
        True,
    ),
    (
        "checklists.templates.view",
        "checklists",
        "templates",
        "view",
        "View organization checklist templates, versions, and previews",
        True,
    ),
    (
        "checklists.templates.create",
        "checklists",
        "templates",
        "create",
        "Create new checklist templates and draft versions",
        True,
    ),
    (
        "checklists.templates.update_draft",
        "checklists",
        "templates",
        "update_draft",
        "Edit draft checklist template metadata, groups, checkpoints, and ordering",
        True,
    ),
    (
        "checklists.templates.publish",
        "checklists",
        "templates",
        "publish",
        "Publish validated draft checklist template versions into immutable snapshots",
        True,
    ),
    (
        "checklists.templates.retire",
        "checklists",
        "templates",
        "retire",
        "Retire checklist templates and published template versions",
        True,
    ),
    (
        "checklists.templates.compare_versions",
        "checklists",
        "templates",
        "compare_versions",
        "Compare two versions of a checklist template",
        True,
    ),
)


def upgrade() -> None:
    """Create Phase 1 checklist tables, sequence, canonical catalogue seed, and RBAC grants."""
    conn = op.get_bind()

    # ── 1. Sequence for immutable template codes (CHK-000001) ────────────────
    op.execute(
        sa.text(
            "CREATE SEQUENCE IF NOT EXISTS core.checklist_template_code_seq "
            "START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;"
        )
    )

    # ── 2. core.checklist_group_catalog ──────────────────────────────────────
    op.create_table(
        "checklist_group_catalog",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("code", sa.String(length=80), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False),
        sa.Column(
            "is_system",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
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
        sa.CheckConstraint("btrim(code) <> ''", name="ck_checklist_group_catalog_code_not_empty"),
        sa.CheckConstraint(
            "code = upper(btrim(code))",
            name="ck_checklist_group_catalog_code_upper_trimmed",
        ),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_checklist_group_catalog_name_not_empty"),
        sa.CheckConstraint("name = btrim(name)", name="ck_checklist_group_catalog_name_trimmed"),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_checklist_group_catalog_display_order_positive",
        ),
        sa.UniqueConstraint("code", name="uq_checklist_group_catalog_code"),
        sa.UniqueConstraint("name", name="uq_checklist_group_catalog_name"),
        sa.UniqueConstraint("display_order", name="uq_checklist_group_catalog_display_order"),
        schema="core",
    )
    op.create_index(
        "ix_checklist_group_catalog_active_order",
        "checklist_group_catalog",
        ["is_active", "display_order"],
        schema="core",
    )

    # ── 3. core.checkpoint_library_items ─────────────────────────────────────
    op.create_table(
        "checkpoint_library_items",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "group_catalog_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_group_catalog.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("code", sa.String(length=80), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("source_document", sa.String(length=255), nullable=True),
        sa.Column("source_pages", sa.String(length=255), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False),
        sa.Column(
            "validation_state",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'APPROVED_FOR_TEMPLATE'"),
        ),
        sa.Column(
            "is_system",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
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
        sa.CheckConstraint("btrim(code) <> ''", name="ck_checkpoint_library_items_code_not_empty"),
        sa.CheckConstraint(
            "code = upper(btrim(code))",
            name="ck_checkpoint_library_items_code_upper_trimmed",
        ),
        sa.CheckConstraint(
            "btrim(description) <> ''",
            name="ck_checkpoint_library_items_description_not_empty",
        ),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_checkpoint_library_items_display_order_positive",
        ),
        sa.CheckConstraint(
            "validation_state IN ('UNREVIEWED', 'REVIEWED', 'APPROVED_FOR_TEMPLATE')",
            name="ck_checkpoint_library_items_validation_state_valid",
        ),
        sa.UniqueConstraint("code", name="uq_checkpoint_library_items_code"),
        sa.UniqueConstraint(
            "group_catalog_id",
            "display_order",
            name="uq_checkpoint_library_items_group_order",
        ),
        schema="core",
    )
    op.create_index(
        "ix_checkpoint_library_items_group_active",
        "checkpoint_library_items",
        ["group_catalog_id", "is_active", "display_order"],
        schema="core",
    )

    # ── 4. core.checklist_templates ──────────────────────────────────────────
    op.create_table(
        "checklist_templates",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("template_code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("current_published_version_id", sa.Uuid(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column("retired_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "retired_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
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
            "btrim(template_code) <> ''",
            name="ck_checklist_templates_template_code_not_empty",
        ),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_checklist_templates_name_not_empty"),
        sa.CheckConstraint("name = btrim(name)", name="ck_checklist_templates_name_trimmed"),
        sa.UniqueConstraint("template_code", name="uq_checklist_templates_code"),
        schema="core",
    )
    op.create_index(
        "uq_checklist_templates_org_name_lower",
        "checklist_templates",
        ["organization_id", sa.text("lower(btrim(name))")],
        unique=True,
        schema="core",
    )
    op.create_index(
        "ix_checklist_templates_organization_id",
        "checklist_templates",
        ["organization_id"],
        schema="core",
    )
    op.create_index(
        "ix_checklist_templates_org_active",
        "checklist_templates",
        ["organization_id", "is_active"],
        schema="core",
    )

    # ── 5. core.checklist_template_versions ──────────────────────────────────
    op.create_table(
        "checklist_template_versions",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "template_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_templates.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column(
            "state",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'DRAFT'"),
        ),
        sa.Column("title_snapshot", sa.String(length=160), nullable=False),
        sa.Column("description_snapshot", sa.Text(), nullable=True),
        sa.Column("change_summary", sa.Text(), nullable=True),
        sa.Column("content_hash", sa.String(length=64), nullable=True),
        sa.Column(
            "source_version_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_template_versions.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "published_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("retired_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "retired_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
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
            "version_number >= 1",
            name="ck_checklist_template_versions_version_number_positive",
        ),
        sa.CheckConstraint(
            "state IN ('DRAFT', 'PUBLISHED', 'RETIRED')",
            name="ck_checklist_template_versions_state_valid",
        ),
        sa.CheckConstraint(
            "btrim(title_snapshot) <> ''",
            name="ck_checklist_template_versions_title_snapshot_not_empty",
        ),
        sa.CheckConstraint(
            "(state <> 'PUBLISHED') OR (content_hash IS NOT NULL AND published_at IS NOT NULL)",
            name="ck_checklist_template_versions_published_requires_hash_and_timestamp",
        ),
        sa.UniqueConstraint(
            "template_id",
            "version_number",
            name="uq_checklist_template_versions_template_ver",
        ),
        schema="core",
    )
    op.create_index(
        "uq_checklist_template_versions_single_draft",
        "checklist_template_versions",
        ["template_id"],
        unique=True,
        postgresql_where=sa.text("state = 'DRAFT'"),
        schema="core",
    )
    op.create_index(
        "ix_checklist_template_versions_template_state",
        "checklist_template_versions",
        ["template_id", "state"],
        schema="core",
    )

    # Add deferred circular FK checklist_templates.current_published_version_id -> versions.id
    op.create_foreign_key(
        "fk_checklist_templates_current_published_version",
        "checklist_templates",
        "checklist_template_versions",
        ["current_published_version_id"],
        ["id"],
        source_schema="core",
        referent_schema="core",
        ondelete="SET NULL",
    )

    # ── 6. core.checklist_template_groups ────────────────────────────────────
    op.create_table(
        "checklist_template_groups",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "template_version_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_template_versions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "group_catalog_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_group_catalog.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("group_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("display_order", sa.Integer(), nullable=False),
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
            "btrim(group_name_snapshot) <> ''",
            name="ck_checklist_template_groups_group_name_snapshot_not_empty",
        ),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_checklist_template_groups_display_order_positive",
        ),
        sa.UniqueConstraint(
            "template_version_id",
            "group_catalog_id",
            name="uq_checklist_template_groups_version_catalog",
        ),
        sa.UniqueConstraint(
            "template_version_id",
            "display_order",
            name="uq_checklist_template_groups_version_order",
            deferrable=True,
            initially="DEFERRED",
        ),
        schema="core",
    )
    op.create_index(
        "ix_checklist_template_groups_version_order",
        "checklist_template_groups",
        ["template_version_id", "display_order"],
        schema="core",
    )

    # ── 7. core.checklist_template_checkpoints ───────────────────────────────
    op.create_table(
        "checklist_template_checkpoints",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "template_group_id",
            sa.Uuid(),
            sa.ForeignKey("core.checklist_template_groups.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "source_library_item_id",
            sa.Uuid(),
            sa.ForeignKey("core.checkpoint_library_items.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("code", sa.String(length=80), nullable=False),
        sa.Column("prompt_snapshot", sa.Text(), nullable=False),
        sa.Column("response_type", sa.String(length=20), nullable=False),
        sa.Column(
            "is_required",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column("display_order", sa.Integer(), nullable=False),
        sa.Column("instructions", sa.Text(), nullable=True),
        sa.Column("unit", sa.String(length=40), nullable=True),
        sa.Column("expected_value", sa.String(length=120), nullable=True),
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
            "btrim(code) <> ''",
            name="ck_checklist_template_checkpoints_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(prompt_snapshot) <> ''",
            name="ck_checklist_template_checkpoints_prompt_snapshot_not_empty",
        ),
        sa.CheckConstraint(
            "response_type IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="ck_checklist_template_checkpoints_response_type_valid",
        ),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_checklist_template_checkpoints_display_order_positive",
        ),
        sa.UniqueConstraint(
            "template_group_id",
            "code",
            name="uq_checklist_template_checkpoints_group_code",
        ),
        sa.UniqueConstraint(
            "template_group_id",
            "display_order",
            name="uq_checklist_template_checkpoints_group_order",
            deferrable=True,
            initially="DEFERRED",
        ),
        schema="core",
    )
    op.create_index(
        "ix_checklist_template_checkpoints_group_order",
        "checklist_template_checkpoints",
        ["template_group_id", "display_order"],
        schema="core",
    )
    op.create_index(
        "ix_checklist_template_checkpoints_source_item",
        "checklist_template_checkpoints",
        ["source_library_item_id"],
        schema="core",
    )

    # ── 8. Seed 9 Canonical Groups (idempotent) ──────────────────────────────
    group_insert = sa.text(
        """
        INSERT INTO core.checklist_group_catalog (
            code, name, description, display_order, is_system, is_active
        )
        VALUES (
            :code, :name, :description, :display_order, TRUE, TRUE
        )
        ON CONFLICT (code) DO NOTHING;
        """
    )
    for group in STANDARD_CHECKLIST_GROUPS:
        conn.execute(
            group_insert,
            {
                "code": group.code,
                "name": group.name,
                "description": group.description,
                "display_order": group.display_order,
            },
        )

    # ── 9. Seed 119 Canonical Checkpoint Library Rows (idempotent, no frequency) ──
    item_insert = sa.text(
        """
        INSERT INTO core.checkpoint_library_items (
            group_catalog_id,
            code,
            description,
            source_document,
            source_pages,
            display_order,
            validation_state,
            is_system,
            is_active
        )
        SELECT
            g.id,
            :code,
            :description,
            :source_document,
            :source_pages,
            :display_order,
            'APPROVED_FOR_TEMPLATE',
            TRUE,
            TRUE
        FROM core.checklist_group_catalog g
        WHERE g.code = :group_code
        ON CONFLICT (code) DO NOTHING;
        """
    )
    for item in STANDARD_CHECKPOINT_LIBRARY_ITEMS:
        conn.execute(
            item_insert,
            {
                "group_code": item.group_code,
                "code": item.code,
                "description": item.description,
                "source_document": item.source_document,
                "source_pages": item.source_pages,
                "display_order": item.display_order,
            },
        )

    # ── 10. Seed 8 Phase 1 Checklist Permissions (idempotent) ────────────────
    perm_insert = sa.text(
        """
        INSERT INTO core.permissions (
            code, module_code, resource_code, action_code, description,
            assignable_to_custom_roles
        )
        VALUES (
            :code, :module_code, :resource_code, :action_code, :description,
            :assignable
        )
        ON CONFLICT (code) DO NOTHING;
        """
    )
    for code, mod, res, act, desc, assignable in PHASE1_CHECKLIST_PERMISSIONS:
        conn.execute(
            perm_insert,
            {
                "code": code,
                "module_code": mod,
                "resource_code": res,
                "action_code": act,
                "description": desc,
                "assignable": assignable,
            },
        )

    # ── 11. Built-In Role Grants (ADMIN, MANAGER, SUPERVISOR, TECHNICIAN) ────
    grant_insert = sa.text(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r
        JOIN core.permissions p ON p.code = :perm_code
        WHERE r.code = :role_code
          AND r.is_system = TRUE
          AND r.organization_id IS NULL
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )
    for role_code, perm_codes in BUILTIN_ROLE_CHECKLIST_GRANTS.items():
        for perm_code in perm_codes:
            conn.execute(
                grant_insert,
                {"role_code": role_code, "perm_code": perm_code},
            )


def downgrade() -> None:
    """Revoke Phase 1 Checklist permissions and drop Phase 1 checklist tables and sequence."""
    conn = op.get_bind()

    # 1. Revoke and delete Phase 1 Checklist permissions
    delete_grants = sa.text(
        """
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code = :perm_code
        );
        """
    )
    delete_perm = sa.text("DELETE FROM core.permissions WHERE code = :perm_code;")
    for perm_code, *_ in PHASE1_CHECKLIST_PERMISSIONS:
        conn.execute(delete_grants, {"perm_code": perm_code})
        conn.execute(delete_perm, {"perm_code": perm_code})

    # 2. Drop checklist_template_checkpoints
    op.drop_index(
        "ix_checklist_template_checkpoints_source_item",
        table_name="checklist_template_checkpoints",
        schema="core",
    )
    op.drop_index(
        "ix_checklist_template_checkpoints_group_order",
        table_name="checklist_template_checkpoints",
        schema="core",
    )
    op.drop_table("checklist_template_checkpoints", schema="core")

    # 3. Drop checklist_template_groups
    op.drop_index(
        "ix_checklist_template_groups_version_order",
        table_name="checklist_template_groups",
        schema="core",
    )
    op.drop_table("checklist_template_groups", schema="core")

    # 4. Drop circular FK before dropping versions & templates
    op.drop_constraint(
        "fk_checklist_templates_current_published_version",
        "checklist_templates",
        schema="core",
        type_="foreignkey",
    )

    # 5. Drop checklist_template_versions
    op.drop_index(
        "ix_checklist_template_versions_template_state",
        table_name="checklist_template_versions",
        schema="core",
    )
    op.drop_index(
        "uq_checklist_template_versions_single_draft",
        table_name="checklist_template_versions",
        schema="core",
    )
    op.drop_table("checklist_template_versions", schema="core")

    # 6. Drop checklist_templates
    op.drop_index(
        "ix_checklist_templates_org_active",
        table_name="checklist_templates",
        schema="core",
    )
    op.drop_index(
        "ix_checklist_templates_organization_id",
        table_name="checklist_templates",
        schema="core",
    )
    op.drop_index(
        "uq_checklist_templates_org_name_lower",
        table_name="checklist_templates",
        schema="core",
    )
    op.drop_table("checklist_templates", schema="core")

    # 7. Drop checkpoint_library_items
    op.drop_index(
        "ix_checkpoint_library_items_group_active",
        table_name="checkpoint_library_items",
        schema="core",
    )
    op.drop_table("checkpoint_library_items", schema="core")

    # 8. Drop checklist_group_catalog
    op.drop_index(
        "ix_checklist_group_catalog_active_order",
        table_name="checklist_group_catalog",
        schema="core",
    )
    op.drop_table("checklist_group_catalog", schema="core")

    # 9. Drop sequence
    op.execute(sa.text("DROP SEQUENCE IF EXISTS core.checklist_template_code_seq;"))

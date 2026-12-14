"""inventory_stock_requests

Revision ID: 0044
Revises: 0043
Create Date: 2026-12-14 11:20:00.000000

Technician inventory request workflow:
- Creates inventory.stock_requests for pending/approved/rejected tool requests.
- Seeds inventory.requests.create and inventory.requests.review.
- Grants technicians catalogue view plus request create.
- Grants ADMIN and MANAGER request review.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0044"
down_revision: str | Sequence[str] | None = "0043"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

REQUEST_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "inventory.requests.create",
        "inventory",
        "requests",
        "create",
        "Create technician inventory stock requests",
        True,
    ),
    (
        "inventory.requests.review",
        "inventory",
        "requests",
        "review",
        "Approve or reject technician inventory stock requests",
        True,
    ),
)

TECHNICIAN_GRANTS: tuple[str, ...] = (
    "inventory.materials.view",
    "inventory.stock.view",
    "inventory.requests.create",
)

REVIEWER_GRANTS: tuple[str, ...] = (
    "inventory.requests.create",
    "inventory.requests.review",
)


def upgrade() -> None:
    """Create stock request table and grant request permissions."""
    op.create_table(
        "stock_requests",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("material_id", sa.Uuid(), nullable=False),
        sa.Column("requested_by_user_id", sa.Uuid(), nullable=False),
        sa.Column("quantity", sa.Numeric(14, 3), nullable=False),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'PENDING'"),
            nullable=False,
        ),
        sa.Column("reviewed_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("quantity > 0", name="ck_stock_requests_quantity_positive"),
        sa.CheckConstraint(
            "status IN ('PENDING', 'APPROVED', 'REJECTED')",
            name="ck_stock_requests_status",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["core.organizations.id"],
            name="fk_stock_requests_organization_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["material_id"],
            ["inventory.materials.id"],
            name="fk_stock_requests_material_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["requested_by_user_id"],
            ["core.users.id"],
            name="fk_stock_requests_requested_by_user_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"],
            ["core.users.id"],
            name="fk_stock_requests_reviewed_by_user_id",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_stock_requests"),
        schema="inventory",
    )
    op.create_index(
        "ix_stock_requests_organization_id",
        "stock_requests",
        ["organization_id"],
        schema="inventory",
    )
    op.create_index(
        "ix_stock_requests_org_status",
        "stock_requests",
        ["organization_id", "status"],
        schema="inventory",
    )
    op.create_index(
        "ix_stock_requests_requester",
        "stock_requests",
        ["requested_by_user_id"],
        schema="inventory",
    )
    op.create_index(
        "ix_stock_requests_material",
        "stock_requests",
        ["material_id"],
        schema="inventory",
    )

    conn = op.get_bind()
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
    for code, mod, res, act, desc, assignable in REQUEST_PERMISSIONS:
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
    for perm_code in TECHNICIAN_GRANTS:
        conn.execute(grant_insert, {"role_code": "TECHNICIAN", "perm_code": perm_code})
    for role_code in ("ADMIN", "MANAGER"):
        for perm_code in REVIEWER_GRANTS:
            conn.execute(grant_insert, {"role_code": role_code, "perm_code": perm_code})


def downgrade() -> None:
    """Drop stock request table and remove request permissions/grants."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions
            WHERE permission_id IN (
                SELECT id FROM core.permissions
                WHERE code IN (
                    'inventory.requests.create',
                    'inventory.requests.review'
                )
            );
            """
        )
    )
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions
            WHERE role_id IN (
                SELECT id FROM core.roles
                WHERE code = 'TECHNICIAN'
                  AND is_system = TRUE
                  AND organization_id IS NULL
            )
              AND permission_id IN (
                SELECT id FROM core.permissions
                WHERE code IN ('inventory.materials.view', 'inventory.stock.view')
            );
            """
        )
    )
    conn.execute(
        sa.text(
            """
            DELETE FROM core.permissions
            WHERE code IN (
                'inventory.requests.create',
                'inventory.requests.review'
            );
            """
        )
    )
    op.drop_index("ix_stock_requests_material", table_name="stock_requests", schema="inventory")
    op.drop_index("ix_stock_requests_requester", table_name="stock_requests", schema="inventory")
    op.drop_index("ix_stock_requests_org_status", table_name="stock_requests", schema="inventory")
    op.drop_index(
        "ix_stock_requests_organization_id", table_name="stock_requests", schema="inventory"
    )
    op.drop_table("stock_requests", schema="inventory")

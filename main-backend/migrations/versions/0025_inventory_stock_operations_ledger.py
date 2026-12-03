"""inventory_stock_operations_ledger

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-03 10:15:00.000000

Stage I-3 Migration (Global Stock Operations Ledger Enhancements):
- Extends existing `inventory.inventory_transactions` (no duplicate ledger) with:
  1. `adjustment_direction` VARCHAR(10) — NULL for RECEIPT/ISSUE/RETURN;
     required ('INCREASE' | 'DECREASE') for ADJUSTMENT.
  2. `quantity_delta` NUMERIC(14,4) — signed stock change, never zero,
     checked for exact sign consistency with transaction_type & adjustment_direction.
  3. `balance_after` NUMERIC(14,4) — non-negative global balance snapshot after tx.
  4. `reference_text` VARCHAR(120) — optional operational reference.
  5. `idempotency_key` VARCHAR(128) — nullable, with partial unique index on
     (organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL.
- Safely inspects and deterministically backfills any existing rows, verifying
  running balances and ledger-to-stock_balance reconciliation before applying
  NOT NULL and check constraints. Fails safely if existing data cannot reconcile.
- Strictly excludes transfers, sites/locations, reservations, Work Orders,
  SAP/ABC, and cost columns.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0025"
down_revision: str | Sequence[str] | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add Stage I-3 stock operation columns, backfill & reconcile, then enforce constraints."""
    conn = op.get_bind()

    # ── 1. Add columns as nullable first for safe deterministic backfill ──────
    op.add_column(
        "inventory_transactions",
        sa.Column("adjustment_direction", sa.String(10), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "inventory_transactions",
        sa.Column("quantity_delta", sa.Numeric(14, 4), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "inventory_transactions",
        sa.Column("balance_after", sa.Numeric(14, 4), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "inventory_transactions",
        sa.Column("reference_text", sa.String(120), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "inventory_transactions",
        sa.Column("idempotency_key", sa.String(128), nullable=True),
        schema="inventory",
    )

    # ── 2. Inspect existing transactions & backfill deterministically ─────────
    existing_count = conn.execute(
        sa.text("SELECT count(*) FROM inventory.inventory_transactions;")
    ).scalar_one()

    if existing_count > 0:
        # Fail safely if pre-existing ADJUSTMENT rows lack an explicit direction
        ambiguous_adjustments = conn.execute(
            sa.text(
                "SELECT count(*) FROM inventory.inventory_transactions "
                "WHERE transaction_type = 'ADJUSTMENT' AND adjustment_direction IS NULL;"
            )
        ).scalar_one()
        if ambiguous_adjustments > 0:
            raise RuntimeError(
                f"Migration 0022 aborted: found {ambiguous_adjustments} existing ADJUSTMENT "
                "transaction(s) without an adjustment_direction; cannot backfill deterministically."
            )

        # Backfill signed quantity_delta for RECEIPT, RETURN, and ISSUE
        conn.execute(
            sa.text(
                """
                UPDATE inventory.inventory_transactions
                SET quantity_delta = CASE
                    WHEN transaction_type IN ('RECEIPT', 'RETURN') THEN quantity
                    WHEN transaction_type = 'ISSUE' THEN -quantity
                    ELSE NULL
                END;
                """
            )
        )

        # Backfill deterministic running balance_after ordered by creation & tx number
        conn.execute(
            sa.text(
                """
                WITH running AS (
                    SELECT
                        id,
                        SUM(quantity_delta) OVER (
                            PARTITION BY material_id
                            ORDER BY created_at ASC, transaction_number ASC, id ASC
                            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                        ) AS computed_balance
                    FROM inventory.inventory_transactions
                )
                UPDATE inventory.inventory_transactions AS t
                SET balance_after = r.computed_balance
                FROM running AS r
                WHERE t.id = r.id;
                """
            )
        )

        # Verify no negative running balances exist
        negative_snapshots = conn.execute(
            sa.text(
                "SELECT count(*) FROM inventory.inventory_transactions "
                "WHERE balance_after < 0 OR quantity_delta IS NULL OR balance_after IS NULL;"
            )
        ).scalar_one()
        if negative_snapshots > 0:
            raise RuntimeError(
                f"Migration 0022 aborted: {negative_snapshots} existing transaction(s) produced "
                "negative or null running balance snapshots."
            )

        # Reconcile cumulative ledger deltas against inventory.stock_balances.on_hand_quantity
        mismatches = conn.execute(
            sa.text(
                """
                WITH ledger_totals AS (
                    SELECT material_id, SUM(quantity_delta) AS ledger_sum
                    FROM inventory.inventory_transactions
                    GROUP BY material_id
                )
                SELECT sb.material_id, sb.on_hand_quantity, COALESCE(lt.ledger_sum, 0) AS ledger_sum
                FROM inventory.stock_balances sb
                LEFT JOIN ledger_totals lt ON lt.material_id = sb.material_id
                WHERE sb.on_hand_quantity <> COALESCE(lt.ledger_sum, 0);
                """
            )
        ).all()
        if mismatches:
            raise RuntimeError(
                "Migration 0022 aborted: existing inventory.stock_balances does not reconcile "
                f"with inventory.inventory_transactions for {len(mismatches)} material(s)."
            )

    # ── 3. Enforce NOT NULL on quantity_delta and balance_after ──────────────
    op.alter_column(
        "inventory_transactions",
        "quantity_delta",
        existing_type=sa.Numeric(14, 4),
        nullable=False,
        schema="inventory",
    )
    op.alter_column(
        "inventory_transactions",
        "balance_after",
        existing_type=sa.Numeric(14, 4),
        nullable=False,
        schema="inventory",
    )

    # ── 4. Add consistency and integrity check constraints ───────────────────
    op.create_check_constraint(
        "ck_inventory_transactions_adjustment_direction",
        "inventory_transactions",
        "(transaction_type = 'ADJUSTMENT' AND adjustment_direction IN ('INCREASE', 'DECREASE')) "
        "OR (transaction_type IN ('RECEIPT', 'ISSUE', 'RETURN') AND adjustment_direction IS NULL)",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_inventory_transactions_quantity_delta_nonzero",
        "inventory_transactions",
        "quantity_delta <> 0",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_inventory_transactions_quantity_delta_consistency",
        "inventory_transactions",
        "(transaction_type IN ('RECEIPT', 'RETURN') AND quantity_delta = quantity) "
        "OR (transaction_type = 'ISSUE' AND quantity_delta = -quantity) "
        "OR (transaction_type = 'ADJUSTMENT' AND adjustment_direction = 'INCREASE' "
        "AND quantity_delta = quantity) "
        "OR (transaction_type = 'ADJUSTMENT' AND adjustment_direction = 'DECREASE' "
        "AND quantity_delta = -quantity)",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_inventory_transactions_balance_after_non_negative",
        "inventory_transactions",
        "balance_after >= 0",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_inventory_transactions_reference_trimmed",
        "inventory_transactions",
        "reference_text IS NULL OR "
        "(btrim(reference_text) <> '' AND reference_text = btrim(reference_text))",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_inventory_transactions_idempotency_key_trimmed",
        "inventory_transactions",
        "idempotency_key IS NULL OR "
        "(btrim(idempotency_key) <> '' AND idempotency_key = btrim(idempotency_key))",
        schema="inventory",
    )

    # ── 5. Partial unique index for retry-safe scoped idempotency ────────────
    op.create_index(
        "uq_inventory_transactions_org_idempotency_key",
        "inventory_transactions",
        ["organization_id", "idempotency_key"],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
        schema="inventory",
    )


def downgrade() -> None:
    """Remove Stage I-3 stock operation constraints, index, and columns."""
    op.drop_index(
        "uq_inventory_transactions_org_idempotency_key",
        table_name="inventory_transactions",
        schema="inventory",
    )

    op.drop_constraint(
        "ck_inventory_transactions_idempotency_key_trimmed",
        "inventory_transactions",
        type_="check",
        schema="inventory",
    )
    op.drop_constraint(
        "ck_inventory_transactions_reference_trimmed",
        "inventory_transactions",
        type_="check",
        schema="inventory",
    )
    op.drop_constraint(
        "ck_inventory_transactions_balance_after_non_negative",
        "inventory_transactions",
        type_="check",
        schema="inventory",
    )
    op.drop_constraint(
        "ck_inventory_transactions_quantity_delta_consistency",
        "inventory_transactions",
        type_="check",
        schema="inventory",
    )
    op.drop_constraint(
        "ck_inventory_transactions_quantity_delta_nonzero",
        "inventory_transactions",
        type_="check",
        schema="inventory",
    )
    op.drop_constraint(
        "ck_inventory_transactions_adjustment_direction",
        "inventory_transactions",
        type_="check",
        schema="inventory",
    )

    op.drop_column("inventory_transactions", "idempotency_key", schema="inventory")
    op.drop_column("inventory_transactions", "reference_text", schema="inventory")
    op.drop_column("inventory_transactions", "balance_after", schema="inventory")
    op.drop_column("inventory_transactions", "quantity_delta", schema="inventory")
    op.drop_column("inventory_transactions", "adjustment_direction", schema="inventory")

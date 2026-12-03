"""SQLAlchemy model for immutable Parts Inventory Transaction Ledger."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.inventory.models.unit_of_measure import UnitOfMeasure


class InventoryTransaction(Base):
    """Append-only auditable ledger of global stock changes.

    Posted transactions must never be updated or hard-deleted; corrections
    must be recorded as compensating transactions.
    Strictly excludes site/warehouse, transfer, reservation, Work Order, and cost columns.
    """

    __tablename__ = "inventory_transactions"
    __table_args__ = (
        UniqueConstraint("transaction_number", name="uq_inventory_transactions_number"),
        CheckConstraint("btrim(transaction_number) <> ''", name="number_not_empty"),
        CheckConstraint(
            "transaction_type IN ('RECEIPT', 'ISSUE', 'RETURN', 'ADJUSTMENT')",
            name="type",
        ),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("btrim(reason_code) <> ''", name="reason_code_not_empty"),
        CheckConstraint(
            "(transaction_type = 'ADJUSTMENT' "
            "AND adjustment_direction IN ('INCREASE', 'DECREASE')) "
            "OR (transaction_type IN ('RECEIPT', 'ISSUE', 'RETURN') "
            "AND adjustment_direction IS NULL)",
            name="adjustment_direction",
        ),
        CheckConstraint("quantity_delta <> 0", name="quantity_delta_nonzero"),
        CheckConstraint(
            "(transaction_type IN ('RECEIPT', 'RETURN') AND quantity_delta = quantity) "
            "OR (transaction_type = 'ISSUE' AND quantity_delta = -quantity) "
            "OR (transaction_type = 'ADJUSTMENT' AND adjustment_direction = 'INCREASE' "
            "AND quantity_delta = quantity) "
            "OR (transaction_type = 'ADJUSTMENT' AND adjustment_direction = 'DECREASE' "
            "AND quantity_delta = -quantity)",
            name="quantity_delta_consistency",
        ),
        CheckConstraint("balance_after >= 0", name="balance_after_non_negative"),
        CheckConstraint(
            "reference_text IS NULL OR "
            "(btrim(reference_text) <> '' AND reference_text = btrim(reference_text))",
            name="reference_trimmed",
        ),
        CheckConstraint(
            "idempotency_key IS NULL OR "
            "(btrim(idempotency_key) <> '' AND idempotency_key = btrim(idempotency_key))",
            name="idempotency_key_trimmed",
        ),
        Index(
            "ix_inventory_transactions_org_material_created",
            "organization_id",
            "material_id",
            "created_at",
        ),
        Index("ix_inventory_transactions_material_id", "material_id"),
        Index(
            "uq_inventory_transactions_org_idempotency_key",
            "organization_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
        {"schema": "inventory"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    transaction_number: Mapped[str] = mapped_column(String(40), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="RESTRICT"),
        nullable=False,
    )
    material_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
        nullable=False,
    )
    transaction_type: Mapped[str] = mapped_column(String(20), nullable=False)
    adjustment_direction: Mapped[str | None] = mapped_column(String(10), nullable=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    unit_of_measure_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.units_of_measure.id", ondelete="RESTRICT"),
        nullable=False,
    )
    reason_code: Mapped[str] = mapped_column(String(40), nullable=False)
    reason_text: Mapped[str | None] = mapped_column(String(500), nullable=True)
    reference_text: Mapped[str | None] = mapped_column(String(120), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    unit_of_measure: Mapped[UnitOfMeasure] = relationship("UnitOfMeasure", lazy="selectin")

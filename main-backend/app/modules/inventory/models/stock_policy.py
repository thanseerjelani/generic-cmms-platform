"""SQLAlchemy model for Parts Inventory Global Stock Policies."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Numeric,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.inventory.models.material import Material


class StockPolicy(Base):
    """Optional global stock threshold configuration per Material.

    Enforces UNIQUE(material_id), non-negative thresholds, and
    maximum_quantity >= minimum_quantity when both are supplied.
    """

    __tablename__ = "stock_policies"
    __table_args__ = (
        UniqueConstraint("material_id", name="uq_stock_policies_material_id"),
        CheckConstraint(
            "minimum_quantity IS NULL OR minimum_quantity >= 0",
            name="minimum_non_negative",
        ),
        CheckConstraint(
            "maximum_quantity IS NULL OR maximum_quantity >= 0",
            name="maximum_non_negative",
        ),
        CheckConstraint(
            "reorder_point IS NULL OR reorder_point >= 0",
            name="reorder_non_negative",
        ),
        CheckConstraint(
            "safety_stock IS NULL OR safety_stock >= 0",
            name="safety_non_negative",
        ),
        CheckConstraint(
            "minimum_quantity IS NULL OR maximum_quantity IS NULL "
            "OR maximum_quantity >= minimum_quantity",
            name="max_gte_min",
        ),
        {"schema": "inventory"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    material_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
        nullable=False,
    )
    minimum_quantity: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    maximum_quantity: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    reorder_point: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    safety_stock: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    updated_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    material: Mapped[Material] = relationship("Material", back_populates="stock_policy")

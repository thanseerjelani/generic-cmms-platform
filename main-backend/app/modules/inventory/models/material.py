"""SQLAlchemy model for Parts Inventory Material Master."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.inventory.enums import InventoryType, MaterialType

if TYPE_CHECKING:
    from app.modules.inventory.models.material_category import MaterialCategory
    from app.modules.inventory.models.stock_balance import StockBalance
    from app.modules.inventory.models.stock_policy import StockPolicy
    from app.modules.inventory.models.unit_of_measure import UnitOfMeasure


class Material(Base):
    """Canonical Material Master record in Parts Inventory V1.

    Strictly excludes cost, SAP, ABC classification, site/storage locations,
    and Work Order references.
    """

    __tablename__ = "materials"
    __table_args__ = (
        UniqueConstraint("material_code", name="uq_materials_material_code"),
        CheckConstraint("btrim(material_code) <> ''", name="material_code_not_empty"),
        CheckConstraint("btrim(material_name) <> ''", name="material_name_not_empty"),
        CheckConstraint("material_name = btrim(material_name)", name="material_name_trimmed"),
        CheckConstraint("inventory_type IN ('INTERNAL', 'EXTERNAL')", name="inventory_type"),
        CheckConstraint(
            "material_type IN ("
            "'SPARE_PART', 'TOOL', 'RAW_MATERIAL', 'CONSUMABLE', "
            "'NON_CONSUMABLE', 'CHEMICAL', 'LUBRICANT', 'OTHER'"
            ")",
            name="material_type",
        ),
        CheckConstraint("weight IS NULL OR weight >= 0", name="weight_non_negative"),
        CheckConstraint(
            "lead_time_days IS NULL OR lead_time_days >= 0",
            name="lead_time_non_negative",
        ),
        CheckConstraint(
            "minimum_order_quantity IS NULL OR minimum_order_quantity > 0",
            name="moq_positive",
        ),
        Index("ix_materials_organization_id", "organization_id"),
        Index("ix_materials_org_active", "organization_id", "is_active"),
        Index("ix_materials_org_category", "organization_id", "category_id"),
        Index("ix_materials_org_type", "organization_id", "material_type"),
        Index("ix_materials_org_inventory_type", "organization_id", "inventory_type"),
        Index("ix_materials_org_name_lower", "organization_id", text("lower(material_name)")),
        {"schema": "inventory"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    material_code: Mapped[str] = mapped_column(String(40), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="RESTRICT"),
        nullable=False,
    )
    material_name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    inventory_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=InventoryType.INTERNAL.value,
        server_default=text("'INTERNAL'"),
    )
    category_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.material_categories.id", ondelete="RESTRICT"),
        nullable=False,
    )
    material_type: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=MaterialType.SPARE_PART.value,
        server_default=text("'SPARE_PART'"),
    )
    unit_of_measure_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.units_of_measure.id", ondelete="RESTRICT"),
        nullable=False,
    )
    weight: Mapped[Decimal | None] = mapped_column(Numeric(12, 3), nullable=True)
    weight_unit_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.units_of_measure.id", ondelete="RESTRICT"),
        nullable=False,
    )
    dimensions: Mapped[str | None] = mapped_column(String(100), nullable=True)
    lead_time_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    minimum_order_quantity: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 4),
        nullable=True,
    )
    technical_specifications: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB,
        nullable=True,
    )
    is_critical: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    is_repairable: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    is_hazardous: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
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

    # Relationships
    category: Mapped[MaterialCategory] = relationship(
        "MaterialCategory",
        foreign_keys=[category_id],
        lazy="selectin",
    )
    unit_of_measure: Mapped[UnitOfMeasure] = relationship(
        "UnitOfMeasure",
        foreign_keys=[unit_of_measure_id],
        lazy="selectin",
    )
    weight_unit: Mapped[UnitOfMeasure] = relationship(
        "UnitOfMeasure",
        foreign_keys=[weight_unit_id],
        lazy="selectin",
    )
    stock_balance: Mapped[StockBalance | None] = relationship(
        "StockBalance",
        back_populates="material",
        uselist=False,
        lazy="selectin",
    )
    stock_policy: Mapped[StockPolicy | None] = relationship(
        "StockPolicy",
        back_populates="material",
        uselist=False,
        lazy="selectin",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "material_name" in kwargs and isinstance(kwargs["material_name"], str):
            kwargs["material_name"] = kwargs["material_name"].strip()
        if "description" in kwargs and isinstance(kwargs["description"], str):
            cleaned_desc = kwargs["description"].strip()
            kwargs["description"] = cleaned_desc or None
        if "dimensions" in kwargs and isinstance(kwargs["dimensions"], str):
            cleaned_dim = kwargs["dimensions"].strip()
            kwargs["dimensions"] = cleaned_dim or None
        kwargs.setdefault("inventory_type", InventoryType.INTERNAL.value)
        kwargs.setdefault("material_type", MaterialType.SPARE_PART.value)
        kwargs.setdefault("is_critical", False)
        kwargs.setdefault("is_repairable", False)
        kwargs.setdefault("is_hazardous", False)
        kwargs.setdefault("is_active", True)
        super().__init__(**kwargs)

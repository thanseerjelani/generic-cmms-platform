"""SQLAlchemy model for the Asset Master entity."""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.assets.enums import AssetLevel, AssetStatus

if TYPE_CHECKING:
    from app.modules.assets.models.asset_attachment import AssetAttachment
    from app.modules.assets.models.asset_category import AssetCategory
    from app.modules.assets.models.asset_status_history import AssetStatusHistory
    from app.modules.identity.models import Department, Organization
    from app.modules.locations.models.location import Location


class Asset(Base):
    """Asset Master entity representing physical and logical plant assets."""

    __tablename__ = "assets"
    __table_args__ = (
        CheckConstraint("parent_asset_id != id", name="parent_not_self"),
        CheckConstraint("trim(name) <> ''", name="name_not_empty"),
        CheckConstraint(
            "asset_level IN ('UNASSIGNED', 'COMPONENT', 'EQUIPMENT', "
            "'STATION', 'LINE', 'AREA', 'PLANT')",
            name="asset_level",
        ),
        CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED')",
            name="status",
        ),
        CheckConstraint(
            "criticality_rating IS NULL OR criticality_rating IN "
            "('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')",
            name="criticality_rating",
        ),
        CheckConstraint(
            "year_of_manufacture IS NULL OR "
            "(year_of_manufacture >= 1900 AND year_of_manufacture <= 2100)",
            name="year_of_manufacture",
        ),
        CheckConstraint(
            "planned_production_time_hours IS NULL OR planned_production_time_hours >= 0",
            name="planned_production_time",
        ),
        CheckConstraint(
            "ideal_cycle_time_minutes IS NULL OR ideal_cycle_time_minutes >= 0",
            name="ideal_cycle_time",
        ),
        CheckConstraint(
            "design_capacity IS NULL OR design_capacity >= 0",
            name="design_capacity",
        ),
        CheckConstraint(
            "design_capacity IS NULL OR capacity_unit IS NOT NULL",
            name="capacity_unit_required",
        ),
        Index("uq_assets_asset_code_lower", text("lower(asset_code)"), unique=True),
        Index("ix_assets_organization_id", "organization_id"),
        Index("ix_assets_category_id", "category_id"),
        Index("ix_assets_parent_asset_id", "parent_asset_id"),
        Index("ix_assets_location_id", "location_id"),
        Index("ix_assets_department_id", "department_id"),
        Index("ix_assets_status", "status"),
        Index("ix_assets_asset_level", "asset_level"),
        Index("ix_assets_criticality_rating", "criticality_rating"),
        Index("ix_assets_archived_at", "archived_at"),
        {"schema": "core"},
    )

    # Identity and organization
    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="RESTRICT"),
        nullable=False,
    )
    asset_code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Classification and hierarchy
    category_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.asset_categories.id", ondelete="RESTRICT"),
        nullable=True,
    )
    asset_level: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=AssetLevel.UNASSIGNED.value,
        server_default=text(f"'{AssetLevel.UNASSIGNED.value}'"),
    )
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=AssetStatus.ACTIVE.value,
        server_default=text(f"'{AssetStatus.ACTIVE.value}'"),
    )
    parent_asset_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.assets.id", ondelete="RESTRICT"),
        nullable=True,
    )

    # Physical Location and Department
    location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.locations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    department_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.departments.id", ondelete="SET NULL"),
        nullable=True,
    )

    # Equipment Details
    manufacturer: Mapped[str | None] = mapped_column(String(120), nullable=True)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    serial_number: Mapped[str | None] = mapped_column(String(120), nullable=True)
    year_of_manufacture: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    criticality_rating: Mapped[str | None] = mapped_column(String(20), nullable=True)

    # Dates and Timeline (purely manual fields, not auto-synced)
    installation_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    commissioning_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    last_maintenance_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    next_maintenance_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    # Maintenance Information
    maintenance_type: Mapped[str | None] = mapped_column(String(50), nullable=True)

    # Performance Metrics
    planned_production_time_hours: Mapped[Decimal | None] = mapped_column(
        Numeric(10, 2), nullable=True
    )
    ideal_cycle_time_minutes: Mapped[Decimal | None] = mapped_column(
        Numeric(10, 2), nullable=True
    )
    design_capacity: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2), nullable=True
    )
    capacity_unit: Mapped[str | None] = mapped_column(String(40), nullable=True)

    # Technical Specifications (multiline text, no JSONB engine in V1)
    technical_specifications: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Audit and Archival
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
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # Relationships
    organization: Mapped[Organization] = relationship("Organization", lazy="selectin")
    category: Mapped[AssetCategory | None] = relationship(
        "AssetCategory",
        back_populates="assets",
        lazy="selectin",
    )
    parent: Mapped[Asset | None] = relationship(
        "Asset",
        remote_side=[id],
        back_populates="children",
        lazy="selectin",
    )
    children: Mapped[list[Asset]] = relationship(
        "Asset",
        back_populates="parent",
        lazy="selectin",
    )
    location: Mapped[Location | None] = relationship("Location", lazy="selectin")
    department: Mapped[Department | None] = relationship(
        "Department",
        foreign_keys=[department_id],
        lazy="selectin",
    )
    status_history: Mapped[list[AssetStatusHistory]] = relationship(
        "AssetStatusHistory",
        back_populates="asset",
        cascade="all, delete-orphan",
        order_by="desc(AssetStatusHistory.changed_at)",
    )
    attachments: Mapped[list[AssetAttachment]] = relationship(
        "AssetAttachment",
        back_populates="asset",
        cascade="all, delete-orphan",
        lazy="selectin",
        order_by="AssetAttachment.sort_order",
    )

    def __init__(self, **kwargs: Any) -> None:
        kwargs.setdefault("asset_level", AssetLevel.UNASSIGNED.value)
        kwargs.setdefault("status", AssetStatus.ACTIVE.value)
        super().__init__(**kwargs)


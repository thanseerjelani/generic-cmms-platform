"""SQLAlchemy model for Asset Categories."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.assets.models.asset import Asset
    from app.modules.identity.models import Organization


class AssetCategory(Base):
    """Asset Category for classifying assets within an organization."""

    __tablename__ = "asset_categories"
    __table_args__ = (
        CheckConstraint("trim(name) <> ''", name="name_not_empty"),
        CheckConstraint("name = trim(name)", name="name_trimmed"),
        Index(
            "uq_asset_categories_org_name_lower",
            "organization_id",
            text("lower(btrim(name))"),
            unique=True,
        ),
        Index("ix_asset_categories_organization_id", "organization_id"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    is_system_defined: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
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
    assets: Mapped[list[Asset]] = relationship("Asset", back_populates="category")

    def __init__(self, **kwargs: Any) -> None:
        if "name" in kwargs and isinstance(kwargs["name"], str):
            kwargs["name"] = kwargs["name"].strip()
        kwargs.setdefault("is_active", True)
        kwargs.setdefault("is_system_defined", False)
        super().__init__(**kwargs)

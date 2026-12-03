"""SQLAlchemy model for Material-to-Asset compatibility relationships (Stage I-4)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.assets.models.asset import Asset
    from app.modules.inventory.models.material import Material


class MaterialCompatibleAsset(Base):
    """Many-to-many link associating a Material with a compatible plant Asset."""

    __tablename__ = "material_compatible_assets"
    __table_args__ = (
        UniqueConstraint(
            "material_id",
            "asset_id",
            name="uq_material_compatible_assets_material_asset",
        ),
        CheckConstraint(
            "compatibility_note IS NULL OR "
            "(btrim(compatibility_note) <> '' AND compatibility_note = btrim(compatibility_note))",
            name="ck_material_compatible_assets_note_trimmed",
        ),
        Index("ix_material_compatible_assets_org_material", "organization_id", "material_id"),
        Index("ix_material_compatible_assets_org_asset", "organization_id", "asset_id"),
        {"schema": "inventory"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="RESTRICT"),
        nullable=False,
    )
    material_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.materials.id", ondelete="CASCADE"),
        nullable=False,
    )
    asset_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.assets.id", ondelete="RESTRICT"),
        nullable=False,
    )
    compatibility_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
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

    material: Mapped[Material] = relationship("Material", lazy="selectin")
    asset: Mapped[Asset] = relationship("Asset", lazy="selectin")

    def __init__(self, **kwargs: Any) -> None:
        if "compatibility_note" in kwargs and isinstance(kwargs["compatibility_note"], str):
            cleaned = kwargs["compatibility_note"].strip()
            kwargs["compatibility_note"] = cleaned or None
        super().__init__(**kwargs)

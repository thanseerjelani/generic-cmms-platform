"""SQLAlchemy model for Parts Inventory Material Categories."""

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
    from app.modules.identity.models import Organization


class MaterialCategory(Base):
    """Organization-scoped Material Category for Parts Inventory classification.

    Categories are deactivated (``is_active = False``) rather than hard-deleted
    so material references remain intact.
    """

    __tablename__ = "material_categories"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        CheckConstraint("name = btrim(name)", name="name_trimmed"),
        Index(
            "uq_material_categories_org_name_lower",
            "organization_id",
            text("lower(btrim(name))"),
            unique=True,
        ),
        Index("ix_material_categories_organization_id", "organization_id"),
        Index("ix_material_categories_org_active", "organization_id", "is_active"),
        {"schema": "inventory"},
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

    organization: Mapped[Organization] = relationship("Organization", lazy="selectin")

    def __init__(self, **kwargs: Any) -> None:
        if "name" in kwargs and isinstance(kwargs["name"], str):
            kwargs["name"] = kwargs["name"].strip()
        if "description" in kwargs and isinstance(kwargs["description"], str):
            cleaned_desc = kwargs["description"].strip()
            kwargs["description"] = cleaned_desc or None
        kwargs.setdefault("is_active", True)
        super().__init__(**kwargs)

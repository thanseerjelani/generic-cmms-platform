"""SQLAlchemy model for Asset Status History."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import (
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
    from app.modules.identity.models import Organization, User


class AssetStatusHistory(Base):
    """Immutable log of operational status transitions for an Asset."""

    __tablename__ = "asset_status_history"
    __table_args__ = (
        CheckConstraint(
            "previous_status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED') "
            "AND new_status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED')",
            name="status_history_statuses",
        ),
        CheckConstraint("previous_status <> new_status", name="status_history_transition_distinct"),
        Index("ix_asset_status_history_asset_id_changed_at", "asset_id", text("changed_at DESC")),
        Index("ix_asset_status_history_organization_id", "organization_id"),
        Index("ix_asset_status_history_changed_by_user_id", "changed_by_user_id"),
        {"schema": "core"},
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
    asset_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.assets.id", ondelete="CASCADE"),
        nullable=False,
    )
    previous_status: Mapped[str] = mapped_column(String(30), nullable=False)
    new_status: Mapped[str] = mapped_column(String(30), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    changed_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    # Relationships
    asset: Mapped[Asset] = relationship("Asset", back_populates="status_history")
    organization: Mapped[Organization] = relationship("Organization", lazy="selectin")
    changed_by_user: Mapped[User | None] = relationship(
        "User",
        foreign_keys=[changed_by_user_id],
        lazy="selectin",
    )

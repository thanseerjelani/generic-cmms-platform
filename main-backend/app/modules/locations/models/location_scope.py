"""SQLAlchemy model for User Location Scopes (Subtree Access Control)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.identity.models import User
    from app.modules.locations.models.location import Location


class UserLocationScope(Base):
    """User Location Access Scope defining subtree access boundaries."""

    __tablename__ = "user_location_scopes"
    __table_args__ = (
        Index("ix_user_location_scopes_user", "user_id"),
        Index("ix_user_location_scopes_location", "location_id"),
        {"schema": "core"},
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.locations.id", ondelete="CASCADE"),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )

    # Relationships
    user: Mapped[User] = relationship(
        "User",
        foreign_keys=[user_id],
        lazy="selectin",
    )
    location: Mapped[Location] = relationship(
        "Location",
        foreign_keys=[location_id],
        lazy="selectin",
    )
    created_by: Mapped[User | None] = relationship(
        "User",
        foreign_keys=[created_by_user_id],
        lazy="selectin",
    )


"""SQLAlchemy models for Location Types and Transition Matrix."""

from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base


class LocationType(Base):
    """Location type classification (e.g. Site, Plant, Area, Building, Floor, Zone, Room)."""

    __tablename__ = "location_types"
    __table_args__ = ({"schema": "core"},)

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_root_type: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    is_site_level: Mapped[bool] = mapped_column(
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
    sort_order: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )

    # Allowed child transitions where this type is the parent
    allowed_child_transitions: Mapped[list[LocationTypeTransition]] = relationship(
        "LocationTypeTransition",
        foreign_keys="[LocationTypeTransition.parent_type_id]",
        back_populates="parent_type",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    # Allowed parent transitions where this type is the child
    allowed_parent_transitions: Mapped[list[LocationTypeTransition]] = relationship(
        "LocationTypeTransition",
        foreign_keys="[LocationTypeTransition.child_type_id]",
        back_populates="child_type",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class LocationTypeTransition(Base):
    """Permitted parent-to-child location type transition (allowed-rows-only convention)."""

    __tablename__ = "location_type_transitions"
    __table_args__ = ({"schema": "core"},)

    parent_type_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.location_types.id", ondelete="CASCADE"),
        primary_key=True,
    )
    child_type_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.location_types.id", ondelete="CASCADE"),
        primary_key=True,
    )

    parent_type: Mapped[LocationType] = relationship(
        "LocationType",
        foreign_keys=[parent_type_id],
        back_populates="allowed_child_transitions",
    )
    child_type: Mapped[LocationType] = relationship(
        "LocationType",
        foreign_keys=[child_type_id],
        back_populates="allowed_parent_transitions",
    )


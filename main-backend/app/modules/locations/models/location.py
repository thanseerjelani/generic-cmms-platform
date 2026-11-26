"""SQLAlchemy models for Locations, Team Assignments, and Document Attachments."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.attachments.models.file_object import FileObject
from app.modules.identity.models import Department, Team
from app.modules.locations.models.location_type import LocationType


class Location(Base):
    """Recursive Location entity representing physical and logical hierarchy."""

    __tablename__ = "locations"
    __table_args__ = (
        CheckConstraint("parent_location_id != id", name="ck_locations_parent_not_self"),
        CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')",
            name="ck_locations_status",
        ),
        Index("uq_locations_location_code_lower", text("lower(location_code)"), unique=True),
        Index("ix_locations_parent_location_id", "parent_location_id"),
        Index("ix_locations_type_status", "location_type_id", "status"),
        Index("ix_locations_status", "status"),
        Index("ix_locations_department_id", "department_id"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    location_code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    location_type_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.location_types.id", ondelete="RESTRICT"),
        nullable=False,
    )
    parent_location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.locations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="ACTIVE",
        server_default=text("'ACTIVE'"),
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    timezone: Mapped[str | None] = mapped_column(String(64), nullable=True)
    department_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.departments.id", ondelete="SET NULL"),
        nullable=True,
    )
    barcode_value: Mapped[str | None] = mapped_column(String(160), nullable=True)
    sort_order: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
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
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # Relationships
    location_type: Mapped[LocationType] = relationship("LocationType", lazy="selectin")
    department: Mapped[Department | None] = relationship(
        "Department",
        foreign_keys=[department_id],
        lazy="selectin",
    )
    parent: Mapped[Location | None] = relationship(
        "Location",
        remote_side=[id],
        back_populates="children",
    )
    children: Mapped[list[Location]] = relationship(
        "Location",
        back_populates="parent",
    )
    team_assignments: Mapped[list[LocationTeamAssignment]] = relationship(
        "LocationTeamAssignment",
        back_populates="location",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    attachments: Mapped[list[LocationAttachment]] = relationship(
        "LocationAttachment",
        back_populates="location",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class LocationTeamAssignment(Base):
    """Team responsibility assignment to a location (PRIMARY or SUPPORTING)."""

    __tablename__ = "location_team_assignments"
    __table_args__ = (
        CheckConstraint(
            "responsibility_type IN ('PRIMARY', 'SUPPORTING')",
            name="ck_location_teams_responsibility",
        ),
        Index(
            "uq_location_team_primary",
            "location_id",
            unique=True,
            postgresql_where=text("responsibility_type = 'PRIMARY'"),
        ),
        Index("ix_location_team_assignments_team_id", "team_id"),
        {"schema": "core"},
    )

    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.locations.id", ondelete="CASCADE"),
        primary_key=True,
    )
    team_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.teams.id", ondelete="CASCADE"),
        primary_key=True,
    )
    responsibility_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="SUPPORTING",
        server_default=text("'SUPPORTING'"),
    )

    # Relationships
    location: Mapped[Location] = relationship("Location", back_populates="team_assignments")
    team: Mapped[Team] = relationship("Team", lazy="selectin")


class LocationAttachment(Base):
    """Association linking a Location to a FileObject."""

    __tablename__ = "location_attachments"
    __table_args__ = (
        Index("uq_location_attachments_loc_file", "location_id", "file_object_id", unique=True),
        Index("ix_location_attachments_location_id", "location_id"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.locations.id", ondelete="CASCADE"),
        nullable=False,
    )
    file_object_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.file_objects.id", ondelete="CASCADE"),
        nullable=False,
    )
    category: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="DOCUMENT",
        server_default=text("'DOCUMENT'"),
    )
    caption: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    # Relationships
    location: Mapped[Location] = relationship("Location", back_populates="attachments")
    file_object: Mapped[FileObject] = relationship("FileObject", lazy="selectin")


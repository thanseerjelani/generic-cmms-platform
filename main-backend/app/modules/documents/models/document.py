"""SQLAlchemy model for Document Management linking Documents to FileObjects."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.attachments.models.file_object import FileObject
    from app.modules.identity.models import User


class Document(Base):
    """Document entity for storing various file types (PDF, DOC, images, etc.)."""

    __tablename__ = "documents"
    __table_args__ = (
        Index("uq_documents_file", "file_object_id", unique=True),
        Index("ix_documents_organization_id", "organization_id"),
        Index("ix_documents_uploaded_by", "uploaded_by"),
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
    file_object_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.file_objects.id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="GENERAL",
        server_default=text("'GENERAL'"),
    )
    tags: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON array of tags
    uploaded_by: Mapped[UUID] = mapped_column(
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
    file_object: Mapped[FileObject] = relationship(
        "FileObject",
        lazy="selectin",
        back_populates="documents",
    )
    uploader: Mapped[User | None] = relationship(
        "User",
        foreign_keys=[uploaded_by],
        lazy="joined",
    )

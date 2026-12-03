"""SQLAlchemy models for File Objects and PostgreSQL BYTEA Binary Storage."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, LargeBinary, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.documents.models.document import Document
    from app.modules.identity.models import User


class FileObject(Base):
    """File metadata entity representing stored documents and images."""

    __tablename__ = "file_objects"
    __table_args__ = ({"schema": "core"},)

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    checksum_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    # Relationships
    content: Mapped[FileContent] = relationship(
        "FileContent",
        back_populates="file_object",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    uploader: Mapped[User | None] = relationship(
        "User",
        foreign_keys=[uploaded_by_user_id],
        lazy="joined",
    )
    documents: Mapped[list[Document]] = relationship(
        "Document",
        back_populates="file_object",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class FileContent(Base):
    """PostgreSQL BYTEA storage for raw document and image binary content."""

    __tablename__ = "file_contents"
    __table_args__ = ({"schema": "core"},)

    file_object_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.file_objects.id", ondelete="CASCADE"),
        primary_key=True,
    )
    binary_data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)

    file_object: Mapped[FileObject] = relationship("FileObject", back_populates="content")


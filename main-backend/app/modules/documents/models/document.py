"""SQLAlchemy models for Document Management linking Documents to FileObjects and Assets."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.assets.models.asset import Asset
    from app.modules.attachments.models.file_object import FileObject
    from app.modules.identity.models import User
    from app.modules.vendors.models.vendor import Vendor


class DocumentAsset(Base):
    """Association table linking documents to related assets."""

    __tablename__ = "document_assets"
    __table_args__ = (
        Index("ix_document_assets_asset_id", "asset_id"),
        {"schema": "core"},
    )

    document_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.documents.id", ondelete="CASCADE"),
        primary_key=True,
    )
    asset_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.assets.id", ondelete="CASCADE"),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    document: Mapped[Document] = relationship(
        "Document",
        back_populates="document_assets",
    )
    asset: Mapped[Asset] = relationship(
        "Asset",
        lazy="selectin",
    )


class Document(Base):
    """Document entity for storing various file types (PDF, DOCX, XLSX, images, etc.)."""

    __tablename__ = "documents"
    __table_args__ = (
        Index("uq_documents_file", "file_object_id", unique=True),
        Index("ix_documents_organization_id", "organization_id"),
        Index("ix_documents_uploaded_by", "uploaded_by"),
        Index("ix_documents_document_type", "document_type"),
        Index("ix_documents_assigned_user_id", "assigned_user_id"),
        Index("ix_documents_vendor_id", "vendor_id"),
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
    document_type: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="OTHER",
        server_default=text("'OTHER'"),
    )
    tags: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON array of tags
    uploaded_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    assigned_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    vendor_id: Mapped[UUID | None] = mapped_column(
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
        lazy="selectin",
    )
    assigned_user: Mapped[User | None] = relationship(
        "User",
        foreign_keys=[assigned_user_id],
        lazy="selectin",
    )
    vendor: Mapped[Vendor | None] = relationship(
        "Vendor",
        primaryjoin="Document.vendor_id == Vendor.id",
        foreign_keys=[vendor_id],
        lazy="selectin",
        viewonly=True,
    )
    document_assets: Mapped[list[DocumentAsset]] = relationship(
        "DocumentAsset",
        back_populates="document",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )

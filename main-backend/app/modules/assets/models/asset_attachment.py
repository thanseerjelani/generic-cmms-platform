"""SQLAlchemy model for Asset Document Attachments linking Assets to FileObjects."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.assets.models.asset import Asset
    from app.modules.attachments.models.file_object import FileObject


class AssetAttachment(Base):
    """Association linking an Asset to a FileObject (document/drawing/manual)."""

    __tablename__ = "asset_attachments"
    __table_args__ = (
        Index("uq_asset_attachments_asset_file", "asset_id", "file_object_id", unique=True),
        Index("ix_asset_attachments_asset_id", "asset_id"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    asset_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.assets.id", ondelete="CASCADE"),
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
    asset: Mapped[Asset] = relationship("Asset", back_populates="attachments")
    file_object: Mapped[FileObject] = relationship("FileObject", lazy="selectin")

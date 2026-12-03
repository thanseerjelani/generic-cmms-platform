"""SQLAlchemy model for Material document links to shared core.file_objects (Stage I-4)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.attachments.models.file_object import FileObject
    from app.modules.inventory.models.material import Material


class MaterialDocument(Base):
    """Association linking a Material to a shared core.file_objects document.

    Uses ``ON DELETE RESTRICT`` on ``file_object_id`` so a shared file object cannot
    be deleted while still referenced by a Material.
    """

    __tablename__ = "material_documents"
    __table_args__ = (
        UniqueConstraint(
            "material_id",
            "file_object_id",
            name="uq_material_documents_material_file",
        ),
        CheckConstraint(
            "btrim(document_type) <> '' AND document_type = btrim(document_type)",
            name="ck_material_documents_type_trimmed",
        ),
        CheckConstraint(
            "caption IS NULL OR (btrim(caption) <> '' AND caption = btrim(caption))",
            name="ck_material_documents_caption_trimmed",
        ),
        CheckConstraint(
            "sort_order >= 0",
            name="ck_material_documents_sort_order_non_negative",
        ),
        Index("ix_material_documents_org_material", "organization_id", "material_id"),
        Index("ix_material_documents_file_object_id", "file_object_id"),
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
    file_object_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.file_objects.id", ondelete="RESTRICT"),
        nullable=False,
    )
    document_type: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="DOCUMENT",
        server_default=text("'DOCUMENT'"),
    )
    caption: Mapped[str | None] = mapped_column(String(500), nullable=True)
    sort_order: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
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
    file_object: Mapped[FileObject] = relationship("FileObject", lazy="selectin")

    def __init__(self, **kwargs: Any) -> None:
        if "document_type" in kwargs and isinstance(kwargs["document_type"], str):
            cleaned_type = kwargs["document_type"].strip()
            kwargs["document_type"] = cleaned_type or "DOCUMENT"
        else:
            kwargs.setdefault("document_type", "DOCUMENT")
        if "caption" in kwargs and isinstance(kwargs["caption"], str):
            cleaned_caption = kwargs["caption"].strip()
            kwargs["caption"] = cleaned_caption or None
        kwargs.setdefault("sort_order", 0)
        super().__init__(**kwargs)

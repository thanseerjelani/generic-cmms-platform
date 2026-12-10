"""SQLAlchemy models for the global Checklist Group Catalogue and Checkpoint Library.

Tables (schema ``core``):
- ``core.checklist_group_catalog``: Global shared standard maintenance groups (9 canonical groups).
- ``core.checkpoint_library_items``: Global shared reusable checkpoint library (119 canonical rows).

STRICT PHASE 1 RULE:
Neither table contains any frequency, interval, recurrence, or
``source_frequency_note`` column.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.checklists.enums import LibraryValidationState


class ChecklistGroupCatalog(Base):
    """Global standard maintenance group definition."""

    __tablename__ = "checklist_group_catalog"
    __table_args__ = (
        CheckConstraint("btrim(code) <> ''", name="code_not_empty"),
        CheckConstraint("code = upper(btrim(code))", name="code_upper_trimmed"),
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        CheckConstraint("name = btrim(name)", name="name_trimmed"),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        UniqueConstraint("code", name="uq_checklist_group_catalog_code"),
        UniqueConstraint("name", name="uq_checklist_group_catalog_name"),
        UniqueConstraint("display_order", name="uq_checklist_group_catalog_display_order"),
        Index("ix_checklist_group_catalog_active_order", "is_active", "display_order"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(80), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_system: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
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

    library_items: Mapped[list[CheckpointLibraryItem]] = relationship(
        "CheckpointLibraryItem",
        back_populates="group",
        order_by="CheckpointLibraryItem.display_order",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "code" in kwargs and isinstance(kwargs["code"], str):
            kwargs["code"] = kwargs["code"].strip().upper()
        if "name" in kwargs and isinstance(kwargs["name"], str):
            kwargs["name"] = kwargs["name"].strip()
        if "description" in kwargs and isinstance(kwargs["description"], str):
            cleaned = kwargs["description"].strip()
            kwargs["description"] = cleaned or None
        kwargs.setdefault("is_system", True)
        kwargs.setdefault("is_active", True)
        super().__init__(**kwargs)


class CheckpointLibraryItem(Base):
    """Global reusable checkpoint library entry associated with a standard group.

    Preserves exact source wording and source document/page provenance while
    strictly excluding all frequency/recurrence data.
    """

    __tablename__ = "checkpoint_library_items"
    __table_args__ = (
        CheckConstraint("btrim(code) <> ''", name="code_not_empty"),
        CheckConstraint("code = upper(btrim(code))", name="code_upper_trimmed"),
        CheckConstraint("btrim(description) <> ''", name="description_not_empty"),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        CheckConstraint(
            "validation_state IN ('UNREVIEWED', 'REVIEWED', 'APPROVED_FOR_TEMPLATE')",
            name="validation_state_valid",
        ),
        UniqueConstraint("code", name="uq_checkpoint_library_items_code"),
        UniqueConstraint(
            "group_catalog_id",
            "display_order",
            name="uq_checkpoint_library_items_group_order",
        ),
        Index(
            "ix_checkpoint_library_items_group_active",
            "group_catalog_id",
            "is_active",
            "display_order",
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    group_catalog_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.checklist_group_catalog.id", ondelete="RESTRICT"),
        nullable=False,
    )
    code: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    source_document: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_pages: Mapped[str | None] = mapped_column(String(255), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)
    validation_state: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=LibraryValidationState.APPROVED_FOR_TEMPLATE.value,
        server_default=text("'APPROVED_FOR_TEMPLATE'"),
    )
    is_system: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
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

    group: Mapped[ChecklistGroupCatalog] = relationship(
        "ChecklistGroupCatalog",
        back_populates="library_items",
        lazy="selectin",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "code" in kwargs and isinstance(kwargs["code"], str):
            kwargs["code"] = kwargs["code"].strip().upper()
        if "description" in kwargs and isinstance(kwargs["description"], str):
            kwargs["description"] = kwargs["description"].strip()
        if "source_document" in kwargs and isinstance(kwargs["source_document"], str):
            cleaned_doc = kwargs["source_document"].strip()
            kwargs["source_document"] = cleaned_doc or None
        if "source_pages" in kwargs and isinstance(kwargs["source_pages"], str):
            cleaned_pages = kwargs["source_pages"].strip()
            kwargs["source_pages"] = cleaned_pages or None
        kwargs.setdefault("validation_state", LibraryValidationState.APPROVED_FOR_TEMPLATE.value)
        kwargs.setdefault("is_system", True)
        kwargs.setdefault("is_active", True)
        super().__init__(**kwargs)

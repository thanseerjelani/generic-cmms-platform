"""SQLAlchemy models for technician tool defect issue reports."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.attachments.models.file_object import FileObject
    from app.modules.identity.models import User
    from app.modules.inventory.models.material import Material
    from app.modules.inventory.models.stock_request import StockRequest


class ToolIssue(Base):
    """Defect/issue report against an accepted stock request quantity."""

    __tablename__ = "tool_issues"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_tool_issues_quantity_positive"),
        CheckConstraint(
            "status IN ('PENDING', 'ACCEPTED', 'REJECTED')",
            name="ck_tool_issues_status",
        ),
        Index("ix_tool_issues_organization_id", "organization_id"),
        Index("ix_tool_issues_org_status", "organization_id", "status"),
        Index("ix_tool_issues_stock_request_id", "stock_request_id"),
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
    stock_request_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.stock_requests.id", ondelete="CASCADE"),
        nullable=False,
    )
    material_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
        nullable=False,
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    custom_category: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="PENDING",
        server_default=text("'PENDING'"),
    )
    reported_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    reviewed_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    stock_request: Mapped[StockRequest] = relationship(
        "StockRequest",
        back_populates="tool_issues",
        foreign_keys=[stock_request_id],
        lazy="selectin",
    )
    material: Mapped[Material] = relationship(
        "Material",
        foreign_keys=[material_id],
        lazy="selectin",
    )
    reported_by: Mapped[User] = relationship(
        "User",
        foreign_keys=[reported_by_user_id],
        lazy="selectin",
    )
    reviewed_by: Mapped[User | None] = relationship(
        "User",
        foreign_keys=[reviewed_by_user_id],
        lazy="selectin",
    )
    attachments: Mapped[list[ToolIssueAttachment]] = relationship(
        "ToolIssueAttachment",
        back_populates="tool_issue",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class ToolIssueAttachment(Base):
    """File blob linked to a tool issue report."""

    __tablename__ = "tool_issue_attachments"
    __table_args__ = (
        UniqueConstraint(
            "tool_issue_id",
            "file_object_id",
            name="uq_tool_issue_attachments_issue_file",
        ),
        Index("ix_tool_issue_attachments_issue_id", "tool_issue_id"),
        {"schema": "inventory"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    tool_issue_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.tool_issues.id", ondelete="CASCADE"),
        nullable=False,
    )
    file_object_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.file_objects.id", ondelete="RESTRICT"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    tool_issue: Mapped[ToolIssue] = relationship(
        "ToolIssue",
        back_populates="attachments",
        foreign_keys=[tool_issue_id],
    )
    file_object: Mapped[FileObject] = relationship(
        "FileObject",
        foreign_keys=[file_object_id],
        lazy="selectin",
    )

"""SQLAlchemy model for technician inventory stock requests."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Numeric, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.modules.identity.models import User
    from app.modules.inventory.models.material import Material
    from app.modules.inventory.models.tool_issue import ToolIssue


class StockRequest(Base):
    """Technician tool/material request awaiting admin approval."""

    __tablename__ = "stock_requests"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="stock_request_quantity_positive"),
        CheckConstraint(
            "status IN ('PENDING', 'APPROVED', 'REJECTED', 'RETURNED')",
            name="stock_request_status",
        ),
        CheckConstraint("returned_quantity >= 0", name="stock_request_returned_non_negative"),
        CheckConstraint("collected_quantity >= 0", name="stock_request_collected_non_negative"),
        CheckConstraint("issue_quantity >= 0", name="stock_request_issue_non_negative"),
        CheckConstraint(
            "collected_quantity <= returned_quantity",
            name="stock_request_collected_not_above_returned",
        ),
        Index("ix_stock_requests_organization_id", "organization_id"),
        Index("ix_stock_requests_org_status", "organization_id", "status"),
        Index("ix_stock_requests_requester", "requested_by_user_id"),
        Index("ix_stock_requests_material", "material_id"),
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
        ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
        nullable=False,
    )
    requested_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False)
    purpose_of_use: Mapped[str | None] = mapped_column(Text, nullable=True)
    returned_quantity: Mapped[Decimal] = mapped_column(
        Numeric(14, 3),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    collected_quantity: Mapped[Decimal] = mapped_column(
        Numeric(14, 3),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    issue_quantity: Mapped[Decimal] = mapped_column(
        Numeric(14, 3),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    return_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    returned_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    returned_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    collected_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    collected_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="PENDING",
        server_default=text("'PENDING'"),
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

    material: Mapped[Material] = relationship("Material", foreign_keys=[material_id], lazy="selectin")
    requested_by: Mapped[User] = relationship(
        "User", foreign_keys=[requested_by_user_id], lazy="selectin"
    )
    reviewed_by: Mapped[User | None] = relationship(
        "User", foreign_keys=[reviewed_by_user_id], lazy="selectin"
    )
    returned_by: Mapped[User | None] = relationship(
        "User", foreign_keys=[returned_by_user_id], lazy="selectin"
    )
    collected_by: Mapped[User | None] = relationship(
        "User", foreign_keys=[collected_by_user_id], lazy="selectin"
    )
    tool_issues: Mapped[list[ToolIssue]] = relationship(
        "ToolIssue",
        back_populates="stock_request",
        lazy="selectin",
    )

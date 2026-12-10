"""SQLAlchemy ORM models for Work Order Checkpoint Execution Responses & Evidence (Stage 5.1)."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.work_orders.enums import CheckpointResponseStatus

if TYPE_CHECKING:
    from app.modules.attachments.models.file_object import FileObject
    from app.modules.work_orders.models.work_order import WorkOrder, WorkOrderChecklist


class WorkOrderCheckpointResponse(Base):
    """Persisted technician execution response for one Work Order checkpoint snapshot."""

    __tablename__ = "work_order_checkpoint_responses"
    __table_args__ = (
        CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="response_type_valid",
        ),
        CheckConstraint(
            "status IN ('DRAFT', 'SUBMITTED')",
            name="status_valid",
        ),
        CheckConstraint(
            "version >= 1",
            name="version_positive",
        ),
        CheckConstraint(
            "btrim(checkpoint_code_snapshot) <> ''",
            name="checkpoint_code_not_empty",
        ),
        CheckConstraint(
            "(CASE WHEN boolean_value IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN numeric_value IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN text_value IS NOT NULL THEN 1 ELSE 0 END) <= 1",
            name="at_most_one_typed_value",
        ),
        CheckConstraint(
            "(response_type_snapshot = 'BOOLEAN' AND numeric_value IS NULL "
            "AND text_value IS NULL) OR "
            "(response_type_snapshot = 'NUMERIC' AND boolean_value IS NULL "
            "AND text_value IS NULL) OR "
            "(response_type_snapshot = 'TEXT' AND boolean_value IS NULL "
            "AND numeric_value IS NULL)",
            name="typed_value_matches_response_type",
        ),
        CheckConstraint(
            "status <> 'SUBMITTED' OR ("
            "boolean_value IS NOT NULL OR numeric_value IS NOT NULL OR text_value IS NOT NULL"
            ")",
            name="submitted_requires_typed_value",
        ),
        UniqueConstraint(
            "work_order_id",
            "checklist_template_version_id",
            "template_checkpoint_id",
            name="uq_wo_cp_resp_wo_ver_cp",
        ),
        Index("ix_wo_cp_resp_org_wo", "organization_id", "work_order_id"),
        Index("ix_wo_cp_resp_wo_status", "work_order_id", "status"),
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
    work_order_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    work_order_checklist_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_order_checklists.id", ondelete="CASCADE"),
        nullable=False,
    )
    occurrence_checkpoint_rule_id: Mapped[UUID | None] = mapped_column(
        nullable=True,
    )
    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    template_checkpoint_id: Mapped[UUID] = mapped_column(nullable=False)
    checkpoint_code_snapshot: Mapped[str] = mapped_column(String(64), nullable=False)
    response_type_snapshot: Mapped[str] = mapped_column(String(20), nullable=False)
    boolean_value: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    numeric_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    text_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=CheckpointResponseStatus.DRAFT.value,
        server_default=text("'DRAFT'"),
    )
    responded_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    responded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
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
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    work_order: Mapped[WorkOrder] = relationship("WorkOrder", lazy="noload")
    work_order_checklist: Mapped[WorkOrderChecklist] = relationship(
        "WorkOrderChecklist", lazy="noload"
    )


class WorkOrderCheckpointEvidence(Base):
    """Associates an existing ``core.file_objects`` record with a Work Order checkpoint."""

    __tablename__ = "work_order_checkpoint_evidence"
    __table_args__ = (
        CheckConstraint(
            "evidence_type IN ('PHOTO', 'VIDEO', 'DOCUMENT')",
            name="evidence_type_valid",
        ),
        Index("ix_wo_cp_ev_org_wo", "organization_id", "work_order_id"),
        Index(
            "ix_wo_cp_ev_wo_ver_cp_active",
            "work_order_id",
            "checklist_template_version_id",
            "template_checkpoint_id",
            "deleted_at",
        ),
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
    work_order_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    work_order_checklist_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_order_checklists.id", ondelete="CASCADE"),
        nullable=False,
    )
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    template_checkpoint_id: Mapped[UUID] = mapped_column(nullable=False)
    occurrence_checkpoint_rule_id: Mapped[UUID | None] = mapped_column(nullable=True)
    evidence_type: Mapped[str] = mapped_column(String(16), nullable=False)
    file_object_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.file_objects.id", ondelete="RESTRICT"),
        nullable=False,
    )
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
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    deleted_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )

    file_object: Mapped[FileObject] = relationship("FileObject", lazy="selectin")

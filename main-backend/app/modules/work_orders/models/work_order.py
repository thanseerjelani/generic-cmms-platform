"""SQLAlchemy ORM models for MaintOps Core Work Orders (Phase 4 Vertical Slice).

Tables owned strictly by ``main-backend`` in schema ``core``:
1. ``core.work_orders``
2. ``core.work_order_origins`` (unique PM occurrence provenance & idempotency boundary)
3. ``core.work_order_assignments`` (single active primary USER or TEAM assignment)
4. ``core.work_order_checklists`` (immutable Phase 4 snapshot contract for Phase 5)
5. ``core.work_order_status_history`` (append-only lifecycle audit log)

Zero cross-service foreign keys to ``pm.*`` tables.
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
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.work_orders.enums import WorkOrderPriority, WorkOrderStatus


class WorkOrder(Base):
    """Authoritative Core Work Order record (1 asset per Work Order in V1)."""

    __tablename__ = "work_orders"
    __table_args__ = (
        CheckConstraint("btrim(work_order_number) <> ''", name="number_not_empty"),
        CheckConstraint("btrim(title) <> ''", name="title_not_empty"),
        CheckConstraint(
            "work_type IN ('PM', 'CBM', 'PDM', 'CORRECTIVE', 'BREAKDOWN', "
            "'EMERGENCY', 'INSPECTION')",
            name="work_type_valid",
        ),
        CheckConstraint(
            "priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')",
            name="priority_valid",
        ),
        CheckConstraint(
            "source_type IN ('MANUAL', 'WORK_REQUEST', 'PM_OCCURRENCE', "
            "'CBM_ALARM', 'PDM_PREDICTION', 'INSPECTION', 'EMERGENCY')",
            name="source_type_valid",
        ),
        CheckConstraint(
            "status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', "
            "'COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED')",
            name="status_valid",
        ),
        CheckConstraint(
            "status <> 'CANCELLED' OR (cancelled_at IS NOT NULL "
            "AND cancellation_reason IS NOT NULL AND btrim(cancellation_reason) <> '')",
            name="cancellation_requires_reason",
        ),
        UniqueConstraint("work_order_number", name="uq_work_orders_number"),
        Index("ix_work_orders_org_status_due", "organization_id", "status", "due_at"),
        Index("ix_work_orders_org_asset", "organization_id", "asset_id"),
        Index("ix_work_orders_org_location", "organization_id", "location_id"),
        Index("ix_work_orders_org_work_type", "organization_id", "work_type"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    work_order_number: Mapped[str] = mapped_column(String(32), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    work_type: Mapped[str] = mapped_column(String(24), nullable=False)
    priority: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=WorkOrderPriority.MEDIUM.value,
        server_default=text("'MEDIUM'"),
    )
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    asset_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.assets.id", ondelete="RESTRICT"),
        nullable=False,
    )
    location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.locations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=WorkOrderStatus.OPEN.value,
        server_default=text("'OPEN'"),
    )
    requires_verification: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    requires_approval: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    scheduled_start_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancellation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    completion_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    verification_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    closure_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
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

    origin: Mapped[WorkOrderOrigin | None] = relationship(
        "WorkOrderOrigin",
        back_populates="work_order",
        uselist=False,
    )
    assignments: Mapped[list[WorkOrderAssignment]] = relationship(
        "WorkOrderAssignment",
        back_populates="work_order",
        order_by="WorkOrderAssignment.assigned_at",
    )
    checklist: Mapped[WorkOrderChecklist | None] = relationship(
        "WorkOrderChecklist",
        back_populates="work_order",
        uselist=False,
    )
    status_history: Mapped[list[WorkOrderStatusHistory]] = relationship(
        "WorkOrderStatusHistory",
        back_populates="work_order",
        order_by="WorkOrderStatusHistory.created_at",
    )


class WorkOrderOrigin(Base):
    """Typed source provenance and PM occurrence deduplication boundary (OD-4.2)."""

    __tablename__ = "work_order_origins"
    __table_args__ = (
        CheckConstraint(
            "source_type IN ('MANUAL', 'WORK_REQUEST', 'PM_OCCURRENCE', "
            "'CBM_ALARM', 'PDM_PREDICTION', 'INSPECTION', 'EMERGENCY')",
            name="source_type_valid",
        ),
        CheckConstraint(
            "source_type <> 'PM_OCCURRENCE' OR ("
            "pm_occurrence_id IS NOT NULL "
            "AND pm_schedule_id IS NOT NULL "
            "AND pm_assignment_batch_id IS NOT NULL "
            "AND idempotency_key IS NOT NULL AND btrim(idempotency_key) <> '')",
            name="pm_fields_required",
        ),
        Index(
            "uq_work_order_origins_pm_occurrence_id",
            "pm_occurrence_id",
            unique=True,
            postgresql_where=text("pm_occurrence_id IS NOT NULL"),
        ),
        Index(
            "uq_work_order_origins_idempotency_key",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
        Index("ix_work_order_origins_org_pm_schedule", "organization_id", "pm_schedule_id"),
        {"schema": "core"},
    )

    work_order_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    pm_occurrence_id: Mapped[UUID | None] = mapped_column(nullable=True)
    pm_schedule_id: Mapped[UUID | None] = mapped_column(nullable=True)
    pm_assignment_batch_id: Mapped[UUID | None] = mapped_column(nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    origin_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    work_order: Mapped[WorkOrder] = relationship("WorkOrder", back_populates="origin")


class WorkOrderAssignment(Base):
    """Primary USER or TEAM assignment record for a Core Work Order."""

    __tablename__ = "work_order_assignments"
    __table_args__ = (
        CheckConstraint(
            "assignee_type IN ('USER', 'TEAM')",
            name="assignee_type_valid",
        ),
        CheckConstraint(
            "(assignee_type = 'USER' AND user_id IS NOT NULL AND team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND team_id IS NOT NULL AND user_id IS NULL)",
            name="cardinality",
        ),
        Index(
            "uq_wo_assignments_single_active_primary",
            "work_order_id",
            unique=True,
            postgresql_where=text("is_active = TRUE"),
        ),
        Index(
            "ix_wo_assignments_org_user_active",
            "organization_id",
            "user_id",
            postgresql_where=text("is_active = TRUE AND user_id IS NOT NULL"),
        ),
        Index(
            "ix_wo_assignments_org_team_active",
            "organization_id",
            "team_id",
            postgresql_where=text("is_active = TRUE AND team_id IS NOT NULL"),
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    work_order_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    assignee_type: Mapped[str] = mapped_column(String(20), nullable=False)
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    team_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.teams.id", ondelete="RESTRICT"),
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    assigned_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    work_order: Mapped[WorkOrder] = relationship("WorkOrder", back_populates="assignments")


class WorkOrderChecklist(Base):
    """Immutable pinned checklist template version & occurrence checkpoint snapshot."""

    __tablename__ = "work_order_checklists"
    __table_args__ = (
        CheckConstraint("version_number_snapshot >= 1", name="version_positive"),
        UniqueConstraint("work_order_id", name="uq_wo_checklists_work_order_id"),
        Index("ix_wo_checklists_template_version", "checklist_template_version_id"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    work_order_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    checklist_template_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.checklist_templates.id", ondelete="RESTRICT"),
        nullable=False,
    )
    checklist_template_version_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.checklist_template_versions.id", ondelete="RESTRICT"),
        nullable=False,
    )
    template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)
    is_multi_checklist: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    checklist_sources_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    checkpoint_rules_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    work_order: Mapped[WorkOrder] = relationship("WorkOrder", back_populates="checklist")


class WorkOrderStatusHistory(Base):
    """Append-only lifecycle status transition log for Core Work Orders."""

    __tablename__ = "work_order_status_history"
    __table_args__ = (
        Index("ix_wo_status_history_wo_created", "work_order_id", "created_at"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    work_order_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.work_orders.id", ondelete="RESTRICT"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    from_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    to_status: Mapped[str] = mapped_column(String(24), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    actor_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_system: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    work_order: Mapped[WorkOrder] = relationship("WorkOrder", back_populates="status_history")

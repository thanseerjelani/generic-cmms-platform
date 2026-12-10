"""SQLAlchemy models for PM Scheduler Phase 2 (schema ``pm``).

Tables owned strictly by ``pm-scheduler``:
1. ``pm.assignment_batches``: Parent planning operation (1 template version, 1 assignee).
2. ``pm.assignment_batch_checkpoint_rules``: Authoritative batch-level common checkpoint rules.
3. ``pm.assignment_batch_assets``: Child asset linkage with validation/activation status.
4. ``pm.pm_schedules``: Independent asset-level PM Schedule (1 per selected asset).
5. ``pm.schedule_checkpoint_rules``: Instantiated per-asset checkpoint Time Based frequency rules.

STRICT BOUNDARIES:
- Zero cross-service foreign keys to ``core.*``, ``inventory.*``, or ``notifications.*``.
- Core-owned IDs (organization, assets, users, teams, template versions, checkpoints) are
  stored as opaque UUID references validated via Core internal APIs.
- Zero Phase 3 due-calculation (``next_due_at``) or occurrence columns.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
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

from app.database.base import PmBase
from app.modules.preventive_maintenance.enums import (
    BatchAssetActivationStatus,
    BatchAssetValidationStatus,
    BatchStatus,
    EvidencePolicy,
    FirstDueMode,
    FrequencyType,
    ScheduleStatus,
    TimezoneSource,
)


class AssignmentBatch(PmBase):
    """Parent PM planning operation spanning one or more assets with one primary assignee."""

    __tablename__ = "assignment_batches"
    __table_args__ = (
        CheckConstraint("btrim(batch_code) <> ''", name="batch_code_not_empty"),
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        CheckConstraint("checklist_version_number_snapshot >= 1", name="version_number_positive"),
        CheckConstraint("assignee_type IN ('TECHNICIAN', 'TEAM')", name="assignee_type_valid"),
        CheckConstraint(
            "(assignee_type = 'TECHNICIAN' AND assignee_user_id IS NOT NULL "
            "AND assignee_team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND assignee_team_id IS NOT NULL "
            "AND assignee_user_id IS NULL)",
            name="assignee_cardinality_valid",
        ),
        CheckConstraint(
            "status IN ('DRAFT', 'ACTIVE', 'PARTIALLY_ACTIVE', 'PAUSED', 'ARCHIVED')",
            name="status_valid",
        ),
        CheckConstraint(
            "first_due_mode IN ('INTERVAL_AFTER_EFFECTIVE', 'IMMEDIATE')",
            name="first_due_mode_valid",
        ),
        UniqueConstraint("batch_code", name="uq_assignment_batches_code"),
        Index("ix_assignment_batches_org_status", "organization_id", "status"),
        Index(
            "ix_assignment_batches_org_assignee_user",
            "organization_id",
            "assignee_type",
            "assignee_user_id",
        ),
        Index(
            "ix_assignment_batches_org_assignee_team",
            "organization_id",
            "assignee_type",
            "assignee_team_id",
        ),
        Index("ix_assignment_batches_template_ver", "checklist_template_version_id"),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    batch_code: Mapped[str] = mapped_column(String(32), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Published Checklist Template Version reference & snapshots (opaque Core UUIDs)
    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)

    # Primary assignee (strictly ONE: Technician OR Team)
    assignee_type: Mapped[str] = mapped_column(String(20), nullable=False)
    assignee_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    assignee_team_id: Mapped[UUID | None] = mapped_column(nullable=True)
    assignee_name_snapshot: Mapped[str | None] = mapped_column(String(160), nullable=True)

    effective_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    first_due_mode: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=FirstDueMode.INTERVAL_AFTER_EFFECTIVE.value,
        server_default=text("'INTERVAL_AFTER_EFFECTIVE'"),
    )
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=BatchStatus.DRAFT.value,
        server_default=text("'DRAFT'"),
    )

    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    activated_by_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paused_by_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    resumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    resumed_by_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_by_user_id: Mapped[UUID | None] = mapped_column(nullable=True)

    created_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
    updated_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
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

    batch_assets: Mapped[list[AssignmentBatchAsset]] = relationship(
        "AssignmentBatchAsset",
        back_populates="assignment_batch",
        order_by="AssignmentBatchAsset.created_at",
        cascade="all, delete-orphan",
    )
    checkpoint_rules: Mapped[list[AssignmentBatchCheckpointRule]] = relationship(
        "AssignmentBatchCheckpointRule",
        back_populates="assignment_batch",
        order_by="AssignmentBatchCheckpointRule.display_order",
        cascade="all, delete-orphan",
    )
    checklist_sources: Mapped[list[AssignmentBatchChecklistSource]] = relationship(
        "AssignmentBatchChecklistSource",
        back_populates="assignment_batch",
        order_by="AssignmentBatchChecklistSource.display_order",
        cascade="all, delete-orphan",
    )
    schedules: Mapped[list[PmSchedule]] = relationship(
        "PmSchedule",
        back_populates="assignment_batch",
        order_by="PmSchedule.created_at",
        cascade="all, delete-orphan",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "name" in kwargs and isinstance(kwargs["name"], str):
            kwargs["name"] = kwargs["name"].strip()
        if "description" in kwargs and isinstance(kwargs["description"], str):
            cleaned = kwargs["description"].strip()
            kwargs["description"] = cleaned or None
        kwargs.setdefault("status", BatchStatus.DRAFT.value)
        super().__init__(**kwargs)


class AssignmentBatchAsset(PmBase):
    """Per-asset membership, validation, and activation state inside an Assignment Batch."""

    __tablename__ = "assignment_batch_assets"
    __table_args__ = (
        CheckConstraint(
            "validation_status IN ('PENDING', 'VALID', 'INVALID')",
            name="validation_status_valid",
        ),
        CheckConstraint(
            "activation_status IN ('PENDING', 'ACTIVE', 'REJECTED', 'PAUSED', 'ARCHIVED')",
            name="activation_status_valid",
        ),
        UniqueConstraint(
            "assignment_batch_id",
            "asset_id",
            name="uq_assignment_batch_assets_batch_asset",
        ),
        Index("ix_assignment_batch_assets_org_asset", "organization_id", "asset_id"),
        Index("ix_assignment_batch_assets_schedule_id", "pm_schedule_id"),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    assignment_batch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.assignment_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    asset_id: Mapped[UUID] = mapped_column(nullable=False)
    asset_code_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    asset_name_snapshot: Mapped[str | None] = mapped_column(String(180), nullable=True)

    validation_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=BatchAssetValidationStatus.PENDING.value,
        server_default=text("'PENDING'"),
    )
    activation_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=BatchAssetActivationStatus.PENDING.value,
        server_default=text("'PENDING'"),
    )
    validation_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    pm_schedule_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "pm.pm_schedules.id",
            name="fk_assignment_batch_assets_pm_schedule",
            ondelete="SET NULL",
            use_alter=True,
        ),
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

    assignment_batch: Mapped[AssignmentBatch] = relationship(
        "AssignmentBatch",
        back_populates="batch_assets",
    )
    pm_schedule: Mapped[PmSchedule | None] = relationship(
        "PmSchedule",
        foreign_keys=[pm_schedule_id],
        lazy="selectin",
    )


class PmSchedule(PmBase):
    """Independent asset-level PM Schedule (strictly one per asset per batch)."""

    __tablename__ = "pm_schedules"
    __table_args__ = (
        CheckConstraint("btrim(schedule_code) <> ''", name="schedule_code_not_empty"),
        CheckConstraint("checklist_version_number_snapshot >= 1", name="version_number_positive"),
        CheckConstraint("assignee_type IN ('TECHNICIAN', 'TEAM')", name="assignee_type_valid"),
        CheckConstraint(
            "(assignee_type = 'TECHNICIAN' AND assignee_user_id IS NOT NULL "
            "AND assignee_team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND assignee_team_id IS NOT NULL "
            "AND assignee_user_id IS NULL)",
            name="assignee_cardinality_valid",
        ),
        CheckConstraint("btrim(timezone) <> ''", name="timezone_not_empty"),
        CheckConstraint(
            "timezone_source IN ('ASSET_LOCATION', 'ANCESTOR_LOCATION', 'ORGANIZATION_FALLBACK')",
            name="timezone_source_valid",
        ),
        CheckConstraint(
            "status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED', 'REJECTED')",
            name="status_valid",
        ),
        CheckConstraint(
            "first_due_mode IN ('INTERVAL_AFTER_EFFECTIVE', 'IMMEDIATE')",
            name="first_due_mode_valid",
        ),
        CheckConstraint("missed_cycles_total >= 0", name="missed_cycles_non_negative"),
        CheckConstraint("config_version >= 1", name="config_version_positive"),
        UniqueConstraint("schedule_code", name="uq_pm_schedules_code"),
        UniqueConstraint(
            "assignment_batch_id",
            "asset_id",
            name="uq_pm_schedules_batch_asset",
        ),
        Index("ix_pm_schedules_org_status", "organization_id", "status"),
        Index("ix_pm_schedules_org_asset", "organization_id", "asset_id"),
        Index("ix_pm_schedules_org_location", "organization_id", "location_id_snapshot"),
        Index("ix_pm_schedules_batch_id", "assignment_batch_id"),
        Index(
            "ix_pm_schedules_eval_due",
            "next_evaluation_due_at",
            "id",
            postgresql_where=text("status = 'ACTIVE' AND next_evaluation_due_at IS NOT NULL"),
        ),
        Index(
            "ix_pm_schedules_org_assignee_user",
            "organization_id",
            "assignee_type",
            "assignee_user_id",
        ),
        Index(
            "ix_pm_schedules_org_assignee_team",
            "organization_id",
            "assignee_type",
            "assignee_team_id",
        ),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    schedule_code: Mapped[str] = mapped_column(String(32), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    assignment_batch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.assignment_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    asset_id: Mapped[UUID] = mapped_column(nullable=False)
    asset_code_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    asset_name_snapshot: Mapped[str | None] = mapped_column(String(180), nullable=True)
    location_id_snapshot: Mapped[UUID | None] = mapped_column(nullable=True)

    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)

    assignee_type: Mapped[str] = mapped_column(String(20), nullable=False)
    assignee_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    assignee_team_id: Mapped[UUID | None] = mapped_column(nullable=True)
    assignee_name_snapshot: Mapped[str | None] = mapped_column(String(160), nullable=True)

    effective_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    first_due_mode: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=FirstDueMode.INTERVAL_AFTER_EFFECTIVE.value,
        server_default=text("'INTERVAL_AFTER_EFFECTIVE'"),
    )
    timezone: Mapped[str] = mapped_column(String(64), nullable=False)
    timezone_source: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=TimezoneSource.ORGANIZATION_FALLBACK.value,
        server_default=text("'ORGANIZATION_FALLBACK'"),
    )

    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=ScheduleStatus.DRAFT.value,
        server_default=text("'DRAFT'"),
    )
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    resumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_evaluated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    next_evaluation_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    missed_cycles_total: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    config_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )

    created_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
    updated_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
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

    assignment_batch: Mapped[AssignmentBatch] = relationship(
        "AssignmentBatch",
        back_populates="schedules",
    )
    checkpoint_rules: Mapped[list[ScheduleCheckpointRule]] = relationship(
        "ScheduleCheckpointRule",
        back_populates="pm_schedule",
        order_by="ScheduleCheckpointRule.display_order",
        cascade="all, delete-orphan",
    )


class ScheduleCheckpointRule(PmBase):
    """Per-checkpoint Time Based frequency rule owned by one asset-level PM Schedule."""

    __tablename__ = "schedule_checkpoint_rules"
    __table_args__ = (
        CheckConstraint("btrim(checkpoint_code_snapshot) <> ''", name="cp_code_not_empty"),
        CheckConstraint("btrim(group_name_snapshot) <> ''", name="group_name_not_empty"),
        CheckConstraint("btrim(prompt_snapshot) <> ''", name="prompt_not_empty"),
        CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="response_type_valid",
        ),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        CheckConstraint("frequency_type = 'TIME_BASED'", name="frequency_type_time_based_only"),
        CheckConstraint(
            "interval_value >= 1 AND interval_value <= 9999",
            name="interval_value_range",
        ),
        CheckConstraint(
            "interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')",
            name="interval_unit_valid",
        ),
        CheckConstraint(
            "photo_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="photo_evidence_policy_valid",
        ),
        CheckConstraint(
            "video_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="video_evidence_policy_valid",
        ),
        CheckConstraint(
            "document_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="document_evidence_policy_valid",
        ),
        CheckConstraint("missed_cycles_count >= 0", name="missed_cycles_non_negative"),
        UniqueConstraint(
            "pm_schedule_id",
            "template_checkpoint_id",
            name="uq_schedule_checkpoint_rules_schedule_cp",
        ),
        Index(
            "ix_schedule_checkpoint_rules_schedule_active",
            "pm_schedule_id",
            "is_active",
            "display_order",
        ),
        Index(
            "ix_schedule_cp_rules_due",
            "pm_schedule_id",
            "next_due_at",
            postgresql_where=text("is_active = TRUE AND next_due_at IS NOT NULL"),
        ),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    pm_schedule_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.pm_schedules.id", ondelete="CASCADE"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)

    # Opaque Core template group & checkpoint references + immutable snapshots
    template_group_id: Mapped[UUID] = mapped_column(nullable=False)
    template_checkpoint_id: Mapped[UUID] = mapped_column(nullable=False)
    checkpoint_code_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    group_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    prompt_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    response_type_snapshot: Mapped[str] = mapped_column(String(20), nullable=False)
    is_required_snapshot: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    instructions_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    expected_value_snapshot: Mapped[str | None] = mapped_column(String(120), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)

    # Per-checkpoint Time Based frequency (V1 strictly TIME_BASED)
    frequency_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=FrequencyType.TIME_BASED.value,
        server_default=text("'TIME_BASED'"),
    )
    interval_value: Mapped[int] = mapped_column(Integer, nullable=False)
    interval_unit: Mapped[str] = mapped_column(String(16), nullable=False)

    # Assignment-level Photo, Video, and Document evidence policies (copied from batch)
    photo_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )
    video_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )
    document_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    # Phase 3 recurrence baseline & due-state fields (UTC instants)
    first_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    next_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    missed_cycles_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    last_missed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_catchup_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
    updated_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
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

    pm_schedule: Mapped[PmSchedule] = relationship(
        "PmSchedule",
        back_populates="checkpoint_rules",
    )


class AssignmentBatchCheckpointRule(PmBase):
    """Authoritative batch-level common checkpoint & Time Based frequency configuration.

    Stored once per Assignment Batch and expanded into identical independent
    :class:`ScheduleCheckpointRule` rows on every asset's :class:`PmSchedule`.
    """

    __tablename__ = "assignment_batch_checkpoint_rules"
    __table_args__ = (
        CheckConstraint("btrim(checkpoint_code_snapshot) <> ''", name="cp_code_not_empty"),
        CheckConstraint("btrim(group_name_snapshot) <> ''", name="group_name_not_empty"),
        CheckConstraint("btrim(prompt_snapshot) <> ''", name="prompt_not_empty"),
        CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="response_type_valid",
        ),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        CheckConstraint("frequency_type = 'TIME_BASED'", name="frequency_type_time_based_only"),
        CheckConstraint(
            "interval_value >= 1 AND interval_value <= 9999",
            name="interval_value_range",
        ),
        CheckConstraint(
            "interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')",
            name="interval_unit_valid",
        ),
        CheckConstraint(
            "photo_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="photo_evidence_policy_valid",
        ),
        CheckConstraint(
            "video_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="video_evidence_policy_valid",
        ),
        CheckConstraint(
            "document_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="document_evidence_policy_valid",
        ),
        UniqueConstraint(
            "assignment_batch_id",
            "template_checkpoint_id",
            name="uq_assignment_batch_cp_rules_batch_cp",
        ),
        Index(
            "ix_assignment_batch_cp_rules_batch_order",
            "assignment_batch_id",
            "display_order",
        ),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    assignment_batch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.assignment_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)

    template_group_id: Mapped[UUID] = mapped_column(nullable=False)
    template_checkpoint_id: Mapped[UUID] = mapped_column(nullable=False)
    checkpoint_code_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    group_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    prompt_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    response_type_snapshot: Mapped[str] = mapped_column(String(20), nullable=False)
    is_required_snapshot: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    instructions_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    expected_value_snapshot: Mapped[str | None] = mapped_column(String(120), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)

    frequency_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=FrequencyType.TIME_BASED.value,
        server_default=text("'TIME_BASED'"),
    )
    interval_value: Mapped[int] = mapped_column(Integer, nullable=False)
    interval_unit: Mapped[str] = mapped_column(String(16), nullable=False)

    # Authoritative batch-level Photo, Video, and Document evidence policies
    photo_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )
    video_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )
    document_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )

    created_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
    updated_by_user_id: Mapped[UUID] = mapped_column(nullable=False)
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

    assignment_batch: Mapped[AssignmentBatch] = relationship(
        "AssignmentBatch",
        back_populates="checkpoint_rules",
    )


class AssignmentBatchChecklistSource(PmBase):
    """Published Checklist version source linked to an Assignment Batch."""

    __tablename__ = "assignment_batch_checklist_sources"
    __table_args__ = (
        CheckConstraint(
            "checklist_version_number_snapshot >= 1",
            name="ck_pm_batch_checklist_sources_version_pos",
        ),
        UniqueConstraint(
            "assignment_batch_id",
            "checklist_template_version_id",
            name="uq_pm_batch_checklist_sources_batch_ver",
        ),
        Index("ix_pm_batch_checklist_sources_batch", "assignment_batch_id"),
        Index(
            "ix_pm_batch_checklist_sources_org_template",
            "organization_id",
            "checklist_template_id",
        ),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    assignment_batch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.assignment_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)
    display_order: Mapped[int] = mapped_column(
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

    assignment_batch: Mapped[AssignmentBatch] = relationship(
        "AssignmentBatch",
        back_populates="checklist_sources",
    )

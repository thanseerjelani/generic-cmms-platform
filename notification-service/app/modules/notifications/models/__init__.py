"""SQLAlchemy persistence models for Notification Service."""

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
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base


class InboxEvent(Base):
    """Durable inbox log of consumed events providing at-least-once idempotency."""

    __tablename__ = "inbox_events"
    __table_args__ = (
        CheckConstraint(
            "status IN ("
            "'RECEIVED', 'PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED', 'DEAD_LETTERED'"
            ")",
            name="ck_inbox_events_status",
        ),
        Index("idx_inbox_events_received", "received_at"),
        Index("idx_inbox_events_correlation", "correlation_id"),
        Index("idx_inbox_events_type_received", "event_type", "received_at"),
        {"schema": "notifications"},
    )

    event_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
    )
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    event_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    producer: Mapped[str] = mapped_column(String(100), nullable=False)
    aggregate_type: Mapped[str] = mapped_column(String(100), nullable=False)
    aggregate_id: Mapped[str] = mapped_column(String(100), nullable=False)
    organization_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    event_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    fingerprint_version: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=2,
        server_default="2",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="RECEIVED",
        server_default="RECEIVED",
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    processed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_error_code: Mapped[str | None] = mapped_column(String(50), nullable=True)

    # Relationships
    jobs: Mapped[list[NotificationJob]] = relationship(
        back_populates="inbox_event",
        passive_deletes=False,
    )


class NotificationJob(Base):
    """Individual notification delivery work item generated from inbox events."""

    __tablename__ = "notification_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING', 'DISPATCHING', 'SENT', 'FAILED', 'DEAD_LETTERED', 'CANCELLED')",
            name="ck_notification_jobs_status",
        ),
        CheckConstraint(
            "attempts >= 0",
            name="ck_notification_jobs_attempts_non_negative",
        ),
        CheckConstraint(
            "max_attempts >= 1",
            name="ck_notification_jobs_max_attempts_positive",
        ),
        UniqueConstraint(
            "inbox_event_id",
            "channel",
            "template_code",
            "recipient_destination",
            name="uq_notification_jobs_event_channel_tmpl_dest",
        ),
        Index(
            "idx_notification_jobs_pending",
            "next_attempt_at",
            "created_at",
            postgresql_where=text("status = 'PENDING'"),
        ),
        Index(
            "idx_notification_jobs_claim",
            "status",
            "next_attempt_at",
            "template_code",
            postgresql_where=text("status = 'PENDING'"),
        ),
        Index(
            "idx_notification_jobs_dispatch_claim",
            "next_attempt_at",
            "template_code",
            "created_at",
            postgresql_where=text("dispatch_eligible = true AND status = 'PENDING'"),
        ),
        Index("idx_notification_jobs_recipient", "recipient_user_id"),
        Index("idx_notification_jobs_correlation", "correlation_id"),
        {"schema": "notifications"},
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    inbox_event_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("notifications.inbox_events.event_id", ondelete="RESTRICT"),
        nullable=False,
    )
    organization_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    recipient_user_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    recipient_destination: Mapped[str] = mapped_column(String(255), nullable=False)
    channel: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="EMAIL",
        server_default="EMAIL",
    )
    template_code: Mapped[str] = mapped_column(String(100), nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    dispatch_eligible: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="PENDING",
        server_default="PENDING",
    )
    attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=5,
        server_default="5",
    )
    next_attempt_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_error_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    locked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    locked_by: Mapped[str | None] = mapped_column(
        String(100),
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
    inbox_event: Mapped[InboxEvent] = relationship(
        back_populates="jobs",
    )
    delivery_attempts: Mapped[list[NotificationDeliveryAttempt]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=False,
    )


class NotificationDeliveryAttempt(Base):
    """Audit log of individual delivery execution attempts for a notification job."""

    __tablename__ = "notification_delivery_attempts"
    __table_args__ = (
        CheckConstraint(
            "status IN ("
            "'STARTED', 'SUCCESS', 'TRANSIENT_FAILURE', 'PERMANENT_FAILURE', 'UNKNOWN_OUTCOME'"
            ")",
            name="ck_delivery_attempts_status",
        ),
        CheckConstraint(
            "attempt_number >= 1",
            name="ck_delivery_attempts_attempt_num",
        ),
        CheckConstraint(
            "duration_ms IS NULL OR duration_ms >= 0",
            name="ck_delivery_attempts_duration",
        ),
        UniqueConstraint(
            "job_id",
            "attempt_number",
            name="uq_delivery_attempts_job_attempt",
        ),
        Index("idx_delivery_attempts_job_attempt", "job_id", "attempt_number"),
        Index("idx_delivery_attempts_started", "started_at"),
        {"schema": "notifications"},
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    job_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("notifications.notification_jobs.id", ondelete="RESTRICT"),
        nullable=False,
    )
    attempt_number: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    response_code: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )
    error_code: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
    )
    duration_ms: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    # Relationships
    job: Mapped[NotificationJob] = relationship(
        back_populates="delivery_attempts",
    )


class InAppNotification(Base):
    """Persistent per-user in-app notification feed item."""

    __tablename__ = "in_app_notifications"
    __table_args__ = (
        CheckConstraint(
            "category IN ('WORK_ORDER', 'PM_ASSIGNMENT', 'INVENTORY', 'SYSTEM')",
            name="ck_in_app_notifications_category",
        ),
        UniqueConstraint(
            "inbox_event_id",
            "recipient_user_id",
            name="uq_in_app_notifications_event_recipient",
        ),
        Index(
            "idx_in_app_notifications_recipient_created",
            "recipient_user_id",
            "created_at",
        ),
        Index(
            "idx_in_app_notifications_recipient_unread",
            "recipient_user_id",
            "is_read",
            "created_at",
        ),
        {"schema": "notifications"},
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    inbox_event_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("notifications.inbox_events.event_id", ondelete="RESTRICT"),
        nullable=False,
    )
    organization_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    recipient_user_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    entity_type: Mapped[str | None] = mapped_column(String(60), nullable=True)
    entity_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    action_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    actor_user_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    actor_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    is_read: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

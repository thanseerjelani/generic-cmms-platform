"""Enumerations for MaintOps PM Scheduler — Phase 2 (Assignment Batches & Schedules)."""

from __future__ import annotations

from enum import Enum


class AssigneeType(str, Enum):
    """Primary assignee discriminator for an Assignment Batch and its child schedules."""

    TECHNICIAN = "TECHNICIAN"
    TEAM = "TEAM"


class BatchStatus(str, Enum):
    """Lifecycle states for a PM Assignment Batch."""

    DRAFT = "DRAFT"
    ACTIVE = "ACTIVE"
    PARTIALLY_ACTIVE = "PARTIALLY_ACTIVE"
    PAUSED = "PAUSED"
    ARCHIVED = "ARCHIVED"


class BatchAssetValidationStatus(str, Enum):
    """Validation outcome for a selected asset within an Assignment Batch."""

    PENDING = "PENDING"
    VALID = "VALID"
    INVALID = "INVALID"


class BatchAssetActivationStatus(str, Enum):
    """Activation/lifecycle outcome for a child asset link in an Assignment Batch."""

    PENDING = "PENDING"
    ACTIVE = "ACTIVE"
    REJECTED = "REJECTED"
    PAUSED = "PAUSED"
    ARCHIVED = "ARCHIVED"


class ScheduleStatus(str, Enum):
    """Lifecycle states for an independent asset-level PM Schedule."""

    DRAFT = "DRAFT"
    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"
    ARCHIVED = "ARCHIVED"
    REJECTED = "REJECTED"


class FrequencyType(str, Enum):
    """V1 approved checkpoint frequency type (TIME_BASED only)."""

    TIME_BASED = "TIME_BASED"


class IntervalUnit(str, Enum):
    """V1 approved Time Based interval units."""

    DAY = "DAY"
    WEEK = "WEEK"
    MONTH = "MONTH"
    YEAR = "YEAR"


class TimezoneSource(str, Enum):
    """Origin of the resolved IANA timezone snapshot stored on a PM Schedule."""

    ASSET_LOCATION = "ASSET_LOCATION"
    ANCESTOR_LOCATION = "ANCESTOR_LOCATION"
    ORGANIZATION_FALLBACK = "ORGANIZATION_FALLBACK"


class CheckpointResponseType(str, Enum):
    """Approved Phase 1 checkpoint response types snapshotted into PM checkpoint rules."""

    BOOLEAN = "BOOLEAN"
    NUMERIC = "NUMERIC"
    TEXT = "TEXT"


class EvidencePolicy(str, Enum):
    """Assignment-level evidence policy for Photo, Video, or Document modalities."""

    DISABLED = "DISABLED"
    OPTIONAL = "OPTIONAL"
    REQUIRED = "REQUIRED"


class FirstDueMode(str, Enum):
    """Approved first-due policy for newly activated PM schedules (DG-1)."""

    INTERVAL_AFTER_EFFECTIVE = "INTERVAL_AFTER_EFFECTIVE"
    IMMEDIATE = "IMMEDIATE"


class OccurrenceStatus(str, Enum):
    """Durable lifecycle states for a PM Schedule Occurrence."""

    DUE = "DUE"
    GENERATION_REQUESTED = "GENERATION_REQUESTED"
    GENERATED = "GENERATED"
    GENERATION_FAILED = "GENERATION_FAILED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    SKIPPED = "SKIPPED"


OPEN_OCCURRENCE_STATUSES: frozenset[str] = frozenset(
    {
        OccurrenceStatus.DUE.value,
        OccurrenceStatus.GENERATION_REQUESTED.value,
        OccurrenceStatus.GENERATED.value,
        OccurrenceStatus.GENERATION_FAILED.value,
    }
)


class OccurrenceTriggerReason(str, Enum):
    """Origin trigger that produced a PM Schedule Occurrence."""

    SCHEDULED = "SCHEDULED"
    IMMEDIATE_ACTIVATION = "IMMEDIATE_ACTIVATION"
    CATCH_UP_RESUME = "CATCH_UP_RESUME"
    REISSUED = "REISSUED"


class SkippedCycleReason(str, Enum):
    """Recorded operational reason for skipped/missed PM cycles (D9)."""

    SCHEDULE_PAUSED = "SCHEDULE_PAUSED"
    WORKER_DOWNTIME = "WORKER_DOWNTIME"
    OPEN_OCCURRENCE_ACTIVE = "OPEN_OCCURRENCE_ACTIVE"
    PLANNER_SKIPPED = "PLANNER_SKIPPED"


class OutboxStatus(str, Enum):
    """Lifecycle states for PM transactional outbox events."""

    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"
    SUPERSEDED = "SUPERSEDED"


class CalendarDueState(str, Enum):
    """Derived due/overdue presentation state for Calendar/Agenda items."""

    UPCOMING = "UPCOMING"
    DUE = "DUE"
    OVERDUE = "OVERDUE"
    COMPLETED = "COMPLETED"


class CalendarItemType(str, Enum):
    """Discriminator separating persisted occurrences from persisted active rule due dates."""

    OCCURRENCE = "OCCURRENCE"
    SCHEDULED_RULE_DUE = "SCHEDULED_RULE_DUE"

"""Enumerations for MaintOps Core Work Orders (Phase 4 Vertical Slice)."""

from __future__ import annotations

from enum import Enum


class WorkType(str, Enum):
    """Canonical maintenance work types owned by Core Work Orders."""

    PM = "PM"
    CBM = "CBM"
    PDM = "PDM"
    CORRECTIVE = "CORRECTIVE"
    BREAKDOWN = "BREAKDOWN"
    EMERGENCY = "EMERGENCY"
    INSPECTION = "INSPECTION"


class WorkOrderPriority(str, Enum):
    """Canonical Work Order priority levels."""

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class WorkOrderSourceType(str, Enum):
    """Canonical Work Order initiation provenance (OD-4.2: PM_OCCURRENCE)."""

    MANUAL = "MANUAL"
    WORK_REQUEST = "WORK_REQUEST"
    PM_OCCURRENCE = "PM_OCCURRENCE"
    CBM_ALARM = "CBM_ALARM"
    PDM_PREDICTION = "PDM_PREDICTION"
    INSPECTION = "INSPECTION"
    EMERGENCY = "EMERGENCY"


class WorkOrderStatus(str, Enum):
    """Centralized Core Work Order lifecycle states."""

    OPEN = "OPEN"
    ASSIGNED = "ASSIGNED"
    IN_PROGRESS = "IN_PROGRESS"
    ON_HOLD = "ON_HOLD"
    COMPLETED = "COMPLETED"
    VERIFIED = "VERIFIED"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"


class WorkOrderAssigneeType(str, Enum):
    """Primary assignee discriminator on Core Work Orders (USER or TEAM in V1)."""

    USER = "USER"
    TEAM = "TEAM"


class CheckpointResponseStatus(str, Enum):
    """Execution lifecycle status for a Work Order checkpoint response."""

    DRAFT = "DRAFT"
    SUBMITTED = "SUBMITTED"


class WorkOrderEvidenceType(str, Enum):
    """Supported evidence media categories for Work Order checkpoint execution."""

    PHOTO = "PHOTO"
    VIDEO = "VIDEO"
    DOCUMENT = "DOCUMENT"

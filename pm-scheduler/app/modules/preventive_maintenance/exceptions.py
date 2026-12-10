"""Domain exceptions for the PM Scheduler preventive_maintenance module."""

from __future__ import annotations

from app.core.exceptions import ConflictError, NotFoundError, ValidationError


class AssignmentBatchNotFoundError(NotFoundError):
    """Requested PM Assignment Batch was not found in the caller's scope."""

    error_code = "PM_ASSIGNMENT_BATCH_NOT_FOUND"


class PmScheduleNotFoundError(NotFoundError):
    """Requested asset-level PM Schedule was not found in the caller's scope."""

    error_code = "PM_SCHEDULE_NOT_FOUND"


class AssignmentBatchStateError(ConflictError):
    """Requested operation is invalid for the current Assignment Batch lifecycle state."""

    error_code = "PM_ASSIGNMENT_BATCH_STATE_INVALID"


class AssignmentValidationError(ValidationError):
    """Assignment batch failed Core or checkpoint-frequency validation."""

    error_code = "PM_ASSIGNMENT_VALIDATION_FAILED"


class AssignmentActivationBlockedError(ConflictError):
    """All-or-nothing activation was blocked because one or more assets are invalid."""

    error_code = "PM_ASSIGNMENT_ACTIVATION_BLOCKED"


class AssignmentRuleInconsistencyError(ConflictError):
    """Activation was blocked because child schedule rules diverged from batch rules."""

    error_code = "PM_ASSIGNMENT_RULE_INCONSISTENCY"


class OccurrenceNotFoundError(NotFoundError):
    """Requested PM Schedule Occurrence was not found in the caller's scope."""

    error_code = "PM_OCCURRENCE_NOT_FOUND"


class InvalidTimezoneError(ValidationError):
    """Provided or persisted timezone identifier is not a valid IANA timezone."""

    error_code = "PM_INVALID_TIMEZONE"


class RecurrenceCalculationError(ValidationError):
    """Invalid input or impossible state during Time Based recurrence calculation."""

    error_code = "PM_RECURRENCE_CALCULATION_ERROR"

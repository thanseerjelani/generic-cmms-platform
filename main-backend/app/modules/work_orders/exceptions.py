"""Domain exceptions for Core Work Orders."""

from __future__ import annotations

from app.core.exceptions import ConflictError, NotFoundError, ValidationError


class WorkOrderNotFoundError(NotFoundError):
    """Work Order does not exist in the caller's organization/resource scope."""

    error_code = "WORK_ORDER_NOT_FOUND"


class WorkOrderStateTransitionError(ConflictError):
    """Requested lifecycle transition is not valid from the Work Order's current state."""

    error_code = "WORK_ORDER_INVALID_TRANSITION"


class WorkOrderValidationError(ValidationError):
    """Semantic validation failure during Work Order creation or update."""

    error_code = "WORK_ORDER_VALIDATION_ERROR"


class PmWorkOrderGenerationRejectedError(ValidationError):
    """Typed permanent business rejection when creating a PM Work Order from an occurrence."""

    error_code = "PM_WORK_ORDER_GENERATION_REJECTED"

    def __init__(
        self,
        rejection_code: str,
        message: str,
        *,
        retryable: bool = False,
    ) -> None:
        super().__init__(
            message,
            detail={"rejection_code": rejection_code, "retryable": retryable},
        )
        self.rejection_code = rejection_code
        self.retryable = retryable

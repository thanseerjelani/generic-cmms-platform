"""Domain exceptions for Location Management and Lifecycle Operations."""

from __future__ import annotations

from typing import Any

from app.core.exceptions import ConflictError


class LocationLifecycleConflictError(ConflictError):
    """Base conflict for location lifecycle transitions."""

    error_code: str = "LOCATION_LIFECYCLE_CONFLICT"

    def __init__(self, message: str, error_code: str | None = None, detail: Any = None) -> None:
        super().__init__(message, detail=detail)
        if error_code:
            self.error_code = error_code


class LocationHasActiveChildrenError(LocationLifecycleConflictError):
    """Cannot deactivate location because it has active child locations."""

    error_code: str = "LOCATION_HAS_ACTIVE_CHILDREN"


class ParentNotActiveError(LocationLifecycleConflictError):
    """Cannot reactivate location because its parent is not active."""

    error_code: str = "PARENT_NOT_ACTIVE"


class ChildrenNotArchivedError(LocationLifecycleConflictError):
    """Cannot archive location because some direct children are not archived."""

    error_code: str = "CHILDREN_NOT_ARCHIVED"


class LocationBlockedByDependenciesError(LocationLifecycleConflictError):
    """Cannot transition location lifecycle state because external dependencies block it."""

    error_code: str = "LOCATION_BLOCKED_BY_DEPENDENCIES"

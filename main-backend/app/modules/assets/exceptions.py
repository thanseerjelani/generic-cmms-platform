"""Exceptions for the Asset Management module."""

from __future__ import annotations

from app.core.exceptions import ConflictError, NotFoundError, ValidationError


class CategoryNotFoundError(NotFoundError):
    """Raised when an asset category cannot be found."""

    error_code = "CATEGORY_NOT_FOUND"

    def __init__(self, message: str = "Asset category not found.") -> None:
        super().__init__(message)


class CategoryNameConflictError(ConflictError):
    """Raised when a category with the same name already exists in the organization."""

    error_code = "CATEGORY_NAME_EXISTS"

    def __init__(self, message: str = "A category with this name already exists.") -> None:
        super().__init__(message)


class CategoryArchivedError(ConflictError):
    """Raised when an operation cannot be performed on an archived category."""

    error_code = "CATEGORY_ARCHIVED"

    def __init__(self, message: str = "Cannot modify or assign an archived category.") -> None:
        super().__init__(message)


class CategoryValidationError(ValidationError):
    """Raised when category input data fails semantic validation."""

    error_code = "CATEGORY_VALIDATION_ERROR"


class AssetNotFoundError(NotFoundError):
    """Raised when an asset cannot be found."""

    error_code = "ASSET_NOT_FOUND"

    def __init__(self, message: str = "Asset not found.") -> None:
        super().__init__(message)


class ParentAssetNotFoundError(NotFoundError):
    """Raised when a proposed parent asset does not exist in the organization."""

    error_code = "PARENT_ASSET_NOT_FOUND"

    def __init__(
        self,
        message: str = "Proposed parent asset was not found in the organization.",
    ) -> None:
        super().__init__(message)


class ParentAssetArchivedError(ConflictError):
    """Raised when attempting to assign an archived asset as parent."""

    error_code = "PARENT_ASSET_ARCHIVED"

    def __init__(self, message: str = "Cannot assign an archived asset as parent.") -> None:
        super().__init__(message)


class HierarchyValidationError(ValidationError):
    """Base error for asset hierarchy validation failures."""

    error_code = "HIERARCHY_VALIDATION_ERROR"


class SelfParentingError(HierarchyValidationError):
    """Raised when an asset is assigned as its own parent."""

    error_code = "SELF_PARENTING_PROHIBITED"

    def __init__(self, message: str = "An asset cannot be its own parent.") -> None:
        super().__init__(message)


class CircularHierarchyError(HierarchyValidationError):
    """Raised when a proposed parent assignment creates a cycle in the hierarchy."""

    error_code = "CIRCULAR_HIERARCHY_DETECTED"

    def __init__(
        self,
        message: str = (
            "Circular hierarchy detected: proposed parent is already a descendant of this asset."
        ),
    ) -> None:
        super().__init__(message)


class AssetArchivedError(ConflictError):
    """Raised when an operation is attempted on an archived asset."""

    error_code = "ASSET_ARCHIVED"

    def __init__(self, message: str = "Cannot modify an archived asset.") -> None:
        super().__init__(message)


class AssetHasActiveChildrenError(ConflictError):
    """Raised when archiving an asset that has active child assets."""

    error_code = "ASSET_HAS_ACTIVE_CHILDREN"

    def __init__(
        self,
        message: str = (
            "Cannot archive an asset that has active child assets. "
            "Reassign or archive child assets first."
        ),
    ) -> None:
        super().__init__(message)


class AssetStatusNoopError(ConflictError):
    """Raised when transitioning an asset to its current status."""

    error_code = "STATUS_TRANSITION_NOOP"

    def __init__(self, message: str = "Asset is already in the requested status.") -> None:
        super().__init__(message)


class LocationNotFoundError(NotFoundError):
    """Raised when a specified location does not exist in the organization."""

    error_code = "LOCATION_NOT_FOUND"

    def __init__(self, message: str = "Location not found in the organization.") -> None:
        super().__init__(message)


class LocationInactiveError(ConflictError):
    """Raised when attempting to attach an asset to an inactive or archived location."""

    error_code = "LOCATION_INACTIVE"

    def __init__(
        self,
        message: str = "Cannot assign asset to an inactive or archived location.",
    ) -> None:
        super().__init__(message)


class LocationMandatoryError(ValidationError):
    """Raised when location is required by organization policy but not provided."""

    error_code = "LOCATION_MANDATORY"

    def __init__(self, message: str = "Location assignment is mandatory for assets.") -> None:
        super().__init__(message)


class LocationLeafRequiredError(ValidationError):
    """Raised when organization policy restricts asset assignment to leaf locations."""

    error_code = "LOCATION_LEAF_REQUIRED"

    def __init__(
        self,
        message: str = "Organization policy requires assets to be assigned to leaf locations only.",
    ) -> None:
        super().__init__(message)


class DepartmentNotFoundError(NotFoundError):
    """Raised when a specified department does not exist in the organization."""

    error_code = "DEPARTMENT_NOT_FOUND"

    def __init__(self, message: str = "Department not found in the organization.") -> None:
        super().__init__(message)

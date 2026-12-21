"""Domain exceptions for the Parts Inventory module."""

from __future__ import annotations

from app.core.exceptions import ConflictError, NotFoundError, ValidationError


class MaterialCategoryNotFoundError(NotFoundError):
    """Raised when a material category cannot be found within the organization."""

    error_code = "MATERIAL_CATEGORY_NOT_FOUND"

    def __init__(self, message: str = "Material category not found.") -> None:
        super().__init__(message)


class MaterialCategoryNameConflictError(ConflictError):
    """Raised when a material category with the same normalized name already exists."""

    error_code = "MATERIAL_CATEGORY_NAME_EXISTS"

    def __init__(
        self,
        message: str = "A material category with this name already exists in the organization.",
    ) -> None:
        super().__init__(message)


class MaterialCategoryInactiveError(ConflictError):
    """Raised when attempting to assign an inactive material category to a material."""

    error_code = "MATERIAL_CATEGORY_INACTIVE"

    def __init__(self, message: str = "Material category is inactive.") -> None:
        super().__init__(message)


class MaterialCategoryValidationError(ValidationError):
    """Raised when material category input fails semantic validation."""

    error_code = "MATERIAL_CATEGORY_VALIDATION_ERROR"


class MaterialCategoryInUseError(ConflictError):
    """Raised when deleting a category that still has linked materials."""

    error_code = "MATERIAL_CATEGORY_IN_USE"

    def __init__(
        self,
        message: str = (
            "Cannot delete this category because materials are still assigned to it. "
            "Reassign or remove those materials first."
        ),
    ) -> None:
        super().__init__(message)


class UnitOfMeasureNotFoundError(NotFoundError):
    """Raised when a unit of measure cannot be found."""

    error_code = "UNIT_OF_MEASURE_NOT_FOUND"

    def __init__(self, message: str = "Unit of measure not found.") -> None:
        super().__init__(message)


class UnitOfMeasureInactiveError(ConflictError):
    """Raised when attempting to assign an inactive unit of measure."""

    error_code = "UNIT_OF_MEASURE_INACTIVE"

    def __init__(self, message: str = "Unit of measure is inactive.") -> None:
        super().__init__(message)


class MaterialNotFoundError(NotFoundError):
    """Raised when a material cannot be found within the caller's organization."""

    error_code = "MATERIAL_NOT_FOUND"

    def __init__(self, message: str = "Material not found.") -> None:
        super().__init__(message)


class MaterialUomLockedError(ConflictError):
    """Raised when attempting to change UOM on a material with existing stock or transactions."""

    error_code = "MATERIAL_UOM_LOCKED"

    def __init__(
        self,
        message: str = (
            "Cannot change Unit of Measure once stock or inventory transactions exist."
        ),
    ) -> None:
        super().__init__(message)


class InvalidQuantityPrecisionError(ValidationError):
    """Raised when a decimal quantity violates the selected UOM's decimal precision."""

    error_code = "INVALID_QUANTITY_PRECISION"


class StockPolicyValidationError(ValidationError):
    """Raised when stock policy thresholds fail validation (e.g., max < min or negative)."""

    error_code = "STOCK_POLICY_VALIDATION_ERROR"


class InvalidWeightUnitError(ValidationError):
    """Raised when a non-weight unit is selected as a Material's weight unit."""

    error_code = "INVALID_WEIGHT_UNIT"


class MaterialInactiveError(ConflictError):
    """Raised when a stock mutation is attempted against an inactive material."""

    error_code = "MATERIAL_INACTIVE"

    def __init__(
        self,
        message: str = "Cannot record stock movements for an inactive material.",
    ) -> None:
        super().__init__(message)


class InsufficientStockError(ConflictError):
    """Raised when an issue or negative adjustment would produce negative stock."""

    error_code = "INSUFFICIENT_STOCK"

    def __init__(
        self,
        message: str = "Insufficient on-hand stock for this operation.",
    ) -> None:
        super().__init__(message)


class IdempotencyConflictError(ConflictError):
    """Raised when an idempotency key is reused with different operation parameters."""

    error_code = "IDEMPOTENCY_KEY_CONFLICT"

    def __init__(
        self,
        message: str = (
            "Idempotency key was already used for a different stock operation."
        ),
    ) -> None:
        super().__init__(message)


class CompatibleAssetNotFoundError(NotFoundError):
    """Raised when a target asset or compatibility link cannot be found in the organization."""

    error_code = "COMPATIBLE_ASSET_NOT_FOUND"

    def __init__(self, message: str = "Compatible asset was not found.") -> None:
        super().__init__(message)


class CompatibleAssetAlreadyLinkedError(ConflictError):
    """Raised when attempting to link an asset that is already compatible with the material."""

    error_code = "COMPATIBLE_ASSET_ALREADY_LINKED"

    def __init__(
        self,
        message: str = "Asset is already linked as compatible with this material.",
    ) -> None:
        super().__init__(message)


class CompatibleAssetIneligibleError(ConflictError):
    """Raised when attempting to link an archived, inactive, or decommissioned asset."""

    error_code = "COMPATIBLE_ASSET_INELIGIBLE"

    def __init__(
        self,
        message: str = "Archived, inactive, or decommissioned assets cannot be linked.",
    ) -> None:
        super().__init__(message)


class MaterialDocumentNotFoundError(NotFoundError):
    """Raised when a material document link or target file object is not found in the org."""

    error_code = "MATERIAL_DOCUMENT_NOT_FOUND"

    def __init__(self, message: str = "Material document not found.") -> None:
        super().__init__(message)


class MaterialDocumentAlreadyAttachedError(ConflictError):
    """Raised when attempting to attach a file object already attached to the material."""

    error_code = "MATERIAL_DOCUMENT_ALREADY_ATTACHED"

    def __init__(
        self,
        message: str = "This file is already attached to the material.",
    ) -> None:
        super().__init__(message)

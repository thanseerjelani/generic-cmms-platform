"""Domain exceptions for the Checklists module (Phase 1)."""

from __future__ import annotations

from app.core.exceptions import ConflictError, NotFoundError, ValidationError


class ChecklistGroupNotFoundError(NotFoundError):
    """Requested standard checklist group was not found."""

    error_code = "CHECKLIST_GROUP_NOT_FOUND"


class ChecklistGroupConflictError(ConflictError):
    """Checklist group code, name, or display order conflicts with an existing record."""

    error_code = "CHECKLIST_GROUP_CONFLICT"


class CheckpointLibraryItemNotFoundError(NotFoundError):
    """Requested checkpoint library item was not found."""

    error_code = "CHECKPOINT_LIBRARY_ITEM_NOT_FOUND"


class CheckpointLibraryItemConflictError(ConflictError):
    """Checkpoint library item code or ordering conflicts with an existing record."""

    error_code = "CHECKPOINT_LIBRARY_ITEM_CONFLICT"


class ChecklistTemplateNotFoundError(NotFoundError):
    """Requested checklist template was not found in the caller's organization."""

    error_code = "CHECKLIST_TEMPLATE_NOT_FOUND"


class ChecklistTemplateNameConflictError(ConflictError):
    """Checklist template name already exists in the organization."""

    error_code = "CHECKLIST_TEMPLATE_NAME_CONFLICT"


class ChecklistTemplateRetiredError(ConflictError):
    """Checklist template has been retired and cannot be modified or extended."""

    error_code = "CHECKLIST_TEMPLATE_RETIRED"


class ChecklistTemplateVersionNotFoundError(NotFoundError):
    """Requested checklist template version was not found in the caller's organization."""

    error_code = "CHECKLIST_TEMPLATE_VERSION_NOT_FOUND"


class ChecklistTemplateVersionImmutableError(ConflictError):
    """Published or retired checklist template versions are strictly immutable."""

    error_code = "CHECKLIST_TEMPLATE_VERSION_IMMUTABLE"


class ChecklistTemplateDraftAlreadyExistsError(ConflictError):
    """Template already has an active draft version."""

    error_code = "CHECKLIST_TEMPLATE_DRAFT_ALREADY_EXISTS"


class ChecklistTemplateGroupNotFoundError(NotFoundError):
    """Requested template group was not found in this template version."""

    error_code = "CHECKLIST_TEMPLATE_GROUP_NOT_FOUND"


class ChecklistTemplateGroupConflictError(ConflictError):
    """Template group already exists in this version or ordering is conflicting."""

    error_code = "CHECKLIST_TEMPLATE_GROUP_CONFLICT"


class ChecklistTemplateCheckpointNotFoundError(NotFoundError):
    """Requested template checkpoint was not found in this template group."""

    error_code = "CHECKLIST_TEMPLATE_CHECKPOINT_NOT_FOUND"


class ChecklistTemplateCheckpointConflictError(ConflictError):
    """Checkpoint code or ordering conflicts within the template group."""

    error_code = "CHECKLIST_TEMPLATE_CHECKPOINT_CONFLICT"


class ChecklistTemplatePublishValidationError(ValidationError):
    """Draft template version failed pre-publish completeness or consistency validation."""

    error_code = "CHECKLIST_TEMPLATE_PUBLISH_INVALID"


class ChecklistTemplateLifecycleError(ConflictError):
    """Requested lifecycle transition is not permitted from the current state."""

    error_code = "CHECKLIST_TEMPLATE_LIFECYCLE_INVALID"

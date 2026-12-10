"""Pydantic schemas for Checklist Templates, Versions, Draft Editing, Preview & Comparison.

All write request schemas strictly enforce ``ConfigDict(extra="forbid")`` so
any unknown, frequency, interval, recurrence, scheduling, or Work Order fields
are rejected with HTTP 422 rather than silently ignored.
"""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.checklists.enums import CheckpointResponseType, TemplateVersionState


def _strip_required(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} must not be blank.")
    return cleaned


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


_BOOLEAN_TRUE_VALUES: frozenset[str] = frozenset({"yes", "true"})
_BOOLEAN_FALSE_VALUES: frozenset[str] = frozenset({"no", "false"})
_NUMERIC_COMPARISON_RE = re.compile(r"^(>=|<=|>|<|=)\s*([+-]?\d+(?:\.\d+)?)$")
_NUMERIC_RANGE_RE = re.compile(
    r"^([+-]?\d+(?:\.\d+)?)\s*(?:-|to|\u2013)\s*([+-]?\d+(?:\.\d+)?)$",
    re.I,
)


def validate_expected_value_for_type(
    response_type: CheckpointResponseType,
    expected_value: str | None,
) -> str | None:
    """Validate optional expected_value according to BOOLEAN / NUMERIC / TEXT response_type."""
    cleaned = _strip_optional(expected_value)
    if cleaned is None:
        return None
    if response_type == CheckpointResponseType.BOOLEAN:
        lowered = cleaned.lower()
        if lowered in _BOOLEAN_TRUE_VALUES:
            return "Yes"
        if lowered in _BOOLEAN_FALSE_VALUES:
            return "No"
        raise ValueError(
            "Expected value for Yes/No (BOOLEAN) checkpoints must be Yes, No, True, or False."
        )
    if response_type == CheckpointResponseType.NUMERIC:
        if _NUMERIC_COMPARISON_RE.match(cleaned) or _NUMERIC_RANGE_RE.match(cleaned):
            return cleaned
        try:
            parsed = Decimal(cleaned)
        except InvalidOperation as exc:
            raise ValueError(
                "Expected value for Number (NUMERIC) checkpoints must be a valid number, "
                "comparison (e.g. >= 2.0), or numeric range (e.g. 60 - 80)."
            ) from exc
        if not parsed.is_finite():
            raise ValueError(
                "Expected value for Number (NUMERIC) checkpoints must be a finite number."
            )
        return cleaned
    return cleaned


# ── Write Request Schemas (all extra="forbid") ────────────────────────────────


class FlatCheckpointInput(BaseModel):
    """Flat checkpoint definition for creating or updating a Checklist without groups."""

    model_config = ConfigDict(extra="forbid")

    source_library_item_id: UUID | None = None
    code: str = Field(..., min_length=1, max_length=80)
    prompt_snapshot: str = Field(..., min_length=1, max_length=2000)
    response_type: CheckpointResponseType
    is_required: bool = True
    instructions: str | None = Field(default=None, max_length=2000)
    unit: str | None = Field(default=None, max_length=40)
    expected_value: str | None = Field(default=None, max_length=120)

    @field_validator("code")
    @classmethod
    def _validate_code(cls, value: str) -> str:
        return _strip_required(value, "Checkpoint code").upper()

    @field_validator("prompt_snapshot")
    @classmethod
    def _validate_prompt(cls, value: str) -> str:
        return _strip_required(value, "Checkpoint description")

    @field_validator("instructions", "unit", "expected_value")
    @classmethod
    def _validate_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _validate_expected(self) -> FlatCheckpointInput:
        self.expected_value = validate_expected_value_for_type(
            self.response_type,
            self.expected_value,
        )
        return self


class ChecklistTemplateCreateRequest(BaseModel):
    """Create a new organization-scoped checklist with Version 1 DRAFT and optional checkpoints."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=4000)
    checkpoints: list[FlatCheckpointInput] | None = None

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        return _strip_required(value, "Checklist name")

    @field_validator("description")
    @classmethod
    def _validate_description(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @field_validator("checkpoints")
    @classmethod
    def _validate_checkpoints(
        cls, value: list[FlatCheckpointInput] | None
    ) -> list[FlatCheckpointInput] | None:
        if value is not None and len(value) == 0:
            raise ValueError("At least one checkpoint is required when checkpoints are provided.")
        return value


class DraftCheckpointInput(BaseModel):
    """Checkpoint payload used for bulk draft version updates."""

    model_config = ConfigDict(extra="forbid")

    source_library_item_id: UUID | None = None
    code: str | None = Field(default=None, min_length=1, max_length=80)
    prompt_snapshot: str | None = Field(default=None, min_length=1, max_length=2000)
    response_type: CheckpointResponseType
    is_required: bool = True
    instructions: str | None = Field(default=None, max_length=2000)
    unit: str | None = Field(default=None, max_length=40)
    expected_value: str | None = Field(default=None, max_length=120)

    @field_validator("code")
    @classmethod
    def _validate_code(cls, value: str | None) -> str | None:
        cleaned = _strip_optional(value)
        return cleaned.upper() if cleaned else None

    @field_validator("prompt_snapshot", "instructions", "unit", "expected_value")
    @classmethod
    def _validate_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _validate_expected(self) -> DraftCheckpointInput:
        self.expected_value = validate_expected_value_for_type(
            self.response_type,
            self.expected_value,
        )
        return self


class DraftGroupInput(BaseModel):
    """Group payload used for legacy grouped bulk draft version updates."""

    model_config = ConfigDict(extra="forbid")

    group_catalog_id: UUID
    group_name_snapshot: str | None = Field(default=None, min_length=1, max_length=160)
    checkpoints: list[DraftCheckpointInput] = Field(default_factory=list)

    @field_validator("group_name_snapshot")
    @classmethod
    def _validate_group_name(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class ChecklistTemplateVersionDraftUpdateRequest(BaseModel):
    """Update draft metadata and optionally replace flat checkpoints or legacy groups."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=4000)
    change_summary: str | None = Field(default=None, max_length=2000)
    checkpoints: list[FlatCheckpointInput] | None = None
    groups: list[DraftGroupInput] | None = None

    @field_validator("title")
    @classmethod
    def _validate_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required(value, "Title")

    @field_validator("description", "change_summary")
    @classmethod
    def _validate_optional_text(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _validate_mutually_exclusive(self) -> ChecklistTemplateVersionDraftUpdateRequest:
        if self.checkpoints is not None and self.groups is not None:
            raise ValueError("Provide either 'checkpoints' or 'groups', not both.")
        return self


class TemplateGroupAddRequest(BaseModel):
    """Add a canonical maintenance group to a draft template version."""

    model_config = ConfigDict(extra="forbid")

    group_catalog_id: UUID
    group_name_snapshot: str | None = Field(default=None, min_length=1, max_length=160)
    display_order: int | None = Field(default=None, ge=1)

    @field_validator("group_name_snapshot")
    @classmethod
    def _validate_group_name(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class TemplateGroupReorderRequest(BaseModel):
    """Reorder all groups within a draft template version."""

    model_config = ConfigDict(extra="forbid")

    group_ids: list[UUID] = Field(..., min_length=1)


class TemplateCheckpointAddRequest(BaseModel):
    """Add a checkpoint to a group within a draft template version.

    ``response_type`` is mandatory and explicitly chosen by the author
    (``BOOLEAN``, ``NUMERIC``, or ``TEXT``).
    """

    model_config = ConfigDict(extra="forbid")

    source_library_item_id: UUID | None = None
    code: str | None = Field(default=None, min_length=1, max_length=80)
    prompt_snapshot: str | None = Field(default=None, min_length=1, max_length=2000)
    response_type: CheckpointResponseType
    is_required: bool = True
    display_order: int | None = Field(default=None, ge=1)
    instructions: str | None = Field(default=None, max_length=2000)
    unit: str | None = Field(default=None, max_length=40)
    expected_value: str | None = Field(default=None, max_length=120)

    @field_validator("code")
    @classmethod
    def _validate_code(cls, value: str | None) -> str | None:
        cleaned = _strip_optional(value)
        return cleaned.upper() if cleaned else None

    @field_validator("prompt_snapshot", "instructions", "unit", "expected_value")
    @classmethod
    def _validate_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _validate_expected(self) -> TemplateCheckpointAddRequest:
        self.expected_value = validate_expected_value_for_type(
            self.response_type,
            self.expected_value,
        )
        return self


class TemplateCheckpointUpdateRequest(BaseModel):
    """Update a checkpoint inside a draft template version."""

    model_config = ConfigDict(extra="forbid")

    code: str | None = Field(default=None, min_length=1, max_length=80)
    prompt_snapshot: str | None = Field(default=None, min_length=1, max_length=2000)
    response_type: CheckpointResponseType | None = None
    is_required: bool | None = None
    instructions: str | None = Field(default=None, max_length=2000)
    unit: str | None = Field(default=None, max_length=40)
    expected_value: str | None = Field(default=None, max_length=120)

    @field_validator("code")
    @classmethod
    def _validate_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required(value, "Checkpoint code").upper()

    @field_validator("prompt_snapshot")
    @classmethod
    def _validate_prompt(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required(value, "Checkpoint prompt")

    @field_validator("instructions", "unit", "expected_value")
    @classmethod
    def _validate_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class TemplateCheckpointReorderRequest(BaseModel):
    """Reorder all checkpoints inside a draft template group."""

    model_config = ConfigDict(extra="forbid")

    checkpoint_ids: list[UUID] = Field(..., min_length=1)


class CreateDraftFromPublishedRequest(BaseModel):
    """Create the next DRAFT version copied from a PUBLISHED version."""

    model_config = ConfigDict(extra="forbid")

    source_version_id: UUID | None = None
    change_summary: str | None = Field(default=None, max_length=2000)

    @field_validator("change_summary")
    @classmethod
    def _validate_change_summary(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class PublishVersionRequest(BaseModel):
    """Optional publish metadata (strictly forbids extra fields)."""

    model_config = ConfigDict(extra="forbid")

    change_summary: str | None = Field(default=None, max_length=2000)

    @field_validator("change_summary")
    @classmethod
    def _validate_change_summary(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class RetireRequest(BaseModel):
    """Optional retirement reason (strictly forbids extra fields)."""

    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=1000)

    @field_validator("reason")
    @classmethod
    def _validate_reason(cls, value: str | None) -> str | None:
        return _strip_optional(value)


# ── Response Schemas ──────────────────────────────────────────────────────────


class ChecklistTemplateCheckpointOut(BaseModel):
    """Serialized template checkpoint snapshot."""

    id: UUID
    template_version_id: UUID
    template_group_id: UUID | None = None
    source_library_item_id: UUID | None = None
    source_library_item_code: str | None = None
    source_document: str | None = None
    source_pages: str | None = None
    code: str
    prompt_snapshot: str
    response_type: CheckpointResponseType
    is_required: bool
    display_order: int
    instructions: str | None = None
    unit: str | None = None
    expected_value: str | None = None
    created_at: datetime
    updated_at: datetime


class ChecklistTemplateGroupOut(BaseModel):
    """Serialized template group snapshot with ordered checkpoints."""

    id: UUID
    template_version_id: UUID
    group_catalog_id: UUID
    group_catalog_code: str
    group_name_snapshot: str
    display_order: int
    checkpoints: list[ChecklistTemplateCheckpointOut]
    created_at: datetime
    updated_at: datetime


class ChecklistTemplateVersionSummaryOut(BaseModel):
    """Version metadata summary used in template detail and version history."""

    id: UUID
    template_id: UUID
    version_number: int
    state: TemplateVersionState
    title_snapshot: str
    description_snapshot: str | None = None
    change_summary: str | None = None
    content_hash: str | None = None
    source_version_id: UUID | None = None
    group_count: int
    checkpoint_count: int
    published_at: datetime | None = None
    published_by_user_id: UUID | None = None
    retired_at: datetime | None = None
    retired_by_user_id: UUID | None = None
    created_by_user_id: UUID | None = None
    updated_by_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class ChecklistTemplateVersionDetailOut(ChecklistTemplateVersionSummaryOut):
    """Full version representation including ordered flat checkpoints and legacy groups."""

    template_code: str
    template_is_active: bool
    checkpoints: list[ChecklistTemplateCheckpointOut] = Field(default_factory=list)
    groups: list[ChecklistTemplateGroupOut] = Field(default_factory=list)


class ChecklistTemplateVersionListResponse(BaseModel):
    """Version history response for a checklist template."""

    template_id: UUID
    template_code: str
    items: list[ChecklistTemplateVersionSummaryOut]
    total: int


class ChecklistTemplateSummaryOut(BaseModel):
    """Checklist summary for library list views."""

    id: UUID
    organization_id: UUID
    template_code: str
    name: str
    description: str | None = None
    is_active: bool
    is_system_seeded: bool = False
    source_group_catalog_id: UUID | None = None
    status: str = "DRAFT"
    current_published_version_id: UUID | None = None
    current_published_version_number: int | None = None
    active_draft_version_id: UUID | None = None
    active_draft_version_number: int | None = None
    latest_version_number: int
    version_count: int
    group_count: int
    checkpoint_count: int
    published_checkpoint_count: int | None = None
    retired_at: datetime | None = None
    retired_by_user_id: UUID | None = None
    created_by_user_id: UUID | None = None
    updated_by_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class ChecklistTemplateDetailOut(ChecklistTemplateSummaryOut):
    """Checklist detail with current version checkpoints, active draft, and version history."""

    current_version: ChecklistTemplateVersionDetailOut | None = None
    active_draft_version: ChecklistTemplateVersionDetailOut | None = None
    versions: list[ChecklistTemplateVersionSummaryOut]


class ChecklistTemplateListResponse(BaseModel):
    """Paginated list of organization-scoped checklist templates."""

    items: list[ChecklistTemplateSummaryOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class ChecklistVersionPreviewCheckpointOut(BaseModel):
    """Preview representation of a checkpoint for technician-style preview."""

    checkpoint_id: UUID
    code: str
    display_order: int
    prompt: str
    response_type: CheckpointResponseType
    is_required: bool
    instructions: str | None = None
    unit: str | None = None
    expected_value: str | None = None
    source_pages: str | None = None


class ChecklistVersionPreviewGroupOut(BaseModel):
    """Preview representation of an ordered group."""

    template_group_id: UUID
    group_catalog_id: UUID
    group_catalog_code: str
    group_name: str
    display_order: int
    checkpoints: list[ChecklistVersionPreviewCheckpointOut]


class ChecklistTemplateVersionPreviewOut(BaseModel):
    """Structured read-only preview of a checklist version."""

    template_id: UUID
    template_code: str
    version_id: UUID
    version_number: int
    state: TemplateVersionState
    title: str
    description: str | None = None
    created_at: datetime
    content_hash: str | None = None
    total_groups: int
    total_checkpoints: int
    checkpoints: list[ChecklistVersionPreviewCheckpointOut] = Field(default_factory=list)
    groups: list[ChecklistVersionPreviewGroupOut] = Field(default_factory=list)


# ── Version Comparison Schemas ────────────────────────────────────────────────


class FieldChangeOut(BaseModel):
    """Before/after diff for a single attribute."""

    field: str
    before: Any
    after: Any


class GroupDiffEntryOut(BaseModel):
    """Group-level difference between two template versions."""

    group_catalog_id: UUID
    group_catalog_code: str
    group_name_before: str | None = None
    group_name_after: str | None = None
    display_order_before: int | None = None
    display_order_after: int | None = None
    change_type: str
    field_changes: list[FieldChangeOut] = Field(default_factory=list)


class CheckpointDiffEntryOut(BaseModel):
    """Checkpoint-level difference between two template versions."""

    code: str
    group_catalog_id: UUID | None = None
    group_catalog_code: str | None = None
    group_name: str | None = None
    prompt_before: str | None = None
    prompt_after: str | None = None
    response_type_before: CheckpointResponseType | None = None
    response_type_after: CheckpointResponseType | None = None
    display_order_before: int | None = None
    display_order_after: int | None = None
    change_type: str
    field_changes: list[FieldChangeOut] = Field(default_factory=list)


class VersionComparisonSummaryOut(BaseModel):
    """Summary counts for a template version comparison."""

    has_changes: bool
    groups_added: int
    groups_removed: int
    groups_reordered: int
    groups_modified: int
    checkpoints_added: int
    checkpoints_removed: int
    checkpoints_reordered: int
    checkpoints_modified: int


class ChecklistTemplateVersionCompareResponse(BaseModel):
    """Structured diff between two versions of the same checklist template."""

    template_id: UUID
    template_code: str
    from_version: ChecklistTemplateVersionSummaryOut
    to_version: ChecklistTemplateVersionSummaryOut
    metadata_changes: list[FieldChangeOut]
    group_changes: list[GroupDiffEntryOut]
    checkpoint_changes: list[CheckpointDiffEntryOut]
    summary: VersionComparisonSummaryOut

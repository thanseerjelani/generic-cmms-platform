"""Service layer for Checklist Templates, Immutable Versions, Preview & Comparison.

Enforces:
- Strict organization isolation (cross-org lookups return 404).
- Server-side immutable template code generation (``CHK-000001``).
- Draft-only mutability; published and retired versions are strictly immutable.
- Complete pre-publish validation & deterministic SHA-256 content hashing.
- Atomic publish and retirement lifecycle transitions.
- Deep-copy creation of a new draft version from a published version.
- Structured version history and two-version diff comparison.
- Core ``core.audit_logs`` recording for all mutating operations.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
from datetime import date, datetime, timezone
from typing import Any
from uuid import UUID

import structlog
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.checklists.code_generator import generate_template_code
from app.modules.checklists.enums import CheckpointResponseType, TemplateVersionState
from app.modules.checklists.exceptions import (
    ChecklistGroupNotFoundError,
    ChecklistTemplateCheckpointConflictError,
    ChecklistTemplateCheckpointNotFoundError,
    ChecklistTemplateDraftAlreadyExistsError,
    ChecklistTemplateGroupConflictError,
    ChecklistTemplateGroupNotFoundError,
    ChecklistTemplateLifecycleError,
    ChecklistTemplateNameConflictError,
    ChecklistTemplateNotFoundError,
    ChecklistTemplatePublishValidationError,
    ChecklistTemplateRetiredError,
    ChecklistTemplateVersionImmutableError,
    ChecklistTemplateVersionNotFoundError,
    CheckpointLibraryItemNotFoundError,
)
from app.modules.checklists.models.template import (
    ChecklistTemplate,
    ChecklistTemplateCheckpoint,
    ChecklistTemplateGroup,
    ChecklistTemplateVersion,
)
from app.modules.checklists.repositories.catalogue_repository import (
    ChecklistCatalogueRepository,
)
from app.modules.checklists.repositories.template_repository import (
    ChecklistTemplateRepository,
)
from app.modules.checklists.schemas.template import (
    ChecklistTemplateCheckpointOut,
    ChecklistTemplateCreateRequest,
    ChecklistTemplateDetailOut,
    ChecklistTemplateGroupOut,
    ChecklistTemplateListResponse,
    ChecklistTemplateSummaryOut,
    ChecklistTemplateVersionCompareResponse,
    ChecklistTemplateVersionDetailOut,
    ChecklistTemplateVersionDraftUpdateRequest,
    ChecklistTemplateVersionListResponse,
    ChecklistTemplateVersionPreviewOut,
    ChecklistTemplateVersionSummaryOut,
    ChecklistVersionPreviewCheckpointOut,
    ChecklistVersionPreviewGroupOut,
    CheckpointDiffEntryOut,
    CreateDraftFromPublishedRequest,
    FieldChangeOut,
    GroupDiffEntryOut,
    PublishVersionRequest,
    RetireRequest,
    TemplateCheckpointAddRequest,
    TemplateCheckpointReorderRequest,
    TemplateCheckpointUpdateRequest,
    TemplateGroupAddRequest,
    TemplateGroupReorderRequest,
    VersionComparisonSummaryOut,
    validate_expected_value_for_type,
)
from app.modules.checklists.services.provisioning_service import (
    ChecklistProvisioningService,
)
from app.modules.identity.models import AuditLog

logger = structlog.get_logger(__name__)

VALID_RESPONSE_TYPES: frozenset[str] = frozenset(rt.value for rt in CheckpointResponseType)

_RESPONSE_TYPE_EXPORT_LABELS: dict[str, str] = {
    CheckpointResponseType.BOOLEAN.value: "Yes/No",
    CheckpointResponseType.NUMERIC.value: "Number",
    CheckpointResponseType.TEXT.value: "Text",
}


# ── Pure Deterministic Domain Helpers ─────────────────────────────────────────


def _ordered_version_checkpoints(
    version: ChecklistTemplateVersion,
) -> list[ChecklistTemplateCheckpoint]:
    """Return ordered checkpoints for both flat versions and legacy grouped versions."""
    if version.groups:
        ordered_groups = sorted(version.groups, key=lambda g: g.display_order)
        grouped_cps = [
            cp
            for grp in ordered_groups
            for cp in sorted(grp.checkpoints, key=lambda c: c.display_order)
        ]
        # Include any direct flat checkpoints not attached to a group
        grouped_ids = {cp.id for cp in grouped_cps}
        extra_flat = sorted(
            [cp for cp in version.checkpoints if cp.id not in grouped_ids],
            key=lambda c: c.display_order,
        )
        return [*grouped_cps, *extra_flat]
    return sorted(version.checkpoints, key=lambda c: c.display_order)


def compute_version_content_hash(version: ChecklistTemplateVersion) -> str:
    """Compute a deterministic SHA-256 hex digest of a template version's content.

    Excludes mutable database timestamps and surrogate row UUIDs so identical
    logical content always yields the exact same digest.
    """
    if version.groups:
        ordered_groups = sorted(version.groups, key=lambda g: g.display_order)
        canonical_payload: dict[str, Any] = {
            "title_snapshot": version.title_snapshot,
            "description_snapshot": version.description_snapshot,
            "groups": [
                {
                    "group_catalog_code": group.group_catalog.code,
                    "group_name_snapshot": group.group_name_snapshot,
                    "display_order": group.display_order,
                    "checkpoints": [
                        {
                            "code": cp.code,
                            "source_library_item_code": (
                                cp.source_library_item.code if cp.source_library_item else None
                            ),
                            "prompt_snapshot": cp.prompt_snapshot,
                            "response_type": cp.response_type,
                            "is_required": cp.is_required,
                            "display_order": cp.display_order,
                            "instructions": cp.instructions,
                            "unit": cp.unit,
                            "expected_value": cp.expected_value,
                        }
                        for cp in sorted(group.checkpoints, key=lambda c: c.display_order)
                    ],
                }
                for group in ordered_groups
            ],
        }
    else:
        ordered_cps = sorted(version.checkpoints, key=lambda c: c.display_order)
        canonical_payload = {
            "title_snapshot": version.title_snapshot,
            "description_snapshot": version.description_snapshot,
            "checkpoints": [
                {
                    "code": cp.code,
                    "source_library_item_code": (
                        cp.source_library_item.code if cp.source_library_item else None
                    ),
                    "prompt_snapshot": cp.prompt_snapshot,
                    "response_type": cp.response_type,
                    "is_required": cp.is_required,
                    "display_order": cp.display_order,
                    "instructions": cp.instructions,
                    "unit": cp.unit,
                    "expected_value": cp.expected_value,
                }
                for cp in ordered_cps
            ],
        }
    encoded = json.dumps(canonical_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def build_version_comparison(
    template: ChecklistTemplate,
    from_version: ChecklistTemplateVersion,
    to_version: ChecklistTemplateVersion,
) -> ChecklistTemplateVersionCompareResponse:
    """Compute structured group, checkpoint, ordering, and metadata differences."""
    metadata_changes: list[FieldChangeOut] = []
    if from_version.title_snapshot != to_version.title_snapshot:
        metadata_changes.append(
            FieldChangeOut(
                field="title_snapshot",
                before=from_version.title_snapshot,
                after=to_version.title_snapshot,
            )
        )
    if from_version.description_snapshot != to_version.description_snapshot:
        metadata_changes.append(
            FieldChangeOut(
                field="description_snapshot",
                before=from_version.description_snapshot,
                after=to_version.description_snapshot,
            )
        )

    from_groups = {g.group_catalog_id: g for g in from_version.groups}
    to_groups = {g.group_catalog_id: g for g in to_version.groups}

    group_changes: list[GroupDiffEntryOut] = []
    groups_added = 0
    groups_removed = 0
    groups_reordered = 0
    groups_modified = 0

    for g_id, to_g in sorted(to_groups.items(), key=lambda kv: kv[1].display_order):
        if g_id not in from_groups:
            groups_added += 1
            group_changes.append(
                GroupDiffEntryOut(
                    group_catalog_id=g_id,
                    group_catalog_code=to_g.group_catalog.code,
                    group_name_before=None,
                    group_name_after=to_g.group_name_snapshot,
                    display_order_before=None,
                    display_order_after=to_g.display_order,
                    change_type="ADDED",
                    field_changes=[],
                )
            )
        else:
            from_g = from_groups[g_id]
            field_changes: list[FieldChangeOut] = []
            if from_g.group_name_snapshot != to_g.group_name_snapshot:
                field_changes.append(
                    FieldChangeOut(
                        field="group_name_snapshot",
                        before=from_g.group_name_snapshot,
                        after=to_g.group_name_snapshot,
                    )
                )
            if from_g.display_order != to_g.display_order:
                field_changes.append(
                    FieldChangeOut(
                        field="display_order",
                        before=from_g.display_order,
                        after=to_g.display_order,
                    )
                )
            if field_changes:
                if (
                    len(field_changes) == 1
                    and field_changes[0].field == "display_order"
                ):
                    change_type = "REORDERED"
                    groups_reordered += 1
                else:
                    change_type = "MODIFIED"
                    groups_modified += 1
                    if from_g.display_order != to_g.display_order:
                        groups_reordered += 1
                group_changes.append(
                    GroupDiffEntryOut(
                        group_catalog_id=g_id,
                        group_catalog_code=to_g.group_catalog.code,
                        group_name_before=from_g.group_name_snapshot,
                        group_name_after=to_g.group_name_snapshot,
                        display_order_before=from_g.display_order,
                        display_order_after=to_g.display_order,
                        change_type=change_type,
                        field_changes=field_changes,
                    )
                )

    for g_id, from_g in sorted(from_groups.items(), key=lambda kv: kv[1].display_order):
        if g_id not in to_groups:
            groups_removed += 1
            group_changes.append(
                GroupDiffEntryOut(
                    group_catalog_id=g_id,
                    group_catalog_code=from_g.group_catalog.code,
                    group_name_before=from_g.group_name_snapshot,
                    group_name_after=None,
                    display_order_before=from_g.display_order,
                    display_order_after=None,
                    change_type="REMOVED",
                    field_changes=[],
                )
            )

    # Checkpoint-level diff keyed by (group_catalog_id or None, checkpoint.code)
    from_cps: dict[
        tuple[UUID | None, str],
        tuple[ChecklistTemplateGroup | None, ChecklistTemplateCheckpoint],
    ] = {}
    if from_version.groups:
        for g in from_version.groups:
            for cp in g.checkpoints:
                from_cps[(g.group_catalog_id, cp.code)] = (g, cp)
    else:
        for cp in from_version.checkpoints:
            from_cps[(None, cp.code)] = (None, cp)

    to_cps: dict[
        tuple[UUID | None, str],
        tuple[ChecklistTemplateGroup | None, ChecklistTemplateCheckpoint],
    ] = {}
    if to_version.groups:
        for g in to_version.groups:
            for cp in g.checkpoints:
                to_cps[(g.group_catalog_id, cp.code)] = (g, cp)
    else:
        for cp in to_version.checkpoints:
            to_cps[(None, cp.code)] = (None, cp)

    checkpoint_changes: list[CheckpointDiffEntryOut] = []
    checkpoints_added = 0
    checkpoints_removed = 0
    checkpoints_reordered = 0
    checkpoints_modified = 0

    for key, (to_grp, to_cp) in sorted(
        to_cps.items(),
        key=lambda kv: (kv[1][0].display_order if kv[1][0] else 0, kv[1][1].display_order),
    ):
        if key not in from_cps:
            checkpoints_added += 1
            checkpoint_changes.append(
                CheckpointDiffEntryOut(
                    code=to_cp.code,
                    group_catalog_id=to_grp.group_catalog_id if to_grp else None,
                    group_catalog_code=to_grp.group_catalog.code if to_grp else None,
                    group_name=to_grp.group_name_snapshot if to_grp else None,
                    prompt_before=None,
                    prompt_after=to_cp.prompt_snapshot,
                    response_type_before=None,
                    response_type_after=CheckpointResponseType(to_cp.response_type),
                    display_order_before=None,
                    display_order_after=to_cp.display_order,
                    change_type="ADDED",
                    field_changes=[],
                )
            )
        else:
            _, from_cp = from_cps[key]
            cp_field_changes: list[FieldChangeOut] = []
            comparable_fields = (
                "prompt_snapshot",
                "response_type",
                "is_required",
                "display_order",
                "instructions",
                "unit",
                "expected_value",
            )
            for fname in comparable_fields:
                before_val = getattr(from_cp, fname)
                after_val = getattr(to_cp, fname)
                if before_val != after_val:
                    cp_field_changes.append(
                        FieldChangeOut(field=fname, before=before_val, after=after_val)
                    )
            if cp_field_changes:
                if (
                    len(cp_field_changes) == 1
                    and cp_field_changes[0].field == "display_order"
                ):
                    cp_change_type = "REORDERED"
                    checkpoints_reordered += 1
                else:
                    cp_change_type = "MODIFIED"
                    checkpoints_modified += 1
                    if from_cp.display_order != to_cp.display_order:
                        checkpoints_reordered += 1
                checkpoint_changes.append(
                    CheckpointDiffEntryOut(
                        code=to_cp.code,
                        group_catalog_id=to_grp.group_catalog_id if to_grp else None,
                        group_catalog_code=to_grp.group_catalog.code if to_grp else None,
                        group_name=to_grp.group_name_snapshot if to_grp else None,
                        prompt_before=from_cp.prompt_snapshot,
                        prompt_after=to_cp.prompt_snapshot,
                        response_type_before=CheckpointResponseType(from_cp.response_type),
                        response_type_after=CheckpointResponseType(to_cp.response_type),
                        display_order_before=from_cp.display_order,
                        display_order_after=to_cp.display_order,
                        change_type=cp_change_type,
                        field_changes=cp_field_changes,
                    )
                )

    for key, (from_grp, from_cp) in sorted(
        from_cps.items(),
        key=lambda kv: (kv[1][0].display_order if kv[1][0] else 0, kv[1][1].display_order),
    ):
        if key not in to_cps:
            checkpoints_removed += 1
            checkpoint_changes.append(
                CheckpointDiffEntryOut(
                    code=from_cp.code,
                    group_catalog_id=from_grp.group_catalog_id if from_grp else None,
                    group_catalog_code=from_grp.group_catalog.code if from_grp else None,
                    group_name=from_grp.group_name_snapshot if from_grp else None,
                    prompt_before=from_cp.prompt_snapshot,
                    prompt_after=None,
                    response_type_before=CheckpointResponseType(from_cp.response_type),
                    response_type_after=None,
                    display_order_before=from_cp.display_order,
                    display_order_after=None,
                    change_type="REMOVED",
                    field_changes=[],
                )
            )

    has_changes = bool(metadata_changes or group_changes or checkpoint_changes)
    summary = VersionComparisonSummaryOut(
        has_changes=has_changes,
        groups_added=groups_added,
        groups_removed=groups_removed,
        groups_reordered=groups_reordered,
        groups_modified=groups_modified,
        checkpoints_added=checkpoints_added,
        checkpoints_removed=checkpoints_removed,
        checkpoints_reordered=checkpoints_reordered,
        checkpoints_modified=checkpoints_modified,
    )
    return ChecklistTemplateVersionCompareResponse(
        template_id=template.id,
        template_code=template.template_code,
        from_version=_serialize_version_summary(from_version),
        to_version=_serialize_version_summary(to_version),
        metadata_changes=metadata_changes,
        group_changes=group_changes,
        checkpoint_changes=checkpoint_changes,
        summary=summary,
    )


# ── Serialization Helpers ─────────────────────────────────────────────────────


def _serialize_checkpoint(cp: ChecklistTemplateCheckpoint) -> ChecklistTemplateCheckpointOut:
    return ChecklistTemplateCheckpointOut(
        id=cp.id,
        template_version_id=cp.template_version_id,
        template_group_id=cp.template_group_id,
        source_library_item_id=cp.source_library_item_id,
        source_library_item_code=cp.source_library_item.code if cp.source_library_item else None,
        source_document=(
            cp.source_library_item.source_document if cp.source_library_item else None
        ),
        source_pages=cp.source_library_item.source_pages if cp.source_library_item else None,
        code=cp.code,
        prompt_snapshot=cp.prompt_snapshot,
        response_type=CheckpointResponseType(cp.response_type),
        is_required=cp.is_required,
        display_order=cp.display_order,
        instructions=cp.instructions,
        unit=cp.unit,
        expected_value=cp.expected_value,
        created_at=cp.created_at,
        updated_at=cp.updated_at,
    )


def _serialize_group(group: ChecklistTemplateGroup) -> ChecklistTemplateGroupOut:
    ordered_checkpoints = sorted(group.checkpoints, key=lambda c: c.display_order)
    return ChecklistTemplateGroupOut(
        id=group.id,
        template_version_id=group.template_version_id,
        group_catalog_id=group.group_catalog_id,
        group_catalog_code=group.group_catalog.code,
        group_name_snapshot=group.group_name_snapshot,
        display_order=group.display_order,
        checkpoints=[_serialize_checkpoint(cp) for cp in ordered_checkpoints],
        created_at=group.created_at,
        updated_at=group.updated_at,
    )


def _serialize_version_summary(
    version: ChecklistTemplateVersion,
) -> ChecklistTemplateVersionSummaryOut:
    group_count = len(version.groups)
    checkpoint_count = len(_ordered_version_checkpoints(version))
    return ChecklistTemplateVersionSummaryOut(
        id=version.id,
        template_id=version.template_id,
        version_number=version.version_number,
        state=TemplateVersionState(version.state),
        title_snapshot=version.title_snapshot,
        description_snapshot=version.description_snapshot,
        change_summary=version.change_summary,
        content_hash=version.content_hash,
        source_version_id=version.source_version_id,
        group_count=group_count,
        checkpoint_count=checkpoint_count,
        published_at=version.published_at,
        published_by_user_id=version.published_by_user_id,
        retired_at=version.retired_at,
        retired_by_user_id=version.retired_by_user_id,
        created_by_user_id=version.created_by_user_id,
        updated_by_user_id=version.updated_by_user_id,
        created_at=version.created_at,
        updated_at=version.updated_at,
    )


def _serialize_version_detail(
    version: ChecklistTemplateVersion,
) -> ChecklistTemplateVersionDetailOut:
    summary = _serialize_version_summary(version)
    ordered_groups = sorted(version.groups, key=lambda g: g.display_order)
    ordered_checkpoints = _ordered_version_checkpoints(version)
    return ChecklistTemplateVersionDetailOut(
        **summary.model_dump(),
        template_code=version.template.template_code,
        template_is_active=version.template.is_active,
        checkpoints=[_serialize_checkpoint(cp) for cp in ordered_checkpoints],
        groups=[_serialize_group(g) for g in ordered_groups],
    )


def _derive_template_status(
    template: ChecklistTemplate,
    current_published: ChecklistTemplateVersion | None,
    active_draft: ChecklistTemplateVersion | None,
) -> str:
    if not template.is_active:
        return "RETIRED"
    if current_published is not None and active_draft is not None:
        return "PUBLISHED_WITH_DRAFT"
    if current_published is not None:
        return "PUBLISHED"
    return "DRAFT"


def _serialize_template_summary(
    template: ChecklistTemplate,
) -> ChecklistTemplateSummaryOut:
    versions = sorted(template.versions, key=lambda v: v.version_number, reverse=True)
    latest_version = versions[0] if versions else None
    current_published = next(
        (v for v in versions if v.id == template.current_published_version_id),
        None,
    )
    active_draft = next(
        (v for v in versions if v.state == TemplateVersionState.DRAFT.value),
        None,
    )
    # Working reference version reflects active draft if present so library updates immediately
    working_version = active_draft or current_published or latest_version
    group_count = len(working_version.groups) if working_version else 0
    checkpoint_count = (
        len(_ordered_version_checkpoints(working_version)) if working_version else 0
    )
    published_checkpoint_count = (
        len(_ordered_version_checkpoints(current_published))
        if current_published is not None
        else None
    )
    status_label = _derive_template_status(template, current_published, active_draft)

    return ChecklistTemplateSummaryOut(
        id=template.id,
        organization_id=template.organization_id,
        template_code=template.template_code,
        name=template.name,
        description=template.description,
        is_active=template.is_active,
        is_system_seeded=template.is_system_seeded,
        source_group_catalog_id=template.source_group_catalog_id,
        status=status_label,
        current_published_version_id=template.current_published_version_id,
        current_published_version_number=(
            current_published.version_number if current_published else None
        ),
        active_draft_version_id=active_draft.id if active_draft else None,
        active_draft_version_number=active_draft.version_number if active_draft else None,
        latest_version_number=latest_version.version_number if latest_version else 0,
        version_count=len(versions),
        group_count=group_count,
        checkpoint_count=checkpoint_count,
        published_checkpoint_count=published_checkpoint_count,
        retired_at=template.retired_at,
        retired_by_user_id=template.retired_by_user_id,
        created_by_user_id=template.created_by_user_id,
        updated_by_user_id=template.updated_by_user_id,
        created_at=template.created_at,
        updated_at=template.updated_at,
    )


def _serialize_template_detail(
    template: ChecklistTemplate,
) -> ChecklistTemplateDetailOut:
    summary = _serialize_template_summary(template)
    versions = sorted(template.versions, key=lambda v: v.version_number, reverse=True)
    current_published = next(
        (v for v in versions if v.id == template.current_published_version_id),
        None,
    )
    active_draft = next(
        (v for v in versions if v.state == TemplateVersionState.DRAFT.value),
        None,
    )
    primary_version = current_published or active_draft or (versions[0] if versions else None)
    return ChecklistTemplateDetailOut(
        **summary.model_dump(),
        current_version=(
            _serialize_version_detail(primary_version) if primary_version is not None else None
        ),
        active_draft_version=(
            _serialize_version_detail(active_draft) if active_draft is not None else None
        ),
        versions=[_serialize_version_summary(v) for v in versions],
    )


# ── Service Implementation ────────────────────────────────────────────────────


class ChecklistTemplateService:
    """Domain service orchestrating Checklist Template and Version lifecycles."""

    def __init__(
        self,
        template_repo: ChecklistTemplateRepository,
        catalogue_repo: ChecklistCatalogueRepository,
    ) -> None:
        self.template_repo = template_repo
        self.catalogue_repo = catalogue_repo

    @property
    def session(self) -> AsyncSession:
        return self.template_repo.session

    def _record_audit(
        self,
        *,
        actor_user_id: UUID,
        organization_id: UUID,
        event_code: str,
        target_type: str,
        target_id: UUID,
        metadata: dict[str, Any],
    ) -> None:
        payload = {"organization_id": str(organization_id), **metadata}
        self.session.add(
            AuditLog(
                actor_user_id=actor_user_id,
                event_code=event_code,
                target_type=target_type,
                target_id=target_id,
                metadata_=payload,
            )
        )

    async def _require_mutable_draft_version(
        self,
        organization_id: UUID,
        version_id: UUID,
    ) -> ChecklistTemplateVersion:
        version = await self.template_repo.get_version_by_id(
            organization_id,
            version_id,
            with_content=True,
        )
        if version is None:
            raise ChecklistTemplateVersionNotFoundError(
                f"Checklist template version '{version_id}' was not found."
            )
        if not version.template.is_active:
            raise ChecklistTemplateRetiredError(
                "Checklist template is retired and cannot be edited."
            )
        if version.state != TemplateVersionState.DRAFT.value:
            raise ChecklistTemplateVersionImmutableError(
                f"Version {version.version_number} is {version.state} and cannot be modified. "
                "Create a new draft version to make changes."
            )
        return version

    # ── A. Create Template ────────────────────────────────────────────────────

    async def create_template(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: ChecklistTemplateCreateRequest,
    ) -> ChecklistTemplateDetailOut:
        """Create a new checklist with code, Version 1 DRAFT, and optional checkpoints."""
        existing = await self.template_repo.get_template_by_name(organization_id, payload.name)
        if existing is not None:
            raise ChecklistTemplateNameConflictError(
                f"Checklist '{payload.name}' already exists in this organization."
            )

        # Pre-validate initial flat checkpoints before persisting
        resolved_checkpoints: list[dict[str, Any]] = []
        if payload.checkpoints is not None:
            seen_codes: set[str] = set()
            for cp_input in payload.checkpoints:
                if cp_input.code in seen_codes:
                    raise ChecklistTemplateCheckpointConflictError(
                        f"Duplicate checkpoint code '{cp_input.code}' in checklist."
                    )
                seen_codes.add(cp_input.code)
                lib_item = None
                if cp_input.source_library_item_id is not None:
                    lib_item = await self.catalogue_repo.get_library_item_by_id(
                        cp_input.source_library_item_id
                    )
                    if lib_item is None or not lib_item.is_active:
                        raise CheckpointLibraryItemNotFoundError(
                            f"Checkpoint library item '{cp_input.source_library_item_id}' "
                            "was not found."
                        )
                resolved_checkpoints.append(
                    {
                        "source_library_item_id": lib_item.id if lib_item else None,
                        "code": cp_input.code,
                        "prompt_snapshot": cp_input.prompt_snapshot,
                        "response_type": cp_input.response_type.value,
                        "is_required": cp_input.is_required,
                        "instructions": cp_input.instructions,
                        "unit": cp_input.unit,
                        "expected_value": cp_input.expected_value,
                    }
                )

        template_code = await generate_template_code(self.session)
        template = ChecklistTemplate(
            organization_id=organization_id,
            template_code=template_code,
            name=payload.name,
            description=payload.description,
            is_active=True,
            is_system_seeded=False,
            created_by_user_id=actor_user_id,
            updated_by_user_id=actor_user_id,
        )
        try:
            saved_template = await self.template_repo.create_template(template)
            initial_version = ChecklistTemplateVersion(
                template_id=saved_template.id,
                version_number=1,
                state=TemplateVersionState.DRAFT.value,
                title_snapshot=saved_template.name,
                description_snapshot=saved_template.description,
                created_by_user_id=actor_user_id,
                updated_by_user_id=actor_user_id,
            )
            saved_version = await self.template_repo.create_version(initial_version)

            for idx, cp_spec in enumerate(resolved_checkpoints, start=1):
                new_cp = ChecklistTemplateCheckpoint(
                    template_version_id=saved_version.id,
                    template_group_id=None,
                    source_library_item_id=cp_spec["source_library_item_id"],
                    code=cp_spec["code"],
                    prompt_snapshot=cp_spec["prompt_snapshot"],
                    response_type=cp_spec["response_type"],
                    is_required=cp_spec["is_required"],
                    display_order=idx,
                    instructions=cp_spec["instructions"],
                    unit=cp_spec["unit"],
                    expected_value=cp_spec["expected_value"],
                )
                await self.template_repo.create_template_checkpoint(new_cp)

            self._record_audit(
                actor_user_id=actor_user_id,
                organization_id=organization_id,
                event_code="checklists.template.created",
                target_type="checklist_template",
                target_id=saved_template.id,
                metadata={
                    "template_code": saved_template.template_code,
                    "name": saved_template.name,
                    "initial_version_id": str(saved_version.id),
                    "version_number": 1,
                    "checkpoint_count": len(resolved_checkpoints),
                },
            )
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ChecklistTemplateNameConflictError(
                f"Checklist '{payload.name}' already exists in this organization."
            ) from exc

        loaded = await self.template_repo.get_template_by_id(
            organization_id,
            saved_template.id,
            with_versions=True,
        )
        if loaded is None:
            raise ChecklistTemplateNotFoundError("Created checklist template not found.")

        logger.info(
            "Checklist template created",
            template_id=str(loaded.id),
            template_code=loaded.template_code,
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
            checkpoint_count=len(resolved_checkpoints),
        )
        return _serialize_template_detail(loaded)

    # ── List, Export & Detail Queries ─────────────────────────────────────────

    async def _ensure_org_defaults_provisioned(self, organization_id: UUID) -> None:
        provisioning = ChecklistProvisioningService(self.session)
        if not await provisioning.has_seeded_checklists(organization_id):
            created = await provisioning.provision_default_checklists(organization_id)
            if created > 0:
                await self.session.commit()

    async def list_templates(
        self,
        *,
        organization_id: UUID,
        search: str | None = None,
        is_active: bool | None = None,
        version_state: TemplateVersionState | None = None,
        created_from: date | None = None,
        created_to: date | None = None,
        sort_by: str = "updated_at",
        sort_dir: str = "desc",
        page: int = 1,
        page_size: int = 25,
    ) -> ChecklistTemplateListResponse:
        """List checklists belonging strictly to the caller's organization."""
        await self._ensure_org_defaults_provisioned(organization_id)
        items, total = await self.template_repo.list_templates(
            organization_id,
            search=search,
            is_active=is_active,
            version_state=version_state,
            created_from=created_from,
            created_to=created_to,
            sort_by=sort_by,
            sort_dir=sort_dir,
            page=page,
            page_size=page_size,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return ChecklistTemplateListResponse(
            items=[_serialize_template_summary(t) for t in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def export_templates_csv(
        self,
        *,
        organization_id: UUID,
        search: str | None = None,
        is_active: bool | None = None,
        version_state: TemplateVersionState | None = None,
        created_from: date | None = None,
        created_to: date | None = None,
        sort_by: str = "created_at",
        sort_dir: str = "desc",
    ) -> str:
        """Export all matching organization-scoped Checklists and their checkpoints to CSV."""
        await self._ensure_org_defaults_provisioned(organization_id)
        templates = await self.template_repo.list_templates_for_export(
            organization_id,
            search=search,
            is_active=is_active,
            version_state=version_state,
            created_from=created_from,
            created_to=created_to,
            sort_by=sort_by,
            sort_dir=sort_dir,
        )
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(
            [
                "Checklist Code",
                "Checklist Name",
                "Description",
                "Status",
                "Version",
                "Checkpoint Count",
                "Created At",
                "Checkpoint #",
                "Checkpoint Code",
                "Checkpoint",
                "Type",
                "Expected Value",
                "Remarks / Method",
                "Required",
            ]
        )
        for tpl in templates:
            summary = _serialize_template_summary(tpl)
            versions = sorted(tpl.versions, key=lambda v: v.version_number, reverse=True)
            active_draft = next(
                (v for v in versions if v.state == TemplateVersionState.DRAFT.value),
                None,
            )
            current_published = next(
                (v for v in versions if v.id == tpl.current_published_version_id),
                None,
            )
            ref_version = active_draft or current_published or (versions[0] if versions else None)
            cps = _ordered_version_checkpoints(ref_version) if ref_version else []
            created_iso = tpl.created_at.isoformat()
            ver_label = f"v{ref_version.version_number}" if ref_version else ""

            if not cps:
                writer.writerow(
                    [
                        tpl.template_code,
                        tpl.name,
                        tpl.description or "",
                        summary.status,
                        ver_label,
                        0,
                        created_iso,
                        "",
                        "",
                        "",
                        "",
                        "",
                        "",
                        "",
                    ]
                )
            else:
                for cp in cps:
                    writer.writerow(
                        [
                            tpl.template_code,
                            tpl.name,
                            tpl.description or "",
                            summary.status,
                            ver_label,
                            len(cps),
                            created_iso,
                            cp.display_order,
                            cp.code,
                            cp.prompt_snapshot,
                            _RESPONSE_TYPE_EXPORT_LABELS.get(cp.response_type, cp.response_type),
                            cp.expected_value or "",
                            cp.instructions or "",
                            "Yes" if cp.is_required else "No",
                        ]
                    )
        return "\ufeff" + buffer.getvalue()

    async def get_template_detail(
        self,
        *,
        organization_id: UUID,
        template_id: UUID,
    ) -> ChecklistTemplateDetailOut:
        """Fetch an organization-scoped checklist template with version summaries."""
        template = await self.template_repo.get_template_by_id(
            organization_id,
            template_id,
            with_versions=True,
        )
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist template '{template_id}' was not found."
            )
        return _serialize_template_detail(template)

    async def list_template_versions(
        self,
        *,
        organization_id: UUID,
        template_id: UUID,
    ) -> ChecklistTemplateVersionListResponse:
        """Return full version history for an organization-scoped template."""
        template = await self.template_repo.get_template_by_id(organization_id, template_id)
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist template '{template_id}' was not found."
            )
        versions = await self.template_repo.list_versions_for_template(
            organization_id,
            template_id,
        )
        return ChecklistTemplateVersionListResponse(
            template_id=template.id,
            template_code=template.template_code,
            items=[_serialize_version_summary(v) for v in versions],
            total=len(versions),
        )

    async def get_version_detail(
        self,
        *,
        organization_id: UUID,
        version_id: UUID,
    ) -> ChecklistTemplateVersionDetailOut:
        """Fetch full version detail (ordered groups and checkpoints)."""
        version = await self.template_repo.get_version_by_id(
            organization_id,
            version_id,
            with_content=True,
        )
        if version is None:
            raise ChecklistTemplateVersionNotFoundError(
                f"Checklist template version '{version_id}' was not found."
            )
        return _serialize_version_detail(version)

    async def preview_version(
        self,
        *,
        organization_id: UUID,
        version_id: UUID,
    ) -> ChecklistTemplateVersionPreviewOut:
        """Return structured read-only preview of a checklist version."""
        version = await self.template_repo.get_version_by_id(
            organization_id,
            version_id,
            with_content=True,
        )
        if version is None:
            raise ChecklistTemplateVersionNotFoundError(
                f"Checklist template version '{version_id}' was not found."
            )
        ordered_groups = sorted(version.groups, key=lambda g: g.display_order)
        preview_groups = [
            ChecklistVersionPreviewGroupOut(
                template_group_id=group.id,
                group_catalog_id=group.group_catalog_id,
                group_catalog_code=group.group_catalog.code,
                group_name=group.group_name_snapshot,
                display_order=group.display_order,
                checkpoints=[
                    ChecklistVersionPreviewCheckpointOut(
                        checkpoint_id=cp.id,
                        code=cp.code,
                        display_order=cp.display_order,
                        prompt=cp.prompt_snapshot,
                        response_type=CheckpointResponseType(cp.response_type),
                        is_required=cp.is_required,
                        instructions=cp.instructions,
                        unit=cp.unit,
                        expected_value=cp.expected_value,
                        source_pages=(
                            cp.source_library_item.source_pages
                            if cp.source_library_item
                            else None
                        ),
                    )
                    for cp in sorted(group.checkpoints, key=lambda c: c.display_order)
                ],
            )
            for group in ordered_groups
        ]
        ordered_cps = _ordered_version_checkpoints(version)
        flat_preview_checkpoints = [
            ChecklistVersionPreviewCheckpointOut(
                checkpoint_id=cp.id,
                code=cp.code,
                display_order=idx,
                prompt=cp.prompt_snapshot,
                response_type=CheckpointResponseType(cp.response_type),
                is_required=cp.is_required,
                instructions=cp.instructions,
                unit=cp.unit,
                expected_value=cp.expected_value,
                source_pages=(
                    cp.source_library_item.source_pages if cp.source_library_item else None
                ),
            )
            for idx, cp in enumerate(ordered_cps, start=1)
        ]
        return ChecklistTemplateVersionPreviewOut(
            template_id=version.template_id,
            template_code=version.template.template_code,
            version_id=version.id,
            version_number=version.version_number,
            state=TemplateVersionState(version.state),
            title=version.title_snapshot,
            description=version.description_snapshot,
            created_at=version.template.created_at,
            content_hash=version.content_hash,
            total_groups=len(preview_groups),
            total_checkpoints=len(flat_preview_checkpoints),
            checkpoints=flat_preview_checkpoints,
            groups=preview_groups,
        )

    # ── B. Draft Metadata & Bulk Content Editing ──────────────────────────────

    async def update_draft_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: ChecklistTemplateVersionDraftUpdateRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Update draft metadata and optionally replace groups/checkpoints atomically."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        template = version.template
        now_utc = datetime.now(timezone.utc)

        before_meta = {
            "title_snapshot": version.title_snapshot,
            "description_snapshot": version.description_snapshot,
            "change_summary": version.change_summary,
            "group_count": len(version.groups),
            "checkpoint_count": len(_ordered_version_checkpoints(version)),
        }

        fields_set = payload.model_fields_set
        if "title" in fields_set and payload.title is not None:
            conflict = await self.template_repo.get_template_by_name(
                organization_id,
                payload.title,
                exclude_template_id=template.id,
            )
            if conflict is not None:
                raise ChecklistTemplateNameConflictError(
                    f"Checklist template '{payload.title}' already exists in this organization."
                )
            version.title_snapshot = payload.title
            if template.current_published_version_id is None:
                template.name = payload.title

        if "description" in fields_set:
            version.description_snapshot = payload.description
            if template.current_published_version_id is None:
                template.description = payload.description

        if "change_summary" in fields_set:
            version.change_summary = payload.change_summary

        if "checkpoints" in fields_set and payload.checkpoints is not None:
            seen_flat_codes: set[str] = set()
            resolved_flat: list[dict[str, Any]] = []
            for flat_cp in payload.checkpoints:
                if flat_cp.code in seen_flat_codes:
                    raise ChecklistTemplateCheckpointConflictError(
                        f"Duplicate checkpoint code '{flat_cp.code}' in draft version."
                    )
                seen_flat_codes.add(flat_cp.code)
                flat_lib_item = None
                if flat_cp.source_library_item_id is not None:
                    flat_lib_item = await self.catalogue_repo.get_library_item_by_id(
                        flat_cp.source_library_item_id
                    )
                    if flat_lib_item is None or not flat_lib_item.is_active:
                        raise CheckpointLibraryItemNotFoundError(
                            f"Checkpoint library item '{flat_cp.source_library_item_id}' "
                            "was not found."
                        )
                resolved_flat.append(
                    {
                        "source_library_item_id": flat_lib_item.id if flat_lib_item else None,
                        "code": flat_cp.code,
                        "prompt_snapshot": flat_cp.prompt_snapshot,
                        "response_type": flat_cp.response_type.value,
                        "is_required": flat_cp.is_required,
                        "instructions": flat_cp.instructions,
                        "unit": flat_cp.unit,
                        "expected_value": flat_cp.expected_value,
                    }
                )

            # Clear existing checkpoints (and any legacy groups) and flush before inserting
            for existing_cp in list(version.checkpoints):
                await self.session.delete(existing_cp)
            for existing_group in list(version.groups):
                await self.session.delete(existing_group)
            version.groups.clear()
            version.checkpoints.clear()
            await self.session.flush()

            for cp_order, spec in enumerate(resolved_flat, start=1):
                new_cp = ChecklistTemplateCheckpoint(
                    template_version_id=version.id,
                    template_group_id=None,
                    source_library_item_id=spec["source_library_item_id"],
                    code=spec["code"],
                    prompt_snapshot=spec["prompt_snapshot"],
                    response_type=spec["response_type"],
                    is_required=spec["is_required"],
                    display_order=cp_order,
                    instructions=spec["instructions"],
                    unit=spec["unit"],
                    expected_value=spec["expected_value"],
                )
                await self.template_repo.create_template_checkpoint(new_cp)

        if "groups" in fields_set and payload.groups is not None:
            # Validate all referenced groups and library items before mutating
            seen_group_ids: set[UUID] = set()
            resolved_groups: list[tuple[UUID, str, list[dict[str, Any]]]] = []
            for g_input in payload.groups:
                if g_input.group_catalog_id in seen_group_ids:
                    raise ChecklistTemplateGroupConflictError(
                        f"Duplicate group '{g_input.group_catalog_id}' in draft version."
                    )
                seen_group_ids.add(g_input.group_catalog_id)

                catalog_group = await self.catalogue_repo.get_group_by_id(
                    g_input.group_catalog_id
                )
                if catalog_group is None or not catalog_group.is_active:
                    raise ChecklistGroupNotFoundError(
                        f"Checklist group '{g_input.group_catalog_id}' was not found."
                    )

                group_name_snapshot = g_input.group_name_snapshot or catalog_group.name
                seen_cp_codes: set[str] = set()
                custom_seq = 1
                cp_specs: list[dict[str, Any]] = []
                for cp_input in g_input.checkpoints:
                    lib_item = None
                    if cp_input.source_library_item_id is not None:
                        lib_item = await self.catalogue_repo.get_library_item_by_id(
                            cp_input.source_library_item_id
                        )
                        if lib_item is None or not lib_item.is_active:
                            raise CheckpointLibraryItemNotFoundError(
                                f"Checkpoint library item '{cp_input.source_library_item_id}' "
                                "was not found."
                            )

                    prompt_snapshot = cp_input.prompt_snapshot or (
                        lib_item.description if lib_item else None
                    )
                    if not prompt_snapshot:
                        raise ChecklistTemplatePublishValidationError(
                            "Checkpoint prompt_snapshot is required when not referencing "
                            "a checkpoint library item."
                        )

                    if cp_input.code:
                        cp_code = cp_input.code
                    elif lib_item is not None:
                        cp_code = lib_item.code
                    else:
                        while f"CUSTOM-{custom_seq:03d}" in seen_cp_codes:
                            custom_seq += 1
                        cp_code = f"CUSTOM-{custom_seq:03d}"
                        custom_seq += 1

                    if cp_code in seen_cp_codes:
                        raise ChecklistTemplateCheckpointConflictError(
                            f"Duplicate checkpoint code '{cp_code}' in group "
                            f"'{catalog_group.name}'."
                        )
                    seen_cp_codes.add(cp_code)
                    cp_specs.append(
                        {
                            "source_library_item_id": lib_item.id if lib_item else None,
                            "code": cp_code,
                            "prompt_snapshot": prompt_snapshot,
                            "response_type": cp_input.response_type.value,
                            "is_required": cp_input.is_required,
                            "instructions": cp_input.instructions,
                            "unit": cp_input.unit,
                            "expected_value": cp_input.expected_value,
                        }
                    )
                resolved_groups.append((catalog_group.id, group_name_snapshot, cp_specs))

            # Clear existing groups and flush before inserting replacements
            for existing_group in list(version.groups):
                await self.session.delete(existing_group)
            version.groups.clear()
            await self.session.flush()

            for g_order, (catalog_id, g_name, cp_specs) in enumerate(resolved_groups, start=1):
                new_group = ChecklistTemplateGroup(
                    template_version_id=version.id,
                    group_catalog_id=catalog_id,
                    group_name_snapshot=g_name,
                    display_order=g_order,
                )
                await self.template_repo.create_template_group(new_group)
                for cp_order, spec in enumerate(cp_specs, start=1):
                    new_cp = ChecklistTemplateCheckpoint(
                        template_version_id=version.id,
                        template_group_id=new_group.id,
                        source_library_item_id=spec["source_library_item_id"],
                        code=spec["code"],
                        prompt_snapshot=spec["prompt_snapshot"],
                        response_type=spec["response_type"],
                        is_required=spec["is_required"],
                        display_order=cp_order,
                        instructions=spec["instructions"],
                        unit=spec["unit"],
                        expected_value=spec["expected_value"],
                    )
                    await self.template_repo.create_template_checkpoint(new_cp)

        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        template.updated_by_user_id = actor_user_id
        template.updated_at = now_utc

        if "checkpoints" in fields_set and payload.checkpoints is not None:
            after_group_count = 0
            after_cp_count = len(payload.checkpoints)
        elif "groups" in fields_set and payload.groups is not None:
            after_group_count = len(payload.groups)
            after_cp_count = sum(len(g.checkpoints) for g in payload.groups)
        else:
            after_group_count = int(before_meta["group_count"])  # type: ignore[arg-type]
            after_cp_count = int(before_meta["checkpoint_count"])  # type: ignore[arg-type]

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_version.draft_updated",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(template.id),
                "template_code": template.template_code,
                "version_number": version.version_number,
                "before": before_meta,
                "after": {
                    "title_snapshot": version.title_snapshot,
                    "description_snapshot": version.description_snapshot,
                    "change_summary": version.change_summary,
                    "group_count": after_group_count,
                    "checkpoint_count": after_cp_count,
                },
            },
        )
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ChecklistTemplateNameConflictError(
                "Draft update conflicted with an existing template name or ordering constraint."
            ) from exc

        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    # ── Granular Group Operations (Draft Only) ────────────────────────────────

    async def add_group_to_draft(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: TemplateGroupAddRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Add a standard group to a DRAFT version."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        catalog_group = await self.catalogue_repo.get_group_by_id(payload.group_catalog_id)
        if catalog_group is None or not catalog_group.is_active:
            raise ChecklistGroupNotFoundError(
                f"Checklist group '{payload.group_catalog_id}' was not found."
            )

        if any(g.group_catalog_id == catalog_group.id for g in version.groups):
            raise ChecklistTemplateGroupConflictError(
                f"Group '{catalog_group.name}' is already included in this draft version."
            )

        ordered = sorted(version.groups, key=lambda g: g.display_order)
        target_order = (
            min(payload.display_order, len(ordered) + 1)
            if payload.display_order is not None
            else len(ordered) + 1
        )
        for existing in ordered:
            if existing.display_order >= target_order:
                existing.display_order += 1

        new_group = ChecklistTemplateGroup(
            template_version_id=version.id,
            group_catalog_id=catalog_group.id,
            group_name_snapshot=payload.group_name_snapshot or catalog_group.name,
            display_order=target_order,
        )
        await self.template_repo.create_template_group(new_group)
        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_group.added",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "template_group_id": str(new_group.id),
                "group_catalog_code": catalog_group.code,
                "group_name_snapshot": new_group.group_name_snapshot,
                "display_order": target_order,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def remove_group_from_draft(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        template_group_id: UUID,
    ) -> ChecklistTemplateVersionDetailOut:
        """Remove a group from a DRAFT version and compact remaining display orders."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        target = next((g for g in version.groups if g.id == template_group_id), None)
        if target is None:
            raise ChecklistTemplateGroupNotFoundError(
                f"Template group '{template_group_id}' was not found in this version."
            )

        removed_code = target.group_catalog.code
        removed_name = target.group_name_snapshot
        remaining = sorted(
            [g for g in version.groups if g.id != template_group_id],
            key=lambda g: g.display_order,
        )
        await self.session.delete(target)
        version.groups.remove(target)
        for idx, grp in enumerate(remaining, start=1):
            grp.display_order = idx

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_group.removed",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "removed_group_id": str(template_group_id),
                "group_catalog_code": removed_code,
                "group_name_snapshot": removed_name,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def reorder_groups_in_draft(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: TemplateGroupReorderRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Reorder all groups inside a DRAFT version."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        current_by_id = {g.id: g for g in version.groups}
        if len(payload.group_ids) != len(current_by_id) or set(payload.group_ids) != set(
            current_by_id.keys()
        ):
            raise ChecklistTemplateGroupConflictError(
                "group_ids must contain every group in the draft version exactly once."
            )

        before_order = [
            str(g.id) for g in sorted(version.groups, key=lambda grp: grp.display_order)
        ]
        for new_order, grp_id in enumerate(payload.group_ids, start=1):
            current_by_id[grp_id].display_order = new_order

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_group.reordered",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "before_order": before_order,
                "after_order": [str(gid) for gid in payload.group_ids],
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    # ── Granular Checkpoint Operations (Draft Only) ───────────────────────────

    async def add_checkpoint_to_draft_group(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        template_group_id: UUID,
        payload: TemplateCheckpointAddRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Add a checkpoint with explicit response_type to a draft template group."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        target_group = next((g for g in version.groups if g.id == template_group_id), None)
        if target_group is None:
            raise ChecklistTemplateGroupNotFoundError(
                f"Template group '{template_group_id}' was not found in this version."
            )

        lib_item = None
        if payload.source_library_item_id is not None:
            lib_item = await self.catalogue_repo.get_library_item_by_id(
                payload.source_library_item_id
            )
            if lib_item is None or not lib_item.is_active:
                raise CheckpointLibraryItemNotFoundError(
                    f"Checkpoint library item '{payload.source_library_item_id}' was not found."
                )

        prompt_snapshot = payload.prompt_snapshot or (
            lib_item.description if lib_item else None
        )
        if not prompt_snapshot:
            raise ChecklistTemplatePublishValidationError(
                "prompt_snapshot is required when source_library_item_id is not provided."
            )

        existing_codes = {cp.code for cp in target_group.checkpoints}
        if payload.code:
            cp_code = payload.code
        elif lib_item is not None:
            cp_code = lib_item.code
        else:
            seq = 1
            while f"CUSTOM-{seq:03d}" in existing_codes:
                seq += 1
            cp_code = f"CUSTOM-{seq:03d}"

        if cp_code in existing_codes:
            raise ChecklistTemplateCheckpointConflictError(
                f"Checkpoint code '{cp_code}' already exists in this group."
            )

        ordered = sorted(target_group.checkpoints, key=lambda c: c.display_order)
        target_order = (
            min(payload.display_order, len(ordered) + 1)
            if payload.display_order is not None
            else len(ordered) + 1
        )
        for existing_cp in ordered:
            if existing_cp.display_order >= target_order:
                existing_cp.display_order += 1

        new_cp = ChecklistTemplateCheckpoint(
            template_version_id=version.id,
            template_group_id=target_group.id,
            source_library_item_id=lib_item.id if lib_item else None,
            code=cp_code,
            prompt_snapshot=prompt_snapshot,
            response_type=payload.response_type.value,
            is_required=payload.is_required,
            display_order=target_order,
            instructions=payload.instructions,
            unit=payload.unit,
            expected_value=payload.expected_value,
        )
        await self.template_repo.create_template_checkpoint(new_cp)

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.added",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "template_group_id": str(target_group.id),
                "checkpoint_id": str(new_cp.id),
                "code": new_cp.code,
                "response_type": new_cp.response_type,
                "is_required": new_cp.is_required,
                "display_order": target_order,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def update_checkpoint_in_draft_group(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        template_group_id: UUID,
        checkpoint_id: UUID,
        payload: TemplateCheckpointUpdateRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Update checkpoint wording, response type, or metadata in a DRAFT version."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        target_group = next((g for g in version.groups if g.id == template_group_id), None)
        if target_group is None:
            raise ChecklistTemplateGroupNotFoundError(
                f"Template group '{template_group_id}' was not found in this version."
            )
        checkpoint = next(
            (cp for cp in target_group.checkpoints if cp.id == checkpoint_id), None
        )
        if checkpoint is None:
            raise ChecklistTemplateCheckpointNotFoundError(
                f"Template checkpoint '{checkpoint_id}' was not found in this group."
            )

        before = {
            "prompt_snapshot": checkpoint.prompt_snapshot,
            "response_type": checkpoint.response_type,
            "is_required": checkpoint.is_required,
            "instructions": checkpoint.instructions,
            "unit": checkpoint.unit,
            "expected_value": checkpoint.expected_value,
        }

        fields_set = payload.model_fields_set
        if "code" in fields_set and payload.code is not None and payload.code != checkpoint.code:
            if any(
                cp.id != checkpoint.id and cp.code == payload.code
                for cp in target_group.checkpoints
            ):
                raise ChecklistTemplateCheckpointConflictError(
                    f"Checkpoint code '{payload.code}' already exists in this group."
                )
            checkpoint.code = payload.code
        if "prompt_snapshot" in fields_set and payload.prompt_snapshot is not None:
            checkpoint.prompt_snapshot = payload.prompt_snapshot
        if "response_type" in fields_set and payload.response_type is not None:
            checkpoint.response_type = payload.response_type.value
        if "is_required" in fields_set and payload.is_required is not None:
            checkpoint.is_required = payload.is_required
        if "instructions" in fields_set:
            checkpoint.instructions = payload.instructions
        if "unit" in fields_set:
            checkpoint.unit = payload.unit
        if "expected_value" in fields_set:
            checkpoint.expected_value = payload.expected_value
        if "response_type" in fields_set or "expected_value" in fields_set:
            try:
                checkpoint.expected_value = validate_expected_value_for_type(
                    CheckpointResponseType(checkpoint.response_type),
                    checkpoint.expected_value,
                )
            except ValueError as exc:
                raise ChecklistTemplatePublishValidationError(str(exc)) from exc

        now_utc = datetime.now(timezone.utc)
        checkpoint.updated_at = now_utc
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        after = {
            "prompt_snapshot": checkpoint.prompt_snapshot,
            "response_type": checkpoint.response_type,
            "is_required": checkpoint.is_required,
            "instructions": checkpoint.instructions,
            "unit": checkpoint.unit,
            "expected_value": checkpoint.expected_value,
        }
        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.updated",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "template_group_id": str(target_group.id),
                "checkpoint_id": str(checkpoint.id),
                "code": checkpoint.code,
                "before": before,
                "after": after,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def remove_checkpoint_from_draft_group(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        template_group_id: UUID,
        checkpoint_id: UUID,
    ) -> ChecklistTemplateVersionDetailOut:
        """Remove a checkpoint from a draft group and compact remaining display orders."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        target_group = next((g for g in version.groups if g.id == template_group_id), None)
        if target_group is None:
            raise ChecklistTemplateGroupNotFoundError(
                f"Template group '{template_group_id}' was not found in this version."
            )
        checkpoint = next(
            (cp for cp in target_group.checkpoints if cp.id == checkpoint_id), None
        )
        if checkpoint is None:
            raise ChecklistTemplateCheckpointNotFoundError(
                f"Template checkpoint '{checkpoint_id}' was not found in this group."
            )

        removed_code = checkpoint.code
        remaining = sorted(
            [cp for cp in target_group.checkpoints if cp.id != checkpoint_id],
            key=lambda c: c.display_order,
        )
        await self.session.delete(checkpoint)
        target_group.checkpoints.remove(checkpoint)
        for idx, cp in enumerate(remaining, start=1):
            cp.display_order = idx

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.removed",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "template_group_id": str(target_group.id),
                "removed_checkpoint_id": str(checkpoint_id),
                "code": removed_code,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def reorder_checkpoints_in_draft_group(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        template_group_id: UUID,
        payload: TemplateCheckpointReorderRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Reorder all checkpoints inside a draft template group."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        target_group = next((g for g in version.groups if g.id == template_group_id), None)
        if target_group is None:
            raise ChecklistTemplateGroupNotFoundError(
                f"Template group '{template_group_id}' was not found in this version."
            )

        current_by_id = {cp.id: cp for cp in target_group.checkpoints}
        if len(payload.checkpoint_ids) != len(current_by_id) or set(
            payload.checkpoint_ids
        ) != set(current_by_id.keys()):
            raise ChecklistTemplateCheckpointConflictError(
                "checkpoint_ids must contain every checkpoint in the group exactly once."
            )

        before_order = [
            str(cp.id)
            for cp in sorted(target_group.checkpoints, key=lambda c: c.display_order)
        ]
        for new_order, cp_id in enumerate(payload.checkpoint_ids, start=1):
            current_by_id[cp_id].display_order = new_order

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.reordered",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "template_group_id": str(target_group.id),
                "before_order": before_order,
                "after_order": [str(cid) for cid in payload.checkpoint_ids],
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    # ── Flat Version-Direct Checkpoint Operations (Draft Only) ────────────────

    async def add_checkpoint_to_draft_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: TemplateCheckpointAddRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Add a checkpoint directly to a DRAFT checklist version (no group required)."""
        version = await self._require_mutable_draft_version(organization_id, version_id)

        lib_item = None
        if payload.source_library_item_id is not None:
            lib_item = await self.catalogue_repo.get_library_item_by_id(
                payload.source_library_item_id
            )
            if lib_item is None or not lib_item.is_active:
                raise CheckpointLibraryItemNotFoundError(
                    f"Checkpoint library item '{payload.source_library_item_id}' was not found."
                )

        prompt_snapshot = payload.prompt_snapshot or (
            lib_item.description if lib_item else None
        )
        if not prompt_snapshot:
            raise ChecklistTemplatePublishValidationError(
                "Checkpoint description is required."
            )

        existing_cps = _ordered_version_checkpoints(version)
        existing_codes = {cp.code.upper() for cp in existing_cps}
        if payload.code:
            cp_code = payload.code.strip().upper()
        elif lib_item is not None:
            cp_code = lib_item.code.strip().upper()
        else:
            seq = 1
            while f"CP-{seq:03d}" in existing_codes:
                seq += 1
            cp_code = f"CP-{seq:03d}"

        if cp_code in existing_codes:
            raise ChecklistTemplateCheckpointConflictError(
                f"Checkpoint code '{cp_code}' already exists in this checklist."
            )

        target_order = (
            min(payload.display_order, len(existing_cps) + 1)
            if payload.display_order is not None
            else len(existing_cps) + 1
        )
        # Shift flat checkpoints safely via two-phase offset to avoid unique index collision
        shifted = [
            cp
            for cp in existing_cps
            if cp.template_group_id is None and cp.display_order >= target_order
        ]
        if shifted:
            for cp in shifted:
                cp.display_order += 100000
            await self.session.flush()
            for cp in shifted:
                cp.display_order = cp.display_order - 100000 + 1
            await self.session.flush()

        new_cp = ChecklistTemplateCheckpoint(
            template_version_id=version.id,
            template_group_id=None,
            source_library_item_id=lib_item.id if lib_item else None,
            code=cp_code,
            prompt_snapshot=prompt_snapshot,
            response_type=payload.response_type.value,
            is_required=payload.is_required,
            display_order=target_order,
            instructions=payload.instructions,
            unit=payload.unit,
            expected_value=payload.expected_value,
        )
        await self.template_repo.create_template_checkpoint(new_cp)

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.added",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "checkpoint_id": str(new_cp.id),
                "code": new_cp.code,
                "response_type": new_cp.response_type,
                "is_required": new_cp.is_required,
                "display_order": target_order,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def update_checkpoint_in_draft_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        checkpoint_id: UUID,
        payload: TemplateCheckpointUpdateRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Update a checkpoint directly inside a DRAFT checklist version."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        all_cps = _ordered_version_checkpoints(version)
        checkpoint = next((cp for cp in all_cps if cp.id == checkpoint_id), None)
        if checkpoint is None:
            raise ChecklistTemplateCheckpointNotFoundError(
                f"Checkpoint '{checkpoint_id}' was not found in this draft version."
            )

        before = {
            "code": checkpoint.code,
            "prompt_snapshot": checkpoint.prompt_snapshot,
            "response_type": checkpoint.response_type,
            "is_required": checkpoint.is_required,
            "instructions": checkpoint.instructions,
            "unit": checkpoint.unit,
            "expected_value": checkpoint.expected_value,
        }

        fields_set = payload.model_fields_set
        if "code" in fields_set and payload.code is not None and payload.code != checkpoint.code:
            if any(
                cp.id != checkpoint.id and cp.code.upper() == payload.code.upper()
                for cp in all_cps
            ):
                raise ChecklistTemplateCheckpointConflictError(
                    f"Checkpoint code '{payload.code}' already exists in this checklist."
                )
            checkpoint.code = payload.code
        if "prompt_snapshot" in fields_set and payload.prompt_snapshot is not None:
            checkpoint.prompt_snapshot = payload.prompt_snapshot
        if "response_type" in fields_set and payload.response_type is not None:
            checkpoint.response_type = payload.response_type.value
        if "is_required" in fields_set and payload.is_required is not None:
            checkpoint.is_required = payload.is_required
        if "instructions" in fields_set:
            checkpoint.instructions = payload.instructions
        if "unit" in fields_set:
            checkpoint.unit = payload.unit
        if "expected_value" in fields_set:
            checkpoint.expected_value = payload.expected_value

        if "response_type" in fields_set or "expected_value" in fields_set:
            try:
                checkpoint.expected_value = validate_expected_value_for_type(
                    CheckpointResponseType(checkpoint.response_type),
                    checkpoint.expected_value,
                )
            except ValueError as exc:
                raise ChecklistTemplatePublishValidationError(str(exc)) from exc

        now_utc = datetime.now(timezone.utc)
        checkpoint.updated_at = now_utc
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        after = {
            "code": checkpoint.code,
            "prompt_snapshot": checkpoint.prompt_snapshot,
            "response_type": checkpoint.response_type,
            "is_required": checkpoint.is_required,
            "instructions": checkpoint.instructions,
            "unit": checkpoint.unit,
            "expected_value": checkpoint.expected_value,
        }
        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.updated",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "checkpoint_id": str(checkpoint.id),
                "code": checkpoint.code,
                "before": before,
                "after": after,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def remove_checkpoint_from_draft_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        checkpoint_id: UUID,
    ) -> ChecklistTemplateVersionDetailOut:
        """Remove a checkpoint from a DRAFT version and compact display orders safely."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        all_cps = _ordered_version_checkpoints(version)
        checkpoint = next((cp for cp in all_cps if cp.id == checkpoint_id), None)
        if checkpoint is None:
            raise ChecklistTemplateCheckpointNotFoundError(
                f"Checkpoint '{checkpoint_id}' was not found in this draft version."
            )

        removed_code = checkpoint.code
        was_flat = checkpoint.template_group_id is None
        remaining = [cp for cp in all_cps if cp.id != checkpoint_id]
        await self.session.delete(checkpoint)
        await self.session.flush()

        if was_flat:
            flat_remaining = [cp for cp in remaining if cp.template_group_id is None]
            for cp in flat_remaining:
                cp.display_order += 100000
            await self.session.flush()
            for idx, cp in enumerate(flat_remaining, start=1):
                cp.display_order = idx
            await self.session.flush()
        else:
            parent_group = next(
                (g for g in version.groups if g.id == checkpoint.template_group_id), None
            )
            if parent_group is not None:
                grp_rem = sorted(
                    [cp for cp in parent_group.checkpoints if cp.id != checkpoint_id],
                    key=lambda c: c.display_order,
                )
                for idx, cp in enumerate(grp_rem, start=1):
                    cp.display_order = idx

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.removed",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "removed_checkpoint_id": str(checkpoint_id),
                "code": removed_code,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def reorder_checkpoints_in_draft_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: TemplateCheckpointReorderRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Reorder all flat checkpoints directly inside a DRAFT checklist version."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        flat_cps = [cp for cp in version.checkpoints if cp.template_group_id is None]
        current_by_id = {cp.id: cp for cp in flat_cps}
        if len(payload.checkpoint_ids) != len(current_by_id) or set(
            payload.checkpoint_ids
        ) != set(current_by_id.keys()):
            raise ChecklistTemplateCheckpointConflictError(
                "checkpoint_ids must contain every checkpoint in the draft version exactly once."
            )

        before_order = [str(cp.id) for cp in sorted(flat_cps, key=lambda c: c.display_order)]
        # Two-phase offset avoids transient unique index collisions
        for cp in flat_cps:
            cp.display_order += 100000
        await self.session.flush()
        for new_order, cp_id in enumerate(payload.checkpoint_ids, start=1):
            current_by_id[cp_id].display_order = new_order
        await self.session.flush()

        now_utc = datetime.now(timezone.utc)
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc
        version.template.updated_by_user_id = actor_user_id
        version.template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_checkpoint.reordered",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(version.template_id),
                "before_order": before_order,
                "after_order": [str(cid) for cid in payload.checkpoint_ids],
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def delete_draft_template(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
    ) -> None:
        """Safely delete an organization-created unpublished draft-only checklist.

        Published, retired, or system-seeded checklists cannot be hard-deleted and
        must use ``retire_template`` to preserve historical versions and downstream references.
        """
        template = await self.template_repo.get_template_by_id(
            organization_id,
            template_id,
            with_versions=True,
        )
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist '{template_id}' was not found."
            )
        if template.is_system_seeded:
            raise ChecklistTemplateLifecycleError(
                "System-seeded activity checklists cannot be hard-deleted. "
                "Use retire/archive instead to preserve historical traceability."
            )
        has_non_draft = any(
            v.state != TemplateVersionState.DRAFT.value for v in template.versions
        )
        if (
            template.current_published_version_id is not None
            or has_non_draft
            or not template.is_active
        ):
            raise ChecklistTemplateLifecycleError(
                "Checklists with published or retired versions cannot be hard-deleted. "
                "Retire the checklist instead to preserve historical versions."
            )

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template.deleted",
            target_type="checklist_template",
            target_id=template.id,
            metadata={
                "template_code": template.template_code,
                "name": template.name,
                "version_count": len(template.versions),
            },
        )
        await self.template_repo.delete_template(template)
        await self.session.commit()

    # ── C. Publish Draft Version (Atomic & Immutable) ─────────────────────────

    def _validate_version_for_publish(self, version: ChecklistTemplateVersion) -> None:
        errors: list[str] = []

        if not version.title_snapshot or not version.title_snapshot.strip():
            errors.append("Checklist title must not be empty.")

        ordered_groups = sorted(version.groups, key=lambda g: g.display_order)
        if ordered_groups:
            expected_group_orders = list(range(1, len(ordered_groups) + 1))
            actual_group_orders = [g.display_order for g in ordered_groups]
            if actual_group_orders != expected_group_orders:
                errors.append(
                    "Template groups must have contiguous display_order values starting at 1."
                )

            seen_catalog_ids: set[UUID] = set()
            for group in ordered_groups:
                if group.group_catalog_id in seen_catalog_ids:
                    errors.append(f"Duplicate group '{group.group_name_snapshot}' in version.")
                seen_catalog_ids.add(group.group_catalog_id)

                ordered_cps = sorted(group.checkpoints, key=lambda c: c.display_order)
                if not ordered_cps:
                    errors.append(
                        f"Group '{group.group_name_snapshot}' must contain at least one checkpoint."
                    )
                    continue

                expected_cp_orders = list(range(1, len(ordered_cps) + 1))
                actual_cp_orders = [cp.display_order for cp in ordered_cps]
                if actual_cp_orders != expected_cp_orders:
                    errors.append(
                        f"Checkpoints in group '{group.group_name_snapshot}' must have "
                        "contiguous display_order values starting at 1."
                    )

                seen_codes: set[str] = set()
                for cp in ordered_cps:
                    if not cp.prompt_snapshot or not cp.prompt_snapshot.strip():
                        errors.append(f"Checkpoint '{cp.code}' has an empty prompt.")
                    if cp.response_type not in VALID_RESPONSE_TYPES:
                        errors.append(
                            f"Checkpoint '{cp.code}' has invalid response_type "
                            f"'{cp.response_type}'."
                        )
                    else:
                        try:
                            validate_expected_value_for_type(
                                CheckpointResponseType(cp.response_type),
                                cp.expected_value,
                            )
                        except ValueError as exc:
                            errors.append(f"Checkpoint '{cp.code}': {exc}")
                    if cp.code in seen_codes:
                        errors.append(
                            f"Duplicate checkpoint code '{cp.code}' in group "
                            f"'{group.group_name_snapshot}'."
                        )
                    seen_codes.add(cp.code)
        else:
            ordered_flat = sorted(version.checkpoints, key=lambda c: c.display_order)
            if not ordered_flat:
                errors.append("Checklist version must contain at least one checkpoint.")
            else:
                expected_orders = list(range(1, len(ordered_flat) + 1))
                actual_orders = [cp.display_order for cp in ordered_flat]
                if actual_orders != expected_orders:
                    errors.append(
                        "Checkpoints must have contiguous display_order values starting at 1."
                    )
                seen_flat_codes: set[str] = set()
                for cp in ordered_flat:
                    if not cp.code or not cp.code.strip():
                        errors.append("Every checkpoint must have a non-empty code.")
                    if not cp.prompt_snapshot or not cp.prompt_snapshot.strip():
                        errors.append(f"Checkpoint '{cp.code}' has an empty description.")
                    if cp.response_type not in VALID_RESPONSE_TYPES:
                        errors.append(
                            f"Checkpoint '{cp.code}' has invalid response_type "
                            f"'{cp.response_type}'."
                        )
                    else:
                        try:
                            validate_expected_value_for_type(
                                CheckpointResponseType(cp.response_type),
                                cp.expected_value,
                            )
                        except ValueError as exc:
                            errors.append(f"Checkpoint '{cp.code}': {exc}")
                    norm_code = cp.code.strip().upper()
                    if norm_code in seen_flat_codes:
                        errors.append(f"Duplicate checkpoint code '{cp.code}' in checklist.")
                    seen_flat_codes.add(norm_code)

        if errors:
            raise ChecklistTemplatePublishValidationError(
                "Draft version cannot be published until validation errors are resolved.",
                detail={"errors": errors},
            )

    async def publish_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: PublishVersionRequest | None = None,
    ) -> ChecklistTemplateVersionDetailOut:
        """Validate, hash, and atomically transition a DRAFT version to PUBLISHED."""
        version = await self._require_mutable_draft_version(organization_id, version_id)
        template = version.template

        # Ensure template name uniqueness if draft title differs from template name
        if template.name != version.title_snapshot:
            conflict = await self.template_repo.get_template_by_name(
                organization_id,
                version.title_snapshot,
                exclude_template_id=template.id,
            )
            if conflict is not None:
                raise ChecklistTemplateNameConflictError(
                    f"Checklist template '{version.title_snapshot}' already exists "
                    "in this organization."
                )

        self._validate_version_for_publish(version)

        if payload is not None and payload.change_summary is not None:
            version.change_summary = payload.change_summary

        now_utc = datetime.now(timezone.utc)
        content_hash = compute_version_content_hash(version)

        previous_published_id = template.current_published_version_id
        version.content_hash = content_hash
        version.state = TemplateVersionState.PUBLISHED.value
        version.published_at = now_utc
        version.published_by_user_id = actor_user_id
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc

        template.current_published_version_id = version.id
        template.name = version.title_snapshot
        template.description = version.description_snapshot
        template.updated_by_user_id = actor_user_id
        template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_version.published",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(template.id),
                "template_code": template.template_code,
                "version_number": version.version_number,
                "content_hash": content_hash,
                "previous_published_version_id": (
                    str(previous_published_id) if previous_published_id else None
                ),
                "group_count": len(version.groups),
                "checkpoint_count": len(_ordered_version_checkpoints(version)),
            },
        )
        await self.session.commit()

        logger.info(
            "Checklist template version published",
            template_id=str(template.id),
            version_id=str(version.id),
            version_number=version.version_number,
            content_hash=content_hash,
            actor_user_id=str(actor_user_id),
        )
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    # ── D. Create New Draft Version from Published Version ────────────────────

    async def create_draft_from_published(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
        payload: CreateDraftFromPublishedRequest,
    ) -> ChecklistTemplateVersionDetailOut:
        """Deep-copy a PUBLISHED version into a new independently editable DRAFT."""
        template = await self.template_repo.get_template_by_id(organization_id, template_id)
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist template '{template_id}' was not found."
            )
        if not template.is_active:
            raise ChecklistTemplateRetiredError(
                "Retired checklist templates cannot create new draft versions."
            )

        existing_draft = await self.template_repo.get_active_draft_version(template.id)
        if existing_draft is not None:
            raise ChecklistTemplateDraftAlreadyExistsError(
                f"Template already has an active draft version (v{existing_draft.version_number})."
            )

        source_id = payload.source_version_id or template.current_published_version_id
        if source_id is None:
            raise ChecklistTemplateLifecycleError(
                "No published version is available to branch a new draft from."
            )

        source_version = await self.template_repo.get_version_by_id(
            organization_id,
            source_id,
            with_content=True,
        )
        if source_version is None or source_version.template_id != template.id:
            raise ChecklistTemplateVersionNotFoundError(
                f"Source template version '{source_id}' was not found for this template."
            )
        if source_version.state != TemplateVersionState.PUBLISHED.value:
            raise ChecklistTemplateLifecycleError(
                "A new draft version can only be created from a PUBLISHED version."
            )

        next_version_number = (await self.template_repo.get_max_version_number(template.id)) + 1
        new_draft = ChecklistTemplateVersion(
            template_id=template.id,
            version_number=next_version_number,
            state=TemplateVersionState.DRAFT.value,
            title_snapshot=source_version.title_snapshot,
            description_snapshot=source_version.description_snapshot,
            change_summary=payload.change_summary,
            source_version_id=source_version.id,
            created_by_user_id=actor_user_id,
            updated_by_user_id=actor_user_id,
        )
        await self.template_repo.create_version(new_draft)

        if source_version.groups:
            for src_group in sorted(source_version.groups, key=lambda g: g.display_order):
                copied_group = ChecklistTemplateGroup(
                    template_version_id=new_draft.id,
                    group_catalog_id=src_group.group_catalog_id,
                    group_name_snapshot=src_group.group_name_snapshot,
                    display_order=src_group.display_order,
                )
                await self.template_repo.create_template_group(copied_group)
                for src_cp in sorted(src_group.checkpoints, key=lambda c: c.display_order):
                    copied_cp = ChecklistTemplateCheckpoint(
                        template_version_id=new_draft.id,
                        template_group_id=copied_group.id,
                        source_library_item_id=src_cp.source_library_item_id,
                        code=src_cp.code,
                        prompt_snapshot=src_cp.prompt_snapshot,
                        response_type=src_cp.response_type,
                        is_required=src_cp.is_required,
                        display_order=src_cp.display_order,
                        instructions=src_cp.instructions,
                        unit=src_cp.unit,
                        expected_value=src_cp.expected_value,
                    )
                    await self.template_repo.create_template_checkpoint(copied_cp)
        else:
            for src_cp in sorted(source_version.checkpoints, key=lambda c: c.display_order):
                copied_cp = ChecklistTemplateCheckpoint(
                    template_version_id=new_draft.id,
                    template_group_id=None,
                    source_library_item_id=src_cp.source_library_item_id,
                    code=src_cp.code,
                    prompt_snapshot=src_cp.prompt_snapshot,
                    response_type=src_cp.response_type,
                    is_required=src_cp.is_required,
                    display_order=src_cp.display_order,
                    instructions=src_cp.instructions,
                    unit=src_cp.unit,
                    expected_value=src_cp.expected_value,
                )
                await self.template_repo.create_template_checkpoint(copied_cp)

        template.updated_by_user_id = actor_user_id
        template.updated_at = datetime.now(timezone.utc)

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_version.draft_created",
            target_type="checklist_template_version",
            target_id=new_draft.id,
            metadata={
                "template_id": str(template.id),
                "template_code": template.template_code,
                "version_number": next_version_number,
                "source_version_id": str(source_version.id),
                "source_version_number": source_version.version_number,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=new_draft.id,
        )

    # ── E. Retire Version / Retire Template (No Hard Delete) ──────────────────

    async def retire_version(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        version_id: UUID,
        payload: RetireRequest | None = None,
    ) -> ChecklistTemplateVersionDetailOut:
        """Retire a PUBLISHED version without deleting historical snapshot content."""
        version = await self.template_repo.get_version_by_id(
            organization_id,
            version_id,
            with_content=True,
        )
        if version is None:
            raise ChecklistTemplateVersionNotFoundError(
                f"Checklist template version '{version_id}' was not found."
            )
        if version.state != TemplateVersionState.PUBLISHED.value:
            raise ChecklistTemplateLifecycleError(
                f"Only PUBLISHED versions can be retired (current state: {version.state})."
            )

        now_utc = datetime.now(timezone.utc)
        template = version.template
        was_current = template.current_published_version_id == version.id

        version.state = TemplateVersionState.RETIRED.value
        version.retired_at = now_utc
        version.retired_by_user_id = actor_user_id
        version.updated_by_user_id = actor_user_id
        version.updated_at = now_utc

        if was_current:
            template.current_published_version_id = None
        template.updated_by_user_id = actor_user_id
        template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template_version.retired",
            target_type="checklist_template_version",
            target_id=version.id,
            metadata={
                "template_id": str(template.id),
                "template_code": template.template_code,
                "version_number": version.version_number,
                "was_current_published": was_current,
                "reason": payload.reason if payload else None,
            },
        )
        await self.session.commit()
        return await self.get_version_detail(
            organization_id=organization_id,
            version_id=version.id,
        )

    async def retire_template(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
        payload: RetireRequest | None = None,
    ) -> ChecklistTemplateDetailOut:
        """Retire a checklist template and its published versions while keeping history readable."""
        template = await self.template_repo.get_template_by_id(
            organization_id,
            template_id,
            with_versions=True,
        )
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist template '{template_id}' was not found."
            )
        if not template.is_active:
            raise ChecklistTemplateLifecycleError("Checklist template is already retired.")

        now_utc = datetime.now(timezone.utc)
        retired_published_version_ids: list[str] = []
        retired_draft_version_ids: list[str] = []
        for version in template.versions:
            if version.state == TemplateVersionState.PUBLISHED.value:
                version.state = TemplateVersionState.RETIRED.value
                version.retired_at = now_utc
                version.retired_by_user_id = actor_user_id
                version.updated_by_user_id = actor_user_id
                version.updated_at = now_utc
                retired_published_version_ids.append(str(version.id))
            elif version.state == TemplateVersionState.DRAFT.value:
                version.state = TemplateVersionState.RETIRED.value
                version.retired_at = now_utc
                version.retired_by_user_id = actor_user_id
                version.updated_by_user_id = actor_user_id
                version.updated_at = now_utc
                retired_draft_version_ids.append(str(version.id))

        template.is_active = False
        template.retired_at = now_utc
        template.retired_by_user_id = actor_user_id
        template.current_published_version_id = None
        template.updated_by_user_id = actor_user_id
        template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template.retired",
            target_type="checklist_template",
            target_id=template.id,
            metadata={
                "template_code": template.template_code,
                "retired_published_version_ids": retired_published_version_ids,
                "retired_draft_version_ids": retired_draft_version_ids,
                "reason": payload.reason if payload else None,
            },
        )
        await self.session.commit()
        return await self.get_template_detail(
            organization_id=organization_id,
            template_id=template.id,
        )

    async def restore_template(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
    ) -> ChecklistTemplateDetailOut:
        """Restore a retired checklist template and re-activate its latest published version."""
        template = await self.template_repo.get_template_by_id(
            organization_id,
            template_id,
            with_versions=True,
        )
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist template '{template_id}' was not found."
            )
        if template.is_active:
            raise ChecklistTemplateLifecycleError("Checklist template is already active.")

        now_utc = datetime.now(timezone.utc)
        retired_versions = [
            version
            for version in template.versions
            if version.state == TemplateVersionState.RETIRED.value
        ]
        published_candidates = [
            version for version in retired_versions if version.published_at is not None
        ]
        draft_candidates = [
            version for version in retired_versions if version.published_at is None
        ]

        restored_published_version_id: str | None = None
        restored_draft_version_id: str | None = None

        if published_candidates:
            latest_published = max(
                published_candidates, key=lambda version: version.version_number
            )
            latest_published.state = TemplateVersionState.PUBLISHED.value
            latest_published.retired_at = None
            latest_published.retired_by_user_id = None
            latest_published.updated_by_user_id = actor_user_id
            latest_published.updated_at = now_utc
            template.current_published_version_id = latest_published.id
            restored_published_version_id = str(latest_published.id)

        if draft_candidates:
            latest_draft = max(draft_candidates, key=lambda version: version.version_number)
            latest_draft.state = TemplateVersionState.DRAFT.value
            latest_draft.retired_at = None
            latest_draft.retired_by_user_id = None
            latest_draft.updated_by_user_id = actor_user_id
            latest_draft.updated_at = now_utc
            restored_draft_version_id = str(latest_draft.id)

        template.is_active = True
        template.retired_at = None
        template.retired_by_user_id = None
        template.updated_by_user_id = actor_user_id
        template.updated_at = now_utc

        self._record_audit(
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            event_code="checklists.template.restored",
            target_type="checklist_template",
            target_id=template.id,
            metadata={
                "template_code": template.template_code,
                "restored_published_version_id": restored_published_version_id,
                "restored_draft_version_id": restored_draft_version_id,
            },
        )
        await self.session.commit()
        return await self.get_template_detail(
            organization_id=organization_id,
            template_id=template.id,
        )

    # ── F. Compare Two Versions ───────────────────────────────────────────────

    async def compare_versions(
        self,
        *,
        organization_id: UUID,
        template_id: UUID,
        from_version_id: UUID,
        to_version_id: UUID,
    ) -> ChecklistTemplateVersionCompareResponse:
        """Compare two versions belonging to the same organization-scoped template."""
        template = await self.template_repo.get_template_by_id(organization_id, template_id)
        if template is None:
            raise ChecklistTemplateNotFoundError(
                f"Checklist template '{template_id}' was not found."
            )

        from_version = await self.template_repo.get_version_by_id(
            organization_id,
            from_version_id,
            with_content=True,
        )
        to_version = await self.template_repo.get_version_by_id(
            organization_id,
            to_version_id,
            with_content=True,
        )

        if from_version is None or from_version.template_id != template.id:
            raise ChecklistTemplateVersionNotFoundError(
                f"Version '{from_version_id}' was not found for template '{template_id}'."
            )
        if to_version is None or to_version.template_id != template.id:
            raise ChecklistTemplateVersionNotFoundError(
                f"Version '{to_version_id}' was not found for template '{template_id}'."
            )

        return build_version_comparison(template, from_version, to_version)

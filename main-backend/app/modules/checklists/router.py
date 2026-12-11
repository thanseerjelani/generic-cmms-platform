"""FastAPI HTTP router for MaintOps Checklists — Phase 1 (Catalogue, Templates & Versions)."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Query, Response, status

from app.core.exceptions import AuthorizationError
from app.modules.access_control.dependencies import require_permission
from app.modules.checklists.dependencies import (
    get_checklist_catalogue_service,
    get_checklist_template_service,
)
from app.modules.checklists.enums import LibraryValidationState, TemplateVersionState
from app.modules.checklists.permissions import (
    CHECKLISTS_CATALOGUE_VIEW,
    CHECKLISTS_TEMPLATES_COMPARE_VERSIONS,
    CHECKLISTS_TEMPLATES_CREATE,
    CHECKLISTS_TEMPLATES_PUBLISH,
    CHECKLISTS_TEMPLATES_RETIRE,
    CHECKLISTS_TEMPLATES_UPDATE_DRAFT,
    CHECKLISTS_TEMPLATES_VIEW,
)
from app.modules.checklists.schemas.catalogue import (
    ChecklistGroupCatalogListResponse,
    CheckpointLibraryListResponse,
)
from app.modules.checklists.schemas.template import (
    ChecklistTemplateCreateRequest,
    ChecklistTemplateDetailOut,
    ChecklistTemplateListResponse,
    ChecklistTemplateVersionCompareResponse,
    ChecklistTemplateVersionDetailOut,
    ChecklistTemplateVersionDraftUpdateRequest,
    ChecklistTemplateVersionListResponse,
    ChecklistTemplateVersionPreviewOut,
    CreateDraftFromPublishedRequest,
    PublishVersionRequest,
    RetireRequest,
    TemplateCheckpointAddRequest,
    TemplateCheckpointReorderRequest,
    TemplateCheckpointUpdateRequest,
    TemplateGroupAddRequest,
    TemplateGroupReorderRequest,
)
from app.modules.checklists.services.catalogue_service import ChecklistCatalogueService
from app.modules.checklists.services.template_service import ChecklistTemplateService
from app.modules.identity.models import User

router = APIRouter(tags=["checklists"])


def _require_organization_id(user: User) -> UUID:
    if user.organization_id is None:
        raise AuthorizationError("Authenticated user is not associated with an organization.")
    return user.organization_id


# ── Standard Checklist Catalogue Endpoints ────────────────────────────────────


@router.get(
    "/checklist-groups",
    response_model=ChecklistGroupCatalogListResponse,
    summary="List standard checklist groups",
)
async def list_checklist_groups(
    _user: Annotated[User, Depends(require_permission(CHECKLISTS_CATALOGUE_VIEW))],
    service: Annotated[ChecklistCatalogueService, Depends(get_checklist_catalogue_service)],
    search: str | None = Query(default=None, max_length=120),
    include_inactive: bool = Query(default=False),
) -> ChecklistGroupCatalogListResponse:
    """Return ordered canonical maintenance groups with checkpoint counts."""
    return await service.list_groups(search=search, include_inactive=include_inactive)


@router.get(
    "/checkpoint-library",
    response_model=CheckpointLibraryListResponse,
    summary="Search and list standard checkpoint library entries",
)
async def list_checkpoint_library(
    _user: Annotated[User, Depends(require_permission(CHECKLISTS_CATALOGUE_VIEW))],
    service: Annotated[ChecklistCatalogueService, Depends(get_checklist_catalogue_service)],
    group_id: UUID | None = Query(default=None),
    group_code: str | None = Query(default=None, max_length=80),
    search: str | None = Query(default=None, max_length=200),
    validation_state: LibraryValidationState | None = Query(default=None),
    include_inactive: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
) -> CheckpointLibraryListResponse:
    """Return filtered, paginated checkpoint library entries (without frequency data)."""
    return await service.list_library_items(
        group_id=group_id,
        group_code=group_code,
        search=search,
        validation_state=validation_state,
        include_inactive=include_inactive,
        page=page,
        page_size=page_size,
    )


# ── Checklist Template Identity & History Endpoints ───────────────────────────


@router.get(
    "/checklist-templates",
    response_model=ChecklistTemplateListResponse,
    summary="List organization checklists",
)
async def list_checklist_templates(
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_VIEW))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    search: str | None = Query(default=None, max_length=160),
    is_active: bool | None = Query(default=None),
    version_state: TemplateVersionState | None = Query(default=None),
    created_from: date | None = Query(default=None),
    created_to: date | None = Query(default=None),
    sort_by: Literal["name", "created_at", "updated_at", "checkpoint_count"] = Query(
        default="updated_at"
    ),
    sort_dir: Literal["asc", "desc"] = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> ChecklistTemplateListResponse:
    """List checklists scoped strictly to the caller's organization."""
    org_id = _require_organization_id(user)
    return await service.list_templates(
        organization_id=org_id,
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


@router.get(
    "/checklist-templates/export",
    summary="Export all matching organization checklists and checkpoints as CSV",
)
async def export_checklist_templates_csv(
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_VIEW))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    search: str | None = Query(default=None, max_length=160),
    is_active: bool | None = Query(default=None),
    version_state: TemplateVersionState | None = Query(default=None),
    created_from: date | None = Query(default=None),
    created_to: date | None = Query(default=None),
    sort_by: Literal["name", "created_at", "updated_at", "checkpoint_count"] = Query(
        default="created_at"
    ),
    sort_dir: Literal["asc", "desc"] = Query(default="desc"),
) -> Response:
    """Download CSV containing all matching checklists and their checkpoints."""
    org_id = _require_organization_id(user)
    csv_body = await service.export_templates_csv(
        organization_id=org_id,
        search=search,
        is_active=is_active,
        version_state=version_state,
        created_from=created_from,
        created_to=created_to,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )
    return Response(
        content=csv_body,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="checklists-export.csv"',
            "Cache-Control": "no-store",
        },
    )


@router.post(
    "/checklist-templates",
    response_model=ChecklistTemplateDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new checklist with initial Version 1 draft and optional checkpoints",
)
async def create_checklist_template(
    payload: ChecklistTemplateCreateRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_CREATE))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateDetailOut:
    """Create a machine-independent checklist and Version 1 DRAFT."""
    org_id = _require_organization_id(user)
    return await service.create_template(
        organization_id=org_id,
        actor_user_id=user.id,
        payload=payload,
    )


@router.get(
    "/checklist-templates/{template_id}",
    response_model=ChecklistTemplateDetailOut,
    summary="Get checklist details, current version checkpoints, and version summaries",
)
async def get_checklist_template(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_VIEW))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateDetailOut:
    """Retrieve a single organization-scoped checklist."""
    org_id = _require_organization_id(user)
    return await service.get_template_detail(
        organization_id=org_id,
        template_id=template_id,
    )


@router.delete(
    "/checklist-templates/{template_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Safely delete an unpublished organization-created draft checklist",
)
async def delete_draft_checklist_template(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_RETIRE))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> Response:
    """Delete an unpublished draft-only checklist. Published/seeded checklists return 409."""
    org_id = _require_organization_id(user)
    await service.delete_draft_template(
        organization_id=org_id,
        actor_user_id=user.id,
        template_id=template_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/checklist-templates/{template_id}/retire",
    response_model=ChecklistTemplateDetailOut,
    summary="Retire a checklist template while preserving historical versions",
)
async def retire_checklist_template(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_RETIRE))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    payload: RetireRequest | None = Body(default=None),
) -> ChecklistTemplateDetailOut:
    """Retire the template and its published versions without deleting history."""
    org_id = _require_organization_id(user)
    return await service.retire_template(
        organization_id=org_id,
        actor_user_id=user.id,
        template_id=template_id,
        payload=payload,
    )


@router.post(
    "/checklist-templates/{template_id}/restore",
    response_model=ChecklistTemplateDetailOut,
    summary="Restore a retired checklist template back to active",
)
async def restore_checklist_template(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_RETIRE))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateDetailOut:
    """Re-activate a retired template and restore its latest published/draft versions."""
    org_id = _require_organization_id(user)
    return await service.restore_template(
        organization_id=org_id,
        actor_user_id=user.id,
        template_id=template_id,
    )


@router.get(
    "/checklist-templates/{template_id}/versions",
    response_model=ChecklistTemplateVersionListResponse,
    summary="List version history for a checklist template",
)
async def list_template_versions(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_VIEW))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionListResponse:
    """Return all versions of an organization-scoped template newest first."""
    org_id = _require_organization_id(user)
    return await service.list_template_versions(
        organization_id=org_id,
        template_id=template_id,
    )


@router.post(
    "/checklist-templates/{template_id}/draft-versions",
    response_model=ChecklistTemplateVersionDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new draft version copied from a published version",
)
async def create_draft_version_from_published(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_CREATE))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    payload: CreateDraftFromPublishedRequest | None = Body(default=None),
) -> ChecklistTemplateVersionDetailOut:
    """Clone a published version into a new independently editable DRAFT version."""
    org_id = _require_organization_id(user)
    return await service.create_draft_from_published(
        organization_id=org_id,
        actor_user_id=user.id,
        template_id=template_id,
        payload=payload or CreateDraftFromPublishedRequest(),
    )


@router.get(
    "/checklist-templates/{template_id}/versions/compare",
    response_model=ChecklistTemplateVersionCompareResponse,
    summary="Compare two versions of a checklist template",
)
async def compare_template_versions(
    template_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_COMPARE_VERSIONS))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    from_version_id: UUID = Query(...),
    to_version_id: UUID = Query(...),
) -> ChecklistTemplateVersionCompareResponse:
    """Return added, removed, reordered, and modified groups and checkpoints."""
    org_id = _require_organization_id(user)
    return await service.compare_versions(
        organization_id=org_id,
        template_id=template_id,
        from_version_id=from_version_id,
        to_version_id=to_version_id,
    )


# ── Checklist Template Version Authoring, Lifecycle & Preview Endpoints ───────


@router.get(
    "/checklist-template-versions/{version_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Get full checklist template version detail",
)
async def get_template_version(
    version_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_VIEW))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Return full version metadata, ordered groups, and ordered checkpoints."""
    org_id = _require_organization_id(user)
    return await service.get_version_detail(
        organization_id=org_id,
        version_id=version_id,
    )


@router.put(
    "/checklist-template-versions/{version_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Update draft template version metadata and optionally its content",
)
async def update_draft_template_version(
    version_id: UUID,
    payload: ChecklistTemplateVersionDraftUpdateRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Update a DRAFT template version. Rejected with 409 for PUBLISHED/RETIRED versions."""
    org_id = _require_organization_id(user)
    return await service.update_draft_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


@router.get(
    "/checklist-template-versions/{version_id}/preview",
    response_model=ChecklistTemplateVersionPreviewOut,
    summary="Preview a checklist template version",
)
async def preview_template_version(
    version_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_VIEW))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionPreviewOut:
    """Return a structured grouped preview of the checklist template version."""
    org_id = _require_organization_id(user)
    return await service.preview_version(
        organization_id=org_id,
        version_id=version_id,
    )


@router.post(
    "/checklist-template-versions/{version_id}/publish",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Publish a validated draft template version into an immutable snapshot",
)
async def publish_template_version(
    version_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_PUBLISH))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    payload: PublishVersionRequest | None = Body(default=None),
) -> ChecklistTemplateVersionDetailOut:
    """Validate, hash, and atomically transition a DRAFT version to PUBLISHED."""
    org_id = _require_organization_id(user)
    return await service.publish_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


@router.post(
    "/checklist-template-versions/{version_id}/retire",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Retire a published template version without deleting history",
)
async def retire_template_version(
    version_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_RETIRE))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
    payload: RetireRequest | None = Body(default=None),
) -> ChecklistTemplateVersionDetailOut:
    """Transition a PUBLISHED version to RETIRED while preserving read-only access."""
    org_id = _require_organization_id(user)
    return await service.retire_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


# ── Flat Version-Direct Checkpoint Editing Endpoints (Draft Only) ─────────────


@router.post(
    "/checklist-template-versions/{version_id}/checkpoints",
    response_model=ChecklistTemplateVersionDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a checkpoint directly to a draft checklist version",
)
async def add_checkpoint_to_draft_version(
    version_id: UUID,
    payload: TemplateCheckpointAddRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Add a checkpoint directly to a DRAFT checklist version without requiring a group."""
    org_id = _require_organization_id(user)
    return await service.add_checkpoint_to_draft_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


@router.put(
    "/checklist-template-versions/{version_id}/checkpoints/reorder",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Reorder checkpoints directly inside a draft checklist version",
)
async def reorder_draft_version_checkpoints(
    version_id: UUID,
    payload: TemplateCheckpointReorderRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Reorder all flat checkpoints belonging to a DRAFT checklist version."""
    org_id = _require_organization_id(user)
    return await service.reorder_checkpoints_in_draft_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


@router.put(
    "/checklist-template-versions/{version_id}/checkpoints/{checkpoint_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Update a checkpoint directly inside a draft checklist version",
)
async def update_checkpoint_in_draft_version(
    version_id: UUID,
    checkpoint_id: UUID,
    payload: TemplateCheckpointUpdateRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Update checkpoint code, description, type, expected value, or remarks in a DRAFT."""
    org_id = _require_organization_id(user)
    return await service.update_checkpoint_in_draft_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        checkpoint_id=checkpoint_id,
        payload=payload,
    )


@router.delete(
    "/checklist-template-versions/{version_id}/checkpoints/{checkpoint_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Remove a checkpoint directly from a draft checklist version",
)
async def remove_checkpoint_from_draft_version(
    version_id: UUID,
    checkpoint_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Remove a checkpoint from a DRAFT checklist version and compact display orders."""
    org_id = _require_organization_id(user)
    return await service.remove_checkpoint_from_draft_version(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        checkpoint_id=checkpoint_id,
    )


# ── Legacy Granular Draft Group & Checkpoint Editing Endpoints ────────────────


@router.post(
    "/checklist-template-versions/{version_id}/groups",
    response_model=ChecklistTemplateVersionDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a standard group to a draft template version",
)
async def add_group_to_draft_version(
    version_id: UUID,
    payload: TemplateGroupAddRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Attach a canonical maintenance group to a DRAFT template version."""
    org_id = _require_organization_id(user)
    return await service.add_group_to_draft(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


@router.put(
    "/checklist-template-versions/{version_id}/groups/reorder",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Reorder groups inside a draft template version",
)
async def reorder_draft_groups(
    version_id: UUID,
    payload: TemplateGroupReorderRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Reorder all groups belonging to a DRAFT template version."""
    org_id = _require_organization_id(user)
    return await service.reorder_groups_in_draft(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        payload=payload,
    )


@router.delete(
    "/checklist-template-versions/{version_id}/groups/{template_group_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Remove a group from a draft template version",
)
async def remove_group_from_draft_version(
    version_id: UUID,
    template_group_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Remove a group and its checkpoints from a DRAFT template version."""
    org_id = _require_organization_id(user)
    return await service.remove_group_from_draft(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        template_group_id=template_group_id,
    )


@router.post(
    "/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints",
    response_model=ChecklistTemplateVersionDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a checkpoint to a draft template group",
)
async def add_checkpoint_to_draft_group(
    version_id: UUID,
    template_group_id: UUID,
    payload: TemplateCheckpointAddRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Add a checkpoint with an explicit response type (BOOLEAN, NUMERIC, TEXT)."""
    org_id = _require_organization_id(user)
    return await service.add_checkpoint_to_draft_group(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        template_group_id=template_group_id,
        payload=payload,
    )


@router.put(
    "/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints/reorder",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Reorder checkpoints inside a draft template group",
)
async def reorder_draft_checkpoints(
    version_id: UUID,
    template_group_id: UUID,
    payload: TemplateCheckpointReorderRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Reorder all checkpoints belonging to a draft template group."""
    org_id = _require_organization_id(user)
    return await service.reorder_checkpoints_in_draft_group(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        template_group_id=template_group_id,
        payload=payload,
    )


@router.put(
    "/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints/{checkpoint_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Update a checkpoint inside a draft template group",
)
async def update_checkpoint_in_draft_group(
    version_id: UUID,
    template_group_id: UUID,
    checkpoint_id: UUID,
    payload: TemplateCheckpointUpdateRequest,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Update checkpoint wording, response type, or metadata on a DRAFT version."""
    org_id = _require_organization_id(user)
    return await service.update_checkpoint_in_draft_group(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        template_group_id=template_group_id,
        checkpoint_id=checkpoint_id,
        payload=payload,
    )


@router.delete(
    "/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints/{checkpoint_id}",
    response_model=ChecklistTemplateVersionDetailOut,
    summary="Remove a checkpoint from a draft template group",
)
async def remove_checkpoint_from_draft_group(
    version_id: UUID,
    template_group_id: UUID,
    checkpoint_id: UUID,
    user: Annotated[User, Depends(require_permission(CHECKLISTS_TEMPLATES_UPDATE_DRAFT))],
    service: Annotated[ChecklistTemplateService, Depends(get_checklist_template_service)],
) -> ChecklistTemplateVersionDetailOut:
    """Remove a checkpoint from a draft template group."""
    org_id = _require_organization_id(user)
    return await service.remove_checkpoint_from_draft_group(
        organization_id=org_id,
        actor_user_id=user.id,
        version_id=version_id,
        template_group_id=template_group_id,
        checkpoint_id=checkpoint_id,
    )

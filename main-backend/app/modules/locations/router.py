"""FastAPI HTTP router for Locations, Hierarchy, Teams, Documents, and Location Types."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Query,
    Response,
    UploadFile,
    status,
)

from app.database.session import DbSession
from app.modules.access_control.dependencies import require_permission
from app.modules.access_control.repository import AccessControlRepository
from app.modules.identity.models import User
from app.modules.locations.dependencies import assert_location_in_scope
from app.modules.locations.schemas.import_schema import (
    ImportCommitResponse,
    ImportDryRunResponse,
)
from app.modules.locations.schemas.lifecycle import (
    LocationArchiveRequest,
    LocationDeactivateRequest,
    LocationReactivateRequest,
    LocationSummaryReportOut,
)
from app.modules.locations.schemas.location import (
    LocationAttachmentOut,
    LocationCreateRequest,
    LocationDetailOut,
    LocationListResponse,
    LocationMoveRequest,
    LocationSummaryOut,
    LocationTeamAssignRequest,
    LocationTreeNode,
    LocationUpdateRequest,
)
from app.modules.locations.schemas.location_type import (
    LocationTypeCreateRequest,
    LocationTypeOut,
    LocationTypeUpdateRequest,
    TransitionMatrixOut,
    TransitionMatrixUpdateRequest,
)
from app.modules.locations.schemas.subtree import (
    SubtreeDryRunOut,
    SubtreeExecuteOut,
    SubtreeExecuteRequest,
)
from app.modules.locations.services.import_service import LocationImportService
from app.modules.locations.services.lifecycle_service import (
    LocationLifecycleService,
)
from app.modules.locations.services.location_service import LocationService
from app.modules.locations.services.location_type_service import (
    LocationTypeService,
)
from app.modules.locations.services.subtree_service import LocationSubtreeService

router = APIRouter(tags=["Locations & Sites"])


# ── Location Types Endpoints ───────────────────────────────────────────────────


@router.get(
    "/location-types",
    response_model=list[LocationTypeOut],
    summary="List location types",
    description="Retrieve the active location types catalogue and allowed child transitions.",
)
async def list_location_types(
    db: DbSession,
    _: Annotated[User, Depends(require_permission("locations.read"))],
    include_inactive: bool = Query(default=False),
) -> list[LocationTypeOut]:
    """List all location types and their permitted child transitions."""
    service = LocationTypeService(db)
    return await service.list_types(include_inactive=include_inactive)


@router.post(
    "/location-types",
    response_model=LocationTypeOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create location type",
    description="Define a new location type (Admin only).",
)
async def create_location_type(
    db: DbSession,
    payload: LocationTypeCreateRequest,
    current_user: Annotated[User, Depends(require_permission("location_types.manage"))],
) -> LocationTypeOut:
    """Create a new location type."""
    service = LocationTypeService(db)
    new_type = await service.create_type(payload, current_user)
    await db.commit()
    return new_type


@router.patch(
    "/location-types/{type_id}",
    response_model=LocationTypeOut,
    summary="Update location type",
    description="Update mutable fields of a location type (Admin only).",
)
async def update_location_type(
    type_id: UUID,
    db: DbSession,
    payload: LocationTypeUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("location_types.manage"))],
) -> LocationTypeOut:
    """Update location type metadata."""
    service = LocationTypeService(db)
    updated = await service.update_type(type_id, payload, current_user)
    await db.commit()
    return updated


@router.get(
    "/location-types/transitions",
    response_model=TransitionMatrixOut,
    summary="Get transition matrix",
    description="Retrieve the current parent-child location type transition matrix.",
)
async def get_transition_matrix(
    db: DbSession,
    _: Annotated[User, Depends(require_permission("locations.read"))],
) -> TransitionMatrixOut:
    """Retrieve parent-child location type transitions."""
    service = LocationTypeService(db)
    return await service.get_transition_matrix()


@router.put(
    "/location-types/transitions",
    response_model=TransitionMatrixOut,
    summary="Update transition matrix",
    description="Replace the permitted parent-child location type transitions (Admin only).",
)
async def update_transition_matrix(
    db: DbSession,
    payload: TransitionMatrixUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("location_types.manage"))],
) -> TransitionMatrixOut:
    """Replace permitted parent-child location type transitions."""
    service = LocationTypeService(db)
    matrix = await service.update_transition_matrix(payload, current_user)
    await db.commit()
    return matrix


# ── Location Bulk Import (Milestone 9 Phase 4) ────────────────────────────────


@router.get(
    "/locations/import/template",
    summary="Download location import template",
    description="Download a blank template in CSV or XLSX format with canonical headers.",
)
async def download_import_template(
    db: DbSession,
    _: Annotated[User, Depends(require_permission("locations.import"))],
    format: str = Query(
        default="csv",
        pattern="^(csv|xlsx)$",
        description="Template format: 'csv' or 'xlsx' (default: csv)",
    ),
) -> Response:
    """Download blank bulk import template."""
    service = LocationImportService(db)
    content, media_type, filename = service.generate_template(format)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post(
    "/locations/import/validate",
    response_model=ImportDryRunResponse,
    summary="Dry-run validate bulk location import",
    description=(
        "Validate uploaded CSV or XLSX file against business rules, scope, and "
        "database constraints without persisting any changes."
    ),
)
async def validate_location_import(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.import"))],
    file: UploadFile = File(..., description="CSV or XLSX location import file"),
) -> ImportDryRunResponse:
    """Execute stateless dry-run import validation."""
    service = LocationImportService(db)
    raw_bytes, fmt = await service.read_uploaded_bytes(file, file.filename)
    auth_repo = AccessControlRepository(db)
    perms = await auth_repo.get_effective_permissions(current_user.id)
    return await service.dry_run_import(
        raw_bytes=raw_bytes,
        filename=file.filename or f"import.{fmt}",
        fmt=fmt,
        actor=current_user,
        effective_permissions=perms,
    )


@router.post(
    "/locations/import/commit",
    response_model=ImportCommitResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Atomic commit of bulk location import",
    description=(
        "Commit validated locations using the uploaded file and signed single-use validation token."
    ),
)
async def commit_location_import(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.import"))],
    file: UploadFile = File(..., description="Exact original CSV or XLSX location import file"),
    validation_token: str = Form(..., description="Signed HMAC-SHA256 token issued by /validate"),
) -> ImportCommitResponse:
    """Execute atomic bulk location import commit with replay protection."""
    service = LocationImportService(db)
    raw_bytes, fmt = await service.read_uploaded_bytes(file, file.filename)
    auth_repo = AccessControlRepository(db)
    perms = await auth_repo.get_effective_permissions(current_user.id)
    result = await service.commit_import(
        raw_bytes=raw_bytes,
        fmt=fmt,
        token=validation_token,
        actor=current_user,
        effective_permissions=perms,
    )
    await db.commit()
    return result


# ── Location Hierarchy Tree (Registered before {location_id} to avoid collision)


@router.get(
    "/locations/tree",
    response_model=list[LocationTreeNode],
    summary="Get location hierarchy tree",
    description="Fetch recursive tree structure of locations up to max depth.",
)
async def get_location_tree(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.read"))],
    root_id: UUID | None = Query(
        default=None, description="Optional root location ID to scope the tree"
    ),
    max_depth: int = Query(default=5, ge=1, le=10, description="Maximum tree depth to traverse"),
) -> list[LocationTreeNode]:
    """Retrieve hierarchical tree of locations."""
    service = LocationService(db)
    return await service.get_tree(root_id=root_id, max_depth=max_depth, user_id=current_user.id)


# ── Location CRUD ──────────────────────────────────────────────────────────────


@router.get(
    "/locations",
    response_model=LocationListResponse,
    summary="List locations",
    description="Search and filter locations with pagination.",
)
async def list_locations(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.read"))],
    parent_id: UUID | None = Query(default=None, description="Filter by parent location ID"),
    is_root: bool = Query(default=False, description="Filter for root locations only"),
    status_filter: str | None = Query(
        default=None,
        alias="status",
        description="Filter by status (ACTIVE/INACTIVE/ARCHIVED)",
    ),
    type_code: str | None = Query(default=None, description="Filter by location type code"),
    search: str | None = Query(default=None, description="Search term for name or code"),
    page: int = Query(default=1, ge=1, description="Page number"),
    page_size: int = Query(default=50, ge=1, le=200, description="Items per page"),
) -> LocationListResponse:
    """List locations with filtering and pagination."""
    service = LocationService(db)
    return await service.list_locations(
        parent_id=parent_id,
        is_root=is_root,
        status=status_filter,
        type_code=type_code,
        search=search,
        page=page,
        page_size=page_size,
        user_id=current_user.id,
    )


@router.post(
    "/locations",
    response_model=LocationDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create location",
    description="Create a new root or child location.",
)
async def create_location(
    db: DbSession,
    payload: LocationCreateRequest,
    current_user: Annotated[User, Depends(require_permission("locations.create"))],
) -> LocationDetailOut:
    """Create a new location."""
    auth_repo = AccessControlRepository(db)
    perms = await auth_repo.get_effective_permissions(current_user.id)
    service = LocationService(db)
    new_loc = await service.create_location(payload, current_user, perms)
    await db.commit()
    return new_loc


@router.get(
    "/locations/{location_id}",
    response_model=LocationDetailOut,
    summary="Get location detail",
    description="Retrieve full location details, breadcrumbs, resolved site, and timezone.",
)
async def get_location(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.read"))],
) -> LocationDetailOut:
    """Retrieve full location details."""
    service = LocationService(db)
    return await service.get_location_detail(location_id, user_id=current_user.id)


@router.patch(
    "/locations/{location_id}",
    response_model=LocationDetailOut,
    summary="Update location",
    description="Update mutable metadata of a location with optimistic concurrency.",
)
async def update_location(
    location_id: UUID,
    db: DbSession,
    payload: LocationUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("locations.update"))],
) -> LocationDetailOut:
    """Update location metadata."""
    await assert_location_in_scope(location_id, current_user.id, db)
    auth_repo = AccessControlRepository(db)
    perms = await auth_repo.get_effective_permissions(current_user.id)
    service = LocationService(db)
    updated = await service.update_location(location_id, payload, current_user, perms)
    await db.commit()
    return updated


@router.patch(
    "/locations/{location_id}/parent",
    response_model=LocationDetailOut,
    summary="Move location (reparent)",
    description=(
        "Reparent a location or move it to root with cycle prevention and transition verification."
    ),
)
async def move_location(
    location_id: UUID,
    db: DbSession,
    payload: LocationMoveRequest,
    current_user: Annotated[User, Depends(require_permission("locations.move"))],
) -> LocationDetailOut:
    """Safely move a location to a new parent."""
    service = LocationService(db)
    moved = await service.move_location(location_id, payload, current_user)
    await db.commit()
    return moved


@router.get(
    "/locations/{location_id}/summary",
    response_model=LocationSummaryReportOut,
    summary="Get location summary",
    description="Retrieve comprehensive summary metrics for a location.",
)
async def get_location_summary(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.read"))],
) -> LocationSummaryReportOut:
    """Retrieve location summary metrics."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationLifecycleService(db)
    return await service.get_location_summary(location_id)


@router.post(
    "/locations/{location_id}/deactivate",
    response_model=LocationDetailOut,
    summary="Deactivate location",
    description=(
        "Transition an active location to inactive if no active direct children or blockers exist."
    ),
)
async def deactivate_location(
    location_id: UUID,
    db: DbSession,
    payload: LocationDeactivateRequest,
    current_user: Annotated[User, Depends(require_permission("locations.deactivate"))],
) -> LocationDetailOut:
    """Deactivate an active location."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationLifecycleService(db)
    result = await service.deactivate_location(location_id, payload, current_user)
    await db.commit()
    return result


@router.post(
    "/locations/{location_id}/reactivate",
    response_model=LocationDetailOut,
    summary="Reactivate location",
    description="Transition an inactive location back to active provided its parent is active.",
)
async def reactivate_location(
    location_id: UUID,
    db: DbSession,
    payload: LocationReactivateRequest,
    current_user: Annotated[User, Depends(require_permission("locations.reactivate"))],
) -> LocationDetailOut:
    """Reactivate an inactive location."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationLifecycleService(db)
    result = await service.reactivate_location(location_id, payload, current_user)
    await db.commit()
    return result


@router.post(
    "/locations/{location_id}/archive",
    response_model=LocationDetailOut,
    summary="Archive location",
    description="Permanently archive an inactive location if all direct children are archived.",
)
async def archive_location(
    location_id: UUID,
    db: DbSession,
    payload: LocationArchiveRequest,
    current_user: Annotated[User, Depends(require_permission("locations.archive"))],
) -> LocationDetailOut:
    """Archive an inactive location permanently."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationLifecycleService(db)
    result = await service.archive_location(location_id, payload, current_user)
    await db.commit()
    return result


@router.post(
    "/locations/{location_id}/deactivate-subtree/dry-run",
    response_model=SubtreeDryRunOut,
    summary="Dry-run preview for subtree deactivation",
    description=(
        "Discover entire subtree, compute proposed statuses, identify blockers, "
        "and generate snapshot hash."
    ),
)
async def dry_run_deactivate_subtree(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.deactivate_subtree"))],
) -> SubtreeDryRunOut:
    """Preview subtree deactivation without database mutation."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationSubtreeService(db)
    return await service.dry_run_deactivate_subtree(location_id, current_user)


@router.post(
    "/locations/{location_id}/deactivate-subtree/execute",
    response_model=SubtreeExecuteOut,
    summary="Execute atomic subtree deactivation",
    description="Atomically deactivate eligible nodes leaf-first after verifying snapshot hash.",
)
async def execute_deactivate_subtree(
    location_id: UUID,
    payload: SubtreeExecuteRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.deactivate_subtree"))],
) -> SubtreeExecuteOut:
    """Execute atomic leaf-first subtree deactivation."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationSubtreeService(db)
    res = await service.execute_deactivate_subtree(location_id, payload, current_user)
    await db.commit()
    return res


@router.post(
    "/locations/{location_id}/archive-subtree/dry-run",
    response_model=SubtreeDryRunOut,
    summary="Dry-run preview for subtree archival",
    description=(
        "Discover entire subtree, verify no active descendants exist, check blockers, "
        "and generate snapshot hash."
    ),
)
async def dry_run_archive_subtree(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.archive_subtree"))],
) -> SubtreeDryRunOut:
    """Preview subtree archival without database mutation."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationSubtreeService(db)
    return await service.dry_run_archive_subtree(location_id, current_user)


@router.post(
    "/locations/{location_id}/archive-subtree/execute",
    response_model=SubtreeExecuteOut,
    summary="Execute atomic subtree archival",
    description=(
        "Atomically archive eligible inactive nodes leaf-first after verifying snapshot hash."
    ),
)
async def execute_archive_subtree(
    location_id: UUID,
    payload: SubtreeExecuteRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.archive_subtree"))],
) -> SubtreeExecuteOut:
    """Execute atomic leaf-first subtree archival."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationSubtreeService(db)
    res = await service.execute_archive_subtree(location_id, payload, current_user)
    await db.commit()
    return res


@router.get(
    "/locations/{location_id}/children",
    response_model=list[LocationSummaryOut],
    summary="Get location children",
    description="Retrieve immediate child locations.",
)
async def get_location_children(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.read"))],
    status_filter: str | None = Query(default=None, alias="status"),
) -> list[LocationSummaryOut]:
    """Retrieve direct child locations."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    return await service.get_children(
        location_id, status_filter=status_filter, user_id=current_user.id
    )


@router.get(
    "/locations/{location_id}/descendants",
    response_model=list[LocationSummaryOut],
    summary="Get location descendants",
    description="Retrieve recursive descendants of a location.",
)
async def get_location_descendants(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.read"))],
    max_depth: int = Query(default=10, ge=1, le=20),
) -> list[LocationSummaryOut]:
    """Retrieve all descendant locations."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    return await service.get_descendants(location_id, max_depth=max_depth, user_id=current_user.id)


# ── Team Assignments ───────────────────────────────────────────────────────────


@router.post(
    "/locations/{location_id}/teams",
    response_model=LocationDetailOut,
    status_code=status.HTTP_200_OK,
    summary="Assign team to location",
    description="Assign a maintenance team as PRIMARY or SUPPORTING.",
)
async def assign_team_to_location(
    location_id: UUID,
    db: DbSession,
    payload: LocationTeamAssignRequest,
    current_user: Annotated[User, Depends(require_permission("locations.manage_responsibility"))],
) -> LocationDetailOut:
    """Assign or update a team responsibility."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    res = await service.assign_team(location_id, payload, current_user)
    await db.commit()
    return res


@router.delete(
    "/locations/{location_id}/teams/{team_id}",
    response_model=LocationDetailOut,
    summary="Remove team assignment",
    description="Remove a team assignment from a location.",
)
async def remove_team_from_location(
    location_id: UUID,
    team_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.manage_responsibility"))],
) -> LocationDetailOut:
    """Remove team assignment."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    res = await service.remove_team(location_id, team_id, current_user)
    await db.commit()
    return res


# ── Location Document Attachments ──────────────────────────────────────────────


@router.get(
    "/locations/{location_id}/documents",
    response_model=list[LocationAttachmentOut],
    summary="List location documents",
    description="List document attachment metadata for a location (excludes binary data).",
)
async def list_location_documents(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.documents.read"))],
) -> list[LocationAttachmentOut]:
    """List document attachment metadata for a location."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    detail = await service.get_location_detail(location_id, user_id=current_user.id)
    return detail.attachments


@router.post(
    "/locations/{location_id}/documents",
    response_model=LocationAttachmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload document to location",
    description=(
        "Upload a document, drawing, or image to a location using centralized BYTEA storage."
    ),
)
async def upload_location_document(
    location_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.documents.upload"))],
    file: UploadFile = File(...),
    category: str = Form(default="DOCUMENT"),
    caption: str | None = Form(default=None),
    sort_order: int = Form(default=0),
) -> LocationAttachmentOut:
    """Upload and attach a document to a location."""
    await assert_location_in_scope(location_id, current_user.id, db)
    data = await file.read()
    service = LocationService(db)
    att = await service.attach_document(
        location_id=location_id,
        file_name=file.filename or "attachment",
        content_type=file.content_type or "application/octet-stream",
        data=data,
        category=category,
        caption=caption,
        sort_order=sort_order,
        actor=current_user,
    )
    await db.commit()
    return att


@router.get(
    "/locations/{location_id}/documents/{attachment_id}/content",
    summary="Download location document content",
    description="Stream binary BYTEA content of an attached document.",
)
async def download_location_document(
    location_id: UUID,
    attachment_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.documents.read"))],
) -> Response:
    """Download binary content of an attached document."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    file_name, content_type, data = await service.get_document_content(location_id, attachment_id)
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'inline; filename="{file_name}"'},
    )


@router.delete(
    "/locations/{location_id}/documents/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete location document",
    description="Remove attachment and purge unreferenced file content.",
)
async def delete_location_document(
    location_id: UUID,
    attachment_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("locations.documents.upload"))],
) -> None:
    """Delete a location document attachment."""
    await assert_location_in_scope(location_id, current_user.id, db)
    service = LocationService(db)
    await service.delete_document(location_id, attachment_id, current_user)
    await db.commit()

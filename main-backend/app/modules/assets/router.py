"""FastAPI HTTP routers for Assets and Asset Categories."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status

from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.modules.access_control.dependencies import require_permission
from app.modules.assets.dependencies import (
    get_asset_export_service,
    get_asset_import_service,
    get_asset_service,
    get_category_service,
)
from app.modules.assets.services.qr_service import (
    build_asset_scan_url,
    build_bulk_qr_zip,
    generate_asset_qr_png,
)
from app.modules.assets.schemas.asset import (
    AssetCreateRequest,
    AssetDetailOut,
    AssetParentAssignRequest,
    AssetRelocateRequest,
    AssetStatusChangeRequest,
    AssetSummaryOut,
    AssetUpdateRequest,
    PaginatedAssetListResponse,
)
from app.modules.assets.schemas.attachment import (
    AssetAttachmentOut,
    AttachExistingFileRequest,
    AvailableFileOut,
)
from app.modules.assets.schemas.category import (
    CategoryCreateRequest,
    CategoryOut,
    CategoryUpdateRequest,
)
from app.modules.assets.schemas.export_import import (
    AssetExportRequest,
    AssetImportCommitRequest,
    AssetImportCommitResponse,
    AssetImportValidationResponse,
)
from app.modules.assets.services.asset_export_service import AssetExportService
from app.modules.assets.services.asset_import_service import AssetImportService
from app.modules.assets.services.asset_service import AssetService
from app.modules.assets.services.category_service import CategoryService
from app.modules.identity.models import User

# Top-level module router
router = APIRouter()

# Sub-routers for distinct resource scopes
category_router = APIRouter(prefix="/asset-categories", tags=["Asset Categories"])
asset_router = APIRouter(prefix="/assets", tags=["Assets"])


# =============================================================================
# Asset Categories Endpoints (Part A)
# =============================================================================


@category_router.get(
    "",
    response_model=list[CategoryOut],
    summary="List asset categories",
    description="List active asset categories for the caller's organization.",
)
async def list_categories(
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[CategoryService, Depends(get_category_service)],
    search: str | None = Query(None, description="Search categories by name"),
    include_archived: bool = Query(False, description="Whether to include archived categories"),
) -> list[CategoryOut]:
    """Retrieve active asset categories within caller's organization scope."""
    org_id = current_user.organization_id
    if org_id is None:
        return []
    return await service.list_categories(org_id, search=search, include_archived=include_archived)


@category_router.post(
    "",
    response_model=CategoryOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create asset category",
    description="Create a new customer-defined asset category.",
)
async def create_category(
    payload: CategoryCreateRequest,
    current_user: Annotated[User, Depends(require_permission("assets.create"))],
    service: Annotated[CategoryService, Depends(get_category_service)],
) -> CategoryOut:
    """Create a new asset category."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.create_category(org_id, payload)


@category_router.get(
    "/{category_id}",
    response_model=CategoryOut,
    summary="Retrieve asset category",
    description="Retrieve details of an asset category by its UUID.",
)
async def get_category(
    category_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[CategoryService, Depends(get_category_service)],
) -> CategoryOut:
    """Retrieve an asset category by ID."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.get_category(org_id, category_id)


@category_router.patch(
    "/{category_id}",
    response_model=CategoryOut,
    summary="Update asset category",
    description="Update an asset category name or description.",
)
async def update_category(
    category_id: UUID,
    payload: CategoryUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[CategoryService, Depends(get_category_service)],
) -> CategoryOut:
    """Update asset category details."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.update_category(org_id, category_id, payload)


@category_router.post(
    "/{category_id}/archive",
    response_model=CategoryOut,
    summary="Archive asset category",
    description=(
        "Archive an asset category, removing it from active selection "
        "while preserving asset references."
    ),
)
async def archive_category(
    category_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[CategoryService, Depends(get_category_service)],
) -> CategoryOut:
    """Archive an asset category."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.archive_category(org_id, category_id)


# =============================================================================
# Asset Master Endpoints (Part B)
# =============================================================================


@asset_router.post(
    "",
    response_model=AssetDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create asset",
    description="Create a new Asset Master entity with an auto-generated Asset Code.",
)
async def create_asset(
    payload: AssetCreateRequest,
    current_user: Annotated[User, Depends(require_permission("assets.create"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Create a new asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.create_asset(org_id, current_user.id, payload)


@asset_router.get(
    "",
    response_model=PaginatedAssetListResponse,
    summary="List and filter assets",
    description="Search, filter, and paginate assets across organizational boundaries.",
)
async def list_assets(
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
    search: str | None = Query(None, description="Search across code, name, description, model"),
    status_filter: str | None = Query(
        None, alias="status", description="Filter by operational status"
    ),
    category_id: UUID | None = Query(None, description="Filter by category UUID"),
    is_category_unassigned: bool = Query(
        False, description="Filter for assets without an assigned category"
    ),
    asset_level: str | None = Query(None, description="Filter by asset level"),
    criticality_rating: str | None = Query(None, description="Filter by criticality rating"),
    location_id: UUID | None = Query(None, description="Filter by location UUID"),
    include_descendant_locations: bool = Query(
        True, description="Include assets from descendant locations of selected location"
    ),
    is_location_unassigned: bool = Query(
        False, description="Filter for assets without an assigned location"
    ),
    parent_asset_id: UUID | None = Query(None, description="Filter by direct parent asset UUID"),
    manufacturer: str | None = Query(None, description="Filter by manufacturer name"),
    is_archived: bool | None = Query(
        False, description="Filter for archived (True) or non-archived (False) assets"
    ),
    include_archived: bool = Query(
        False, description="Whether to include both active and archived assets"
    ),
    sort_by: str = Query("created_at", description="Field to sort by"),
    sort_desc: bool = Query(True, description="Sort direction descending"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(50, ge=1, le=200, description="Page size"),
) -> PaginatedAssetListResponse:
    """Retrieve paginated asset records."""
    org_id = current_user.organization_id
    if org_id is None:
        return PaginatedAssetListResponse(
            items=[], total=0, page=page, page_size=page_size, total_pages=0
        )
    if location_id is not None and is_location_unassigned:
        raise ValidationError("Cannot filter by both location_id and is_location_unassigned=True.")
    return await service.list_assets(
        organization_id=org_id,
        user_id=current_user.id,
        search=search,
        status=status_filter,
        category_id=category_id,
        is_category_unassigned=is_category_unassigned,
        asset_level=asset_level,
        criticality_rating=criticality_rating,
        location_id=location_id,
        include_descendant_locations=include_descendant_locations,
        is_location_unassigned=is_location_unassigned,
        parent_asset_id=parent_asset_id,
        manufacturer=manufacturer,
        is_archived=is_archived,
        include_archived=include_archived,
        sort_by=sort_by,
        sort_desc=sort_desc,
        page=page,
        page_size=page_size,
    )


@asset_router.get(
    "/summary",
    response_model=AssetSummaryOut,
    summary="Asset Master summary metrics",
    description="Compute aggregated counts and distribution metrics for summary cards.",
)
async def get_asset_summary(
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
    search: str | None = Query(None, description="Search across code, name, description, model"),
    category_id: UUID | None = Query(None, description="Filter by category UUID"),
    is_category_unassigned: bool = Query(
        False, description="Filter for assets without an assigned category"
    ),
    asset_level: str | None = Query(None, description="Filter by asset level"),
    criticality_rating: str | None = Query(None, description="Filter by criticality rating"),
    location_id: UUID | None = Query(None, description="Filter metrics by location UUID"),
    include_descendant_locations: bool = Query(
        True, description="Include metrics from descendant locations"
    ),
    is_location_unassigned: bool = Query(
        False, description="Filter for assets without an assigned location"
    ),
    parent_asset_id: UUID | None = Query(None, description="Filter by direct parent asset UUID"),
    manufacturer: str | None = Query(None, description="Filter by manufacturer name"),
) -> AssetSummaryOut:
    """Compute aggregated summary cards data."""
    org_id = current_user.organization_id
    if org_id is None:
        return AssetSummaryOut(
            total_assets=0,
            active_assets=0,
            inactive_assets=0,
            under_maintenance_assets=0,
            decommissioned_assets=0,
            archived_assets=0,
            unassigned_category_assets=0,
            criticality_distribution={
                "LOW": 0,
                "MEDIUM": 0,
                "HIGH": 0,
                "CRITICAL": 0,
                "UNASSIGNED": 0,
            },
        )
    if location_id is not None and is_location_unassigned:
        raise ValidationError("Cannot filter by both location_id and is_location_unassigned=True.")
    return await service.get_summary(
        org_id,
        user_id=current_user.id,
        search=search,
        category_id=category_id,
        is_category_unassigned=is_category_unassigned,
        asset_level=asset_level,
        criticality_rating=criticality_rating,
        location_id=location_id,
        include_descendant_locations=include_descendant_locations,
        is_location_unassigned=is_location_unassigned,
        parent_asset_id=parent_asset_id,
        manufacturer=manufacturer,
    )


@asset_router.get(
    "/export/template",
    summary="Download bulk asset import template",
    description="Download a blank or sample CSV/XLSX template for bulk asset upload.",
)
async def download_import_template(
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetImportService, Depends(get_asset_import_service)],
    format_type: str = Query(
        "csv", alias="format", pattern="^(csv|xlsx)$", description="Template file format"
    ),
    sample: bool = Query(False, description="Whether to include illustrative sample data"),
) -> Response:
    """Download blank or sample asset import template."""
    content, media_type, filename = service.generate_template(
        format_type=format_type, sample=sample
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@asset_router.post(
    "/export",
    summary="Export assets to CSV, XLSX, or PDF",
    description="Export asset records matching selection, filters, or current page, bounded by location scope.",
)
async def export_assets(
    payload: AssetExportRequest,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetExportService, Depends(get_asset_export_service)],
) -> Response:
    """Export asset records to CSV, XLSX, or PDF format."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    content, media_type, filename = await service.export_assets(org_id, current_user.id, payload)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@asset_router.post(
    "/import/validate",
    response_model=AssetImportValidationResponse,
    summary="Dry-run validate bulk asset upload",
    description="Upload CSV or XLSX file, validate rows, and return diagnostic issues and signed validation token.",
)
async def validate_asset_import(
    current_user: Annotated[User, Depends(require_permission("assets.create"))],
    service: Annotated[AssetImportService, Depends(get_asset_import_service)],
    file: UploadFile = File(..., description="CSV or XLSX file to validate"),
) -> AssetImportValidationResponse:
    """Validate uploaded asset file without persisting any records."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    content = await file.read()
    return await service.validate_import(
        organization_id=org_id,
        user_id=current_user.id,
        raw_bytes=content,
        filename=file.filename or "upload.csv",
    )


@asset_router.post(
    "/import/commit",
    response_model=AssetImportCommitResponse,
    summary="Commit validated bulk asset import",
    description="Atomically commit validated asset import batch using validation token.",
)
async def commit_asset_import(
    payload: AssetImportCommitRequest,
    current_user: Annotated[User, Depends(require_permission("assets.create"))],
    service: Annotated[AssetImportService, Depends(get_asset_import_service)],
) -> AssetImportCommitResponse:
    """Commit validated batch of new assets in a single transaction."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.commit_import(
        organization_id=org_id,
        user_id=current_user.id,
        validation_token=payload.validation_token,
    )


@asset_router.get(
    "/qr/bulk.zip",
    summary="Download all asset QR codes as ZIP",
    description="Generate printable QR PNG labels for all active assets packaged in category folders.",
    responses={200: {"content": {"application/zip": {}}}},
)
async def download_bulk_asset_qr_zip(
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> Response:
    """Return a ZIP archive containing QR PNG labels for all active assets in scope."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    all_assets = []
    page = 1
    while True:
        res = await service.list_assets(
            org_id,
            user_id=current_user.id,
            is_archived=False,
            page=page,
            page_size=100,
        )
        all_assets.extend(res.items)
        if page >= res.total_pages or not res.items:
            break
        page += 1

    settings = get_settings()
    zip_bytes = build_bulk_qr_zip(
        assets=all_assets,
        public_base_url=settings.cmms_public_url,
    )
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    filename = f"bulk_asset_qr_codes_{today_str}.zip"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@asset_router.get(
    "/{asset_id}",
    response_model=AssetDetailOut,
    summary="Retrieve asset details",
    description="Retrieve complete Asset Master record including relationships and specs.",
)
async def get_asset(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Retrieve full details of an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.get_asset(org_id, asset_id, user_id=current_user.id)


@asset_router.get(
    "/{asset_id}/qr.png",
    summary="Download asset QR PNG",
    description=(
        "Generate a printable QR PNG for this asset's public scan URL with the "
        "MaintOps logo centered."
    ),
    responses={200: {"content": {"image/png": {}}}},
)
async def get_asset_qr_png(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> Response:
    """Return a printable QR label PNG for an authenticated asset lookup."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    asset = await service.get_asset(org_id, asset_id, user_id=current_user.id)
    settings = get_settings()
    scan_url = build_asset_scan_url(
        public_base_url=settings.cmms_public_url,
        asset_code=asset.asset_code,
    )
    png = generate_asset_qr_png(
        scan_url=scan_url,
        asset_name=asset.name,
        asset_code=asset.asset_code,
    )
    filename = f"{asset.asset_code}-qr.png"
    return Response(
        content=png,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@asset_router.patch(
    "/{asset_id}",
    response_model=AssetDetailOut,
    summary="Update asset",
    description="Partially update editable fields of an asset master record.",
)
async def update_asset(
    asset_id: UUID,
    payload: AssetUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Update editable asset attributes."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.update_asset(org_id, asset_id, current_user.id, payload)


@asset_router.post(
    "/{asset_id}/status",
    response_model=AssetDetailOut,
    summary="Change asset operational status",
    description="Transition operational status and atomically append an immutable history record.",
)
async def change_asset_status(
    asset_id: UUID,
    payload: AssetStatusChangeRequest,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Change operational status of an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.change_status(org_id, asset_id, current_user.id, payload)


@asset_router.get(
    "/{asset_id}/status-history",
    summary="Retrieve asset status history",
    description="Retrieve immutable status transition log for an asset ordered newest first.",
)
async def get_asset_status_history(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(50, ge=1, le=200, description="Page size"),
) -> dict[str, Any]:
    """Fetch status change events."""
    org_id = current_user.organization_id
    if org_id is None:
        return {"items": [], "total": 0, "page": page, "page_size": page_size}
    items, total = await service.get_status_history(
        org_id, asset_id, user_id=current_user.id, page=page, page_size=page_size
    )
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@asset_router.post(
    "/{asset_id}/parent",
    response_model=AssetDetailOut,
    summary="Assign parent asset",
    description="Assign a parent asset with deadlock-safe locking and cycle validation.",
)
async def assign_parent(
    asset_id: UUID,
    payload: AssetParentAssignRequest,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Assign parent asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.assign_parent(
        org_id, asset_id, current_user.id, payload.parent_asset_id
    )


@asset_router.delete(
    "/{asset_id}/parent",
    response_model=AssetDetailOut,
    summary="Remove parent asset",
    description="Remove the parent asset association, making the asset standalone.",
)
async def remove_parent(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Remove parent asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.remove_parent(org_id, asset_id, current_user.id)


@asset_router.post(
    "/{asset_id}/relocate",
    response_model=AssetDetailOut,
    summary="Relocate asset",
    description=(
        "Relocate asset to a new physical location, "
        "enforcing organizational location policies."
    ),
)
async def relocate_asset(
    asset_id: UUID,
    payload: AssetRelocateRequest,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Relocate asset to a new physical location."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.relocate_asset(org_id, asset_id, current_user.id, payload.location_id)


@asset_router.post(
    "/{asset_id}/archive",
    response_model=AssetDetailOut,
    summary="Archive asset",
    description=(
        "Soft-archive asset while protecting child hierarchy integrity "
        "and preserving status."
    ),
)
async def archive_asset(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetDetailOut:
    """Archive an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.archive_asset(org_id, asset_id, current_user.id)


@asset_router.get(
    "/{asset_id}/hierarchy",
    summary="Retrieve asset hierarchy",
    description="Retrieve root-to-leaf parent ancestry and descendant subtrees for an asset.",
)
async def get_asset_hierarchy(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> dict[str, Any]:
    """Retrieve ancestry and descendant hierarchy nodes."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.get_hierarchy(org_id, asset_id, user_id=current_user.id)


# ── Asset Document Endpoints (AM-4C.1) ──────────────────────────────────────


@asset_router.get(
    "/documents/available",
    response_model=list[AvailableFileOut],
    summary="List available files for asset attachment",
    description="Retrieve files uploaded by members of caller's organization.",
)
async def list_available_documents(
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
    search: str | None = Query(None, description="Search available files by name"),
) -> list[AvailableFileOut]:
    """Retrieve existing files within organization available for attachment."""
    org_id = current_user.organization_id
    if org_id is None:
        return []
    return await service.list_available_files(org_id, search=search, user_id=current_user.id)


@asset_router.get(
    "/{asset_id}/documents",
    response_model=list[AssetAttachmentOut],
    summary="List asset documents",
    description="Retrieve document attachments for a specific asset.",
)
async def list_asset_documents(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> list[AssetAttachmentOut]:
    """List document attachments for an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.list_documents(org_id, asset_id, user_id=current_user.id)


@asset_router.post(
    "/{asset_id}/documents",
    response_model=AssetAttachmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and attach document to asset",
    description="Upload a document or image up to 20 MB to an asset via FileManagementService.",
)
async def upload_asset_document(
    asset_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
    file: UploadFile = File(..., description="Document or image file to upload"),
    category: str = Form("DOCUMENT", description="Attachment category (DOCUMENT, DRAWING, MANUAL)"),
    caption: str | None = Form(None, description="Optional document caption"),
    sort_order: int = Form(0, description="Sort order display index"),
) -> AssetAttachmentOut:
    """Upload and attach a document to an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    data = await file.read()
    return await service.upload_document(
        organization_id=org_id,
        asset_id=asset_id,
        file_name=file.filename or "attachment",
        content_type=file.content_type or "application/octet-stream",
        data=data,
        category=category,
        caption=caption,
        sort_order=sort_order,
        user_id=current_user.id,
    )


@asset_router.post(
    "/{asset_id}/documents/attach-existing",
    response_model=AssetAttachmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Attach existing document to asset",
    description="Link an existing file object to an asset without duplicating binary data.",
)
async def attach_existing_asset_document(
    asset_id: UUID,
    payload: AttachExistingFileRequest,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> AssetAttachmentOut:
    """Link an existing file object to an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    return await service.attach_existing_file(
        organization_id=org_id,
        asset_id=asset_id,
        file_object_id=payload.file_object_id,
        category=payload.category,
        caption=payload.caption,
        sort_order=payload.sort_order,
        user_id=current_user.id,
    )


@asset_router.get(
    "/{asset_id}/documents/{attachment_id}/content",
    summary="Download or stream asset document content",
    description="Stream binary BYTEA content of an attached document.",
)
async def download_asset_document(
    asset_id: UUID,
    attachment_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.read"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> Response:
    """Download or stream binary content of an attached document."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    file_name, content_type, data = await service.get_document_content(
        org_id, asset_id, attachment_id, user_id=current_user.id
    )
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'inline; filename="{file_name}"'},
    )


@asset_router.delete(
    "/{asset_id}/documents/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Detach asset document",
    description="Detach a document association from an asset, purging the underlying file if unreferenced elsewhere.",
)
async def delete_asset_document(
    asset_id: UUID,
    attachment_id: UUID,
    current_user: Annotated[User, Depends(require_permission("assets.update"))],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> None:
    """Detach a document attachment from an asset."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    await service.delete_document(org_id, asset_id, attachment_id, user_id=current_user.id)


# Include both sub-routers into the top-level assets router
router.include_router(category_router)
router.include_router(asset_router)

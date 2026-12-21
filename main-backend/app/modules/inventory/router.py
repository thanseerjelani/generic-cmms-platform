"""FastAPI HTTP router for Parts Inventory (Stages I-1, I-2, I-3 & I-4)."""

from __future__ import annotations

import re
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Header, Query, Response, UploadFile, status

from app.core.exceptions import AuthorizationError, ValidationError
from app.modules.access_control.dependencies import require_permission
from app.modules.identity.models import User
from app.modules.inventory.dependencies import (
    get_inventory_summary_service,
    get_material_category_service,
    get_material_export_import_service,
    get_material_relationship_service,
    get_material_service,
    get_stock_request_service,
    get_stock_service,
    get_uom_service,
    require_any_inventory_permission,
)
from app.modules.inventory.enums import InventoryType, MaterialType, StockStatus
from app.modules.inventory.permissions import (
    INVENTORY_CATEGORIES_MANAGE,
    INVENTORY_MATERIALS_ACTIVATE,
    INVENTORY_MATERIALS_CREATE,
    INVENTORY_MATERIALS_DEACTIVATE,
    INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS,
    INVENTORY_MATERIALS_UPDATE,
    INVENTORY_MATERIALS_VIEW,
    INVENTORY_REQUESTS_CREATE,
    INVENTORY_REQUESTS_REVIEW,
    INVENTORY_STOCK_ADJUST,
    INVENTORY_STOCK_ISSUE,
    INVENTORY_STOCK_RECEIVE,
    INVENTORY_STOCK_RETURN,
    INVENTORY_STOCK_VIEW,
    INVENTORY_TRANSACTIONS_VIEW,
)
from app.modules.inventory.schemas.category import (
    MaterialCategoryCreateRequest,
    MaterialCategoryListResponse,
    MaterialCategoryOut,
    MaterialCategoryUpdateRequest,
)
from app.modules.inventory.schemas.export_import import (
    AvailableInventoryFileOut,
    BulkMaterialCommitResponse,
    BulkMaterialValidationResponse,
    MaterialHistoryListResponse,
)
from app.modules.inventory.schemas.material import (
    MaterialCreateRequest,
    MaterialDetailOut,
    MaterialListResponse,
    MaterialStockOut,
    MaterialUpdateRequest,
)
from app.modules.inventory.schemas.relationships import (
    CompatibleAssetLinkRequest,
    MaterialAttachExistingDocumentRequest,
    MaterialCompatibleAssetListResponse,
    MaterialCompatibleAssetOut,
    MaterialDocumentListResponse,
    MaterialDocumentOut,
    ReplaceCompatibleAssetsRequest,
)
from app.modules.inventory.schemas.stock_request import (
    StockRequestCreate,
    StockRequestListOut,
    StockRequestOut,
    StockRequestReturn,
    StockRequestReview,
)
from app.modules.inventory.schemas.tool_issue import (
    ToolIssueListOut,
    ToolIssueOut,
    ToolIssueReview,
)
from app.modules.inventory.schemas.stock_operations import (
    StockAdjustmentRequest,
    StockIssueRequest,
    StockOperationResponse,
    StockReceiptRequest,
    StockReturnRequest,
)
from app.modules.inventory.schemas.summary import InventorySummaryOut
from app.modules.inventory.schemas.transaction import InventoryTransactionListResponse
from app.modules.inventory.schemas.uom import UnitOfMeasureListResponse
from app.modules.inventory.services.category_service import MaterialCategoryService
from app.modules.inventory.services.export_import_service import MaterialExportImportService
from app.modules.inventory.services.material_service import MaterialService
from app.modules.inventory.services.relationship_service import MaterialRelationshipService
from app.modules.inventory.services.stock_request_service import StockRequestService
from app.modules.inventory.services.stock_service import StockService
from app.modules.inventory.services.summary_service import InventorySummaryService
from app.modules.inventory.services.uom_service import UnitOfMeasureService

router = APIRouter(prefix="/inventory")

category_router = APIRouter(prefix="/categories", tags=["Parts Inventory Categories"])
uom_router = APIRouter(prefix="/uoms", tags=["Parts Inventory Reference Data"])
material_router = APIRouter(prefix="/materials", tags=["Parts Inventory Materials"])
stock_router = APIRouter(tags=["Parts Inventory Stock Operations"])


def _require_organization_id(user: User) -> UUID:
    if user.organization_id is None:
        raise AuthorizationError("User is not associated with an organization.")
    return user.organization_id


def _sanitize_disposition_filename(file_name: str) -> str:
    cleaned = re.sub(r'[\r\n"\\/]+', "_", file_name).strip()
    return cleaned or "document"


# =============================================================================
# Material Categories Endpoints (Stage I-1)
# =============================================================================


@category_router.get(
    "",
    response_model=MaterialCategoryListResponse,
    summary="List material categories",
    description="List organization-scoped material categories with search and pagination.",
)
async def list_material_categories(
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_MATERIALS_VIEW,
                INVENTORY_CATEGORIES_MANAGE,
            )
        ),
    ],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
    search: str | None = Query(
        None,
        description="Search by category name",
    ),
    include_inactive: bool = Query(
        False,
        description="Whether to include deactivated material categories",
    ),
    page: int = Query(1, ge=1, description="Page number (1-indexed)"),
    page_size: int = Query(50, ge=1, le=200, description="Number of items per page"),
) -> MaterialCategoryListResponse:
    """List material categories belonging to the authenticated caller's organization."""
    org_id = _require_organization_id(current_user)
    return await service.list_categories(
        org_id,
        search=search,
        include_inactive=include_inactive,
        page=page,
        page_size=page_size,
    )


@category_router.get(
    "/{category_id}",
    response_model=MaterialCategoryOut,
    summary="Get material category",
    description="Retrieve a single material category within the caller's organization.",
)
async def get_material_category(
    category_id: UUID,
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_MATERIALS_VIEW,
                INVENTORY_CATEGORIES_MANAGE,
            )
        ),
    ],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
) -> MaterialCategoryOut:
    """Retrieve a material category by UUID within organization scope."""
    org_id = _require_organization_id(current_user)
    return await service.get_category(org_id, category_id)


@category_router.post(
    "",
    response_model=MaterialCategoryOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create material category",
    description="Create a new material category within the caller's organization.",
)
async def create_material_category(
    payload: MaterialCategoryCreateRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_CATEGORIES_MANAGE))],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
) -> MaterialCategoryOut:
    """Create a material category."""
    org_id = _require_organization_id(current_user)
    return await service.create_category(org_id, current_user.id, payload)


@category_router.patch(
    "/{category_id}",
    response_model=MaterialCategoryOut,
    summary="Update material category",
    description="Update name or description of a material category.",
)
async def update_material_category(
    category_id: UUID,
    payload: MaterialCategoryUpdateRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_CATEGORIES_MANAGE))],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
) -> MaterialCategoryOut:
    """Update an existing material category within the caller's organization."""
    org_id = _require_organization_id(current_user)
    return await service.update_category(org_id, category_id, current_user.id, payload)


@category_router.post(
    "/{category_id}/activate",
    response_model=MaterialCategoryOut,
    summary="Activate material category",
    description="Activate a deactivated material category (idempotent).",
)
async def activate_material_category(
    category_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_CATEGORIES_MANAGE))],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
) -> MaterialCategoryOut:
    """Activate a material category."""
    org_id = _require_organization_id(current_user)
    return await service.activate_category(org_id, category_id, current_user.id)


@category_router.post(
    "/{category_id}/deactivate",
    response_model=MaterialCategoryOut,
    summary="Deactivate material category",
    description="Deactivate a material category without hard-deleting historical references.",
)
async def deactivate_material_category(
    category_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_CATEGORIES_MANAGE))],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
) -> MaterialCategoryOut:
    """Deactivate a material category."""
    org_id = _require_organization_id(current_user)
    return await service.deactivate_category(org_id, category_id, current_user.id)


@category_router.delete(
    "/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete material category",
    description=(
        "Permanently delete a material category and cascade-delete materials assigned to it."
    ),
    response_class=Response,
)
async def delete_material_category(
    category_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_CATEGORIES_MANAGE))],
    service: Annotated[MaterialCategoryService, Depends(get_material_category_service)],
) -> Response:
    """Hard-delete a material category and its materials."""
    org_id = _require_organization_id(current_user)
    await service.delete_category(org_id, category_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# =============================================================================
# Units of Measure Reference Endpoints (Stage I-1)
# =============================================================================


@uom_router.get(
    "",
    response_model=UnitOfMeasureListResponse,
    summary="List units of measure",
    description="List controlled baseline Units of Measure for Materials.",
)
async def list_units_of_measure(
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_MATERIALS_VIEW,
                INVENTORY_CATEGORIES_MANAGE,
            )
        ),
    ],
    service: Annotated[UnitOfMeasureService, Depends(get_uom_service)],
    search: str | None = Query(None, description="Search by UOM code or display name"),
    include_inactive: bool = Query(False, description="Whether to include inactive UOMs"),
) -> UnitOfMeasureListResponse:
    """List controlled Units of Measure."""
    _require_organization_id(current_user)
    return await service.list_uoms(search=search, include_inactive=include_inactive)


# =============================================================================
# Material Master & Global Stock Read Endpoints (Stage I-2)
# =============================================================================


@material_router.get(
    "",
    response_model=MaterialListResponse,
    summary="List materials",
    description="List organization-scoped materials with search, filtering, and pagination.",
)
async def list_materials(
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialService, Depends(get_material_service)],
    search: str | None = Query(
        None,
        description="Search by Material Code or Material Name",
    ),
    category_id: UUID | None = Query(None, description="Filter by Material Category UUID"),
    material_type: MaterialType | None = Query(None, description="Filter by Material Type"),
    inventory_type: InventoryType | None = Query(None, description="Filter by Inventory Type"),
    is_active: bool | None = Query(None, description="Filter by active status"),
    is_critical: bool | None = Query(None, description="Filter by critical flag"),
    is_hazardous: bool | None = Query(None, description="Filter by hazardous flag"),
    stock_status: StockStatus | None = Query(
        None,
        description="Filter by derived stock status",
    ),
    page: int = Query(1, ge=1, description="Page number (1-indexed)"),
    page_size: int = Query(25, ge=1, le=200, description="Number of items per page"),
) -> MaterialListResponse:
    """List materials in the caller's organization."""
    org_id = _require_organization_id(current_user)
    return await service.list_materials(
        org_id,
        search=search,
        category_id=category_id,
        material_type=material_type,
        inventory_type=inventory_type,
        is_active=is_active,
        is_critical=is_critical,
        is_hazardous=is_hazardous,
        stock_status=stock_status,
        page=page,
        page_size=page_size,
    )


@material_router.post(
    "",
    response_model=MaterialDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create material",
    description=(
        "Atomically create a Material with auto-generated Material Code, "
        "single global Stock Balance, optional Stock Policy, and opening RECEIPT "
        "transaction when opening stock > 0."
    ),
)
async def create_material(
    payload: MaterialCreateRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_CREATE))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> MaterialDetailOut:
    """Create a material and its global stock balance atomically."""
    org_id = _require_organization_id(current_user)
    return await service.create_material(org_id, current_user.id, payload)


@material_router.get(
    "/export",
    summary="Export materials as CSV",
    description="Export organization-scoped materials matching active filters as CSV.",
)
async def export_materials_csv(
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialExportImportService, Depends(get_material_export_import_service)],
    search: str | None = Query(None, description="Search by Material Code or Material Name"),
    category_id: UUID | None = Query(None, description="Filter by Material Category UUID"),
    material_type: MaterialType | None = Query(None, description="Filter by Material Type"),
    inventory_type: InventoryType | None = Query(None, description="Filter by Inventory Type"),
    is_active: bool | None = Query(None, description="Filter by active status"),
    is_critical: bool | None = Query(None, description="Filter by critical flag"),
    is_hazardous: bool | None = Query(None, description="Filter by hazardous flag"),
    stock_status: StockStatus | None = Query(None, description="Filter by derived stock status"),
) -> Response:
    """Export filtered materials as a bounded CSV download."""
    org_id = _require_organization_id(current_user)
    csv_body = await service.export_materials_csv(
        org_id,
        search=search,
        category_id=category_id,
        material_type=material_type,
        inventory_type=inventory_type,
        is_active=is_active,
        is_critical=is_critical,
        is_hazardous=is_hazardous,
        stock_status=stock_status,
    )
    return Response(
        content=csv_body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="parts-inventory-export.csv"'},
    )


@material_router.get(
    "/import/template",
    summary="Download bulk Material upload CSV template",
    description="Download canonical CSV template for all-or-nothing bulk Material upload.",
)
async def download_material_import_template(
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_MATERIALS_CREATE,
                INVENTORY_MATERIALS_VIEW,
            )
        ),
    ],
    service: Annotated[MaterialExportImportService, Depends(get_material_export_import_service)],
    include_sample: bool = Query(True, description="Include an illustrative sample row"),
) -> Response:
    """Download standard CSV template for bulk Material upload."""
    _require_organization_id(current_user)
    csv_body = service.build_import_template_csv(include_sample=include_sample)
    filename = (
        "material-bulk-template-sample.csv" if include_sample else "material-bulk-template.csv"
    )
    return Response(
        content=csv_body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@material_router.post(
    "/import/validate",
    response_model=BulkMaterialValidationResponse,
    summary="Validate bulk Material upload (dry-run)",
    description="Dry-run validate a CSV or Excel file of Materials without writing any database records.",
)
async def validate_material_import_csv(
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_CREATE))],
    service: Annotated[MaterialExportImportService, Depends(get_material_export_import_service)],
    file: UploadFile = File(..., description="CSV or XLSX file of Materials (max 5 MB, 500 rows)"),
) -> BulkMaterialValidationResponse:
    """Validate uploaded Material CSV/XLSX and report row-level diagnostics."""
    org_id = _require_organization_id(current_user)
    data = await file.read()
    return await service.validate_bulk_csv(
        org_id,
        file_name=file.filename or "materials.csv",
        data=data,
    )


@material_router.post(
    "/import/commit",
    response_model=BulkMaterialCommitResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Commit bulk Material upload (all-or-nothing)",
    description=(
        "Atomically create all validated Materials from CSV or Excel. Rejects the entire file with 422 "
        "if any row fails validation."
    ),
)
async def commit_material_import_csv(
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_CREATE))],
    service: Annotated[MaterialExportImportService, Depends(get_material_export_import_service)],
    file: UploadFile = File(..., description="Validated CSV or XLSX file of Materials"),
) -> BulkMaterialCommitResponse:
    """Atomically import all validated rows from CSV or Excel (all-or-nothing)."""
    org_id = _require_organization_id(current_user)
    data = await file.read()
    return await service.commit_bulk_csv(
        org_id,
        current_user.id,
        file_name=file.filename or "materials.csv",
        data=data,
    )


@material_router.get(
    "/{material_id}",
    response_model=MaterialDetailOut,
    summary="Get material detail",
    description="Return Material Master details including global stock balance and stock policy.",
)
async def get_material(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> MaterialDetailOut:
    """Retrieve a single material by UUID within organization scope."""
    org_id = _require_organization_id(current_user)
    return await service.get_material(org_id, material_id)


@material_router.patch(
    "/{material_id}",
    response_model=MaterialDetailOut,
    summary="Update material",
    description=(
        "Update descriptive, technical, classification, and stock-policy fields of a Material. "
        "Material Code is immutable and on-hand stock cannot be edited directly."
    ),
)
async def update_material(
    material_id: UUID,
    payload: MaterialUpdateRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_UPDATE))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> MaterialDetailOut:
    """Update a material within organization scope."""
    org_id = _require_organization_id(current_user)
    return await service.update_material(org_id, material_id, current_user.id, payload)


@material_router.post(
    "/{material_id}/activate",
    response_model=MaterialDetailOut,
    summary="Activate material",
    description="Activate a deactivated material (idempotent).",
)
async def activate_material(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_ACTIVATE))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> MaterialDetailOut:
    """Activate a material within organization scope."""
    org_id = _require_organization_id(current_user)
    return await service.activate_material(org_id, material_id, current_user.id)


@material_router.post(
    "/{material_id}/deactivate",
    response_model=MaterialDetailOut,
    summary="Deactivate material",
    description="Deactivate a material without hard-deleting (idempotent).",
)
async def deactivate_material(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_DEACTIVATE))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> MaterialDetailOut:
    """Deactivate a material within organization scope."""
    org_id = _require_organization_id(current_user)
    return await service.deactivate_material(org_id, material_id, current_user.id)


@material_router.delete(
    "/{material_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete material",
    description="Permanently delete a material and cascade related stock, request, and issue rows.",
    response_class=Response,
)
async def delete_material(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_UPDATE))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> Response:
    """Hard-delete a material within organization scope."""
    org_id = _require_organization_id(current_user)
    await service.delete_material(org_id, material_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@material_router.get(
    "/{material_id}/stock",
    response_model=MaterialStockOut,
    summary="Get material global stock",
    description="Return the single global stock balance and configured stock thresholds.",
)
async def get_material_stock(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_STOCK_VIEW))],
    service: Annotated[MaterialService, Depends(get_material_service)],
) -> MaterialStockOut:
    """Retrieve global stock balance and policy for a material."""
    org_id = _require_organization_id(current_user)
    return await service.get_material_stock(org_id, material_id)


@material_router.get(
    "/{material_id}/transactions",
    response_model=InventoryTransactionListResponse,
    summary="List material inventory transactions",
    description="Return paginated immutable transaction history for a Material.",
)
async def list_material_transactions(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_TRANSACTIONS_VIEW))],
    service: Annotated[MaterialService, Depends(get_material_service)],
    page: int = Query(1, ge=1, description="Page number (1-indexed)"),
    page_size: int = Query(25, ge=1, le=200, description="Number of items per page"),
) -> InventoryTransactionListResponse:
    """List immutable inventory transactions for a material."""
    org_id = _require_organization_id(current_user)
    return await service.list_material_transactions(
        org_id,
        material_id,
        page=page,
        page_size=page_size,
    )


# =============================================================================
# Material Compatible Assets Endpoints (Stage I-4)
# =============================================================================


@material_router.get(
    "/{material_id}/compatible-assets",
    response_model=MaterialCompatibleAssetListResponse,
    summary="List material compatible assets",
    description="Return all compatible plant Assets linked to a Material.",
)
async def list_compatible_assets(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> MaterialCompatibleAssetListResponse:
    """List compatible Assets linked to a Material."""
    org_id = _require_organization_id(current_user)
    return await service.list_compatible_assets(org_id, material_id)


@material_router.post(
    "/{material_id}/compatible-assets",
    response_model=MaterialCompatibleAssetOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add compatible asset to material",
    description=(
        "Link an active, organization-scoped Asset as compatible with a Material. "
        "Rejects archived, inactive, decommissioned, cross-org, or duplicate links."
    ),
)
async def add_compatible_asset(
    material_id: UUID,
    payload: CompatibleAssetLinkRequest,
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> MaterialCompatibleAssetOut:
    """Link a compatible Asset to a Material."""
    org_id = _require_organization_id(current_user)
    return await service.add_compatible_asset(org_id, material_id, current_user.id, payload)


@material_router.put(
    "/{material_id}/compatible-assets",
    response_model=MaterialCompatibleAssetListResponse,
    summary="Replace material compatible assets",
    description=(
        "Atomically replace the full set of compatible Assets linked to a Material. "
        "Validates organization scope and eligibility for all newly added Assets."
    ),
)
async def replace_compatible_assets(
    material_id: UUID,
    payload: ReplaceCompatibleAssetsRequest,
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> MaterialCompatibleAssetListResponse:
    """Atomically replace compatible Assets for a Material."""
    org_id = _require_organization_id(current_user)
    return await service.replace_compatible_assets(org_id, material_id, current_user.id, payload)


@material_router.delete(
    "/{material_id}/compatible-assets/{asset_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove compatible asset from material",
    description="Remove a compatible Asset link from a Material.",
)
async def remove_compatible_asset(
    material_id: UUID,
    asset_id: UUID,
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> None:
    """Remove a compatible Asset link from a Material."""
    org_id = _require_organization_id(current_user)
    await service.remove_compatible_asset(org_id, material_id, asset_id, current_user.id)


# =============================================================================
# Material Documents Endpoints (Stage I-4)
# =============================================================================


@material_router.get(
    "/{material_id}/documents",
    response_model=MaterialDocumentListResponse,
    summary="List material documents",
    description="List shared file documents attached to a Material.",
)
async def list_material_documents(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> MaterialDocumentListResponse:
    """List attached documents for a Material."""
    org_id = _require_organization_id(current_user)
    return await service.list_documents(org_id, material_id)


@material_router.post(
    "/{material_id}/documents",
    response_model=MaterialDocumentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and attach document to material",
    description=(
        "Upload a validated document or image (up to 20 MB) via the shared "
        "FileManagementService and attach it to a Material."
    ),
)
async def upload_material_document(
    material_id: UUID,
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
    file: UploadFile = File(..., description="Document or image file to upload"),
    document_type: str = Form("DOCUMENT", description="Document classification/type"),
    caption: str | None = Form(None, description="Optional document caption"),
    sort_order: int = Form(0, ge=0, description="Display sort order"),
) -> MaterialDocumentOut:
    """Upload and attach a new document to a Material."""
    org_id = _require_organization_id(current_user)
    data = await file.read()
    return await service.upload_document(
        organization_id=org_id,
        material_id=material_id,
        actor_user_id=current_user.id,
        file_name=file.filename or "document",
        content_type=file.content_type or "application/octet-stream",
        data=data,
        document_type=document_type,
        caption=caption,
        sort_order=sort_order,
    )


@material_router.post(
    "/{material_id}/documents/attach-existing",
    response_model=MaterialDocumentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Attach existing file object to material",
    description="Link an existing org-scoped core.file_objects record to a Material.",
)
async def attach_existing_material_document(
    material_id: UUID,
    payload: MaterialAttachExistingDocumentRequest,
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> MaterialDocumentOut:
    """Attach an existing org-scoped file object to a Material."""
    org_id = _require_organization_id(current_user)
    return await service.attach_existing_document(
        org_id, material_id, current_user.id, payload
    )


@material_router.get(
    "/{material_id}/documents/{document_id}/content",
    summary="Download or preview material document content",
    description="Protected binary download/preview of an attached Material document.",
)
async def download_material_document(
    material_id: UUID,
    document_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
    download: bool = Query(
        False,
        description="When true, forces Content-Disposition: attachment instead of inline preview.",
    ),
) -> Response:
    """Stream attached Material document binary content with auth and org checks."""
    org_id = _require_organization_id(current_user)
    file_name, content_type, data = await service.get_document_content(
        org_id, material_id, document_id
    )
    safe_name = _sanitize_disposition_filename(file_name)
    disposition = "attachment" if download else "inline"
    return Response(
        content=data,
        media_type=content_type,
        headers={
            "Content-Disposition": f'{disposition}; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@material_router.delete(
    "/{material_id}/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Detach document from material",
    description=(
        "Detach a document link from a Material. The underlying shared core.file_objects "
        "record is purged ONLY if no other Material, Asset, or Location still references it."
    ),
)
async def detach_material_document(
    material_id: UUID,
    document_id: UUID,
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialRelationshipService, Depends(get_material_relationship_service)],
) -> None:
    """Detach a document from a Material with shared file reference protection."""
    org_id = _require_organization_id(current_user)
    await service.detach_document(org_id, material_id, document_id, current_user.id)


# =============================================================================
# Global Stock Operation Endpoints (Stage I-3)
# =============================================================================


@stock_router.post(
    "/receipts",
    response_model=StockOperationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Receive material stock",
    description="Atomically increase global on-hand stock and append an immutable RECEIPT entry.",
)
async def receive_stock(
    payload: StockReceiptRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_STOCK_RECEIVE))],
    service: Annotated[StockService, Depends(get_stock_service)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> StockOperationResponse:
    """Receive stock for a material."""
    org_id = _require_organization_id(current_user)
    return await service.receive_stock(
        org_id,
        current_user.id,
        payload,
        header_idempotency_key=idempotency_key,
    )


@stock_router.post(
    "/issues",
    response_model=StockOperationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Issue material stock",
    description=(
        "Atomically decrease global on-hand stock and append an immutable ISSUE entry. "
        "Rejects any issue that would produce negative stock."
    ),
)
async def issue_stock(
    payload: StockIssueRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_STOCK_ISSUE))],
    service: Annotated[StockService, Depends(get_stock_service)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> StockOperationResponse:
    """Issue stock for a material."""
    org_id = _require_organization_id(current_user)
    return await service.issue_stock(
        org_id,
        current_user.id,
        payload,
        header_idempotency_key=idempotency_key,
    )


@stock_router.post(
    "/returns",
    response_model=StockOperationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Return material stock",
    description=(
        "Atomically increase global on-hand stock and append an immutable RETURN entry. "
        "Requires a reason or operational reference."
    ),
)
async def return_stock(
    payload: StockReturnRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_STOCK_RETURN))],
    service: Annotated[StockService, Depends(get_stock_service)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> StockOperationResponse:
    """Return stock for a material."""
    org_id = _require_organization_id(current_user)
    return await service.return_stock(
        org_id,
        current_user.id,
        payload,
        header_idempotency_key=idempotency_key,
    )


@stock_router.post(
    "/adjustments",
    response_model=StockOperationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Adjust material stock",
    description=(
        "Perform a controlled global stock increase or decrease with explicit direction "
        "and mandatory reason. Rejects negative final stock."
    ),
)
async def adjust_stock(
    payload: StockAdjustmentRequest,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_STOCK_ADJUST))],
    service: Annotated[StockService, Depends(get_stock_service)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> StockOperationResponse:
    """Adjust stock for a material."""
    org_id = _require_organization_id(current_user)
    return await service.adjust_stock(
        org_id,
        current_user.id,
        payload,
        header_idempotency_key=idempotency_key,
    )


@material_router.get(
    "/{material_id}/history",
    response_model=MaterialHistoryListResponse,
    summary="List material audit history",
    description="Return paginated audit log events recorded for a Material.",
)
async def list_material_history(
    material_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_MATERIALS_VIEW))],
    service: Annotated[MaterialExportImportService, Depends(get_material_export_import_service)],
    page: int = Query(1, ge=1, description="Page number (1-indexed)"),
    page_size: int = Query(25, ge=1, le=200, description="Number of items per page"),
) -> MaterialHistoryListResponse:
    """List audit history entries for a Material."""
    org_id = _require_organization_id(current_user)
    return await service.list_material_history(
        org_id, material_id, page=page, page_size=page_size
    )


@router.get(
    "/documents/available",
    response_model=list[AvailableInventoryFileOut],
    tags=["Parts Inventory Materials"],
    summary="List available organization files",
    description="List existing organization-scoped files available to attach to Materials.",
)
async def list_available_inventory_files(
    current_user: Annotated[
        User, Depends(require_permission(INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS))
    ],
    service: Annotated[MaterialExportImportService, Depends(get_material_export_import_service)],
    search: str | None = Query(None, description="Search files by filename"),
) -> list[AvailableInventoryFileOut]:
    """List existing organization-scoped files available for attachment."""
    org_id = _require_organization_id(current_user)
    return await service.list_available_files(org_id, search=search)


# =============================================================================
# Inventory Summary Endpoint (Stage I-5)
# =============================================================================


@router.get(
    "/summary",
    response_model=InventorySummaryOut,
    tags=["Parts Inventory Summary"],
    summary="Get parts inventory summary",
    description=(
        "Return live organization-scoped Material, Category, and derived "
        "Stock Status counts for Parts Inventory."
    ),
)
async def get_inventory_summary(
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_MATERIALS_VIEW,
                INVENTORY_STOCK_VIEW,
            )
        ),
    ],
    service: Annotated[InventorySummaryService, Depends(get_inventory_summary_service)],
) -> InventorySummaryOut:
    """Return lightweight live summary metrics for the caller's organization."""
    org_id = _require_organization_id(current_user)
    return await service.get_summary(org_id)


# =============================================================================
# Technician Stock Request Endpoints
# =============================================================================

request_router = APIRouter(prefix="/requests", tags=["Parts Inventory Requests"])


@request_router.get(
    "",
    response_model=StockRequestListOut,
    summary="List inventory requests",
    description=(
        "Technicians see their own requests. Reviewers see organization requests, "
        "optionally filtered by status."
    ),
)
async def list_stock_requests(
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_REQUESTS_CREATE,
                INVENTORY_REQUESTS_REVIEW,
            )
        ),
    ],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
    status_filter: str | None = Query(None, alias="status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
) -> StockRequestListOut:
    """List stock requests visible to the caller."""
    return await service.list_requests(
        current_user,
        status=status_filter,
        page=page,
        page_size=page_size,
    )


@request_router.post(
    "",
    response_model=StockRequestOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create inventory request",
    description="Technician requests stock. Quantity is deducted only after admin approval.",
)
async def create_stock_request(
    payload: StockRequestCreate,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_CREATE))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> StockRequestOut:
    """Create a pending inventory request."""
    return await service.create_request(current_user, payload)


@request_router.post(
    "/{request_id}/approve",
    response_model=StockRequestOut,
    summary="Approve inventory request",
    description="Approve a pending request and issue the requested quantity from stock.",
)
async def approve_stock_request(
    request_id: UUID,
    payload: StockRequestReview,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_REVIEW))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> StockRequestOut:
    """Approve a request and deduct on-hand quantity."""
    return await service.approve_request(current_user, request_id, payload)


@request_router.post(
    "/{request_id}/reject",
    response_model=StockRequestOut,
    summary="Reject inventory request",
    description="Reject a pending request without changing on-hand quantity.",
)
async def reject_stock_request(
    request_id: UUID,
    payload: StockRequestReview,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_REVIEW))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> StockRequestOut:
    """Reject a pending inventory request."""
    return await service.reject_request(current_user, request_id, payload)


@request_router.post(
    "/{request_id}/return",
    response_model=StockRequestOut,
    summary="Return accepted inventory request",
    description="Technician submits a tool return. Stock is restored only after admin collection.",
)
async def return_stock_request(
    request_id: UUID,
    payload: StockRequestReturn,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_CREATE))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> StockRequestOut:
    """Record a technician return without restoring stock yet."""
    return await service.return_request(current_user, request_id, payload)


@request_router.post(
    "/{request_id}/collect",
    response_model=StockRequestOut,
    summary="Collect a returned inventory request",
    description="Admin collects a technician return and restores the returned quantity to stock.",
)
async def collect_stock_request(
    request_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_REVIEW))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> StockRequestOut:
    """Collect a pending return and restore on-hand quantity."""
    return await service.collect_request(current_user, request_id)


@request_router.post(
    "/{request_id}/issues",
    response_model=ToolIssueOut,
    status_code=status.HTTP_201_CREATED,
    summary="Report a tool issue",
    description=(
        "Technician reports a defect against remaining accepted quantity. "
        "Optional image/video files are stored as BYTEA blobs via FileManagementService."
    ),
)
async def report_tool_issue(
    request_id: UUID,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_CREATE))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
    quantity: Annotated[str, Form(...)],
    category: Annotated[str, Form(...)],
    custom_category: Annotated[str | None, Form()] = None,
    description: Annotated[str | None, Form()] = None,
    files: Annotated[list[UploadFile] | None, File()] = None,
) -> ToolIssueOut:
    """Create a pending tool issue with optional image/video attachments."""
    from decimal import Decimal, InvalidOperation

    try:
        qty = Decimal(str(quantity).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValidationError("Issue quantity must be a valid number.") from exc

    upload_files = files or []
    parsed_files: list[tuple[str, str, bytes]] = []
    for upload in upload_files:
        data = await upload.read()
        parsed_files.append(
            (
                upload.filename or "attachment",
                upload.content_type or "application/octet-stream",
                data,
            )
        )
    return await service.report_issue(
        current_user,
        request_id,
        quantity=qty,
        category=category,
        custom_category=custom_category,
        description=description,
        files=parsed_files,
    )


tool_issue_router = APIRouter(prefix="/tool-issues", tags=["Parts Inventory Tool Issues"])


@tool_issue_router.get(
    "",
    response_model=ToolIssueListOut,
    summary="List tool issues",
    description="List tool defect reports for the caller's organization.",
)
async def list_tool_issues(
    current_user: Annotated[
        User,
        Depends(
            require_any_inventory_permission(
                INVENTORY_REQUESTS_CREATE,
                INVENTORY_REQUESTS_REVIEW,
            )
        ),
    ],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
    status_filter: str | None = Query(None, alias="status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
) -> ToolIssueListOut:
    """List tool issues visible to the caller."""
    return await service.list_tool_issues(
        current_user,
        status=status_filter,
        page=page,
        page_size=page_size,
    )


@tool_issue_router.post(
    "/{issue_id}/accept",
    response_model=ToolIssueOut,
    summary="Accept a tool issue",
    description=(
        "Admin accepts a defect report. Quantity is written off and is not restored to stock "
        "(already deducted when the request was approved)."
    ),
)
async def accept_tool_issue(
    issue_id: UUID,
    payload: ToolIssueReview,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_REVIEW))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> ToolIssueOut:
    """Accept a pending tool issue and write off the defect quantity."""
    return await service.accept_tool_issue(current_user, issue_id, payload)


@tool_issue_router.post(
    "/{issue_id}/reject",
    response_model=ToolIssueOut,
    summary="Reject a tool issue",
    description="Admin rejects a pending tool issue and releases the reserved quantity.",
)
async def reject_tool_issue(
    issue_id: UUID,
    payload: ToolIssueReview,
    current_user: Annotated[User, Depends(require_permission(INVENTORY_REQUESTS_REVIEW))],
    service: Annotated[StockRequestService, Depends(get_stock_request_service)],
) -> ToolIssueOut:
    """Reject a pending tool issue."""
    return await service.reject_tool_issue(current_user, issue_id, payload)


router.include_router(category_router)
router.include_router(uom_router)
router.include_router(material_router)
router.include_router(stock_router)
router.include_router(request_router)
router.include_router(tool_issue_router)

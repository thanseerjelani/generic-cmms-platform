"""FastAPI HTTP router for the Vendors module."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, status

from app.database.session import DbSession
from app.modules.access_control.dependencies import require_permission
from app.modules.identity.models import User
from app.modules.vendors.schemas import (
    VendorBulkCreateRequest,
    VendorBulkImportResponse,
    VendorCreateRequest,
    VendorOut,
    VendorUpdateRequest,
)
from app.modules.vendors.services import VendorService

router = APIRouter(prefix="/vendors", tags=["vendors"])


@router.get(
    "",
    response_model=list[VendorOut],
    summary="List vendors",
    description="List organization vendors with optional search and active filter.",
)
async def list_vendors(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.read"))],
    search: str | None = Query(None),
    is_active: bool | None = Query(None),
) -> list[VendorOut]:
    service = VendorService(db)
    return await service.list_vendors(current_user, search=search, is_active=is_active)


@router.post(
    "",
    response_model=VendorOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a vendor",
)
async def create_vendor(
    payload: VendorCreateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.create"))],
) -> VendorOut:
    service = VendorService(db)
    vendor = await service.create_vendor(current_user, payload)
    await db.commit()
    return vendor


@router.get(
    "/import/template",
    summary="Download bulk vendor CSV template",
)
async def download_vendor_import_template(
    current_user: Annotated[User, Depends(require_permission("vendors.create"))],
) -> Response:
    _ = current_user
    csv_bytes = VendorService.build_import_template_csv()
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="vendor_import_template.csv"'},
    )


@router.post(
    "/bulk",
    response_model=VendorBulkImportResponse,
    summary="Bulk create vendors from validated rows",
)
async def bulk_create_vendors(
    payload: VendorBulkCreateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.create"))],
) -> VendorBulkImportResponse:
    service = VendorService(db)
    result = await service.bulk_create_vendors(current_user, payload)
    await db.commit()
    return result


@router.post(
    "/bulk-upload",
    response_model=VendorBulkImportResponse,
    summary="Bulk upload vendors via CSV or XLSX",
)
async def bulk_upload_vendors(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.create"))],
    file: UploadFile = File(..., description="CSV or XLSX file of vendors"),
) -> VendorBulkImportResponse:
    service = VendorService(db)
    content = await file.read()
    result = await service.bulk_upload_file(
        current_user,
        raw_bytes=content,
        filename=file.filename or "vendors.csv",
    )
    await db.commit()
    return result


@router.get(
    "/{vendor_id}",
    response_model=VendorOut,
    summary="Get vendor by ID",
)
async def get_vendor(
    vendor_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.read"))],
) -> VendorOut:
    service = VendorService(db)
    return await service.get_vendor(current_user, vendor_id)


@router.patch(
    "/{vendor_id}",
    response_model=VendorOut,
    summary="Update vendor",
)
async def update_vendor(
    vendor_id: UUID,
    payload: VendorUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.update"))],
) -> VendorOut:
    service = VendorService(db)
    updated = await service.update_vendor(current_user, vendor_id, payload)
    await db.commit()
    return updated


@router.delete(
    "/{vendor_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete vendor",
)
async def delete_vendor(
    vendor_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("vendors.delete"))],
) -> None:
    service = VendorService(db)
    await service.delete_vendor(current_user, vendor_id)
    await db.commit()

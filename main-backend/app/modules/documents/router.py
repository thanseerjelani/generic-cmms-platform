"""FastAPI HTTP router for Document Management."""

from __future__ import annotations

import json
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import Response

from app.core.exceptions import ValidationError
from app.database.session import DbSession
from app.modules.access_control.dependencies import require_active_user, require_permission
from app.modules.documents.schemas import (
    DocumentCreate,
    DocumentListOut,
    DocumentOut,
    DocumentSummaryOut,
    DocumentUpdate,
)
from app.modules.documents.service import DocumentService, derive_default_title
from app.modules.identity.models import User

router = APIRouter(tags=["documents"])


def _parse_tags(raw_tags: str | None) -> list[str] | None:
    if not raw_tags:
        return None
    tags_list = [tag.strip() for tag in raw_tags.split(",") if tag.strip()]
    return tags_list or None


def _parse_uuid_list(raw_ids: str | None, field_name: str) -> list[UUID] | None:
    if not raw_ids or not raw_ids.strip():
        return None
    raw = raw_ids.strip()
    items: list[str]
    if raw.startswith("["):
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ValidationError(f"Invalid JSON list for {field_name}.") from exc
        if not isinstance(parsed, list):
            raise ValidationError(f"{field_name} must be a list of UUIDs.")
        items = [str(item).strip() for item in parsed if str(item).strip()]
    else:
        items = [item.strip() for item in raw.split(",") if item.strip()]

    uuids: list[UUID] = []
    for item in items:
        try:
            uuids.append(UUID(item))
        except ValueError as exc:
            raise ValidationError(f"Invalid UUID '{item}' in {field_name}.") from exc
    return uuids or None


def _parse_optional_uuid(raw_id: str | None, field_name: str) -> UUID | None:
    if not raw_id or not raw_id.strip():
        return None
    try:
        return UUID(raw_id.strip())
    except ValueError as exc:
        raise ValidationError(f"Invalid UUID for {field_name}.") from exc


def _parse_titles_json(raw_titles: str | None, expected_count: int) -> list[str]:
    if not raw_titles or not raw_titles.strip():
        return []
    try:
        parsed = json.loads(raw_titles)
    except json.JSONDecodeError as exc:
        raise ValidationError("Invalid JSON array for titles.") from exc
    if not isinstance(parsed, list):
        raise ValidationError("titles must be a JSON array of strings.")
    if len(parsed) != expected_count:
        raise ValidationError(
            f"titles array length ({len(parsed)}) must match uploaded file count "
            f"({expected_count})."
        )
    return [str(item) for item in parsed]


@router.post(
    "/documents",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a new document",
    description="Upload a single file and create a document record with metadata and relations.",
)
async def upload_document(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.create"))],
    file: UploadFile = File(..., description="File to upload"),
    title: str = Form(..., description="Document title"),
    description: str | None = Form(None, description="Document description"),
    category: str = Form("GENERAL", description="Document category"),
    tags: str | None = Form(None, description="Comma-separated tags"),
    related_asset_ids: str | None = Form(
        None,
        description="Comma-separated or JSON array of related asset UUIDs",
    ),
    assigned_user_id: str | None = Form(None, description="Assigned team member UUID"),
    vendor_id: str | None = Form(None, description="Related vendor UUID"),
) -> DocumentOut:
    """Upload a new document with file content stored as BLOB."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    file_data = await file.read()
    metadata = DocumentCreate(
        title=title,
        description=description,
        category=category,
        tags=_parse_tags(tags),
        related_asset_ids=_parse_uuid_list(related_asset_ids, "related_asset_ids"),
        assigned_user_id=_parse_optional_uuid(assigned_user_id, "assigned_user_id"),
        vendor_id=_parse_optional_uuid(vendor_id, "vendor_id"),
    )

    service = DocumentService(db)
    document = await service.upload_document(
        organization_id=org_id,
        user_id=current_user.id,
        file_name=file.filename or "unknown",
        content_type=file.content_type or "application/octet-stream",
        file_data=file_data,
        metadata=metadata,
    )

    await db.commit()
    return service.to_document_out(document)


@router.post(
    "/documents/bulk",
    response_model=list[DocumentOut],
    status_code=status.HTTP_201_CREATED,
    summary="Upload multiple documents at once",
    description="Upload one or more files in a single request sharing metadata and relations.",
)
async def upload_documents_bulk(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.create"))],
    files: list[UploadFile] = File(..., description="One or more files to upload"),
    titles: str | None = Form(
        None,
        description="Optional JSON array of titles aligned 1:1 with uploaded files",
    ),
    description: str | None = Form(None, description="Shared document description"),
    category: str = Form("GENERAL", description="Document category"),
    tags: str | None = Form(None, description="Comma-separated tags"),
    related_asset_ids: str | None = Form(
        None,
        description="Comma-separated or JSON array of related asset UUIDs",
    ),
    assigned_user_id: str | None = Form(None, description="Assigned team member UUID"),
    vendor_id: str | None = Form(None, description="Related vendor UUID"),
) -> list[DocumentOut]:
    """Upload multiple documents atomically in a single request."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    if not files:
        raise ValidationError("At least one file must be uploaded.")

    parsed_titles = _parse_titles_json(titles, len(files))

    files_payload: list[tuple[str, str, bytes, str]] = []
    for idx, upload in enumerate(files):
        file_name = upload.filename or f"document_{idx + 1}"
        file_data = await upload.read()
        content_type = upload.content_type or "application/octet-stream"
        title = parsed_titles[idx] if idx < len(parsed_titles) else derive_default_title(file_name)
        files_payload.append((file_name, content_type, file_data, title))

    service = DocumentService(db)
    documents = await service.upload_documents_bulk(
        organization_id=org_id,
        user_id=current_user.id,
        files_payload=files_payload,
        description=description,
        category=category,
        tags=_parse_tags(tags),
        related_asset_ids=_parse_uuid_list(related_asset_ids, "related_asset_ids"),
        assigned_user_id=_parse_optional_uuid(assigned_user_id, "assigned_user_id"),
        vendor_id=_parse_optional_uuid(vendor_id, "vendor_id"),
    )

    await db.commit()
    return [service.to_document_out(doc) for doc in documents]


@router.get(
    "/documents/summary",
    response_model=DocumentSummaryOut,
    summary="Get document summary metrics",
    description="Retrieve aggregated KPI counts and storage usage for organization documents.",
)
async def get_documents_summary(
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> DocumentSummaryOut:
    """Return database-aggregated KPI counts for the Documents module."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    assigned_only = await service.assigned_only_user_id(current_user)
    return await service.get_summary(org_id, assigned_only_user_id=assigned_only)


@router.get(
    "/documents",
    response_model=DocumentListOut,
    summary="List documents",
    description="List organization documents with search, type, relation, and scope filters.",
)
async def list_documents(
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
    search: str | None = Query(None, description="Search by title, filename, description, or tags"),
    category: str | None = Query(None, description="Filter by category"),
    document_type: str | None = Query(None, description="Filter by detected document type"),
    asset_id: UUID | None = Query(None, description="Filter by related asset UUID"),
    assigned_user_id: UUID | None = Query(None, description="Filter by assigned team member UUID"),
    scope: Literal["asset", "team", "vendor"] | None = Query(
        None,
        description="Filter by relation scope (asset, team, vendor)",
    ),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
) -> DocumentListOut:
    """List documents for the user's organization."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    assigned_only = await service.assigned_only_user_id(current_user)
    documents, total = await service.list_documents(
        organization_id=org_id,
        category=category,
        search=search,
        document_type=document_type,
        asset_id=asset_id,
        assigned_user_id=assigned_only if assigned_only is not None else assigned_user_id,
        scope=scope,
        page=page,
        page_size=page_size,
    )

    items = [service.to_document_out(doc) for doc in documents]
    return DocumentListOut(items=items, total=total, page=page, page_size=page_size)


@router.get(
    "/documents/{document_id}",
    response_model=DocumentOut,
    summary="Get document details",
    description="Get document metadata and relations by ID.",
)
async def get_document(
    document_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> DocumentOut:
    """Get a document by ID."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    assigned_only = await service.assigned_only_user_id(current_user)
    document = await service.get_document(
        document_id, org_id, assigned_only_user_id=assigned_only
    )
    return service.to_document_out(document)


@router.get(
    "/documents/{document_id}/download",
    summary="Download document file",
    description="Download the actual file content of a document.",
)
async def download_document(
    document_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> Response:
    """Download document file content."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    assigned_only = await service.assigned_only_user_id(current_user)
    document = await service.get_document_for_download(
        document_id, org_id, assigned_only_user_id=assigned_only
    )

    file_data = document.file_object.content.binary_data
    content_type = document.file_object.content_type
    file_name = document.file_object.file_name

    return Response(
        content=file_data,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{file_name}"'},
    )


@router.patch(
    "/documents/{document_id}",
    response_model=DocumentOut,
    summary="Update document metadata",
    description=(
        "Update document title, description, category, tags, related assets, or assigned member."
    ),
)
async def update_document(
    document_id: UUID,
    metadata: DocumentUpdate,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.update"))],
) -> DocumentOut:
    """Update document metadata."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    document = await service.update_document(document_id, org_id, metadata)

    await db.commit()
    return service.to_document_out(document)


@router.delete(
    "/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete document",
    description="Delete a document and its associated file.",
)
async def delete_document(
    document_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.delete"))],
) -> None:
    """Delete a document by ID."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    await service.delete_document(document_id, org_id)
    await db.commit()

"""FastAPI HTTP router for Document Management."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status

from app.core.exceptions import NotFoundError, ValidationError
from app.database.session import DbSession
from app.modules.access_control.dependencies import require_active_user, require_permission
from app.modules.identity.models import User
from app.modules.documents.schemas import (
    DocumentCreate,
    DocumentListOut,
    DocumentOut,
    DocumentUpdate,
)
from app.modules.documents.service import DocumentService

router = APIRouter(tags=["documents"])


@router.post(
    "/documents",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a new document",
    description="Upload a file and create a document record with metadata.",
)
async def upload_document(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.create"))],
    file: UploadFile = File(..., description="File to upload (PDF, DOC, images, etc.)"),
    title: str = Form(..., description="Document title"),
    description: str | None = Form(None, description="Document description"),
    category: str = Form("GENERAL", description="Document category"),
    tags: str | None = Form(None, description="Comma-separated tags"),
) -> DocumentOut:
    """Upload a new document with file content stored as BLOB."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    # Read file content
    file_data = await file.read()
    if not file_data:
        raise ValidationError("File is empty.")

    # Parse tags
    tags_list = None
    if tags:
        tags_list = [tag.strip() for tag in tags.split(",") if tag.strip()]

    # Create metadata
    metadata = DocumentCreate(
        title=title,
        description=description,
        category=category,
        tags=tags_list,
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

    return DocumentOut(
        id=document.id,
        organization_id=document.organization_id,
        file_object_id=document.file_object_id,
        title=document.title,
        description=document.description,
        category=document.category,
        tags=service._deserialize_tags(document.tags),
        uploaded_by=document.uploaded_by,
        created_at=document.created_at,
        updated_at=document.updated_at,
        file_name=document.file_object.file_name,
        content_type=document.file_object.content_type,
        file_size_bytes=document.file_object.file_size_bytes,
    )


@router.get(
    "/documents",
    response_model=DocumentListOut,
    summary="List documents",
    description="List all documents for the organization with optional category filter.",
)
async def list_documents(
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
    category: str | None = Query(None, description="Filter by category"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
) -> DocumentListOut:
    """List documents for the user's organization."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    documents, total = await service.list_documents(
        organization_id=org_id,
        category=category,
        page=page,
        page_size=page_size,
    )

    items = [
        DocumentOut(
            id=doc.id,
            organization_id=doc.organization_id,
            file_object_id=doc.file_object_id,
            title=doc.title,
            description=doc.description,
            category=doc.category,
            tags=service._deserialize_tags(doc.tags),
            uploaded_by=doc.uploaded_by,
            created_at=doc.created_at,
            updated_at=doc.updated_at,
            file_name=doc.file_object.file_name,
            content_type=doc.file_object.content_type,
            file_size_bytes=doc.file_object.file_size_bytes,
        )
        for doc in documents
    ]

    return DocumentListOut(items=items, total=total, page=page, page_size=page_size)


@router.get(
    "/documents/{document_id}",
    response_model=DocumentOut,
    summary="Get document details",
    description="Get document metadata by ID.",
)
async def get_document(
    document_id: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> DocumentOut:
    """Get a document by ID."""
    from uuid import UUID

    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    document = await service.get_document(UUID(document_id), org_id)

    return DocumentOut(
        id=document.id,
        organization_id=document.organization_id,
        file_object_id=document.file_object_id,
        title=document.title,
        description=document.description,
        category=document.category,
        tags=service._deserialize_tags(document.tags),
        uploaded_by=document.uploaded_by,
        created_at=document.created_at,
        updated_at=document.updated_at,
        file_name=document.file_object.file_name,
        content_type=document.file_object.content_type,
        file_size_bytes=document.file_object.file_size_bytes,
    )


@router.get(
    "/documents/{document_id}/download",
    summary="Download document file",
    description="Download the actual file content of a document.",
)
async def download_document(
    document_id: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
):
    """Download document file content."""
    from uuid import UUID
    from fastapi.responses import Response

    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    document = await service.get_document(UUID(document_id), org_id)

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
    description="Update document title, description, category, or tags.",
)
async def update_document(
    document_id: str,
    metadata: DocumentUpdate,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.update"))],
) -> DocumentOut:
    """Update document metadata."""
    from uuid import UUID

    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    document = await service.update_document(UUID(document_id), org_id, metadata)

    await db.commit()

    return DocumentOut(
        id=document.id,
        organization_id=document.organization_id,
        file_object_id=document.file_object_id,
        title=document.title,
        description=document.description,
        category=document.category,
        tags=service._deserialize_tags(document.tags),
        uploaded_by=document.uploaded_by,
        created_at=document.created_at,
        updated_at=document.updated_at,
        file_name=document.file_object.file_name,
        content_type=document.file_object.content_type,
        file_size_bytes=document.file_object.file_size_bytes,
    )


@router.delete(
    "/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete document",
    description="Delete a document and its associated file.",
)
async def delete_document(
    document_id: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("documents.delete"))],
) -> None:
    """Delete a document by ID."""
    from uuid import UUID

    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")

    service = DocumentService(db)
    await service.delete_document(UUID(document_id), org_id)
    await db.commit()

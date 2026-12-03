"""Business service for Document Management."""

from __future__ import annotations

import hashlib
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError, ValidationError
from app.modules.attachments.models.file_object import FileContent, FileObject
from app.modules.documents.models.document import Document
from app.modules.documents.schemas import DocumentCreate, DocumentUpdate

if TYPE_CHECKING:
    from app.modules.identity.models import User


class DocumentService:
    """Service for managing documents and file uploads."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def upload_document(
        self,
        organization_id: UUID,
        user_id: UUID | None,
        file_name: str,
        content_type: str,
        file_data: bytes,
        metadata: DocumentCreate,
    ) -> Document:
        """Upload a new document with file content stored as BLOB."""
        # Calculate SHA-256 checksum
        checksum = hashlib.sha256(file_data).hexdigest()

        # Create FileObject
        file_object = FileObject(
            id=uuid4(),
            file_name=file_name,
            content_type=content_type,
            file_size_bytes=len(file_data),
            checksum_sha256=checksum,
            uploaded_by_user_id=user_id,
        )
        self.session.add(file_object)

        # Create FileContent with binary data
        file_content = FileContent(
            file_object_id=file_object.id,
            binary_data=file_data,
        )
        self.session.add(file_content)

        # Flush to get file_object.id
        await self.session.flush()

        # Create Document
        document = Document(
            id=uuid4(),
            organization_id=organization_id,
            file_object_id=file_object.id,
            title=metadata.title,
            description=metadata.description,
            category=metadata.category,
            tags=self._serialize_tags(metadata.tags),
            uploaded_by=user_id,
        )
        self.session.add(document)

        await self.session.flush()
        await self.session.refresh(document, ["file_object"])

        return document

    async def get_document(self, document_id: UUID, organization_id: UUID) -> Document:
        """Get a document by ID for an organization."""
        stmt = select(Document).where(
            Document.id == document_id,
            Document.organization_id == organization_id,
        )
        result = await self.session.execute(stmt)
        document = result.scalar_one_or_none()

        if document is None:
            raise NotFoundError(f"Document with ID {document_id} not found")

        await self.session.refresh(document, ["file_object", "file_object.content"])
        return document

    async def list_documents(
        self,
        organization_id: UUID,
        category: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Document], int]:
        """List documents for an organization with optional category filter."""
        stmt = select(Document).where(Document.organization_id == organization_id)

        if category:
            stmt = stmt.where(Document.category == category)

        # Get total count
        count_stmt = select(Document.id).where(Document.organization_id == organization_id)
        if category:
            count_stmt = count_stmt.where(Document.category == category)
        count_result = await self.session.execute(count_stmt)
        total = len(count_result.all())

        # Apply pagination
        stmt = stmt.order_by(Document.created_at.desc())
        stmt = stmt.offset((page - 1) * page_size).limit(page_size)

        result = await self.session.execute(stmt)
        documents = list(result.scalars().all())

        # Eager load file_object
        for doc in documents:
            await self.session.refresh(doc, ["file_object"])

        return documents, total

    async def update_document(
        self,
        document_id: UUID,
        organization_id: UUID,
        metadata: DocumentUpdate,
    ) -> Document:
        """Update document metadata."""
        document = await self.get_document(document_id, organization_id)

        if metadata.title is not None:
            document.title = metadata.title
        if metadata.description is not None:
            document.description = metadata.description
        if metadata.category is not None:
            document.category = metadata.category
        if metadata.tags is not None:
            document.tags = self._serialize_tags(metadata.tags)

        await self.session.flush()
        await self.session.refresh(document, ["file_object"])

        return document

    async def delete_document(self, document_id: UUID, organization_id: UUID) -> None:
        """Delete a document (cascades to FileObject and FileContent)."""
        document = await self.get_document(document_id, organization_id)
        await self.session.delete(document)
        await self.session.flush()

    def _serialize_tags(self, tags: list[str] | None) -> str | None:
        """Serialize tags list to JSON string."""
        if tags is None:
            return None
        import json
        return json.dumps(tags)

    def _deserialize_tags(self, tags_json: str | None) -> list[str]:
        """Deserialize JSON string to tags list."""
        if tags_json is None:
            return []
        import json
        try:
            return json.loads(tags_json)
        except (json.JSONDecodeError, TypeError):
            return []

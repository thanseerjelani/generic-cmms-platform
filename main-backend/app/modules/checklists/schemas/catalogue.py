"""Read-only Pydantic schemas for the global Checklist Group Catalogue & Checkpoint Library.

In V1, the shared canonical catalogue (9 groups, 119 checkpoints) is strictly
read-only to organization users. Custom checkpoints are authored inside an
organization's draft Checklist Template (``source_library_item_id = None``).
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.modules.checklists.enums import LibraryValidationState


class ChecklistGroupCatalogOut(BaseModel):
    """Serialized standard checklist group from ``core.checklist_group_catalog``."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None = None
    display_order: int
    is_system: bool
    is_active: bool
    checkpoint_count: int = 0
    created_at: datetime
    updated_at: datetime


class ChecklistGroupCatalogListResponse(BaseModel):
    """List response for standard checklist groups."""

    items: list[ChecklistGroupCatalogOut]
    total: int


class CheckpointLibraryItemOut(BaseModel):
    """Serialized checkpoint library item from ``core.checkpoint_library_items``.

    Strictly excludes any frequency or recurrence property.
    """

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    group_catalog_id: UUID
    group_code: str
    group_name: str
    code: str
    description: str
    source_document: str | None = None
    source_pages: str | None = None
    display_order: int
    validation_state: LibraryValidationState
    is_system: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime


class CheckpointLibraryListResponse(BaseModel):
    """Paginated response for the checkpoint library."""

    items: list[CheckpointLibraryItemOut]
    total: int
    page: int
    page_size: int
    total_pages: int

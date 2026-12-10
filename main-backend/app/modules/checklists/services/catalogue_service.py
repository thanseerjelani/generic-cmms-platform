"""Read-only service layer for the global Checklist Group Catalogue and Checkpoint Library.

In V1, the canonical 9-group catalogue and 119-row checkpoint library are global
shared system records and are strictly read-only to organization users. Custom
checkpoints are authored directly inside an organization's draft Checklist
Template with ``source_library_item_id = None``.
"""

from __future__ import annotations

import math
from uuid import UUID

from app.modules.checklists.enums import LibraryValidationState
from app.modules.checklists.models.catalogue import CheckpointLibraryItem
from app.modules.checklists.repositories.catalogue_repository import (
    ChecklistCatalogueRepository,
)
from app.modules.checklists.schemas.catalogue import (
    ChecklistGroupCatalogListResponse,
    ChecklistGroupCatalogOut,
    CheckpointLibraryItemOut,
    CheckpointLibraryListResponse,
)


def _serialize_library_item(item: CheckpointLibraryItem) -> CheckpointLibraryItemOut:
    return CheckpointLibraryItemOut(
        id=item.id,
        group_catalog_id=item.group_catalog_id,
        group_code=item.group.code,
        group_name=item.group.name,
        code=item.code,
        description=item.description,
        source_document=item.source_document,
        source_pages=item.source_pages,
        display_order=item.display_order,
        validation_state=LibraryValidationState(item.validation_state),
        is_system=item.is_system,
        is_active=item.is_active,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


class ChecklistCatalogueService:
    """Read-only query operations on the global canonical checklist catalogue."""

    def __init__(self, repo: ChecklistCatalogueRepository) -> None:
        self.repo = repo

    async def list_groups(
        self,
        *,
        search: str | None = None,
        include_inactive: bool = False,
    ) -> ChecklistGroupCatalogListResponse:
        """Return ordered standard checklist groups with checkpoint counts."""
        rows = await self.repo.list_groups(
            search=search,
            include_inactive=include_inactive,
        )
        items = [
            ChecklistGroupCatalogOut(
                id=group.id,
                code=group.code,
                name=group.name,
                description=group.description,
                display_order=group.display_order,
                is_system=group.is_system,
                is_active=group.is_active,
                checkpoint_count=count,
                created_at=group.created_at,
                updated_at=group.updated_at,
            )
            for group, count in rows
        ]
        return ChecklistGroupCatalogListResponse(items=items, total=len(items))

    async def list_library_items(
        self,
        *,
        group_id: UUID | None = None,
        group_code: str | None = None,
        search: str | None = None,
        validation_state: LibraryValidationState | None = None,
        include_inactive: bool = False,
        page: int = 1,
        page_size: int = 50,
    ) -> CheckpointLibraryListResponse:
        """Return filtered, paginated checkpoint library rows."""
        items, total = await self.repo.list_library_items(
            group_id=group_id,
            group_code=group_code,
            search=search,
            validation_state=validation_state.value if validation_state else None,
            include_inactive=include_inactive,
            page=page,
            page_size=page_size,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return CheckpointLibraryListResponse(
            items=[_serialize_library_item(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

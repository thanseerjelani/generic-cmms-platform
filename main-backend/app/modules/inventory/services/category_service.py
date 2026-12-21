"""Service layer orchestrating Parts Inventory Material Category business logic."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

import structlog
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.modules.inventory.exceptions import (
    MaterialCategoryNameConflictError,
    MaterialCategoryNotFoundError,
)
from app.modules.inventory.models.material import Material
from app.modules.inventory.services.material_deletion import cascade_delete_materials
from app.modules.inventory.models.material_category import MaterialCategory
from app.modules.inventory.repositories.material_category_repository import (
    MaterialCategoryRepository,
)
from app.modules.inventory.schemas.category import (
    MaterialCategoryCreateRequest,
    MaterialCategoryListResponse,
    MaterialCategoryOut,
    MaterialCategoryUpdateRequest,
)

logger = structlog.get_logger(__name__)


class MaterialCategoryService:
    """Business operations for organization-scoped Material Categories."""

    def __init__(self, repo: MaterialCategoryRepository) -> None:
        self.repo = repo

    async def create_category(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: MaterialCategoryCreateRequest,
    ) -> MaterialCategoryOut:
        """Create a new material category enforcing case-insensitive uniqueness."""
        existing = await self.repo.get_by_name(organization_id, payload.name)
        if existing is not None:
            raise MaterialCategoryNameConflictError(
                f"Material category '{payload.name}' already exists in this organization."
            )

        category = MaterialCategory(
            organization_id=organization_id,
            name=payload.name,
            description=payload.description,
            is_active=payload.is_active,
            created_by_user_id=actor_user_id,
            updated_by_user_id=actor_user_id,
        )

        try:
            saved = await self.repo.create(category)
            await self.repo.session.commit()
            await self.repo.session.refresh(saved)
        except IntegrityError as exc:
            await self.repo.session.rollback()
            raise MaterialCategoryNameConflictError(
                f"Material category '{payload.name}' already exists in this organization."
            ) from exc

        logger.info(
            "Material category created",
            category_id=str(saved.id),
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return MaterialCategoryOut.model_validate(saved)

    async def list_categories(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        include_inactive: bool = False,
        page: int = 1,
        page_size: int = 50,
    ) -> MaterialCategoryListResponse:
        """Return paginated material categories within an organization."""
        items, total = await self.repo.list_categories(
            organization_id,
            search=search,
            include_inactive=include_inactive,
            page=page,
            page_size=page_size,
        )
        return MaterialCategoryListResponse(
            items=[MaterialCategoryOut.model_validate(cat) for cat in items],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def get_category(
        self,
        organization_id: UUID,
        category_id: UUID,
    ) -> MaterialCategoryOut:
        """Retrieve a specific material category within the caller's organization."""
        category = await self.repo.get_by_id(organization_id, category_id)
        if category is None:
            raise MaterialCategoryNotFoundError(
                f"Material category '{category_id}' was not found."
            )
        return MaterialCategoryOut.model_validate(category)

    async def update_category(
        self,
        organization_id: UUID,
        category_id: UUID,
        actor_user_id: UUID,
        payload: MaterialCategoryUpdateRequest,
    ) -> MaterialCategoryOut:
        """Update category name and/or description."""
        category = await self.repo.get_by_id(organization_id, category_id)
        if category is None:
            raise MaterialCategoryNotFoundError(
                f"Material category '{category_id}' was not found."
            )

        if payload.name is not None:
            if payload.name.lower() != category.name.lower():
                existing = await self.repo.get_by_name(organization_id, payload.name)
                if existing is not None and existing.id != category_id:
                    raise MaterialCategoryNameConflictError(
                        f"Material category '{payload.name}' already exists in this organization."
                    )
            category.name = payload.name

        if "description" in payload.model_fields_set:
            category.description = payload.description

        category.updated_by_user_id = actor_user_id
        category.updated_at = datetime.now(timezone.utc)

        try:
            await self.repo.session.commit()
            await self.repo.session.refresh(category)
        except IntegrityError as exc:
            await self.repo.session.rollback()
            raise MaterialCategoryNameConflictError(
                f"Material category '{payload.name}' already exists in this organization."
            ) from exc

        logger.info(
            "Material category updated",
            category_id=str(category.id),
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return MaterialCategoryOut.model_validate(category)

    async def activate_category(
        self,
        organization_id: UUID,
        category_id: UUID,
        actor_user_id: UUID,
    ) -> MaterialCategoryOut:
        """Activate a material category (idempotent)."""
        category = await self.repo.get_by_id(organization_id, category_id)
        if category is None:
            raise MaterialCategoryNotFoundError(
                f"Material category '{category_id}' was not found."
            )

        if not category.is_active:
            category.is_active = True
            category.updated_by_user_id = actor_user_id
            category.updated_at = datetime.now(timezone.utc)
            await self.repo.session.commit()
            await self.repo.session.refresh(category)
            logger.info(
                "Material category activated",
                category_id=str(category.id),
                organization_id=str(organization_id),
                actor_user_id=str(actor_user_id),
            )

        return MaterialCategoryOut.model_validate(category)

    async def deactivate_category(
        self,
        organization_id: UUID,
        category_id: UUID,
        actor_user_id: UUID,
    ) -> MaterialCategoryOut:
        """Deactivate a material category without hard-deleting (idempotent)."""
        category = await self.repo.get_by_id(organization_id, category_id)
        if category is None:
            raise MaterialCategoryNotFoundError(
                f"Material category '{category_id}' was not found."
            )

        if category.is_active:
            category.is_active = False
            category.updated_by_user_id = actor_user_id
            category.updated_at = datetime.now(timezone.utc)
            await self.repo.session.commit()
            await self.repo.session.refresh(category)
            logger.info(
                "Material category deactivated",
                category_id=str(category.id),
                organization_id=str(organization_id),
                actor_user_id=str(actor_user_id),
            )

        return MaterialCategoryOut.model_validate(category)

    async def delete_category(
        self,
        organization_id: UUID,
        category_id: UUID,
        actor_user_id: UUID,
    ) -> None:
        """Hard-delete a category and cascade-delete materials assigned to it."""
        category = await self.repo.get_by_id(organization_id, category_id)
        if category is None:
            raise MaterialCategoryNotFoundError(
                f"Material category '{category_id}' was not found."
            )

        material_ids = list(
            (
                await self.repo.session.execute(
                    select(Material.id).where(
                        Material.organization_id == organization_id,
                        Material.category_id == category_id,
                    )
                )
            ).scalars().all()
        )
        await cascade_delete_materials(self.repo.session, organization_id, material_ids)

        category_name = category.name
        await self.repo.delete(category)
        await self.repo.session.commit()
        logger.info(
            "Material category deleted",
            category_id=str(category_id),
            category_name=category_name,
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )

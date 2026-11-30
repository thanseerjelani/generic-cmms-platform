"""Service layer orchestrating Asset Category business logic."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.exc import IntegrityError

from app.modules.assets.exceptions import (
    CategoryArchivedError,
    CategoryNameConflictError,
    CategoryNotFoundError,
)
from app.modules.assets.models.asset_category import AssetCategory
from app.modules.assets.repositories.category_repository import CategoryRepository
from app.modules.assets.schemas.category import (
    CategoryCreateRequest,
    CategoryOut,
    CategoryUpdateRequest,
)

SYSTEM_ASSET_CATEGORIES: tuple[dict[str, str], ...] = (
    {
        "name": "Compressors & Pneumatics",
        "description": "Air compressors, pneumatic systems, and compressed air distribution",
    },
    {
        "name": "Conveyor Systems",
        "description": "Belt conveyors, roller systems, and material handling equipment",
    },
    {
        "name": "Production Machinery",
        "description": (
            "CNC machines, assembly lines, molding equipment, and primary production assets"
        ),
    },
    {
        "name": "Quality Control Equipment",
        "description": "Testing equipment, measuring instruments, and quality assurance tools",
    },
    {
        "name": "Utilities & Support Systems",
        "description": (
            "Electrical distribution, water treatment, waste management, and facility utilities"
        ),
    },
)


class CategoryService:
    """Business operations for Asset Category management."""

    def __init__(self, repo: CategoryRepository) -> None:
        self.repo = repo

    async def provision_system_categories(
        self,
        organization_id: UUID,
    ) -> list[AssetCategory]:
        """Idempotently provision or adopt system-defined categories for an organization.

        - If a category with the same normalized name already exists, safely adopt it as
          system-defined without altering its description or active/archived state.
        - If not present, create it with is_system_defined=True and is_active=True.
        - Never overwrites user edits to descriptions or names.
        - Never reactivates archived categories.
        - Safe for concurrent/repeated execution.
        """
        provisioned: list[AssetCategory] = []
        for cat_spec in SYSTEM_ASSET_CATEGORIES:
            existing = await self.repo.get_by_name(organization_id, cat_spec["name"])
            if existing is not None:
                if not existing.is_system_defined:
                    existing.is_system_defined = True
                    existing.updated_at = datetime.now(timezone.utc)
                provisioned.append(existing)
            else:
                new_cat = AssetCategory(
                    organization_id=organization_id,
                    name=cat_spec["name"],
                    description=cat_spec["description"],
                    is_active=True,
                    is_system_defined=True,
                )
                self.repo.session.add(new_cat)
                provisioned.append(new_cat)

        try:
            await self.repo.session.commit()
            for cat in provisioned:
                await self.repo.session.refresh(cat)
        except IntegrityError:
            await self.repo.session.rollback()
            provisioned = []
            for cat_spec in SYSTEM_ASSET_CATEGORIES:
                reloaded = await self.repo.get_by_name(organization_id, cat_spec["name"])
                if reloaded is not None:
                    provisioned.append(reloaded)

        return provisioned

    async def create_category(
        self,
        organization_id: UUID,
        payload: CategoryCreateRequest,
    ) -> CategoryOut:
        """Create a new asset category within the organization.

        Enforces trimmed name and case-insensitive uniqueness per organization.
        """
        existing = await self.repo.get_by_name(organization_id, payload.name)
        if existing is not None:
            raise CategoryNameConflictError(
                f"Category with name '{payload.name}' already exists in this organization."
            )

        category = AssetCategory(
            organization_id=organization_id,
            name=payload.name,
            description=payload.description,
            is_active=True,
        )

        try:
            saved = await self.repo.create(category)
            await self.repo.session.commit()
            await self.repo.session.refresh(saved)
        except IntegrityError as exc:
            await self.repo.session.rollback()
            raise CategoryNameConflictError(
                f"Category with name '{payload.name}' already exists in this organization."
            ) from exc

        return CategoryOut.model_validate(saved)

    async def list_categories(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        include_archived: bool = False,
    ) -> list[CategoryOut]:
        """List active categories for an organization."""
        categories = await self.repo.list_categories(
            organization_id,
            search=search,
            include_archived=include_archived,
        )
        return [CategoryOut.model_validate(cat) for cat in categories]

    async def get_category(self, organization_id: UUID, category_id: UUID) -> CategoryOut:
        """Retrieve a specific category by ID."""
        cat = await self.repo.get_by_id(organization_id, category_id)
        if cat is None:
            raise CategoryNotFoundError(f"Asset category '{category_id}' was not found.")
        return CategoryOut.model_validate(cat)

    async def update_category(
        self,
        organization_id: UUID,
        category_id: UUID,
        payload: CategoryUpdateRequest,
    ) -> CategoryOut:
        """Update category name and/or description.

        Rejects modification if the category is archived.
        """
        cat = await self.repo.get_by_id(organization_id, category_id)
        if cat is None:
            raise CategoryNotFoundError(f"Asset category '{category_id}' was not found.")

        if not cat.is_active or cat.archived_at is not None:
            raise CategoryArchivedError("Cannot update an archived category.")

        if payload.name is not None and payload.name.lower() != cat.name.lower():
            existing = await self.repo.get_by_name(organization_id, payload.name)
            if existing is not None and existing.id != category_id:
                raise CategoryNameConflictError(
                    f"Category with name '{payload.name}' already exists in this organization."
                )
            cat.name = payload.name

        if "description" in payload.model_fields_set:
            cat.description = payload.description

        cat.updated_at = datetime.now(timezone.utc)

        try:
            await self.repo.session.commit()
            await self.repo.session.refresh(cat)
        except IntegrityError as exc:
            await self.repo.session.rollback()
            raise CategoryNameConflictError(
                f"Category with name '{payload.name}' already exists in this organization."
            ) from exc

        return CategoryOut.model_validate(cat)

    async def archive_category(
        self,
        organization_id: UUID,
        category_id: UUID,
    ) -> CategoryOut:
        """Archive a category.

        Sets is_active=False and archived_at=now. Idempotent if already archived.
        Preserves historical asset references without altering associated assets.
        """
        cat = await self.repo.get_by_id(organization_id, category_id)
        if cat is None:
            raise CategoryNotFoundError(f"Asset category '{category_id}' was not found.")

        if cat.is_active or cat.archived_at is None:
            now = datetime.now(timezone.utc)
            cat.is_active = False
            cat.archived_at = now
            cat.updated_at = now
            await self.repo.session.commit()
            await self.repo.session.refresh(cat)

        return CategoryOut.model_validate(cat)

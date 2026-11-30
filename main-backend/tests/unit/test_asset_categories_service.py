"""Unit tests for Asset Category service layer logic."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.modules.assets.exceptions import (
    CategoryArchivedError,
    CategoryNameConflictError,
    CategoryNotFoundError,
)
from app.modules.assets.models.asset_category import AssetCategory
from app.modules.assets.schemas.category import CategoryCreateRequest, CategoryUpdateRequest
from app.modules.assets.services.category_service import CategoryService


@pytest.fixture
def mock_repo() -> AsyncMock:
    repo = AsyncMock()
    repo.session = AsyncMock()
    return repo


@pytest.fixture
def service(mock_repo: AsyncMock) -> CategoryService:
    return CategoryService(mock_repo)


class TestCategoryService:
    """Unit test suite for CategoryService operations."""

    @pytest.mark.anyio
    async def test_create_category_success(
        self, service: CategoryService, mock_repo: AsyncMock
    ) -> None:
        org_id = uuid4()
        payload = CategoryCreateRequest(name="Motors & Drives", description="Electric drive motors")
        mock_repo.get_by_name.return_value = None

        def _fake_create(cat: AssetCategory) -> AssetCategory:
            cat.id = uuid4()
            cat.created_at = datetime.now(timezone.utc)
            cat.updated_at = datetime.now(timezone.utc)
            return cat

        mock_repo.create.side_effect = _fake_create

        res = await service.create_category(org_id, payload)

        assert res.name == "Motors & Drives"
        assert res.description == "Electric drive motors"
        assert res.organization_id == org_id
        assert res.is_active is True
        mock_repo.get_by_name.assert_awaited_once_with(org_id, "Motors & Drives")
        mock_repo.create.assert_awaited_once()

    @pytest.mark.anyio
    async def test_create_category_duplicate_name_conflict(
        self, service: CategoryService, mock_repo: AsyncMock
    ) -> None:
        org_id = uuid4()
        payload = CategoryCreateRequest(name="Pumps")
        mock_repo.get_by_name.return_value = AssetCategory(
            id=uuid4(), organization_id=org_id, name="Pumps"
        )

        with pytest.raises(CategoryNameConflictError, match="already exists"):
            await service.create_category(org_id, payload)

        mock_repo.create.assert_not_awaited()

    @pytest.mark.anyio
    async def test_get_category_not_found(
        self, service: CategoryService, mock_repo: AsyncMock
    ) -> None:
        org_id = uuid4()
        cat_id = uuid4()
        mock_repo.get_by_id.return_value = None

        with pytest.raises(CategoryNotFoundError, match="was not found"):
            await service.get_category(org_id, cat_id)

    @pytest.mark.anyio
    async def test_update_category_archived_conflict(
        self, service: CategoryService, mock_repo: AsyncMock
    ) -> None:
        org_id = uuid4()
        cat_id = uuid4()
        cat = AssetCategory(
            id=cat_id,
            organization_id=org_id,
            name="Compressors",
            is_active=False,
        )
        mock_repo.get_by_id.return_value = cat

        payload = CategoryUpdateRequest(name="New Compressors")
        with pytest.raises(CategoryArchivedError, match="Cannot update an archived category"):
            await service.update_category(org_id, cat_id, payload)

    @pytest.mark.anyio
    async def test_update_category_duplicate_name_conflict(
        self, service: CategoryService, mock_repo: AsyncMock
    ) -> None:
        org_id = uuid4()
        cat_id = uuid4()
        other_id = uuid4()
        cat = AssetCategory(
            id=cat_id,
            organization_id=org_id,
            name="Compressors",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        other = AssetCategory(id=other_id, organization_id=org_id, name="Pumps", is_active=True)

        mock_repo.get_by_id.return_value = cat
        mock_repo.get_by_name.return_value = other

        payload = CategoryUpdateRequest(name="Pumps")
        with pytest.raises(CategoryNameConflictError, match="already exists"):
            await service.update_category(org_id, cat_id, payload)

    @pytest.mark.anyio
    async def test_archive_category_idempotent(
        self, service: CategoryService, mock_repo: AsyncMock
    ) -> None:
        org_id = uuid4()
        cat_id = uuid4()
        cat = AssetCategory(
            id=cat_id,
            organization_id=org_id,
            name="Compressors",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        mock_repo.get_by_id.return_value = cat

        res = await service.archive_category(org_id, cat_id)

        assert res.is_active is False
        assert res.archived_at is not None
        mock_repo.session.commit.assert_awaited()

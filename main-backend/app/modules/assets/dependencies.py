"""FastAPI dependencies for the Asset Management module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends

from app.database.session import DbSession
from app.modules.assets.repositories.asset_repository import AssetRepository
from app.modules.assets.repositories.category_repository import CategoryRepository
from app.modules.assets.repositories.hierarchy_repository import HierarchyRepository
from app.modules.assets.services.asset_export_service import AssetExportService
from app.modules.assets.services.asset_import_service import AssetImportService
from app.modules.assets.services.asset_service import AssetService
from app.modules.assets.services.category_service import CategoryService
from app.modules.assets.services.hierarchy_service import HierarchyService


def get_category_repository(db: DbSession) -> CategoryRepository:
    """Dependency provider for CategoryRepository."""
    return CategoryRepository(db)


def get_category_service(
    repo: Annotated[CategoryRepository, Depends(get_category_repository)],
) -> CategoryService:
    """Dependency provider for CategoryService."""
    return CategoryService(repo)


def get_hierarchy_repository(db: DbSession) -> HierarchyRepository:
    """Dependency provider for HierarchyRepository."""
    return HierarchyRepository(db)


def get_hierarchy_service(
    repo: Annotated[HierarchyRepository, Depends(get_hierarchy_repository)],
) -> HierarchyService:
    """Dependency provider for HierarchyService."""
    return HierarchyService(repo)


def get_asset_repository(db: DbSession) -> AssetRepository:
    """Dependency provider for AssetRepository."""
    return AssetRepository(db)


def get_asset_service(
    repo: Annotated[AssetRepository, Depends(get_asset_repository)],
    category_repo: Annotated[CategoryRepository, Depends(get_category_repository)],
    hierarchy_service: Annotated[HierarchyService, Depends(get_hierarchy_service)],
) -> AssetService:
    """Dependency provider for AssetService."""
    return AssetService(
        repo=repo,
        category_repo=category_repo,
        hierarchy_service=hierarchy_service,
    )


def get_asset_export_service(db: DbSession) -> AssetExportService:
    """Dependency provider for AssetExportService."""
    return AssetExportService(db)


def get_asset_import_service(db: DbSession) -> AssetImportService:
    """Dependency provider for AssetImportService."""
    return AssetImportService(db)


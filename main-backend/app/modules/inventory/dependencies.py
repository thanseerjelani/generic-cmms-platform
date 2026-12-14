"""FastAPI dependencies for the Parts Inventory module."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import DbSession, _get_db_session
from app.modules.access_control.dependencies import require_active_user
from app.modules.access_control.exceptions import PermissionDeniedError
from app.modules.access_control.repository import AccessControlRepository
from app.modules.identity.models import User
from app.modules.inventory.repositories.material_category_repository import (
    MaterialCategoryRepository,
)
from app.modules.inventory.repositories.material_repository import MaterialRepository
from app.modules.inventory.repositories.relationship_repository import (
    MaterialRelationshipRepository,
)
from app.modules.inventory.repositories.stock_repository import StockRepository
from app.modules.inventory.repositories.summary_repository import InventorySummaryRepository
from app.modules.inventory.repositories.uom_repository import UnitOfMeasureRepository
from app.modules.inventory.services.category_service import MaterialCategoryService
from app.modules.inventory.services.export_import_service import MaterialExportImportService
from app.modules.inventory.services.material_service import MaterialService
from app.modules.inventory.services.relationship_service import MaterialRelationshipService
from app.modules.inventory.services.stock_request_service import StockRequestService
from app.modules.inventory.services.stock_service import StockService
from app.modules.inventory.services.summary_service import InventorySummaryService
from app.modules.inventory.services.uom_service import UnitOfMeasureService


def get_material_category_repository(db: DbSession) -> MaterialCategoryRepository:
    """Dependency provider for MaterialCategoryRepository."""
    return MaterialCategoryRepository(db)


def get_material_category_service(
    repo: Annotated[MaterialCategoryRepository, Depends(get_material_category_repository)],
) -> MaterialCategoryService:
    """Dependency provider for MaterialCategoryService."""
    return MaterialCategoryService(repo)


def get_uom_repository(db: DbSession) -> UnitOfMeasureRepository:
    """Dependency provider for UnitOfMeasureRepository."""
    return UnitOfMeasureRepository(db)


def get_uom_service(
    repo: Annotated[UnitOfMeasureRepository, Depends(get_uom_repository)],
) -> UnitOfMeasureService:
    """Dependency provider for UnitOfMeasureService."""
    return UnitOfMeasureService(repo)


def get_material_repository(db: DbSession) -> MaterialRepository:
    """Dependency provider for MaterialRepository."""
    return MaterialRepository(db)


def get_material_service(
    repo: Annotated[MaterialRepository, Depends(get_material_repository)],
    category_repo: Annotated[MaterialCategoryRepository, Depends(get_material_category_repository)],
    uom_repo: Annotated[UnitOfMeasureRepository, Depends(get_uom_repository)],
) -> MaterialService:
    """Dependency provider for MaterialService."""
    return MaterialService(
        repo=repo,
        category_repo=category_repo,
        uom_repo=uom_repo,
    )


def get_stock_repository(db: DbSession) -> StockRepository:
    """Dependency provider for StockRepository."""
    return StockRepository(db)


def get_stock_service(
    repo: Annotated[StockRepository, Depends(get_stock_repository)],
) -> StockService:
    """Dependency provider for StockService."""
    return StockService(repo=repo)


def get_material_relationship_repository(db: DbSession) -> MaterialRelationshipRepository:
    """Dependency provider for MaterialRelationshipRepository."""
    return MaterialRelationshipRepository(db)


def get_material_relationship_service(
    repo: Annotated[
        MaterialRelationshipRepository, Depends(get_material_relationship_repository)
    ],
) -> MaterialRelationshipService:
    """Dependency provider for MaterialRelationshipService."""
    return MaterialRelationshipService(repo=repo)


def get_inventory_summary_repository(db: DbSession) -> InventorySummaryRepository:
    """Dependency provider for InventorySummaryRepository."""
    return InventorySummaryRepository(db)


def get_inventory_summary_service(
    repo: Annotated[InventorySummaryRepository, Depends(get_inventory_summary_repository)],
) -> InventorySummaryService:
    """Dependency provider for InventorySummaryService."""
    return InventorySummaryService(repo=repo)


def get_material_export_import_service(db: DbSession) -> MaterialExportImportService:
    """Dependency provider for MaterialExportImportService."""
    return MaterialExportImportService(db)


def get_stock_request_service(db: DbSession) -> StockRequestService:
    """Dependency provider for StockRequestService."""
    return StockRequestService(db)


def require_any_inventory_permission(*permission_codes: str) -> Callable[..., Any]:
    """Dependency factory verifying the active user holds at least one specified permission.

    Uses the existing AccessControlRepository directly without creating a second RBAC system.
    """

    async def _dependency(
        user: Annotated[User, Depends(require_active_user)],
        session: Annotated[AsyncSession, Depends(_get_db_session)],
    ) -> User:
        repo = AccessControlRepository(session)
        perms = await repo.get_effective_permissions(user.id)
        if not any(code in perms for code in permission_codes):
            joined = ", ".join(f"'{code}'" for code in permission_codes)
            raise PermissionDeniedError(
                f"User lacks required Inventory permission (any of: {joined})."
            )
        return user

    return _dependency

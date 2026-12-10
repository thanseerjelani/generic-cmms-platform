"""FastAPI dependency injection wiring for the Checklists module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import _get_db_session
from app.modules.checklists.repositories.catalogue_repository import (
    ChecklistCatalogueRepository,
)
from app.modules.checklists.repositories.template_repository import (
    ChecklistTemplateRepository,
)
from app.modules.checklists.services.catalogue_service import ChecklistCatalogueService
from app.modules.checklists.services.template_service import ChecklistTemplateService


def get_checklist_catalogue_service(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> ChecklistCatalogueService:
    """Provide a request-scoped ChecklistCatalogueService."""
    return ChecklistCatalogueService(ChecklistCatalogueRepository(session))


def get_checklist_template_service(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> ChecklistTemplateService:
    """Provide a request-scoped ChecklistTemplateService."""
    return ChecklistTemplateService(
        template_repo=ChecklistTemplateRepository(session),
        catalogue_repo=ChecklistCatalogueRepository(session),
    )

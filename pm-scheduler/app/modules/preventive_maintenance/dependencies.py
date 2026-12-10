"""FastAPI dependency injection wiring for PM Scheduler preventive_maintenance module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import PmSettings, get_pm_settings
from app.database.session import _get_db_session
from app.integrations.core_domain.client import CoreDomainClient
from app.modules.preventive_maintenance.repositories.assignment_repository import (
    PmAssignmentRepository,
)
from app.modules.preventive_maintenance.services.assignment_service import (
    PmAssignmentService,
)
from app.modules.preventive_maintenance.services.occurrence_query_service import (
    PmOccurrenceQueryService,
)


def get_core_domain_client(
    settings: Annotated[PmSettings, Depends(get_pm_settings)],
) -> CoreDomainClient:
    """Provide the Core backend internal HTTP client."""
    return CoreDomainClient(settings)


def get_pm_assignment_service(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    core_client: Annotated[CoreDomainClient, Depends(get_core_domain_client)],
) -> PmAssignmentService:
    """Provide a request-scoped PmAssignmentService."""
    return PmAssignmentService(
        repo=PmAssignmentRepository(session),
        core_client=core_client,
    )


def get_pm_occurrence_query_service(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    core_client: Annotated[CoreDomainClient, Depends(get_core_domain_client)],
) -> PmOccurrenceQueryService:
    """Provide a request-scoped PmOccurrenceQueryService."""
    return PmOccurrenceQueryService(
        session=session,
        core_client=core_client,
    )

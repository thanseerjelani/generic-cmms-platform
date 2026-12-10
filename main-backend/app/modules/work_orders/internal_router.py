"""Internal service-to-service Work Order reconciliation endpoints for PM Scheduler.

Protected exclusively by ``X-Internal-Service-Key`` and excluded from the public
OpenAPI schema. PM Scheduler uses this endpoint during stale-occurrence reconciliation
instead of ever querying ``core.work_orders`` directly.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.internal_auth import verify_internal_service_key
from app.modules.work_orders.dependencies import get_work_order_service
from app.modules.work_orders.schemas import (
    InternalPmWorkOrderLookupRequest,
    InternalPmWorkOrderLookupResponse,
)
from app.modules.work_orders.service import WorkOrderService

router = APIRouter(
    prefix="/work-orders",
    tags=["internal-work-orders"],
    dependencies=[Depends(verify_internal_service_key)],
    include_in_schema=False,
)


@router.post(
    "/pm-lookup",
    response_model=InternalPmWorkOrderLookupResponse,
    summary="Lookup Core Work Order state by PM occurrence ID",
)
async def lookup_pm_work_order(
    payload: InternalPmWorkOrderLookupRequest,
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
) -> InternalPmWorkOrderLookupResponse:
    """Return authoritative Core Work Order status for a PM occurrence."""
    return await service.lookup_for_pm_occurrence(
        organization_id=payload.organization_id,
        pm_occurrence_id=payload.pm_occurrence_id,
    )

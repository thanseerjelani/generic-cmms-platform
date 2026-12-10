"""FastAPI dependency providers for the Core Work Orders module."""

from __future__ import annotations

from app.database.session import DbSession
from app.modules.work_orders.service import WorkOrderService
from app.modules.work_orders.services.execution_service import WorkOrderExecutionService


def get_work_order_service(db: DbSession) -> WorkOrderService:
    """Dependency provider for WorkOrderService."""
    return WorkOrderService(db)


def get_work_order_execution_service(db: DbSession) -> WorkOrderExecutionService:
    """Dependency provider for WorkOrderExecutionService."""
    return WorkOrderExecutionService(db)

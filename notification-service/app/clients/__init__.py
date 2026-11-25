"""Client interfaces for external and internal service communication."""

from __future__ import annotations

from app.clients.delivery_status import DeliveryStatusResult, InternalDeliveryStatusClient

__all__ = ["DeliveryStatusResult", "InternalDeliveryStatusClient"]

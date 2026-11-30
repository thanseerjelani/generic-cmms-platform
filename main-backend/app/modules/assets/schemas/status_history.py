"""Pydantic schemas for Asset Status History."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class AssetStatusHistoryOut(BaseModel):
    """Output representation of a status change event."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    asset_id: UUID
    organization_id: UUID
    previous_status: str
    new_status: str
    reason: str | None = None
    changed_by_user_id: UUID | None = None
    changed_by_name: str | None = None
    changed_at: datetime

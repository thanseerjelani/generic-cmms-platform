"""Pydantic schemas for Stage I-3 Global Stock Operations (Receive, Issue, Return, Adjust).

All request schemas enforce ``extra="forbid"`` to reject prohibited or unknown
fields (cost, SAP, ABC, site/storage locations, transfers, reservations, Work Orders).
"""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.inventory.enums import AdjustmentDirection, StockStatus
from app.modules.inventory.schemas.material import StockBalanceOut
from app.modules.inventory.schemas.transaction import InventoryTransactionOut


def _clean_optional_text(value: str | None, *, max_length: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ValueError(f"Value must not exceed {max_length} characters.")
    return cleaned


def _clean_required_text(value: str, *, field_label: str, max_length: int) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} is required and cannot be blank.")
    if len(cleaned) > max_length:
        raise ValueError(f"{field_label} must not exceed {max_length} characters.")
    return cleaned


class StockReceiptRequest(BaseModel):
    """Receive stock into the material's global balance."""

    model_config = ConfigDict(extra="forbid")

    material_id: UUID
    quantity: Decimal = Field(gt=Decimal("0"))
    reason: str | None = None
    reference_text: str | None = None
    idempotency_key: str | None = None

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=500)

    @field_validator("reference_text")
    @classmethod
    def validate_reference(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=120)

    @field_validator("idempotency_key")
    @classmethod
    def validate_idempotency_key(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=128)


class StockIssueRequest(BaseModel):
    """Issue stock from the material's global balance."""

    model_config = ConfigDict(extra="forbid")

    material_id: UUID
    quantity: Decimal = Field(gt=Decimal("0"))
    reason: str
    reference_text: str | None = None
    idempotency_key: str | None = None

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        return _clean_required_text(v, field_label="Issue reason", max_length=500)

    @field_validator("reference_text")
    @classmethod
    def validate_reference(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=120)

    @field_validator("idempotency_key")
    @classmethod
    def validate_idempotency_key(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=128)


class StockReturnRequest(BaseModel):
    """Return previously issued stock into the material's global balance.

    Requires at least one of ``reason`` or ``reference_text``.
    """

    model_config = ConfigDict(extra="forbid")

    material_id: UUID
    quantity: Decimal = Field(gt=Decimal("0"))
    reason: str | None = None
    reference_text: str | None = None
    idempotency_key: str | None = None

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=500)

    @field_validator("reference_text")
    @classmethod
    def validate_reference(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=120)

    @field_validator("idempotency_key")
    @classmethod
    def validate_idempotency_key(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=128)

    @model_validator(mode="after")
    def require_reason_or_reference(self) -> StockReturnRequest:
        if self.reason is None and self.reference_text is None:
            raise ValueError("Return stock requires a reason or reference_text.")
        return self


class StockAdjustmentRequest(BaseModel):
    """Controlled global stock adjustment requiring explicit direction and mandatory reason."""

    model_config = ConfigDict(extra="forbid")

    material_id: UUID
    adjustment_direction: AdjustmentDirection
    quantity: Decimal = Field(gt=Decimal("0"))
    reason: str
    reference_text: str | None = None
    idempotency_key: str | None = None

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        return _clean_required_text(v, field_label="Adjustment reason", max_length=500)

    @field_validator("reference_text")
    @classmethod
    def validate_reference(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=120)

    @field_validator("idempotency_key")
    @classmethod
    def validate_idempotency_key(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=128)


class StockOperationResponse(BaseModel):
    """Response returned by Receive, Issue, Return, and Adjust endpoints."""

    transaction: InventoryTransactionOut
    stock_balance: StockBalanceOut
    stock_status: StockStatus
    idempotent_replay: bool = False

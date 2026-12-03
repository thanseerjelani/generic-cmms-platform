"""Domain validation helpers for Parts Inventory quantities and technical specifications."""

from __future__ import annotations

import json
from decimal import Decimal
from typing import Any

from app.modules.inventory.exceptions import (
    InvalidQuantityPrecisionError,
    StockPolicyValidationError,
    TechnicalSpecificationsValidationError,
)

MAX_TECH_SPEC_KEYS = 50
MAX_TECH_SPEC_KEY_LENGTH = 64
MAX_TECH_SPEC_STR_VALUE_LENGTH = 255
MAX_TECH_SPEC_PAYLOAD_BYTES = 8192


def validate_quantity_precision(
    value: Decimal,
    *,
    decimal_precision: int,
    field_label: str,
    uom_code: str,
) -> Decimal:
    """Verify a finite Decimal value has no more fractional digits than allowed by the UOM."""
    if not value.is_finite():
        raise InvalidQuantityPrecisionError(f"{field_label} must be a finite decimal number.")

    normalized = value.normalize()
    exponent = normalized.as_tuple().exponent
    fractional_digits = -exponent if isinstance(exponent, int) and exponent < 0 else 0

    if fractional_digits > decimal_precision:
        raise InvalidQuantityPrecisionError(
            f"{field_label} ({value}) exceeds maximum decimal precision ({decimal_precision}) "
            f"allowed for unit '{uom_code}'."
        )

    quantizer = Decimal(10) ** (-decimal_precision) if decimal_precision > 0 else Decimal(1)
    return value.quantize(quantizer)


def validate_stock_policy_bounds(
    *,
    minimum_quantity: Decimal | None,
    maximum_quantity: Decimal | None,
    reorder_point: Decimal | None,
    safety_stock: Decimal | None,
    decimal_precision: int,
    uom_code: str,
) -> tuple[Decimal | None, Decimal | None, Decimal | None, Decimal | None]:
    """Validate non-negativity, UOM precision, and max >= min for stock policy thresholds."""
    validated: list[Decimal | None] = []
    for label, raw in (
        ("Minimum stock", minimum_quantity),
        ("Maximum stock", maximum_quantity),
        ("Reorder point", reorder_point),
        ("Safety stock", safety_stock),
    ):
        if raw is None:
            validated.append(None)
            continue
        if raw < Decimal("0"):
            raise StockPolicyValidationError(f"{label} cannot be negative.")
        validated.append(
            validate_quantity_precision(
                raw,
                decimal_precision=decimal_precision,
                field_label=label,
                uom_code=uom_code,
            )
        )

    min_q, max_q, reorder_q, safety_q = validated
    if min_q is not None and max_q is not None and max_q < min_q:
        raise StockPolicyValidationError(
            "Maximum stock must be greater than or equal to minimum stock."
        )

    return min_q, max_q, reorder_q, safety_q


def validate_technical_specifications(
    specs: dict[str, Any] | None,
) -> dict[str, str | int | float | bool | None] | None:
    """Validate structured technical specifications JSONB payload.

    Enforces a clean flat key-value object with bounded key count, scalar values,
    string length limits, and serialized payload size cap (8 KB).
    """
    if specs is None:
        return None
    if not isinstance(specs, dict):
        raise TechnicalSpecificationsValidationError(
            "Technical specifications must be a key-value JSON object."
        )
    if len(specs) == 0:
        return None
    if len(specs) > MAX_TECH_SPEC_KEYS:
        raise TechnicalSpecificationsValidationError(
            f"Technical specifications cannot contain more than {MAX_TECH_SPEC_KEYS} entries."
        )

    cleaned: dict[str, str | int | float | bool | None] = {}
    for raw_key, raw_val in specs.items():
        if not isinstance(raw_key, str) or not raw_key.strip():
            raise TechnicalSpecificationsValidationError(
                "Technical specification keys must be non-empty strings."
            )
        key = raw_key.strip()
        if len(key) > MAX_TECH_SPEC_KEY_LENGTH:
            raise TechnicalSpecificationsValidationError(
                f"Technical specification key '{key[:20]}...' exceeds "
                f"{MAX_TECH_SPEC_KEY_LENGTH} characters."
            )

        if raw_val is None or isinstance(raw_val, (bool, int, float)):
            cleaned[key] = raw_val
        elif isinstance(raw_val, str):
            val_str = raw_val.strip()
            if len(val_str) > MAX_TECH_SPEC_STR_VALUE_LENGTH:
                raise TechnicalSpecificationsValidationError(
                    f"Technical specification value for '{key}' exceeds "
                    f"{MAX_TECH_SPEC_STR_VALUE_LENGTH} characters."
                )
            cleaned[key] = val_str or None
        else:
            raise TechnicalSpecificationsValidationError(
                f"Technical specification value for '{key}' must be a scalar "
                "(string, number, boolean, or null); nested objects and arrays are not supported."
            )

    encoded_size = len(json.dumps(cleaned, ensure_ascii=False).encode("utf-8"))
    if encoded_size > MAX_TECH_SPEC_PAYLOAD_BYTES:
        raise TechnicalSpecificationsValidationError(
            f"Technical specifications payload exceeds maximum size of "
            f"{MAX_TECH_SPEC_PAYLOAD_BYTES} bytes."
        )

    return cleaned

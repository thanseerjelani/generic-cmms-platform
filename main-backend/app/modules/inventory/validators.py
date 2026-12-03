"""Domain validation helpers for Parts Inventory quantities and technical specifications."""

from __future__ import annotations

from decimal import Decimal

from app.modules.inventory.exceptions import (
    InvalidQuantityPrecisionError,
    StockPolicyValidationError,
)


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

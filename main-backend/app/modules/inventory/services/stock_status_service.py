"""Dedicated service for deterministic derived stock-status evaluation (Stage I-5).

Reusable across Material catalogue listing, Material detail, Material stock view,
Stock Operations threshold-crossing detection, and Inventory Summary aggregation.

Precedence (evaluated using the Material's UOM decimal precision):
1. ``OUT_OF_STOCK``: quantized on-hand quantity <= 0
2. ``OVER_MAXIMUM``: maximum_quantity exists and on-hand > maximum_quantity
3. ``BELOW_MINIMUM``: minimum_quantity exists and on-hand < minimum_quantity
4. ``LOW_STOCK``: reorder_point exists and on-hand <= reorder_point
5. ``HEALTHY``: none of the above applies (including positive stock with no policy)
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy.sql.elements import ColumnElement

from app.modules.inventory.enums import StockStatus
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure
from app.modules.inventory.repositories.stock_status_sql import stock_status_sql_expression


def quantize_to_uom_precision(value: Decimal, decimal_precision: int) -> Decimal:
    """Normalize a Decimal quantity to the Material's UOM decimal precision."""
    precision = max(0, int(decimal_precision))
    quantum = Decimal("1") if precision == 0 else Decimal(1).scaleb(-precision)
    return value.quantize(quantum, rounding=ROUND_HALF_UP)


class StockStatusService:
    """Stateless domain service computing derived StockStatus in Python and SQL."""

    @staticmethod
    def evaluate(
        *,
        on_hand_quantity: Decimal,
        decimal_precision: int,
        minimum_quantity: Decimal | None = None,
        maximum_quantity: Decimal | None = None,
        reorder_point: Decimal | None = None,
    ) -> StockStatus:
        """Compute deterministic StockStatus using UOM decimal precision."""
        q_on_hand = quantize_to_uom_precision(on_hand_quantity, decimal_precision)
        zero = quantize_to_uom_precision(Decimal("0"), decimal_precision)

        if q_on_hand <= zero:
            return StockStatus.OUT_OF_STOCK

        if maximum_quantity is not None:
            q_max = quantize_to_uom_precision(maximum_quantity, decimal_precision)
            if q_on_hand > q_max:
                return StockStatus.OVER_MAXIMUM

        if minimum_quantity is not None:
            q_min = quantize_to_uom_precision(minimum_quantity, decimal_precision)
            if q_on_hand < q_min:
                return StockStatus.BELOW_MINIMUM

        if reorder_point is not None:
            q_reorder = quantize_to_uom_precision(reorder_point, decimal_precision)
            if q_on_hand <= q_reorder:
                return StockStatus.LOW_STOCK

        return StockStatus.HEALTHY

    @classmethod
    def evaluate_from_policy(
        cls,
        *,
        on_hand_quantity: Decimal,
        stock_policy: StockPolicy | None,
        decimal_precision: int,
    ) -> StockStatus:
        """Compute StockStatus directly from an optional StockPolicy ORM instance."""
        return cls.evaluate(
            on_hand_quantity=on_hand_quantity,
            decimal_precision=decimal_precision,
            minimum_quantity=stock_policy.minimum_quantity if stock_policy is not None else None,
            maximum_quantity=stock_policy.maximum_quantity if stock_policy is not None else None,
            reorder_point=stock_policy.reorder_point if stock_policy is not None else None,
        )

    @staticmethod
    def sql_status_expression(
        *,
        on_hand_col: Any = StockBalance.on_hand_quantity,
        min_col: Any = StockPolicy.minimum_quantity,
        max_col: Any = StockPolicy.maximum_quantity,
        reorder_col: Any = StockPolicy.reorder_point,
        precision_col: Any = UnitOfMeasure.decimal_precision,
    ) -> ColumnElement[str]:
        """Delegate to the repository-layer PostgreSQL CASE expression."""
        return stock_status_sql_expression(
            on_hand_col=on_hand_col,
            min_col=min_col,
            max_col=max_col,
            reorder_col=reorder_col,
            precision_col=precision_col,
        )

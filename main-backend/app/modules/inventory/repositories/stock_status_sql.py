"""PostgreSQL CASE expression for derived StockStatus filtering and aggregation.

Kept in the repositories layer so repositories never import from services, while
mirroring ``StockStatusService.evaluate()`` precedence and UOM rounding identically.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import Numeric, case, cast, func
from sqlalchemy.sql.elements import ColumnElement

from app.modules.inventory.enums import StockStatus
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure


def stock_status_sql_expression(
    *,
    on_hand_col: Any = StockBalance.on_hand_quantity,
    min_col: Any = StockPolicy.minimum_quantity,
    max_col: Any = StockPolicy.maximum_quantity,
    reorder_col: Any = StockPolicy.reorder_point,
    precision_col: Any = UnitOfMeasure.decimal_precision,
) -> ColumnElement[str]:
    """Build PostgreSQL CASE expression evaluating StockStatus with UOM precision."""
    q_on_hand = func.round(cast(func.coalesce(on_hand_col, 0), Numeric), precision_col)
    q_max = func.round(cast(max_col, Numeric), precision_col)
    q_min = func.round(cast(min_col, Numeric), precision_col)
    q_reorder = func.round(cast(reorder_col, Numeric), precision_col)

    return case(
        (q_on_hand <= 0, StockStatus.OUT_OF_STOCK.value),
        (max_col.is_not(None) & (q_on_hand > q_max), StockStatus.OVER_MAXIMUM.value),
        (min_col.is_not(None) & (q_on_hand < q_min), StockStatus.BELOW_MINIMUM.value),
        (reorder_col.is_not(None) & (q_on_hand <= q_reorder), StockStatus.LOW_STOCK.value),
        else_=StockStatus.HEALTHY.value,
    )

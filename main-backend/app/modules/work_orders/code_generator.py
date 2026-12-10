"""Concurrency-safe PostgreSQL sequence generator for Core Work Order numbers.

Generates canonical immutable numbers via ``core.work_order_code_seq``:
``WO-000001``, ``WO-000002``, ...
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def format_work_order_number(sequence_value: int) -> str:
    """Format a positive integer sequence value into ``WO-000001``."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"WO-{sequence_value:06d}"


async def generate_work_order_number(session: AsyncSession) -> str:
    """Atomically fetch the next Work Order number from ``core.work_order_code_seq``."""
    result = await session.scalar(text("SELECT nextval('core.work_order_code_seq')"))
    if result is None:
        raise RuntimeError("Failed to fetch next value from core.work_order_code_seq")
    return format_work_order_number(int(result))

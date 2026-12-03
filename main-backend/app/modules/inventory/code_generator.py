"""Concurrency-safe PostgreSQL sequence generators for Parts Inventory identifiers.

Generates:
- Material Codes via `inventory.material_code_seq`: MAT-000001, MAT-000002, ...
- Transaction Numbers via `inventory.inv_tx_number_seq`: INVTX-000001, INVTX-000002, ...

Minimum 6 digits with leading zeros; values >= 1,000,000 are never truncated.
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def format_material_code(sequence_value: int) -> str:
    """Format a positive integer sequence value into a canonical Material Code."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"MAT-{sequence_value:06d}"


async def generate_material_code(session: AsyncSession) -> str:
    """Atomically fetch the next Material Code from `inventory.material_code_seq`."""
    result = await session.scalar(text("SELECT nextval('inventory.material_code_seq')"))
    if result is None:
        raise RuntimeError("Failed to fetch next value from inventory.material_code_seq")
    return format_material_code(int(result))


def format_transaction_number(sequence_value: int) -> str:
    """Format a positive integer sequence value into a canonical Transaction Number."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"INVTX-{sequence_value:06d}"


async def generate_transaction_number(session: AsyncSession) -> str:
    """Atomically fetch the next Transaction Number from `inventory.inv_tx_number_seq`."""
    result = await session.scalar(text("SELECT nextval('inventory.inv_tx_number_seq')"))
    if result is None:
        raise RuntimeError("Failed to fetch next value from inventory.inv_tx_number_seq")
    return format_transaction_number(int(result))

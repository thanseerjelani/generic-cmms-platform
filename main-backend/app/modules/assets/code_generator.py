"""Asset Code generation utilities.

Generates sequential asset codes using the PostgreSQL sequence `core.asset_code_seq`.
Format: ASSET-000001, ASSET-000002, ..., ASSET-999999, ASSET-1000000.
Minimum 6 digits with leading zeros; numbers >= 1,000,000 are not truncated.
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def format_asset_code(sequence_value: int) -> str:
    """Format an integer sequence value into the standard asset code.

    Args:
        sequence_value: Positive integer from the database sequence.

    Returns:
        Formatted code string (e.g. 'ASSET-000001', 'ASSET-1000000').
    """
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"ASSET-{sequence_value:06d}"


async def generate_asset_code(session: AsyncSession) -> str:
    """Fetch the next value from `core.asset_code_seq` and format it.

    Args:
        session: Active SQLAlchemy async session.

    Returns:
        The next unique asset code string.
    """
    result = await session.scalar(text("SELECT nextval('core.asset_code_seq')"))
    if result is None:
        raise RuntimeError("Failed to fetch next value from core.asset_code_seq")
    return format_asset_code(int(result))

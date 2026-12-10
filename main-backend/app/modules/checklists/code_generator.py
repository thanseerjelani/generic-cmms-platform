"""Concurrency-safe PostgreSQL sequence generator for Checklist Template codes.

Generates canonical immutable Template Codes via ``core.checklist_template_code_seq``:
``CHK-000001``, ``CHK-000002``, ...

Minimum 6 digits with leading zeros; values >= 1,000,000 are never truncated.
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def format_template_code(sequence_value: int) -> str:
    """Format a positive integer sequence value into a canonical Template Code."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"CHK-{sequence_value:06d}"


async def generate_template_code(session: AsyncSession) -> str:
    """Atomically fetch the next Template Code from ``core.checklist_template_code_seq``."""
    result = await session.scalar(text("SELECT nextval('core.checklist_template_code_seq')"))
    if result is None:
        raise RuntimeError("Failed to fetch next value from core.checklist_template_code_seq")
    return format_template_code(int(result))

"""Concurrency-safe PostgreSQL sequence generators for PM Batch and Schedule codes.

Generates canonical immutable codes in schema ``pm``:
- Assignment Batch Codes via ``pm.assignment_batch_code_seq``: ``PMB-000001``, ...
- Asset PM Schedule Codes via ``pm.schedule_code_seq``: ``PMS-000001``, ...
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def format_batch_code(sequence_value: int) -> str:
    """Format a positive integer into a canonical Assignment Batch Code."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"PMB-{sequence_value:06d}"


def format_schedule_code(sequence_value: int) -> str:
    """Format a positive integer into a canonical PM Schedule Code."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"PMS-{sequence_value:06d}"


def format_occurrence_code(sequence_value: int) -> str:
    """Format a positive integer into a canonical PM Occurrence Code."""
    if sequence_value <= 0:
        raise ValueError("Sequence value must be a positive integer.")
    return f"PMO-{sequence_value:06d}"


async def generate_batch_code(session: AsyncSession) -> str:
    """Atomically fetch the next Assignment Batch Code from ``pm.assignment_batch_code_seq``."""
    val = await session.scalar(text("SELECT nextval('pm.assignment_batch_code_seq')"))
    if val is None:
        raise RuntimeError("Failed to fetch next value from pm.assignment_batch_code_seq")
    return format_batch_code(int(val))


async def generate_schedule_code(session: AsyncSession) -> str:
    """Atomically fetch the next PM Schedule Code from ``pm.schedule_code_seq``."""
    val = await session.scalar(text("SELECT nextval('pm.schedule_code_seq')"))
    if val is None:
        raise RuntimeError("Failed to fetch next value from pm.schedule_code_seq")
    return format_schedule_code(int(val))


async def generate_occurrence_code(session: AsyncSession) -> str:
    """Atomically fetch the next PM Occurrence Code from ``pm.occurrence_code_seq``."""
    val = await session.scalar(text("SELECT nextval('pm.occurrence_code_seq')"))
    if val is None:
        raise RuntimeError("Failed to fetch next value from pm.occurrence_code_seq")
    return format_occurrence_code(int(val))

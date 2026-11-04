"""Transaction boundary helpers for the main-backend service.

Use ``atomic()`` when a service-layer operation must succeed or fail as a unit.
Route handlers and repositories should not call ``session.commit()`` directly;
coordinate commits through service-layer ``atomic()`` blocks.
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


@asynccontextmanager
async def atomic(session: AsyncSession) -> AsyncGenerator[AsyncSession, None]:
    """Context manager that commits on clean exit and rolls back on any exception.

    Usage::

        from app.database.transaction import atomic

        async def create_user(session: AsyncSession, data: UserCreate) -> User:
            async with atomic(session):
                user = User(**data.model_dump())
                session.add(user)
            return user  # committed; safe to return

    Nested calls reuse the outer transaction — SQLAlchemy's async session
    tracks savepoint nesting automatically when ``autocommit=False``.
    """
    try:
        yield session
        await session.commit()
    except Exception:
        await session.rollback()
        raise

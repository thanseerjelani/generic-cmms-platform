"""Database engine, session factory and FastAPI dependency for main-backend.

Lifecycle
---------
Call ``init_engine(settings)`` once during application startup and
``await close_engine()`` during shutdown. Both are invoked by the lifespan
context manager in ``app.main``.

Usage in route handlers
-----------------------
Annotate a parameter with ``DbSession`` to receive a request-scoped async
session::

    from app.database.session import DbSession

    @router.get("/example")
    async def get_example(db: DbSession) -> dict:
        result = await db.execute(select(MyModel))
        ...
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING, Annotated

import structlog
from fastapi import Depends
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

if TYPE_CHECKING:
    from app.core.config import Settings

logger = structlog.get_logger(__name__)

# Module-level singletons — initialised once inside the FastAPI lifespan.
_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def _build_engine(settings: Settings) -> AsyncEngine:
    """Create the async SQLAlchemy engine from validated settings.

    Uses Psycopg 3 (``postgresql+psycopg`` dialect). ``prepare_threshold=None``
    disables server-side prepared statements, which is required when running
    behind a connection pooler such as PgBouncer in transaction mode.
    Adjust or remove this setting if no pooler is in use and you want the
    prepared-statement cache.
    """
    return create_async_engine(
        settings.async_database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout,
        pool_pre_ping=True,
        echo=settings.db_echo,
        connect_args={"prepare_threshold": None},
    )


def init_engine(settings: Settings) -> None:
    """Initialise the module-level engine and session factory.

    Must be called exactly once — inside the FastAPI lifespan startup hook.
    Logs only the loggable database target (host/port/db), never credentials.
    """
    global _engine, _session_factory
    _engine = _build_engine(settings)
    _session_factory = async_sessionmaker(
        bind=_engine,
        class_=AsyncSession,
        expire_on_commit=False,  # avoids lazy-load errors after commit
        autoflush=False,
        autocommit=False,
    )
    logger.info("Database engine initialised", target=settings.safe_db_repr())


async def close_engine() -> None:
    """Dispose the connection pool. Called during application shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        logger.info("Database engine disposed")
    _engine = None
    _session_factory = None


def get_engine() -> AsyncEngine:
    """Return the initialised engine or raise ``RuntimeError``."""
    if _engine is None:
        raise RuntimeError("Database engine is not initialised — call init_engine() first.")
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """Return the initialised session factory or raise ``RuntimeError``."""
    if _session_factory is None:
        raise RuntimeError("Session factory is not initialised — call init_engine() first.")
    return _session_factory


@asynccontextmanager
async def get_db_context() -> AsyncGenerator[AsyncSession, None]:
    """Async context manager for a managed session outside FastAPI DI.

    Rolls back and re-raises on any exception; always closes the session.
    Use this in background tasks, CLI scripts and Celery workers::

        async with get_db_context() as session:
            ...
    """
    factory = get_session_factory()
    async with factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def _get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """Yield a request-scoped async session for FastAPI dependency injection.

    The session is created per-request, rolled back on errors, and always closed
    after the response is sent. Do not share sessions across requests.
    """
    factory = get_session_factory()
    async with factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


# Annotated type alias — inject into route parameters for clean signatures.
DbSession = Annotated[AsyncSession, Depends(_get_db_session)]

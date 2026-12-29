"""Async SQLAlchemy engine, session factory, and FastAPI DB dependency for pm-scheduler."""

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
    from app.core.config import PmSettings

logger = structlog.get_logger(__name__)

_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def _build_engine(settings: PmSettings) -> AsyncEngine:
    return create_async_engine(
        settings.async_database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout,
        pool_pre_ping=True,
        echo=settings.db_echo,
        connect_args={"prepare_threshold": None},
    )


def init_engine(settings: PmSettings) -> None:
    """Initialize the module-level async engine and session factory at startup."""
    global _engine, _session_factory
    _engine = _build_engine(settings)
    _session_factory = async_sessionmaker(
        bind=_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
        autocommit=False,
    )
    logger.info("PM Scheduler database engine initialised", target=settings.safe_db_repr())


async def close_engine() -> None:
    """Dispose the database connection pool during shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        logger.info("PM Scheduler database engine disposed")
    _engine = None
    _session_factory = None


def get_engine() -> AsyncEngine:
    """Return the active async engine or raise RuntimeError."""
    if _engine is None:
        raise RuntimeError("PM Scheduler database engine is not initialised.")
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """Return the active async session factory or raise RuntimeError."""
    if _session_factory is None:
        raise RuntimeError("PM Scheduler session factory is not initialised.")
    return _session_factory


@asynccontextmanager
async def get_db_context() -> AsyncGenerator[AsyncSession, None]:
    """Async context manager for database access outside FastAPI request DI."""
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
    """Yield a request-scoped async SQLAlchemy session."""
    factory = get_session_factory()
    async with factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


DbSession = Annotated[AsyncSession, Depends(_get_db_session)]

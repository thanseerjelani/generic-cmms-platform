"""Database engine and async session lifecycle for Notification Service."""

from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import NotificationSettings, get_notification_settings

_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def get_async_engine(settings: NotificationSettings | None = None) -> AsyncEngine:
    """Return or initialize the singleton AsyncEngine for Notification Service."""
    global _engine
    if _engine is None:
        cfg = settings or get_notification_settings()
        _engine = create_async_engine(
            cfg.async_database_url,
            pool_size=cfg.db_pool_size,
            max_overflow=cfg.db_max_overflow,
            pool_timeout=cfg.db_pool_timeout,
            pool_pre_ping=True,
            echo=cfg.db_echo,
        )
    return _engine


def get_session_factory(
    settings: NotificationSettings | None = None,
) -> async_sessionmaker[AsyncSession]:
    """Return or initialize the singleton async sessionmaker."""
    global _session_factory
    if _session_factory is None:
        engine = get_async_engine(settings)
        _session_factory = async_sessionmaker(
            bind=engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )
    return _session_factory


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI request-scoped database session dependency."""
    session_factory = get_session_factory()
    async with session_factory() as session:
        yield session


async def dispose_engine() -> None:
    """Dispose of the database engine on shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None

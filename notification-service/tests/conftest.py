"""Shared pytest fixtures for the Notification Service test suite."""

from __future__ import annotations

import os
import sys

# Windows Proactor loop compatibility with psycopg async
if sys.platform == "win32":
    import asyncio

    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

# Force test database environment variables before any imports
os.environ["NOTIFICATION_POSTGRES_DB"] = "cmms_test"
os.environ["NOTIFICATION_POSTGRES_USER"] = "postgres"
os.environ["NOTIFICATION_POSTGRES_PASSWORD"] = "postgres"
os.environ["NOTIFICATION_POSTGRES_HOST"] = "127.0.0.1"
os.environ["NOTIFICATION_POSTGRES_PORT"] = "5432"
os.environ["NOTIFICATION_APP_ENV"] = "test"
os.environ["NOTIFICATION_LOG_LEVEL"] = "WARNING"

import base64
import secrets

if not os.environ.get("NOTIFICATION_INVITATION_HANDOFF_KEY") and not os.environ.get(
    "INVITATION_HANDOFF_KEY"
):
    _test_key = base64.b64encode(secrets.token_bytes(32)).decode()
    os.environ["NOTIFICATION_INVITATION_HANDOFF_KEY"] = _test_key
    os.environ["INVITATION_HANDOFF_KEY"] = _test_key

from collections.abc import AsyncGenerator

import pytest
from alembic import command
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.modules.notifications.models  # noqa: F401
from app.core.config import NotificationSettings, get_notification_settings
from app.database.session import get_db_session
from app.main import create_app


@pytest.fixture(scope="session")
def test_settings() -> NotificationSettings:
    """Return test notification settings."""
    get_notification_settings.cache_clear()
    return get_notification_settings()


@pytest.fixture(scope="session")
def async_engine(test_settings: NotificationSettings):
    """Session-scoped AsyncEngine for testing against cmms_test."""
    engine = create_async_engine(
        test_settings.async_database_url,
        pool_size=5,
        max_overflow=5,
    )
    yield engine


@pytest.fixture(scope="session", autouse=True)
async def setup_test_schema(async_engine):
    """Ensure notifications schema exists on cmms_test and run alembic upgrade head."""
    async with async_engine.begin() as conn:
        await conn.execute(text("CREATE SCHEMA IF NOT EXISTS notifications;"))

    cfg = Config("notification-service/alembic.ini")
    cfg.set_main_option("script_location", "notification-service/migrations")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture
def session_factory(async_engine) -> async_sessionmaker[AsyncSession]:
    """Provide async sessionmaker bound to test engine."""
    return async_sessionmaker(
        bind=async_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


@pytest.fixture
async def db_session(session_factory) -> AsyncGenerator[AsyncSession, None]:
    """Function-scoped AsyncSession for integration tests."""
    async with session_factory() as session:
        yield session


@pytest.fixture(autouse=True)
async def clean_notifications_tables(db_session: AsyncSession) -> None:
    """Truncate notifications schema tables before each test. Never touches core schema."""
    try:
        await db_session.execute(
            text(
                "TRUNCATE TABLE notifications.notification_jobs, "
                "notifications.inbox_events RESTART IDENTITY CASCADE;"
            )
        )
        await db_session.commit()
    except Exception:
        await db_session.rollback()


@pytest.fixture
async def client(session_factory) -> AsyncGenerator[AsyncClient, None]:
    """Async HTTP client with database session dependency overridden."""
    app = create_app()

    async def _override_get_db_session() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db_session] = _override_get_db_session

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

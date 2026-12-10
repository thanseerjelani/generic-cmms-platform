"""Shared pytest fixtures and DB safety guards for PM Scheduler tests.

Database safety invariant:
- Tests run EXCLUSIVELY against isolated ``cmms_test``.
- ``clean_pm_db`` cleans ONLY ``pm.*`` tables and NEVER deletes, drops, or
  truncates ``core.*``, ``inventory.*``, or ``notifications.*`` tables.
"""

from __future__ import annotations

import os
import sys

os.environ.setdefault("POSTGRES_PASSWORD", "postgres")
os.environ.setdefault("POSTGRES_DB", "cmms_test")
os.environ.setdefault("POSTGRES_USER", "postgres")
os.environ.setdefault("POSTGRES_HOST", "127.0.0.1")
os.environ.setdefault("APP_ENV", "local")
os.environ.setdefault("LOG_LEVEL", "WARNING")
os.environ.setdefault(
    "INTERNAL_SERVICE_API_KEY", "dev-internal-service-key-change-in-production"
)

if sys.platform == "win32":
    import asyncio

    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from collections.abc import AsyncGenerator, AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import PmSettings


def make_pm_test_settings(**overrides: object) -> PmSettings:
    """Create isolated test settings pointing exclusively to ``cmms_test``."""
    defaults: dict[str, object] = {
        "app_env": "local",
        "log_level": "WARNING",
        "postgres_host": "127.0.0.1",
        "postgres_port": 5432,
        "postgres_db": "cmms_test",
        "postgres_user": "postgres",
        "postgres_password": "postgres",
        "main_backend_internal_url": "http://core-test",
        "internal_service_api_key": "dev-internal-service-key-change-in-production",
    }
    defaults.update(overrides)
    return PmSettings(**defaults)  # type: ignore[arg-type]


@pytest.fixture
async def clean_pm_db() -> AsyncIterator[None]:
    """Clean ONLY PM-owned tables in ``cmms_test`` (never mutates Core/Inventory)."""
    settings = make_pm_test_settings()
    db_target = (settings.postgres_db or "").lower()
    if db_target in ("generic_cmms", "generic_cmms_v1") or "test" not in db_target:
        raise RuntimeError(
            f"FATAL SAFETY VIOLATION: Configured DB '{settings.postgres_db}' is protected. "
            "PM Scheduler tests may only run against isolated cmms_test."
        )

    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        actual_db = (await session.execute(text("SELECT current_database();"))).scalar_one().lower()
        if actual_db in ("generic_cmms", "generic_cmms_v1") or "test" not in actual_db:
            raise RuntimeError(
                f"FATAL SAFETY VIOLATION: Connected to protected DB '{actual_db}'."
            )

        for table_name in (
            "inbox_events",
            "outbox_events",
            "schedule_skipped_cycles",
            "occurrence_checkpoint_rules",
            "schedule_occurrences",
            "schedule_checkpoint_rules",
            "assignment_batch_checkpoint_rules",
            "assignment_batch_assets",
            "pm_schedules",
            "assignment_batches",
        ):
            await session.execute(
                text(
                    "DO $$ BEGIN IF EXISTS ("
                    "  SELECT 1 FROM information_schema.tables "
                    f"  WHERE table_schema = 'pm' AND table_name = '{table_name}'"
                    f") THEN DELETE FROM pm.{table_name}; END IF; END $$;"
                )
            )
        await session.commit()

    yield

    await engine.dispose()


@pytest.fixture
async def pm_db_session(clean_pm_db: None) -> AsyncGenerator[AsyncSession, None]:
    """Provide an isolated async session connected to ``cmms_test``."""
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        yield session
    await engine.dispose()

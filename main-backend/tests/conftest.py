"""Shared pytest fixtures for the main-backend test suite.

ENV VARS — must be set before any app module imports
------------------------------------------------------
``app.main`` calls ``app = create_app()`` at module level, which triggers
``get_settings()``. We set the required env vars here — at conftest module
scope, before any test-module imports — so that Settings validation succeeds
without a real database.

Test database strategy
-----------------------
Unit tests and API-layer tests never touch a real database. The session
dependency is replaced with a mock in the ``app_no_db`` fixture. Integration
tests requiring a real database are handled separately.

Fixtures
---------
- ``test_settings``: A Settings instance with test-safe values.
- ``mock_db``: A mock AsyncSession for unit tests.
- ``app_no_db``: FastAPI app with database session dependency mocked out.
- ``client``: Async HTTP client backed by ``app_no_db``.
"""

from __future__ import annotations

# ── Set required env vars BEFORE any app imports ──────────────────────────────
# ``app.main`` contains ``app = create_app()`` at module level, which calls
# ``get_settings()``. pydantic-settings raises if required fields (e.g.
# ``postgres_password``) are missing. Setting defaults here ensures validation
# succeeds during test collection without requiring a real .env file.
import os

os.environ.setdefault("POSTGRES_PASSWORD", "postgres")
os.environ.setdefault("POSTGRES_DB", "cmms_test")
os.environ.setdefault("POSTGRES_USER", "postgres")
os.environ.setdefault("POSTGRES_HOST", "127.0.0.1")
os.environ.setdefault("APP_ENV", "local")
os.environ.setdefault("LOG_LEVEL", "WARNING")
os.environ.setdefault("JWT_SECRET", "ci-test-jwt-secret-not-real-at-least-32-chars-long")

import base64
import secrets

if not os.environ.get("INVITATION_HANDOFF_KEY"):
    os.environ["INVITATION_HANDOFF_KEY"] = base64.b64encode(secrets.token_bytes(32)).decode()

import sys

if sys.platform == "win32":
    import asyncio

    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

# ── App imports (safe after env vars are set) ─────────────────────────────────
from collections.abc import AsyncGenerator, AsyncIterator
from typing import TYPE_CHECKING
from unittest.mock import AsyncMock, MagicMock

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

if TYPE_CHECKING:
    from fastapi import FastAPI

from app.core.config import Settings, get_settings
from app.database.session import _get_db_session
from app.main import create_app


def make_test_settings(**overrides: object) -> Settings:
    """Create a Settings instance with test-safe values.

    Passes keyword arguments directly to the pydantic-settings constructor
    (bypasses env-var lookup for the given fields).
    """
    defaults: dict[str, object] = {
        "app_env": "local",
        "log_level": "WARNING",
        "postgres_host": "127.0.0.1",
        "postgres_port": 5432,
        "postgres_db": "cmms_test",
        "postgres_user": "postgres",
        "postgres_password": "postgres",
        "jwt_secret": "ci-test-jwt-secret-not-real-at-least-32-chars-long",
    }
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


@pytest.fixture(scope="session")
def test_settings() -> Settings:
    """Settings instance suitable for unit tests (no real DB required)."""
    return make_test_settings()


@pytest.fixture
def mock_db() -> AsyncSession:
    """Return an async mock that stands in for a real ``AsyncSession``.

    Covers ``execute``, ``commit``, ``rollback`` and ``close`` so that service
    and repository code can be tested without a live database.
    """
    session = MagicMock(spec=AsyncSession)
    session.execute = AsyncMock()
    session.commit = AsyncMock()
    session.rollback = AsyncMock()
    session.close = AsyncMock()
    session.add = MagicMock()
    return session


@pytest.fixture
def app_no_db() -> FastAPI:
    """FastAPI app instance with the database session dependency mocked out.

    The mock session's ``execute`` returns successfully so that the readiness
    endpoint returns 200 by default. Individual tests that need a failing DB
    can re-override ``_get_db_session`` on the returned app.
    """

    get_settings.cache_clear()
    application = create_app()

    async def _mock_session() -> AsyncGenerator[AsyncSession, None]:
        session = MagicMock(spec=AsyncSession)
        session.execute = AsyncMock(return_value=MagicMock())
        session.commit = AsyncMock()
        session.rollback = AsyncMock()
        session.close = AsyncMock()
        yield session

    application.dependency_overrides[_get_db_session] = _mock_session
    return application


@pytest.fixture
async def client(app_no_db: FastAPI) -> AsyncIterator[AsyncClient]:
    """Async HTTP test client backed by the test FastAPI app (no real DB)."""
    async with AsyncClient(
        transport=ASGITransport(app=app_no_db),
        base_url="http://testserver",
    ) as ac:
        yield ac


@pytest.fixture
async def clean_db() -> AsyncIterator[None]:
    """Clean all dynamic tables in cmms_test and reset installation_setup to NOT_STARTED."""
    settings = make_test_settings()
    # Explicit database safety verification
    db_target = (settings.postgres_db or "").lower()
    if db_target in ("generic_cmms", "generic_cmms_v1") or "test" not in db_target:
        raise RuntimeError(
            f"FATAL SAFETY VIOLATION: Configured database '{settings.postgres_db}' is protected. "
            "Tests may only run against an isolated test database (e.g. cmms_test)."
        )

    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Verify connected database identity from live server
        db_check = await session.execute(text("SELECT current_database();"))
        actual_db = (db_check.scalar_one() or "").lower()
        if actual_db in ("generic_cmms", "generic_cmms_v1") or "test" not in actual_db:
            raise RuntimeError(
                f"FATAL SAFETY VIOLATION: Connected to protected database '{actual_db}'. "
                "Aborting test execution to prevent data mutation."
            )

        await session.execute(
            text(
                "UPDATE core.installation_setup SET state = 'NOT_STARTED', "
                "initial_admin_user_id = NULL, organization_id = NULL, "
                "setup_started_at = NULL, completed_at = NULL WHERE singleton = TRUE;"
            )
        )
        for wo_table in (
            "inbox_events",
            "work_order_status_history",
            "work_order_checklists",
            "work_order_assignments",
            "work_order_origins",
            "work_orders",
        ):
            await session.execute(
                text(
                    "DO $$ BEGIN IF EXISTS ("
                    "  SELECT 1 FROM information_schema.tables "
                    f"  WHERE table_schema = 'core' AND table_name = '{wo_table}'"
                    f") THEN DELETE FROM core.{wo_table}; END IF; END $$;"
                )
            )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checklist_template_checkpoints'"
                ") THEN DELETE FROM core.checklist_template_checkpoints; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checklist_template_groups'"
                ") THEN DELETE FROM core.checklist_template_groups; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checklist_templates'"
                ") THEN UPDATE core.checklist_templates SET current_published_version_id = NULL; "
                "END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checklist_template_versions'"
                ") THEN DELETE FROM core.checklist_template_versions; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checklist_templates'"
                ") THEN DELETE FROM core.checklist_templates; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checkpoint_library_items'"
                ") THEN DELETE FROM core.checkpoint_library_items WHERE is_system = FALSE; "
                "END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'checklist_group_catalog'"
                ") THEN DELETE FROM core.checklist_group_catalog WHERE is_system = FALSE; "
                "END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'material_documents'"
                ") THEN DELETE FROM inventory.material_documents; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'material_compatible_assets'"
                ") THEN DELETE FROM inventory.material_compatible_assets; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'stock_requests'"
                ") THEN DELETE FROM inventory.stock_requests; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'inventory_transactions'"
                ") THEN DELETE FROM inventory.inventory_transactions; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'stock_policies'"
                ") THEN DELETE FROM inventory.stock_policies; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'stock_balances'"
                ") THEN DELETE FROM inventory.stock_balances; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'materials'"
                ") THEN DELETE FROM inventory.materials; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'inventory' AND table_name = 'material_categories'"
                ") THEN DELETE FROM inventory.material_categories; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'document_assets'"
                ") THEN DELETE FROM core.document_assets; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'documents'"
                ") THEN DELETE FROM core.documents; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'assets'"
                ") THEN DELETE FROM core.assets; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'asset_categories'"
                ") THEN DELETE FROM core.asset_categories; END IF; END $$;"
            )
        )
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'asset_attachments'"
                ") THEN DELETE FROM core.asset_attachments; END IF; END $$;"
            )
        )
        await session.execute(text("DELETE FROM core.user_location_scopes;"))
        await session.execute(text("DELETE FROM core.location_attachments;"))
        await session.execute(text("DELETE FROM core.location_team_assignments;"))
        await session.execute(text("DELETE FROM core.locations;"))
        await session.execute(text("DELETE FROM core.file_contents;"))
        await session.execute(text("DELETE FROM core.file_objects;"))
        await session.execute(
            text(
                "DELETE FROM core.location_types WHERE code NOT IN "
                "('SITE', 'PLANT', 'AREA', 'BUILDING', 'FLOOR', 'ZONE', 'ROOM');"
            )
        )
        await session.execute(
            text(
                "UPDATE core.location_types SET is_site_level = TRUE, is_root_type = TRUE, "
                "is_active = TRUE, sort_order = 1 WHERE code = 'SITE';"
            )
        )
        await session.execute(
            text(
                "UPDATE core.location_types SET is_site_level = FALSE, is_root_type = TRUE, "
                "is_active = TRUE, sort_order = 2 WHERE code = 'PLANT';"
            )
        )
        await session.execute(
            text(
                "DELETE FROM core.location_type_transitions; "
                "INSERT INTO core.location_type_transitions (parent_type_id, child_type_id) "
                "SELECT p.id, c.id FROM (VALUES "
                "('SITE', 'PLANT'), ('SITE', 'AREA'), ('SITE', 'BUILDING'), "
                "('PLANT', 'AREA'), ('PLANT', 'BUILDING'), "
                "('AREA', 'BUILDING'), ('AREA', 'FLOOR'), ('AREA', 'ROOM'), ('AREA', 'ZONE'), "
                "('BUILDING', 'FLOOR'), ('BUILDING', 'ROOM'), ('BUILDING', 'ZONE'), "
                "('FLOOR', 'ROOM'), ('ZONE', 'ROOM')"
                ") AS v(p_code, c_code) "
                "JOIN core.location_types p ON p.code = v.p_code "
                "JOIN core.location_types c ON c.code = v.c_code "
                "ON CONFLICT DO NOTHING;"
            )
        )
        await session.execute(text("DELETE FROM core.user_sessions;"))
        await session.execute(text("DELETE FROM core.audit_logs;"))
        await session.execute(text("DELETE FROM core.password_reset_tokens;"))
        await session.execute(
            text(
                "DO $$ BEGIN IF EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'outbox_events'"
                ") THEN DELETE FROM core.outbox_events; END IF; END $$;"
            )
        )
        await session.execute(text("DELETE FROM core.user_invitations;"))
        await session.execute(text("DELETE FROM core.team_memberships;"))
        await session.execute(text("DELETE FROM core.teams;"))
        await session.execute(text("DELETE FROM core.shifts;"))
        await session.execute(text("DELETE FROM core.organization_settings;"))
        await session.execute(text("DELETE FROM core.user_roles;"))
        await session.execute(text("DELETE FROM core.role_permissions WHERE role_id IN (SELECT id FROM core.roles WHERE is_system = FALSE);"))
        await session.execute(text("DELETE FROM core.roles WHERE is_system = FALSE;"))
        await session.execute(text("DELETE FROM core.auth_identities;"))
        await session.execute(text("UPDATE core.organizations SET created_by_user_id = NULL;"))
        await session.execute(text("DELETE FROM core.users;"))
        await session.execute(text("DELETE FROM core.organizations;"))
        await session.commit()

    yield

    await engine.dispose()


@pytest.fixture
async def real_db_client(clean_db: None) -> AsyncIterator[AsyncClient]:
    """Async HTTP test client backed by the real cmms_test database."""
    get_settings.cache_clear()
    application = create_app()

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def _real_session() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            try:
                yield session
            except Exception:
                await session.rollback()
                raise
            finally:
                await session.close()

    application.dependency_overrides[_get_db_session] = _real_session

    async with AsyncClient(
        transport=ASGITransport(app=application),
        base_url="http://testserver",
    ) as ac:
        yield ac

    await engine.dispose()


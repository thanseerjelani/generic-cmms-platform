"""Verification, hardening and concurrency tests for migration 0015 and AM-1.1 requirements."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.assets.code_generator import format_asset_code, generate_asset_code


@pytest.mark.anyio
async def test_migration_0015_schema_and_trimmed_constraint(real_db_client: AsyncClient) -> None:
    """Verify core.asset_categories indexes and trimmed check constraints in cmms_test."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Check index definition includes lower(btrim(name))
        idx_res = await session.execute(
            text(
                "SELECT indexdef FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename = 'asset_categories' "
                "AND indexname = 'uq_asset_categories_org_name_lower';"
            )
        )
        idx_def = idx_res.scalar_one_or_none()
        assert idx_def is not None
        assert "btrim" in idx_def or "trim" in idx_def

        # Check constraint ck_asset_categories_name_trimmed exists
        con_res = await session.execute(
            text(
                "SELECT conname FROM pg_constraint "
                "WHERE conrelid = 'core.asset_categories'::regclass "
                "AND conname = 'ck_asset_categories_name_trimmed';"
            )
        )
        assert con_res.scalar_one_or_none() == "ck_asset_categories_name_trimmed"

    await engine.dispose()


@pytest.mark.anyio
async def test_asset_code_concurrency_and_uniqueness(real_db_client: AsyncClient) -> None:
    """Issue 50 concurrent sequence allocations and verify no duplicates, valid formats."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    num_workers = 50

    async def _allocate() -> str:
        async with session_factory() as session:
            code = await generate_asset_code(session)
            await session.commit()
            return code

    results = await asyncio.gather(*[_allocate() for _ in range(num_workers)])

    assert len(results) == num_workers
    unique_results = set(results)
    assert len(unique_results) == num_workers, "Duplicate asset codes were generated!"

    for code in results:
        assert code.startswith("ASSET-")
        assert len(code) >= 12
        seq_part = int(code.split("-")[1])
        assert seq_part > 0

    await engine.dispose()


@pytest.mark.anyio
async def test_asset_code_formatting_verification() -> None:
    """Verify specific format boundaries per AM-1.1 specification table."""
    assert format_asset_code(1) == "ASSET-000001"
    assert format_asset_code(2) == "ASSET-000002"
    assert format_asset_code(999999) == "ASSET-999999"
    assert format_asset_code(1000000) == "ASSET-1000000"
    assert format_asset_code(1000001) == "ASSET-1000001"


@pytest.mark.anyio
async def test_category_name_normalization_and_whitespace_rejection(
    real_db_client: AsyncClient,
) -> None:
    """Test whitespace-only rejection, trimmed constraint, and case/whitespace duplicates."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Create test organization
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Category Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()

        # 1. Whitespace-only name must be rejected by ck_asset_categories_name_not_empty
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "INSERT INTO core.asset_categories (id, organization_id, name) "
                    "VALUES (:id, :org_id, '   ');"
                ),
                {"id": uuid4(), "org_id": org_id},
            )
            await session.commit()
        await session.rollback()

        # 2. Leading/trailing whitespace raw insert rejected by ck_asset_categories_name_trimmed
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "INSERT INTO core.asset_categories (id, organization_id, name) "
                    "VALUES (:id, :org_id, ' Compressors');"
                ),
                {"id": uuid4(), "org_id": org_id},
            )
            await session.commit()
        await session.rollback()

        # 3. Insert valid category
        await session.execute(
            text(
                "INSERT INTO core.asset_categories (id, organization_id, name) "
                "VALUES (:id, :org_id, 'Compressors');"
            ),
            {"id": uuid4(), "org_id": org_id},
        )
        await session.commit()

        # 4. Duplicate case-insensitive insertion must fail
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "INSERT INTO core.asset_categories (id, organization_id, name) "
                    "VALUES (:id, :org_id, 'compressors');"
                ),
                {"id": uuid4(), "org_id": org_id},
            )
            await session.commit()
        await session.rollback()

        # 5. Same name in different organization must succeed
        org_id_2 = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Org 2', 'Energy', 'US');"
            ),
            {"id": org_id_2},
        )
        await session.execute(
            text(
                "INSERT INTO core.asset_categories (id, organization_id, name) "
                "VALUES (:id, :org_id, 'Compressors');"
            ),
            {"id": uuid4(), "org_id": org_id_2},
        )
        await session.commit()

    await engine.dispose()


@pytest.mark.anyio
async def test_category_archival_and_asset_reference_retention(
    real_db_client: AsyncClient,
) -> None:
    """Verify category archival consistency and foreign key RESTRICT behavior."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Setup organization, category, and asset
        org_id = uuid4()
        cat_id = uuid4()
        asset_id = uuid4()

        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Archival Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.execute(
            text(
                "INSERT INTO core.asset_categories (id, organization_id, name, is_active) "
                "VALUES (:id, :org_id, 'Valves', TRUE);"
            ),
            {"id": cat_id, "org_id": org_id},
        )
        await session.execute(
            text(
                "INSERT INTO core.assets "
                "(id, organization_id, asset_code, name, category_id, asset_level, status) "
                "VALUES (:id, :org_id, 'ASSET-999001', 'Control Valve 01', :cat_id, "
                "'COMPONENT', 'ACTIVE');"
            ),
            {"id": asset_id, "org_id": org_id, "cat_id": cat_id},
        )
        await session.commit()

        # Hard-deleting referenced category must FAIL due to FK RESTRICT
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text("DELETE FROM core.asset_categories WHERE id = :id;"),
                {"id": cat_id},
            )
            await session.commit()
        await session.rollback()

        # Archiving category (is_active=False, archived_at=now) must SUCCEED
        archive_dt = datetime.now(timezone.utc)
        await session.execute(
            text(
                "UPDATE core.asset_categories "
                "SET is_active = FALSE, archived_at = :dt "
                "WHERE id = :id;"
            ),
            {"id": cat_id, "dt": archive_dt},
        )
        await session.commit()

        # Verify asset retains its category association
        res = await session.execute(
            text("SELECT category_id FROM core.assets WHERE id = :id;"),
            {"id": asset_id},
        )
        assert res.scalar_one() == cat_id

    await engine.dispose()


@pytest.mark.anyio
async def test_migration_0015_downgrade_and_reupgrade_safety() -> None:
    """Verify migration 0015 downgrade and re-upgrade cycle is safe and reversible."""
    import subprocess
    import sys

    # Downgrade 0015 -> 0014
    downgrade_cmd = [
        sys.executable,
        "-m",
        "alembic",
        "downgrade",
        "-1",
    ]
    res_down = subprocess.run(
        downgrade_cmd,
        cwd="main-backend",
        capture_output=True,
        text=True,
        env={"POSTGRES_DB": "cmms_test", **dict(subprocess.os.environ)},
    )
    assert res_down.returncode == 0, f"Downgrade failed: {res_down.stderr}"

    # Re-upgrade 0014 -> 0015
    upgrade_cmd = [
        sys.executable,
        "-m",
        "alembic",
        "upgrade",
        "head",
    ]
    res_up = subprocess.run(
        upgrade_cmd,
        cwd="main-backend",
        capture_output=True,
        text=True,
        env={"POSTGRES_DB": "cmms_test", **dict(subprocess.os.environ)},
    )
    assert res_up.returncode == 0, f"Re-upgrade failed: {res_up.stderr}"

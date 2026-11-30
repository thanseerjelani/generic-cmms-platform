"""Tests for Alembic migration 0017 (is_system_defined on core.asset_categories)."""

from __future__ import annotations

from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.assets.services.category_service import SYSTEM_ASSET_CATEGORIES


@pytest.mark.anyio
async def test_migration_0017_schema_and_system_defined_column() -> None:
    """Verify is_system_defined column exists on core.asset_categories and defaults to FALSE."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    cat_id = uuid4()

    async with session_factory() as session:
        # 1. Setup organization
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Migration 0017 Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )

        # 2. Insert standard customer category without specifying is_system_defined
        await session.execute(
            text(
                "INSERT INTO core.asset_categories "
                "(id, organization_id, name, description, is_active, created_at, updated_at) "
                "VALUES ("
                "  :id, :org_id, 'Custom Conveyors', 'Customer category', TRUE, now(), now()"
                ");"
            ),
            {"id": cat_id, "org_id": org_id},
        )
        await session.commit()

        # 3. Verify is_system_defined defaulted to FALSE
        res = await session.execute(
            text("SELECT is_system_defined FROM core.asset_categories WHERE id = :id"),
            {"id": cat_id},
        )
        is_sys = res.scalar_one()
        assert is_sys is False

        # 4. Insert system-defined category explicitly with is_system_defined = TRUE
        sys_cat_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.asset_categories ("
                "  id, organization_id, name, description, is_active, is_system_defined, "
                "  created_at, updated_at"
                ") VALUES ("
                "  :id, :org_id, 'Compressors & Pneumatics', 'Air compressors', TRUE, TRUE, "
                "  now(), now()"
                ");"
            ),
            {"id": sys_cat_id, "org_id": org_id},
        )
        await session.commit()

        res_sys = await session.execute(
            text("SELECT is_system_defined FROM core.asset_categories WHERE id = :id"),
            {"id": sys_cat_id},
        )
        assert res_sys.scalar_one() is True

    await engine.dispose()


@pytest.mark.anyio
async def test_system_category_provisioning_idempotency_and_adoption() -> None:
    """Verify provision_system_categories adopts existing same-named categories,

    creates missing ones, and is safely idempotent on re-execution.
    """
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    pre_existing_cat_id = uuid4()

    async with session_factory() as session:
        # 1. Setup organization
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Provisioning Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )

        # 2. Simulate pre-existing customer category with same name, custom description
        await session.execute(
            text(
                "INSERT INTO core.asset_categories ("
                "  id, organization_id, name, description, is_active, is_system_defined, "
                "  created_at, updated_at"
                ") VALUES ("
                "  :id, :org_id, 'Production Machinery', 'Customized CNC lines description', "
                "  TRUE, FALSE, now(), now()"
                ");"
            ),
            {"id": pre_existing_cat_id, "org_id": org_id},
        )
        await session.commit()

    # 3. Run CategoryService.provision_system_categories
    from app.modules.assets.repositories.category_repository import CategoryRepository
    from app.modules.assets.services.category_service import CategoryService

    async with session_factory() as session:
        repo = CategoryRepository(session)
        service = CategoryService(repo)
        provisioned = await service.provision_system_categories(org_id)

        # Must have exactly 5 system categories
        assert len(provisioned) == 5

    # 4. Verify in DB
    async with session_factory() as session:
        res = await session.execute(
            text(
                "SELECT id, name, description, is_system_defined, is_active "
                "FROM core.asset_categories WHERE organization_id = :org_id ORDER BY name ASC"
            ),
            {"org_id": org_id},
        )
        rows = res.fetchall()
        assert len(rows) == 5

        # Check that pre-existing was adopted: is_system_defined is True, description preserved
        adopted = next(r for r in rows if r[1] == "Production Machinery")
        assert adopted[0] == pre_existing_cat_id
        assert adopted[2] == "Customized CNC lines description"
        assert adopted[3] is True

        # Check all other 4 are system-defined
        expected_names = {c["name"] for c in SYSTEM_ASSET_CATEGORIES}
        db_names = {r[1] for r in rows}
        assert db_names == expected_names
        for r in rows:
            assert r[3] is True  # is_system_defined
            assert r[4] is True  # is_active

    # 5. Idempotent re-run: re-running provisioning does not duplicate or alter anything
    async with session_factory() as session:
        repo = CategoryRepository(session)
        service = CategoryService(repo)
        provisioned_second = await service.provision_system_categories(org_id)
        assert len(provisioned_second) == 5

    async with session_factory() as session:
        res2 = await session.execute(
            text("SELECT count(*) FROM core.asset_categories WHERE organization_id = :org_id"),
            {"org_id": org_id},
        )
        assert res2.scalar_one() == 5

    await engine.dispose()

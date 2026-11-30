"""Verification and database integrity tests for migration 0014 (Asset Management Foundation)."""

from __future__ import annotations

from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.assets.code_generator import generate_asset_code


@pytest.mark.anyio
async def test_migration_0014_schema_and_constraints(real_db_client: AsyncClient) -> None:
    """Verify core.asset_code_seq, tables, columns, indexes, and constraints in cmms_test."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Verify sequence exists
        seq_res = await session.execute(
            text(
                "SELECT sequence_name FROM information_schema.sequences "
                "WHERE sequence_schema = 'core' AND sequence_name = 'asset_code_seq';"
            )
        )
        assert seq_res.scalar_one_or_none() == "asset_code_seq"

        # 2. Verify tables exist
        tables_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name IN ('asset_categories', 'assets');"
            )
        )
        tables = set(tables_res.scalars().all())
        assert "asset_categories" in tables
        assert "assets" in tables

        # 3. Verify asset_categories columns
        cat_cols_res = await session.execute(
            text(
                "SELECT column_name, is_nullable FROM information_schema.columns "
                "WHERE table_schema = 'core' AND table_name = 'asset_categories';"
            )
        )
        cat_cols = {row[0]: row[1] for row in cat_cols_res.fetchall()}
        expected_cat_cols = {
            "id": "NO",
            "organization_id": "NO",
            "name": "NO",
            "description": "YES",
            "is_active": "NO",
            "created_at": "NO",
            "updated_at": "NO",
            "archived_at": "YES",
        }
        for col_name, is_null in expected_cat_cols.items():
            assert col_name in cat_cols, f"Missing category column: {col_name}"
            assert cat_cols[col_name] == is_null, f"Category column {col_name} nullable mismatch"

        # 4. Verify assets columns
        asset_cols_res = await session.execute(
            text(
                "SELECT column_name, is_nullable FROM information_schema.columns "
                "WHERE table_schema = 'core' AND table_name = 'assets';"
            )
        )
        asset_cols = {row[0]: row[1] for row in asset_cols_res.fetchall()}
        expected_asset_cols = {
            "id": "NO",
            "organization_id": "NO",
            "asset_code": "NO",
            "name": "NO",
            "description": "YES",
            "category_id": "YES",
            "asset_level": "NO",
            "status": "NO",
            "parent_asset_id": "YES",
            "location_id": "YES",
            "department_id": "YES",
            "manufacturer": "YES",
            "model": "YES",
            "serial_number": "YES",
            "year_of_manufacture": "YES",
            "criticality_rating": "YES",
            "installation_date": "YES",
            "commissioning_date": "YES",
            "last_maintenance_date": "YES",
            "next_maintenance_date": "YES",
            "maintenance_type": "YES",
            "planned_production_time_hours": "YES",
            "ideal_cycle_time_minutes": "YES",
            "design_capacity": "YES",
            "capacity_unit": "YES",
            "technical_specifications": "YES",
            "created_by_user_id": "YES",
            "updated_by_user_id": "YES",
            "created_at": "NO",
            "updated_at": "NO",
            "archived_at": "YES",
        }
        for col_name, is_null in expected_asset_cols.items():
            assert col_name in asset_cols, f"Missing asset column: {col_name}"
            assert asset_cols[col_name] == is_null, f"Asset column {col_name} nullable mismatch"

        # 5. Verify indexes
        idx_res = await session.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename IN ('asset_categories', 'assets');"
            )
        )
        indexes = set(idx_res.scalars().all())
        assert "uq_asset_categories_org_name_lower" in indexes
        assert "ix_asset_categories_organization_id" in indexes
        assert "uq_assets_asset_code_lower" in indexes
        assert "ix_assets_organization_id" in indexes
        assert "ix_assets_category_id" in indexes
        assert "ix_assets_parent_asset_id" in indexes
        assert "ix_assets_location_id" in indexes
        assert "ix_assets_department_id" in indexes
        assert "ix_assets_status" in indexes
        assert "ix_assets_asset_level" in indexes
        assert "ix_assets_criticality_rating" in indexes
        assert "ix_assets_archived_at" in indexes

    await engine.dispose()


@pytest.mark.anyio
async def test_asset_categories_case_insensitive_uniqueness(real_db_client: AsyncClient) -> None:
    """Verify that asset categories enforce case-insensitive uniqueness per organization."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Create test organization
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()

        # Insert first category
        cat_id1 = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.asset_categories (id, organization_id, name) "
                "VALUES (:id, :org_id, 'Pumps');"
            ),
            {"id": cat_id1, "org_id": org_id},
        )
        await session.commit()

        # Duplicate case-insensitive insertion must fail
        cat_id2 = uuid4()
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "INSERT INTO core.asset_categories (id, organization_id, name) "
                    "VALUES (:id, :org_id, 'pumps');"
                ),
                {"id": cat_id2, "org_id": org_id},
            )
            await session.commit()
        await session.rollback()

    await engine.dispose()


@pytest.mark.anyio
async def test_asset_code_generator_and_constraints(real_db_client: AsyncClient) -> None:
    """Verify sequence code generator integration and asset check constraints."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Create test organization
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Test Org Assets', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()

        # Generate asset code using sequence
        code1 = await generate_asset_code(session)
        assert code1.startswith("ASSET-")
        assert len(code1) == 12

        # Insert valid asset
        asset_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.assets "
                "(id, organization_id, asset_code, name, asset_level, status) "
                "VALUES (:id, :org_id, :code, 'Turbine 01', 'EQUIPMENT', 'ACTIVE');"
            ),
            {"id": asset_id, "org_id": org_id, "code": code1},
        )
        await session.commit()

        # Check constraint: Self-parenting must fail
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text("UPDATE core.assets SET parent_asset_id = id WHERE id = :id;"),
                {"id": asset_id},
            )
            await session.commit()
        await session.rollback()

        # Check constraint: Invalid status must fail
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text("UPDATE core.assets SET status = 'INVALID_STATUS' WHERE id = :id;"),
                {"id": asset_id},
            )
            await session.commit()
        await session.rollback()

        # Check constraint: Invalid asset_level must fail
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text("UPDATE core.assets SET asset_level = 'FACTORY' WHERE id = :id;"),
                {"id": asset_id},
            )
            await session.commit()
        await session.rollback()

        # Check constraint: Capacity unit required when design_capacity provided
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "UPDATE core.assets SET design_capacity = 100.0, capacity_unit = NULL "
                    "WHERE id = :id;"
                ),
                {"id": asset_id},
            )
            await session.commit()
        await session.rollback()

        # Check constraint: Negative performance metric must fail
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text("UPDATE core.assets SET planned_production_time_hours = -5.0 WHERE id = :id;"),
                {"id": asset_id},
            )
            await session.commit()
        await session.rollback()

    await engine.dispose()

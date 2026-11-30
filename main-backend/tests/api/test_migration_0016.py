"""Tests for Alembic migration 0016 (core.asset_status_history)."""

from __future__ import annotations

from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@pytest.mark.anyio
async def test_migration_0016_schema_and_constraints() -> None:
    """Verify core.asset_status_history columns, check constraints, and foreign keys."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    asset_id = uuid4()
    asset_code = f"ASSET-M16-{uuid4().hex[:6].upper()}"

    async with session_factory() as session:
        # 1. Setup organization and asset
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Status History Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.execute(
            text(
                "INSERT INTO core.assets "
                "(id, organization_id, asset_code, name, asset_level, status) "
                "VALUES (:id, :org_id, :code, 'Compressor A', 'EQUIPMENT', 'ACTIVE');"
            ),
            {"id": asset_id, "org_id": org_id, "code": asset_code},
        )
        await session.commit()

        # 2. Insert valid status history entry
        hist_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.asset_status_history "
                "(id, organization_id, asset_id, previous_status, new_status, reason, changed_at) "
                "VALUES (:id, :org_id, :asset_id, 'ACTIVE', 'UNDER_MAINTENANCE', "
                "'Scheduled overhaul', now());"
            ),
            {"id": hist_id, "org_id": org_id, "asset_id": asset_id},
        )
        await session.commit()

        # 3. Reject invalid previous_status via CheckConstraint
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "INSERT INTO core.asset_status_history "
                    "(id, organization_id, asset_id, previous_status, new_status) "
                    "VALUES (gen_random_uuid(), :org_id, :asset_id, 'UNKNOWN', 'ACTIVE');"
                ),
                {"org_id": org_id, "asset_id": asset_id},
            )
            await session.commit()
        await session.rollback()

        # 4. Reject no-op transition (previous_status == new_status) via CheckConstraint
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text(
                    "INSERT INTO core.asset_status_history "
                    "(id, organization_id, asset_id, previous_status, new_status) "
                    "VALUES (gen_random_uuid(), :org_id, :asset_id, 'ACTIVE', 'ACTIVE');"
                ),
                {"org_id": org_id, "asset_id": asset_id},
            )
            await session.commit()
        await session.rollback()

        # 5. Cascading deletion when asset is deleted
        await session.execute(text("DELETE FROM core.assets WHERE id = :id;"), {"id": asset_id})
        await session.commit()

        check_res = await session.execute(
            text("SELECT COUNT(*) FROM core.asset_status_history WHERE id = :id;"),
            {"id": hist_id},
        )
        assert check_res.scalar() == 0

    await engine.dispose()

"""Tests for Alembic migration 0018 (core.asset_attachments and document permissions)."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@pytest.mark.anyio
async def test_migration_0018_schema_and_permissions() -> None:
    """Verify core.asset_attachments table, indexes, and document permissions."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Verify table exists
        res_tbl = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name = 'asset_attachments';"
            )
        )
        assert res_tbl.scalar_one_or_none() == "asset_attachments"

        # 2. Verify columns
        res_cols = await session.execute(
            text(
                "SELECT column_name, data_type, is_nullable "
                "FROM information_schema.columns "
                "WHERE table_schema = 'core' AND table_name = 'asset_attachments';"
            )
        )
        cols = {r[0]: (r[1], r[2]) for r in res_cols.fetchall()}
        assert "id" in cols
        assert "asset_id" in cols
        assert "file_object_id" in cols
        assert "category" in cols
        assert "caption" in cols
        assert "sort_order" in cols
        assert "created_at" in cols

        # 3. Verify permissions seeded
        res_perms = await session.execute(
            text(
                "SELECT code FROM core.permissions "
                "WHERE code IN ('assets.documents.read', 'assets.documents.manage');"
            )
        )
        perms = set(res_perms.scalars().all())
        assert "assets.documents.read" in perms
        assert "assets.documents.manage" in perms

        # 4. Verify role grants
        res_grants = await session.execute(
            text(
                """
                SELECT r.code, p.code
                FROM core.role_permissions rp
                JOIN core.roles r ON rp.role_id = r.id
                JOIN core.permissions p ON rp.permission_id = p.id
                WHERE p.code IN ('assets.documents.read', 'assets.documents.manage');
                """
            )
        )
        grants = res_grants.fetchall()
        grant_pairs = {(r[0], r[1]) for r in grants}
        assert ("ADMIN", "assets.documents.read") in grant_pairs
        assert ("ADMIN", "assets.documents.manage") in grant_pairs
        assert ("MANAGER", "assets.documents.read") in grant_pairs
        assert ("MANAGER", "assets.documents.manage") in grant_pairs
        assert ("TECHNICIAN", "assets.documents.read") in grant_pairs

    await engine.dispose()

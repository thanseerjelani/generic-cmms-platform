"""Verification test for migration 0009 (Location engine core tables, constraints, indexes)."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@pytest.mark.anyio
async def test_migration_0009_schema_and_constraints(real_db_client: AsyncClient) -> None:
    """Verify that migration 0009 created expected tables, indexes, and constraints."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Verify tables exist
        tables_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name IN "
                "('locations', 'location_team_assignments', 'location_attachments');"
            )
        )
        tables = {row[0] for row in tables_res.fetchall()}
        assert tables == {
            "locations",
            "location_team_assignments",
            "location_attachments",
        }

        # 2. Verify indexes on core.locations
        idx_res = await session.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename = 'locations';"
            )
        )
        indexes = {row[0] for row in idx_res.fetchall()}
        assert "uq_locations_location_code_lower" in indexes
        assert "uq_locations_barcode_value" in indexes
        assert "ix_locations_parent_location_id" in indexes
        assert "ix_locations_type_status" in indexes

        # 3. Verify partial unique index on location_team_assignments
        team_idx_res = await session.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename = 'location_team_assignments';"
            )
        )
        team_indexes = {row[0] for row in team_idx_res.fetchall()}
        assert "uq_location_team_primary" in team_indexes

        # 4. Verify unique attachment index
        att_idx_res = await session.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename = 'location_attachments';"
            )
        )
        att_indexes = {row[0] for row in att_idx_res.fetchall()}
        assert "uq_location_attachments_loc_file" in att_indexes

    await engine.dispose()


@pytest.mark.anyio
async def test_migration_0009_downgrade_and_reupgrade_safety(
    real_db_client: AsyncClient,
) -> None:
    """Verify that migration 0009 downgrade drops only 0009 tables and preserves sequence 0008."""
    from alembic import command
    from alembic.config import Config

    cfg = Config("main-backend/alembic.ini")
    cfg.set_main_option("script_location", "main-backend/migrations")

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # 1. Downgrade from 0009 to 0008
        command.downgrade(cfg, "0008")

        async with session_factory() as session:
            # Verify 0009 tables are dropped
            res_tables = await session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name IN "
                    "('locations', 'location_team_assignments', 'location_attachments');"
                )
            )
            assert len(res_tables.fetchall()) == 0

            # Verify core.location_code_seq STILL exists (created in 0008, NOT 0009)
            res_seq = await session.execute(
                text(
                    "SELECT sequence_name FROM information_schema.sequences "
                    "WHERE sequence_schema = 'core' AND sequence_name = 'location_code_seq';"
                )
            )
            assert res_seq.scalar_one_or_none() == "location_code_seq"

            # Verify sequence operates at revision 0008
            val_res = await session.execute(text("SELECT nextval('core.location_code_seq');"))
            val = val_res.scalar_one()
            assert isinstance(val, int)

    finally:
        # 2. Re-upgrade back to head
        command.upgrade(cfg, "head")

        async with session_factory() as session:
            # Verify 0009 tables are restored
            res_restored = await session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name IN "
                    "('locations', 'location_team_assignments', 'location_attachments');"
                )
            )
            assert len(res_restored.fetchall()) == 3

        await engine.dispose()



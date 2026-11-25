"""Verification and safety tests for migration 0012 (Core Transactional Outbox Events)."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@pytest.mark.anyio
async def test_migration_0012_outbox_schema_and_indexes(real_db_client: AsyncClient) -> None:
    """Verify core.outbox_events table, constraints, and partial indexes exist in cmms_test."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Verify table exists
        table_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name = 'outbox_events';"
            )
        )
        assert table_res.scalar_one_or_none() == "outbox_events"

        # 2. Verify all columns
        cols_res = await session.execute(
            text(
                "SELECT column_name, data_type, is_nullable "
                "FROM information_schema.columns "
                "WHERE table_schema = 'core' AND table_name = 'outbox_events';"
            )
        )
        cols = {row[0]: (row[1], row[2]) for row in cols_res.fetchall()}

        expected_columns = {
            "id": "NO",
            "event_type": "NO",
            "event_version": "NO",
            "aggregate_type": "NO",
            "aggregate_id": "NO",
            "organization_id": "YES",
            "payload": "NO",
            "metadata": "NO",
            "correlation_id": "YES",
            "status": "NO",
            "attempts": "NO",
            "available_at": "NO",
            "locked_at": "YES",
            "locked_by": "YES",
            "created_at": "NO",
            "published_at": "YES",
            "last_error": "YES",
        }
        for col_name, is_null in expected_columns.items():
            assert col_name in cols, f"Missing column: {col_name}"
            assert cols[col_name][1] == is_null, f"Nullability mismatch for {col_name}"

        # 3. Verify status check constraint
        ck_res = await session.execute(
            text(
                "SELECT conname, pg_get_constraintdef(oid) "
                "FROM pg_constraint "
                "WHERE conrelid = 'core.outbox_events'::regclass AND contype = 'c';"
            )
        )
        ck_row = ck_res.first()
        assert ck_row is not None
        ck_clause = ck_row[1]
        assert "PENDING" in ck_clause
        assert "PROCESSING" in ck_clause
        assert "PUBLISHED" in ck_clause
        assert "FAILED" in ck_clause

        # 4. Verify indexes
        idx_res = await session.execute(
            text(
                "SELECT indexname, indexdef FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename = 'outbox_events';"
            )
        )
        indexes = {row[0]: row[1] for row in idx_res.fetchall()}

        assert "pk_outbox_events" in indexes
        assert "idx_outbox_events_pending" in indexes
        assert "WHERE ((status)::text = 'PENDING'::text)" in indexes["idx_outbox_events_pending"]
        assert "idx_outbox_events_processing" in indexes
        assert "WHERE ((status)::text = 'PROCESSING'::text)" in indexes["idx_outbox_events_processing"]
        assert "idx_outbox_events_correlation" in indexes
        assert "idx_outbox_events_aggregate" in indexes

    await engine.dispose()

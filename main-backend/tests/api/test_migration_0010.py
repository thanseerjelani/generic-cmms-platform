"""Verification test for migration 0010 (User Location Scopes & Scope Management Permission)."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@pytest.mark.anyio
async def test_migration_0010_schema_and_permissions(real_db_client: AsyncClient) -> None:
    """Verify core.user_location_scopes table, constraints, indexes, and permission grant."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Verify user_location_scopes table exists
        table_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name = 'user_location_scopes';"
            )
        )
        assert table_res.scalar_one_or_none() == "user_location_scopes"

        # 2. Verify table columns
        cols_res = await session.execute(
            text(
                "SELECT column_name, data_type, is_nullable "
                "FROM information_schema.columns "
                "WHERE table_schema = 'core' AND table_name = 'user_location_scopes' "
                "ORDER BY ordinal_position;"
            )
        )
        cols = {row[0]: (row[1], row[2]) for row in cols_res.fetchall()}
        assert "user_id" in cols
        assert cols["user_id"][1] == "NO"
        assert "location_id" in cols
        assert cols["location_id"][1] == "NO"
        assert "created_at" in cols
        assert cols["created_at"][1] == "NO"
        assert "created_by_user_id" in cols
        assert cols["created_by_user_id"][1] == "YES"

        # 3. Verify composite primary key
        pk_res = await session.execute(
            text(
                "SELECT kcu.column_name "
                "FROM information_schema.table_constraints tc "
                "JOIN information_schema.key_column_usage kcu "
                "  ON tc.constraint_name = kcu.constraint_name "
                "WHERE tc.table_schema = 'core' AND tc.table_name = 'user_location_scopes' "
                "  AND tc.constraint_type = 'PRIMARY KEY' "
                "ORDER BY kcu.ordinal_position;"
            )
        )
        pk_cols = [row[0] for row in pk_res.fetchall()]
        assert pk_cols == ["user_id", "location_id"]

        # 4. Verify indexes
        idx_res = await session.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE schemaname = 'core' AND tablename = 'user_location_scopes';"
            )
        )
        indexes = {row[0] for row in idx_res.fetchall()}
        assert "ix_user_location_scopes_user" in indexes
        assert "ix_user_location_scopes_location" in indexes

        # 5. Verify foreign key constraints and delete rules
        fk_res = await session.execute(
            text(
                "SELECT kcu.column_name, ccu.table_name, rc.delete_rule "
                "FROM information_schema.table_constraints tc "
                "JOIN information_schema.key_column_usage kcu "
                "  ON tc.constraint_name = kcu.constraint_name "
                "JOIN information_schema.referential_constraints rc "
                "  ON tc.constraint_name = rc.constraint_name "
                "JOIN information_schema.constraint_column_usage ccu "
                "  ON rc.unique_constraint_name = ccu.constraint_name "
                "WHERE tc.table_schema = 'core' AND tc.table_name = 'user_location_scopes';"
            )
        )
        fks = {row[0]: (row[1], row[2]) for row in fk_res.fetchall()}
        assert fks["user_id"] == ("users", "CASCADE")
        assert fks["location_id"] == ("locations", "CASCADE")
        assert fks["created_by_user_id"] == ("users", "SET NULL")

        # 6. Verify permission locations.manage_scopes definition
        perm_res = await session.execute(
            text(
                "SELECT code, module_code, resource_code, action_code, "
                "       description, assignable_to_custom_roles "
                "FROM core.permissions WHERE code = 'locations.manage_scopes';"
            )
        )
        perm = perm_res.fetchone()
        assert perm is not None
        assert perm[0] == "locations.manage_scopes"
        assert perm[1] == "LOCATIONS"
        assert perm[2] == "location_scopes"
        assert perm[3] == "manage"
        assert perm[5] is False  # assignable_to_custom_roles = FALSE

        # 7. Verify permission granted exclusively to ADMIN
        grants_res = await session.execute(
            text(
                "SELECT r.code "
                "FROM core.role_permissions rp "
                "JOIN core.roles r ON rp.role_id = r.id "
                "JOIN core.permissions p ON rp.permission_id = p.id "
                "WHERE p.code = 'locations.manage_scopes';"
            )
        )
        grant_roles = {row[0] for row in grants_res.fetchall()}
        assert grant_roles == {"ADMIN"}

        # 8. Verify existing users have 0 automatic scopes (GLOBAL access preserved)
        scopes_count_res = await session.execute(
            text("SELECT count(*) FROM core.user_location_scopes;")
        )
        assert scopes_count_res.scalar_one() == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_migration_0010_downgrade_and_reupgrade_safety(
    real_db_client: AsyncClient,
) -> None:
    """Verify that migration 0010 downgrade and re-upgrade are fully reversible and safe."""
    from alembic import command
    from alembic.config import Config

    cfg = Config("main-backend/alembic.ini")
    cfg.set_main_option("script_location", "main-backend/migrations")

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # 1. Downgrade from 0010 to 0009
        command.downgrade(cfg, "0009")

        async with session_factory() as session:
            # Verify user_location_scopes is dropped
            table_res = await session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name = 'user_location_scopes';"
                )
            )
            assert table_res.scalar_one_or_none() is None

            # Verify locations.manage_scopes permission is deleted
            perm_res = await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code = 'locations.manage_scopes';"
                )
            )
            assert perm_res.scalar_one() == 0

            # Verify Phase 2 and Phase 1 tables remain intact at 0009
            res_tables = await session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name IN ("
                    "  'locations', 'location_team_assignments', 'location_attachments',"
                    "  'location_types', 'location_type_transitions', "
                    "  'file_objects', 'file_contents'"
                    ");"
                )
            )
            assert len(res_tables.fetchall()) == 7

            # Verify sequence still exists at 0009
            seq_res = await session.execute(
                text(
                    "SELECT sequence_name FROM information_schema.sequences "
                    "WHERE sequence_schema = 'core' AND sequence_name = 'location_code_seq';"
                )
            )
            assert seq_res.scalar_one_or_none() == "location_code_seq"

    finally:
        # 2. Re-upgrade back to head
        command.upgrade(cfg, "head")

        async with session_factory() as session:
            # Verify user_location_scopes table restored
            table_restored = await session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name = 'user_location_scopes';"
                )
            )
            assert table_restored.scalar_one_or_none() == "user_location_scopes"

            # Verify permission restored and granted to ADMIN
            perm_restored = await session.execute(
                text(
                    "SELECT r.code "
                    "FROM core.role_permissions rp "
                    "JOIN core.roles r ON rp.role_id = r.id "
                    "JOIN core.permissions p ON rp.permission_id = p.id "
                    "WHERE p.code = 'locations.manage_scopes';"
                )
            )
            assert {row[0] for row in perm_restored.fetchall()} == {"ADMIN"}

        await engine.dispose()

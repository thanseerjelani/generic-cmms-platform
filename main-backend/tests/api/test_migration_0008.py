"""Verification test for migration 0008 (Locations and File Storage foundation)."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@pytest.mark.anyio
async def test_migration_0008_schema_and_seeds(real_db_client: AsyncClient) -> None:
    """Verify that migration 0008 created expected tables, constraints, sequence, and seed data."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Verify tables exist
        tables_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name IN "
                "('location_types', 'location_type_transitions', 'file_objects', 'file_contents');"
            )
        )
        tables = {row[0] for row in tables_res.fetchall()}
        assert tables == {
            "location_types",
            "location_type_transitions",
            "file_objects",
            "file_contents",
        }

        # 2. Verify sequence exists
        seq_res = await session.execute(
            text(
                "SELECT sequence_name FROM information_schema.sequences "
                "WHERE sequence_schema = 'core' AND sequence_name = 'location_code_seq';"
            )
        )
        assert seq_res.scalar_one_or_none() == "location_code_seq"

        # 3. Verify seeded location types
        types_res = await session.execute(
            text(
                "SELECT code, name, is_site_level, is_root_type "
                "FROM core.location_types ORDER BY sort_order;"
            )
        )
        types_data = {
            row[0]: {
                "name": row[1],
                "is_site_level": row[2],
                "is_root_type": row[3],
            }
            for row in types_res.fetchall()
        }

        assert "SITE" in types_data
        assert types_data["SITE"]["is_site_level"] is True
        assert types_data["SITE"]["is_root_type"] is True

        assert "PLANT" in types_data
        assert types_data["PLANT"]["is_site_level"] is False
        assert types_data["PLANT"]["is_root_type"] is True

        assert "ROOM" in types_data
        assert types_data["ROOM"]["is_root_type"] is False

        expected_types = {"SITE", "PLANT", "AREA", "BUILDING", "FLOOR", "ZONE", "ROOM"}
        assert set(types_data.keys()) == expected_types

        # 4. Verify seeded transitions count
        trans_res = await session.execute(
            text(
                "SELECT p.code, c.code "
                "FROM core.location_type_transitions t "
                "JOIN core.location_types p ON t.parent_type_id = p.id "
                "JOIN core.location_types c ON t.child_type_id = c.id;"
            )
        )
        transitions = {(row[0], row[1]) for row in trans_res.fetchall()}
        assert len(transitions) == 14
        assert ("SITE", "PLANT") in transitions
        assert ("SITE", "BUILDING") in transitions
        assert ("BUILDING", "FLOOR") in transitions
        assert ("FLOOR", "ROOM") in transitions
        assert ("ZONE", "ROOM") in transitions

        # 5. Verify 15 permissions
        perm_res = await session.execute(
            text(
                "SELECT code FROM core.permissions "
                "WHERE code LIKE 'locations.%' OR code = 'location_types.manage';"
            )
        )
        seeded_perms = {row[0] for row in perm_res.fetchall()}
        expected_perms = {
            "locations.read",
            "locations.create",
            "locations.update",
            "locations.move",
            "locations.deactivate",
            "locations.deactivate_subtree",
            "locations.reactivate",
            "locations.archive",
            "locations.archive_subtree",
            "locations.import",
            "locations.change_code",
            "locations.manage_responsibility",
            "locations.documents.read",
            "locations.documents.upload",
            "location_types.manage",
        }
        assert expected_perms.issubset(seeded_perms)

        # 6. Verify role grants
        role_grants_res = await session.execute(
            text(
                "SELECT r.code, p.code "
                "FROM core.role_permissions rp "
                "JOIN core.roles r ON rp.role_id = r.id "
                "JOIN core.permissions p ON rp.permission_id = p.id "
                "WHERE p.code LIKE 'locations.%' OR p.code = 'location_types.manage';"
            )
        )
        role_grants: dict[str, set[str]] = {}
        for r_code, p_code in role_grants_res.fetchall():
            role_grants.setdefault(r_code, set()).add(p_code)

        assert expected_perms.issubset(role_grants["ADMIN"])
        assert len(role_grants["MANAGER"]) == 11
        assert "location_types.manage" not in role_grants["MANAGER"]
        assert role_grants["SUPERVISOR"] == {"locations.read", "locations.documents.read"}
        assert role_grants["TECHNICIAN"] == {"locations.read", "locations.documents.read"}

    await engine.dispose()

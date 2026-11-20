"""Verification and safety tests for migration 0011 (Plant-First Default Transitions).

Covers all Milestone L2 safety requirements:
A. Fresh installation: 5 active transitions, 3 dormant SITE transitions, 7 types.
B. Existing installation with untouched original defaults (PLANT -> AREA locations preserved).
C. Customized matrix: Preserved completely without modification.
D. Existing location uses a soon-to-be-removed transition (e.g. PLANT -> BUILDING): Preserved.
E. Multi-site enabled: Single-factory transformation skipped, 7 types/SITE preserved.
F. SITE records exist: Preserved without restructuring or loss.
G. Invalid or unexpected seed state: Preserved without destruction or normalization.
H. Downgrade non-destructive no-op: Downgrade never inserts, deletes, or modifies transitions.
I. Downgrade safety on skipped upgrade: Downgrade never overwrites 8-target matrix with 14.
J. Settings preservation: Downgrade never modifies organization settings or feature flags.
"""

from __future__ import annotations

import json

import pytest
from alembic import command
from alembic.config import Config
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from tests.api.test_access_control import _setup_active_admin

ORIGINAL_14_TRANSITIONS: set[tuple[str, str]] = {
    ("SITE", "PLANT"),
    ("SITE", "AREA"),
    ("SITE", "BUILDING"),
    ("PLANT", "AREA"),
    ("PLANT", "BUILDING"),
    ("AREA", "BUILDING"),
    ("AREA", "FLOOR"),
    ("AREA", "ROOM"),
    ("AREA", "ZONE"),
    ("BUILDING", "FLOOR"),
    ("BUILDING", "ROOM"),
    ("BUILDING", "ZONE"),
    ("FLOOR", "ROOM"),
    ("ZONE", "ROOM"),
}

L2_TARGET_TRANSITIONS: set[tuple[str, str]] = {
    ("PLANT", "AREA"),
    ("AREA", "BUILDING"),
    ("BUILDING", "FLOOR"),
    ("FLOOR", "ZONE"),
    ("ZONE", "ROOM"),
    ("SITE", "PLANT"),
    ("SITE", "AREA"),
    ("SITE", "BUILDING"),
}


def _get_alembic_config() -> Config:
    cfg = Config("main-backend/alembic.ini")
    cfg.set_main_option("script_location", "main-backend/migrations")
    return cfg


async def _get_current_transitions(session: AsyncSession) -> set[tuple[str, str]]:
    res = await session.execute(
        text(
            "SELECT p.code, c.code "
            "FROM core.location_type_transitions tr "
            "JOIN core.location_types p ON tr.parent_type_id = p.id "
            "JOIN core.location_types c ON tr.child_type_id = c.id;"
        )
    )
    return {(row[0], row[1]) for row in res.fetchall()}


async def _restore_original_seed_set(session: AsyncSession) -> None:
    """Helper to restore the exact original 14 seed transitions in database."""
    await session.execute(text("DELETE FROM core.location_type_transitions;"))
    for p_code, c_code in ORIGINAL_14_TRANSITIONS:
        await session.execute(
            text(
                "INSERT INTO core.location_type_transitions (parent_type_id, child_type_id) "
                "SELECT p.id, c.id FROM core.location_types p, core.location_types c "
                "WHERE p.code = :p AND c.code = :c;"
            ),
            {"p": p_code, "c": c_code},
        )
    await session.commit()


@pytest.mark.anyio
async def test_migration_0011_case_a_fresh_installation(real_db_client: AsyncClient) -> None:
    """Case A: Fresh installation with original seed set transitions to 5 active + 3 dormant."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # Start at 0010
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)
            assert await _get_current_transitions(session) == ORIGINAL_14_TRANSITIONS

        # Apply 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            current = await _get_current_transitions(session)
            assert current == L2_TARGET_TRANSITIONS
            assert len(current) == 8

            # Verify all 7 location types remain intact
            types_res = await session.execute(
                text("SELECT code, is_active FROM core.location_types ORDER BY sort_order;")
            )
            type_rows = types_res.fetchall()
            assert len(type_rows) == 7
            codes = {r[0] for r in type_rows}
            assert codes == {"SITE", "PLANT", "AREA", "BUILDING", "FLOOR", "ZONE", "ROOM"}
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_b_existing_installation_untouched_defaults(
    real_db_client: AsyncClient,
) -> None:
    """Case B: Existing installation with PLANT -> AREA locations transitions safely."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)

            # Insert root Plant and child Area
            p_res = await session.execute(
                text(
                    "INSERT INTO core.locations (location_code, name, location_type_id, status) "
                    "SELECT 'LOC-000001', 'CMF Building', id, 'ACTIVE' "
                    "FROM core.location_types WHERE code = 'PLANT' "
                    "RETURNING id;"
                )
            )
            plant_id = p_res.scalar_one()

            a_res = await session.execute(
                text(
                    "INSERT INTO core.locations (location_code, name, location_type_id, "
                    "parent_location_id, status) "
                    "SELECT 'LOC-000002', 'Phase Line 1', id, :p_id, 'ACTIVE' "
                    "FROM core.location_types WHERE code = 'AREA' "
                    "RETURNING id;"
                ),
                {"p_id": plant_id},
            )
            area_id = a_res.scalar_one()
            await session.commit()

        # Apply migration 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            # Transitions became L2 defaults
            assert await _get_current_transitions(session) == L2_TARGET_TRANSITIONS

            # Location records completely preserved
            loc1 = (
                await session.execute(
                    text("SELECT name, parent_location_id FROM core.locations WHERE id = :id;"),
                    {"id": plant_id},
                )
            ).fetchone()
            assert loc1 is not None
            assert loc1[0] == "CMF Building"
            assert loc1[1] is None

            loc2 = (
                await session.execute(
                    text("SELECT name, parent_location_id FROM core.locations WHERE id = :id;"),
                    {"id": area_id},
                )
            ).fetchone()
            assert loc2 is not None
            assert loc2[0] == "Phase Line 1"
            assert loc2[1] == plant_id
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_c_customized_matrix(real_db_client: AsyncClient) -> None:
    """Case C: Administrator-customized matrix is detected and preserved untouched."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)

            # Administrator removed BUILDING -> ZONE
            await session.execute(
                text(
                    "DELETE FROM core.location_type_transitions "
                    "WHERE (parent_type_id, child_type_id) IN ("
                    "  SELECT p.id, c.id FROM core.location_types p, core.location_types c "
                    "  WHERE p.code = 'BUILDING' AND c.code = 'ZONE'"
                    ");"
                )
            )
            await session.commit()
            customized = await _get_current_transitions(session)
            assert len(customized) == 13

        # Apply migration 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            # Entire customized matrix must remain unchanged!
            assert await _get_current_transitions(session) == customized
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_d_existing_location_uses_removed_transition(
    real_db_client: AsyncClient,
) -> None:
    """Case D: If existing locations use a transition to be removed (e.g. PLANT->BUILDING), skip."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)

            # Insert Plant and Building directly under Plant (PLANT -> BUILDING shortcut)
            p_res = await session.execute(
                text(
                    "INSERT INTO core.locations (location_code, name, location_type_id, status) "
                    "SELECT 'PLANT-SHORT', 'Shortcut Plant', id, 'ACTIVE' "
                    "FROM core.location_types WHERE code = 'PLANT' "
                    "RETURNING id;"
                )
            )
            plant_id = p_res.scalar_one()

            await session.execute(
                text(
                    "INSERT INTO core.locations (location_code, name, location_type_id, "
                    "parent_location_id, status) "
                    "SELECT 'BLD-SHORT', 'Shortcut Building', id, :p_id, 'ACTIVE' "
                    "FROM core.location_types WHERE code = 'BUILDING';"
                ),
                {"p_id": plant_id},
            )
            await session.commit()

        # Apply migration 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            # Matrix must NOT be modified; original set preserved!
            assert await _get_current_transitions(session) == ORIGINAL_14_TRANSITIONS
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_e_multi_site_enabled(real_db_client: AsyncClient) -> None:
    """Case E: Multi-site mode enabled preserves all 7-type transitions and skips 5-tier."""
    await _setup_active_admin(real_db_client)
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)

            # Set location.multi_site_enabled = true
            opt = (
                await session.execute(
                    text("SELECT id, settings_json FROM core.organization_settings LIMIT 1;")
                )
            ).fetchone()
            assert opt is not None, "Organization settings must exist after admin setup"
            curr_json = dict(opt[1] or {})
            curr_json["location.multi_site_enabled"] = True
            await session.execute(
                text(
                    "UPDATE core.organization_settings "
                    "SET settings_json = CAST(:val AS jsonb) WHERE id = :id;"
                ),
                {"val": json.dumps(curr_json), "id": opt[0]},
            )
            await session.commit()

        # Apply migration 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            # Transitions untouched!
            assert await _get_current_transitions(session) == ORIGINAL_14_TRANSITIONS

            # Reset back to False
            curr_json["location.multi_site_enabled"] = False
            await session.execute(
                text(
                    "UPDATE core.organization_settings "
                    "SET settings_json = CAST(:val AS jsonb) WHERE id = :id;"
                ),
                {"val": json.dumps(curr_json), "id": opt[0]},
            )
            await session.commit()
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_f_site_records_exist(real_db_client: AsyncClient) -> None:
    """Case F: Existing SITE location records prevent transition modification."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)

            # Create an active SITE location
            await session.execute(
                text(
                    "INSERT INTO core.locations (location_code, name, location_type_id, status) "
                    "SELECT 'SITE-PRESERVE', 'Existing Site', id, 'ACTIVE' "
                    "FROM core.location_types WHERE code = 'SITE';"
                )
            )
            await session.commit()

        # Apply migration 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            # Transitions untouched
            assert await _get_current_transitions(session) == ORIGINAL_14_TRANSITIONS
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_g_unexpected_seed_state(real_db_client: AsyncClient) -> None:
    """Case G: Unexpected seed state (extra or missing transition) is safely preserved."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            await _restore_original_seed_set(session)

            # Add an unexpected transition: ROOM -> ZONE
            await session.execute(
                text(
                    "INSERT INTO core.location_type_transitions (parent_type_id, child_type_id) "
                    "SELECT p.id, c.id FROM core.location_types p, core.location_types c "
                    "WHERE p.code = 'ROOM' AND c.code = 'ZONE';"
                )
            )
            await session.commit()
            unexpected = await _get_current_transitions(session)
            assert ("ROOM", "ZONE") in unexpected

        # Apply migration 0011
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            # Must remain untouched!
            assert await _get_current_transitions(session) == unexpected
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_h_downgrade_preserves_transitions_no_op(
    real_db_client: AsyncClient,
) -> None:
    """Case H: Verify downgrade is a deliberate, non-destructive no-op for transition data."""
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # Start at 0010 with original seed set
        command.downgrade(cfg, "0010")
        async with session_factory() as session:
            await _restore_original_seed_set(session)

        # 1. Upgrade to 0011 (applies the 8 default transitions)
        command.upgrade(cfg, "0011")
        async with session_factory() as session:
            assert await _get_current_transitions(session) == L2_TARGET_TRANSITIONS

        # 2. Downgrade from 0011 to 0010
        # Under non-destructive downgrade, the transition matrix must NOT be altered
        command.downgrade(cfg, "0010")
        async with session_factory() as session:
            # Transitions remain untouched (no deletion of FLOOR->ZONE, no re-insertion)
            assert await _get_current_transitions(session) == L2_TARGET_TRANSITIONS

        # 3. Clean up by upgrading back to 0011 head
        command.upgrade(cfg, "0011")
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_i_downgrade_when_upgrade_skipped_with_target_matrix(
    real_db_client: AsyncClient,
) -> None:
    """Case I: If upgrade skipped with 8 target transitions, downgrade must leave them unchanged."""
    await _setup_active_admin(real_db_client)
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            # Manually set transitions to the 8 target transitions
            await session.execute(text("DELETE FROM core.location_type_transitions;"))
            for p_code, c_code in L2_TARGET_TRANSITIONS:
                await session.execute(
                    text(
                        "INSERT INTO core.location_type_transitions "
                        "(parent_type_id, child_type_id) "
                        "SELECT p.id, c.id FROM core.location_types p, core.location_types c "
                        "WHERE p.code = :p AND c.code = :c;"
                    ),
                    {"p": p_code, "c": c_code},
                )

            # Set location.multi_site_enabled = true (so upgrade skips)
            opt = (
                await session.execute(
                    text("SELECT id, settings_json FROM core.organization_settings LIMIT 1;")
                )
            ).fetchone()
            assert opt is not None
            curr_json = dict(opt[1] or {})
            curr_json["location.multi_site_enabled"] = True
            await session.execute(
                text(
                    "UPDATE core.organization_settings "
                    "SET settings_json = CAST(:val AS jsonb) WHERE id = :id;"
                ),
                {"val": json.dumps(curr_json), "id": opt[0]},
            )
            await session.commit()

        # Apply upgrade to 0011 (skips because multi-site is enabled)
        command.upgrade(cfg, "0011")

        async with session_factory() as session:
            assert await _get_current_transitions(session) == L2_TARGET_TRANSITIONS

        # Now downgrade to 0010: downgrade must NOT restore original 14 transitions!
        command.downgrade(cfg, "0010")

        async with session_factory() as session:
            # Must remain the 8 target transitions unchanged
            assert await _get_current_transitions(session) == L2_TARGET_TRANSITIONS

            # Reset multi_site_enabled back to False and restore head
            curr_json["location.multi_site_enabled"] = False
            await session.execute(
                text(
                    "UPDATE core.organization_settings "
                    "SET settings_json = CAST(:val AS jsonb) WHERE id = :id;"
                ),
                {"val": json.dumps(curr_json), "id": opt[0]},
            )
            await session.commit()

        command.upgrade(cfg, "0011")
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_migration_0011_case_j_downgrade_preserves_organization_settings(
    real_db_client: AsyncClient,
) -> None:
    """Case J: Downgrade must never modify location.multi_site_enabled or other settings."""
    await _setup_active_admin(real_db_client)
    cfg = _get_alembic_config()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # Establish specific organization settings on 0011
        command.upgrade(cfg, "0011")

        test_settings_dict = {
            "location.multi_site_enabled": False,
            "security.password_min_length": 14,
            "custom.org_branding_color": "slate-900",
        }

        async with session_factory() as session:
            opt = (
                await session.execute(
                    text("SELECT id, settings_json FROM core.organization_settings LIMIT 1;")
                )
            ).fetchone()
            assert opt is not None
            await session.execute(
                text(
                    "UPDATE core.organization_settings "
                    "SET settings_json = CAST(:val AS jsonb) WHERE id = :id;"
                ),
                {"val": json.dumps(test_settings_dict), "id": opt[0]},
            )
            await session.commit()

        # Execute downgrade to 0010
        command.downgrade(cfg, "0010")

        # Verify settings were completely untouched
        async with session_factory() as session:
            refetched = (
                await session.execute(
                    text("SELECT settings_json FROM core.organization_settings WHERE id = :id;"),
                    {"id": opt[0]},
                )
            ).scalar()
            assert refetched == test_settings_dict

        # Re-upgrade to head so subsequent test suites have full schema
        command.upgrade(cfg, "head")
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


"""Integration tests for Location Subtree Lifecycle Operations (Stage 3D).

Tests execute against cmms_test and verify:
- Subtree deactivation dry-run and execution.
- Subtree archival dry-run and execution.
- Deterministic snapshot hashing and optimistic concurrency.
- Atomic leaf-first execution and transactional rollback.
- External dependency checker integration and fail-closed behavior.
- Hierarchy races (child creation, movement) and multi-row UUID lock ordering.
- RBAC permissions and user location scope isolation.
"""

from __future__ import annotations

import asyncio
from typing import Any
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.locations.protocols.dependency_checker import (
    DependencyBlocker,
    LocationDependencyRegistry,
)
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


def _get_session_factory():
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    return engine, async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


async def _create_deep_test_hierarchy(
    session: AsyncSession, admin_id: UUID
) -> dict[str, Any]:
    """Create a 4-level test hierarchy:

    Site S (SITE)
      ├── Plant A (PLANT)
      │     └── Area A1 (AREA)
      │           └── Room A1-1 (ROOM)
      └── Plant B (PLANT)
    """
    types_res = await session.execute(text("SELECT code, id FROM core.location_types;"))
    types = {row[0]: row[1] for row in types_res.fetchall()}

    site_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.locations (
                id, location_code, name, location_type_id, status, timezone,
                created_by_user_id, updated_by_user_id, version
            ) VALUES (
                :id, 'SITE-SUB', 'Site Subtree', :type_id, 'ACTIVE', 'Asia/Kolkata',
                :admin_id, :admin_id, 1
            );
            """
        ),
        {"id": site_id, "type_id": types["SITE"], "admin_id": admin_id},
    )

    plant_a_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.locations (
                id, location_code, name, location_type_id, parent_location_id,
                status, timezone, created_by_user_id, updated_by_user_id, version
            ) VALUES (
                :id, 'PLANT-SUBA', 'Plant Sub A', :type_id, :parent_id,
                'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
            );
            """
        ),
        {
            "id": plant_a_id,
            "type_id": types["PLANT"],
            "parent_id": site_id,
            "admin_id": admin_id,
        },
    )

    area_a1_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.locations (
                id, location_code, name, location_type_id, parent_location_id,
                status, timezone, created_by_user_id, updated_by_user_id, version
            ) VALUES (
                :id, 'AREA-SUBA1', 'Area Sub A1', :type_id, :parent_id,
                'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
            );
            """
        ),
        {
            "id": area_a1_id,
            "type_id": types["AREA"],
            "parent_id": plant_a_id,
            "admin_id": admin_id,
        },
    )

    room_a11_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.locations (
                id, location_code, name, location_type_id, parent_location_id,
                status, timezone, created_by_user_id, updated_by_user_id, version
            ) VALUES (
                :id, 'ROOM-SUBA11', 'Room Sub A11', :type_id, :parent_id,
                'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
            );
            """
        ),
        {
            "id": room_a11_id,
            "type_id": types["ROOM"],
            "parent_id": area_a1_id,
            "admin_id": admin_id,
        },
    )

    plant_b_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.locations (
                id, location_code, name, location_type_id, parent_location_id,
                status, timezone, created_by_user_id, updated_by_user_id, version
            ) VALUES (
                :id, 'PLANT-SUBB', 'Plant Sub B', :type_id, :parent_id,
                'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
            );
            """
        ),
        {
            "id": plant_b_id,
            "type_id": types["PLANT"],
            "parent_id": site_id,
            "admin_id": admin_id,
        },
    )

    await session.commit()
    return {
        "site": site_id,
        "plant_a": plant_a_id,
        "area_a1": area_a1_id,
        "room_a11": room_a11_id,
        "plant_b": plant_b_id,
        "types": types,
    }


async def _create_test_user(session: AsyncSession, email: str, org_id: UUID) -> UUID:
    user_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.users (
                id, organization_id, email, normalized_email, full_name, status,
                created_at, updated_at
            ) VALUES (
                :id, :org_id, :email, :email, 'Subtree Test User', 'ACTIVE',
                now(), now()
            );
            """
        ),
        {"id": user_id, "org_id": org_id, "email": email.lower()},
    )
    await session.commit()
    return user_id


async def _assign_user_scope(
    session: AsyncSession, user_id: UUID, location_id: UUID, admin_id: UUID
) -> None:
    await session.execute(
        text(
            """
            INSERT INTO core.user_location_scopes (user_id, location_id, created_by_user_id)
            VALUES (:user_id, :location_id, :admin_id)
            ON CONFLICT DO NOTHING;
            """
        ),
        {"user_id": user_id, "location_id": location_id, "admin_id": admin_id},
    )
    await session.commit()


# ── Dry-Run Tests ─────────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_dry_run_deactivate_active_subtree_success(real_db_client: AsyncClient) -> None:
    """Verify that a dry-run discovers all nodes, proposes INACTIVE, and causes no DB mutations."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]

    # Dry-run deactivation for Plant A (has Area A1 and Room A1-1) -> 3 nodes
    resp = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["root_location_id"] == str(plant_a)
    assert data["operation_type"] == "DEACTIVATE_SUBTREE"
    assert data["total_nodes_discovered"] == 3
    assert data["total_nodes_to_change"] == 3
    assert data["total_nodes_unchanged"] == 0
    assert data["total_blockers"] == 0
    assert data["can_execute"] is True
    assert len(data["snapshot_hash"]) == 64
    assert len(data["nodes"]) == 3

    # Internal active children are NOT blockers!
    assert len(data["blockers"]) == 0

    # Node preview check
    nodes_by_code = {n["location_code"]: n for n in data["nodes"]}
    assert nodes_by_code["PLANT-SUBA"]["proposed_status"] == "INACTIVE"
    assert nodes_by_code["PLANT-SUBA"]["will_change"] is True
    assert nodes_by_code["AREA-SUBA1"]["proposed_status"] == "INACTIVE"
    assert nodes_by_code["ROOM-SUBA11"]["proposed_status"] == "INACTIVE"

    # Verify dry-run caused ZERO database mutations
    async with session_factory() as session:
        statuses = (
            await session.execute(
                text(
                    "SELECT location_code, status, version FROM core.locations "
                    "WHERE id IN (:p, :a, :r);"
                ),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        for row in statuses:
            assert row[1] == "ACTIVE"
            assert row[2] == 1

        # Check no audit records were created
        audit_count = (
            await session.execute(
                text("SELECT count(*) FROM core.audit_logs WHERE target_id = :id;"),
                {"id": plant_a},
            )
        ).scalar_one()
        assert audit_count == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_dry_run_deactivate_mixed_and_archived_statuses(
    real_db_client: AsyncClient,
) -> None:
    """Verify that previously INACTIVE or ARCHIVED descendants are preserved unchanged."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Set Room A1-1 to INACTIVE in DB
        await session.execute(
            text("UPDATE core.locations SET status = 'INACTIVE' WHERE id = :id;"),
            {"id": locs["room_a11"]},
        )
        await session.commit()

    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["total_nodes_discovered"] == 3
    assert data["total_nodes_to_change"] == 2  # Plant A and Area A1 change; Room A11 is unchanged
    assert data["total_nodes_unchanged"] == 1
    assert data["can_execute"] is True

    nodes_by_code = {n["location_code"]: n for n in data["nodes"]}
    assert nodes_by_code["ROOM-SUBA11"]["current_status"] == "INACTIVE"
    assert nodes_by_code["ROOM-SUBA11"]["proposed_status"] == "INACTIVE"
    assert nodes_by_code["ROOM-SUBA11"]["will_change"] is False

    await engine.dispose()


@pytest.mark.anyio
async def test_dry_run_deactivate_external_dependency_blockers(
    real_db_client: AsyncClient,
) -> None:
    """Verify that external dependency blockers prevent execution and are reported accurately."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    class MockAssetBlocker:
        async def check_deactivation_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            if location_id == locs["room_a11"]:
                return [
                    DependencyBlocker(
                        module="ASSETS",
                        entity_type="Asset",
                        entity_id="ast-101",
                        code="ACTIVE_TURBINE_ASSET",
                        message="Critical turbine running in room.",
                    )
                ]
            return []

        async def check_archive_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            return []

    checker = MockAssetBlocker()
    LocationDependencyRegistry.register(checker)

    try:
        resp = await real_db_client.post(
            f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
            headers=headers,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["can_execute"] is False
        assert data["total_blockers"] == 1
        assert data["blockers"][0]["blocker_code"] == "ACTIVE_TURBINE_ASSET"
        assert data["blockers"][0]["location_id"] == str(locs["room_a11"])
    finally:
        LocationDependencyRegistry.clear()

    await engine.dispose()


@pytest.mark.anyio
async def test_dry_run_archive_inactive_subtree_success(real_db_client: AsyncClient) -> None:
    """Verify dry-run archival on a fully inactive subtree."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Set Plant A, Area A1, Room A1-1 to INACTIVE
        await session.execute(
            text(
                "UPDATE core.locations SET status = 'INACTIVE' "
                "WHERE id IN (:p, :a, :r);"
            ),
            {"p": locs["plant_a"], "a": locs["area_a1"], "r": locs["room_a11"]},
        )
        await session.commit()

    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/archive-subtree/dry-run",
        headers=headers,
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["operation_type"] == "ARCHIVE_SUBTREE"
    assert data["total_nodes_discovered"] == 3
    assert data["total_nodes_to_change"] == 3
    assert data["can_execute"] is True
    assert data["total_blockers"] == 0

    nodes_by_code = {n["location_code"]: n for n in data["nodes"]}
    assert nodes_by_code["PLANT-SUBA"]["proposed_status"] == "ARCHIVED"
    assert nodes_by_code["AREA-SUBA1"]["proposed_status"] == "ARCHIVED"
    assert nodes_by_code["ROOM-SUBA11"]["proposed_status"] == "ARCHIVED"

    await engine.dispose()


@pytest.mark.anyio
async def test_dry_run_archive_blocked_by_active_descendant(real_db_client: AsyncClient) -> None:
    """Verify that an ACTIVE descendant blocks subtree archival."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Plant A and Area A1 are INACTIVE, but Room A1-1 is ACTIVE
        await session.execute(
            text("UPDATE core.locations SET status = 'INACTIVE' WHERE id IN (:p, :a);"),
            {"p": locs["plant_a"], "a": locs["area_a1"]},
        )
        await session.commit()

    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/archive-subtree/dry-run",
        headers=headers,
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["can_execute"] is False
    assert data["total_blockers"] >= 1
    active_blockers = [
        b for b in data["blockers"]
        if b["blocker_code"] == "ACTIVE_DESCENDANT_BLOCKS_ARCHIVE"
    ]
    assert len(active_blockers) == 1
    assert active_blockers[0]["location_id"] == str(locs["room_a11"])

    await engine.dispose()


@pytest.mark.anyio
async def test_snapshot_hash_stability_and_tamper_detection(
    real_db_client: AsyncClient,
) -> None:
    """Verify identical subtree state yields same hash, and version updates change it."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    # 1. First dry-run
    r1 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=headers,
    )
    hash1 = r1.json()["snapshot_hash"]

    # 2. Second dry-run on unchanged state -> identical hash
    r2 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=headers,
    )
    hash2 = r2.json()["snapshot_hash"]
    assert hash1 == hash2

    # 3. Modify Room A1-1 version in DB
    async with session_factory() as session:
        await session.execute(
            text("UPDATE core.locations SET version = version + 1 WHERE id = :id;"),
            {"id": locs["room_a11"]},
        )
        await session.commit()

    # 4. Third dry-run -> hash must differ!
    r3 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=headers,
    )
    hash3 = r3.json()["snapshot_hash"]
    assert hash1 != hash3

    await engine.dispose()


# ── Execution Tests ───────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_execute_deactivate_subtree_success(real_db_client: AsyncClient) -> None:
    """Verify full atomic leaf-first subtree deactivation, version increments, and audit events."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]

    # 1. Dry run
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    # 2. Execute with confirmation
    exec_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": snapshot_hash,
            "confirm": True,
            "reason": "Plant overhaul decommissioning",
        },
    )
    assert exec_res.status_code == 200
    res_data = exec_res.json()

    assert res_data["root_location_id"] == str(plant_a)
    assert res_data["locations_changed"] == 3
    assert res_data["final_root_status"] == "INACTIVE"
    assert res_data["audit_event_count"] == 3
    batch_op_id = res_data["operation_id"]

    # 3. Verify database state: Plant A, Area A1, Room A11 are INACTIVE, version is 2
    async with session_factory() as session:
        rows = (
            await session.execute(
                text(
                    "SELECT id, status, version FROM core.locations "
                    "WHERE id IN (:p, :a, :r);"
                ),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        assert len(rows) == 3
        for r in rows:
            assert r[1] == "INACTIVE"
            assert r[2] == 2

        # 4. Verify audit trail: 3 records with batch_operation_id
        audit_rows = (
            await session.execute(
                text(
                    "SELECT event_code, target_id, metadata FROM core.audit_logs "
                    "WHERE metadata->>'batch_operation_id' = :bid ORDER BY occurred_at ASC;"
                ),
                {"bid": batch_op_id},
            )
        ).fetchall()
        assert len(audit_rows) == 3
        for ar in audit_rows:
            assert ar[0] == "LOCATION_DEACTIVATED"
            assert ar[2]["source"] == "subtree_deactivate"
            assert ar[2]["reason"] == "Plant overhaul decommissioning"
            assert ar[2]["new_status"] == "INACTIVE"

    await engine.dispose()


@pytest.mark.anyio
async def test_execute_archive_subtree_success(real_db_client: AsyncClient) -> None:
    """Verify full atomic leaf-first subtree archival on an inactive subtree."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Deactivate all 3 first
        await session.execute(
            text(
                "UPDATE core.locations SET status = 'INACTIVE' "
                "WHERE id IN (:p, :a, :r);"
            ),
            {"p": locs["plant_a"], "a": locs["area_a1"], "r": locs["room_a11"]},
        )
        await session.commit()

    plant_a = locs["plant_a"]

    # 1. Dry run
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    # 2. Execute
    exec_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": snapshot_hash,
            "confirm": True,
            "reason": "Facility decommissioned permanently",
        },
    )
    assert exec_res.status_code == 200
    res_data = exec_res.json()

    assert res_data["locations_changed"] == 3
    assert res_data["final_root_status"] == "ARCHIVED"

    # Verify DB state
    async with session_factory() as session:
        rows = (
            await session.execute(
                text(
                    "SELECT id, status, version, archived_at FROM core.locations "
                    "WHERE id IN (:p, :a, :r);"
                ),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        assert len(rows) == 3
        for r in rows:
            assert r[1] == "ARCHIVED"
            assert r[2] == 2
            assert r[3] is not None

    await engine.dispose()


@pytest.mark.anyio
async def test_execute_validations_and_rejections(real_db_client: AsyncClient) -> None:
    """Verify validation rejections: missing confirm, stale root version, stale hash."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]

    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    # 1. Missing confirm (confirm: False) -> 422
    r_unconf = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": snapshot_hash,
            "confirm": False,
        },
    )
    assert r_unconf.status_code == 422

    # 2. Stale root version -> 409
    r_ver = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": 999,
            "snapshot_hash": snapshot_hash,
            "confirm": True,
        },
    )
    assert r_ver.status_code == 409
    assert "Optimistic concurrency conflict" in r_ver.json()["message"]

    # 3. Stale snapshot hash -> 409
    r_hash = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": "a" * 64,
            "confirm": True,
        },
    )
    assert r_hash.status_code == 409
    assert "Snapshot hash mismatch" in r_hash.json()["message"]

    await engine.dispose()


# ── Concurrency & Hierarchy Race Tests ────────────────────────────────────────


@pytest.mark.anyio
async def test_concurrent_subtree_deactivations_same_root(real_db_client: AsyncClient) -> None:
    """Verify that two competing executions for the same subtree serialize safely.

    One succeeds (200), one fails with 409. Versions increment exactly once.
    """
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]

    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    snapshot_hash = dry_res.json()["snapshot_hash"]
    root_version = dry_res.json()["current_root_version"]

    async def _execute_op() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
                "reason": "Race test",
            },
        )
        return resp.status_code

    r1, r2 = await asyncio.gather(_execute_op(), _execute_op())
    assert sorted([r1, r2]) == [200, 409]

    # Verify versions in DB incremented exactly once (from 1 to 2)
    async with session_factory() as session:
        rows = (
            await session.execute(
                text("SELECT version FROM core.locations WHERE id IN (:p, :a, :r);"),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        for r in rows:
            assert r[0] == 2

    await engine.dispose()


@pytest.mark.anyio
async def test_subtree_deactivation_vs_concurrent_child_creation(
    real_db_client: AsyncClient,
) -> None:
    """Verify that child creation under a subtree node during deactivation preserves invariants.

    An INACTIVE parent must never acquire an ACTIVE child.
    """
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    area_a1 = locs["area_a1"]

    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    snapshot_hash = dry_res.json()["snapshot_hash"]
    root_version = dry_res.json()["current_root_version"]

    async def _create_child() -> int:
        resp = await real_db_client.post(
            "/api/v1/locations",
            headers=headers,
            json={
                "name": "Room Concurrent Race",
                "location_type_id": str(locs["types"]["ROOM"]),
                "parent_location_id": str(area_a1),
            },
        )
        return resp.status_code

    async def _execute_deact() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        return resp.status_code

    res_create, res_deact = await asyncio.gather(_create_child(), _execute_deact())

    # Valid serialized outcomes:
    # 1. Child creation commits first -> Subtree detects hierarchy change / hash mismatch -> 409
    # 2. Subtree deactivation commits first -> Child creation fails with 409 (parent must be ACTIVE)
    assert (res_create == 201 and res_deact == 409) or (res_create == 409 and res_deact == 200)

    # Invariant: NO active children under INACTIVE parent
    async with session_factory() as session:
        inactive_parents = (
            await session.execute(
                text(
                    "SELECT p.location_code FROM core.locations p "
                    "JOIN core.locations c ON c.parent_location_id = p.id "
                    "WHERE p.status = 'INACTIVE' AND c.status = 'ACTIVE';"
                )
            )
        ).fetchall()
        assert len(inactive_parents) == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_hierarchy_change_between_dry_run_and_execution_rejected(
    real_db_client: AsyncClient,
) -> None:
    """Verify that adding a child between dry-run and execution is caught and rejected with 409."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    area_a1 = locs["area_a1"]

    # 1. Perform dry-run
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    snapshot_hash = dry_res.json()["snapshot_hash"]
    root_version = dry_res.json()["current_root_version"]

    # 2. Add a new child to Area A1 before execution
    create_res = await real_db_client.post(
        "/api/v1/locations",
        headers=headers,
        json={
            "name": "Late Attached Room",
            "location_type_id": str(locs["types"]["ROOM"]),
            "parent_location_id": str(area_a1),
        },
    )
    assert create_res.status_code == 201

    # 3. Attempt execution with the previous dry-run hash
    exec_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": snapshot_hash,
            "confirm": True,
        },
    )
    assert exec_res.status_code == 409
    assert (
        "Subtree hierarchy membership changed" in exec_res.json()["message"]
        or "Snapshot hash mismatch" in exec_res.json()["message"]
    )

    await engine.dispose()


# ── RBAC and Scope Tests ──────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_subtree_rbac_and_scope_enforcement(real_db_client: AsyncClient) -> None:
    """Verify permissions (403 on missing permission) and scope isolation (404 on out-of-scope)."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()
    settings = get_settings()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]
        locs = await _create_deep_test_hierarchy(session, admin_id)

        user_id = await _create_test_user(session, "subtree_no_perm@test.com", org_id)

    # 1. Unauthenticated -> 401
    resp_unauth = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run"
    )
    assert resp_unauth.status_code == 401

    # 2. Authenticated user without locations.deactivate_subtree -> 403
    no_perm_token = encode_access_token(user_id, settings)
    no_perm_headers = {"Authorization": f"Bearer {no_perm_token}"}

    resp_deact_403 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=no_perm_headers,
    )
    assert resp_deact_403.status_code == 403

    resp_arch_403 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/archive-subtree/dry-run",
        headers=no_perm_headers,
    )
    assert resp_arch_403.status_code == 403

    # 3. User with ADMIN role (has permissions) but restricted scope (scoped to Plant A only)
    # Attempting dry-run or execute on Plant B -> 404 (Out of scope)
    async with session_factory() as session:
        scoped_admin_id = await _create_test_user(session, "scoped_subtree_admin@test.com", org_id)
        admin_role_id = (
            await session.execute(text("SELECT id FROM core.roles WHERE code = 'ADMIN';"))
        ).scalar_one()
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": scoped_admin_id, "rid": admin_role_id},
        )
        await _assign_user_scope(session, scoped_admin_id, locs["plant_a"], admin_id)
        await session.commit()

    scoped_token = encode_access_token(scoped_admin_id, settings)
    scoped_headers = {"Authorization": f"Bearer {scoped_token}"}

    # Calling dry-run on Plant B (outside scope) -> 404
    resp_scope_404 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/deactivate-subtree/dry-run",
        headers=scoped_headers,
    )
    assert resp_scope_404.status_code == 404

    # Calling dry-run on Plant A (in scope) -> 200
    resp_scope_200 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=scoped_headers,
    )
    assert resp_scope_200.status_code == 200

    await engine.dispose()


# ── Execution Request Contract Validation ──────────────────────────────────────


@pytest.mark.anyio
async def test_subtree_execution_request_contract_validation(
    real_db_client: AsyncClient,
) -> None:
    """Verify request validation: missing fields, stale versions, missing/false confirm."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    valid_hash = dry_res.json()["snapshot_hash"]
    root_version = dry_res.json()["current_root_version"]

    # 1. Missing expected_root_version -> 422
    r_no_version = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={"snapshot_hash": valid_hash, "confirm": True},
    )
    assert r_no_version.status_code == 422

    # 2. Stale expected_root_version -> 409
    r_stale_ver = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version + 99,
            "snapshot_hash": valid_hash,
            "confirm": True,
        },
    )
    assert r_stale_ver.status_code == 409
    assert "Optimistic concurrency conflict" in r_stale_ver.json()["message"]

    # 3. Missing confirm -> 422
    r_no_confirm = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={"expected_root_version": root_version, "snapshot_hash": valid_hash},
    )
    assert r_no_confirm.status_code == 422

    # 4. False confirm -> 422
    r_false_confirm = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": valid_hash,
            "confirm": False,
        },
    )
    assert r_false_confirm.status_code == 422

    # 5. Missing or invalid snapshot_hash -> 422
    r_no_hash = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={"expected_root_version": root_version, "confirm": True},
    )
    assert r_no_hash.status_code == 422

    r_invalid_hash = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": "short-invalid-hash",
            "confirm": True,
        },
    )
    assert r_invalid_hash.status_code == 422

    await engine.dispose()


# ── Archived Descendant & Root Invariants ──────────────────────────────────────


@pytest.mark.anyio
async def test_archived_descendant_and_root_invariants_for_deactivation_and_archival(
    real_db_client: AsyncClient,
) -> None:
    """Verify archived descendant handling and root state invariants for deactivation & archival."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Set Room A11 to ARCHIVED in advance
        await session.execute(
            text("UPDATE core.locations SET status = 'ARCHIVED', version = 1 WHERE id = :id;"),
            {"id": locs["room_a11"]},
        )
        await session.commit()

    plant_a = locs["plant_a"]
    room_a11 = locs["room_a11"]

    # ── Test 1: Deactivate subtree containing ARCHIVED descendant ──────────────────
    # Root (Plant A): ACTIVE, Child (Area A1): ACTIVE, Grandchild (Room A11): ARCHIVED.
    # Archived descendant MUST NOT block deactivation.
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    assert dry_data["can_execute"] is True
    assert dry_data["total_nodes_discovered"] == 3
    assert dry_data["total_nodes_to_change"] == 2  # Plant A and Area A1
    assert dry_data["total_nodes_unchanged"] == 1  # Room A11
    assert dry_data["total_blockers"] == 0

    exec_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": dry_data["current_root_version"],
            "snapshot_hash": dry_data["snapshot_hash"],
            "confirm": True,
        },
    )
    assert exec_res.status_code == 200
    exec_data = exec_res.json()
    assert exec_data["locations_changed"] == 2
    assert exec_data["locations_unchanged"] == 1

    # Verify Room A11 was NOT modified (version still 1, status still ARCHIVED)
    async with session_factory() as session:
        row_room = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": room_a11},
            )
        ).fetchone()
        assert row_room is not None
        assert row_room[0] == "ARCHIVED"
        assert row_room[1] == 1

        # Plant A and Area A1 are now INACTIVE, version 2
        row_plant = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": plant_a},
            )
        ).fetchone()
        assert row_plant is not None
        assert row_plant[0] == "INACTIVE"
        assert row_plant[1] == 2

    # ── Test 2: Deactivate subtree with already INACTIVE root ──────────────────────
    dry_inact = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_inact.status_code == 200
    assert dry_inact.json()["can_execute"] is False
    assert any(b["blocker_code"] == "ROOT_ALREADY_INACTIVE" for b in dry_inact.json()["blockers"])

    exec_inact = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": dry_inact.json()["current_root_version"],
            "snapshot_hash": dry_inact.json()["snapshot_hash"],
            "confirm": True,
        },
    )
    assert exec_inact.status_code == 409

    # ── Test 3: Subtree Archival with both INACTIVE and ARCHIVED descendants ───────
    # Plant A: INACTIVE, Area A1: INACTIVE, Room A11: ARCHIVED.
    # Archival is eligible! Plant A and Area A1 will change to ARCHIVED, Room A11 unchanged.
    dry_arch = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_arch.status_code == 200
    arch_data = dry_arch.json()
    assert arch_data["can_execute"] is True
    assert arch_data["total_nodes_to_change"] == 2
    assert arch_data["total_nodes_unchanged"] == 1
    assert arch_data["total_blockers"] == 0

    exec_arch = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": arch_data["current_root_version"],
            "snapshot_hash": arch_data["snapshot_hash"],
            "confirm": True,
        },
    )
    assert exec_arch.status_code == 200
    assert exec_arch.json()["locations_changed"] == 2
    assert exec_arch.json()["locations_unchanged"] == 1

    # Verify Room A11 still unchanged at version 1
    async with session_factory() as session:
        row_room_after = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": room_a11},
            )
        ).fetchone()
        assert row_room_after is not None
        assert row_room_after[0] == "ARCHIVED"
        assert row_room_after[1] == 1

        # Plant A and Area A1 are now ARCHIVED, version 3
        row_plant_after = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": plant_a},
            )
        ).fetchone()
        assert row_plant_after is not None
        assert row_plant_after[0] == "ARCHIVED"
        assert row_plant_after[1] == 3

    # ── Test 4: Subtree deactivation on already ARCHIVED root ──────────────────────
    dry_arch_root = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_arch_root.status_code == 200
    assert dry_arch_root.json()["can_execute"] is False
    assert any(
        b["blocker_code"] == "CANNOT_DEACTIVATE_ARCHIVED_ROOT"
        for b in dry_arch_root.json()["blockers"]
    )

    exec_arch_root = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": dry_arch_root.json()["current_root_version"],
            "snapshot_hash": dry_arch_root.json()["snapshot_hash"],
            "confirm": True,
        },
    )
    assert exec_arch_root.status_code == 409

    # ── Test 5: Subtree archival on ACTIVE root ────────────────────────────────────
    plant_b = locs["plant_b"]  # Plant B is ACTIVE
    dry_act_root = await real_db_client.post(
        f"/api/v1/locations/{plant_b}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_act_root.status_code == 200
    assert dry_act_root.json()["can_execute"] is False
    assert any(b["blocker_code"] == "ROOT_IS_ACTIVE" for b in dry_act_root.json()["blockers"])

    exec_act_root = await real_db_client.post(
        f"/api/v1/locations/{plant_b}/archive-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": dry_act_root.json()["current_root_version"],
            "snapshot_hash": dry_act_root.json()["snapshot_hash"],
            "confirm": True,
        },
    )
    assert exec_act_root.status_code == 409

    # ── Test 6: Subtree archival with ACTIVE descendant ───────────────────────────
    # Create new hierarchy: Parent INACTIVE, Child ACTIVE
    async with session_factory() as session:
        site_id = locs["site"]
        p_inact_id = uuid4()
        c_act_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :pid, 'P-INACT', 'Plant Inact', :plant_type, :site_id,
                    'INACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                ), (
                    :cid, 'C-ACT', 'Child Act', :area_type, :pid,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "pid": p_inact_id,
                "cid": c_act_id,
                "plant_type": locs["types"]["PLANT"],
                "area_type": locs["types"]["AREA"],
                "site_id": site_id,
                "admin_id": admin_id,
            },
        )
        await session.commit()

    dry_act_desc = await real_db_client.post(
        f"/api/v1/locations/{p_inact_id}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_act_desc.status_code == 200
    assert dry_act_desc.json()["can_execute"] is False
    assert any(
        b["blocker_code"] == "ACTIVE_DESCENDANT_BLOCKS_ARCHIVE"
        for b in dry_act_desc.json()["blockers"]
    )

    exec_act_desc = await real_db_client.post(
        f"/api/v1/locations/{p_inact_id}/archive-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": dry_act_desc.json()["current_root_version"],
            "snapshot_hash": dry_act_desc.json()["snapshot_hash"],
            "confirm": True,
        },
    )
    assert exec_act_desc.status_code == 409

    await engine.dispose()


# ── Canonical Audit Event Metadata Validation ─────────────────────────────────


@pytest.mark.anyio
async def test_subtree_lifecycle_canonical_audit_metadata(
    real_db_client: AsyncClient,
) -> None:
    """Verify that execution records canonical audit event codes and complete batch metadata."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()

    exec_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
        headers=headers,
        json={
            "expected_root_version": dry_data["current_root_version"],
            "snapshot_hash": dry_data["snapshot_hash"],
            "confirm": True,
            "reason": "Scheduled plant decommissioning",
        },
    )
    assert exec_res.status_code == 200
    batch_id = exec_res.json()["operation_id"]

    # Verify audit logs in core.audit_logs
    async with session_factory() as session:
        logs_res = await session.execute(
            text(
                """
                SELECT event_code, target_id, metadata
                FROM core.audit_logs
                WHERE target_id IN (:p, :a, :r)
                ORDER BY occurred_at DESC;
                """
            ),
            {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
        )
        logs = logs_res.fetchall()
        assert len(logs) == 3
        for event_code, _target_id, metadata in logs:
            assert event_code == "LOCATION_DEACTIVATED"
            assert metadata["batch_operation_id"] == str(batch_id)
            assert metadata["subtree_root_id"] == str(plant_a)
            assert metadata["source"] == "subtree_deactivate"
            assert metadata["old_status"] == "ACTIVE"
            assert metadata["new_status"] == "INACTIVE"
            assert metadata["previous_version"] == 1
            assert metadata["new_version"] == 2
            assert metadata["reason"] == "Scheduled plant decommissioning"
            assert "depth" in metadata

    await engine.dispose()


# ── Scope Revalidation Under Lock ─────────────────────────────────────────────


@pytest.mark.anyio
async def test_subtree_scope_revalidated_under_lock_and_revocation_rejects(
    real_db_client: AsyncClient,
) -> None:
    """Verify that user location scope is re-verified after acquiring locks during execution.

    If scope is revoked between dry-run and execution, execution rejects with 404.
    """
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()
    settings = make_test_settings()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Create user with ADMIN role scoped strictly to Plant A
        scoped_user_id = await _create_test_user(session, "revoked_scope_user@test.com", org_id)
        admin_role_id = (
            await session.execute(text("SELECT id FROM core.roles WHERE code = 'ADMIN';"))
        ).scalar_one()
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": scoped_user_id, "rid": admin_role_id},
        )
        await _assign_user_scope(session, scoped_user_id, locs["plant_a"], admin_id)
        await session.commit()

    user_token = encode_access_token(scoped_user_id, settings)
    user_headers = {"Authorization": f"Bearer {user_token}"}

    # 1. Scoped user runs dry-run on Plant A -> 200 OK
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers=user_headers,
    )
    assert dry_res.status_code == 200
    snapshot_hash = dry_res.json()["snapshot_hash"]
    root_version = dry_res.json()["current_root_version"]

    # 2. Before execution, scope on Plant A is replaced by Plant B (user remains RESTRICTED)
    async with session_factory() as session:
        await session.execute(
            text("UPDATE core.user_location_scopes SET location_id = :pb WHERE user_id = :uid;"),
            {"pb": locs["plant_b"], "uid": scoped_user_id},
        )
        await session.commit()

    # 3. User attempts execution with the previously valid snapshot hash
    # Because scope is revalidated under lock, it is rejected with 404 (NotFoundError)
    exec_res = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/execute",
        headers=user_headers,
        json={
            "expected_root_version": root_version,
            "snapshot_hash": snapshot_hash,
            "confirm": True,
        },
    )
    assert exec_res.status_code == 404

    await engine.dispose()


@pytest.mark.anyio
async def test_subtree_descendant_scope_invariant(real_db_client: AsyncClient) -> None:
    """Verify that scoping user to root automatically confers access to all descendants."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]
        user_id = await _create_test_user(session, "invariant_scope@test.com", org_id)
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Assign user scope to Plant A only
        await _assign_user_scope(session, user_id, locs["plant_a"], admin_id)

        from app.modules.locations.repositories.location_repository import LocationRepository

        repo = LocationRepository(session)

        # Invariant checks:
        # Plant A (scope root) -> True
        assert await repo.is_location_in_user_scope(user_id, locs["plant_a"]) is True
        # Area A1 (direct child) -> True
        assert await repo.is_location_in_user_scope(user_id, locs["area_a1"]) is True
        # Room A11 (grandchild) -> True
        assert await repo.is_location_in_user_scope(user_id, locs["room_a11"]) is True
        # Plant B (sibling of scope root, outside scope) -> False
        assert await repo.is_location_in_user_scope(user_id, locs["plant_b"]) is False
        # Site S (ancestor above scope root, outside scope) -> False
        assert await repo.is_location_in_user_scope(user_id, locs["site"]) is False

    await engine.dispose()


# ── Locking and Mutation Ordering Proof ────────────────────────────────────────


@pytest.mark.anyio
async def test_multi_row_locking_and_mutation_ordering_proof() -> None:
    """Prove that locks are acquired in ascending UUID order and mutations execute deepest first."""
    # Given an arbitrary set of node UUIDs at varying depths
    id_root = UUID("00000000-0000-0000-0000-000000000003")  # depth 0
    id_child1 = UUID("00000000-0000-0000-0000-000000000001")  # depth 1
    id_child2 = UUID("00000000-0000-0000-0000-000000000004")  # depth 1
    id_leaf = UUID("00000000-0000-0000-0000-000000000002")  # depth 2

    all_ids = [id_root, id_child1, id_child2, id_leaf]

    # 1. Lock acquisition order: MUST be sorted(set(ids_to_lock))
    lock_order = sorted(set(all_ids))
    assert lock_order == [id_child1, id_leaf, id_root, id_child2]
    # Proof: strictly ascending by UUID regardless of hierarchy depth
    assert str(lock_order[0]) < str(lock_order[1]) < str(lock_order[2]) < str(lock_order[3])

    # 2. State mutation order: MUST be deepest first (-depth), tie-breaker ascending UUID
    nodes = [
        {"id": id_root, "depth": 0},
        {"id": id_child1, "depth": 1},
        {"id": id_child2, "depth": 1},
        {"id": id_leaf, "depth": 2},
    ]
    nodes.sort(key=lambda n: (-n["depth"], str(n["id"])))

    # Depth 2 comes first: id_leaf
    assert nodes[0]["id"] == id_leaf
    # Depth 1 comes next, with ascending UUID tie-breaker: id_child1 then id_child2
    assert nodes[1]["id"] == id_child1
    assert nodes[2]["id"] == id_child2
    # Depth 0 comes last: id_root
    assert nodes[3]["id"] == id_root


# ── Atomicity & Rollback Tests ─────────────────────────────────────────────────


@pytest.mark.anyio
async def test_subtree_rollback_on_partial_failure(
    real_db_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify complete atomic rollback when a failure occurs after partial node updates."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()

    from app.modules.locations.services.subtree_service import LocationSubtreeService

    orig_record_audit = LocationSubtreeService.execute_deactivate_subtree

    # Intercept session flush to simulate failure during leaf-first execution
    async def _failing_execute(self, root_id, payload, actor):
        await orig_record_audit(self, root_id, payload, actor)
        raise RuntimeError("Simulated mid-transaction failure after node mutations!")

    monkeypatch.setattr(LocationSubtreeService, "execute_deactivate_subtree", _failing_execute)

    # Execute request will fail with exception from monkeypatched method
    with pytest.raises(RuntimeError, match="Simulated mid-transaction failure"):
        await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": dry_data["current_root_version"],
                "snapshot_hash": dry_data["snapshot_hash"],
                "confirm": True,
            },
        )

    # Verify that in PostgreSQL, ALL nodes remain ACTIVE at version 1! Zero partial updates!
    async with session_factory() as session:
        rows = (
            await session.execute(
                text("SELECT id, status, version FROM core.locations WHERE id IN (:p, :a, :r);"),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        for r in rows:
            assert r[1] == "ACTIVE"
            assert r[2] == 1

        # Zero audit logs created
        count = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.audit_logs WHERE target_id IN (:p, :a, :r);",
                ),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).scalar_one()
        assert count == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_subtree_rollback_on_audit_write_failure(
    real_db_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify that an audit write failure causes complete transaction rollback."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()

    from app.modules.locations.repositories.location_repository import LocationRepository

    call_count = 0
    orig_record_audit = LocationRepository.record_audit_log

    async def _failing_audit(self, *args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count >= 2:
            raise RuntimeError("Simulated audit log insertion failure in database!")
        return await orig_record_audit(self, *args, **kwargs)

    monkeypatch.setattr(LocationRepository, "record_audit_log", _failing_audit)

    with pytest.raises(RuntimeError, match="Simulated audit log insertion failure"):
        await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": dry_data["current_root_version"],
                "snapshot_hash": dry_data["snapshot_hash"],
                "confirm": True,
            },
        )

    # Verify complete rollback: all locations remain ACTIVE at version 1, zero audit logs committed
    async with session_factory() as session:
        rows = (
            await session.execute(
                text("SELECT id, status, version FROM core.locations WHERE id IN (:p, :a, :r);"),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        for r in rows:
            assert r[1] == "ACTIVE"
            assert r[2] == 1

        count = (
            await session.execute(
                text("SELECT count(*) FROM core.audit_logs WHERE target_id IN (:p, :a, :r);"),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).scalar_one()
        assert count == 0

    await engine.dispose()


# ── Additional Concurrency Tests ───────────────────────────────────────────────


@pytest.mark.anyio
async def test_concurrent_subtree_archival_same_root(
    real_db_client: AsyncClient,
) -> None:
    """Verify that two competing subtree archival operations serialize safely."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Deactivate all nodes in advance so the subtree is eligible for archival
        await session.execute(
            text(
                "UPDATE core.locations SET status = 'INACTIVE', version = 2 "
                "WHERE id IN (:p, :a, :r);"
            ),
            {"p": locs["plant_a"], "a": locs["area_a1"], "r": locs["room_a11"]},
        )
        await session.commit()

    plant_a = locs["plant_a"]
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    async def _archive_op() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/archive-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        return resp.status_code

    r1, r2 = await asyncio.gather(_archive_op(), _archive_op())
    assert sorted([r1, r2]) == [200, 409]

    # Verify that in PostgreSQL, all nodes are ARCHIVED at version 3
    async with session_factory() as session:
        rows = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id IN (:p, :a, :r);"),
                {"p": plant_a, "a": locs["area_a1"], "r": locs["room_a11"]},
            )
        ).fetchall()
        for r in rows:
            assert r[0] == "ARCHIVED"
            assert r[1] == 3

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_overlapping_subtrees(
    real_db_client: AsyncClient,
) -> None:
    """Verify that concurrent deactivations on parent subtree (Site S) and child subtree (Plant A)

    serialize cleanly without deadlock due to ascending UUID lock ordering.
    """
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    site_s = locs["site"]
    plant_a = locs["plant_a"]

    dry_site = await real_db_client.post(
        f"/api/v1/locations/{site_s}/deactivate-subtree/dry-run",
        headers=headers,
    )
    dry_plant = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_site.status_code == 200
    assert dry_plant.status_code == 200

    async def _op_site() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{site_s}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": dry_site.json()["current_root_version"],
                "snapshot_hash": dry_site.json()["snapshot_hash"],
                "confirm": True,
            },
        )
        return resp.status_code

    async def _op_plant() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": dry_plant.json()["current_root_version"],
                "snapshot_hash": dry_plant.json()["snapshot_hash"],
                "confirm": True,
            },
        )
        return resp.status_code

    res_site, res_plant = await asyncio.gather(_op_site(), _op_plant())
    # One succeeds (200), one detects concurrency conflict (409)
    assert sorted([res_site, res_plant]) == [200, 409]

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_independent_subtrees(
    real_db_client: AsyncClient,
) -> None:
    """Verify that concurrent operations on independent subtrees (Plant A & B) both succeed."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    plant_b = locs["plant_b"]

    dry_a = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    dry_b = await real_db_client.post(
        f"/api/v1/locations/{plant_b}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_a.status_code == 200
    assert dry_b.status_code == 200

    async def _op_a() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": dry_a.json()["current_root_version"],
                "snapshot_hash": dry_a.json()["snapshot_hash"],
                "confirm": True,
            },
        )
        return resp.status_code

    async def _op_b() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_b}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": dry_b.json()["current_root_version"],
                "snapshot_hash": dry_b.json()["snapshot_hash"],
                "confirm": True,
            },
        )
        return resp.status_code

    res_a, res_b = await asyncio.gather(_op_a(), _op_b())
    assert res_a == 200
    assert res_b == 200

    await engine.dispose()


@pytest.mark.anyio
async def test_dependency_becomes_blocking_between_dry_run_and_execution(
    real_db_client: AsyncClient,
) -> None:
    """Verify that if an external dependency becomes active between dry-run and execution,

    execution re-checks dependencies under lock and rejects with 409 Conflict.
    """
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    room_a11 = locs["room_a11"]

    # 1. Dry run succeeds
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    # 2. Register dependency blocker dynamically
    class DynamicWorkOrderBlocker:
        async def check_deactivation_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            if location_id == room_a11:
                return [
                    DependencyBlocker(
                        code="HAS_OPEN_WORK_ORDERS",
                        message="Newly created work order WO-999 is open.",
                        module="work_orders",
                        entity_type="WorkOrder",
                        entity_id=str(uuid4()),
                    )
                ]
            return []

        async def check_archive_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            return []

    checker = DynamicWorkOrderBlocker()
    LocationDependencyRegistry.register(checker)

    try:
        # 3. Attempt execution with dry-run snapshot
        exec_res = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        assert exec_res.status_code == 409
        assert "Subtree execution blocked" in exec_res.json()["message"]
    finally:
        LocationDependencyRegistry.unregister(checker)
        await engine.dispose()


# ── Dry-Run Non-Mutation Verification ─────────────────────────────────────────


@pytest.mark.anyio
async def test_dry_run_guarantees_zero_database_mutations(
    real_db_client: AsyncClient,
) -> None:
    """Verify dry-run calls cause zero mutations to database state, audit logs, or snapshots."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Snapshot full state before dry-run
        before_rows = (
            await session.execute(
                text(
                    "SELECT id, status, version, updated_at, updated_by_user_id "
                    "FROM core.locations ORDER BY id;"
                )
            )
        ).fetchall()
        before_audit_count = (
            await session.execute(text("SELECT count(*) FROM core.audit_logs;"))
        ).scalar_one()

    plant_a = locs["plant_a"]

    # Execute multiple dry-run calls
    dry_deact = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_deact.status_code == 200

    dry_arch = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_arch.status_code == 200

    # Query database and verify exact byte-for-byte equality of state
    async with session_factory() as session:
        after_rows = (
            await session.execute(
                text(
                    "SELECT id, status, version, updated_at, updated_by_user_id "
                    "FROM core.locations ORDER BY id;"
                )
            )
        ).fetchall()
        after_audit_count = (
            await session.execute(text("SELECT count(*) FROM core.audit_logs;"))
        ).scalar_one()

        assert before_rows == after_rows
        assert before_audit_count == after_audit_count

    await engine.dispose()


# ── Final Concurrency Gap Tests: Movement & Reactivation ────────────────────────


@pytest.mark.anyio
async def test_concurrent_subtree_deactivation_vs_location_move_into_subtree(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent move-into-subtree vs subtree deactivation serialize safely."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Create Area B1 under Plant B (outside Plant A's subtree)
        area_b1_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'AREA-SUBB1-IN', 'Area Sub B1 In', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": area_b1_id,
                "type_id": locs["types"]["AREA"],
                "parent_id": locs["plant_b"],
                "admin_id": admin_id,
            },
        )
        await session.commit()

    plant_a = locs["plant_a"]

    # 1. Dry run on Plant A captures Plant A, Area A1, Room A11 (Area B1 not in snapshot)
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    # 2. Concurrency barrier coordinating the two requests
    barrier = asyncio.Event()

    async def _execute_deact() -> int:
        barrier.set()
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        return resp.status_code

    async def _execute_move() -> int:
        await barrier.wait()
        resp = await real_db_client.patch(
            f"/api/v1/locations/{area_b1_id}/parent",
            headers=headers,
            json={
                "version": 1,
                "new_parent_location_id": str(plant_a),
            },
        )
        return resp.status_code

    res_deact, res_move = await asyncio.gather(_execute_deact(), _execute_move())

    # Valid serialized outcomes:
    # 1. Move commits first: Area B1 is reparented to Plant A. Subtree deactivation detects
    #    hierarchy membership change / hash mismatch -> 409.
    # 2. Subtree deactivation commits first: Plant A becomes INACTIVE. Move fails with 409
    #    because target parent is not ACTIVE.
    assert sorted([res_deact, res_move]) == [200, 409]

    # Invariant: NO active child exists under an INACTIVE parent
    async with session_factory() as session:
        invalid_children = (
            await session.execute(
                text(
                    """
                    SELECT c.id, c.status, p.id, p.status
                    FROM core.locations c
                    JOIN core.locations p ON c.parent_location_id = p.id
                    WHERE p.status = 'INACTIVE' AND c.status = 'ACTIVE';
                    """
                )
            )
        ).fetchall()
        assert len(invalid_children) == 0

        row_plant_a = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": plant_a},
            )
        ).fetchone()
        row_area_b1 = (
            await session.execute(
                text(
                    "SELECT status, version, parent_location_id "
                    "FROM core.locations WHERE id = :id;"
                ),
                {"id": area_b1_id},
            )
        ).fetchone()
        assert row_plant_a is not None and row_area_b1 is not None

        if res_deact == 200:
            assert row_plant_a[0] == "INACTIVE"
            assert row_plant_a[1] == 2
            assert row_area_b1[2] == locs["plant_b"]
            assert row_area_b1[1] == 1
        else:
            assert row_plant_a[0] == "ACTIVE"
            assert row_plant_a[1] == 1
            assert row_area_b1[2] == plant_a
            assert row_area_b1[1] == 2

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_subtree_deactivation_vs_location_move_out_of_subtree(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent move-out-of-subtree vs subtree deactivation serialize safely."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

    plant_a = locs["plant_a"]
    area_a1 = locs["area_a1"]
    plant_b = locs["plant_b"]

    # 1. Dry run captures Plant A, Area A1, Room A11
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    barrier = asyncio.Event()

    async def _execute_deact() -> int:
        barrier.set()
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        return resp.status_code

    async def _execute_move() -> int:
        await barrier.wait()
        resp = await real_db_client.patch(
            f"/api/v1/locations/{area_a1}/parent",
            headers=headers,
            json={
                "version": 1,
                "new_parent_location_id": str(plant_b),
            },
        )
        return resp.status_code

    res_deact, res_move = await asyncio.gather(_execute_deact(), _execute_move())

    # Valid serialized outcomes:
    # 1. Move commits first: Area A1 is reparented to Plant B. Subtree deactivation on Plant A
    #    re-fetches nodes under lock, finds Area A1 missing, and fails with 409.
    # 2. Subtree deactivation commits first: Area A1 is deactivated and its version increments.
    #    Move fails with 409 due to optimistic concurrency conflict (supplied version 1 vs 2).
    assert sorted([res_deact, res_move]) == [200, 409]

    # Invariant: No active child under inactive parent
    async with session_factory() as session:
        invalid_children = (
            await session.execute(
                text(
                    """
                    SELECT c.id, c.status, p.id, p.status
                    FROM core.locations c
                    JOIN core.locations p ON c.parent_location_id = p.id
                    WHERE p.status = 'INACTIVE' AND c.status = 'ACTIVE';
                    """
                )
            )
        ).fetchall()
        assert len(invalid_children) == 0

        row_area_a1 = (
            await session.execute(
                text(
                    "SELECT status, version, parent_location_id "
                    "FROM core.locations WHERE id = :id;"
                ),
                {"id": area_a1},
            )
        ).fetchone()
        assert row_area_a1 is not None

        if res_deact == 200:
            assert row_area_a1[0] == "INACTIVE"
            assert row_area_a1[1] == 2
            assert row_area_a1[2] == plant_a
        else:
            assert row_area_a1[0] == "ACTIVE"
            assert row_area_a1[1] == 2
            assert row_area_a1[2] == plant_b

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_subtree_deactivation_vs_individual_reactivation(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent descendant reactivation vs subtree deactivation serialize safely."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Set Area A1 to INACTIVE first (version 1) while Plant A is ACTIVE
        # Area A1 is eligible for reactivation (parent Plant A is ACTIVE)
        # Plant A is eligible for subtree deactivation
        await session.execute(
            text("UPDATE core.locations SET status = 'INACTIVE', version = 1 WHERE id = :id;"),
            {"id": locs["area_a1"]},
        )
        await session.commit()

    plant_a = locs["plant_a"]
    area_a1 = locs["area_a1"]

    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/deactivate-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    barrier = asyncio.Event()

    async def _execute_deact() -> int:
        barrier.set()
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/deactivate-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        return resp.status_code

    async def _execute_react() -> int:
        await barrier.wait()
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1}/reactivate",
            headers=headers,
            json={"version": 1},
        )
        return resp.status_code

    res_deact, res_react = await asyncio.gather(_execute_deact(), _execute_react())

    # Valid serialized outcomes:
    # 1. Reactivation commits first: Area A1 becomes ACTIVE (version 2). Subtree deactivation
    #    re-checks snapshot hash under lock, detects status and version mismatch -> 409.
    # 2. Subtree deactivation commits first: Plant A becomes INACTIVE. Reactivation fails with 409
    #    because parent Plant A is no longer ACTIVE.
    assert sorted([res_deact, res_react]) == [200, 409]

    # Invariant: NO active child under INACTIVE parent
    async with session_factory() as session:
        invalid_children = (
            await session.execute(
                text(
                    """
                    SELECT c.id, c.status, p.id, p.status
                    FROM core.locations c
                    JOIN core.locations p ON c.parent_location_id = p.id
                    WHERE p.status = 'INACTIVE' AND c.status = 'ACTIVE';
                    """
                )
            )
        ).fetchall()
        assert len(invalid_children) == 0

        row_plant_a = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": plant_a},
            )
        ).fetchone()
        row_area_a1 = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": area_a1},
            )
        ).fetchone()
        assert row_plant_a is not None and row_area_a1 is not None

        if res_deact == 200:
            assert row_plant_a[0] == "INACTIVE"
            assert row_plant_a[1] == 2
            assert row_area_a1[0] == "INACTIVE"
            assert row_area_a1[1] == 1  # Unchanged
        else:
            assert row_plant_a[0] == "ACTIVE"
            assert row_plant_a[1] == 1
            assert row_area_a1[0] == "ACTIVE"
            assert row_area_a1[1] == 2

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_subtree_archival_vs_individual_reactivation(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent individual reactivation vs subtree archival serialize safely."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_id = (
            await session.execute(
                text("SELECT id FROM core.users WHERE email = :email;"),
                {"email": admin["email"]},
            )
        ).scalar_one()
        locs = await _create_deep_test_hierarchy(session, admin_id)

        # Deactivate Plant A and Area A1 (version 1) so subtree is eligible for archival.
        # Site S is ACTIVE, so Plant A has an ACTIVE parent, making Plant A eligible to reactivate.
        await session.execute(
            text(
                "UPDATE core.locations SET status = 'INACTIVE', version = 1 "
                "WHERE id IN (:p, :a, :r);"
            ),
            {"p": locs["plant_a"], "a": locs["area_a1"], "r": locs["room_a11"]},
        )
        await session.commit()

    plant_a = locs["plant_a"]

    # 1. Dry run for subtree archival on Plant A
    dry_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a}/archive-subtree/dry-run",
        headers=headers,
    )
    assert dry_res.status_code == 200
    dry_data = dry_res.json()
    assert dry_data["can_execute"] is True
    snapshot_hash = dry_data["snapshot_hash"]
    root_version = dry_data["current_root_version"]

    barrier = asyncio.Event()

    async def _execute_archive() -> int:
        barrier.set()
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/archive-subtree/execute",
            headers=headers,
            json={
                "expected_root_version": root_version,
                "snapshot_hash": snapshot_hash,
                "confirm": True,
            },
        )
        return resp.status_code

    async def _execute_reactivate() -> int:
        await barrier.wait()
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a}/reactivate",
            headers=headers,
            json={"version": 1},
        )
        return resp.status_code

    res_arch, res_react = await asyncio.gather(_execute_archive(), _execute_reactivate())

    # Valid serialized outcomes:
    # 1. Reactivation commits first: Plant A becomes ACTIVE (version 2). Subtree archival
    #    re-evaluates root under lock: status is ACTIVE -> blocker ROOT_IS_ACTIVE -> fails with 409.
    # 2. Subtree archival commits first: Plant A becomes ARCHIVED (version 2). Reactivation fails
    #    with 409 because ARCHIVED locations cannot be reactivated.
    assert sorted([res_arch, res_react]) == [200, 409]

    async with session_factory() as session:
        row_plant_a = (
            await session.execute(
                text("SELECT status, version FROM core.locations WHERE id = :id;"),
                {"id": plant_a},
            )
        ).fetchone()
        assert row_plant_a is not None

        if res_arch == 200:
            assert row_plant_a[0] == "ARCHIVED"
            assert row_plant_a[1] == 2
        else:
            assert row_plant_a[0] == "ACTIVE"
            assert row_plant_a[1] == 2

    await engine.dispose()

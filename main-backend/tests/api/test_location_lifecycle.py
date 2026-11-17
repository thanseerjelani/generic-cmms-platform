"""Integration tests for Location Lifecycle Operations and Summary Endpoint.

Tests execute against cmms_test and verify:
- Deactivation (active child blockers, external dependency registry, audit trail, versioning).
- Reactivation (parent status guard, archived immutability, audit trail).
- Archival (unarchived child blocker, leaf-first archival, historical data preservation).
- Concurrency and lock serialization.
- Location summary report endpoint metrics and scope boundary enforcement.
"""

from __future__ import annotations

import asyncio
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.exceptions import NotFoundError
from app.core.security import encode_access_token
from app.modules.locations.protocols.dependency_checker import (
    DependencyBlocker,
    LocationDependencyRegistry,
)
from tests.api.test_access_control import _setup_active_admin


def _get_session_factory():
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    return engine, async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


async def _create_test_hierarchy(session: AsyncSession, admin_id: UUID) -> dict[str, UUID]:
    """Create:

    Site S (SITE)
      ├── Plant A (PLANT)
      │     └── Area A1 (AREA)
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
                :id, 'SITE-LC', 'Site Lifecycle', :type_id, 'ACTIVE', 'Asia/Kolkata',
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
                :id, 'PLANT-LCA', 'Plant LCA', :type_id, :parent_id,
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
                :id, 'AREA-LCA1', 'Area LCA1', :type_id, :parent_id,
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

    plant_b_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.locations (
                id, location_code, name, location_type_id, parent_location_id,
                status, timezone, created_by_user_id, updated_by_user_id, version
            ) VALUES (
                :id, 'PLANT-LCB', 'Plant LCB', :type_id, :parent_id,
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
        "plant_b": plant_b_id,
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
                :id, :org_id, :email, :email, 'Lifecycle Test User', 'ACTIVE',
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


# ── Deactivation Tests ─────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_deactivate_leaf_location_success(real_db_client: AsyncClient) -> None:
    """Verify that an active leaf location deactivates cleanly."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # Area A1 is an active leaf (has no children)
    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 1, "reason": "Seasonal maintenance shutdown"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "INACTIVE"
    assert data["version"] == 2

    # Verify audit log was recorded
    async with session_factory() as session:
        audit_res = await session.execute(
            text(
                "SELECT event_code, metadata FROM core.audit_logs "
                "WHERE target_id = :id ORDER BY occurred_at DESC LIMIT 1;"
            ),
            {"id": locs["area_a1"]},
        )
        audit_row = audit_res.fetchone()
        assert audit_row is not None
        assert audit_row[0] == "LOCATION_DEACTIVATED"
        meta = audit_row[1]
        assert meta["previous_status"] == "ACTIVE"
        assert meta["new_status"] == "INACTIVE"
        assert meta["reason"] == "Seasonal maintenance shutdown"

    await engine.dispose()


@pytest.mark.anyio
async def test_deactivate_blocked_by_active_children(real_db_client: AsyncClient) -> None:
    """Verify that a location cannot be deactivated while it has direct active children."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # Plant A has active child Area A1 -> must be rejected with 409
    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert resp.status_code == 409
    err = resp.json()
    assert err["error"] == "LOCATION_HAS_ACTIVE_CHILDREN"
    assert "blocking_children" in err.get("detail", {})
    blockers = err["detail"]["blocking_children"]
    assert len(blockers) == 1
    assert blockers[0]["id"] == str(locs["area_a1"])
    assert blockers[0]["location_code"] == "AREA-LCA1"
    assert blockers[0]["status"] == "ACTIVE"

    await engine.dispose()


@pytest.mark.anyio
async def test_deactivate_external_dependency_blockers(real_db_client: AsyncClient) -> None:
    """Verify external dependency checker protocol prevents deactivation when blockers exist."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # Register a mock dependency checker
    class MockAssetChecker:

        async def check_deactivation_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            if location_id == locs["plant_b"]:
                return [
                    DependencyBlocker(
                        module="ASSETS",
                        entity_type="Asset",
                        entity_id="AST-001",
                        code="CRITICAL_TURBINE",
                        message="Active turbine running in plant",
                    )
                ]
            return []

        async def check_archive_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            return []

    mock_checker = MockAssetChecker()
    LocationDependencyRegistry.register(mock_checker)

    try:
        # Plant B has no children, but has an external active asset blocker
        resp = await real_db_client.post(
            f"/api/v1/locations/{locs['plant_b']}/deactivate",
            headers=headers,
            json={"version": 1},
        )
        assert resp.status_code == 409
        err = resp.json()
        assert err["error"] == "LOCATION_BLOCKED_BY_DEPENDENCIES"
        assert len(err["detail"]["blockers"]) == 1
        assert err["detail"]["blockers"][0]["code"] == "CRITICAL_TURBINE"
    finally:
        LocationDependencyRegistry.unregister(mock_checker)

    # Now that the mock checker is unregistered, deactivation of Plant B succeeds
    resp_ok = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["status"] == "INACTIVE"

    await engine.dispose()


@pytest.mark.anyio
async def test_deactivate_optimistic_concurrency_failure(real_db_client: AsyncClient) -> None:
    """Verify that a stale version rejects deactivation with 409."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # Pass version=99 (expected 1)
    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 99},
    )
    assert resp.status_code == 409
    assert "Optimistic concurrency conflict" in resp.json()["message"]

    await engine.dispose()


# ── Reactivation Tests ────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_reactivate_location_success(real_db_client: AsyncClient) -> None:
    """Verify that an inactive location reactivates when its parent is active."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # Deactivate Area A1 first
    deact_resp = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert deact_resp.status_code == 200
    assert deact_resp.json()["version"] == 2

    # Reactivate Area A1 with version=2 (Plant A parent is active)
    react_resp = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/reactivate",
        headers=headers,
        json={"version": 2},
    )
    assert react_resp.status_code == 200
    data = react_resp.json()
    assert data["status"] == "ACTIVE"
    assert data["version"] == 3

    # Verify audit log
    async with session_factory() as session:
        audit_res = await session.execute(
            text(
                "SELECT event_code, metadata FROM core.audit_logs "
                "WHERE target_id = :id ORDER BY occurred_at DESC LIMIT 1;"
            ),
            {"id": locs["area_a1"]},
        )
        audit_row = audit_res.fetchone()
        assert audit_row is not None
        assert audit_row[0] == "LOCATION_REACTIVATED"
        assert audit_row[1]["previous_status"] == "INACTIVE"
        assert audit_row[1]["new_status"] == "ACTIVE"

    await engine.dispose()


@pytest.mark.anyio
async def test_reactivate_blocked_by_inactive_parent(real_db_client: AsyncClient) -> None:
    """Verify that an inactive child cannot reactivate while its parent is inactive."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # 1. Deactivate Area A1
    await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 1},
    )

    # 2. Deactivate Plant A (now possible because Area A1 is inactive)
    deact_plant = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert deact_plant.status_code == 200

    # 3. Attempt to reactivate Area A1 while Plant A is INACTIVE -> must return 409
    resp = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/reactivate",
        headers=headers,
        json={"version": 2},
    )
    assert resp.status_code == 409
    err = resp.json()
    assert err["error"] == "PARENT_NOT_ACTIVE"
    assert err["detail"]["parent_status"] == "INACTIVE"

    await engine.dispose()


# ── Archive Tests ─────────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_archive_lifecycle_and_historical_preservation(
    real_db_client: AsyncClient,
) -> None:
    """Verify archival requirements: leaf-first, unarchived child blocker, historical retention."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # 1. Active location cannot be archived directly (must be INACTIVE first)
    resp_active_archive = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/archive",
        headers=headers,
        json={"version": 1},
    )
    assert resp_active_archive.status_code == 409
    assert "must be INACTIVE before archiving" in resp_active_archive.json()["message"]

    # 2. Deactivate Area A1
    await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 1},
    )

    # 3. Deactivate Plant A
    await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate",
        headers=headers,
        json={"version": 1},
    )

    # 4. Attempt to archive Plant A while Area A1 is INACTIVE (not ARCHIVED) -> must return 409
    resp_plant_archive = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/archive",
        headers=headers,
        json={"version": 2},
    )
    assert resp_plant_archive.status_code == 409
    err = resp_plant_archive.json()
    assert err["error"] == "CHILDREN_NOT_ARCHIVED"
    assert len(err["detail"]["blocking_children"]) == 1
    assert err["detail"]["blocking_children"][0]["id"] == str(locs["area_a1"])

    # 5. Archive Area A1 first (leaf node)
    resp_area_archived = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/archive",
        headers=headers,
        json={"version": 2, "reason": "Plant modernization project completed"},
    )
    assert resp_area_archived.status_code == 200
    area_data = resp_area_archived.json()
    assert area_data["status"] == "ARCHIVED"
    assert area_data["archived_at"] is not None
    assert area_data["version"] == 3

    # 6. Now Plant A can be archived since all direct children are ARCHIVED
    resp_plant_archived = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/archive",
        headers=headers,
        json={"version": 2},
    )
    assert resp_plant_archived.status_code == 200
    assert resp_plant_archived.json()["status"] == "ARCHIVED"

    # 7. Archived location cannot be reactivated
    resp_react = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/reactivate",
        headers=headers,
        json={"version": 3},
    )
    assert resp_react.status_code == 409
    assert "archived locations cannot be reactivated" in resp_react.json()["message"]

    # 8. Historical detail queries still succeed
    detail_resp = await real_db_client.get(
        f"/api/v1/locations/{locs['area_a1']}",
        headers=headers,
    )
    assert detail_resp.status_code == 200
    assert detail_resp.json()["status"] == "ARCHIVED"

    await engine.dispose()


# ── Location Summary Endpoint Tests ───────────────────────────────────────────


@pytest.mark.anyio
async def test_location_summary_endpoint(real_db_client: AsyncClient) -> None:
    """Verify /summary endpoint metrics, status counts, and scope enforcement."""
    admin = await _setup_active_admin(real_db_client)
    headers = {"Authorization": f"Bearer {admin['token']}"}
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]

        locs = await _create_test_hierarchy(session, admin_id)

        # Create restricted user assigned to Plant A only
        tech_id = await _create_test_user(session, "tech_summary@test.com", org_id)
        await _assign_user_scope(session, tech_id, locs["plant_a"], admin_id)

    # 1. Summary of Site S for Admin
    # Site S has 2 direct children (Plant A, Plant B), 1 grandchild (Area A1) -> 3 descendants
    summary_res = await real_db_client.get(
        f"/api/v1/locations/{locs['site']}/summary",
        headers=headers,
    )
    assert summary_res.status_code == 200
    summary = summary_res.json()
    assert summary["location_code"] == "SITE-LC"
    assert summary["direct_children_count"] == 2
    assert summary["active_children_count"] == 2
    assert summary["inactive_children_count"] == 0
    assert summary["archived_children_count"] == 0
    assert summary["recursive_descendants_count"] == 3
    assert summary["resolved_site_code"] == "SITE-LC"
    assert summary["timezone"] == "Asia/Kolkata"

    # 2. Deactivate Area A1 and check Plant A summary
    await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 1},
    )

    plant_summary_res = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/summary",
        headers=headers,
    )
    assert plant_summary_res.status_code == 200
    plant_sum = plant_summary_res.json()
    assert plant_sum["direct_children_count"] == 1
    assert plant_sum["active_children_count"] == 0
    assert plant_sum["inactive_children_count"] == 1
    assert plant_sum["recursive_descendants_count"] == 1

    # 3. Restricted user scope enforcement on /summary
    # Login as restricted user
    # Tech does not have password in DB, but we can verify scope check via direct token or service
    async with session_factory() as session:
        from app.modules.locations.dependencies import assert_location_in_scope

        # Plant A is in tech scope
        await assert_location_in_scope(locs["plant_a"], tech_id, session)

        # Site S and Plant B are out of tech scope -> 404
        with pytest.raises(NotFoundError):
            await assert_location_in_scope(locs["site"], tech_id, session)

        with pytest.raises(NotFoundError):
            await assert_location_in_scope(locs["plant_b"], tech_id, session)

    await engine.dispose()


# ── Concurrency & Hardening Tests ─────────────────────────────────────────────


@pytest.mark.anyio
async def test_concurrent_child_creation_vs_parent_deactivation(
    real_db_client: AsyncClient,
) -> None:
    """Verify that a child cannot be created under a parent while that parent is being deactivated.

    Invariant: An INACTIVE location must not acquire an ACTIVE child.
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
        locs = await _create_test_hierarchy(session, admin_id)
        types_res = await session.execute(text("SELECT code, id FROM core.location_types;"))
        types = {row[0]: row[1] for row in types_res.fetchall()}

    plant_b_id = locs["plant_b"]

    async def _create_child() -> int:
        resp = await real_db_client.post(
            "/api/v1/locations",
            headers=headers,
            json={
                "name": "Area Concurrent B1",
                "location_type_id": str(types["AREA"]),
                "parent_location_id": str(plant_b_id),
            },
        )
        return resp.status_code

    async def _deactivate_parent() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_b_id}/deactivate",
            headers=headers,
            json={"version": 1},
        )
        return resp.status_code

    res_create, res_deact = await asyncio.gather(_create_child(), _deactivate_parent())

    # Valid serialized outcomes:
    # 1. Child creation commits first (201) -> Parent deactivation fails with 409
    # 2. Parent deactivation commits first (200) -> Child creation fails with 409
    assert (res_create == 201 and res_deact == 409) or (res_create == 409 and res_deact == 200)

    # Invariant verification in DB
    async with session_factory() as session:
        p_row = (
            await session.execute(
                text("SELECT status FROM core.locations WHERE id = :id;"),
                {"id": plant_b_id},
            )
        ).fetchone()
        assert p_row is not None
        parent_status = p_row[0]

        active_children_cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE parent_location_id = :pid AND status = 'ACTIVE';"
                ),
                {"pid": plant_b_id},
            )
        ).scalar_one()

        if parent_status == "INACTIVE":
            assert active_children_cnt == 0, "An INACTIVE location acquired an ACTIVE child!"
        else:
            assert parent_status == "ACTIVE"
            assert active_children_cnt == 1

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_child_movement_vs_parent_deactivation(
    real_db_client: AsyncClient,
) -> None:
    """Verify that moving a child into a parent while that parent is being deactivated
    cannot violate the invariant: An INACTIVE location must not acquire an ACTIVE child.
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
        locs = await _create_test_hierarchy(session, admin_id)

    area_a1_id = locs["area_a1"]
    plant_b_id = locs["plant_b"]

    async def _move_child() -> int:
        resp = await real_db_client.patch(
            f"/api/v1/locations/{area_a1_id}/parent",
            headers=headers,
            json={
                "new_parent_location_id": str(plant_b_id),
                "version": 1,
            },
        )
        return resp.status_code

    async def _deactivate_parent() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_b_id}/deactivate",
            headers=headers,
            json={"version": 1},
        )
        return resp.status_code

    res_move, res_deact = await asyncio.gather(_move_child(), _deactivate_parent())

    # Valid outcomes:
    # 1. Move commits first (200) -> Deactivation fails with 409 (active child)
    # 2. Deactivation commits first (200) -> Move fails with 409 (target parent inactive)
    assert (res_move == 200 and res_deact == 409) or (res_move == 409 and res_deact == 200)

    # Invariant verification
    async with session_factory() as session:
        p_row = (
            await session.execute(
                text("SELECT status FROM core.locations WHERE id = :id;"),
                {"id": plant_b_id},
            )
        ).fetchone()
        assert p_row is not None
        parent_status = p_row[0]

        active_children_cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE parent_location_id = :pid AND status = 'ACTIVE';"
                ),
                {"pid": plant_b_id},
            )
        ).scalar_one()

        if parent_status == "INACTIVE":
            assert active_children_cnt == 0, "An INACTIVE location acquired an ACTIVE child!"
        else:
            assert parent_status == "ACTIVE"
            assert active_children_cnt == 1

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_parent_deactivation_vs_child_reactivation(
    real_db_client: AsyncClient,
) -> None:
    """Verify that deactivating a parent while reactivating its child
    never results in: Parent = INACTIVE, Child = ACTIVE.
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
        locs = await _create_test_hierarchy(session, admin_id)

    # Initial state: Plant A = ACTIVE, Area A1 = INACTIVE
    # Deactivate Area A1 first
    deact_child = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert deact_child.status_code == 200
    area_version = deact_child.json()["version"]

    plant_a_id = locs["plant_a"]
    area_a1_id = locs["area_a1"]

    async def _deactivate_parent() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{plant_a_id}/deactivate",
            headers=headers,
            json={"version": 1},
        )
        return resp.status_code

    async def _reactivate_child() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1_id}/reactivate",
            headers=headers,
            json={"version": area_version},
        )
        return resp.status_code

    res_deact, res_react = await asyncio.gather(_deactivate_parent(), _reactivate_child())

    # Valid outcomes:
    # 1. Parent deactivation commits first (200) -> Child reactivation fails with 409
    # 2. Child reactivation commits first (200) -> Parent deactivation fails with 409
    assert (res_deact == 200 and res_react == 409) or (res_deact == 409 and res_react == 200)

    # Invariant verification: Parent INACTIVE + Child ACTIVE must NEVER occur!
    async with session_factory() as session:
        p_status = (
            await session.execute(
                text("SELECT status FROM core.locations WHERE id = :id;"),
                {"id": plant_a_id},
            )
        ).scalar_one()
        c_status = (
            await session.execute(
                text("SELECT status FROM core.locations WHERE id = :id;"),
                {"id": area_a1_id},
            )
        ).scalar_one()

        assert not (p_status == "INACTIVE" and c_status == "ACTIVE"), (
            f"Invariant violated: Parent={p_status}, Child={c_status}!"
        )

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_lifecycle_operations_on_same_location(
    real_db_client: AsyncClient,
) -> None:
    """Verify simultaneous requests against the same target location."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    area_a1_id = locs["area_a1"]

    # 1. Two concurrent deactivation requests using version 1
    async def _deact_req() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1_id}/deactivate",
            headers=headers,
            json={"version": 1, "reason": "Concurrent race"},
        )
        return resp.status_code

    r1, r2 = await asyncio.gather(_deact_req(), _deact_req())
    # Exactly one succeeds (200), one fails with 409
    assert sorted([r1, r2]) == [200, 409]

    # Check version in DB is exactly 2 (incremented once)
    async with session_factory() as session:
        v = (
            await session.execute(
                text("SELECT version, status FROM core.locations WHERE id = :id;"),
                {"id": area_a1_id},
            )
        ).fetchone()
        assert v is not None
        assert v[0] == 2
        assert v[1] == "INACTIVE"

    # 2. Concurrently reactivate vs archive on the now INACTIVE location (both version 2)
    async def _react_req() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1_id}/reactivate",
            headers=headers,
            json={"version": 2},
        )
        return resp.status_code

    async def _arch_req() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1_id}/archive",
            headers=headers,
            json={"version": 2, "reason": "Concurrent archive race"},
        )
        return resp.status_code

    r_react, r_arch = await asyncio.gather(_react_req(), _arch_req())
    assert sorted([r_react, r_arch]) == [200, 409]

    # Check final version is exactly 3 (incremented once more)
    async with session_factory() as session:
        v_final = (
            await session.execute(
                text("SELECT version, status FROM core.locations WHERE id = :id;"),
                {"id": area_a1_id},
            )
        ).fetchone()
        assert v_final is not None
        assert v_final[0] == 3
        assert v_final[1] in ("ACTIVE", "ARCHIVED")

    await engine.dispose()


@pytest.mark.anyio
async def test_audit_transaction_consistency_and_rollback(
    real_db_client: AsyncClient,
) -> None:
    """Verify that audit writes occur in the same transaction as status updates.

    If an operation fails, zero audit records are persisted.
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
        locs = await _create_test_hierarchy(session, admin_id)

    plant_a_id = locs["plant_a"]
    area_a1_id = locs["area_a1"]

    # 1. Attempt invalid deactivation of Plant A (blocked by active child Area A1)
    failed_res = await real_db_client.post(
        f"/api/v1/locations/{plant_a_id}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert failed_res.status_code == 409

    # Verify 0 audit records were created for Plant A
    async with session_factory() as session:
        audit_count = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.audit_logs "
                    "WHERE target_id = :tid AND event_code = 'LOCATION_DEACTIVATED';"
                ),
                {"tid": plant_a_id},
            )
        ).scalar_one()
        assert audit_count == 0

    # 2. Successful deactivation of Area A1
    success_res = await real_db_client.post(
        f"/api/v1/locations/{area_a1_id}/deactivate",
        headers=headers,
        json={"version": 1, "reason": "Maintenance overhaul"},
    )
    assert success_res.status_code == 200

    # Verify exactly 1 audit record with all metadata fields
    async with session_factory() as session:
        audit_row = (
            await session.execute(
                text(
                    "SELECT event_code, actor_user_id, target_id, target_type, metadata "
                    "FROM core.audit_logs WHERE target_id = :tid ORDER BY occurred_at DESC LIMIT 1;"
                ),
                {"tid": area_a1_id},
            )
        ).fetchone()
        assert audit_row is not None
        assert audit_row[0] == "LOCATION_DEACTIVATED"
        assert audit_row[1] == admin_id
        assert audit_row[2] == area_a1_id
        assert audit_row[3] == "location"
        meta = audit_row[4]
        assert meta["previous_status"] == "ACTIVE"
        assert meta["new_status"] == "INACTIVE"
        assert meta["previous_version"] == 1
        assert meta["new_version"] == 2
        assert meta["reason"] == "Maintenance overhaul"

    await engine.dispose()


@pytest.mark.anyio
async def test_dependency_registry_hardening(real_db_client: AsyncClient) -> None:
    """Verify registry idempotency, failure-closed semantics, and teardown cleanliness."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    class BrokenChecker:
        async def check_deactivation_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            raise RuntimeError("Database connection timed out during asset scan!")

        async def check_archive_blockers(
            self, location_id: UUID, session: AsyncSession
        ) -> list[DependencyBlocker]:
            raise RuntimeError("Failed to verify work orders!")

    checker = BrokenChecker()

    # 1. Idempotent registration
    LocationDependencyRegistry.register(checker)
    LocationDependencyRegistry.register(checker)
    assert len(LocationDependencyRegistry._checkers) == 1

    try:
        # 2. Deactivation check fails closed with 409
        resp = await real_db_client.post(
            f"/api/v1/locations/{locs['area_a1']}/deactivate",
            headers=headers,
            json={"version": 1},
        )
        assert resp.status_code == 409
        err = resp.json()
        assert err["error"] == "LOCATION_BLOCKED_BY_DEPENDENCIES"
        assert "dependency check failed closed" in err["message"]
    finally:
        LocationDependencyRegistry.clear()
        assert len(LocationDependencyRegistry._checkers) == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_lifecycle_rbac_and_scope_regressions(real_db_client: AsyncClient) -> None:
    """Verify RBAC permissions and scope isolation for all lifecycle endpoints."""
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
        locs = await _create_test_hierarchy(session, admin_id)

    # 1. Unauthenticated request -> 401
    resp_unauth = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        json={"version": 1},
    )
    assert resp_unauth.status_code == 401

    # 2. Authenticated user without locations.deactivate permission -> 403
    settings = get_settings()
    async with session_factory() as session:
        no_perm_user_id = await _create_test_user(session, "no_perm_user@test.com", org_id)

    no_perm_token = encode_access_token(no_perm_user_id, settings)
    no_perm_headers = {"Authorization": f"Bearer {no_perm_token}"}

    resp_deact_403 = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/deactivate",
        headers=no_perm_headers,
        json={"version": 1},
    )
    assert resp_deact_403.status_code == 403

    resp_react_403 = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/reactivate",
        headers=no_perm_headers,
        json={"version": 1},
    )
    assert resp_react_403.status_code == 403

    resp_arch_403 = await real_db_client.post(
        f"/api/v1/locations/{locs['area_a1']}/archive",
        headers=no_perm_headers,
        json={"version": 1},
    )
    assert resp_arch_403.status_code == 403

    # 3. User with ADMIN role but restricted scope (scoped to Plant A only)
    # Accessing Plant B -> 404 (Out of scope)
    async with session_factory() as session:
        scoped_admin_id = await _create_test_user(session, "scoped_admin@test.com", org_id)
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

    # Calling deactivate on Plant B (outside scope of Plant A) -> 404
    resp_scope_404 = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/deactivate",
        headers=scoped_headers,
        json={"version": 1},
    )
    assert resp_scope_404.status_code == 404

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_movement_vs_reactivation(real_db_client: AsyncClient) -> None:
    """Verify concurrent movement to new parent versus reactivation on the same location.

    Ensures consistent lock ordering, zero deadlocks, and strict optimistic concurrency.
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
        locs = await _create_test_hierarchy(session, admin_id)

    area_a1_id = locs["area_a1"]
    plant_b_id = locs["plant_b"]

    # Initial state: Area A1 is INACTIVE (version 1)
    deact_res = await real_db_client.post(
        f"/api/v1/locations/{area_a1_id}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert deact_res.status_code == 200
    current_version = deact_res.json()["version"]
    assert current_version == 2

    # Concurrently execute:
    # 1. Move Area A1 to Plant B (version 2)
    # 2. Reactivate Area A1 (version 2)
    async def _move_req() -> int:
        resp = await real_db_client.patch(
            f"/api/v1/locations/{area_a1_id}/parent",
            headers=headers,
            json={"new_parent_location_id": str(plant_b_id), "version": current_version},
        )
        return resp.status_code

    async def _react_req() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1_id}/reactivate",
            headers=headers,
            json={"version": current_version},
        )
        return resp.status_code

    r_move, r_react = await asyncio.gather(_move_req(), _react_req())

    # Exactly one mutation succeeds with 200; competing stale version fails with 409
    assert sorted([r_move, r_react]) == [200, 409]

    # Database verification: version incremented exactly once (from 2 to 3)
    async with session_factory() as session:
        loc_row = (
            await session.execute(
                text(
                    "SELECT version, status, parent_location_id "
                    "FROM core.locations WHERE id = :id;"
                ),
                {"id": area_a1_id},
            )
        ).fetchone()
        assert loc_row is not None
        assert loc_row[0] == 3

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_same_parent_movement_vs_reactivation(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent same-parent (no-op) movement versus reactivation.

    Both operations lock the exact same pair {location_id, parent_id}.
    Enforces sorted UUID locking rule, proving zero deadlocks and correct serialization.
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
        locs = await _create_test_hierarchy(session, admin_id)

    area_a1_id = locs["area_a1"]
    plant_a_id = locs["plant_a"]

    # Deactivate Area A1 first so it is INACTIVE at version 2
    deact_res = await real_db_client.post(
        f"/api/v1/locations/{area_a1_id}/deactivate",
        headers=headers,
        json={"version": 1},
    )
    assert deact_res.status_code == 200
    current_version = deact_res.json()["version"]
    assert current_version == 2

    # Concurrently execute:
    # 1. Move Area A1 to same parent Plant A (no-op move, version 2)
    # 2. Reactivate Area A1 (version 2)
    async def _move_noop() -> int:
        resp = await real_db_client.patch(
            f"/api/v1/locations/{area_a1_id}/parent",
            headers=headers,
            json={"new_parent_location_id": str(plant_a_id), "version": current_version},
        )
        return resp.status_code

    async def _react_child() -> int:
        resp = await real_db_client.post(
            f"/api/v1/locations/{area_a1_id}/reactivate",
            headers=headers,
            json={"version": current_version},
        )
        return resp.status_code

    r_move, r_react = await asyncio.gather(_move_noop(), _react_child())

    # When no-op move runs, it returns 200 without changing version.
    # Reactivation sets status to ACTIVE and increments version to 3.
    # Because lock ordering is identical (sorted UUIDs), no deadlock can occur!
    assert 200 in [r_move, r_react]
    assert sorted([r_move, r_react]) in ([200, 200], [200, 409])

    async with session_factory() as session:
        final_row = (
            await session.execute(
                text(
                    "SELECT version, status, parent_location_id "
                    "FROM core.locations WHERE id = :id;"
                ),
                {"id": area_a1_id},
            )
        ).fetchone()
        assert final_row is not None
        assert final_row[2] == plant_a_id

    await engine.dispose()


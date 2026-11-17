"""Integration tests for Location Scope Administration APIs (Stage 3E).

Tests run against cmms_test and verify:
1. Admin inspects GLOBAL user (scopes=[], count=0).
2. Admin inspects RESTRICTED user (returns assigned roots).
3. Admin assigns 1 location scope.
4. Admin assigns multiple location scopes.
5. Admin replaces existing assignments.
6. Admin removes an assignment via replacement.
7. Admin switches user to GLOBAL.
8. GLOBAL response has 0 scope records.
9. Non-authorized user gets 403.
10. Custom role cannot gain locations.manage_scopes (assignable_to_custom_roles=False).
11. Self-scope modification rejected (403).
12. Unknown target user -> 404.
13. Unknown location ID -> 404.
14. Duplicate location IDs -> 422.
15. GLOBAL with non-empty IDs -> 422.
16. RESTRICTED with empty IDs -> 422.
17. Scope replacement creates audit metadata.
18. Scope removal creates audit metadata.
19. Audit-write failure rolls back scope changes.
20. Concurrent scope replacements serialize without mixed assignments.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import encode_access_token
from app.modules.identity.models import AuditLog, User
from app.modules.locations.models.location_scope import UserLocationScope
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


async def _get_admin_user_and_org(email: str) -> tuple[UUID, UUID]:
    """Retrieve admin User ID and Organization ID from database."""
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(select(User).where(User.email == email))
        user = res.scalar_one()
        return user.id, user.organization_id


async def _create_test_user(email: str, org_id: UUID) -> UUID:
    """Create a secondary active test user."""
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        user_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :email, :email, 'Target Test User', 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {"id": user_id, "org_id": org_id, "email": email.lower()},
        )
        await session.commit()
        return user_id


async def _create_test_hierarchy(admin_user_id: UUID) -> dict[str, UUID]:
    """Create test locations (Site S, Plant A, Plant B)."""
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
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
                    :id, 'SITE-S', 'Site S', :type_id, 'ACTIVE', 'Asia/Kolkata',
                    :admin_id, :admin_id, 1
                );
                """
            ),
            {"id": site_id, "type_id": types["SITE"], "admin_id": admin_user_id},
        )

        plant_a_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'PLANT-A', 'Plant A', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": plant_a_id,
                "type_id": types["PLANT"],
                "parent_id": site_id,
                "admin_id": admin_user_id,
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
                    :id, 'PLANT-B', 'Plant B', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": plant_b_id,
                "type_id": types["PLANT"],
                "parent_id": site_id,
                "admin_id": admin_user_id,
            },
        )

        await session.commit()
        return {
            "site_s": site_id,
            "plant_a": plant_a_id,
            "plant_b": plant_b_id,
        }


# ── Test 1: Admin inspects GLOBAL user ────────────────────────────────────────


@pytest.mark.anyio
async def test_admin_inspect_global_user(real_db_client: AsyncClient) -> None:
    """Admin inspects user with 0 assigned scopes; returns scope_mode=GLOBAL, scopes=[], count=0."""
    admin = await _setup_active_admin(real_db_client)
    _admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("global-inspect@cmms.org", org_id)

    res = await real_db_client.get(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["user_id"] == str(target_user_id)
    assert data["scope_mode"] == "GLOBAL"
    assert data["scopes"] == []
    assert data["scope_count"] == 0


# ── Test 2: Admin inspects RESTRICTED user ─────────────────────────────────────


@pytest.mark.anyio
async def test_admin_inspect_restricted_user(real_db_client: AsyncClient) -> None:
    """Admin inspects user with assigned scopes; returns scope_mode=RESTRICTED with root details."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("restricted-inspect@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    # Assign Plant A directly in DB
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id, created_by_user_id) "
                "VALUES (:user_id, :loc_id, :admin_id);"
            ),
            {"user_id": target_user_id, "loc_id": locs["plant_a"], "admin_id": admin_id},
        )
        await session.commit()

    res = await real_db_client.get(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["user_id"] == str(target_user_id)
    assert data["scope_mode"] == "RESTRICTED"
    assert data["scope_count"] == 1
    assert len(data["scopes"]) == 1
    scope_item = data["scopes"][0]
    assert scope_item["location_id"] == str(locs["plant_a"])
    assert scope_item["location_code"] == "PLANT-A"
    assert scope_item["location_name"] == "Plant A"
    assert scope_item["location_type"] == "PLANT"
    assert scope_item["status"] == "ACTIVE"


# ── Test 3: Admin assigns 1 location scope ─────────────────────────────────────


@pytest.mark.anyio
async def test_admin_assign_single_location_scope(real_db_client: AsyncClient) -> None:
    """Admin assigns single location scope to a previously GLOBAL user."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("assign-single@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    payload = {
        "scope_mode": "RESTRICTED",
        "location_ids": [str(locs["plant_a"])],
    }
    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=payload,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["scope_mode"] == "RESTRICTED"
    assert data["scope_count"] == 1
    assert data["scopes"][0]["location_id"] == str(locs["plant_a"])


# ── Test 4: Admin assigns multiple location scopes ─────────────────────────────


@pytest.mark.anyio
async def test_admin_assign_multiple_location_scopes(real_db_client: AsyncClient) -> None:
    """Admin assigns multiple location scopes in a single atomic request."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("assign-multiple@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    payload = {
        "scope_mode": "RESTRICTED",
        "location_ids": [str(locs["plant_a"]), str(locs["plant_b"])],
    }
    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=payload,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["scope_mode"] == "RESTRICTED"
    assert data["scope_count"] == 2
    returned_ids = {s["location_id"] for s in data["scopes"]}
    assert returned_ids == {str(locs["plant_a"]), str(locs["plant_b"])}


# ── Test 5: Admin replaces existing assignments ────────────────────────────────


@pytest.mark.anyio
async def test_admin_replaces_existing_assignments(real_db_client: AsyncClient) -> None:
    """Admin replaces Plant A assignment with Plant B assignment."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("replace-assignments@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    # Initial assignment: Plant A
    res1 = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )
    assert res1.status_code == 200

    # Replacement: Plant B
    res2 = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_b"])]},
    )
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["scope_count"] == 1
    assert data2["scopes"][0]["location_id"] == str(locs["plant_b"])


# ── Test 6: Admin removes an assignment via replacement ─────────────────────────


@pytest.mark.anyio
async def test_admin_removes_assignment_via_replacement(real_db_client: AsyncClient) -> None:
    """User has Plant A and Plant B; admin replaces with Plant A only (removing Plant B)."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("remove-assignment@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    # Initial: Plant A and Plant B
    res1 = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "scope_mode": "RESTRICTED",
            "location_ids": [str(locs["plant_a"]), str(locs["plant_b"])],
        },
    )
    assert res1.status_code == 200
    assert res1.json()["scope_count"] == 2

    # Replace with Plant A only
    res2 = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["scope_count"] == 1
    assert data2["scopes"][0]["location_id"] == str(locs["plant_a"])


# ── Test 7: Admin switches user to GLOBAL ──────────────────────────────────────


@pytest.mark.anyio
async def test_admin_switches_user_to_global(real_db_client: AsyncClient) -> None:
    """Admin sets scope_mode=GLOBAL with empty location_ids, returning user to GLOBAL mode."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("switch-global@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    # Restrict user
    res1 = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )
    assert res1.status_code == 200
    assert res1.json()["scope_mode"] == "RESTRICTED"

    # Switch to GLOBAL
    res2 = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "GLOBAL", "location_ids": []},
    )
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["scope_mode"] == "GLOBAL"
    assert data2["scopes"] == []
    assert data2["scope_count"] == 0


# ── Test 8: GLOBAL response has zero scope records in database ─────────────────


@pytest.mark.anyio
async def test_global_response_has_zero_db_scope_records(real_db_client: AsyncClient) -> None:
    """Verify that switching to GLOBAL deletes all rows from core.user_location_scopes in DB."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("zero-db-records@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )
    await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "GLOBAL", "location_ids": []},
    )

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        stmt = select(UserLocationScope).where(UserLocationScope.user_id == target_user_id)
        res = await session.execute(stmt)
        assert len(res.scalars().all()) == 0


# ── Test 9: Non-authorized user gets 403 ───────────────────────────────────────


@pytest.mark.anyio
async def test_non_authorized_user_forbidden(real_db_client: AsyncClient) -> None:
    """Non-admin user without locations.manage_scopes permission receives 403 on GET and PUT."""
    from app.modules.access_control.models import Role, UserRole

    admin = await _setup_active_admin(real_db_client)
    _admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    unauthorized_user_id = await _create_test_user("unauth-tech@cmms.org", org_id)
    target_user_id = await _create_test_user("target-for-unauth@cmms.org", org_id)

    # Assign TECHNICIAN role so caller is an active user with valid role
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        role_res = await session.execute(select(Role).where(Role.code == "TECHNICIAN"))
        tech_role = role_res.scalar_one()
        session.add(UserRole(user_id=unauthorized_user_id, role_id=tech_role.id))
        await session.commit()

    token = encode_access_token(unauthorized_user_id, settings)

    get_res = await real_db_client.get(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert get_res.status_code == 403

    put_res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {token}"},
        json={"scope_mode": "GLOBAL", "location_ids": []},
    )
    assert put_res.status_code == 403


# ── Test 10: Custom role cannot gain manage_scopes permission ──────────────────


@pytest.mark.anyio
async def test_custom_role_cannot_gain_manage_scopes_permission(
    real_db_client: AsyncClient,
) -> None:
    """locations.manage_scopes has assignable_to_custom_roles=FALSE; custom role is rejected."""
    admin = await _setup_active_admin(real_db_client)

    payload = {
        "name": "Custom Scope Manager",
        "code": "CUSTOM_SCOPE_MGR",
        "description": "Attempting to grant locations.manage_scopes to custom role",
        "permission_codes": ["locations.manage_scopes"],
    }
    res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=payload,
    )
    assert res.status_code == 422
    assert "restricted and cannot be assigned to custom roles" in res.text


# ── Test 11: Self-scope modification rejected (403) ───────────────────────────


@pytest.mark.anyio
async def test_self_scope_modification_rejected(real_db_client: AsyncClient) -> None:
    """Administrator attempting to modify their own location scope is rejected with 403."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, _org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_test_hierarchy(admin_id)

    res = await real_db_client.put(
        f"/api/v1/users/{admin_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )
    assert res.status_code == 403
    assert "cannot modify their own location scopes" in res.text


# ── Test 12: Unknown target user -> 404 ───────────────────────────────────────


@pytest.mark.anyio
async def test_unknown_target_user_returns_404(real_db_client: AsyncClient) -> None:
    """Non-existent target user ID returns 404 on both GET and PUT."""
    admin = await _setup_active_admin(real_db_client)
    random_user_id = uuid4()

    get_res = await real_db_client.get(
        f"/api/v1/users/{random_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert get_res.status_code == 404

    put_res = await real_db_client.put(
        f"/api/v1/users/{random_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "GLOBAL", "location_ids": []},
    )
    assert put_res.status_code == 404


# ── Test 13: Unknown location ID -> 404 ───────────────────────────────────────


@pytest.mark.anyio
async def test_unknown_location_id_returns_404(real_db_client: AsyncClient) -> None:
    """Non-existent location ID in location_ids returns 404."""
    admin = await _setup_active_admin(real_db_client)
    _admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("unknown-loc@cmms.org", org_id)
    random_loc_id = uuid4()

    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(random_loc_id)]},
    )
    assert res.status_code == 404
    assert "Location(s) not found" in res.text


# ── Test 14: Duplicate location IDs -> 422 ─────────────────────────────────────


@pytest.mark.anyio
async def test_duplicate_location_ids_returns_422(real_db_client: AsyncClient) -> None:
    """Request payload with duplicate location IDs is rejected with 422."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("dupe-loc@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "scope_mode": "RESTRICTED",
            "location_ids": [str(locs["plant_a"]), str(locs["plant_a"])],
        },
    )
    assert res.status_code == 422
    assert "Duplicate location IDs are not allowed" in res.text


# ── Test 15: GLOBAL with non-empty IDs -> 422 ─────────────────────────────────


@pytest.mark.anyio
async def test_global_with_non_empty_ids_returns_422(real_db_client: AsyncClient) -> None:
    """scope_mode=GLOBAL with non-empty location_ids is rejected with 422."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("global-non-empty@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "scope_mode": "GLOBAL",
            "location_ids": [str(locs["plant_a"])],
        },
    )
    assert res.status_code == 422
    assert "location_ids must be empty when scope_mode is GLOBAL" in res.text


# ── Test 16: RESTRICTED with empty IDs -> 422 ─────────────────────────────────


@pytest.mark.anyio
async def test_restricted_with_empty_ids_returns_422(real_db_client: AsyncClient) -> None:
    """scope_mode=RESTRICTED with empty location_ids is rejected with 422."""
    admin = await _setup_active_admin(real_db_client)
    _admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("restricted-empty@cmms.org", org_id)

    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "scope_mode": "RESTRICTED",
            "location_ids": [],
        },
    )
    assert res.status_code == 422
    assert "location_ids must contain at least one location ID" in res.text


# ── Test 17: Scope replacement creates audit metadata ─────────────────────────


@pytest.mark.anyio
async def test_scope_replacement_creates_audit_metadata(real_db_client: AsyncClient) -> None:
    """Scope assignment records USER_LOCATION_SCOPES_UPDATED audit log with metadata."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("audit-replace@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    res = await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )
    assert res.status_code == 200

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        stmt = (
            select(AuditLog)
            .where(
                AuditLog.event_code == "USER_LOCATION_SCOPES_UPDATED",
                AuditLog.target_id == target_user_id,
            )
            .order_by(AuditLog.occurred_at.desc())
        )
        res_audit = await session.execute(stmt)
        audit = res_audit.scalar_one()
        assert audit.actor_user_id == admin_id
        assert audit.target_type == "user"
        meta = audit.metadata_
        assert meta["actor_user_id"] == str(admin_id)
        assert meta["target_user_id"] == str(target_user_id)
        assert meta["previous_scope_mode"] == "GLOBAL"
        assert meta["previous_location_ids"] == []
        assert meta["new_scope_mode"] == "RESTRICTED"
        assert meta["new_location_ids"] == [str(locs["plant_a"])]
        assert meta["added_location_ids"] == [str(locs["plant_a"])]
        assert meta["removed_location_ids"] == []


# ── Test 18: Scope removal creates audit metadata ─────────────────────────────


@pytest.mark.anyio
async def test_scope_removal_creates_audit_metadata(real_db_client: AsyncClient) -> None:
    """Transitioning from RESTRICTED to GLOBAL records audit log showing removal."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("audit-remove@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    # 1. Assign scope
    await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 2. Revert to GLOBAL
    await real_db_client.put(
        f"/api/v1/users/{target_user_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "GLOBAL", "location_ids": []},
    )

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        stmt = (
            select(AuditLog)
            .where(
                AuditLog.event_code == "USER_LOCATION_SCOPES_UPDATED",
                AuditLog.target_id == target_user_id,
            )
            .order_by(AuditLog.occurred_at.desc())
        )
        res_audit = await session.execute(stmt)
        audits = res_audit.scalars().all()
        assert len(audits) >= 2
        latest = audits[0]
        assert latest.metadata_["actor_user_id"] == str(admin_id)
        assert latest.metadata_["target_user_id"] == str(target_user_id)
        assert latest.metadata_["previous_scope_mode"] == "RESTRICTED"
        assert latest.metadata_["previous_location_ids"] == [str(locs["plant_a"])]
        assert latest.metadata_["new_scope_mode"] == "GLOBAL"
        assert latest.metadata_["new_location_ids"] == []
        assert latest.metadata_["added_location_ids"] == []
        assert latest.metadata_["removed_location_ids"] == [str(locs["plant_a"])]


# ── Test 19: Audit-write failure rolls back scope changes ─────────────────────


@pytest.mark.anyio
async def test_audit_write_failure_rolls_back_scope_changes(
    real_db_client: AsyncClient,
) -> None:
    """If audit log emission fails, the database transaction rolls back; no scopes persist."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("audit-failure-rollback@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    # Patch AuditLog instantiation to raise an error during service execution
    with patch(
        "app.modules.locations.services.scope_admin_service.AuditLog",
        side_effect=RuntimeError("Simulated audit disk failure"),
    ):
        with pytest.raises(RuntimeError, match="Simulated audit disk failure"):
            await real_db_client.put(
                f"/api/v1/users/{target_user_id}/location-scopes",
                headers={"Authorization": f"Bearer {admin['token']}"},
                json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
            )

    # Verify database was rolled back: target user has NO scope rows
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        stmt = select(UserLocationScope).where(UserLocationScope.user_id == target_user_id)
        res = await session.execute(stmt)
        assert len(res.scalars().all()) == 0


# ── Test 20: Concurrent scope replacements serialize without mixed assignments 


@pytest.mark.anyio
async def test_concurrent_scope_replacements_serialize(real_db_client: AsyncClient) -> None:
    """Concurrent scope update requests for same target user serialize cleanly via row lock."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    target_user_id = await _create_test_user("concurrent-scope@cmms.org", org_id)
    locs = await _create_test_hierarchy(admin_id)

    payload_a = {"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]}
    payload_b = {"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_b"])]}

    async def put_scope(payload: dict) -> int:
        res = await real_db_client.put(
            f"/api/v1/users/{target_user_id}/location-scopes",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json=payload,
        )
        return res.status_code

    # Dispatch both concurrent updates simultaneously
    status_a, status_b = await asyncio.gather(
        put_scope(payload_a),
        put_scope(payload_b),
    )

    assert status_a == 200
    assert status_b == 200

    # Final DB state must be cleanly either Plant A OR Plant B (exactly 1 row), never both (mixed)
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        stmt = select(UserLocationScope.location_id).where(
            UserLocationScope.user_id == target_user_id
        )
        res = await session.execute(stmt)
        final_ids = set(res.scalars().all())
        assert len(final_ids) == 1
        assert final_ids in ({locs["plant_a"]}, {locs["plant_b"]})

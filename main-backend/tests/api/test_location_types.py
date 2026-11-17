"""API Integration tests for Location Types and Transition Matrix."""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient

from app.modules.locations.repositories.location_type_repository import LocationTypeRepository
from tests.api.test_access_control import _setup_active_admin
from tests.api.test_teams import _create_active_user


@pytest.mark.anyio
async def test_location_types_list_and_rbac(real_db_client: AsyncClient) -> None:
    """Verify listing location types with permissions and roles."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Unauthenticated request -> 401
    unauth_res = await real_db_client.get("/api/v1/location-types")
    assert unauth_res.status_code == 401

    # 2. Admin can list location types -> 200
    admin_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_res.status_code == 200
    data = admin_res.json()
    assert len(data) >= 7

    codes = [item["code"] for item in data]
    assert "SITE" in codes
    assert "PLANT" in codes
    assert "ROOM" in codes

    # Verify transitions attached to SITE
    site_type = next(t for t in data if t["code"] == "SITE")
    assert site_type["is_site_level"] is True
    assert site_type["is_root_type"] is True
    assert len(site_type["allowed_child_type_ids"]) > 0

    # 3. Technician (has locations.read) can also list types
    tech = await _create_active_user(
        real_db_client, admin["token"], "Tech User", "tech@facility.example.com", "TECHNICIAN"
    )
    tech_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {tech['token']}"},
    )
    assert tech_res.status_code == 200
    assert len(tech_res.json()) == len(data)


@pytest.mark.anyio
async def test_location_type_create_and_validation(real_db_client: AsyncClient) -> None:
    """Verify creating a custom location type, code normalization, and conflict handling."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Manager attempts to create a location type -> 403 Forbidden (lacks location_types.manage)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager User", "mgr@facility.example.com", "MANAGER"
    )
    forbidden_res = await real_db_client.post(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "code": "BAY",
            "name": "Loading Bay",
            "description": "Loading bay location",
            "is_root_type": False,
            "is_site_level": False,
            "sort_order": 10,
        },
    )
    assert forbidden_res.status_code == 403

    # 2. Admin creates custom location type with lowercase code (auto-uppercased)
    create_res = await real_db_client.post(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "code": "bay",  # Normalized to upper BAY
            "name": "Loading Bay",
            "description": "Industrial loading bay area",
            "is_root_type": False,
            "is_site_level": False,
            "sort_order": 10,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["code"] == "BAY"
    assert created["name"] == "Loading Bay"
    assert created["is_root_type"] is False
    assert created["is_site_level"] is False
    assert created["sort_order"] == 10

    # 3. Duplicate code -> 409 Conflict
    dup_res = await real_db_client.post(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "code": "BAY",
            "name": "Another Bay",
        },
    )
    assert dup_res.status_code == 409


@pytest.mark.anyio
async def test_location_type_update_and_site_level_immutability(
    real_db_client: AsyncClient,
) -> None:
    """Verify updating location type attributes and site level immutability."""
    admin = await _setup_active_admin(real_db_client)

    # Get SITE type id
    list_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    site_type = next(t for t in list_res.json() if t["code"] == "SITE")
    site_id = site_type["id"]

    # 1. Update name and description -> 200 OK
    update_res = await real_db_client.patch(
        f"/api/v1/location-types/{site_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Global Site",
            "description": "Enterprise main site",
            "sort_order": 1,
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["name"] == "Global Site"
    assert updated["description"] == "Enterprise main site"

    # 2a. In Phase 1 (no core.locations table/records exist yet),
    # updating is_site_level is permitted without SQL errors
    permit_res = await real_db_client.patch(
        f"/api/v1/location-types/{site_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"is_site_level": False},
    )
    assert permit_res.status_code == 200
    assert permit_res.json()["is_site_level"] is False

    # Restore is_site_level back to True
    restore_res = await real_db_client.patch(
        f"/api/v1/location-types/{site_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"is_site_level": True},
    )
    assert restore_res.status_code == 200
    assert restore_res.json()["is_site_level"] is True

    # 2b. When locations of this type exist (Phase 2 protection),
    # changing is_site_level is rejected with 409 Conflict
    with patch.object(
        LocationTypeRepository, "has_locations", new_callable=AsyncMock, return_value=True
    ):
        conflict_res = await real_db_client.patch(
            f"/api/v1/location-types/{site_id}",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"is_site_level": False},
        )
        assert conflict_res.status_code == 409
        assert "locations of this type already exist" in conflict_res.json()["message"]

    # 3. Non-existent ID -> 404 Not Found
    non_existent = str(uuid.uuid4())
    not_found = await real_db_client.patch(
        f"/api/v1/location-types/{non_existent}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Does not exist"},
    )
    assert not_found.status_code == 404


@pytest.mark.anyio
async def test_transition_matrix_update_and_validation(real_db_client: AsyncClient) -> None:
    """Verify updating the location type transition matrix."""
    admin = await _setup_active_admin(real_db_client)

    list_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_by_code = {t["code"]: t["id"] for t in list_res.json()}
    site_id = types_by_code["SITE"]
    plant_id = types_by_code["PLANT"]
    bldg_id = types_by_code["BUILDING"]

    # 1. Manager attempts to update transitions -> 403 Forbidden
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager User", "mgr_trans@facility.example.com", "MANAGER"
    )
    forbidden = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"transitions": [{"parent_type_id": site_id, "child_type_id": plant_id}]},
    )
    assert forbidden.status_code == 403

    # 2. Invalid parent UUID -> 422 Unprocessable Content (ValidationError)
    invalid_uuid = str(uuid.uuid4())
    invalid_res = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": [{"parent_type_id": invalid_uuid, "child_type_id": plant_id}]},
    )
    assert invalid_res.status_code == 422
    assert "Invalid transition" in invalid_res.json()["message"]

    # 3. Admin successfully sets new transitions
    new_transitions = [
        {"parent_type_id": site_id, "child_type_id": plant_id},
        {"parent_type_id": site_id, "child_type_id": bldg_id},
        {"parent_type_id": plant_id, "child_type_id": bldg_id},
    ]
    update_res = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": new_transitions},
    )
    assert update_res.status_code == 200
    res_data = update_res.json()
    assert len(res_data["transitions"]) == 3

    # 4. Verify reflected in GET /location-types
    refreshed = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    site_refreshed = next(t for t in refreshed.json() if t["code"] == "SITE")
    assert set(site_refreshed["allowed_child_type_ids"]) == {plant_id, bldg_id}

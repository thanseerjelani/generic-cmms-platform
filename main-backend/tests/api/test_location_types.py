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
    """Verify listing location types with permissions, default 6 types, and multi-site 7 types."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Unauthenticated request -> 401
    unauth_res = await real_db_client.get("/api/v1/location-types")
    assert unauth_res.status_code == 401

    # 2. Admin lists location types in single-factory mode (default) -> exactly 6 types
    admin_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_res.status_code == 200
    data = admin_res.json()
    assert len(data) == 6

    codes = [item["code"] for item in data]
    assert "SITE" not in codes
    assert "PLANT" in codes
    assert "AREA" in codes
    assert "BUILDING" in codes
    assert "FLOOR" in codes
    assert "ZONE" in codes
    assert "ROOM" in codes

    # Root capability metadata in single-factory mode:
    # PLANT is root type; others are not root types
    plant_type = next(t for t in data if t["code"] == "PLANT")
    assert plant_type["is_root_type"] is True
    assert plant_type["is_site_level"] is False
    assert len(plant_type["allowed_child_type_ids"]) > 0

    for item in data:
        if item["code"] != "PLANT":
            assert item["is_root_type"] is False

    # include_inactive=True must NOT expose Site when disabled
    inactive_res = await real_db_client.get(
        "/api/v1/location-types?include_inactive=true",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert inactive_res.status_code == 200
    inactive_codes = [item["code"] for item in inactive_res.json()]
    assert "SITE" not in inactive_codes

    # 3. Technician (has locations.read) can also list types
    tech = await _create_active_user(
        real_db_client, admin["token"], "Tech User", "tech@facility.example.com", "TECHNICIAN"
    )
    tech_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {tech['token']}"},
    )
    assert tech_res.status_code == 200
    assert len(tech_res.json()) == 6

    # 4. Multi-site enabled returns 7 types with correct root metadata
    patch_settings_res = await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": True}},
    )
    assert patch_settings_res.status_code == 200

    ms_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert ms_res.status_code == 200
    ms_data = ms_res.json()
    assert len(ms_data) == 7
    ms_codes = [item["code"] for item in ms_data]
    assert "SITE" in ms_codes
    assert "PLANT" in ms_codes

    ms_site = next(t for t in ms_data if t["code"] == "SITE")
    assert ms_site["is_root_type"] is True
    assert ms_site["is_site_level"] is True

    # Under multi-site mode, PLANT requires a Site parent (not root permitted)
    ms_plant = next(t for t in ms_data if t["code"] == "PLANT")
    assert ms_plant["is_root_type"] is False

    # Reset back to single-factory default
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )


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

    # Get PLANT type id
    list_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type = next(t for t in list_res.json() if t["code"] == "PLANT")
    plant_id = plant_type["id"]

    # 1. Update name and description -> 200 OK
    update_res = await real_db_client.patch(
        f"/api/v1/location-types/{plant_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Factory / Plant",
            "description": "Primary manufacturing plant",
            "sort_order": 2,
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["name"] == "Factory / Plant"
    assert updated["description"] == "Primary manufacturing plant"

    # 2. When locations of this type exist, changing is_site_level is rejected with 409 Conflict
    with patch.object(
        LocationTypeRepository, "has_locations", new_callable=AsyncMock, return_value=True
    ):
        conflict_res = await real_db_client.patch(
            f"/api/v1/location-types/{plant_id}",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"is_site_level": True},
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
    """Verify updating the location type transition matrix, dormant Site preservation, and in-use hierarchy safety."""
    admin = await _setup_active_admin(real_db_client)

    list_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_by_code = {t["code"]: t["id"] for t in list_res.json()}
    plant_id = types_by_code["PLANT"]
    area_id = types_by_code["AREA"]
    bldg_id = types_by_code["BUILDING"]

    # 1. Manager attempts to update transitions -> 403 Forbidden
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager User", "mgr_trans@facility.example.com", "MANAGER"
    )
    forbidden = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"transitions": [{"parent_type_id": plant_id, "child_type_id": area_id}]},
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
    assert "not permitted for transition editing" in invalid_res.json()["message"]

    # 3. Admin successfully sets new active transitions among the 6 active types
    new_active_transitions = [
        {"parent_type_id": plant_id, "child_type_id": area_id},
        {"parent_type_id": plant_id, "child_type_id": bldg_id},
        {"parent_type_id": area_id, "child_type_id": bldg_id},
    ]
    update_res = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": new_active_transitions},
    )
    assert update_res.status_code == 200
    res_data = update_res.json()
    assert len(res_data["transitions"]) == 3

    # 4. CRITICAL DATA INTEGRITY CHECK: Dormant Site transitions must be preserved in DB!
    # Enable multi-site mode to inspect the recovered transition matrix
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": True}},
    )
    recovered_res = await real_db_client.get(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert recovered_res.status_code == 200
    all_recovered_transitions = recovered_res.json()["transitions"]
    # Should contain the 3 updated transitions PLUS the preserved SITE transitions (SITE->PLANT, SITE->AREA, SITE->BUILDING)
    assert len(all_recovered_transitions) >= 6

    # 5. In-use transition removal protection:
    # Disable multi-site, create Plant and Area under it
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )
    p_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Plant Test", "location_type_id": plant_id, "location_code": "PLANT-GUARD"},
    )
    assert p_res.status_code == 201
    p_id = p_res.json()["id"]

    a_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Area Test",
            "location_type_id": area_id,
            "parent_location_id": p_id,
            "location_code": "AREA-GUARD",
        },
    )
    assert a_res.status_code == 201

    # Attempt to update transition matrix excluding PLANT -> AREA (which is in use!) -> 409 Conflict
    conflict_update = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": [{"parent_type_id": area_id, "child_type_id": bldg_id}]},
    )
    assert conflict_update.status_code == 409
    assert "Cannot remove transition from 'PLANT' to 'AREA'" in conflict_update.json()["message"]

"""Integration tests for Location CRUD, code generation, and constraint validation."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


@pytest.mark.anyio
async def test_location_root_and_child_creation(real_db_client: AsyncClient) -> None:
    """Verify creating valid root and child locations, and rejecting invalid transitions."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Fetch location types
    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert types_res.status_code == 200
    types_map = {t["code"]: t["id"] for t in types_res.json()}

    # 2. Create Site root
    site_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Main Manufacturing Campus",
            "location_type_id": types_map["SITE"],
            "location_code": "SITE-HQ",
            "timezone": "Asia/Kolkata",
        },
    )
    assert site_res.status_code == 201
    site_data = site_res.json()
    assert site_data["location_code"] == "SITE-HQ"
    assert site_data["name"] == "Main Manufacturing Campus"
    assert site_data["parent_location_id"] is None
    assert site_data["version"] == 1
    assert site_data["status"] == "ACTIVE"
    site_id = site_data["id"]

    # 3. Create Plant under Site (valid transition)
    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Assembly Plant 1",
            "location_type_id": types_map["PLANT"],
            "parent_location_id": site_id,
            "location_code": "PLANT-01",
        },
    )
    assert plant_res.status_code == 201
    plant_data = plant_res.json()
    assert plant_data["parent_location_id"] == site_id
    plant_id = plant_data["id"]

    # 4. Create Standalone Plant as root (valid root type)
    standalone_plant = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Standalone Foundry Plant",
            "location_type_id": types_map["PLANT"],
            "location_code": "PLANT-STANDALONE",
        },
    )
    assert standalone_plant.status_code == 201
    assert standalone_plant.json()["parent_location_id"] is None

    # 5. Reject invalid root type: Room cannot be root
    invalid_root = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Standalone Room",
            "location_type_id": types_map["ROOM"],
            "location_code": "ROOM-ROOT-INVALID",
        },
    )
    assert invalid_root.status_code == 422
    assert "not permitted as a root location" in invalid_root.json()["message"]

    # 6. Reject invalid transition: Room directly under Plant
    invalid_child = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Invalid Room Under Plant",
            "location_type_id": types_map["ROOM"],
            "parent_location_id": plant_id,
            "location_code": "ROOM-INVALID-TRANS",
        },
    )
    assert invalid_child.status_code == 422
    assert "transition from 'PLANT' to 'ROOM' is not permitted" in invalid_child.json()["message"]


@pytest.mark.anyio
async def test_location_code_generation_and_uniqueness(real_db_client: AsyncClient) -> None:
    """Verify AUTO sequence code generation and case-insensitive uniqueness enforcement."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_map = {t["code"]: t["id"] for t in types_res.json()}

    # 1. AUTO code generation (no location_code provided)
    auto1_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Auto Site 1",
            "location_type_id": types_map["SITE"],
        },
    )
    assert auto1_res.status_code == 201
    auto1_code = auto1_res.json()["location_code"]
    assert auto1_code.startswith("LOC-")
    assert len(auto1_code) == 10  # e.g. LOC-000001

    auto2_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Auto Site 2",
            "location_type_id": types_map["SITE"],
        },
    )
    assert auto2_res.status_code == 201
    auto2_code = auto2_res.json()["location_code"]
    assert auto2_code.startswith("LOC-")
    assert auto2_code != auto1_code

    # 2. Case-insensitive duplicate rejection
    dup_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Duplicate Code Site",
            "location_type_id": types_map["SITE"],
            "location_code": auto1_code.lower(),  # lowercase duplicate
        },
    )
    assert dup_res.status_code == 409
    assert "already exists" in dup_res.json()["message"]


@pytest.mark.anyio
async def test_location_update_and_optimistic_concurrency(real_db_client: AsyncClient) -> None:
    """Verify optimistic concurrency version checking and metadata updates."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    site_type_id = next(t["id"] for t in types_res.json() if t["code"] == "SITE")

    # Create location
    create_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Original Site Name",
            "location_type_id": site_type_id,
            "location_code": "SITE-CONCURRENCY",
        },
    )
    assert create_res.status_code == 201
    loc = create_res.json()
    loc_id = loc["id"]
    assert loc["version"] == 1

    # Stale version update -> 409 Conflict
    stale_res = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "version": 999,  # Mismatched version
            "name": "Updated Name",
        },
    )
    assert stale_res.status_code == 409
    assert "Optimistic concurrency conflict" in stale_res.json()["message"]

    # Successful update with version = 1
    update_res = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "version": 1,
            "name": "Updated Site Name",
            "description": "Updated facility description",
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["name"] == "Updated Site Name"
    assert updated["description"] == "Updated facility description"
    assert updated["version"] == 2

    # Second update requires version = 2
    update2_res = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "version": 2,
            "address": "123 Industrial Way",
        },
    )
    assert update2_res.status_code == 200
    assert update2_res.json()["version"] == 3


@pytest.mark.anyio
async def test_location_barcode_uniqueness_and_department(real_db_client: AsyncClient) -> None:
    """Verify barcode uniqueness and department foreign key validation."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Create a Department
    dept_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "department_code": "LOC-MAINT",
            "name": "Location Maintenance Department",
        },
    )
    assert dept_res.status_code == 201
    dept_id = dept_res.json()["id"]

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    site_type_id = next(t["id"] for t in types_res.json() if t["code"] == "SITE")

    # 2. Create location with barcode and department
    loc1_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Site with Barcode",
            "location_type_id": site_type_id,
            "department_id": dept_id,
            "barcode_value": "BAR-LOC-12345",
        },
    )
    assert loc1_res.status_code == 201
    assert loc1_res.json()["barcode_value"] == "BAR-LOC-12345"
    assert loc1_res.json()["department_id"] == dept_id

    # 3. Duplicate barcode -> 409 Conflict
    dup_barcode = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Another Site Same Barcode",
            "location_type_id": site_type_id,
            "barcode_value": "BAR-LOC-12345",
        },
    )
    assert dup_barcode.status_code == 409
    assert "already in use" in dup_barcode.json()["message"]


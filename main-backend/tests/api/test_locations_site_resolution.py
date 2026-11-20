"""Integration tests for Site Resolution algorithm and is_site_level immutability."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


@pytest.mark.anyio
async def test_site_resolution_single_factory_mode(real_db_client: AsyncClient) -> None:
    """Verify that in single-factory mode, root Plant and its descendants resolve to root Plant."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_map = {t["code"]: t["id"] for t in types_res.json()}

    # 1. Create Standalone Plant Root (in single-factory mode)
    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Standalone Plant",
            "location_type_id": types_map["PLANT"],
            "location_code": "PLANT-STANDALONE",
        },
    )
    assert plant_res.status_code == 201
    plant_id = plant_res.json()["id"]
    # Fallback to root Plant when no ancestor has is_site_level=True
    assert plant_res.json()["resolved_site_id"] == plant_id
    assert plant_res.json()["resolved_site_code"] == "PLANT-STANDALONE"

    # 2. Child of Plant also resolves to the Plant root
    area_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Area in Standalone",
            "location_type_id": types_map["AREA"],
            "parent_location_id": plant_id,
            "location_code": "AREA-STANDALONE",
        },
    )
    assert area_res.status_code == 201
    assert area_res.json()["resolved_site_id"] == plant_id
    assert area_res.json()["resolved_site_code"] == "PLANT-STANDALONE"


@pytest.mark.anyio
async def test_site_resolution_and_immutability_multi_site_mode(real_db_client: AsyncClient) -> None:
    """Verify site resolution rules and immutability lock when multi-site mode is enabled."""
    admin = await _setup_active_admin(real_db_client)

    # Enable multi-site mode before creating locations
    patch_settings_res = await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": True}},
    )
    assert patch_settings_res.status_code == 200

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_map = {t["code"]: t["id"] for t in types_res.json()}
    site_type_id = types_map["SITE"]

    # 1. Create Site A (is_site_level = True)
    site_a_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Site Alpha",
            "location_type_id": site_type_id,
            "location_code": "SITE-A",
        },
    )
    assert site_a_res.status_code == 201
    site_a_id = site_a_res.json()["id"]

    # Site A resolves to itself
    assert site_a_res.json()["resolved_site_id"] == site_a_id
    assert site_a_res.json()["resolved_site_code"] == "SITE-A"

    # 2. Create Plant B under Site A
    plant_b_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Plant Beta",
            "location_type_id": types_map["PLANT"],
            "parent_location_id": site_a_id,
            "location_code": "PLANT-B",
        },
    )
    assert plant_b_res.status_code == 201
    plant_b_id = plant_b_res.json()["id"]
    # Plant B resolves to Site A
    assert plant_b_res.json()["resolved_site_id"] == site_a_id
    assert plant_b_res.json()["resolved_site_code"] == "SITE-A"

    # 3. Create Area C under Plant B
    area_c_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Area Gamma",
            "location_type_id": types_map["AREA"],
            "parent_location_id": plant_b_id,
            "location_code": "AREA-C",
        },
    )
    assert area_c_res.status_code == 201
    # Area C resolves to Site A (nearest ancestor with is_site_level=True)
    assert area_c_res.json()["resolved_site_id"] == site_a_id

    # 4. is_site_level immutability enforcement:
    # Now that locations of type SITE exist, changing is_site_level on SITE must be REJECTED!
    patch_type_res = await real_db_client.patch(
        f"/api/v1/location-types/{site_type_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"is_site_level": False},
    )
    assert patch_type_res.status_code == 409
    assert "locations of this type already exist" in patch_type_res.json()["message"]

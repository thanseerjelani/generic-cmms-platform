"""Integration tests for Location Timezone Inheritance and Validation."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


@pytest.mark.anyio
async def test_location_timezone_inheritance_and_validation(real_db_client: AsyncClient) -> None:
    """Verify timezone inheritance and IANA identifier validation."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_map = {t["code"]: t["id"] for t in types_res.json()}

    # 1. Invalid timezone rejection
    invalid_tz_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Invalid TZ Plant",
            "location_type_id": types_map["PLANT"],
            "location_code": "PLANT-INVALID-TZ",
            "timezone": "Mars/Olympus_Mons",
        },
    )
    assert invalid_tz_res.status_code == 422
    assert "Invalid IANA timezone" in invalid_tz_res.json()["message"]

    # 2. Plant with explicit timezone (Asia/Tokyo)
    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Tokyo Plant",
            "location_type_id": types_map["PLANT"],
            "location_code": "PLANT-TOKYO",
            "timezone": "Asia/Tokyo",
        },
    )
    assert plant_res.status_code == 201
    plant_data = plant_res.json()
    assert plant_data["timezone"] == "Asia/Tokyo"
    assert plant_data["resolved_timezone"] == "Asia/Tokyo"
    plant_id = plant_data["id"]

    # 3. Child Area with NO timezone inherits from parent Plant (Asia/Tokyo)
    area_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Tokyo Assembly Area",
            "location_type_id": types_map["AREA"],
            "parent_location_id": plant_id,
            "location_code": "AREA-TOKYO",
            "timezone": None,
        },
    )
    assert area_res.status_code == 201
    area_data = area_res.json()
    assert area_data["timezone"] is None
    assert area_data["resolved_timezone"] == "Asia/Tokyo"  # Inherited!
    area_id = area_data["id"]

    # 4. Deep Child Building overrides with its own timezone (Asia/Singapore)
    bldg_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Singapore Building",
            "location_type_id": types_map["BUILDING"],
            "parent_location_id": area_id,
            "location_code": "BLDG-SGP",
            "timezone": "Asia/Singapore",
        },
    )
    assert bldg_res.status_code == 201
    bldg_data = bldg_res.json()
    assert bldg_data["timezone"] == "Asia/Singapore"
    assert bldg_data["resolved_timezone"] == "Asia/Singapore"

    # 5. Standalone root with NO timezone inherits system default
    default_root = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Default Root Plant",
            "location_type_id": types_map["PLANT"],
            "location_code": "PLANT-DEFAULT-TZ",
            "timezone": None,
        },
    )
    assert default_root.status_code == 201
    assert default_root.json()["timezone"] is None
    assert default_root.json()["resolved_timezone"] == "Asia/Kolkata"


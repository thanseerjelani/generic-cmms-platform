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
            "name": "Invalid TZ Site",
            "location_type_id": types_map["SITE"],
            "location_code": "SITE-INVALID-TZ",
            "timezone": "Mars/Olympus_Mons",
        },
    )
    assert invalid_tz_res.status_code == 422
    assert "Invalid IANA timezone" in invalid_tz_res.json()["message"]

    # 2. Site with explicit timezone (Asia/Tokyo)
    site_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Tokyo Facility",
            "location_type_id": types_map["SITE"],
            "location_code": "SITE-TOKYO",
            "timezone": "Asia/Tokyo",
        },
    )
    assert site_res.status_code == 201
    site_data = site_res.json()
    assert site_data["timezone"] == "Asia/Tokyo"
    assert site_data["resolved_timezone"] == "Asia/Tokyo"
    site_id = site_data["id"]

    # 3. Child Plant with NO timezone inherits from parent Site (Asia/Tokyo)
    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Tokyo Assembly Plant",
            "location_type_id": types_map["PLANT"],
            "parent_location_id": site_id,
            "location_code": "PLANT-TOKYO",
            "timezone": None,
        },
    )
    assert plant_res.status_code == 201
    plant_data = plant_res.json()
    assert plant_data["timezone"] is None
    assert plant_data["resolved_timezone"] == "Asia/Tokyo"  # Inherited!
    plant_id = plant_data["id"]

    # 4. Deep Child Area overrides with its own timezone (Asia/Singapore)
    area_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Singapore Substation",
            "location_type_id": types_map["AREA"],
            "parent_location_id": plant_id,
            "location_code": "AREA-SGP",
            "timezone": "Asia/Singapore",
        },
    )
    assert area_res.status_code == 201
    area_data = area_res.json()
    assert area_data["timezone"] == "Asia/Singapore"
    assert area_data["resolved_timezone"] == "Asia/Singapore"

    # 5. Standalone root with NO timezone inherits system default
    default_root = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Default Root Site",
            "location_type_id": types_map["SITE"],
            "location_code": "SITE-DEFAULT-TZ",
            "timezone": None,
        },
    )
    assert default_root.status_code == 201
    assert default_root.json()["timezone"] is None
    assert default_root.json()["resolved_timezone"] == "Asia/Kolkata"


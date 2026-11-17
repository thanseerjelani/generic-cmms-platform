"""Integration tests for Recursive Location Hierarchy, CTE queries, and safe reparenting."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


@pytest.mark.anyio
async def test_recursive_hierarchy_and_cycle_prevention(real_db_client: AsyncClient) -> None:
    """Verify recursive hierarchy, breadcrumbs, and multi-level cycle prevention."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_map = {t["code"]: t["id"] for t in types_res.json()}

    # 1. Build hierarchy: Site (A) -> Plant (B) -> Area (C) -> Building (D)
    site_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Site Alpha",
            "location_type_id": types_map["SITE"],
            "location_code": "SITE-A",
        },
    )
    assert site_res.status_code == 201
    site_id = site_res.json()["id"]

    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Plant Beta",
            "location_type_id": types_map["PLANT"],
            "parent_location_id": site_id,
            "location_code": "PLANT-B",
        },
    )
    assert plant_res.status_code == 201
    plant_id = plant_res.json()["id"]

    area_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Area Gamma",
            "location_type_id": types_map["AREA"],
            "parent_location_id": plant_id,
            "location_code": "AREA-C",
        },
    )
    assert area_res.status_code == 201
    area_id = area_res.json()["id"]

    bldg_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Building Delta",
            "location_type_id": types_map["BUILDING"],
            "parent_location_id": area_id,
            "location_code": "BLDG-D",
        },
    )
    assert bldg_res.status_code == 201
    bldg_id = bldg_res.json()["id"]

    # 2. Verify Breadcrumbs on Building Delta
    detail_res = await real_db_client.get(
        f"/api/v1/locations/{bldg_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert detail_res.status_code == 200
    crumbs = detail_res.json()["breadcrumbs"]
    assert len(crumbs) == 4
    assert [c["location_code"] for c in crumbs] == ["SITE-A", "PLANT-B", "AREA-C", "BLDG-D"]

    # 3. Direct self-parent attempt -> 422
    self_move = await real_db_client.patch(
        f"/api/v1/locations/{site_id}/parent",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "new_parent_location_id": site_id},
    )
    assert self_move.status_code == 422
    assert "cannot be its own parent" in self_move.json()["message"]

    # 4. Multi-level cycle attempt: Try moving Site Alpha under Building Delta (A under D) -> 422
    cycle_res = await real_db_client.patch(
        f"/api/v1/locations/{site_id}/parent",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "new_parent_location_id": bldg_id},
    )
    assert cycle_res.status_code == 422
    assert "Circular hierarchy detected" in cycle_res.json()["message"]

    # 5. Two-node cycle attempt: Try moving Plant Beta under Area Gamma (B under C) -> 422
    plant_cycle = await real_db_client.patch(
        f"/api/v1/locations/{plant_id}/parent",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "new_parent_location_id": area_id},
    )
    assert plant_cycle.status_code == 422
    assert "Circular hierarchy detected" in plant_cycle.json()["message"]

    # 6. Verify descendants query on Site Alpha
    desc_res = await real_db_client.get(
        f"/api/v1/locations/{site_id}/descendants",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert desc_res.status_code == 200
    desc_codes = [d["location_code"] for d in desc_res.json()]
    assert set(desc_codes) == {"PLANT-B", "AREA-C", "BLDG-D"}

    # 7. Verify children query on Site Alpha
    children_res = await real_db_client.get(
        f"/api/v1/locations/{site_id}/children",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert children_res.status_code == 200
    child_codes = [c["location_code"] for c in children_res.json()]
    assert child_codes == ["PLANT-B"]

    # 8. Verify tree endpoint
    tree_res = await real_db_client.get(
        "/api/v1/locations/tree",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert tree_res.status_code == 200
    tree_data = tree_res.json()
    assert len(tree_data) >= 1
    root_node = next(n for n in tree_data if n["location_code"] == "SITE-A")
    assert len(root_node["children"]) == 1
    assert root_node["children"][0]["location_code"] == "PLANT-B"


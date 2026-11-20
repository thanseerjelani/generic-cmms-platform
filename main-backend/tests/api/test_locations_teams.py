"""Integration tests for Location Team Responsibilities."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


@pytest.mark.anyio
async def test_location_team_assignments(real_db_client: AsyncClient) -> None:
    """Verify primary and supporting team assignment, duplicate rejection, and removal."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Create two Teams
    team1_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "ELEC-01", "name": "Electrical Team"},
    )
    assert team1_res.status_code == 201
    team1_id = team1_res.json()["id"]

    team2_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "MECH-01", "name": "Mechanical Team"},
    )
    assert team2_res.status_code == 201
    team2_id = team2_res.json()["id"]

    # 2. Create Location
    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    loc_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Team Assignment Campus",
            "location_type_id": plant_type_id,
            "location_code": "SITE-TEAMS",
        },
    )
    assert loc_res.status_code == 201
    loc_id = loc_res.json()["id"]

    # 3. Assign team 1 as PRIMARY
    assign_p = await real_db_client.post(
        f"/api/v1/locations/{loc_id}/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_id": team1_id, "responsibility_type": "PRIMARY"},
    )
    assert assign_p.status_code == 200
    teams_list = assign_p.json()["teams"]
    assert len(teams_list) == 1
    assert teams_list[0]["team_id"] == team1_id
    assert teams_list[0]["responsibility_type"] == "PRIMARY"

    # 4. Attempt to assign team 2 as PRIMARY -> 409 Conflict
    dup_primary = await real_db_client.post(
        f"/api/v1/locations/{loc_id}/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_id": team2_id, "responsibility_type": "PRIMARY"},
    )
    assert dup_primary.status_code == 409
    assert "already has a PRIMARY team assigned" in dup_primary.json()["message"]

    # 5. Assign team 2 as SUPPORTING -> 200 OK
    assign_s = await real_db_client.post(
        f"/api/v1/locations/{loc_id}/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_id": team2_id, "responsibility_type": "SUPPORTING"},
    )
    assert assign_s.status_code == 200
    teams_list2 = assign_s.json()["teams"]
    assert len(teams_list2) == 2
    types_assigned = {t["responsibility_type"] for t in teams_list2}
    assert types_assigned == {"PRIMARY", "SUPPORTING"}

    # 6. Remove team 1 assignment
    del_res = await real_db_client.delete(
        f"/api/v1/locations/{loc_id}/teams/{team1_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_res.status_code == 200
    remaining_teams = del_res.json()["teams"]
    assert len(remaining_teams) == 1
    assert remaining_teams[0]["team_id"] == team2_id


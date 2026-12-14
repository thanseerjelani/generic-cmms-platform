"""Integration tests for Team Management, Memberships, and Team Lead synchronization."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


async def _create_active_user(
    client: AsyncClient, admin_token: str, full_name: str, email: str, role_code: str
) -> dict[str, str]:
    """Helper: invite and activate an active user."""
    invite_res = await client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"full_name": full_name, "email": email, "role_codes": [role_code]},
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    raw_token = inv_data["dev_raw_token"]
    user_id = inv_data["user_id"]

    await client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "UserPass123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    return {"id": user_id, "token": token, "email": email, "name": full_name}


@pytest.mark.anyio
async def test_team_crud_and_status_transitions(real_db_client: AsyncClient) -> None:
    """Test team creation, unique constraints, updates, and status transitions."""
    admin = await _setup_active_admin(real_db_client)

    # Admin provisions Manager (Manager owns day-to-day operational teams)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "plant.mgr@teams.com", "MANAGER"
    )

    create_payload = {
        "team_code": "MECH-01",
        "name": "Mechanical Maintenance Team",
        "description": "Responsible for static and rotating equipment.",
        "status": "ACTIVE",
    }

    # 1. Admin has teams.create permission -> 201 Created
    admin_team_payload = {
        "team_code": "ADM-01",
        "name": "Administrative Support Team",
        "description": "Admin maintenance crew.",
        "status": "ACTIVE",
    }
    admin_create = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=admin_team_payload,
    )
    assert admin_create.status_code == 201

    # 2. Manager creates team -> 201 Created
    create_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json=create_payload,
    )
    assert create_res.status_code == 201
    team = create_res.json()
    team_id = team["id"]
    assert team["team_code"] == "MECH-01"
    assert team["name"] == "Mechanical Maintenance Team"
    assert team["member_count"] == 0

    # 3. Duplicate team_code conflict
    dup_code = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"team_code": "MECH-01", "name": "Different Name"},
    )
    assert dup_code.status_code == 409

    # 4. Duplicate name conflict
    dup_name = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"team_code": "MECH-02", "name": "Mechanical Maintenance Team"},
    )
    assert dup_name.status_code == 409

    # 5. Admin has teams.update permission -> 200 OK
    admin_update = await real_db_client.patch(
        f"/api/v1/teams/{team_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"description": "Admin attempt to update"},
    )
    assert admin_update.status_code == 200

    # 6. Manager updates team details -> 200 OK
    update_res = await real_db_client.patch(
        f"/api/v1/teams/{team_id}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"description": "Updated equipment scope description."},
    )
    assert update_res.status_code == 200
    assert update_res.json()["description"] == "Updated equipment scope description."

    # 7. Transition team status (Condition 5: lifecycle transitions rather than physical deletion)
    status_res = await real_db_client.patch(
        f"/api/v1/teams/{team_id}/status",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"status": "INACTIVE"},
    )
    assert status_res.status_code == 200
    assert status_res.json()["status"] == "INACTIVE"


@pytest.mark.anyio
async def test_team_membership_and_lead_synchronization(real_db_client: AsyncClient) -> None:
    """Condition 5: Synchronize team leads and membership roles transactionally."""
    admin = await _setup_active_admin(real_db_client)

    # Admin provisions Manager (who owns operational teams)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Maintenance Manager", "maint.mgr@teams.com", "MANAGER"
    )

    # Manager creates team
    t_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"team_code": "ELEC-01", "name": "Electrical Team"},
    )
    assert t_res.status_code == 201
    team_id = t_res.json()["id"]

    # Provision two active technicians
    tech1 = await _create_active_user(
        real_db_client, admin["token"], "Alice Spark", "alice@elec.com", "TECHNICIAN"
    )
    tech2 = await _create_active_user(
        real_db_client, admin["token"], "Bob Volt", "bob@elec.com", "TECHNICIAN"
    )

    # 1. Tech1 lacks teams.manage_members -> 403 Forbidden
    tech_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {tech1['token']}"},
        json={"user_id": tech2["id"], "membership_role": "MEMBER"},
    )
    assert tech_add.status_code == 403

    # Admin has teams.manage_members -> 201 Created
    admin_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": tech1["id"], "membership_role": "MEMBER"},
    )
    assert admin_add.status_code == 201
    await real_db_client.delete(
        f"/api/v1/teams/{team_id}/members/{tech1['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )

    # 2. Manager adds Alice as MEMBER -> 201 Created
    m1 = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": tech1["id"], "membership_role": "MEMBER"},
    )
    assert m1.status_code == 201
    assert m1.json()["team_lead_user_id"] is None
    assert len(m1.json()["members"]) == 1

    # 3. Manager adds Bob as LEAD -> automatically sets team.team_lead_user_id
    m2 = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": tech2["id"], "membership_role": "LEAD"},
    )
    assert m2.status_code == 201
    assert m2.json()["team_lead_user_id"] == tech2["id"]
    assert m2.json()["team_lead_name"] == "Bob Volt"

    # 4. Promote Alice to LEAD via PUT /teams/{id}/lead -> demotes Bob to MEMBER
    lead_res = await real_db_client.put(
        f"/api/v1/teams/{team_id}/lead",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": tech1["id"]},
    )
    assert lead_res.status_code == 200
    lead_data = lead_res.json()
    assert lead_data["team_lead_user_id"] == tech1["id"]
    assert lead_data["team_lead_name"] == "Alice Spark"

    # Verify members roles
    mem_roles = {m["user_id"]: m["membership_role"] for m in lead_data["members"]}
    assert mem_roles[tech1["id"]] == "LEAD"
    assert mem_roles[tech2["id"]] == "MEMBER"

    # 5. Attempt to designate non-member as lead -> 422 Validation Error
    outsider = await _create_active_user(
        real_db_client, admin["token"], "Carol Outside", "carol@outsider.com", "TECHNICIAN"
    )
    bad_lead = await real_db_client.put(
        f"/api/v1/teams/{team_id}/lead",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": outsider["id"]},
    )
    assert bad_lead.status_code == 422
    assert "existing member" in bad_lead.json()["message"].lower()

    # 6. Remove team lead (Alice) -> team_lead_user_id is automatically cleared
    del_lead = await real_db_client.delete(
        f"/api/v1/teams/{team_id}/members/{tech1['id']}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert del_lead.status_code == 200

    # Inspect team detail via Manager
    team_detail = await real_db_client.get(
        f"/api/v1/teams/{team_id}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert team_detail.status_code == 200
    assert team_detail.json()["team_lead_user_id"] is None
    assert len(team_detail.json()["members"]) == 1
    assert team_detail.json()["members"][0]["user_id"] == tech2["id"]


@pytest.mark.anyio
async def test_teams_authorization_matrix(real_db_client: AsyncClient) -> None:
    """Manager can create teams; Admin and Operator/Technician are denied team creation."""
    admin = await _setup_active_admin(real_db_client)

    # Provision Manager and Operator
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Team Mgr", "mgr@teams.com", "MANAGER"
    )
    op = await _create_active_user(
        real_db_client, admin["token"], "Team Op", "op@teams.com", "TECHNICIAN"
    )

    # Admin can create team -> 201 Created
    admin_create = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "ADM-01", "name": "Admin Team"},
    )
    assert admin_create.status_code == 201

    # Operator cannot create team -> 403 Forbidden
    op_create = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {op['token']}"},
        json={"team_code": "OP-01", "name": "Operator Team"},
    )
    assert op_create.status_code == 403

    # Manager can create team -> 201 Created
    mgr_create = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"team_code": "MGR-TEAM", "name": "Manager Managed Team"},
    )
    assert mgr_create.status_code == 201
    t_id = mgr_create.json()["id"]

    # Technician cannot view a team they do not belong to
    op_view = await real_db_client.get(
        f"/api/v1/teams/{t_id}",
        headers={"Authorization": f"Bearer {op['token']}"},
    )
    assert op_view.status_code == 404

    add_member = await real_db_client.post(
        f"/api/v1/teams/{t_id}/members",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": op["id"]},
    )
    assert add_member.status_code == 201

    op_view_member = await real_db_client.get(
        f"/api/v1/teams/{t_id}",
        headers={"Authorization": f"Bearer {op['token']}"},
    )
    assert op_view_member.status_code == 200

    op_list = await real_db_client.get(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {op['token']}"},
    )
    assert op_list.status_code == 200
    assert {item["id"] for item in op_list.json()} == {t_id}

    # Manager can view teams -> 200 OK
    mgr_view = await real_db_client.get(
        f"/api/v1/teams/{t_id}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_view.status_code == 200

    # Admin can view operational teams -> 200 OK
    admin_view = await real_db_client.get(
        f"/api/v1/teams/{t_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_view.status_code == 200

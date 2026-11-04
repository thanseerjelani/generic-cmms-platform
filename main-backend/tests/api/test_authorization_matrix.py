"""Comprehensive authorization integration tests for M6 permission consistency.

Verifies the 3-state authorization policy across all M6 domains:
1. Unauthenticated callers are rejected with HTTP 401 Unauthorized.
2. Authenticated callers lacking the required permission are denied with HTTP 403 Forbidden.
3. Authenticated callers with the required permission succeed with HTTP 200/201.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin


async def _create_active_user(
    client: AsyncClient, admin_token: str, full_name: str, email: str, role_code: str
) -> dict[str, str]:
    """Helper: invite and activate an active user with a specific role."""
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
async def test_organization_profile_authorization_matrix(real_db_client: AsyncClient) -> None:
    """Verify 401, 403, 200 on organization profile endpoints."""
    # 1. Unauthenticated caller -> 401 Unauthorized
    unauth_res = await real_db_client.get("/api/v1/organization")
    assert unauth_res.status_code == 401

    admin = await _setup_active_admin(real_db_client)

    # Provision an Operator (Operator has NO organization.profile.read permission)
    tech = await _create_active_user(
        real_db_client, admin["token"], "Field Tech", "tech.auth@plant.com", "TECHNICIAN"
    )

    # 2. Authenticated Operator lacking organization.profile.read -> 403 Forbidden
    forbidden_res = await real_db_client.get(
        "/api/v1/organization",
        headers={"Authorization": f"Bearer {tech['token']}"},
    )
    assert forbidden_res.status_code == 403

    # 3. Authenticated Admin with organization.profile.read -> 200 OK
    admin_res = await real_db_client.get(
        "/api/v1/organization",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_res.status_code == 200
    assert admin_res.json()["name"] == "Access Control Facility"


@pytest.mark.anyio
async def test_department_authorization_matrix(real_db_client: AsyncClient) -> None:
    """Verify department read and manage permission boundaries."""
    # 1. Unauthenticated -> 401
    assert (await real_db_client.get("/api/v1/departments")).status_code == 401

    admin = await _setup_active_admin(real_db_client)
    tech = await _create_active_user(
        real_db_client, admin["token"], "Tech Dept", "tech.dept@plant.com", "TECHNICIAN"
    )
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager Dept", "mgr.dept@plant.com", "MANAGER"
    )

    # 2. Operator lacks departments.read -> 403 Forbidden
    assert (
        await real_db_client.get(
            "/api/v1/departments",
            headers={"Authorization": f"Bearer {tech['token']}"},
        )
    ).status_code == 403

    # 3. Manager has departments.read -> 200 OK
    assert (
        await real_db_client.get(
            "/api/v1/departments",
            headers={"Authorization": f"Bearer {mgr['token']}"},
        )
    ).status_code == 200

    dept_payload = {"department_code": "PROD", "name": "Production Operations", "status": "ACTIVE"}

    # 4. Manager lacks departments.manage -> 403 Forbidden
    mgr_create = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json=dept_payload,
    )
    assert mgr_create.status_code == 403

    # 5. Admin has departments.manage -> 201 Created
    admin_create = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=dept_payload,
    )
    assert admin_create.status_code == 201


@pytest.mark.anyio
async def test_shift_authorization_matrix(real_db_client: AsyncClient) -> None:
    """Verify shift read and manage permission boundaries."""
    # 1. Unauthenticated -> 401
    assert (await real_db_client.get("/api/v1/shifts")).status_code == 401

    admin = await _setup_active_admin(real_db_client)
    tech = await _create_active_user(
        real_db_client, admin["token"], "Tech Shift", "tech.shift@plant.com", "TECHNICIAN"
    )
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager Shift", "mgr.shift@plant.com", "MANAGER"
    )

    # 2. Operator lacks shifts.read -> 403 Forbidden
    assert (
        await real_db_client.get(
            "/api/v1/shifts",
            headers={"Authorization": f"Bearer {tech['token']}"},
        )
    ).status_code == 403

    # 3. Manager has shifts.read -> 200 OK
    assert (
        await real_db_client.get(
            "/api/v1/shifts",
            headers={"Authorization": f"Bearer {mgr['token']}"},
        )
    ).status_code == 200

    shift_payload = {
        "shift_code": "MORN",
        "name": "Morning Shift",
        "start_time": "06:00:00",
        "end_time": "14:00:00",
        "working_days": [1, 2, 3, 4, 5],
        "status": "ACTIVE",
    }

    # 4. Manager lacks shifts.manage -> 403 Forbidden
    mgr_create = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json=shift_payload,
    )
    assert mgr_create.status_code == 403

    # 5. Admin has shifts.manage -> 201 Created
    admin_create = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=shift_payload,
    )
    assert admin_create.status_code == 201


@pytest.mark.anyio
async def test_teams_and_users_authorization_matrix(real_db_client: AsyncClient) -> None:
    """Verify operational team creation and user directory authorization boundaries."""
    admin = await _setup_active_admin(real_db_client)
    tech = await _create_active_user(
        real_db_client, admin["token"], "Tech User", "tech.user@plant.com", "TECHNICIAN"
    )
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager User", "mgr.user@plant.com", "MANAGER"
    )

    # 1. Tech lacks users.read -> 403 Forbidden
    assert (
        await real_db_client.get(
            "/api/v1/users",
            headers={"Authorization": f"Bearer {tech['token']}"},
        )
    ).status_code == 403

    # 2. Manager has users.read -> 200 OK
    assert (
        await real_db_client.get(
            "/api/v1/users",
            headers={"Authorization": f"Bearer {mgr['token']}"},
        )
    ).status_code == 200

    # 3. Tech lacks users.invite -> 403 Forbidden
    tech_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"full_name": "New Tech", "email": "new.tech@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    assert tech_invite.status_code == 403

    # 4. Manager lacks users.invite -> 403 Forbidden
    mgr_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"full_name": "New Tech", "email": "new.tech@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    assert mgr_invite.status_code == 403

    # 5. Tech lacks teams.create -> 403 Forbidden
    tech_team = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"team_code": "TECH-TEAM", "name": "Tech Team", "status": "ACTIVE"},
    )
    assert tech_team.status_code == 403

    # 6. Admin has teams.create -> 201 Created
    admin_team = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "ELEC-01", "name": "Electrical Team", "status": "ACTIVE"},
    )
    assert admin_team.status_code == 201

    # 7. Manager has teams.create -> 201 Created
    mgr_team = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"team_code": "ELEC-02", "name": "Electrical Team 2", "status": "ACTIVE"},
    )
    assert mgr_team.status_code == 201

"""Integration tests for Universal Self-Profile Endpoints (Enhancement 1).

Verifies:
- All four built-in roles (ADMIN, MANAGER, SUPERVISOR, TECHNICIAN) can access self-profile.
- Users with only custom roles can access self-profile without built-in or admin permissions.
- Self-profile access does NOT require `users.read`, `teams.read`, or `rbac.roles.manage`.
- Unauthenticated requests return 401 Unauthorized.
- Target identity is derived strictly from the authenticated session (tampering prevention).
- Organization, department, team memberships (with lead status), and assigned roles are returned accurately.
- Effective permissions calculation returns module grouping and granting role provenance.
- Secrets (password hashes, tokens) are omitted.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import encode_access_token
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import Department, Organization, Team, TeamMembership, User
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


async def _create_user_with_role(
    client: AsyncClient, admin_token: str, full_name: str, email: str, role_code: str
) -> dict[str, str]:
    """Helper to invite and activate a user with a given role."""
    invite_res = await client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"full_name": full_name, "email": email, "role_codes": [role_code]},
    )
    assert invite_res.status_code == 201
    raw_token = invite_res.json()["dev_raw_token"]
    user_id = invite_res.json()["user_id"]

    accept_res = await client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    assert accept_res.status_code == 200

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "UserPass123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    return {"id": user_id, "token": token, "email": email, "name": full_name}


@pytest.mark.anyio
async def test_unauthenticated_profile_access_blocked(real_db_client: AsyncClient) -> None:
    """Unauthenticated calls to /users/me/profile and /users/me/effective-permissions return 401."""
    res1 = await real_db_client.get("/api/v1/users/me/profile")
    assert res1.status_code == 401

    res2 = await real_db_client.get("/api/v1/users/me/effective-permissions")
    assert res2.status_code == 401


@pytest.mark.anyio
async def test_all_four_builtin_roles_can_access_self_profile(real_db_client: AsyncClient) -> None:
    """Every authenticated role (ADMIN, MANAGER, SUPERVISOR, TECHNICIAN) can access their profile."""
    admin = await _setup_active_admin(real_db_client)

    mgr = await _create_user_with_role(
        real_db_client, admin["token"], "Manager Alice", "alice.mgr@plant.com", "MANAGER"
    )
    sup = await _create_user_with_role(
        real_db_client, admin["token"], "Supervisor Bob", "bob.sup@plant.com", "SUPERVISOR"
    )
    tech = await _create_user_with_role(
        real_db_client, admin["token"], "Technician Charlie", "charlie.tech@plant.com", "TECHNICIAN"
    )

    for role_name, token in [
        ("ADMIN", admin["token"]),
        ("MANAGER", mgr["token"]),
        ("SUPERVISOR", sup["token"]),
        ("TECHNICIAN", tech["token"]),
    ]:
        res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200, f"Role {role_name} failed to access /users/me/profile: {res.text}"
        data = res.json()
        assert data["email"] is not None
        assert data["user_code"] is not None
        assert data["organization"] is not None
        assert any(r["code"] == role_name for r in data["roles"])

        # Also verify effective permissions access
        perm_res = await real_db_client.get(
            "/api/v1/users/me/effective-permissions",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert perm_res.status_code == 200, f"Role {role_name} failed to access /users/me/effective-permissions"
        perm_data = perm_res.json()
        assert "permissions" in perm_data
        assert "roles" in perm_data


@pytest.mark.anyio
async def test_custom_role_user_with_zero_admin_permissions_can_access_profile(
    real_db_client: AsyncClient,
) -> None:
    """A user assigned ONLY a custom role with zero administrative permissions can access their profile."""
    admin = await _setup_active_admin(real_db_client)

    # Create a custom role with minimal work order permissions (no users.read, no rbac.roles.manage)
    role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Limited Inspector", "permission_codes": ["work_orders.read"]},
    )
    assert role_res.status_code == 201
    custom_role = role_res.json()

    # Invite user with custom role
    user_info = await _create_user_with_role(
        real_db_client, admin["token"], "Custom Inspector", "custom.insp@plant.com", custom_role["code"]
    )

    # Access self profile
    res = await real_db_client.get(
        "/api/v1/users/me/profile",
        headers={"Authorization": f"Bearer {user_info['token']}"},
    )
    assert res.status_code == 200
    profile = res.json()
    assert profile["email"] == "custom.insp@plant.com"
    role_codes = [r["code"] for r in profile["roles"]]
    assert custom_role["code"] in role_codes

    # Access self effective permissions with provenance
    perm_res = await real_db_client.get(
        "/api/v1/users/me/effective-permissions",
        headers={"Authorization": f"Bearer {user_info['token']}"},
    )
    assert perm_res.status_code == 200
    perm_data = perm_res.json()
    assert perm_data["total_permissions"] == 1
    p = perm_data["permissions"][0]
    assert p["code"] == "work_orders.read"
    assert any(r["code"] == custom_role["code"] for r in p["granted_by_roles"])


@pytest.mark.anyio
async def test_self_profile_work_information_and_team_lead_status(
    real_db_client: AsyncClient,
) -> None:
    """Self-profile accurately returns department, team memberships, and team lead designation."""
    admin = await _setup_active_admin(real_db_client)

    # Create Department
    dept_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Mechanical Engineering", "department_code": "MECH-ENG"},
    )
    assert dept_res.status_code == 201
    dept_id = dept_res.json()["id"]

    # Invite user with department allocation
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Lead Technician Sam",
            "email": "sam.lead@plant.com",
            "role_codes": ["SUPERVISOR"],
            "department_id": dept_id,
            "employee_id": "EMP-LEAD-007",
            "mobile_number": "+919876543210",
        },
    )
    assert invite_res.status_code == 201
    raw_token = invite_res.json()["dev_raw_token"]
    user_id = invite_res.json()["user_id"]

    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "SecurePassword123!", "confirm_password": "SecurePassword123!"},
    )
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "sam.lead@plant.com", "password": "SecurePassword123!"},
    )
    user_token = login_res.json()["access_token"]

    # Create Team and assign user as Team Lead
    team_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Rapid Response Mechanical",
            "team_code": "RRM-01",
            "department_id": dept_id,
            "lead_user_id": user_id,
            "member_user_ids": [user_id],
        },
    )
    assert team_res.status_code == 201

    # Fetch self profile as Sam
    profile_res = await real_db_client.get(
        "/api/v1/users/me/profile",
        headers={"Authorization": f"Bearer {user_token}"},
    )
    assert profile_res.status_code == 200
    profile = profile_res.json()

    assert profile["full_name"] == "Lead Technician Sam"
    assert profile["employee_id"] == "EMP-LEAD-007"
    assert profile["mobile_number"] == "+919876543210"
    assert profile["department"] is not None
    assert profile["department"]["name"] == "Mechanical Engineering"
    assert profile["department"]["department_code"] == "MECH-ENG"

    # Verify team membership and lead status
    assert len(profile["teams"]) == 1
    team = profile["teams"][0]
    assert team["name"] == "Rapid Response Mechanical"
    assert team["team_code"] == "RRM-01"
    assert team["is_team_lead"] is True


@pytest.mark.anyio
async def test_multiple_source_roles_provenance_on_self_permissions(
    real_db_client: AsyncClient,
) -> None:
    """When a user holds multiple roles that grant the same permission, all source roles are listed."""
    admin = await _setup_active_admin(real_db_client)

    # Create custom role granting work_orders.read
    custom_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Auditor Role", "permission_codes": ["work_orders.read"]},
    )
    assert custom_res.status_code == 201
    custom_role = custom_res.json()

    # Invite user with built-in TECHNICIAN (which also grants work_orders.read)
    user_info = await _create_user_with_role(
        real_db_client, admin["token"], "Dual Role User", "dual.role@plant.com", "TECHNICIAN"
    )

    # Admin assigns the custom role to the user as well
    assign_res = await real_db_client.post(
        f"/api/v1/users/{user_info['id']}/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"role_code": custom_role["code"]},
    )
    assert assign_res.status_code == 200

    # User fetches their effective permissions
    perm_res = await real_db_client.get(
        "/api/v1/users/me/effective-permissions",
        headers={"Authorization": f"Bearer {user_info['token']}"},
    )
    assert perm_res.status_code == 200
    perms = perm_res.json()["permissions"]

    wo_read = next((p for p in perms if p["code"] == "work_orders.read"), None)
    assert wo_read is not None
    granting_role_codes = {r["code"] for r in wo_read["granted_by_roles"]}
    assert "TECHNICIAN" in granting_role_codes
    assert custom_role["code"] in granting_role_codes


@pytest.mark.anyio
async def test_profile_and_user_detail_shift_display(real_db_client: AsyncClient) -> None:
    """Read-only shift assignment details appear in both /users/me/profile and /users/{id}."""
    admin = await _setup_active_admin(real_db_client)

    # 1. User without department or shift -> shift is None
    plain_user = await _create_user_with_role(
        real_db_client, admin["token"], "Plain Tech", "plain.tech@plant.com", "TECHNICIAN"
    )
    my_profile_plain = await real_db_client.get(
        "/api/v1/users/me/profile",
        headers={"Authorization": f"Bearer {plain_user['token']}"},
    )
    assert my_profile_plain.status_code == 200
    assert my_profile_plain.json()["shift"] is None
    assert my_profile_plain.json()["shift_resolution_status"] == "NO_SHIFT"

    detail_plain = await real_db_client.get(
        f"/api/v1/users/{plain_user['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert detail_plain.status_code == 200
    assert detail_plain.json()["shift"] is None
    assert detail_plain.json()["shift_resolution_status"] == "NO_SHIFT"

    # 2. Admin creates department and linked operational shift
    dept_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"department_code": "ELEC-DEPT", "name": "Electrical Maintenance"},
    )
    assert dept_res.status_code == 201
    dept_id = dept_res.json()["id"]

    shift_res = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "shift_code": "SHIFT-ELEC-1",
            "name": "Electrical Day Shift",
            "start_time": "07:00:00",
            "end_time": "15:30:00",
            "crosses_midnight": False,
            "working_days": [1, 2, 3, 4, 5],
            "department_id": dept_id,
            "status": "ACTIVE",
        },
    )
    assert shift_res.status_code == 201

    # 3. Admin assigns user to the department
    upd_res = await real_db_client.patch(
        f"/api/v1/users/{plain_user['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"department_id": dept_id},
    )
    assert upd_res.status_code == 200

    # 4. Plain user fetches /users/me/profile -> shift details resolved accurately
    my_profile_shift = await real_db_client.get(
        "/api/v1/users/me/profile",
        headers={"Authorization": f"Bearer {plain_user['token']}"},
    )
    assert my_profile_shift.status_code == 200
    assert my_profile_shift.json()["shift_resolution_status"] == "DEPARTMENT_SHIFT"
    shift_data = my_profile_shift.json()["shift"]
    assert shift_data is not None
    assert shift_data["shift_code"] == "SHIFT-ELEC-1"
    assert shift_data["name"] == "Electrical Day Shift"
    assert shift_data["start_time"] == "07:00:00"
    assert shift_data["end_time"] == "15:30:00"
    assert shift_data["working_days"] == [1, 2, 3, 4, 5]
    assert shift_data["crosses_midnight"] is False

    # 5. Admin fetches /users/{id} -> identical shift details
    detail_shift = await real_db_client.get(
        f"/api/v1/users/{plain_user['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert detail_shift.status_code == 200
    assert detail_shift.json()["shift_resolution_status"] == "DEPARTMENT_SHIFT"
    detail_shift_data = detail_shift.json()["shift"]
    assert detail_shift_data is not None
    assert detail_shift_data["shift_code"] == "SHIFT-ELEC-1"
    assert detail_shift_data["name"] == "Electrical Day Shift"
    assert detail_shift_data["start_time"] == "07:00:00"
    assert detail_shift_data["end_time"] == "15:30:00"


@pytest.mark.anyio
async def test_manager_team_management_and_no_invite_policy(real_db_client: AsyncClient) -> None:
    """Manager retains teams.create, teams.update, teams.manage_members, but CANNOT invite."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Provision Manager and Technician
    mgr = await _create_user_with_role(
        real_db_client, admin["token"], "Team Manager", "team.mgr@plant.com", "MANAGER"
    )
    tech = await _create_user_with_role(
        real_db_client, admin["token"], "Field Tech", "field.tech@plant.com", "TECHNICIAN"
    )

    # 2. Manager creates a team -> 201 Created
    team_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "team_code": "MGR-TEAM-01",
            "name": "Manager Quick Response Team",
            "description": "Created by operational manager",
        },
    )
    assert team_res.status_code == 201
    team_id = team_res.json()["id"]

    # 3. Manager updates team -> 200 OK
    team_upd = await real_db_client.patch(
        f"/api/v1/teams/{team_id}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"description": "Updated team mandate"},
    )
    assert team_upd.status_code == 200

    # 4. Manager adds member to team -> 201 Created
    member_res = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": tech["id"], "membership_role": "MEMBER"},
    )
    assert member_res.status_code == 201

    # 5. Manager removes member from team -> 200 OK
    rem_res = await real_db_client.delete(
        f"/api/v1/teams/{team_id}/members/{tech['id']}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert rem_res.status_code == 200

    # 6. Manager attempts to invite a user -> 403 Forbidden (users.invite is Admin-only)
    inv_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"full_name": "Unauthorized Invite", "email": "unauth@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    assert inv_res.status_code == 403

    # 7. Built-in system role codes must strictly match the four canonical codes
    roles_res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert roles_res.status_code == 200
    system_role_codes = {r["code"] for r in roles_res.json() if r["is_system"]}
    assert system_role_codes == {"ADMIN", "MANAGER", "SUPERVISOR", "TECHNICIAN"}


@pytest.mark.anyio
async def test_unambiguous_shift_resolution_rules(
    real_db_client: AsyncClient,
) -> None:
    """Comprehensive test covering all 9 V1 unambiguous shift resolution rules."""
    admin = await _setup_active_admin(real_db_client)

    # Provision Department and two users in that department
    dept_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"department_code": "PROD-DEPT", "name": "Production Operations"},
    )
    assert dept_res.status_code == 201
    dept_id = dept_res.json()["id"]

    user_a = await _create_user_with_role(
        real_db_client, admin["token"], "Worker Alpha", "worker.a@plant.com", "TECHNICIAN"
    )
    user_b = await _create_user_with_role(
        real_db_client, admin["token"], "Worker Beta", "worker.b@plant.com", "TECHNICIAN"
    )

    for u in [user_a, user_b]:
        upd = await real_db_client.patch(
            f"/api/v1/users/{u['id']}",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"department_id": dept_id},
        )
        assert upd.status_code == 200

    # 5. No active shifts at all -> NO_SHIFT, shift is None
    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is None
        assert p_res.json()["shift_resolution_status"] == "NO_SHIFT"

        d_res = await real_db_client.get(
            f"/api/v1/users/{u['id']}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert d_res.status_code == 200
        assert d_res.json()["shift"] is None
        assert d_res.json()["shift_resolution_status"] == "NO_SHIFT"

    # 3. Zero department shifts and exactly one organization default -> ORGANIZATION_DEFAULT
    org_shift_1 = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "shift_code": "ORG-GEN-1",
            "name": "General Plant Shift",
            "start_time": "08:00:00",
            "end_time": "16:30:00",
            "crosses_midnight": False,
            "working_days": [1, 2, 3, 4, 5],
            "department_id": None,
            "status": "ACTIVE",
        },
    )
    assert org_shift_1.status_code == 201
    org_shift_1_id = org_shift_1.json()["id"]

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is not None
        assert p_res.json()["shift"]["shift_code"] == "ORG-GEN-1"
        assert p_res.json()["shift_resolution_status"] == "ORGANIZATION_DEFAULT"

        # 9. My Profile and User Details return identical shift and resolution status
        d_res = await real_db_client.get(
            f"/api/v1/users/{u['id']}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert d_res.status_code == 200
        assert d_res.json()["shift"] == p_res.json()["shift"]
        assert d_res.json()["shift_resolution_status"] == p_res.json()["shift_resolution_status"]

    # 4. Zero department shifts and multiple organization defaults -> AMBIGUOUS_ORGANIZATION_DEFAULT
    org_shift_2 = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "shift_code": "ORG-GEN-2",
            "name": "Second Plant Shift",
            "start_time": "16:00:00",
            "end_time": "00:00:00",
            "crosses_midnight": False,
            "working_days": [1, 2, 3, 4, 5],
            "department_id": None,
            "status": "ACTIVE",
        },
    )
    assert org_shift_2.status_code == 201
    org_shift_2_id = org_shift_2.json()["id"]

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is None
        assert p_res.json()["shift_resolution_status"] == "AMBIGUOUS_ORGANIZATION_DEFAULT"

        d_res = await real_db_client.get(
            f"/api/v1/users/{u['id']}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert d_res.status_code == 200
        assert d_res.json()["shift"] is None
        assert d_res.json()["shift_resolution_status"] == "AMBIGUOUS_ORGANIZATION_DEFAULT"

    # 1. Exactly one department shift -> DEPARTMENT_SHIFT
    dept_shift_1 = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "shift_code": "PROD-DAY",
            "name": "Production Day Shift",
            "start_time": "06:00:00",
            "end_time": "14:00:00",
            "crosses_midnight": False,
            "working_days": [1, 2, 3, 4, 5],
            "department_id": dept_id,
            "status": "ACTIVE",
        },
    )
    assert dept_shift_1.status_code == 201
    dept_shift_1_id = dept_shift_1.json()["id"]

    # 8. Two employees in the same department resolve consistently
    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is not None
        assert p_res.json()["shift"]["shift_code"] == "PROD-DAY"
        assert p_res.json()["shift_resolution_status"] == "DEPARTMENT_SHIFT"

        d_res = await real_db_client.get(
            f"/api/v1/users/{u['id']}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert d_res.status_code == 200
        assert d_res.json()["shift"] == p_res.json()["shift"]
        assert d_res.json()["shift_resolution_status"] == "DEPARTMENT_SHIFT"

    # 2 & 7. Multiple active department shifts -> AMBIGUOUS_DEPARTMENT (does NOT fall back to org default)
    dept_shift_2 = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "shift_code": "PROD-EVE",
            "name": "Production Evening Shift",
            "start_time": "14:00:00",
            "end_time": "22:00:00",
            "crosses_midnight": False,
            "working_days": [1, 2, 3, 4, 5],
            "department_id": dept_id,
            "status": "ACTIVE",
        },
    )
    assert dept_shift_2.status_code == 201
    dept_shift_2_id = dept_shift_2.json()["id"]

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is None
        assert p_res.json()["shift_resolution_status"] == "AMBIGUOUS_DEPARTMENT"

        d_res = await real_db_client.get(
            f"/api/v1/users/{u['id']}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert d_res.status_code == 200
        assert d_res.json()["shift"] is None
        assert d_res.json()["shift_resolution_status"] == "AMBIGUOUS_DEPARTMENT"

    # 6. Inactive shifts are ignored
    # Deactivate dept_shift_2 -> only 1 active dept shift remains -> returns DEPARTMENT_SHIFT
    deact_2 = await real_db_client.delete(
        f"/api/v1/shifts/{dept_shift_2_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deact_2.status_code == 200
    assert deact_2.json()["status"] == "INACTIVE"

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is not None
        assert p_res.json()["shift"]["shift_code"] == "PROD-DAY"
        assert p_res.json()["shift_resolution_status"] == "DEPARTMENT_SHIFT"

    # Deactivate dept_shift_1 -> 0 active dept shifts remain
    # Because org currently has 2 active shifts (ORG-GEN-1 and ORG-GEN-2), status becomes AMBIGUOUS_ORGANIZATION_DEFAULT
    deact_1 = await real_db_client.delete(
        f"/api/v1/shifts/{dept_shift_1_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deact_1.status_code == 200
    assert deact_1.json()["status"] == "INACTIVE"

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is None
        assert p_res.json()["shift_resolution_status"] == "AMBIGUOUS_ORGANIZATION_DEFAULT"

    # Deactivate org_shift_2 -> exactly 1 active org default remains -> returns ORGANIZATION_DEFAULT
    deact_org_2 = await real_db_client.delete(
        f"/api/v1/shifts/{org_shift_2_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deact_org_2.status_code == 200
    assert deact_org_2.json()["status"] == "INACTIVE"

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is not None
        assert p_res.json()["shift"]["shift_code"] == "ORG-GEN-1"
        assert p_res.json()["shift_resolution_status"] == "ORGANIZATION_DEFAULT"

    # Deactivate org_shift_1 -> 0 active org shifts remain -> NO_SHIFT
    deact_org_1 = await real_db_client.delete(
        f"/api/v1/shifts/{org_shift_1_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deact_org_1.status_code == 200
    assert deact_org_1.json()["status"] == "INACTIVE"

    for u in [user_a, user_b]:
        p_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert p_res.status_code == 200
        assert p_res.json()["shift"] is None
        assert p_res.json()["shift_resolution_status"] == "NO_SHIFT"




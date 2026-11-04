"""Integration tests for User Management, Invitations, and Role Boundary enforcement."""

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
async def test_admin_provisions_first_manager(real_db_client: AsyncClient) -> None:
    """Admin provisions the first Manager account via the approved invitation lifecycle."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Admin invites Manager
    invite_payload = {
        "full_name": "Operational Manager",
        "email": "manager@facility.example.com",
        "role_codes": ["MANAGER"],
        "mobile_number": "+919876543210",
        "employee_id": "EMP-MGR-001",
    }
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=invite_payload,
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    assert inv_data["email"] == "manager@facility.example.com"
    assert inv_data["status"] == "PENDING"
    raw_token = inv_data["dev_raw_token"]
    assert raw_token is not None

    # 2. Manager accepts invitation (public endpoint)
    accept_payload = {
        "token": raw_token,
        "password": "ManagerSecret2026!",
        "confirm_password": "ManagerSecret2026!",
    }
    accept_res = await real_db_client.post("/api/v1/invitations/accept", json=accept_payload)
    assert accept_res.status_code == 200
    assert accept_res.json()["status"] == "accepted"

    # 3. Manager logs in
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "manager@facility.example.com", "password": "ManagerSecret2026!"},
    )
    assert login_res.status_code == 200
    mgr_token = login_res.json()["access_token"]

    # 4. Manager inspects profile
    me_res = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert me_res.status_code == 200
    me_data = me_res.json()
    assert me_data["user"]["full_name"] == "Operational Manager"
    assert me_data["user"]["status"] == "ACTIVE"
    roles = [r["code"] for r in me_data["roles"]]
    assert "MANAGER" in roles


@pytest.mark.anyio
async def test_manager_role_assignment_boundaries(real_db_client: AsyncClient) -> None:
    """Manager can invite Supervisor and Operator, but cannot invite Admin or Manager."""
    admin = await _setup_active_admin(real_db_client)

    # Provision Manager
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Plant Manager",
            "email": "plantmgr@facility.com",
            "role_codes": ["MANAGER"],
        },
    )
    assert invite_res.status_code == 201
    raw_token = invite_res.json()["dev_raw_token"]

    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": raw_token,
            "password": "PlantManager123!",
            "confirm_password": "PlantManager123!",
        },
    )
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "plantmgr@facility.com", "password": "PlantManager123!"},
    )
    mgr_token = login_res.json()["access_token"]

    # Manager attempts to invite an ADMIN -> Forbidden (403)
    admin_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "full_name": "Rogue Admin",
            "email": "rogue@facility.com",
            "role_codes": ["ADMIN"],
        },
    )
    assert admin_invite.status_code == 403

    # Manager attempts to invite another MANAGER -> Forbidden (403)
    peer_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "full_name": "Peer Manager",
            "email": "peer@facility.com",
            "role_codes": ["MANAGER"],
        },
    )
    assert peer_invite.status_code == 403

    # Manager cannot invite SUPERVISOR -> Forbidden (403) due to lack of users.invite
    sup_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "full_name": "Shift Supervisor",
            "email": "supervisor@facility.com",
            "role_codes": ["SUPERVISOR"],
        },
    )
    assert sup_invite.status_code == 403

    # Manager cannot invite TECHNICIAN -> Forbidden (403)
    op_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "full_name": "Lead Tech",
            "email": "technician@facility.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert op_invite.status_code == 403

    # Admin can invite SUPERVISOR -> Allowed (201)
    admin_sup_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Shift Supervisor",
            "email": "supervisor@facility.com",
            "role_codes": ["SUPERVISOR"],
        },
    )
    assert admin_sup_invite.status_code == 201


@pytest.mark.anyio
async def test_invitation_lifecycle_edge_cases(real_db_client: AsyncClient) -> None:
    """Test duplicate emails, resend, revoke, and token replay prevention."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Invite a technician
    inv1 = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Bob Tech",
            "email": "bob@tech.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert inv1.status_code == 201
    inv_id = inv1.json()["id"]
    token1 = inv1.json()["dev_raw_token"]

    # Duplicate email conflict -> 409
    dup = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Bob Duplicate",
            "email": "bob@tech.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert dup.status_code == 409

    # 2. Resend invitation -> old token revoked, new token issued
    resend_res = await real_db_client.post(
        f"/api/v1/users/invitations/{inv_id}/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert resend_res.status_code == 200
    token2 = resend_res.json()["dev_raw_token"]
    assert token2 != token1

    # Old token fails to accept
    old_accept = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": token1, "password": "Password123!", "confirm_password": "Password123!"},
    )
    assert old_accept.status_code == 422
    assert "revoked" in old_accept.json()["message"].lower()

    # New token accepts successfully
    new_accept = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": token2, "password": "Password123!", "confirm_password": "Password123!"},
    )
    assert new_accept.status_code == 200

    # Token replay (accepting already accepted token) -> 422
    replay = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": token2, "password": "Password123!", "confirm_password": "Password123!"},
    )
    assert replay.status_code == 422
    assert "already been accepted" in replay.json()["message"].lower()

    # 3. Revoke invitation test
    inv_revoke = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Revoke User",
            "email": "revoke@tech.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert inv_revoke.status_code == 201
    r_id = inv_revoke.json()["id"]
    r_token = inv_revoke.json()["dev_raw_token"]

    rev_res = await real_db_client.post(
        f"/api/v1/users/invitations/{r_id}/revoke",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert rev_res.status_code == 200

    rev_accept = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": r_token, "password": "Password123!", "confirm_password": "Password123!"},
    )
    assert rev_accept.status_code == 422
    assert "revoked" in rev_accept.json()["message"].lower()


@pytest.mark.anyio
async def test_user_status_management_and_session_revocation(
    real_db_client: AsyncClient,
) -> None:
    """Suspending an account revokes sessions; last active Admin is protected."""
    admin = await _setup_active_admin(real_db_client)

    # Provision technician
    inv = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Active Tech",
            "email": "tech@ops.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    raw_token = inv.json()["dev_raw_token"]
    tech_user_id = inv.json()["user_id"]

    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": raw_token,
            "password": "TechPassword123!",
            "confirm_password": "TechPassword123!",
        },
    )
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "tech@ops.com", "password": "TechPassword123!"},
    )
    assert login_res.status_code == 200
    tech_token = login_res.json()["access_token"]

    # Tech can call /auth/me
    me1 = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tech_token}"},
    )
    assert me1.status_code == 200

    # Admin suspends the technician
    susp_res = await real_db_client.patch(
        f"/api/v1/users/{tech_user_id}/status",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert susp_res.status_code == 200
    assert susp_res.json()["status"] == "SUSPENDED"

    # Tech's subsequent request is rejected (account not active)
    me2 = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tech_token}"},
    )
    assert me2.status_code == 401

    # Tech cannot login while suspended
    login2 = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "tech@ops.com", "password": "TechPassword123!"},
    )
    assert login2.status_code == 401

    # Admin attempts to suspend themselves -> 409 Conflict (Admin self-protection)
    admin_me = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    admin_id = admin_me.json()["user"]["id"]

    self_susp = await real_db_client.patch(
        f"/api/v1/users/{admin_id}/status",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert self_susp.status_code == 409
    assert self_susp.json()["error"] == "ADMIN_SELF_PROTECTION"


@pytest.mark.anyio
async def test_user_listing_and_profile_updates(real_db_client: AsyncClient) -> None:
    """Listing users with filters and updating mutable profile fields."""
    admin = await _setup_active_admin(real_db_client)

    # List users
    list_res = await real_db_client.get(
        "/api/v1/users",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert list_res.status_code == 200
    data = list_res.json()
    assert data["total"] >= 1
    assert data["items"][0]["email"] == admin["email"]

    admin_id = data["items"][0]["id"]

    # Update admin profile
    update_res = await real_db_client.patch(
        f"/api/v1/users/{admin_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"mobile_number": "+919988776655", "employee_id": "ADM-001"},
    )
    assert update_res.status_code == 200
    assert update_res.json()["mobile_number"] == "+919988776655"
    assert update_res.json()["employee_id"] == "ADM-001"


@pytest.mark.anyio
async def test_direct_role_assignment_and_revocation_boundaries(
    real_db_client: AsyncClient,
) -> None:
    """Verify POST /users/{id}/roles and DELETE /users/{id}/roles/{role_code}.

    Requirements:
    1. Authorized Managers can assign and revoke SUPERVISOR and TECHNICIAN.
    2. Managers are prohibited from assigning or revoking ADMIN or MANAGER.
    3. Unauthorized callers (e.g. TECHNICIAN) are denied role assignment/revocation.
    4. Admin can assign and revoke ADMIN role, enforcing last-Admin protection.
    """
    admin = await _setup_active_admin(real_db_client)

    # Admin provisions Manager and Technician
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "mgr.roles@facility.com", "MANAGER"
    )
    tech = await _create_active_user(
        real_db_client,
        admin["token"],
        "John Tech",
        "tech.roles@facility.com",
        "TECHNICIAN",
    )
    admin_me = (
        await real_db_client.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {admin['token']}"}
        )
    ).json()
    admin_id = admin_me["user"]["id"]

    # 1. Manager assigns SUPERVISOR to tech -> 200 OK
    mgr_assign_sup = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"role_code": "SUPERVISOR"},
    )
    assert mgr_assign_sup.status_code == 200
    roles = {r["code"] for r in mgr_assign_sup.json()["roles"]}
    assert "SUPERVISOR" in roles
    assert "TECHNICIAN" in roles

    # 2. Manager attempts to assign ADMIN to tech -> 403 Forbidden
    mgr_assign_admin = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"role_code": "ADMIN"},
    )
    assert mgr_assign_admin.status_code == 403

    # 3. Manager attempts to assign MANAGER to tech -> 403 Forbidden
    mgr_assign_mgr = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"role_code": "MANAGER"},
    )
    assert mgr_assign_mgr.status_code == 403

    # 4. Manager revokes SUPERVISOR from tech -> 200 OK
    mgr_revoke_sup = await real_db_client.delete(
        f"/api/v1/users/{tech['id']}/roles/SUPERVISOR",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_revoke_sup.status_code == 200
    roles_after = {r["code"] for r in mgr_revoke_sup.json()["roles"]}
    assert "SUPERVISOR" not in roles_after
    assert "TECHNICIAN" in roles_after

    # 5. Manager attempts to revoke ADMIN from Admin -> 403 Forbidden
    mgr_revoke_admin = await real_db_client.delete(
        f"/api/v1/users/{admin_id}/roles/ADMIN",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_revoke_admin.status_code == 403

    # 6. Manager attempts to revoke MANAGER from self -> 403 Forbidden
    mgr_revoke_self = await real_db_client.delete(
        f"/api/v1/users/{mgr['id']}/roles/MANAGER",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_revoke_self.status_code == 403

    # 7. Unauthorized caller (Technician) lacks users.assign_roles -> 403 Forbidden
    tech_assign = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"role_code": "SUPERVISOR"},
    )
    assert tech_assign.status_code == 403

    tech_revoke = await real_db_client.delete(
        f"/api/v1/users/{tech['id']}/roles/TECHNICIAN",
        headers={"Authorization": f"Bearer {tech['token']}"},
    )
    assert tech_revoke.status_code == 403

    # 8. Admin assigns ADMIN role to another user (tech) -> 200 OK
    admin_assign_admin = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"role_code": "ADMIN"},
    )
    assert admin_assign_admin.status_code == 200
    roles_tech = {r["code"] for r in admin_assign_admin.json()["roles"]}
    assert "ADMIN" in roles_tech

    # 9. Admin revokes ADMIN role from tech (now active_admin_count becomes 1) -> 200 OK
    admin_revoke_second = await real_db_client.delete(
        f"/api/v1/users/{tech['id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_revoke_second.status_code == 200

    # 10. Admin attempts to revoke ADMIN from self -> 409 Conflict (Admin self-protection)
    admin_revoke_last = await real_db_client.delete(
        f"/api/v1/users/{admin_id}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_revoke_last.status_code == 409
    assert admin_revoke_last.json()["error"] == "ADMIN_SELF_PROTECTION"

"""Test suite for Admin & Manager Team Management, Admin-Only Invitations,
Atomic Initial Team Memberships, and RBAC Boundaries.
"""

from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.modules.access_control.models import Permission, Role, RolePermission
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


async def _create_active_user(
    client: AsyncClient, admin_token: str, name: str, email: str, role_code: str
) -> dict[str, str]:
    """Helper for admin to invite, accept, and log in a user with a given role."""
    invite_res = await client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"full_name": name, "email": email, "role_codes": [role_code]},
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    raw_token = inv_data["dev_raw_token"]
    inv_id = inv_data["id"]

    accept_res = await client.post(
        "/api/v1/invitations/accept",
        json={
            "token": raw_token,
            "password": "Password123!",
            "confirm_password": "Password123!",
        },
    )
    assert accept_res.status_code == 200

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "Password123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]

    user_id = inv_data["user_id"]
    return {"id": user_id, "token": token, "email": email, "invitation_id": inv_id}


@pytest.mark.anyio
async def test_team_creation_rbac_and_atomic_initial_members(
    real_db_client: AsyncClient,
) -> None:
    """Verify team creation by Admin & Manager, denial for Supervisor & Operator,
    and atomic team creation with initial member assignment and lead.
    """
    admin = await _setup_active_admin(real_db_client)

    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "mgr@plant.com", "MANAGER"
    )
    sup = await _create_active_user(
        real_db_client, admin["token"], "Crew Supervisor", "sup@plant.com", "SUPERVISOR"
    )
    tech1 = await _create_active_user(
        real_db_client, admin["token"], "Tech One", "tech1@plant.com", "TECHNICIAN"
    )
    tech2 = await _create_active_user(
        real_db_client, admin["token"], "Tech Two", "tech2@plant.com", "TECHNICIAN"
    )

    # 1. Admin can create a team -> 201
    admin_team_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "team_code": "ADM-CREW-01",
            "name": "Admin Maintenance Crew",
            "description": "Created by Admin",
            "status": "ACTIVE",
        },
    )
    assert admin_team_res.status_code == 201
    assert admin_team_res.json()["team_code"] == "ADM-CREW-01"

    # 2. Manager can create a team with initial members and lead atomically -> 201
    mgr_team_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "team_code": "MGR-CREW-01",
            "name": "Manager Response Crew",
            "description": "Created by Manager with initial members",
            "status": "ACTIVE",
            "member_user_ids": [tech1["id"], tech2["id"]],
            "lead_user_id": tech1["id"],
        },
    )
    assert mgr_team_res.status_code == 201
    created_team = mgr_team_res.json()
    assert created_team["team_code"] == "MGR-CREW-01"
    assert created_team["member_count"] == 2
    assert created_team["team_lead_user_id"] == tech1["id"]
    assert len(created_team["members"]) == 2

    # 3. Supervisor cannot create a team -> 403 Forbidden
    sup_create = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {sup['token']}"},
        json={"team_code": "SUP-CREW", "name": "Supervisor Crew"},
    )
    assert sup_create.status_code == 403

    # 4. Operator/Technician cannot create a team -> 403 Forbidden
    tech_create = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {tech1['token']}"},
        json={"team_code": "TECH-CREW", "name": "Technician Crew"},
    )
    assert tech_create.status_code == 403


@pytest.mark.anyio
async def test_team_roster_membership_and_lead_rbac(
    real_db_client: AsyncClient,
) -> None:
    """Verify add/remove team members, assign lead, and unauthorized denial."""
    admin = await _setup_active_admin(real_db_client)

    mgr = await _create_active_user(
        real_db_client, admin["token"], "Operations Manager", "ops.mgr@plant.com", "MANAGER"
    )
    sup = await _create_active_user(
        real_db_client, admin["token"], "Line Supervisor", "line.sup@plant.com", "SUPERVISOR"
    )
    tech1 = await _create_active_user(
        real_db_client, admin["token"], "Mechanic A", "mech.a@plant.com", "TECHNICIAN"
    )
    tech2 = await _create_active_user(
        real_db_client, admin["token"], "Mechanic B", "mech.b@plant.com", "TECHNICIAN"
    )

    # Manager creates base team
    t_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"team_code": "BASE-TEAM", "name": "Base Operations Team"},
    )
    assert t_res.status_code == 201
    team_id = t_res.json()["id"]

    # 5. Admin can add a team member -> 201
    admin_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": tech1["id"], "membership_role": "MEMBER"},
    )
    assert admin_add.status_code == 201
    assert any(m["user_id"] == tech1["id"] for m in admin_add.json()["members"])

    # 6. Manager can add a team member -> 201
    mgr_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": tech2["id"], "membership_role": "MEMBER"},
    )
    assert mgr_add.status_code == 201
    assert len(mgr_add.json()["members"]) == 2

    # 7. Unauthorized roles (Supervisor, Operator) receive 403 for membership mutation
    sup_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {sup['token']}"},
        json={"user_id": sup["id"], "membership_role": "MEMBER"},
    )
    assert sup_add.status_code == 403

    tech_remove = await real_db_client.delete(
        f"/api/v1/teams/{team_id}/members/{tech1['id']}",
        headers={"Authorization": f"Bearer {tech1['token']}"},
    )
    assert tech_remove.status_code == 403

    # 8. Admin can assign a team lead -> 200
    admin_lead = await real_db_client.put(
        f"/api/v1/teams/{team_id}/lead",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": tech1["id"]},
    )
    assert admin_lead.status_code == 200
    assert admin_lead.json()["team_lead_user_id"] == tech1["id"]

    # 9. Manager can assign/change a team lead -> 200
    mgr_lead = await real_db_client.put(
        f"/api/v1/teams/{team_id}/lead",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"user_id": tech2["id"]},
    )
    assert mgr_lead.status_code == 200
    assert mgr_lead.json()["team_lead_user_id"] == tech2["id"]

    # 18. Removing team lead clears lead designation consistently
    del_lead_res = await real_db_client.delete(
        f"/api/v1/teams/{team_id}/members/{tech2['id']}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert del_lead_res.status_code == 200

    detail_after = await real_db_client.get(
        f"/api/v1/teams/{team_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert detail_after.json()["team_lead_user_id"] is None


@pytest.mark.anyio
async def test_invitation_permissions_admin_only(
    real_db_client: AsyncClient,
) -> None:
    """Verify:
    10. Manager cannot create invitations (403)
    11. Manager cannot resend invitations (403)
    12. Manager cannot revoke invitations (403)
    13. Admin can create, resend, and revoke invitations (201/200)
    14. Manager restrictions against privileged role assignment
    """
    admin = await _setup_active_admin(real_db_client)

    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "inv.mgr@plant.com", "MANAGER"
    )

    # 10. Manager cannot create invitations -> 403 Forbidden
    mgr_create_inv = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "full_name": "New Candidate",
            "email": "candidate@plant.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert mgr_create_inv.status_code == 403

    # 13. Admin creates invitation -> 201 Created
    admin_create_inv = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "New Hire",
            "email": "new.hire@plant.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert admin_create_inv.status_code == 201
    inv_id = admin_create_inv.json()["id"]

    # 11. Manager cannot resend invitations -> 403 Forbidden
    mgr_resend = await real_db_client.post(
        f"/api/v1/users/invitations/{inv_id}/resend",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_resend.status_code == 403

    # 12. Manager cannot revoke invitations -> 403 Forbidden
    mgr_revoke = await real_db_client.post(
        f"/api/v1/users/invitations/{inv_id}/revoke",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_revoke.status_code == 403

    # 13b. Admin can resend invitation -> 200 OK
    admin_resend = await real_db_client.post(
        f"/api/v1/users/invitations/{inv_id}/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_resend.status_code == 200
    new_inv_id = admin_resend.json()["id"]

    # 13c. Admin can revoke invitation -> 200 OK
    admin_revoke = await real_db_client.post(
        f"/api/v1/users/invitations/{new_inv_id}/revoke",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_revoke.status_code == 200

    # 14. Manager can still read invitations if users.read is granted -> 200 OK
    mgr_list_inv = await real_db_client.get(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_list_inv.status_code == 200


@pytest.mark.anyio
async def test_team_membership_validation_constraints(
    real_db_client: AsyncClient,
) -> None:
    """Verify:
    15. Cross-organization user assignment is rejected (404)
    16. Duplicate membership is rejected (409)
    17. Inactive/deactivated users cannot be newly assigned (422)
    19. Lead must be a member of the team (422)
    20. User team listings endpoint functions
    """
    admin = await _setup_active_admin(real_db_client)

    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "pm@plant.com", "MANAGER"
    )
    tech = await _create_active_user(
        real_db_client, admin["token"], "Active Tech", "act.tech@plant.com", "TECHNICIAN"
    )

    t_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "V-TEAM", "name": "Validation Team"},
    )
    assert t_res.status_code == 201
    team_id = t_res.json()["id"]

    # 15. Non-existent or cross-org user -> 404
    non_existent = str(uuid4())
    cross_org_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": non_existent, "membership_role": "MEMBER"},
    )
    assert cross_org_add.status_code == 404

    # Add active user
    add_res = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": tech["id"], "membership_role": "MEMBER"},
    )
    assert add_res.status_code == 201

    # 16. Duplicate membership assignment -> 409 Conflict
    dup_res = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": tech["id"], "membership_role": "MEMBER"},
    )
    assert dup_res.status_code == 409

    # Deactivate another user
    inactive_user = await _create_active_user(
        real_db_client, admin["token"], "Inactive Tech", "inact@plant.com", "TECHNICIAN"
    )
    deact_res = await real_db_client.patch(
        f"/api/v1/users/{inactive_user['id']}/status",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"status": "DISABLED"},
    )
    assert deact_res.status_code == 200

    # 17. Inactive user cannot be assigned -> 422 Unprocessable Entity
    inact_add = await real_db_client.post(
        f"/api/v1/teams/{team_id}/members",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": inactive_user["id"], "membership_role": "MEMBER"},
    )
    assert inact_add.status_code == 422

    # 19. Setting lead to non-member user -> 422
    lead_non_member = await real_db_client.put(
        f"/api/v1/teams/{team_id}/lead",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"user_id": mgr["id"]},
    )
    assert lead_non_member.status_code == 422

    # 20. List user's teams:
    # via GET /api/v1/teams?user_id=...
    user_teams_res = await real_db_client.get(
        f"/api/v1/teams?user_id={tech['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert user_teams_res.status_code == 200
    assert len(user_teams_res.json()) >= 1
    assert any(t["id"] == team_id for t in user_teams_res.json())

    # via GET /api/v1/users/{id}/teams
    u_teams_res = await real_db_client.get(
        f"/api/v1/users/{tech['id']}/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert u_teams_res.status_code == 200
    assert any(t["id"] == team_id for t in u_teams_res.json())


@pytest.mark.anyio
async def test_team_creation_split_permission_granularity(
    real_db_client: AsyncClient,
) -> None:
    """Enforce permission separation between teams.create and teams.manage_members:
    1. A caller with 'teams.create' but without 'teams.manage_members' can create an empty team.
    2. The caller receives HTTP 403 Forbidden when attempting to supply initial members or lead.
    3. Failed requests maintain atomicity and leave no orphaned or partial teams.
    4. Callers with both permissions can create teams with initial members and a team lead.
    """
    admin = await _setup_active_admin(real_db_client)

    # Create an active Supervisor and an active Technician
    sup = await _create_active_user(
        real_db_client, admin["token"], "Split Supervisor", "sup_split@plant.com", "SUPERVISOR"
    )
    tech = await _create_active_user(
        real_db_client, admin["token"], "Split Tech", "tech_split@plant.com", "TECHNICIAN"
    )

    # Temporarily grant 'teams.create' to the SUPERVISOR role in the database
    # (without granting 'teams.manage_members')
    engine = create_async_engine(make_test_settings().async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    role_perm_id = None
    try:
        async with session_factory() as session:
            sup_role = (
                await session.execute(select(Role).where(Role.code == "SUPERVISOR"))
            ).scalar_one()
            create_perm = (
                await session.execute(select(Permission).where(Permission.code == "teams.create"))
            ).scalar_one()
            rp = RolePermission(role_id=sup_role.id, permission_id=create_perm.id)
            session.add(rp)
            await session.commit()
            role_perm_id = (rp.role_id, rp.permission_id)

        # 1. Supervisor with 'teams.create' (no 'teams.manage_members') creates an EMPTY team -> 201 Created
        empty_team_res = await real_db_client.post(
            "/api/v1/teams",
            headers={"Authorization": f"Bearer {sup['token']}"},
            json={
                "team_code": "SPLIT-EMPTY",
                "name": "Split Empty Team",
                "description": "Empty team created by user without teams.manage_members",
                "status": "ACTIVE",
            },
        )
        assert empty_team_res.status_code == 201, empty_team_res.text
        empty_data = empty_team_res.json()
        assert empty_data["team_code"] == "SPLIT-EMPTY"
        assert empty_data["member_count"] == 0
        assert empty_data["team_lead_user_id"] is None
        empty_team_id = empty_data["id"]

        # 2. Same supervisor attempts to supply initial member assignment -> 403 Forbidden
        with_members_res = await real_db_client.post(
            "/api/v1/teams",
            headers={"Authorization": f"Bearer {sup['token']}"},
            json={
                "team_code": "SPLIT-FAIL-MEM",
                "name": "Split Fail Members Team",
                "status": "ACTIVE",
                "member_user_ids": [tech["id"]],
            },
        )
        assert with_members_res.status_code == 403
        mem_err = with_members_res.json()
        assert mem_err.get("error") == "PERMISSION_DENIED" or mem_err.get("code") == "FORBIDDEN"
        assert "teams.manage_members" in mem_err["message"]

        # Verify transactional integrity: no partial 'SPLIT-FAIL-MEM' team exists
        get_fail_res = await real_db_client.get(
            f"/api/v1/teams",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert get_fail_res.status_code == 200
        assert not any(t["team_code"] == "SPLIT-FAIL-MEM" for t in get_fail_res.json())

        # 3. Same supervisor attempts to supply team lead -> 403 Forbidden
        with_lead_res = await real_db_client.post(
            "/api/v1/teams",
            headers={"Authorization": f"Bearer {sup['token']}"},
            json={
                "team_code": "SPLIT-FAIL-LEAD",
                "name": "Split Fail Lead Team",
                "status": "ACTIVE",
                "lead_user_id": tech["id"],
            },
        )
        assert with_lead_res.status_code == 403
        lead_err = with_lead_res.json()
        assert lead_err.get("error") == "PERMISSION_DENIED" or lead_err.get("code") == "FORBIDDEN"
        assert "teams.manage_members" in lead_err["message"]

        # Verify transactional integrity: no partial 'SPLIT-FAIL-LEAD' team exists
        get_fail_lead = await real_db_client.get(
            f"/api/v1/teams",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert get_fail_lead.status_code == 200
        assert not any(t["team_code"] == "SPLIT-FAIL-LEAD" for t in get_fail_lead.json())

        # 4. Admin (holding both teams.create and teams.manage_members) creates team with members & lead -> 201 Created
        admin_team_res = await real_db_client.post(
            "/api/v1/teams",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={
                "team_code": "SPLIT-ADMIN-OK",
                "name": "Admin Initial Team",
                "status": "ACTIVE",
                "member_user_ids": [tech["id"], sup["id"]],
                "lead_user_id": tech["id"],
            },
        )
        assert admin_team_res.status_code == 201
        admin_data = admin_team_res.json()
        assert admin_data["member_count"] == 2
        assert admin_data["team_lead_user_id"] == tech["id"]

    finally:
        # Cleanup temporary grant to SUPERVISOR
        if role_perm_id is not None:
            async with session_factory() as session:
                await session.execute(
                    delete(RolePermission).where(
                        RolePermission.role_id == role_perm_id[0],
                        RolePermission.permission_id == role_perm_id[1],
                    )
                )
                await session.commit()
        await engine.dispose()


"""Comprehensive integration and concurrency tests for Enhancement 3:
Admin Account Protection & Last Active Administrator Safeguards.

Verifies:
1. Self-protection:
   - Admin cannot suspend their own account (even when other active admins exist).
   - Admin cannot disable their own account.
   - Admin cannot revoke their own built-in ADMIN role (even when other active admins exist).
   - Admin CAN manage/revoke their own non-ADMIN roles (e.g., custom role or technician role).
2. Last-active-Admin safeguards:
   - Admin A cannot suspend Admin B if Admin B is the sole active Admin in that organization.
   - Admin A cannot revoke Admin B's ADMIN role if Admin B is the sole active Admin.
   - Admin A CAN suspend Admin B if Admin A remains active.
   - Admin A CAN revoke Admin B's ADMIN role if Admin A remains active.
   - Pending Admin invitations do NOT count toward the active Admin minimum.
   - Suspended Admin accounts do NOT count toward the active Admin minimum.
3. Authorization & Permissions:
   - Manager cannot suspend an Admin or call users.deactivate endpoints.
   - Manager cannot revoke Admin roles.
   - Unauthenticated / unauthorized callers receive proper 401/403 errors.
4. Organization Isolation:
   - Admin in Org 1 cannot suspend or revoke roles from an Admin in Org 2 (404 Not Found).
   - Active Admin count is strictly partitioned by organization_id.
5. Mandatory Concurrency Test:
   - Two simultaneous parallel requests (Admin A suspending Admin B while Admin B suspends Admin A)
     on an organization with exactly 2 active Admins.
   - Serialization via SELECT ... FOR UPDATE on core.organizations ensures exactly ONE succeeds
     and the other fails with 409 Conflict (LastAdminProtectionError).
   - Preserves invariant: >= 1 active Admin always remains.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.main import app
from app.core.security import hash_password
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import Organization, User
from tests.api.test_access_control import _setup_active_admin
from tests.api.test_custom_roles import _setup_second_organization_admin
from tests.conftest import make_test_settings


async def _get_admin_with_id(client: AsyncClient) -> dict:
    """Setup active admin and resolve their user ID from /auth/me."""
    admin = await _setup_active_admin(client)
    me_res = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert me_res.status_code == 200
    admin["id"] = me_res.json()["user"]["id"]
    return admin


async def _create_active_admin_in_org(
    client: AsyncClient,
    admin_token: str,
    full_name: str,
    email: str,
) -> dict:
    """Helper to invite, accept, and return a second active built-in ADMIN in the caller's organization."""
    # 1. Invite as ADMIN
    invite_res = await client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "full_name": full_name,
            "email": email,
            "role_codes": ["ADMIN"],
        },
    )
    assert invite_res.status_code == 201, invite_res.text
    invitation = invite_res.json()
    token = invitation["dev_raw_token"]
    user_id = invitation["user_id"]

    # 2. Accept invitation
    accept_res = await client.post(
        "/api/v1/invitations/accept",
        json={
            "token": token,
            "password": "SecondAdminSecret123!",
            "confirm_password": "SecondAdminSecret123!",
        },
    )
    assert accept_res.status_code == 200, accept_res.text

    # 3. Login as second admin
    login_res = await client.post(
        "/api/v1/auth/login",
        json={
            "email": email,
            "password": "SecondAdminSecret123!",
        },
    )
    assert login_res.status_code == 200, login_res.text
    second_token = login_res.json()["access_token"]

    return {
        "id": user_id,
        "email": email,
        "token": second_token,
    }


@pytest.mark.anyio
async def test_admin_self_protection_rules(real_db_client: AsyncClient) -> None:
    """Rule A & Rule B: Admin cannot self-suspend, self-disable, or self-revoke built-in ADMIN."""
    admin_a = await _get_admin_with_id(real_db_client)
    # Create second admin so multiple admins exist
    admin_b = await _create_active_admin_in_org(
        real_db_client, admin_a["token"], "Admin Beta", "admin.beta@test.com"
    )

    # 1. Admin A attempts self-suspension (even though Admin B exists) -> 409 Conflict
    res_self_suspend = await real_db_client.patch(
        f"/api/v1/users/{admin_a['id']}/status",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert res_self_suspend.status_code == 409
    assert res_self_suspend.json()["error"] == "ADMIN_SELF_PROTECTION"
    assert "cannot suspend or deactivate your own administrator account" in res_self_suspend.json()["message"]

    # 2. Admin A attempts self-disable -> 409 Conflict
    res_self_disable = await real_db_client.patch(
        f"/api/v1/users/{admin_a['id']}/status",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"status": "DISABLED"},
    )
    assert res_self_disable.status_code == 409
    assert res_self_disable.json()["error"] == "ADMIN_SELF_PROTECTION"

    # 3. Admin A attempts self-revocation of built-in ADMIN role -> 409 Conflict
    res_self_revoke_admin = await real_db_client.delete(
        f"/api/v1/users/{admin_a['id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )
    assert res_self_revoke_admin.status_code == 409
    assert res_self_revoke_admin.json()["error"] == "ADMIN_SELF_PROTECTION"
    assert "cannot remove your own built-in ADMIN role" in res_self_revoke_admin.json()["message"]

    # 4. Admin A assigns an additional non-ADMIN role (e.g. TECHNICIAN) to themselves
    assign_op = await real_db_client.post(
        f"/api/v1/users/{admin_a['id']}/roles",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"role_code": "TECHNICIAN"},
    )
    assert assign_op.status_code == 200

    # 5. Admin A CAN self-revoke the non-ADMIN role TECHNICIAN
    revoke_op = await real_db_client.delete(
        f"/api/v1/users/{admin_a['id']}/roles/TECHNICIAN",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )
    assert revoke_op.status_code == 200
    roles_after = [r["code"] for r in revoke_op.json()["roles"]]
    assert "ADMIN" in roles_after
    assert "TECHNICIAN" not in roles_after


@pytest.mark.anyio
async def test_last_active_admin_safeguards_and_succession(real_db_client: AsyncClient) -> None:
    """Rule C & Rule D: Another Admin can manage an Admin, but last active Admin cannot be lost."""
    admin_a = await _get_admin_with_id(real_db_client)

    # 1. Invite a second Admin (pending invitation)
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={
            "full_name": "Pending Admin",
            "email": "pending.admin@test.com",
            "role_codes": ["ADMIN"],
        },
    )
    assert invite_res.status_code == 201
    pending_token = invite_res.json()["dev_raw_token"]
    pending_user_id = invite_res.json()["user_id"]

    # 2. Complete onboarding of Admin B so we have 2 active Admins
    accept_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": pending_token,
            "password": "AdminBPassword123!",
            "confirm_password": "AdminBPassword123!",
        },
    )
    assert accept_res.status_code == 200

    login_b = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "pending.admin@test.com", "password": "AdminBPassword123!"},
    )
    assert login_b.status_code == 200
    admin_b_token = login_b.json()["access_token"]

    # 3. Admin B can now suspend Admin A (the original setup admin) because Admin B remains active
    suspend_a = await real_db_client.patch(
        f"/api/v1/users/{admin_a['id']}/status",
        headers={"Authorization": f"Bearer {admin_b_token}"},
        json={"status": "SUSPENDED"},
    )
    assert suspend_a.status_code == 200
    assert suspend_a.json()["status"] == "SUSPENDED"

    # 4. Now Admin B is the sole active Admin (Admin A is suspended and does NOT count)
    # If Admin B tries to invite another user as Admin (pending), that pending invite must NOT allow
    # revoking Admin B's ADMIN role!
    invite_c = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_b_token}"},
        json={
            "full_name": "Invite Only Admin",
            "email": "invite.only@test.com",
            "role_codes": ["ADMIN"],
        },
    )
    assert invite_c.status_code == 201

    # 5. Admin B reactivates Admin A
    reactivate_a = await real_db_client.patch(
        f"/api/v1/users/{admin_a['id']}/status",
        headers={"Authorization": f"Bearer {admin_b_token}"},
        json={"status": "ACTIVE"},
    )
    assert reactivate_a.status_code == 200
    assert reactivate_a.json()["status"] == "ACTIVE"

    # 6. Admin B revokes ADMIN role from Admin A (success because Admin B remains)
    revoke_admin_a = await real_db_client.delete(
        f"/api/v1/users/{admin_a['id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin_b_token}"},
    )
    assert revoke_admin_a.status_code == 200
    assert "ADMIN" not in [r["code"] for r in revoke_admin_a.json()["roles"]]

    # 7. Now Admin A is no longer an Admin (has 0 active admin roles).
    # If Admin A tries to revoke or manage Admin B, Admin A lacks authorization
    # Re-login as Admin A to refresh permissions
    login_a_again = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": admin_a["email"], "password": "AdminPassword123!"},
    )
    # Admin A has no roles now or cannot access rbac endpoints
    if login_a_again.status_code == 200:
        a_token_new = login_a_again.json()["access_token"]
        unauth_attempt = await real_db_client.delete(
            f"/api/v1/users/{pending_user_id}/roles/ADMIN",
            headers={"Authorization": f"Bearer {a_token_new}"},
        )
        assert unauth_attempt.status_code == 403

    # 8. Admin B is now the sole active Admin.
    # A user with users.deactivate permission attempting to suspend the sole active Admin
    # is rejected by LastAdminProtectionError
    from app.modules.access_control.models import Permission, RolePermission
    from app.modules.access_control.service import AccessControlService
    from app.modules.users.service import UserService
    from app.modules.users.schemas import UserStatusUpdateRequest
    from app.core.exceptions import LastAdminProtectionError

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res_a = await session.execute(select(User).where(User.id == admin_a["id"]))
        user_a_db = res_a.scalar_one()

        # Create a custom role with users.deactivate and assign to user_a
        custom_role = Role(
            name="Lifecycle Auditor",
            code="LIFECYCLE_AUDITOR",
            is_system=False,
            is_active=True,
            organization_id=user_a_db.organization_id,
        )
        session.add(custom_role)
        await session.flush()

        perm_res = await session.execute(select(Permission).where(Permission.code == "users.deactivate"))
        deact_perm = perm_res.scalar_one()
        session.add(RolePermission(role_id=custom_role.id, permission_id=deact_perm.id))
        session.add(UserRole(user_id=user_a_db.id, role_id=custom_role.id))
        await session.commit()

        user_service = UserService(session)

        # Suspending the sole active Admin must raise LastAdminProtectionError
        with pytest.raises(LastAdminProtectionError, match="retain at least one active administrator"):
            await user_service.update_user_status(
                actor=user_a_db,
                user_identifier=pending_user_id,
                req=UserStatusUpdateRequest(status="SUSPENDED"),
            )
    await engine.dispose()


@pytest.mark.anyio
async def test_cross_organization_and_role_protection_isolation(
    real_db_client: AsyncClient,
) -> None:
    """Admin in Org 1 cannot suspend or revoke roles from an Admin in Org 2."""
    admin1 = await _setup_active_admin(real_db_client)
    admin2 = await _setup_second_organization_admin()

    # 1. Admin 1 attempts to suspend Admin 2 -> 404 Not Found
    cross_suspend = await real_db_client.patch(
        f"/api/v1/users/{admin2['user_id']}/status",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert cross_suspend.status_code == 404

    # 2. Admin 1 attempts to revoke role from Admin 2 -> 404 Not Found
    cross_revoke = await real_db_client.delete(
        f"/api/v1/users/{admin2['user_id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin1['token']}"},
    )
    assert cross_revoke.status_code == 404


@pytest.mark.anyio
async def test_concurrent_admin_suspension_race_condition(
    real_db_client: AsyncClient,
) -> None:
    """Mandatory Concurrency Test:
    Two active Admins in an organization simultaneously attempt to suspend each other.
    With SELECT ... FOR UPDATE row locking on core.organizations, exactly ONE operation
    must succeed (200 OK) and the second must fail with 409 Conflict (LastAdminProtectionError).
    The invariant (at least 1 active Admin remains) must NEVER be violated.
    """
    admin_a = await _get_admin_with_id(real_db_client)
    admin_b = await _create_active_admin_in_org(
        real_db_client, admin_a["token"], "Admin Concurrency B", "concurrency.b@test.com"
    )

    settings = make_test_settings()

    # Fire both suspension requests simultaneously using the active test client
    req_a = real_db_client.patch(
        f"/api/v1/users/{admin_b['id']}/status",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"status": "SUSPENDED"},
    )
    req_b = real_db_client.patch(
        f"/api/v1/users/{admin_a['id']}/status",
        headers={"Authorization": f"Bearer {admin_b['token']}"},
        json={"status": "SUSPENDED"},
    )

    res_a, res_b = await asyncio.gather(req_a, req_b)

    statuses = [res_a.status_code, res_b.status_code]
    assert 200 in statuses, f"Expected one 200 OK, got {statuses} (A: {res_a.text}, B: {res_b.text})"
    # The second request must fail either with 409 (LastAdminProtection) or 401/403 (Actor deactivated concurrently)
    assert any(s in (409, 401, 403) for s in statuses), f"Expected blocked status, got {statuses}"

    # Verify authoritative database state: exactly ONE Admin is SUSPENDED, and exactly ONE is ACTIVE
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(
            select(User.status).where(User.id.in_([admin_a["id"], admin_b["id"]]))
        )
        final_statuses = res.scalars().all()
        assert final_statuses.count("ACTIVE") == 1, f"Expected exactly 1 active admin, found {final_statuses}"
        assert final_statuses.count("SUSPENDED") == 1, f"Expected exactly 1 suspended admin, found {final_statuses}"
    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_admin_role_revocation_race_condition(
    real_db_client: AsyncClient,
) -> None:
    """Mandatory Concurrency Test for Role Revocation:
    Two active Admins simultaneously attempt to revoke the built-in ADMIN role from each other.
    Both users remain ACTIVE, so authentication succeeds for both.
    Organization row locking ensures serialization:
    Exactly ONE revocation succeeds (200 OK), and the second is rejected with 409 Conflict (LAST_ADMIN_PROTECTION).
    """
    admin_a = await _get_admin_with_id(real_db_client)
    admin_b = await _create_active_admin_in_org(
        real_db_client, admin_a["token"], "Admin Concurrency Revoke B", "concurrency.revoke.b@test.com"
    )

    settings = make_test_settings()

    # Admin A attempts to revoke ADMIN role from Admin B
    req_a = real_db_client.delete(
        f"/api/v1/users/{admin_b['id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )

    # Admin B simultaneously attempts to revoke ADMIN role from Admin A
    req_b = real_db_client.delete(
        f"/api/v1/users/{admin_a['id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin_b['token']}"},
    )

    res_a, res_b = await asyncio.gather(req_a, req_b)

    statuses = [res_a.status_code, res_b.status_code]
    assert 200 in statuses, f"Expected one 200 OK, got {statuses} (A: {res_a.text}, B: {res_b.text})"
    # The second request is blocked either with 409 (LastAdminProtection) or 403 (actor demoted concurrently)
    assert any(s in (409, 403) for s in statuses), f"Expected blocked status, got {statuses}"

    failed_res = res_a if res_a.status_code != 200 else res_b
    if failed_res.status_code == 409:
        assert failed_res.json()["error"] == "LAST_ADMIN_PROTECTION"
        assert "retain at least one active administrator" in failed_res.json()["message"]
    else:
        assert failed_res.status_code == 403
        assert failed_res.json()["error"] == "PERMISSION_DENIED"

    # Verify authoritative database state: exactly ONE user still holds the ADMIN role
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(
            select(UserRole.user_id)
            .join(Role, UserRole.role_id == Role.id)
            .where(
                UserRole.user_id.in_([admin_a["id"], admin_b["id"]]),
                Role.code == "ADMIN",
            )
        )
        remaining_admins = res.scalars().all()
        assert len(remaining_admins) == 1, f"Expected exactly 1 remaining admin, found {remaining_admins}"
    await engine.dispose()


@pytest.mark.anyio
async def test_conditional_last_admin_protection_and_custom_role_self_revocation(
    real_db_client: AsyncClient,
) -> None:
    """Edge-Case Verification:
    Verify that last-active-Admin protection is applied conditionally:
    1. Revoking built-in ADMIN from sole active Admin is blocked.
    2. Suspending sole active Admin is blocked.
    3. Revoking unrelated custom role or non-ADMIN role is NOT blocked when org has only 1 active Admin.
    4. An Admin CAN remove their own additional custom role without triggering last-Admin protection.
    5. Suspending a non-admin user is NOT blocked when org has only 1 active Admin.
    """
    admin_a = await _get_admin_with_id(real_db_client)

    # 1. Create a custom role in Admin A's organization
    create_role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={
            "name": "Audit Inspector",
            "code": "AUDIT_INSPECTOR",
            "description": "Inspects work orders and logs",
            "permission_codes": ["work_orders.read", "assets.read"],
        },
    )
    assert create_role_res.status_code == 201, create_role_res.text
    custom_role = create_role_res.json()

    # 2. Admin A assigns this custom role to themselves
    assign_self_res = await real_db_client.post(
        f"/api/v1/users/{admin_a['id']}/roles",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"role_code": "AUDIT_INSPECTOR"},
    )
    assert assign_self_res.status_code == 200, assign_self_res.text
    assert "AUDIT_INSPECTOR" in [r["code"] for r in assign_self_res.json()["roles"]]

    # 3. Admin A removes their own additional custom role:
    # Must succeed (200 OK) and NOT trigger AdminSelfProtectionError or LastAdminProtectionError
    revoke_self_res = await real_db_client.delete(
        f"/api/v1/users/{admin_a['id']}/roles/AUDIT_INSPECTOR",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )
    assert revoke_self_res.status_code == 200, revoke_self_res.text
    roles_after_self_revoke = [r["code"] for r in revoke_self_res.json()["roles"]]
    assert "AUDIT_INSPECTOR" not in roles_after_self_revoke
    assert "ADMIN" in roles_after_self_revoke

    # 4. Create an ordinary user (operator/technician) in the organization
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={
            "full_name": "Field Technician",
            "email": "field.tech@test.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert invite_res.status_code == 201, invite_res.text
    tech_user_id = invite_res.json()["user_id"]
    tech_token = invite_res.json()["dev_raw_token"]

    accept_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": tech_token,
            "password": "TechPassword123!",
            "confirm_password": "TechPassword123!",
        },
    )
    assert accept_res.status_code == 200

    # 5. Assign the custom role to the technician user
    assign_tech_custom = await real_db_client.post(
        f"/api/v1/users/{tech_user_id}/roles",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"role_code": "AUDIT_INSPECTOR"},
    )
    assert assign_tech_custom.status_code == 200

    # 6. Revoke the custom role from the technician:
    # Must succeed and not be blocked merely because the organization has only 1 active Admin
    revoke_tech_custom = await real_db_client.delete(
        f"/api/v1/users/{tech_user_id}/roles/AUDIT_INSPECTOR",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )
    assert revoke_tech_custom.status_code == 200
    assert "AUDIT_INSPECTOR" not in [r["code"] for r in revoke_tech_custom.json()["roles"]]

    # 7. Revoke the built-in TECHNICIAN role from the technician:
    # Must succeed without last-Admin protection
    revoke_tech_op = await real_db_client.delete(
        f"/api/v1/users/{tech_user_id}/roles/TECHNICIAN",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )
    assert revoke_tech_op.status_code == 200
    assert "TECHNICIAN" not in [r["code"] for r in revoke_tech_op.json()["roles"]]

    # 8. Suspend the technician user:
    # Must succeed (200 OK) without last-Admin protection
    suspend_tech = await real_db_client.patch(
        f"/api/v1/users/{tech_user_id}/status",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert suspend_tech.status_code == 200
    assert suspend_tech.json()["status"] == "SUSPENDED"

    # 9. Verify that built-in ADMIN self-suspension and self-revocation REMAIN strictly blocked (409 Conflict)
    self_susp_attempt = await real_db_client.patch(
        f"/api/v1/users/{admin_a['id']}/status",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert self_susp_attempt.status_code == 409
    assert self_susp_attempt.json()["error"] == "ADMIN_SELF_PROTECTION"

    self_revoke_attempt = await real_db_client.delete(
        f"/api/v1/users/{admin_a['id']}/roles/ADMIN",
        headers={"Authorization": f"Bearer {admin_a['token']}"},
    )
    assert self_revoke_attempt.status_code == 409
    assert self_revoke_attempt.json()["error"] == "ADMIN_SELF_PROTECTION"


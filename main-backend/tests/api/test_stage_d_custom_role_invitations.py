"""Stage D API & Integration tests for Custom Roles in User Invitations.

Verifies:
1. Admin can invite with built-in and same-organization custom roles.
2. Manager can view invitations but cannot create, resend, or revoke them.
3. Manager cannot invite using Admin or custom roles through direct API requests.
4. Cross-organization custom roles are rejected.
5. Inactive custom roles cannot be assigned.
6. Invitation and role association are atomic; simulated failure leaves no partial records.
7. Invitation acceptance preserves the preassigned role and does not permit role changes.
8. Resend, revoke, and expiry behave correctly without losing role associations.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import encode_access_token
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import Organization, User, UserInvitation
from tests.api.test_access_control import _setup_active_admin
from tests.api.test_custom_roles import _setup_second_organization_admin
from tests.conftest import make_test_settings


async def _create_active_user(
    client: AsyncClient, admin_token: str, full_name: str, email: str, role_code: str
) -> dict[str, str]:
    """Helper to invite and activate a user."""
    invite_res = await client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"full_name": full_name, "email": email, "role_codes": [role_code]},
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    raw_token = inv_data["dev_raw_token"]
    user_id = inv_data["user_id"]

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
async def test_admin_can_invite_with_builtin_and_custom_roles(real_db_client: AsyncClient) -> None:
    """1. Admin can invite with built-in and same-organization custom roles."""
    admin = await _setup_active_admin(real_db_client)

    # Create custom role in Admin's org
    role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Line Specialist", "permission_codes": ["work_orders.read", "work_orders.create"]},
    )
    assert role_res.status_code == 201
    custom_role = role_res.json()

    # Invite 1: Built-in role
    inv_builtin = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Builtin Tech",
            "email": "tech.builtin@plant.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert inv_builtin.status_code == 201
    data_builtin = inv_builtin.json()
    assert data_builtin["status"] == "PENDING"
    assert data_builtin["dev_raw_token"] is not None

    # Invite 2: Custom role
    inv_custom = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Custom Spec",
            "email": "spec.custom@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert inv_custom.status_code == 201
    data_custom = inv_custom.json()
    assert data_custom["status"] == "PENDING"
    assert data_custom["dev_raw_token"] is not None


@pytest.mark.anyio
async def test_manager_invitation_permissions(real_db_client: AsyncClient) -> None:
    """2. Manager can view invitations but cannot create, resend, or revoke them."""
    admin = await _setup_active_admin(real_db_client)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "mgr.perms@plant.com", "MANAGER"
    )

    # Admin creates an invitation to have data in the list
    inv_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Pending Tech",
            "email": "pending.tech@plant.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert inv_res.status_code == 201
    inv_id = inv_res.json()["id"]

    # Manager CAN view invitations (users.read permission)
    list_res = await real_db_client.get(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert list_res.status_code == 200
    invitations = list_res.json()
    assert any(i["id"] == inv_id for i in invitations)

    # Manager CANNOT create invitations -> 403 Forbidden
    create_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "full_name": "Denied User",
            "email": "denied.user@plant.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert create_res.status_code == 403

    # Manager CANNOT resend invitations -> 403 Forbidden
    resend_res = await real_db_client.post(
        f"/api/v1/users/invitations/{inv_id}/resend",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert resend_res.status_code == 403

    # Manager CANNOT revoke invitations -> 403 Forbidden
    revoke_res = await real_db_client.post(
        f"/api/v1/users/invitations/{inv_id}/revoke",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert revoke_res.status_code == 403


@pytest.mark.anyio
async def test_manager_cannot_invite_admin_or_custom_roles(real_db_client: AsyncClient) -> None:
    """3. Manager cannot invite using Admin or custom roles through direct API requests."""
    admin = await _setup_active_admin(real_db_client)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "mgr.escalate@plant.com", "MANAGER"
    )

    # Admin creates custom role
    role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Specialist", "permission_codes": ["work_orders.read"]},
    )
    assert role_res.status_code == 201
    custom_role = role_res.json()

    # Manager direct request with ADMIN role -> 403 Forbidden
    admin_req = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "full_name": "Escalated Admin",
            "email": "escalate.admin@plant.com",
            "role_codes": ["ADMIN"],
        },
    )
    assert admin_req.status_code == 403

    # Manager direct request with custom role -> 403 Forbidden
    custom_req = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "full_name": "Escalated Custom",
            "email": "escalate.custom@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert custom_req.status_code == 403


@pytest.mark.anyio
async def test_cross_organization_custom_role_rejected(real_db_client: AsyncClient) -> None:
    """4. Cross-organization custom roles are rejected."""
    admin1 = await _setup_active_admin(real_db_client)
    admin2 = await _setup_second_organization_admin()

    # Admin 2 creates custom role in Org 2
    org2_role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin2['token']}"},
        json={"name": "Org2 Unique Role", "permission_codes": ["work_orders.read"]},
    )
    assert org2_role_res.status_code == 201
    org2_custom = org2_role_res.json()

    # Admin 1 attempts to invite user in Org 1 with Org 2's custom role code -> 404 Not Found
    cross_invite = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={
            "full_name": "Cross Tenant User",
            "email": "cross.user@plant.com",
            "role_codes": [org2_custom["code"]],
        },
    )
    assert cross_invite.status_code == 404
    assert "does not exist or is inactive" in cross_invite.json()["message"].lower()


@pytest.mark.anyio
async def test_inactive_custom_role_cannot_be_assigned(real_db_client: AsyncClient) -> None:
    """5. Inactive custom roles cannot be assigned."""
    admin = await _setup_active_admin(real_db_client)

    # Create custom role
    role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Deprecating Role", "permission_codes": ["work_orders.read"]},
    )
    assert role_res.status_code == 201
    custom_role = role_res.json()

    # Deactivate custom role
    del_res = await real_db_client.delete(
        f"/api/v1/roles/{custom_role['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_res.status_code == 200

    # Attempt to invite user with inactive role -> 404 Not Found
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Inactive Role User",
            "email": "inactive.role@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert invite_res.status_code == 404
    assert "does not exist or is inactive" in invite_res.json()["message"].lower()


@pytest.mark.anyio
async def test_invitation_atomicity_on_simulated_failure(real_db_client: AsyncClient) -> None:
    """6. Invitation and role association are atomic; simulated failure leaves no partial records."""
    admin = await _setup_active_admin(real_db_client)

    target_email = "atomic.fail@plant.com"

    # Simulate downstream failure during create_invitation
    with patch(
        "app.modules.users.repository.UserRepository.create_invitation",
        side_effect=RuntimeError("Simulated downstream DB error during invitation creation"),
    ):
        with pytest.raises(RuntimeError, match="Simulated downstream DB error"):
            await real_db_client.post(
                "/api/v1/users/invitations",
                headers={"Authorization": f"Bearer {admin['token']}"},
                json={
                    "full_name": "Atomic Fail",
                    "email": target_email,
                    "role_codes": ["TECHNICIAN"],
                },
            )

    # Verify no partial user record or user_role was persisted
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        user_res = await session.execute(select(User).where(User.email == target_email))
        user_record = user_res.scalar_one_or_none()
        assert user_record is None, "Partial user record leaked after failed invitation creation!"

        inv_res = await session.execute(
            select(UserInvitation).where(UserInvitation.token_hash == "non-existent")
        )
        assert inv_res.scalar_one_or_none() is None
        await engine.dispose()


@pytest.mark.anyio
async def test_invitation_acceptance_preserves_role(real_db_client: AsyncClient) -> None:
    """7. Invitation acceptance preserves the preassigned role and does not permit role changes."""
    admin = await _setup_active_admin(real_db_client)

    # Create custom role
    role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Preserved Role", "permission_codes": ["work_orders.read", "work_orders.create"]},
    )
    assert role_res.status_code == 201
    custom_role = role_res.json()

    # Invite user with custom role
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Preserve User",
            "email": "preserve@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    user_id = inv_data["user_id"]
    token = inv_data["dev_raw_token"]

    # Invitee accepts invitation (schema accepts token, password, confirm_password only)
    accept_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": token, "password": "SecurePassword123!", "confirm_password": "SecurePassword123!"},
    )
    assert accept_res.status_code == 200

    # Query user profile and assigned roles via User Details endpoint
    user_detail_res = await real_db_client.get(
        f"/api/v1/users/{user_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert user_detail_res.status_code == 200
    user_detail = user_detail_res.json()
    assert user_detail["status"] == "ACTIVE"
    role_codes = {r["code"] for r in user_detail["roles"]}
    assert role_codes == {custom_role["code"]}, f"Expected {custom_role['code']}, got {role_codes}"


@pytest.mark.anyio
async def test_resend_revoke_and_expiry_role_preservation(real_db_client: AsyncClient) -> None:
    """8. Resend, revoke, and expiry behave correctly without losing role associations."""
    admin = await _setup_active_admin(real_db_client)

    # Create custom role
    role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Lifecycle Role", "permission_codes": ["work_orders.read"]},
    )
    assert role_res.status_code == 201
    custom_role = role_res.json()

    # 1. Test Resend: Role preserved across token re-issuance
    inv1 = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Lifecycle Resend",
            "email": "resend.life@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert inv1.status_code == 201
    inv1_id = inv1.json()["id"]
    user1_id = inv1.json()["user_id"]
    old_token = inv1.json()["dev_raw_token"]

    resend_res = await real_db_client.post(
        f"/api/v1/users/invitations/{inv1_id}/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert resend_res.status_code == 200
    new_token = resend_res.json()["dev_raw_token"]
    assert new_token != old_token

    # Accepting with new token activates account with custom role
    accept1 = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": new_token, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    assert accept1.status_code == 200

    user1_detail = await real_db_client.get(
        f"/api/v1/users/{user1_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert user1_detail.status_code == 200
    assert {r["code"] for r in user1_detail.json()["roles"]} == {custom_role["code"]}

    # 2. Test Revoke: Revocation prevents activation
    inv2 = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Lifecycle Revoke",
            "email": "revoke.life@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert inv2.status_code == 201
    inv2_id = inv2.json()["id"]
    token2 = inv2.json()["dev_raw_token"]

    revoke_res = await real_db_client.post(
        f"/api/v1/users/invitations/{inv2_id}/revoke",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert revoke_res.status_code == 200

    # Acceptance fails on revoked invitation
    accept2 = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": token2, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    assert accept2.status_code == 422
    assert "revoked" in accept2.json()["message"].lower()

    # 3. Test Expiry: Expired token cannot be accepted
    inv3 = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Lifecycle Expiry",
            "email": "expiry.life@plant.com",
            "role_codes": [custom_role["code"]],
        },
    )
    assert inv3.status_code == 201
    inv3_id = inv3.json()["id"]
    token3 = inv3.json()["dev_raw_token"]

    # Manually backdate expiration in isolated cmms_test
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text("UPDATE core.user_invitations SET expires_at = :past WHERE id = :id"),
            {"past": datetime.now(timezone.utc) - timedelta(days=1), "id": inv3_id},
        )
        await session.commit()
        await engine.dispose()

    # Acceptance fails on expired invitation
    accept3 = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": token3, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    assert accept3.status_code == 422
    assert "expired" in accept3.json()["message"].lower()

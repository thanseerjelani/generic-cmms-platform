"""Integration and contract tests for Stage A: Custom RBAC Backend Foundation.

Covers:
- Organization isolation of roles (catalogue, creation, unique constraints).
- Permission validation (scratch mode, unknown/restricted rejection, empty set).
- Template snapshot copying (from built-in templates, excluded permissions tracking, immutability).
- Custom role lifecycle (updates, immutable system roles, assignment-guarded deactivation).
- Assignment authorization (Admin authority, Manager restriction, cross-org boundary protection).
- Audit trail verification.
"""

from __future__ import annotations

from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import encode_access_token
from app.modules.access_control.models import Permission, Role, RolePermission, UserRole
from app.modules.identity.models import AuditLog, Organization, User
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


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


async def _setup_second_organization_admin() -> dict[str, str]:
    """Helper: provision a completely separate organization and active Admin in the database."""
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        org2 = Organization(
            name="Second Industrial Corp",
            industry="Chemicals",
            country_code="US",
            organization_type="Company",
            timezone="America/New_York",
            currency_code="USD",
        )
        session.add(org2)
        await session.flush()

        admin2 = User(
            full_name="Admin Two",
            email="admin2@secondorg.com",
            normalized_email="admin2@secondorg.com",
            status="ACTIVE",
            organization_id=org2.id,
        )
        session.add(admin2)
        await session.flush()

        admin_role_res = await session.execute(select(Role).where(Role.code == "ADMIN"))
        admin_role = admin_role_res.scalar_one()

        user_role = UserRole(user_id=admin2.id, role_id=admin_role.id)
        session.add(user_role)
        await session.commit()

        token2 = encode_access_token(admin2.id, settings)
        await engine.dispose()
        return {
            "token": token2,
            "org_id": str(org2.id),
            "user_id": str(admin2.id),
            "email": "admin2@secondorg.com",
        }


@pytest.mark.anyio
async def test_organization_isolation_and_catalogue(real_db_client: AsyncClient) -> None:
    """Admin sees system roles and own org custom roles, never another org's custom roles.

    Two organizations can create custom roles with identical names and codes without collision.
    """
    admin1 = await _setup_active_admin(real_db_client)
    admin2 = await _setup_second_organization_admin()

    # 1. Admin 1 creates custom role in Org 1
    create_payload = {
        "name": "Reliability Specialist",
        "code": "RELIABILITY_SPECIALIST",
        "description": "Focuses on predictive maintenance and reliability metrics.",
        "permission_codes": ["work_orders.read", "assets.read"],
    }
    res1 = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json=create_payload,
    )
    assert res1.status_code == 201
    role1 = res1.json()
    assert role1["code"] == "RELIABILITY_SPECIALIST"
    assert role1["is_system"] is False
    assert role1["is_assignable"] is True
    assert role1["permission_codes"] == ["work_orders.read", "assets.read"]
    assert role1["excluded_permissions"] == []

    # 2. Admin 1 catalogue contains 4 built-in + 1 custom = 5 roles
    cat1_res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
    )
    assert cat1_res.status_code == 200
    roles1 = cat1_res.json()
    role_codes1 = {r["code"] for r in roles1}
    assert "RELIABILITY_SPECIALIST" in role_codes1
    assert "ADMIN" in role_codes1

    # 3. Admin 2 catalogue contains ONLY the 4 built-in roles; Org 1 custom role is NOT visible
    cat2_res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin2['token']}"},
    )
    assert cat2_res.status_code == 200
    roles2 = cat2_res.json()
    role_codes2 = {r["code"] for r in roles2}
    assert "RELIABILITY_SPECIALIST" not in role_codes2
    assert role_codes2 == {"ADMIN", "MANAGER", "SUPERVISOR", "TECHNICIAN"}

    # 4. Admin 2 cannot fetch Org 1 custom role by ID -> 404
    foreign_get = await real_db_client.get(
        f"/api/v1/roles/{role1['id']}",
        headers={"Authorization": f"Bearer {admin2['token']}"},
    )
    assert foreign_get.status_code == 404

    # 5. Admin 2 CAN create custom role with the exact same name and code in Org 2
    res2 = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin2['token']}"},
        json=create_payload,
    )
    assert res2.status_code == 201
    role2 = res2.json()
    assert role2["id"] != role1["id"]
    assert role2["code"] == "RELIABILITY_SPECIALIST"

    # 6. Admin 1 cannot create duplicate role code or name in Org 1 -> 409 Conflict
    dup_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={
            "name": "Reliability Specialist",  # Duplicate name
            "permission_codes": ["work_orders.read"],
        },
    )
    assert dup_res.status_code == 409
    assert "already exists" in dup_res.json()["message"].lower()

    dup_code_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={
            "name": "Different Name",
            "code": "RELIABILITY_SPECIALIST",  # Duplicate code
            "permission_codes": ["work_orders.read"],
        },
    )
    assert dup_code_res.status_code == 409


@pytest.mark.anyio
async def test_permission_validation_scratch_mode(real_db_client: AsyncClient) -> None:
    """Validate permission rules when creating roles from scratch."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Unknown permission code is rejected -> 422
    unknown_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Test Role Unknown",
            "permission_codes": ["work_orders.read", "nonexistent.permission.code"],
        },
    )
    assert unknown_res.status_code == 422
    assert "unknown permission" in unknown_res.json()["message"].lower()

    # 2. Restricted permission (assignable_to_custom_roles=False) is rejected -> 422
    restricted_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Test Role Restricted",
            "permission_codes": ["work_orders.read", "rbac.roles.manage"],
        },
    )
    assert restricted_res.status_code == 422
    assert "restricted" in restricted_res.json()["message"].lower()

    # Also test another restricted permission: organization.settings.manage
    restricted_res2 = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Test Role Settings",
            "permission_codes": ["organization.settings.manage"],
        },
    )
    assert restricted_res2.status_code == 422
    assert "restricted" in restricted_res2.json()["message"].lower()

    # 3. Empty permission set is allowed according to explicit policy -> 201
    empty_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Zero Permission Role",
            "permission_codes": [],
        },
    )
    assert empty_res.status_code == 201
    assert empty_res.json()["permission_codes"] == []

    # 4. Caller without rbac.roles.manage (e.g. Manager) is denied -> 403
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Plant Manager", "mgr.perm@test.com", "MANAGER"
    )
    mgr_create_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={
            "name": "Manager Custom Role",
            "permission_codes": ["work_orders.read"],
        },
    )
    assert mgr_create_res.status_code == 403


@pytest.mark.anyio
async def test_template_snapshot_copy_behavior(real_db_client: AsyncClient) -> None:
    """Creating from built-in template uses snapshot copying and excludes restricted permissions."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Create custom role from SUPERVISOR template
    template_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Maintenance Engineer",
            "template_role_code": "SUPERVISOR",
        },
    )
    assert template_res.status_code == 201
    custom_role = template_res.json()
    assert custom_role["code"] == "MAINTENANCE_ENGINEER"
    assert custom_role["is_system"] is False

    # Verify that the grants copied match supervisor's eligible permissions
    # In CMMS, supervisor has work_orders.*, teams.read, etc. All eligible!
    assert "work_orders.read" in custom_role["permission_codes"]

    # 2. Create custom role from ADMIN template snapshot
    # Built-in ADMIN has restricted permissions (e.g. rbac.roles.manage, organization.profile.manage, etc.)
    # All restricted permissions MUST be excluded and explicitly listed in excluded_permissions!
    admin_template_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Assistant Administrator",
            "template_role_code": "ADMIN",
        },
    )
    assert admin_template_res.status_code == 201
    admin_custom = admin_template_res.json()
    assert "rbac.roles.manage" not in admin_custom["permission_codes"]
    assert "rbac.roles.manage" in admin_custom["excluded_permissions"]
    assert "users.deactivate" in admin_custom["excluded_permissions"]

    # 3. Verify snapshot copying: modifying custom role does not affect source template
    patch_res = await real_db_client.patch(
        f"/api/v1/roles/{custom_role['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"permission_codes": ["work_orders.read"]},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["permission_codes"] == ["work_orders.read"]

    # Check built-in Supervisor role permissions in database
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        sup_stmt = (
            select(Permission.code)
            .join(RolePermission, Permission.id == RolePermission.permission_id)
            .join(Role, RolePermission.role_id == Role.id)
            .where(Role.code == "SUPERVISOR")
        )
        sup_perms = (await session.execute(sup_stmt)).scalars().all()
        # Supervisor still has all its permissions intact
        assert len(sup_perms) > 1
        assert "work_orders.create" in sup_perms
    await engine.dispose()


@pytest.mark.anyio
async def test_role_lifecycle_and_assignment_guards(real_db_client: AsyncClient) -> None:
    """Custom roles can be updated, system roles cannot; deactivation blocked if assigned."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Create custom role
    create_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Calibration Tech",
            "description": "Initial description",
            "permission_codes": ["assets.read"],
        },
    )
    assert create_res.status_code == 201
    role_data = create_res.json()
    role_id = role_data["id"]

    # 2. Update custom role
    update_res = await real_db_client.patch(
        f"/api/v1/roles/{role_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Senior Calibration Tech",
            "description": "Updated description",
            "permission_codes": ["assets.read", "work_orders.read"],
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["name"] == "Senior Calibration Tech"
    assert updated["description"] == "Updated description"
    assert set(updated["permission_codes"]) == {"assets.read", "work_orders.read"}

    # 3. System roles cannot be updated -> 409
    cat_res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    system_role = next(r for r in cat_res.json() if r["code"] == "ADMIN")
    sys_patch = await real_db_client.patch(
        f"/api/v1/roles/{system_role['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Hacked Admin"},
    )
    assert sys_patch.status_code == 409
    assert "system roles cannot be modified" in sys_patch.json()["message"].lower()

    # 4. System roles cannot be deactivated -> 409
    sys_delete = await real_db_client.delete(
        f"/api/v1/roles/{system_role['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert sys_delete.status_code == 409
    assert "system roles cannot be deactivated" in sys_delete.json()["message"].lower()

    # 5. Provision a user and assign the custom role
    user1 = await _create_active_user(
        real_db_client, admin["token"], "Cal Tech User", "cal.tech@test.com", "TECHNICIAN"
    )
    assign_res = await real_db_client.post(
        f"/api/v1/users/{user1['id']}/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"role_code": updated["code"]},
    )
    assert assign_res.status_code == 200
    assigned_roles = {r["code"] for r in assign_res.json()["roles"]}
    assert updated["code"] in assigned_roles

    # 6. Attempting to deactivate custom role while assigned -> 409 Conflict
    deactivate_blocked = await real_db_client.delete(
        f"/api/v1/roles/{role_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deactivate_blocked.status_code == 409
    assert "assigned to" in deactivate_blocked.json()["message"].lower()

    # 7. Also test with pending invitation: invite user with this role
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Pending User",
            "email": "pending.invite@test.com",
            "role_codes": [updated["code"]],
        },
    )
    assert invite_res.status_code == 201

    # Deactivation must remain blocked because of the pending invite assignment
    deactivate_blocked_invite = await real_db_client.delete(
        f"/api/v1/roles/{role_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deactivate_blocked_invite.status_code == 409

    # Clean up: revoke pending invite's user and active user assignment
    pending_user_id = invite_res.json()["user_id"]
    await real_db_client.delete(
        f"/api/v1/users/{pending_user_id}/roles/{updated['code']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )

    # Revoke assignment from active user
    revoke_res = await real_db_client.delete(
        f"/api/v1/users/{user1['id']}/roles/{updated['code']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert revoke_res.status_code == 200

    # 8. Deactivate custom role successfully
    deactivate_res = await real_db_client.delete(
        f"/api/v1/roles/{role_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert deactivate_res.status_code == 200

    # 9. Inactive custom role cannot be assigned -> 404 / inactive
    reassign_res = await real_db_client.post(
        f"/api/v1/users/{user1['id']}/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"role_code": updated["code"]},
    )
    assert reassign_res.status_code == 404


@pytest.mark.anyio
async def test_role_assignment_authorization_boundaries(real_db_client: AsyncClient) -> None:
    """Enforce assignment boundaries: Admin can assign custom roles, Manager cannot; cross-org blocked."""
    admin1 = await _setup_active_admin(real_db_client)
    admin2 = await _setup_second_organization_admin()

    # Admin 1 creates custom role
    custom_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={
            "name": "Line Inspector",
            "permission_codes": ["work_orders.read"],
        },
    )
    assert custom_res.status_code == 201
    custom_role = custom_res.json()

    # Create Manager and Tech in Org 1
    mgr = await _create_active_user(
        real_db_client, admin1["token"], "Plant Manager", "mgr.assign@test.com", "MANAGER"
    )
    tech = await _create_active_user(
        real_db_client, admin1["token"], "Plant Tech", "tech.assign@test.com", "TECHNICIAN"
    )

    # 1. Manager attempts to assign custom role to Tech -> 403 Forbidden
    mgr_assign = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"role_code": custom_role["code"]},
    )
    assert mgr_assign.status_code == 403

    # 2. Tech attempts to assign custom role -> 403 Forbidden
    tech_assign = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"role_code": custom_role["code"]},
    )
    assert tech_assign.status_code == 403

    # 3. Admin 1 assigns custom role to Tech -> 200 OK
    admin_assign = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"role_code": custom_role["code"]},
    )
    assert admin_assign.status_code == 200

    # 4. Cross-org target user: Admin 1 attempts to assign role to User in Org 2 -> 404
    cross_user_assign = await real_db_client.post(
        f"/api/v1/users/{admin2['user_id']}/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"role_code": "TECHNICIAN"},
    )
    assert cross_user_assign.status_code == 404

    # 5. Cross-org role: Admin 2 creates custom role in Org 2
    org2_custom_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin2['token']}"},
        json={
            "name": "Org2 Specialist",
            "permission_codes": ["work_orders.read"],
        },
    )
    assert org2_custom_res.status_code == 201
    org2_role = org2_custom_res.json()

    # Admin 1 attempts to assign Org 2 custom role to Tech in Org 1 -> 404
    cross_role_assign = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/roles",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"role_code": org2_role["code"]},
    )
    assert cross_role_assign.status_code == 404

    # 6. Manager attempts to revoke custom role -> 403 Forbidden
    mgr_revoke = await real_db_client.delete(
        f"/api/v1/users/{tech['id']}/roles/{custom_role['code']}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_revoke.status_code == 403

    # 7. Admin 1 revokes custom role -> 200 OK
    admin_revoke = await real_db_client.delete(
        f"/api/v1/users/{tech['id']}/roles/{custom_role['code']}",
        headers={"Authorization": f"Bearer {admin1['token']}"},
    )
    assert admin_revoke.status_code == 200


@pytest.mark.anyio
async def test_audit_logs_recorded_for_custom_roles(real_db_client: AsyncClient) -> None:
    """Verify that expected audit logs are written for all custom role lifecycle operations."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Create from scratch
    scratch_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Audit Role",
            "permission_codes": ["work_orders.read"],
        },
    )
    assert scratch_res.status_code == 201
    role_id = scratch_res.json()["id"]

    # 2. Create from template
    template_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Audit Template Role",
            "template_role_code": "SUPERVISOR",
        },
    )
    assert template_res.status_code == 201

    # 3. Update role
    await real_db_client.patch(
        f"/api/v1/roles/{role_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Audit Role Updated",
            "permission_codes": ["work_orders.read", "assets.read"],
        },
    )

    # 4. Deactivate role
    await real_db_client.delete(
        f"/api/v1/roles/{role_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )

    # Verify audit logs in database
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        logs_stmt = select(AuditLog.event_code).order_by(AuditLog.occurred_at)
        events = set((await session.execute(logs_stmt)).scalars().all())

        assert "ROLE_CREATED" in events
        assert "ROLE_CREATED_FROM_TEMPLATE" in events
        assert "ROLE_UPDATED" in events
        assert "ROLE_PERMISSIONS_CHANGED" in events
        assert "ROLE_DEACTIVATED" in events
    await engine.dispose()

"""Integration tests for Access Control and RBAC endpoints."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.exceptions import AdminSelfProtectionError, LastAdminProtectionError
from app.core.security import encode_access_token
from app.modules.access_control.models import Role, UserRole
from app.modules.access_control.service import AccessControlService
from app.modules.identity.models import User
from tests.conftest import make_test_settings


async def _setup_active_admin(client: AsyncClient) -> dict[str, str]:
    """Helper: bootstrap system and login as Admin."""
    creds = {
        "full_name": "Admin User",
        "email": "admin@access-test.com",
        "password": "AdminPassword123!",
        "confirm_password": "AdminPassword123!",
    }
    reg = await client.post("/api/v1/setup/register-admin", json=creds)
    assert reg.status_code == 201
    setup_token = reg.json()["setup_token"]

    org_payload = {
        "name": "Access Control Facility",
        "industry": "Manufacturing",
        "country_code": "IN",
        "organization_type": "Company",
        "timezone": "Asia/Kolkata",
        "currency_code": "INR",
    }
    await client.post(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {setup_token}"},
        json=org_payload,
    )

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert login_res.status_code == 200
    access_token = login_res.json()["access_token"]
    return {"token": access_token, "email": creds["email"]}


async def _create_operator_user() -> tuple[User, str]:
    """Helper: create an active Technician user in DB and return (User, token)."""
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Get organization
        res = await session.execute(select(User).where(User.email == "admin@access-test.com"))
        admin = res.scalar_one()

        operator = User(
            full_name="Operator Sam",
            email="operator@access-test.com",
            normalized_email="operator@access-test.com",
            status="ACTIVE",
            organization_id=admin.organization_id,
        )
        session.add(operator)
        await session.flush()

        role_res = await session.execute(select(Role).where(Role.code == "TECHNICIAN"))
        op_role = role_res.scalar_one()

        user_role = UserRole(user_id=operator.id, role_id=op_role.id)
        session.add(user_role)
        await session.commit()

        token = encode_access_token(operator.id, settings)
        await engine.dispose()
        return operator, token


@pytest.mark.anyio
async def test_get_roles(real_db_client: AsyncClient) -> None:
    # Unauthenticated
    unauth = await real_db_client.get("/api/v1/roles")
    assert unauth.status_code == 401

    admin = await _setup_active_admin(real_db_client)
    res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 200
    roles = res.json()
    role_codes = {r["code"] for r in roles}
    assert role_codes == {"ADMIN", "MANAGER", "SUPERVISOR", "TECHNICIAN"}
    # Verify Technician display name
    tech_role = [r for r in roles if r["code"] == "TECHNICIAN"][0]
    assert tech_role["name"] == "Technician"
    assert "OPERATOR_TECHNICIAN" not in role_codes
    # Admin with rbac.roles.manage can assign all roles
    assert all(r["is_assignable"] is True for r in roles)

    admin_assignable = await real_db_client.get(
        "/api/v1/roles?assignable_only=true",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_assignable.status_code == 200
    assert len(admin_assignable.json()) == 4

    # Operator/Technician cannot assign any role
    _, op_token = await _create_operator_user()
    op_res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert op_res.status_code == 200
    op_roles = op_res.json()
    assert len(op_roles) == 4
    assert all(r["is_assignable"] is False for r in op_roles)

    op_assignable = await real_db_client.get(
        "/api/v1/roles?assignable_only=true",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert op_assignable.status_code == 200
    assert op_assignable.json() == []


@pytest.mark.anyio
async def test_get_permissions_authorization(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    # Admin holds rbac.permissions.read -> 200
    admin_res = await real_db_client.get(
        "/api/v1/permissions",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert admin_res.status_code == 200
    perms = admin_res.json()
    assert len(perms) >= 24
    perm_codes = {p["code"] for p in perms}
    assert "organization.profile.read" in perm_codes
    assert "work_orders.create" in perm_codes
    assert "pm.schedules.manage" in perm_codes

    # Operator does not hold rbac.permissions.read -> 403 Forbidden
    _, op_token = await _create_operator_user()
    op_res = await real_db_client.get(
        "/api/v1/permissions",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert op_res.status_code == 403
    assert op_res.json()["error"] == "PERMISSION_DENIED"


@pytest.mark.anyio
async def test_organization_profile_authorization(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    _, op_token = await _create_operator_user()

    # Admin reads organization profile
    read_res = await real_db_client.get(
        "/api/v1/organization",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert read_res.status_code == 200
    assert read_res.json()["name"] == "Access Control Facility"

    # Admin updates organization profile
    patch_res = await real_db_client.patch(
        "/api/v1/organization",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Renamed Facility Corp"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["name"] == "Renamed Facility Corp"

    # Operator lacks organization.profile.manage -> 403 Forbidden
    op_patch = await real_db_client.patch(
        "/api/v1/organization",
        headers={"Authorization": f"Bearer {op_token}"},
        json={"name": "Hacked Name"},
    )
    assert op_patch.status_code == 403


@pytest.mark.anyio
async def test_organization_settings_authorization(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    _, op_token = await _create_operator_user()

    # Admin reads settings
    settings_res = await real_db_client.get(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert settings_res.status_code == 200

    # Admin updates settings
    patch_settings = await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"require_work_order_approval": True, "working_days": [1, 2, 3, 4, 5, 6]},
    )
    assert patch_settings.status_code == 200
    assert patch_settings.json()["require_work_order_approval"] is True
    assert patch_settings.json()["working_days"] == [1, 2, 3, 4, 5, 6]

    # Operator lacks organization.settings.manage -> 403 Forbidden
    op_settings = await real_db_client.get(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert op_settings.status_code == 403


@pytest.mark.anyio
async def test_last_admin_protection(real_db_client: AsyncClient) -> None:
    admin_dict = await _setup_active_admin(real_db_client)

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        res = await session.execute(select(User).where(User.email == admin_dict["email"]))
        admin_user = res.scalar_one()

        service = AccessControlService(session)

        # Attempting to revoke the admin's own ADMIN role must raise AdminSelfProtectionError
        with pytest.raises(AdminSelfProtectionError, match="cannot remove your own built-in ADMIN role"):
            await service.revoke_role_from_user(
                actor=admin_user,
                target_user_id=admin_user.id,
                role_code="ADMIN",
            )

    await engine.dispose()

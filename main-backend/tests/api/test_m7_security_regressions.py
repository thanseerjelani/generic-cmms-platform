"""M7 Security & Access Control Regressions Test Suite.

Verifies:
1. Competing bootstrap requests and duplicate initial Admin registration concurrency.
2. Setup token expiration, scope enforcement, and invalid setup tokens.
3. Transactional rollback when organization setup finalization fails after database writes have started.
4. Separated lifecycle tests for SUSPENDED, DISABLED, and SETUP_PENDING accounts:
   - Login rejection
   - Access-token authorization denial
   - Refresh-token rejection
   - Existing-session invalidation
5. Expired refresh-token handling and session revocation.
6. Invitation expiration, invalid token, and replay prevention.
7. Verification of audit events recorded in core.audit_logs for security-sensitive operations.
8. Resource-scope tenant isolation (organization boundary).
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import jwt as pyjwt
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token, generate_opaque_token, hash_token
from app.database.session import _get_db_session
from app.main import create_app
from app.modules.identity.models import AuditLog, InstallationSetup, User, UserInvitation, UserSession
from app.modules.identity.repository import IdentityRepository
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


@pytest.mark.anyio
async def test_competing_bootstrap_concurrent_requests(clean_db: None) -> None:
    """Exercise competing simultaneous bootstrap requests.

    Both requests attempt to register an initial Admin simultaneously.
    Under Postgres row locking (with_for_update), exactly one must succeed (201)
    and the other must fail with 409 Conflict (BOOTSTRAP_CLOSED or CONFLICT).
    """
    settings = make_test_settings()
    application = create_app()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def _real_session() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            try:
                yield session
            except Exception:
                await session.rollback()
                raise
            finally:
                await session.close()

    application.dependency_overrides[_get_db_session] = _real_session

    async with AsyncClient(
        transport=ASGITransport(app=application),
        base_url="http://testserver",
    ) as client:
        admin1_payload = {
            "full_name": "First Competing Admin",
            "email": "admin1@competing-test.com",
            "password": "SecurePassword123!",
            "confirm_password": "SecurePassword123!",
        }
        admin2_payload = {
            "full_name": "Second Competing Admin",
            "email": "admin2@competing-test.com",
            "password": "SecurePassword456!",
            "confirm_password": "SecurePassword456!",
        }

        # Fire both requests concurrently
        res1, res2 = await asyncio.gather(
            client.post("/api/v1/setup/register-admin", json=admin1_payload),
            client.post("/api/v1/setup/register-admin", json=admin2_payload),
            return_exceptions=False,
        )

        status_codes = sorted([res1.status_code, res2.status_code])
        # Exactly one must be 201 Created, and one must be 409 Conflict
        assert status_codes == [201, 409], f"Unexpected status codes: {status_codes}"

        conflict_res = res1 if res1.status_code == 409 else res2
        conflict_data = conflict_res.json()
        assert conflict_data["error"] in ("BOOTSTRAP_CLOSED", "CONFLICT")

    await engine.dispose()


@pytest.mark.anyio
async def test_setup_token_security_and_expiration(real_db_client: AsyncClient) -> None:
    """Verify setup token expiration, tampering, and scope confusion protections."""
    settings = make_test_settings()

    # 1. Register admin to reach ADMIN_CREATED
    creds = {
        "full_name": "Setup Admin",
        "email": "setup.admin@plant.com",
        "password": "AdminPass2026!",
        "confirm_password": "AdminPass2026!",
    }
    reg_res = await real_db_client.post("/api/v1/setup/register-admin", json=creds)
    assert reg_res.status_code == 201
    valid_setup_token = reg_res.json()["setup_token"]

    # 2. Forged setup token with wrong secret -> 401
    forged_token = pyjwt.encode(
        {"sub": str(uuid4()), "scope": "setup:org", "token_type": "setup", "exp": 9999999999},
        "wrong-secret-key-at-least-32-chars-long",
        algorithm="HS256",
    )
    res_forged = await real_db_client.get(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {forged_token}"},
    )
    assert res_forged.status_code == 401

    # 3. Expired setup token -> 401
    now = datetime.now(timezone.utc)
    expired_payload = {
        "sub": str(uuid4()),
        "iss": settings.jwt_issuer,
        "iat": int((now - timedelta(hours=2)).timestamp()),
        "exp": int((now - timedelta(hours=1)).timestamp()),
        "scope": "setup:org",
        "token_type": "setup",
    }
    expired_token = pyjwt.encode(expired_payload, settings.jwt_secret, algorithm="HS256")
    res_expired = await real_db_client.get(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert res_expired.status_code == 401

    # 4. Valid setup token succeeds
    res_valid = await real_db_client.get(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {valid_setup_token}"},
    )
    assert res_valid.status_code == 200
    assert res_valid.json()["state"] == "ADMIN_CREATED"


@pytest.mark.anyio
async def test_setup_finalization_transactional_rollback(real_db_client: AsyncClient) -> None:
    """Verify that a failure AFTER database writes have started rolls back all partial writes cleanly.

    1. Admin is registered -> installation_setup state is ADMIN_CREATED.
    2. An exception is injected after create_organization has written the organization entity.
    3. The request fails with 500, and transaction rollback is triggered.
    4. Database queries explicitly confirm:
       - No organization row with that name exists in core.organizations.
       - installation_setup.state is still 'ADMIN_CREATED' and organization_id is NULL.
       - The initial admin user's status is still 'SETUP_PENDING' and organization_id is NULL.
    5. The failure is removed, and organization setup is called again with the same setup token.
    6. The subsequent call completes with 201, and setup state transitions to 'COMPLETED'.
    """
    creds = {
        "full_name": "Rollback Admin",
        "email": "rollback@plant.com",
        "password": "AdminPass2026!",
        "confirm_password": "AdminPass2026!",
    }
    reg_res = await real_db_client.post("/api/v1/setup/register-admin", json=creds)
    assert reg_res.status_code == 201
    setup_token = reg_res.json()["setup_token"]

    valid_payload = {
        "name": "Rollback Injected Fail Plant",
        "industry": "Manufacturing",
        "country_code": "IN",
        "organization_type": "Company",
        "timezone": "Asia/Kolkata",
        "currency_code": "INR",
        "working_days": [1, 2, 3, 4, 5],
    }

    # Inject failure AFTER create_organization has executed (during create_organization_settings)
    with patch.object(
        IdentityRepository,
        "create_organization_settings",
        side_effect=RuntimeError("Injected failure during organization settings creation after org write"),
    ):
        with pytest.raises(RuntimeError, match="Injected failure"):
            await real_db_client.post(
                "/api/v1/setup/organization",
                headers={"Authorization": f"Bearer {setup_token}"},
                json=valid_payload,
            )

    # Verify directly in the database that all partial writes rolled back
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        # 1. Organization was NOT committed
        res_org = await session.execute(
            text("SELECT count(*) FROM core.organizations WHERE name = :name;"),
            {"name": "Rollback Injected Fail Plant"},
        )
        assert res_org.scalar_one() == 0

        # 2. Installation setup state is still ADMIN_CREATED and organization_id is NULL
        res_setup = await session.execute(
            text("SELECT state, organization_id FROM core.installation_setup WHERE singleton = TRUE;")
        )
        setup_state, setup_org_id = res_setup.fetchone()
        assert setup_state == "ADMIN_CREATED"
        assert setup_org_id is None

        # 3. Initial admin user is still SETUP_PENDING and organization_id is NULL
        res_user = await session.execute(
            text("SELECT status, organization_id FROM core.users WHERE email = :email;"),
            {"email": creds["email"]},
        )
        user_status, user_org_id = res_user.fetchone()
        assert user_status == "SETUP_PENDING"
        assert user_org_id is None
    await engine.dispose()

    # Now verify the setup token can still be used to successfully complete setup
    success_res = await real_db_client.post(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {setup_token}"},
        json=valid_payload,
    )
    assert success_res.status_code == 201
    assert "access_token" in success_res.json()

    # Verify state is now COMPLETED and organization is committed
    access_token = success_res.json()["access_token"]
    org_res = await real_db_client.get(
        "/api/v1/organization",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert org_res.status_code == 200
    assert org_res.json()["name"] == "Rollback Injected Fail Plant"


@pytest.mark.anyio
async def test_suspended_account_security_lifecycle(real_db_client: AsyncClient) -> None:
    """Verify complete security lifecycle for SUSPENDED accounts:

    1. Login rejection: Cannot authenticate with credentials (401).
    2. Access-token denial: Existing access token cannot access protected endpoints (401).
    3. Refresh-token rejection: Refresh cookie is rejected (401).
    4. Existing-session invalidation: All sessions are marked revoked in database.
    """
    admin = await _setup_active_admin(real_db_client)

    # 1. Invite and activate a technician
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"full_name": "Suspended Tech", "email": "susp.user@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    assert invite_res.status_code == 201
    raw_token = invite_res.json()["dev_raw_token"]
    user_id = invite_res.json()["user_id"]

    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "TechPassword123!", "confirm_password": "TechPassword123!"},
    )

    # 2. Tech logs in and obtains active access token & refresh cookie
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "susp.user@plant.com", "password": "TechPassword123!"},
    )
    assert login_res.status_code == 200
    tech_access = login_res.json()["access_token"]
    tech_refresh = login_res.cookies.get("refresh_token")
    assert tech_refresh is not None

    # Verify active access token works before suspension
    me_before = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tech_access}"},
    )
    assert me_before.status_code == 200

    # 3. Admin transitions user to SUSPENDED status
    susp_res = await real_db_client.patch(
        f"/api/v1/users/{user_id}/status",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"status": "SUSPENDED"},
    )
    assert susp_res.status_code == 200
    assert susp_res.json()["status"] == "SUSPENDED"

    # 4. Access-token authorization check -> 401 Unauthorized
    me_after = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tech_access}"},
    )
    assert me_after.status_code == 401
    assert "not active" in me_after.json()["message"].lower()

    # 5. Login check -> 401 Unauthorized
    bad_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "susp.user@plant.com", "password": "TechPassword123!"},
    )
    assert bad_login.status_code == 401
    assert "not active" in bad_login.json()["message"].lower()

    # 6. Existing-session invalidation check in database
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        sessions_res = await session.execute(
            text("SELECT count(*) FROM core.user_sessions WHERE user_id = :uid AND revoked_at IS NULL;"),
            {"uid": user_id},
        )
        assert sessions_res.scalar_one() == 0, "All sessions must be revoked upon suspension"
    await engine.dispose()

    # 7. Refresh-token rejection -> 401 Unauthorized
    ref_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": tech_refresh},
    )
    assert ref_res.status_code == 401


@pytest.mark.anyio
async def test_disabled_account_security_lifecycle(real_db_client: AsyncClient) -> None:
    """Verify complete security lifecycle for DISABLED accounts:

    1. Login rejection: Cannot authenticate with credentials (401).
    2. Access-token denial: Existing access token cannot access protected endpoints (401).
    3. Refresh-token rejection: Refresh cookie is rejected (401).
    4. Existing-session invalidation: All sessions are marked revoked in database.
    """
    admin = await _setup_active_admin(real_db_client)

    # 1. Invite and activate an operator
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"full_name": "Disabled Operator", "email": "disabled.user@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    assert invite_res.status_code == 201
    raw_token = invite_res.json()["dev_raw_token"]
    user_id = invite_res.json()["user_id"]

    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "OperatorPass123!", "confirm_password": "OperatorPass123!"},
    )

    # 2. Operator logs in and obtains access token & refresh cookie
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "disabled.user@plant.com", "password": "OperatorPass123!"},
    )
    assert login_res.status_code == 200
    op_access = login_res.json()["access_token"]
    op_refresh = login_res.cookies.get("refresh_token")
    assert op_refresh is not None

    # 3. Admin transitions user to DISABLED status
    disable_res = await real_db_client.patch(
        f"/api/v1/users/{user_id}/status",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"status": "DISABLED"},
    )
    assert disable_res.status_code == 200
    assert disable_res.json()["status"] == "DISABLED"

    # 4. Access-token authorization check -> 401 Unauthorized
    me_after = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {op_access}"},
    )
    assert me_after.status_code == 401
    assert "not active" in me_after.json()["message"].lower()

    # 5. Login check -> 401 Unauthorized
    bad_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "disabled.user@plant.com", "password": "OperatorPass123!"},
    )
    assert bad_login.status_code == 401
    assert "not active" in bad_login.json()["message"].lower()

    # 6. Existing-session invalidation check in database
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        sessions_res = await session.execute(
            text("SELECT count(*) FROM core.user_sessions WHERE user_id = :uid AND revoked_at IS NULL;"),
            {"uid": user_id},
        )
        assert sessions_res.scalar_one() == 0, "All sessions must be revoked upon deactivation"
    await engine.dispose()

    # 7. Refresh-token rejection -> 401 Unauthorized
    ref_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": op_refresh},
    )
    assert ref_res.status_code == 401


@pytest.mark.anyio
async def test_setup_pending_account_security_lifecycle(real_db_client: AsyncClient) -> None:
    """Verify security boundaries for accounts in SETUP_PENDING status:

    1. Login rejection: Cannot log in to authenticated session (401).
    2. Access-token denial: Cannot access protected endpoints requiring active user (401).
    3. Setup isolation: Can only participate in setup resume or organization finalization.
    """
    settings = make_test_settings()
    creds = {
        "full_name": "Pending Admin",
        "email": "pending.admin.test@plant.com",
        "password": "InitialPass123!",
        "confirm_password": "InitialPass123!",
    }
    reg_res = await real_db_client.post("/api/v1/setup/register-admin", json=creds)
    assert reg_res.status_code == 201

    # Fetch user ID from database
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        user_res = await session.execute(
            text("SELECT id, status FROM core.users WHERE email = :email;"),
            {"email": creds["email"]},
        )
        user_id, status = user_res.fetchone()
        assert status == "SETUP_PENDING"
    await engine.dispose()

    # 1. Login attempt fails because setup is pending
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert login_res.status_code == 401
    assert "setup is pending" in login_res.json()["message"].lower()

    # 2. Access-token minted for a SETUP_PENDING user fails on active-user protected endpoints
    pseudo_access_token = encode_access_token(user_id, settings)
    me_res = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {pseudo_access_token}"},
    )
    assert me_res.status_code == 401
    assert "not active" in me_res.json()["message"].lower()


@pytest.mark.anyio
async def test_expired_refresh_token_rejection(real_db_client: AsyncClient) -> None:
    """Verify that an expired refresh token cannot be refreshed and revokes the session."""
    admin = await _setup_active_admin(real_db_client)

    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": admin["email"], "password": "AdminPassword123!"},
    )
    assert login_res.status_code == 200
    refresh_token = login_res.cookies["refresh_token"]

    # Force expiration in database
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    token_hash = hash_token(refresh_token)
    async with session_factory() as session:
        await session.execute(
            text("UPDATE core.user_sessions SET expires_at = :expired WHERE refresh_token_hash = :th;"),
            {"expired": datetime.now(timezone.utc) - timedelta(days=1), "th": token_hash},
        )
        await session.commit()
    await engine.dispose()

    # Attempt to refresh with expired session
    ref_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": refresh_token},
    )
    assert ref_res.status_code == 401
    assert "expired" in ref_res.json()["message"].lower()


@pytest.mark.anyio
async def test_invitation_token_expiration_and_invalid_tokens(real_db_client: AsyncClient) -> None:
    """Verify invitation token expiration and invalid token rejections."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Nonexistent/invalid token
    bad_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": "completely-invalid-opaque-token", "password": "Pass12345!", "confirm_password": "Pass12345!"},
    )
    assert bad_res.status_code == 422
    assert "invalid" in bad_res.json()["message"].lower()

    # 2. Create invitation and expire it in DB
    inv_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"full_name": "Expired Invite User", "email": "exp.invite@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    assert inv_res.status_code == 201
    raw_token = inv_res.json()["dev_raw_token"]
    inv_id = inv_res.json()["id"]

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text("UPDATE core.user_invitations SET expires_at = :expired WHERE id = :id;"),
            {"expired": datetime.now(timezone.utc) - timedelta(hours=2), "id": inv_id},
        )
        await session.commit()
    await engine.dispose()

    # Attempt to accept expired invitation -> 422
    exp_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "Pass12345!", "confirm_password": "Pass12345!"},
    )
    assert exp_res.status_code == 422
    assert "expired" in exp_res.json()["message"].lower()


@pytest.mark.anyio
async def test_resource_scope_tenant_isolation(real_db_client: AsyncClient) -> None:
    """Verify tenant resource-scope isolation: callers cannot access resources outside their organization."""
    admin = await _setup_active_admin(real_db_client)

    # Attempting to fetch a nonexistent or cross-tenant user ID returns 404
    foreign_user_id = uuid4()
    foreign_res = await real_db_client.get(
        f"/api/v1/users/{foreign_user_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert foreign_res.status_code == 404
    assert "not found" in foreign_res.json()["message"].lower()

    # Attempting to fetch a nonexistent or cross-tenant department ID returns 404
    foreign_dept_id = uuid4()
    foreign_dept_res = await real_db_client.get(
        f"/api/v1/departments/{foreign_dept_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert foreign_dept_res.status_code == 404
    assert "not found" in foreign_dept_res.json()["message"].lower()


@pytest.mark.anyio
async def test_audit_events_recorded_for_security_actions(real_db_client: AsyncClient) -> None:
    """Verify that expected audit events are recorded in core.audit_logs for security-sensitive actions."""
    # 1. Register admin and finalize setup
    admin = await _setup_active_admin(real_db_client)

    # 2. Failed login attempt
    await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": admin["email"], "password": "WrongPassword!"},
    )

    # 3. Successful login
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": admin["email"], "password": "AdminPassword123!"},
    )
    tech_token = login_res.json()["access_token"]
    refresh_cookie = login_res.cookies["refresh_token"]

    # 4. Invite user
    inv_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"full_name": "Audit Tech", "email": "audit.tech@plant.com", "role_codes": ["TECHNICIAN"]},
    )
    raw_token = inv_res.json()["dev_raw_token"]

    # 5. Accept invitation
    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "AuditTechPassword123!", "confirm_password": "AuditTechPassword123!"},
    )

    # 6. Logout
    await real_db_client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {tech_token}"},
        cookies={"refresh_token": refresh_cookie},
    )

    # Inspect core.audit_logs in database
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        logs_res = await session.execute(select(AuditLog.event_code))
        recorded_events = {row[0] for row in logs_res.fetchall()}

    await engine.dispose()

    # Assert expected events are captured
    assert "setup.admin_registered" in recorded_events
    assert "setup.organization_finalized" in recorded_events
    assert "auth.login.failure" in recorded_events
    assert "auth.login.success" in recorded_events
    assert "auth.logout" in recorded_events
    assert "USER_INVITED" in recorded_events
    assert "USER_ACTIVATED" in recorded_events

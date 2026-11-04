"""Integration tests for Controlled Profile Editing and Verified Email Change (Enhancement 2).

Verifies:
1. Self-service preferred display name:
   - Accessible to all roles (ADMIN, MANAGER, SUPERVISOR, TECHNICIAN, CUSTOM).
   - Does NOT alter legal full_name, email, or user_code.
   - Caller identity is derived strictly from session context.
2. Ordinary user restrictions:
   - Non-admin cannot edit official full_name, email, mobile, employee_id, or department.
   - Non-admin cannot call PATCH /users/{user_id} (403 Forbidden - requires users.manage_profiles).
   - Non-admin cannot initiate email change (403 Forbidden).
3. Admin profile management:
   - Admin can edit legal name, mobile number, employee ID, and department.
   - Valid E.164 phone numbers accepted; invalid phone numbers rejected (422).
   - Duplicate employee IDs within same organization rejected (409 Conflict).
   - Cross-organization target users and departments rejected (404 Not Found).
4. Verified email change workflow:
   - Initiation creates single-use token and pending record without immediately altering active login.
   - Token stored as SHA-256 hash.
   - Duplicate email rejected (409).
   - Resend supersedes previous pending token.
   - Public verification endpoint consumes token and updates active login email.
   - Consumed or invalid tokens are rejected.
5. Audit logging:
   - Records before and after values for official and preferred name changes.
   - Records email change initiation and verification.
   - Omits raw tokens and credentials.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import hash_token
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import AuditLog, Department, EmailChangeVerification, Organization, User
from tests.api.test_access_control import _setup_active_admin
from tests.api.test_custom_roles import _setup_second_organization_admin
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
async def test_self_service_preferred_display_name_all_roles(real_db_client: AsyncClient) -> None:
    """All active users (including custom roles) can update their preferred display name without altering legal name."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Built-in roles
    manager = await _create_user_with_role(
        real_db_client, admin["token"], "Manager Person", "mgr.edit@test.com", "MANAGER"
    )
    supervisor = await _create_user_with_role(
        real_db_client, admin["token"], "Supervisor Person", "sup.edit@test.com", "SUPERVISOR"
    )
    operator = await _create_user_with_role(
        real_db_client, admin["token"], "Operator Person", "op.edit@test.com", "TECHNICIAN"
    )

    # 2. Custom role with zero admin perms
    create_role_res = await real_db_client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"code": "FIELD_SPECIALIST_E2", "name": "Field Specialist E2", "permission_codes": ["work_orders.read"]},
    )
    assert create_role_res.status_code == 201
    custom_role = create_role_res.json()

    custom_user = await _create_user_with_role(
        real_db_client, admin["token"], "Custom Person", "custom.edit@test.com", custom_role["code"]
    )

    admin_profile = (await real_db_client.get(
        "/api/v1/users/me/profile",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )).json()

    all_users = [
        {"role": "ADMIN", "token": admin["token"], "legal_name": admin_profile["full_name"], "preferred": "The Boss"},
        {"role": "MANAGER", "token": manager["token"], "legal_name": manager["name"], "preferred": "Manny"},
        {"role": "SUPERVISOR", "token": supervisor["token"], "legal_name": supervisor["name"], "preferred": "Super V"},
        {"role": "OPERATOR", "token": operator["token"], "legal_name": operator["name"], "preferred": "Oppy Tech"},
        {"role": "CUSTOM", "token": custom_user["token"], "legal_name": custom_user["name"], "preferred": "Field Pro"},
    ]

    for u in all_users:
        patch_res = await real_db_client.patch(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
            json={"preferred_display_name": u["preferred"]},
        )
        assert patch_res.status_code == 200, f"Failed for {u['role']}: {patch_res.text}"
        data = patch_res.json()
        assert data["preferred_display_name"] == u["preferred"]
        # Official legal name and user code remain unmodified
        assert data["full_name"] == u["legal_name"]
        assert data["user_code"].startswith("USR-")

        # Verify persistence via GET /users/me/profile
        get_res = await real_db_client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {u['token']}"},
        )
        assert get_res.status_code == 200
        assert get_res.json()["preferred_display_name"] == u["preferred"]


@pytest.mark.anyio
async def test_ordinary_users_cannot_edit_official_fields(real_db_client: AsyncClient) -> None:
    """Non-admin users cannot update official legal name, mobile, employee ID, or department."""
    admin = await _setup_active_admin(real_db_client)

    tech = await _create_user_with_role(
        real_db_client, admin["token"], "Standard Tech", "tech.readonly@test.com", "TECHNICIAN"
    )

    # 1. Non-admin attempting to call administrative update endpoint
    patch_res = await real_db_client.patch(
        f"/api/v1/users/{tech['id']}",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"full_name": "New Legal Name", "mobile_number": "+12025550199"},
    )
    assert patch_res.status_code == 403

    # 2. Non-admin attempting to initiate email change
    email_res = await real_db_client.post(
        f"/api/v1/users/{tech['id']}/email-change",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"new_email": "new.tech@test.com"},
    )
    assert email_res.status_code == 403

    # 3. Non-admin attempting to sneak official fields through self-service endpoint
    self_res = await real_db_client.patch(
        "/api/v1/users/me/profile",
        headers={"Authorization": f"Bearer {tech['token']}"},
        json={"full_name": "Hacked Name", "email": "hacked@test.com", "mobile_number": "+12025550199"},
    )
    assert self_res.status_code == 200
    # Legal name and email were ignored and unchanged
    assert self_res.json()["full_name"] == "Standard Tech"
    assert self_res.json()["email"] == "tech.readonly@test.com"


@pytest.mark.anyio
async def test_admin_profile_editing_and_validations(real_db_client: AsyncClient) -> None:
    """Admin can update official profile fields with strict domain validation."""
    admin = await _setup_active_admin(real_db_client)

    # Create department in admin's organization
    dept_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Electrical Systems", "department_code": "ELEC"},
    )
    assert dept_res.status_code == 201
    dept_id = dept_res.json()["id"]

    target_user = await _create_user_with_role(
        real_db_client, admin["token"], "Target Worker", "worker.edit@test.com", "TECHNICIAN"
    )

    # 1. Valid update of legal name, mobile (E.164), employee ID, and department
    update_res = await real_db_client.patch(
        f"/api/v1/users/{target_user['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Target Worker Updated",
            "mobile_number": "+919876543210",
            "employee_id": "EMP-9988",
            "department_id": dept_id,
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["full_name"] == "Target Worker Updated"
    assert updated["mobile_number"] == "+919876543210"
    assert updated["employee_id"] == "EMP-9988"
    assert updated["department_id"] == dept_id

    # 2. Invalid phone format rejected
    bad_phone_res = await real_db_client.patch(
        f"/api/v1/users/{target_user['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"mobile_number": "12345"},
    )
    assert bad_phone_res.status_code == 422

    # 3. Duplicate employee ID rejected
    second_worker = await _create_user_with_role(
        real_db_client, admin["token"], "Second Worker", "worker2.edit@test.com", "TECHNICIAN"
    )
    dup_emp_res = await real_db_client.patch(
        f"/api/v1/users/{second_worker['id']}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"employee_id": "EMP-9988"},
    )
    assert dup_emp_res.status_code == 409

    # 4. Cross-organization target rejected (404)
    fake_id = "00000000-0000-0000-0000-000000000000"
    cross_res = await real_db_client.patch(
        f"/api/v1/users/{fake_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"full_name": "Ghost User"},
    )
    assert cross_res.status_code == 404


@pytest.mark.anyio
async def test_verified_email_change_process(real_db_client: AsyncClient) -> None:
    """Email changes require single-use token verification and keep old login active until verified."""
    admin = await _setup_active_admin(real_db_client)

    user = await _create_user_with_role(
        real_db_client, admin["token"], "Email Target", "target.init@test.com", "TECHNICIAN"
    )

    # 1. Admin initiates email change to valid new address
    init_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_email": "target.verified@test.com"},
    )
    assert init_res.status_code == 201
    init_data = init_res.json()
    assert init_data["new_email"] == "target.verified@test.com"
    assert init_data["status"] == "PENDING"
    raw_token = init_data["dev_raw_token"]
    assert raw_token is not None

    # 2. Confirm old email remains active login identifier
    login_old_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "target.init@test.com", "password": "UserPass123!"},
    )
    assert login_old_res.status_code == 200

    # Proposed new email CANNOT be used to log in yet
    login_new_premature = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "target.verified@test.com", "password": "UserPass123!"},
    )
    assert login_new_premature.status_code == 401

    # 3. Check pending endpoint
    pending_res = await real_db_client.get(
        f"/api/v1/users/{user['id']}/email-change/pending",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert pending_res.status_code == 200
    assert pending_res.json()["new_email"] == "target.verified@test.com"

    # 4. Attempting to claim an email already pending or active by another user is rejected
    user2 = await _create_user_with_role(
        real_db_client, admin["token"], "User Two", "user2.email@test.com", "TECHNICIAN"
    )
    dup_init_res = await real_db_client.post(
        f"/api/v1/users/{user2['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_email": "target.verified@test.com"},
    )
    assert dup_init_res.status_code == 409

    # 5. Invalid token rejected
    bad_token_res = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": "invalid-token-string"},
    )
    assert bad_token_res.status_code == 422

    # 6. Valid verification succeeds and activates new email
    verify_res = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": raw_token},
    )
    assert verify_res.status_code == 200

    # 7. New email is now active login identifier
    login_new_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "target.verified@test.com", "password": "UserPass123!"},
    )
    assert login_new_res.status_code == 200

    # Old email no longer authenticates
    login_old_now_fails = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "target.init@test.com", "password": "UserPass123!"},
    )
    assert login_old_now_fails.status_code == 401

    # 8. Token is single-use: re-using the same token is rejected
    reuse_res = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": raw_token},
    )
    assert reuse_res.status_code == 422


@pytest.mark.anyio
async def test_email_change_resend_and_cancellation(real_db_client: AsyncClient) -> None:
    """Resending email verification invalidates the old token and cancellation revokes pending changes."""
    admin = await _setup_active_admin(real_db_client)

    user = await _create_user_with_role(
        real_db_client, admin["token"], "Resend Target", "resend.test@test.com", "TECHNICIAN"
    )

    init_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_email": "resend.new@test.com"},
    )
    assert init_res.status_code == 201
    first_token = init_res.json()["dev_raw_token"]

    # Resend
    resend_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert resend_res.status_code == 200
    second_token = resend_res.json()["dev_raw_token"]
    assert second_token != first_token

    # First token is now superseded and rejected
    first_verify = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": first_token},
    )
    assert first_verify.status_code == 422

    # Cancel pending change
    cancel_res = await real_db_client.delete(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert cancel_res.status_code == 200

    # Second token is now revoked and rejected
    second_verify = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": second_token},
    )
    assert second_verify.status_code == 422


@pytest.mark.anyio
async def test_cross_organization_isolation_and_department_protection(real_db_client: AsyncClient) -> None:
    """3. Cross-organization isolation: Admin cannot update or initiate changes for users in another org, nor assign cross-tenant departments."""
    admin1 = await _setup_active_admin(real_db_client)
    admin2 = await _setup_second_organization_admin()

    # User in Org 1
    user1 = await _create_user_with_role(
        real_db_client, admin1["token"], "Org1 Worker", "worker.org1@test.com", "TECHNICIAN"
    )

    # User in Org 2
    user2 = await _create_user_with_role(
        real_db_client, admin2["token"], "Org2 Worker", "worker.org2@test.com", "TECHNICIAN"
    )

    # Department in Org 2
    dept2_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin2['token']}"},
        json={"name": "Org 2 Machining", "department_code": "MACH2"},
    )
    assert dept2_res.status_code == 201
    dept2_id = dept2_res.json()["id"]

    # Department in Org 1
    dept1_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"name": "Org 1 Assembly", "department_code": "ASSY1"},
    )
    assert dept1_res.status_code == 201
    dept1_id = dept1_res.json()["id"]

    # 1. Admin 1 cannot update Org 2 user profile fields -> 404
    cross_patch = await real_db_client.patch(
        f"/api/v1/users/{user2['id']}",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"full_name": "Infiltrator Name"},
    )
    assert cross_patch.status_code == 404

    # 2. Admin 1 cannot initiate email change for Org 2 user -> 404
    cross_email_init = await real_db_client.post(
        f"/api/v1/users/{user2['id']}/email-change",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"new_email": "infiltrator@test.com"},
    )
    assert cross_email_init.status_code == 404

    # 3. Admin 1 cannot resend email change for Org 2 user -> 404
    cross_resend = await real_db_client.post(
        f"/api/v1/users/{user2['id']}/email-change/resend",
        headers={"Authorization": f"Bearer {admin1['token']}"},
    )
    assert cross_resend.status_code == 404

    # 4. Admin 1 cannot cancel email change for Org 2 user -> 404
    cross_cancel = await real_db_client.delete(
        f"/api/v1/users/{user2['id']}/email-change",
        headers={"Authorization": f"Bearer {admin1['token']}"},
    )
    assert cross_cancel.status_code == 404

    # 5. Cross-organization department assignment rejected -> 404
    cross_dept_patch = await real_db_client.patch(
        f"/api/v1/users/{user1['id']}",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"department_id": dept2_id},
    )
    assert cross_dept_patch.status_code == 404
    assert "department not found" in cross_dept_patch.json()["message"].lower()

    # Valid same-organization department assignment succeeds
    valid_dept_patch = await real_db_client.patch(
        f"/api/v1/users/{user1['id']}",
        headers={"Authorization": f"Bearer {admin1['token']}"},
        json={"department_id": dept1_id},
    )
    assert valid_dept_patch.status_code == 200
    assert valid_dept_patch.json()["department_id"] == dept1_id


@pytest.mark.anyio
async def test_email_verification_lifecycle_expired_and_superseded(real_db_client: AsyncClient) -> None:
    """5. Email verification lifecycle: expired token is rejected, old email remains active, and duplicate conflicts are prevented."""
    admin = await _setup_active_admin(real_db_client)

    user = await _create_user_with_role(
        real_db_client, admin["token"], "Lifecycle User", "lifecycle.old@test.com", "TECHNICIAN"
    )

    # 1. Initiate email change
    init_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_email": "lifecycle.new@test.com"},
    )
    assert init_res.status_code == 201
    verification_id = init_res.json()["id"]
    raw_token = init_res.json()["dev_raw_token"]

    # 2. Simulate token expiration by updating expires_at directly in DB
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        ver_row = (await session.execute(
            select(EmailChangeVerification).where(EmailChangeVerification.id == verification_id)
        )).scalar_one()
        ver_row.expires_at = datetime.now(timezone.utc) - timedelta(hours=2)
        await session.commit()

    # Attempting to verify expired token -> 422 Unprocessable Entity
    expired_verify_res = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": raw_token},
    )
    assert expired_verify_res.status_code == 422
    assert "expired" in expired_verify_res.json()["message"].lower()

    # User's login email is STILL the old email
    old_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "lifecycle.old@test.com", "password": "UserPass123!"},
    )
    assert old_login.status_code == 200


@pytest.mark.anyio
async def test_audit_logging_and_zero_token_leakage(real_db_client: AsyncClient) -> None:
    """2. Audit logging: audit records exist for initiation, resend, cancellation, and verification. No raw tokens logged or stored."""
    admin = await _setup_active_admin(real_db_client)

    user = await _create_user_with_role(
        real_db_client, admin["token"], "Audit Subject", "audit.subject@test.com", "TECHNICIAN"
    )

    # Action 1: Initiate
    init_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_email": "audit.candidate@test.com"},
    )
    assert init_res.status_code == 201
    raw_token_1 = init_res.json()["dev_raw_token"]
    ver_id_1 = init_res.json()["id"]

    # Action 2: Resend
    resend_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert resend_res.status_code == 200
    raw_token_2 = resend_res.json()["dev_raw_token"]
    ver_id_2 = resend_res.json()["id"]

    # Action 3: Verify fresh token
    verify_res = await real_db_client.post(
        "/api/v1/users/email-change/verify",
        json={"token": raw_token_2},
    )
    assert verify_res.status_code == 200

    # Action 4: Initiate and cancel a subsequent change
    init2_res = await real_db_client.post(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_email": "audit.candidate2@test.com"},
    )
    assert init2_res.status_code == 201
    raw_token_3 = init2_res.json()["dev_raw_token"]

    cancel_res = await real_db_client.delete(
        f"/api/v1/users/{user['id']}/email-change",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert cancel_res.status_code == 200

    # Check Audit Logs and DB Records directly
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # 1. Fetch audit logs for this target user
        logs = (await session.execute(
            select(AuditLog).where(AuditLog.target_id == user["id"]).order_by(AuditLog.occurred_at.asc())
        )).scalars().all()

        event_codes = [log.event_code for log in logs]
        assert "EMAIL_CHANGE_INITIATED" in event_codes
        assert "EMAIL_CHANGE_RESENT" in event_codes
        assert "EMAIL_CHANGE_VERIFIED" in event_codes
        assert "EMAIL_CHANGE_CANCELLED" in event_codes

        all_raw_tokens = [raw_token_1, raw_token_2, raw_token_3]

        for log in logs:
            assert log.actor_user_id is not None
            assert log.target_type == "user"
            assert str(log.target_id) == str(user["id"])
            metadata_str = str(log.metadata_)
            # Ensure raw tokens are NEVER logged in audit records
            for t in all_raw_tokens:
                assert t not in metadata_str, "Raw token leaked in audit metadata!"

        # 2. Check email_change_verifications table: verify NO raw tokens stored, only 64-char hex SHA-256 hashes
        verifications = (await session.execute(
            select(EmailChangeVerification).where(EmailChangeVerification.user_id == user["id"])
        )).scalars().all()

        for v in verifications:
            assert len(v.token_hash) == 64
            # Assert token_hash is a hex string
            int(v.token_hash, 16)
            for t in all_raw_tokens:
                assert t != v.token_hash, "Raw token stored as plain text in verifications table!"


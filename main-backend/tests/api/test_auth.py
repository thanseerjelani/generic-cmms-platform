"""Integration tests for the Authentication lifecycle.

Covers login, refresh token rotation, token reuse detection, logout, and password change.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient


async def _bootstrap_completed_system(client: AsyncClient) -> dict[str, str]:
    """Helper: run bootstrap through completion and return admin credentials."""
    creds = {
        "full_name": "Test Administrator",
        "email": "sysadmin@plant.example.com",
        "password": "InitialPassword2026!",
        "confirm_password": "InitialPassword2026!",
    }
    reg_res = await client.post("/api/v1/setup/register-admin", json=creds)
    assert reg_res.status_code == 201
    setup_token = reg_res.json()["setup_token"]

    org_payload = {
        "name": "Industrial Facility One",
        "industry": "Manufacturing",
        "country_code": "IN",
        "organization_type": "Company",
        "timezone": "Asia/Kolkata",
        "currency_code": "INR",
        "working_days": [1, 2, 3, 4, 5],
    }
    org_res = await client.post(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {setup_token}"},
        json=org_payload,
    )
    assert org_res.status_code == 201
    return creds


@pytest.mark.anyio
async def test_login_success(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert login_res.status_code == 200
    data = login_res.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"
    assert data["expires_in"] > 0
    assert "refresh_token" in login_res.cookies


@pytest.mark.anyio
async def test_login_invalid_credentials(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    # Wrong password
    bad_pass = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": "WrongPassword123!"},
    )
    assert bad_pass.status_code == 401

    # Nonexistent email
    bad_email = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@nowhere.com", "password": creds["password"]},
    )
    assert bad_email.status_code == 401


@pytest.mark.anyio
async def test_login_pending_user_rejected(real_db_client: AsyncClient) -> None:
    # Register admin but do not finalize org setup
    creds = {
        "full_name": "Incomplete Admin",
        "email": "incomplete@plant.example.com",
        "password": "StrongPassword123!",
        "confirm_password": "StrongPassword123!",
    }
    reg_res = await real_db_client.post("/api/v1/setup/register-admin", json=creds)
    assert reg_res.status_code == 201

    # Login must be rejected because status is SETUP_PENDING
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert login_res.status_code == 401


@pytest.mark.anyio
async def test_token_refresh_rotation(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    # 1. Login to get initial refresh token
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert login_res.status_code == 200
    initial_refresh = login_res.cookies.get("refresh_token")
    assert initial_refresh is not None

    # 2. Call /auth/refresh with cookie
    refresh_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": initial_refresh},
    )
    assert refresh_res.status_code == 200
    assert "access_token" in refresh_res.json()
    new_refresh = refresh_res.cookies.get("refresh_token")
    assert new_refresh is not None
    assert new_refresh != initial_refresh


@pytest.mark.anyio
async def test_token_refresh_reuse_detection(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    # 1. Login
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    token_1 = login_res.cookies["refresh_token"]

    # 2. Legitimate refresh consumes token_1 and issues token_2
    refresh_res1 = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": token_1},
    )
    assert refresh_res1.status_code == 200
    token_2 = refresh_res1.cookies["refresh_token"]

    # 3. Attacker replays consumed token_1 -> reuse detected -> 401
    reuse_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": token_1},
    )
    assert reuse_res.status_code == 401

    # 4. Now token_2 must also be invalid because all sessions for the user were revoked
    after_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": token_2},
    )
    assert after_res.status_code == 401


@pytest.mark.anyio
async def test_get_me(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    access_token = login_res.json()["access_token"]

    me_res = await real_db_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert me_res.status_code == 200
    data = me_res.json()
    assert data["user"]["email"] == creds["email"]
    assert any(r["code"] == "ADMIN" for r in data["roles"])
    assert "organization.profile.manage" in data["effective_permissions"]
    assert "rbac.roles.manage" in data["effective_permissions"]


@pytest.mark.anyio
async def test_change_password_and_session_revocation(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    access_token = login_res.json()["access_token"]
    refresh_token = login_res.cookies["refresh_token"]

    # Wrong current password
    bad_req = {
        "current_password": "WrongCurrentPassword!",
        "new_password": "BrandNewSecurePassword2026!",
        "confirm_password": "BrandNewSecurePassword2026!",
    }
    bad_res = await real_db_client.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {access_token}"},
        json=bad_req,
    )
    assert bad_res.status_code == 422

    # Correct password change
    good_req = {
        "current_password": creds["password"],
        "new_password": "BrandNewSecurePassword2026!",
        "confirm_password": "BrandNewSecurePassword2026!",
    }
    good_res = await real_db_client.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {access_token}"},
        json=good_req,
    )
    assert good_res.status_code == 204

    # Old refresh session must be revoked
    refresh_check = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": refresh_token},
    )
    assert refresh_check.status_code == 401

    # Login with old credentials must fail
    old_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert old_login.status_code == 401

    # Login with new credentials succeeds
    new_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": "BrandNewSecurePassword2026!"},
    )
    assert new_login.status_code == 200


@pytest.mark.anyio
async def test_change_password_policy_and_confirmation(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    access_token = login_res.json()["access_token"]

    # 1. Mismatched confirm_password -> 422
    mismatch_res = await real_db_client.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {access_token}"},
        json={
            "current_password": creds["password"],
            "new_password": "validnewpassphrase",
            "confirm_password": "differentpassphrase",
        },
    )
    assert mismatch_res.status_code == 422

    # 2. Shorter than 8 characters -> 422
    short_res = await real_db_client.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {access_token}"},
        json={
            "current_password": creds["password"],
            "new_password": "short",
            "confirm_password": "short",
        },
    )
    assert short_res.status_code == 422

    # 3. Whitespace rejection (spaces in new password) -> 422
    space_res = await real_db_client.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {access_token}"},
        json={
            "current_password": creds["password"],
            "new_password": "operator daily pass",
            "confirm_password": "operator daily pass",
        },
    )
    assert space_res.status_code == 422

    # 4. Valid password without composition rules (no whitespace) -> 204
    simple_passphrase = "operator_daily_maintenance_pass"
    change_res = await real_db_client.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {access_token}"},
        json={
            "current_password": creds["password"],
            "new_password": simple_passphrase,
            "confirm_password": simple_passphrase,
        },
    )
    assert change_res.status_code == 204

    # 5. Verify login with the simple passphrase succeeds
    login_check = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": simple_passphrase},
    )
    assert login_check.status_code == 200


@pytest.mark.anyio
async def test_logout(real_db_client: AsyncClient) -> None:
    creds = await _bootstrap_completed_system(real_db_client)

    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    access_token = login_res.json()["access_token"]
    refresh_token = login_res.cookies["refresh_token"]

    # Call logout
    logout_res = await real_db_client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {access_token}"},
        cookies={"refresh_token": refresh_token},
    )
    assert logout_res.status_code == 204

    # Subsequent refresh with that token must fail
    ref_res = await real_db_client.post(
        "/api/v1/auth/refresh",
        cookies={"refresh_token": refresh_token},
    )
    assert ref_res.status_code == 401

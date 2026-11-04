"""Integration tests for the First-Run Setup & Bootstrap API flow."""

from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.anyio
async def test_setup_status_not_started(real_db_client: AsyncClient) -> None:
    res = await real_db_client.get("/api/v1/setup/status")
    assert res.status_code == 200
    data = res.json()
    assert data["state"] == "NOT_STARTED"
    assert data["bootstrap_open"] is True


@pytest.mark.anyio
async def test_register_admin_success(real_db_client: AsyncClient) -> None:
    admin_payload = {
        "full_name": "Initial Admin",
        "email": "admin@cmms-facility.com",
        "password": "SecurePassword123!",
        "confirm_password": "SecurePassword123!",
    }
    res = await real_db_client.post("/api/v1/setup/register-admin", json=admin_payload)
    assert res.status_code == 201
    data = res.json()
    assert "setup_token" in data
    assert data["token_type"] == "bearer"
    assert data["expires_in"] > 0

    # Status should now be ADMIN_CREATED and bootstrap closed
    status_res = await real_db_client.get("/api/v1/setup/status")
    assert status_res.status_code == 200
    assert status_res.json()["state"] == "ADMIN_CREATED"
    assert status_res.json()["bootstrap_open"] is False


@pytest.mark.anyio
async def test_register_admin_conflict_duplicate(real_db_client: AsyncClient) -> None:
    admin_payload = {
        "full_name": "First Admin",
        "email": "admin1@cmms-facility.com",
        "password": "SecurePassword123!",
        "confirm_password": "SecurePassword123!",
    }
    res1 = await real_db_client.post("/api/v1/setup/register-admin", json=admin_payload)
    assert res1.status_code == 201

    # Second registration must be rejected with 409 Conflict
    second_payload = {
        "full_name": "Second Admin",
        "email": "admin2@cmms-facility.com",
        "password": "AnotherSecurePass123!",
        "confirm_password": "AnotherSecurePass123!",
    }
    res2 = await real_db_client.post("/api/v1/setup/register-admin", json=second_payload)
    assert res2.status_code == 409
    assert res2.json()["error"] == "BOOTSTRAP_CLOSED"


@pytest.mark.anyio
async def test_register_admin_password_policy_enforcement(real_db_client: AsyncClient) -> None:
    # 1. Password mismatch -> 422
    mismatch_payload = {
        "full_name": "Admin Tester",
        "email": "mismatch@cmms-facility.com",
        "password": "validpassphrase",
        "confirm_password": "differentpassphrase",
    }
    mismatch_res = await real_db_client.post("/api/v1/setup/register-admin", json=mismatch_payload)
    assert mismatch_res.status_code == 422

    # 2. Shorter than 8 characters -> 422
    short_payload = {
        "full_name": "Admin Tester",
        "email": "short@cmms-facility.com",
        "password": "short",
        "confirm_password": "short",
    }
    short_res = await real_db_client.post("/api/v1/setup/register-admin", json=short_payload)
    assert short_res.status_code == 422

    # 3. Exceeding 128 characters -> 422 (no silent truncation)
    long_pass = "x" * 129
    long_payload = {
        "full_name": "Admin Tester",
        "email": "toolong@cmms-facility.com",
        "password": long_pass,
        "confirm_password": long_pass,
    }
    long_res = await real_db_client.post("/api/v1/setup/register-admin", json=long_payload)
    assert long_res.status_code == 422

    # 4. Whitespace rejection (spaces, tabs, line breaks) -> 422
    space_payload = {
        "full_name": "Admin Tester",
        "email": "space@cmms-facility.com",
        "password": "plant admin passphrase",
        "confirm_password": "plant admin passphrase",
    }
    space_res = await real_db_client.post("/api/v1/setup/register-admin", json=space_payload)
    assert space_res.status_code == 422

    # 5. Valid password without composition rules (no whitespace) -> 201
    valid_payload = {
        "full_name": "Admin Tester",
        "email": "valid@cmms-facility.com",
        "password": "plant_admin_passphrase_2026",
        "confirm_password": "plant_admin_passphrase_2026",
    }
    valid_res = await real_db_client.post("/api/v1/setup/register-admin", json=valid_payload)
    assert valid_res.status_code == 201


@pytest.mark.anyio
async def test_setup_resume_flow(real_db_client: AsyncClient) -> None:
    admin_payload = {
        "full_name": "Pending Admin",
        "email": "pending.admin@cmms-facility.com",
        "password": "InitialPass123!",
        "confirm_password": "InitialPass123!",
    }
    reg_res = await real_db_client.post("/api/v1/setup/register-admin", json=admin_payload)
    assert reg_res.status_code == 201

    # Resume with invalid password
    bad_res = await real_db_client.post(
        "/api/v1/setup/resume",
        json={"email": "pending.admin@cmms-facility.com", "password": "WrongPassword!"},
    )
    assert bad_res.status_code == 401

    # Resume with wrong email
    bad_res2 = await real_db_client.post(
        "/api/v1/setup/resume",
        json={"email": "nonexistent@cmms-facility.com", "password": "InitialPass123!"},
    )
    assert bad_res2.status_code == 401

    # Resume with correct credentials
    good_res = await real_db_client.post(
        "/api/v1/setup/resume",
        json={"email": "pending.admin@cmms-facility.com", "password": "InitialPass123!"},
    )
    assert good_res.status_code == 200
    assert "setup_token" in good_res.json()


@pytest.mark.anyio
async def test_full_setup_and_organization_finalization(real_db_client: AsyncClient) -> None:
    # 1. Register admin
    admin_payload = {
        "full_name": "Maintenance Director",
        "email": "director@cmms-facility.com",
        "password": "DirectorSecurePass2026!",
        "confirm_password": "DirectorSecurePass2026!",
    }
    reg_res = await real_db_client.post("/api/v1/setup/register-admin", json=admin_payload)
    assert reg_res.status_code == 201
    setup_token = reg_res.json()["setup_token"]

    # 2. Check wizard state endpoint requires valid setup token
    unauth_wizard = await real_db_client.get("/api/v1/setup/organization")
    assert unauth_wizard.status_code == 401

    auth_wizard = await real_db_client.get(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {setup_token}"},
    )
    assert auth_wizard.status_code == 200
    assert auth_wizard.json()["state"] == "ADMIN_CREATED"

    # 3. Finalize organization
    org_payload = {
        "name": "Acme Global Manufacturing",
        "industry": "Manufacturing",
        "country_code": "IN",
        "organization_type": "Company",
        "timezone": "Asia/Kolkata",
        "currency_code": "INR",
        "estimated_team_size_range": "51-200",
        "organization_age_years": 12,
        "website": "https://acme-mfg.example.com",
        "address": "Plot 42, Industrial Zone",
        "working_days": [1, 2, 3, 4, 5],
        "default_work_order_priority": "MEDIUM",
        "require_work_order_approval": True,
    }
    final_res = await real_db_client.post(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {setup_token}"},
        json=org_payload,
    )
    assert final_res.status_code == 201
    final_data = final_res.json()
    assert "access_token" in final_data
    assert "refresh_token" in final_res.cookies

    # 4. State is now COMPLETED
    status_res = await real_db_client.get("/api/v1/setup/status")
    assert status_res.json()["state"] == "COMPLETED"
    assert status_res.json()["bootstrap_open"] is False

    # 5. Subsequent register and resume requests must be rejected
    dup_reg = await real_db_client.post("/api/v1/setup/register-admin", json=admin_payload)
    assert dup_reg.status_code == 409

    dup_resume = await real_db_client.post(
        "/api/v1/setup/resume",
        json={"email": "director@cmms-facility.com", "password": "DirectorSecurePass2026!"},
    )
    assert dup_resume.status_code == 409

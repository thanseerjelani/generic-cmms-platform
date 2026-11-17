import pytest
from httpx import AsyncClient

@pytest.mark.anyio
async def test_stage4_cross_layer_role_rename_verification(real_db_client: AsyncClient) -> None:
    """Stage 4 end-to-end verification of the TECHNICIAN role rename across API boundaries."""
    # 1. Register admin and initialize organization
    reg_res = await real_db_client.post(
        "/api/v1/setup/register-admin",
        json={
            "full_name": "Stage4 Super Admin",
            "email": "stage4.admin@plant.com",
            "password": "AdminPassword123!",
            "confirm_password": "AdminPassword123!",
        },
    )
    assert reg_res.status_code == 201, reg_res.text
    setup_token = reg_res.json()["setup_token"]
    
    init_res = await real_db_client.post(
        "/api/v1/setup/organization",
        headers={"Authorization": f"Bearer {setup_token}"},
        json={
            "name": "Stage4 Precision Plant",
            "industry": "Manufacturing",
            "country_code": "IN",
            "organization_type": "Company",
            "timezone": "Asia/Kolkata",
            "currency_code": "INR",
        },
    )
    assert init_res.status_code == 201, init_res.text
    
    # Log in as Admin
    login_res = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": "stage4.admin@plant.com", "password": "AdminPassword123!"},
    )
    assert login_res.status_code == 200, login_res.text
    admin_token = login_res.json()["access_token"]
    
    # 2. GET /api/v1/roles returns canonical list: ADMIN, MANAGER, SUPERVISOR, TECHNICIAN
    roles_res = await real_db_client.get(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert roles_res.status_code == 200, roles_res.text
    roles = roles_res.json()
    role_codes = {r["code"] for r in roles}
    assert role_codes == {"ADMIN", "MANAGER", "SUPERVISOR", "TECHNICIAN"}
    assert "OPERATOR_TECHNICIAN" not in role_codes
    
    tech_role = next(r for r in roles if r["code"] == "TECHNICIAN")
    assert tech_role["name"] == "Technician"
    assert tech_role["is_system"] is True
    assert tech_role["id"] == "44d1ec2d-9701-4329-b001-d8a935205888"
    
    # 3. Invite a user with TECHNICIAN role
    target_email = "test.tech.stage4@plant.com"
    inv_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "full_name": "Stage4 Field Technician",
            "email": target_email,
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert inv_res.status_code == 201, inv_res.text
    inv_data = inv_res.json()
    raw_token = inv_data["dev_raw_token"]
    tech_user_id = inv_data["user_id"]
    
    # Accept invitation
    accept_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": raw_token,
            "password": "TechPassword123!",
            "confirm_password": "TechPassword123!",
        },
    )
    assert accept_res.status_code == 200, accept_res.text
    
    # 4. User details endpoint returns the renamed role
    user_detail_res = await real_db_client.get(
        f"/api/v1/users/{tech_user_id}",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert user_detail_res.status_code == 200, user_detail_res.text
    user_detail = user_detail_res.json()
    assigned_roles = user_detail["roles"]
    assert any(r["code"] == "TECHNICIAN" and r["name"] == "Technician" for r in assigned_roles)
    assert not any(r["code"] == "OPERATOR_TECHNICIAN" for r in assigned_roles)
    
    # 5. Technician logs in and checks effective-permissions
    tech_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": target_email, "password": "TechPassword123!"},
    )
    assert tech_login.status_code == 200, tech_login.text
    tech_token = tech_login.json()["access_token"]
    
    perms_res = await real_db_client.get(
        "/api/v1/users/me/effective-permissions",
        headers={"Authorization": f"Bearer {tech_token}"},
    )
    assert perms_res.status_code == 200, perms_res.text
    perms_data = perms_res.json()
    assert perms_data["total_permissions"] == 10  # 8 base + 2 locations (locations.read, locations.documents.read)
    
    # Check provenance
    sample_perm = next(p for p in perms_data["permissions"] if p["code"] == "work_orders.read")
    granting_roles = [r["code"] for r in sample_perm["granted_by_roles"]]
    assert "TECHNICIAN" in granting_roles
    assert "OPERATOR_TECHNICIAN" not in granting_roles
    
    # 6. Negative assertion: Trying to assign deprecated role code OPERATOR_TECHNICIAN
    dep_assign = await real_db_client.post(
        f"/api/v1/users/{tech_user_id}/roles",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"role_code": "OPERATOR_TECHNICIAN"},
    )
    assert dep_assign.status_code in (404, 400, 422)
    
    # 7. Create Manager and test Manager role assignability bounds
    mgr_email = "stage4.mgr@plant.com"
    mgr_inv = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "full_name": "Stage4 Manager",
            "email": mgr_email,
            "role_codes": ["MANAGER"],
        },
    )
    assert mgr_inv.status_code == 201, mgr_inv.text
    await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": mgr_inv.json()["dev_raw_token"],
            "password": "MgrPassword123!",
            "confirm_password": "MgrPassword123!",
        },
    )
    mgr_login = await real_db_client.post(
        "/api/v1/auth/login",
        json={"email": mgr_email, "password": "MgrPassword123!"},
    )
    mgr_token = mgr_login.json()["access_token"]
    
    # Manager assigns SUPERVISOR to technician -> OK (200)
    assign_sup = await real_db_client.post(
        f"/api/v1/users/{tech_user_id}/roles",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"role_code": "SUPERVISOR"},
    )
    assert assign_sup.status_code == 200, assign_sup.text
    
    # Manager revokes TECHNICIAN from technician -> OK (200)
    revoke_tech = await real_db_client.delete(
        f"/api/v1/users/{tech_user_id}/roles/TECHNICIAN",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert revoke_tech.status_code == 200, revoke_tech.text
    
    # Manager re-assigns TECHNICIAN to technician -> OK (200)
    reassign_tech = await real_db_client.post(
        f"/api/v1/users/{tech_user_id}/roles",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"role_code": "TECHNICIAN"},
    )
    assert reassign_tech.status_code == 200, reassign_tech.text
    
    # Manager tries to assign ADMIN -> Forbidden (403)
    assign_admin = await real_db_client.post(
        f"/api/v1/users/{tech_user_id}/roles",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"role_code": "ADMIN"},
    )
    assert assign_admin.status_code == 403
    
    # Manager tries to assign OPERATOR_TECHNICIAN -> Forbidden / Not Found
    assign_dep = await real_db_client.post(
        f"/api/v1/users/{tech_user_id}/roles",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"role_code": "OPERATOR_TECHNICIAN"},
    )
    assert assign_dep.status_code in (403, 404, 422)

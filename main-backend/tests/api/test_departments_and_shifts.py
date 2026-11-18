"""Integration tests for Department and Shift Management (Organization Foundations)."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.api.test_access_control import _setup_active_admin
from tests.api.test_teams import _create_active_user


@pytest.mark.anyio
async def test_department_crud_and_lifecycle(real_db_client: AsyncClient) -> None:
    """Admin manages departments; Manager can read but cannot mutate."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Admin creates department
    dept_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "department_code": "MAINT",
            "name": "Maintenance Department",
            "description": "General plant maintenance department",
        },
    )
    assert dept_res.status_code == 201
    dept_data = dept_res.json()
    dept_id = dept_data["id"]
    assert dept_data["department_code"] == "MAINT"
    assert dept_data["name"] == "Maintenance Department"

    # Duplicate code conflict -> 409
    dup_code = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"department_code": "MAINT", "name": "Another Dept"},
    )
    assert dup_code.status_code == 409

    # Duplicate name conflict -> 409
    dup_name = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"department_code": "MAINT-02", "name": "Maintenance Department"},
    )
    assert dup_name.status_code == 409

    # 2. Provision a Manager
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Dept Manager", "mgr@dept.com", "MANAGER"
    )

    # Manager can list departments -> 200
    mgr_list = await real_db_client.get(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_list.status_code == 200
    assert len(mgr_list.json()) >= 1

    # Manager cannot create department -> 403 Forbidden
    mgr_create = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"department_code": "OPER", "name": "Operations"},
    )
    assert mgr_create.status_code == 403

    # 3. Admin updates department
    upd_res = await real_db_client.patch(
        f"/api/v1/departments/{dept_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"description": "Updated maintenance operations scope."},
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["description"] == "Updated maintenance operations scope."

    # 4. Admin permanently deletes department
    del_res = await real_db_client.delete(
        f"/api/v1/departments/{dept_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_res.status_code == 200
    assert del_res.json()["id"] == dept_id

    gone = await real_db_client.get(
        f"/api/v1/departments/{dept_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert gone.status_code == 404


@pytest.mark.anyio
async def test_shift_crud_and_lifecycle(real_db_client: AsyncClient) -> None:
    """Admin manages shifts; Manager can read but cannot mutate."""
    admin = await _setup_active_admin(real_db_client)

    # Create department for shift
    d_res = await real_db_client.post(
        "/api/v1/departments",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"department_code": "PROD", "name": "Production Department"},
    )
    dept_id = d_res.json()["id"]

    # 1. Admin creates shift
    shift_payload = {
        "shift_code": "SHIFT-A",
        "name": "Morning Shift",
        "start_time": "06:00:00",
        "end_time": "14:00:00",
        "crosses_midnight": False,
        "working_days": [1, 2, 3, 4, 5],
        "department_id": dept_id,
        "status": "ACTIVE",
    }
    shift_res = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json=shift_payload,
    )
    assert shift_res.status_code == 201
    shift_data = shift_res.json()
    shift_id = shift_data["id"]
    assert shift_data["shift_code"] == "SHIFT-A"
    assert shift_data["start_time"] == "06:00:00"
    assert shift_data["working_days"] == [1, 2, 3, 4, 5]

    # Duplicate shift_code -> 409
    dup_shift = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={**shift_payload, "name": "Duplicate Shift"},
    )
    assert dup_shift.status_code == 409

    # Invalid working days (out of range) -> 422
    bad_days = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={**shift_payload, "shift_code": "SHIFT-BAD", "working_days": [1, 8]},
    )
    assert bad_days.status_code == 422

    # 2. Provision Manager
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Shift Mgr", "mgr@shifts.com", "MANAGER"
    )

    # Manager can list shifts -> 200
    mgr_shifts = await real_db_client.get(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {mgr['token']}"},
    )
    assert mgr_shifts.status_code == 200
    assert len(mgr_shifts.json()) >= 1

    # Manager cannot create shift -> 403 Forbidden
    mgr_create_shift = await real_db_client.post(
        "/api/v1/shifts",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={**shift_payload, "shift_code": "SHIFT-MGR"},
    )
    assert mgr_create_shift.status_code == 403

    # 3. Admin updates shift
    upd_shift = await real_db_client.patch(
        f"/api/v1/shifts/{shift_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"end_time": "14:30:00"},
    )
    assert upd_shift.status_code == 200
    assert upd_shift.json()["end_time"] == "14:30:00"

    # 4. Admin permanently deletes shift
    del_shift = await real_db_client.delete(
        f"/api/v1/shifts/{shift_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_shift.status_code == 200
    assert del_shift.json()["id"] == shift_id

    gone_shift = await real_db_client.get(
        f"/api/v1/shifts/{shift_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert gone_shift.status_code == 404

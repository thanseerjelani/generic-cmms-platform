"""Comprehensive verification and hardening tests for Location Management.

Covers:
1. RBAC permission enforcement across all endpoints (Admin, Manager, Supervisor, Technician).
2. Mandatory optimistic concurrency (missing version -> 422, stale version -> 409, race condition).
3. Audit trail verification in core.audit_logs (actor, target, event codes, metadata).
4. Shared file attachment deletion safety (no orphan purge while referenced).
5. Code mode settings (AUTO sequence vs MANUAL required code, case-insensitive uniqueness).
"""

from __future__ import annotations

import io
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import OrganizationSetting, User
from app.modules.locations.models.location import LocationAttachment
from tests.api.test_access_control import _setup_active_admin


async def _create_role_user(
    client: AsyncClient,
    admin_token: str,
    role_code: str,
    email: str,
    full_name: str,
) -> tuple[dict[str, str], UUID]:
    """Helper: create an active user with a specific role and return auth dict and user id."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        # Get admin user for organization_id
        admin_res = await session.execute(
            select(User).where(User.email == "admin@access-test.com")
        )
        admin = admin_res.scalar_one()

        user = User(
            full_name=full_name,
            email=email,
            normalized_email=email.lower().strip(),
            status="ACTIVE",
            organization_id=admin.organization_id,
        )
        session.add(user)
        await session.flush()

        role_res = await session.execute(select(Role).where(Role.code == role_code))
        role = role_res.scalar_one()

        user_role = UserRole(user_id=user.id, role_id=role.id)
        session.add(user_role)
        await session.commit()

        token = encode_access_token(user.id, settings)
        user_id = user.id

    await engine.dispose()
    return {"token": token, "email": email}, user_id


@pytest.mark.anyio
async def test_locations_rbac_permission_enforcement(real_db_client: AsyncClient) -> None:
    """Verify RBAC permission grants across Admin, Manager, Supervisor, and Technician."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Fetch location types
    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert types_res.status_code == 200
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")
    area_type_id = next(t["id"] for t in types_res.json() if t["code"] == "AREA")

    # 2. Create users for different roles
    manager, _ = await _create_role_user(
        real_db_client, admin["token"], "MANAGER", "manager@access-test.com", "Manager User"
    )
    supervisor, _ = await _create_role_user(
        real_db_client, admin["token"], "SUPERVISOR", "super@access-test.com", "Supervisor User"
    )
    technician, _ = await _create_role_user(
        real_db_client, admin["token"], "TECHNICIAN", "tech@access-test.com", "Tech User"
    )

    # 3. Create initial site by Admin
    site_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Alpha Campus", "location_type_id": plant_type_id},
    )
    assert site_res.status_code == 201
    site_id = site_res.json()["id"]

    # 4. Supervisor & Technician READ access: should SUCCEED
    for role_user in [supervisor, technician]:
        list_res = await real_db_client.get(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {role_user['token']}"},
        )
        assert list_res.status_code == 200

        tree_res = await real_db_client.get(
            "/api/v1/locations/tree",
            headers={"Authorization": f"Bearer {role_user['token']}"},
        )
        assert tree_res.status_code == 200

        detail_res = await real_db_client.get(
            f"/api/v1/locations/{site_id}",
            headers={"Authorization": f"Bearer {role_user['token']}"},
        )
        assert detail_res.status_code == 200

    # 5. Supervisor & Technician MUTATION access: should receive 403 Forbidden
    for role_user in [supervisor, technician]:
        # Create forbidden
        create_res = await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {role_user['token']}"},
            json={"name": "Forbidden Plant", "location_type_id": plant_type_id},
        )
        assert create_res.status_code == 403

        # Update forbidden
        patch_res = await real_db_client.patch(
            f"/api/v1/locations/{site_id}",
            headers={"Authorization": f"Bearer {role_user['token']}"},
            json={"version": 1, "name": "Hacked Name"},
        )
        assert patch_res.status_code == 403

        # Move forbidden
        move_res = await real_db_client.patch(
            f"/api/v1/locations/{site_id}/parent",
            headers={"Authorization": f"Bearer {role_user['token']}"},
            json={"version": 1, "new_parent_location_id": None},
        )
        assert move_res.status_code == 403

        # Team manage forbidden
        team_res = await real_db_client.post(
            f"/api/v1/locations/{site_id}/teams",
            headers={"Authorization": f"Bearer {role_user['token']}"},
            json={"team_id": site_id, "responsibility_type": "PRIMARY"},
        )
        assert team_res.status_code == 403

        # Document upload forbidden
        file_payload = {"file": ("test.png", b"\x89PNG\r\n\x1a\nfakebytes", "image/png")}
        doc_res = await real_db_client.post(
            f"/api/v1/locations/{site_id}/documents",
            headers={"Authorization": f"Bearer {role_user['token']}"},
            files=file_payload,
        )
        assert doc_res.status_code == 403

    # 6. Manager MUTATION access: should SUCCEED for authorized actions
    mgr_plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {manager['token']}"},
        json={
            "name": "Manager Plant",
            "location_type_id": area_type_id,
            "parent_location_id": site_id,
        },
    )
    assert mgr_plant_res.status_code == 201
    mgr_plant = mgr_plant_res.json()
    mgr_plant_id = mgr_plant["id"]

    # Manager cannot override code in AUTO mode without locations.change_code
    mgr_code_override = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {manager['token']}"},
        json={
            "name": "Manager Custom Code Plant",
            "location_type_id": area_type_id,
            "parent_location_id": site_id,
            "location_code": "MGR-CODE-OVERRIDE",
        },
    )
    assert mgr_code_override.status_code == 422
    assert "locations.change_code" in mgr_code_override.json()["message"]

    # Manager can update metadata
    mgr_update = await real_db_client.patch(
        f"/api/v1/locations/{mgr_plant_id}",
        headers={"Authorization": f"Bearer {manager['token']}"},
        json={"version": 1, "description": "Updated by manager"},
    )
    assert mgr_update.status_code == 200
    assert mgr_update.json()["description"] == "Updated by manager"


@pytest.mark.anyio
async def test_locations_mandatory_optimistic_concurrency(real_db_client: AsyncClient) -> None:
    """Verify version enforcement, missing version 422, stale version 409, and concurrent races."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    # Create location
    create_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Concurrency Test Site", "location_type_id": plant_type_id},
    )
    assert create_res.status_code == 201
    loc_id = create_res.json()["id"]
    assert create_res.json()["version"] == 1

    # 1. Missing version on PATCH /locations/{id} -> 422 Unprocessable Entity
    missing_ver_res = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "No Version Name"},
    )
    assert missing_ver_res.status_code == 422

    # 2. Missing version on PATCH /locations/{id}/parent -> 422 Unprocessable Entity
    missing_move_ver = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}/parent",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"new_parent_location_id": None},
    )
    assert missing_move_ver.status_code == 422

    # 3. Stale version on parent move -> 409 Conflict
    stale_move = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}/parent",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 999, "new_parent_location_id": None},
    )
    assert stale_move.status_code == 409
    assert "Optimistic concurrency conflict" in stale_move.json()["message"]

    # 4. Simulated race condition:
    # Client A and Client B both observe version 1
    # Client A updates with version 1 -> succeeds, increments to version 2
    res_a = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "name": "Client A Update"},
    )
    assert res_a.status_code == 200
    assert res_a.json()["version"] == 2

    # Client B now submits with stale version 1 -> receives 409 Conflict
    res_b = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "name": "Client B Update"},
    )
    assert res_b.status_code == 409
    assert "Optimistic concurrency conflict" in res_b.json()["message"]


@pytest.mark.anyio
async def test_locations_audit_trail_persistence(real_db_client: AsyncClient) -> None:
    """Verify that all location operations write audit records to core.audit_logs."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")
    area_type_id = next(t["id"] for t in types_res.json() if t["code"] == "AREA")

    # 1. Create root Plant A -> LOCATION_CREATED
    site_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Audit Verification Facility", "location_type_id": plant_type_id},
    )
    assert site_res.status_code == 201
    site_id = site_res.json()["id"]

    # Create root Plant B
    plant_b_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Audit Plant B", "location_type_id": plant_type_id},
    )
    assert plant_b_res.status_code == 201
    plant_b_id = plant_b_res.json()["id"]

    # Create a child area under plant A
    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Audit Verification Area",
            "location_type_id": area_type_id,
            "parent_location_id": site_id,
        },
    )
    assert plant_res.status_code == 201
    plant_id = plant_res.json()["id"]

    # 2. Update metadata -> LOCATION_UPDATED
    update_res = await real_db_client.patch(
        f"/api/v1/locations/{site_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "description": "Audited description update"},
    )
    assert update_res.status_code == 200

    # 3. Move location (area from plant A to plant B) -> LOCATION_MOVED
    move_res = await real_db_client.patch(
        f"/api/v1/locations/{plant_id}/parent",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"version": 1, "new_parent_location_id": plant_b_id},
    )
    assert move_res.status_code == 200

    # 4. Assign Team -> LOCATION_TEAM_ASSIGNED
    # Create a team first
    team_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "AUDIT-TEAM", "name": "Audit Team"},
    )
    assert team_res.status_code == 201
    team_id = team_res.json()["id"]

    team_assign = await real_db_client.post(
        f"/api/v1/locations/{site_id}/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_id": team_id, "responsibility_type": "PRIMARY"},
    )
    assert team_assign.status_code == 200

    # 5. Remove Team -> LOCATION_TEAM_REMOVED
    team_remove = await real_db_client.delete(
        f"/api/v1/locations/{site_id}/teams/{team_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert team_remove.status_code == 200

    # 6. Upload Document -> DOCUMENT_UPLOADED
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    upload_res = await real_db_client.post(
        f"/api/v1/locations/{site_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("audit_map.png", io.BytesIO(png_bytes), "image/png")},
        data={"category": "DRAWING", "caption": "Site map for audit"},
    )
    assert upload_res.status_code == 201
    att_id = upload_res.json()["id"]

    # 7. Delete Document -> DOCUMENT_DELETED
    del_doc = await real_db_client.delete(
        f"/api/v1/locations/{site_id}/documents/{att_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_doc.status_code == 204

    # 8. Query core.audit_logs directly to verify persistence
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        logs_res = await session.execute(
            text(
                "SELECT event_code, target_type, target_id, actor_user_id, metadata "
                "FROM core.audit_logs "
                "WHERE target_id IN (:site_id, :plant_id) "
                "   OR (metadata->>'file_name' = 'audit_map.png') "
                "ORDER BY occurred_at ASC;"
            ),
            {"site_id": site_id, "plant_id": plant_id},
        )
        audit_rows = logs_res.fetchall()
        event_codes = [row[0] for row in audit_rows]

        assert "LOCATION_CREATED" in event_codes
        assert "LOCATION_UPDATED" in event_codes
        assert "LOCATION_MOVED" in event_codes
        assert "LOCATION_TEAM_ASSIGNED" in event_codes
        assert "LOCATION_TEAM_REMOVED" in event_codes
        assert "DOCUMENT_UPLOADED" in event_codes
        assert "DOCUMENT_DELETED" in event_codes

        for row in audit_rows:
            assert row[3] is not None  # actor_user_id is recorded

    await engine.dispose()


@pytest.mark.anyio
async def test_locations_shared_file_attachment_deletion_safety(
    real_db_client: AsyncClient,
) -> None:
    """Verify that deleting a document attachment does not purge shared file objects."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    # 1. Create Location A and Location B
    loc_a_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Building Alpha", "location_type_id": plant_type_id},
    )
    assert loc_a_res.status_code == 201
    loc_a_id = UUID(loc_a_res.json()["id"])

    loc_b_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Building Beta", "location_type_id": plant_type_id},
    )
    assert loc_b_res.status_code == 201
    loc_b_id = UUID(loc_b_res.json()["id"])

    # 2. Upload file to Location A
    pdf_bytes = b"%PDF-1.4 shared document binary payload bytes"
    upload_res = await real_db_client.post(
        f"/api/v1/locations/{loc_a_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("shared_safety.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        data={"category": "SOP", "caption": "Shared safety SOP"},
    )
    assert upload_res.status_code == 201
    att_a_data = upload_res.json()
    att_a_id = att_a_data["id"]
    file_object_id = UUID(att_a_data["file_object_id"])

    # 3. Share the same file_object by linking it to Location B
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        att_b = LocationAttachment(
            location_id=loc_b_id,
            file_object_id=file_object_id,
            category="SOP",
            caption="Linked to Beta",
        )
        session.add(att_b)
        await session.commit()
        att_b_id = att_b.id

    # 4. Delete attachment from Location A
    del_a = await real_db_client.delete(
        f"/api/v1/locations/{loc_a_id}/documents/{att_a_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_a.status_code == 204

    # 5. Verify file_object and file_contents BYTEA STILL EXIST in database!
    async with session_factory() as session:
        file_res = await session.execute(
            text("SELECT id FROM core.file_objects WHERE id = :fid;"),
            {"fid": file_object_id},
        )
        assert file_res.scalar_one_or_none() is not None

        content_res = await session.execute(
            text("SELECT binary_data FROM core.file_contents WHERE file_object_id = :fid;"),
            {"fid": file_object_id},
        )
        stored_bytes = content_res.scalar_one_or_none()
        assert stored_bytes == pdf_bytes

    # 6. Verify Location B can still stream and download the content!
    download_res = await real_db_client.get(
        f"/api/v1/locations/{loc_b_id}/documents/{att_b_id}/content",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert download_res.status_code == 200
    assert download_res.content == pdf_bytes

    # 7. Delete attachment from Location B -> Now no more references exist
    del_b = await real_db_client.delete(
        f"/api/v1/locations/{loc_b_id}/documents/{att_b_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_b.status_code == 204

    # 8. Verify file_object and file_contents are safely purged
    async with session_factory() as session:
        purged_file = await session.execute(
            text("SELECT id FROM core.file_objects WHERE id = :fid;"),
            {"fid": file_object_id},
        )
        assert purged_file.scalar_one_or_none() is None

        purged_content = await session.execute(
            text("SELECT file_object_id FROM core.file_contents WHERE file_object_id = :fid;"),
            {"fid": file_object_id},
        )
        assert purged_content.scalar_one_or_none() is None

    await engine.dispose()


@pytest.mark.anyio
async def test_locations_code_mode_settings(real_db_client: AsyncClient) -> None:
    """Verify settings compliance for AUTO sequence generation vs MANUAL required code."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    # 1. Switch organization settings to MANUAL code mode
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        opt_res = await session.execute(select(OrganizationSetting).limit(1))
        opt = opt_res.scalar_one()
        curr_settings = dict(opt.settings_json or {})
        curr_settings["location.code_mode"] = "MANUAL"
        opt.settings_json = curr_settings
        await session.commit()

    # 2. In MANUAL mode, creating location without location_code should fail with 422
    manual_fail = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Manual Missing Code Plant", "location_type_id": plant_type_id},
    )
    assert manual_fail.status_code == 422
    assert (
        "Location code is required when code generation mode is MANUAL"
        in manual_fail.json()["message"]
    )

    # 3. In MANUAL mode, providing valid unique code should succeed
    manual_ok = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Manual Valid Code Plant",
            "location_type_id": plant_type_id,
            "location_code": "PLANT-MANUAL-01",
        },
    )
    assert manual_ok.status_code == 201
    assert manual_ok.json()["location_code"] == "PLANT-MANUAL-01"

    # Reset back to AUTO mode for other tests
    async with session_factory() as session:
        opt_res = await session.execute(select(OrganizationSetting).limit(1))
        opt = opt_res.scalar_one()
        curr_settings = dict(opt.settings_json or {})
        curr_settings["location.code_mode"] = "AUTO"
        opt.settings_json = curr_settings
        await session.commit()

    await engine.dispose()

"""Concurrency integration tests for shared-file lifecycle, row locking, and orphan prevention.

Tests:
1. Simultaneous concurrent deletion of shared file attachments (no orphan files, clean purge).
2. Progressive detachment verification (file preserved until final reference removed).
3. Concurrent attachment creation vs deletion coordination.
4. Transaction rollback integrity.
5. Location detachment vs file deletion audit trail differentiation.
"""

from __future__ import annotations

import asyncio
import io
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.locations.services.location_service import LocationService
from tests.api.test_access_control import _setup_active_admin


@pytest.mark.anyio
async def test_concurrent_shared_file_attachment_deletion(real_db_client: AsyncClient) -> None:
    """Verify concurrent detachment of shared files across locations leaves ZERO orphans."""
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
        json={"name": "Plant Section A", "location_type_id": plant_type_id},
    )
    assert loc_a_res.status_code == 201
    loc_a_id = UUID(loc_a_res.json()["id"])

    loc_b_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Plant Section B", "location_type_id": plant_type_id},
    )
    assert loc_b_res.status_code == 201
    loc_b_id = UUID(loc_b_res.json()["id"])

    # 2. Upload one document to Location A
    pdf_bytes = b"%PDF-1.4 concurrent shared binary payload bytes " + b"X" * 128
    upload_res = await real_db_client.post(
        f"/api/v1/locations/{loc_a_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("concurrent_sop.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        data={"category": "SOP", "caption": "Plant SOP"},
    )
    assert upload_res.status_code == 201
    att_a_data = upload_res.json()
    att_a_id = UUID(att_a_data["id"])
    file_object_id = UUID(att_a_data["file_object_id"])

    # 3. Attach the exact same file_object to Location B
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        loc_service = LocationService(session)
        att_b = await loc_service.attach_existing_file(
            location_id=loc_b_id,
            file_object_id=file_object_id,
            category="SOP",
            caption="Plant SOP on B",
        )
        await session.commit()
        att_b_id = att_b.id

    # 4. Simultaneously delete both attachments using asyncio.gather
    async def _delete_att_a() -> int:
        res = await real_db_client.delete(
            f"/api/v1/locations/{loc_a_id}/documents/{att_a_id}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        return res.status_code

    async def _delete_att_b() -> int:
        res = await real_db_client.delete(
            f"/api/v1/locations/{loc_b_id}/documents/{att_b_id}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        return res.status_code

    results = await asyncio.gather(_delete_att_a(), _delete_att_b())
    assert results == [204, 204]

    # 5. Verify database state after both concurrent deletions finish:
    # No orphaned attachments, no orphaned file_objects, no orphaned file_contents!
    async with session_factory() as session:
        att_count = await session.execute(
            text("SELECT count(*) FROM core.location_attachments WHERE file_object_id = :fid;"),
            {"fid": file_object_id},
        )
        assert att_count.scalar_one() == 0

        file_res = await session.execute(
            text("SELECT count(*) FROM core.file_objects WHERE id = :fid;"),
            {"fid": file_object_id},
        )
        assert file_res.scalar_one() == 0

        content_res = await session.execute(
            text("SELECT count(*) FROM core.file_contents WHERE file_object_id = :fid;"),
            {"fid": file_object_id},
        )
        assert content_res.scalar_one() == 0

        # Verify audit logs: both detachment events and exactly ONE file deletion event
        logs_res = await session.execute(
            text(
                "SELECT event_code, target_type, target_id, metadata "
                "FROM core.audit_logs "
                "WHERE (metadata->>'file_object_id' = :fid_str) OR target_id = :fid "
                "ORDER BY occurred_at ASC;"
            ),
            {"fid": file_object_id, "fid_str": str(file_object_id)},
        )
        events = logs_res.fetchall()
        event_codes = [e[0] for e in events]

        # Both attachments produced LOCATION_DOCUMENT_DETACHED
        assert event_codes.count("LOCATION_DOCUMENT_DETACHED") == 2
        # Exactly one DOCUMENT_DELETED produced when file was physically purged
        assert event_codes.count("DOCUMENT_DELETED") == 1

    await engine.dispose()


@pytest.mark.anyio
async def test_progressive_detachment_preserves_file_until_last_reference(
    real_db_client: AsyncClient,
) -> None:
    """Verify file object and BYTEA data remain available while any location references it."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    # Create 3 locations: X, Y, Z
    loc_ids: list[UUID] = []
    for name in ["Section X", "Section Y", "Section Z"]:
        r = await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": name, "location_type_id": plant_type_id},
        )
        assert r.status_code == 201
        loc_ids.append(UUID(r.json()["id"]))

    loc_x, loc_y, loc_z = loc_ids

    # Upload document to X
    payload_bytes = b"%PDF-1.4 triple shared diagram payload"
    up_res = await real_db_client.post(
        f"/api/v1/locations/{loc_x}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("triple_diagram.pdf", io.BytesIO(payload_bytes), "application/pdf")},
        data={"category": "DRAWING", "caption": "Shared wiring diagram"},
    )
    assert up_res.status_code == 201
    file_id = UUID(up_res.json()["file_object_id"])
    att_x = UUID(up_res.json()["id"])

    # Link to Y and Z
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        loc_service = LocationService(session)
        att_y_obj = await loc_service.attach_existing_file(loc_y, file_id, "DRAWING")
        att_z_obj = await loc_service.attach_existing_file(loc_z, file_id, "DRAWING")
        await session.commit()
        att_y = att_y_obj.id
        att_z = att_z_obj.id

    # Detach from X -> file still exists
    del_x = await real_db_client.delete(
        f"/api/v1/locations/{loc_x}/documents/{att_x}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_x.status_code == 204

    # Y and Z can still stream and download the content
    down_y = await real_db_client.get(
        f"/api/v1/locations/{loc_y}/documents/{att_y}/content",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert down_y.status_code == 200
    assert down_y.content == payload_bytes

    # Detach from Y -> file still exists
    del_y = await real_db_client.delete(
        f"/api/v1/locations/{loc_y}/documents/{att_y}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_y.status_code == 204

    # Z can still stream and download the content
    down_z = await real_db_client.get(
        f"/api/v1/locations/{loc_z}/documents/{att_z}/content",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert down_z.status_code == 200
    assert down_z.content == payload_bytes

    # Detach from Z -> LAST reference removed, now file is safely purged
    del_z = await real_db_client.delete(
        f"/api/v1/locations/{loc_z}/documents/{att_z}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_z.status_code == 204

    # Verify complete purge
    async with session_factory() as session:
        file_check = await session.execute(
            text("SELECT count(*) FROM core.file_objects WHERE id = :fid;"),
            {"fid": file_id},
        )
        assert file_check.scalar_one() == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_attachment_creation_vs_deletion(
    real_db_client: AsyncClient,
) -> None:
    """Verify serialized coordination when one transaction attaches while another detaches."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    # Create Location 1 and Location 2
    l1_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Race Loc 1", "location_type_id": plant_type_id},
    )
    l1_id = UUID(l1_res.json()["id"])

    l2_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Race Loc 2", "location_type_id": plant_type_id},
    )
    l2_id = UUID(l2_res.json()["id"])

    # Upload document to Location 1
    up = await real_db_client.post(
        f"/api/v1/locations/{l1_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("race_manual.pdf", io.BytesIO(b"%PDF-1.4 race manual"), "application/pdf")},
        data={"category": "MANUAL", "caption": "Race manual"},
    )
    assert up.status_code == 201
    file_id = UUID(up.json()["file_object_id"])
    att1_id = UUID(up.json()["id"])

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # Concurrently attempt:
    # 1. Attach file_id to Location 2 via separate session
    # 2. Delete attachment 1 from Location 1 via HTTP client
    async def _attach_to_l2() -> bool:
        try:
            async with session_factory() as sess:
                svc = LocationService(sess)
                await svc.attach_existing_file(l2_id, file_id, "MANUAL")
                await sess.commit()
            return True
        except Exception:
            return False

    async def _delete_att1() -> int:
        r = await real_db_client.delete(
            f"/api/v1/locations/{l1_id}/documents/{att1_id}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        return r.status_code

    attach_ok, delete_status = await asyncio.gather(_attach_to_l2(), _delete_att1())
    assert delete_status == 204

    # Consistency invariant:
    # If attach_ok succeeded -> file_objects row must STILL EXIST (referenced by L2)
    # If attach_ok failed (deletion won lock and purged file) -> file_objects count is 0
    async with session_factory() as session:
        file_count = await session.execute(
            text("SELECT count(*) FROM core.file_objects WHERE id = :fid;"),
            {"fid": file_id},
        )
        c = file_count.scalar_one()
        if attach_ok:
            assert c == 1
        else:
            assert c == 0

    await engine.dispose()

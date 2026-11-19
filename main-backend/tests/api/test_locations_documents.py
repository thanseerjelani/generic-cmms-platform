"""Integration tests for Location Document Attachments using centralized BYTEA storage."""

from __future__ import annotations

import hashlib

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from tests.api.test_access_control import _setup_active_admin

VALID_PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"


@pytest.mark.anyio
async def test_location_document_attachments_lifecycle(real_db_client: AsyncClient) -> None:
    """Verify document upload, metadata listing, BYTEA streaming, and cascading purge."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Create Location
    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    loc_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Documentation Plant",
            "location_type_id": plant_type_id,
            "location_code": "PLANT-DOCS",
        },
    )
    assert loc_res.status_code == 201
    loc_id = loc_res.json()["id"]

    # 2. Upload PDF Document
    upload_res = await real_db_client.post(
        f"/api/v1/locations/{loc_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("blueprint.pdf", VALID_PDF, "application/pdf")},
        data={"category": "DRAWING", "caption": "Facility architectural layout", "sort_order": "1"},
    )
    assert upload_res.status_code == 201
    att_data = upload_res.json()
    att_id = att_data["id"]
    file_id = att_data["file_object_id"]
    expected_sha = hashlib.sha256(VALID_PDF).hexdigest()

    assert att_data["file_name"] == "blueprint.pdf"
    assert att_data["content_type"] == "application/pdf"
    assert att_data["checksum_sha256"] == expected_sha
    assert att_data["category"] == "DRAWING"
    assert att_data["caption"] == "Facility architectural layout"

    # 3. Verify BYTEA persistence in PostgreSQL directly
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        content_res = await session.execute(
            text("SELECT binary_data FROM core.file_contents WHERE file_object_id = :fid"),
            {"fid": file_id},
        )
        row = content_res.fetchone()
        assert row is not None
        assert bytes(row[0]) == VALID_PDF
    await engine.dispose()

    # 4. List documents - verify binary_data is NOT returned
    list_res = await real_db_client.get(
        f"/api/v1/locations/{loc_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert list_res.status_code == 200
    docs = list_res.json()
    assert len(docs) == 1
    assert "binary_data" not in docs[0]

    # 5. Download document content (BYTEA stream)
    dl_res = await real_db_client.get(
        f"/api/v1/locations/{loc_id}/documents/{att_id}/content",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert dl_res.status_code == 200
    assert dl_res.content == VALID_PDF
    assert dl_res.headers["content-type"] == "application/pdf"
    assert 'inline; filename="blueprint.pdf"' in dl_res.headers["content-disposition"]

    # 6. Unauthenticated caller cannot download -> 401
    unauth_dl = await real_db_client.get(
        f"/api/v1/locations/{loc_id}/documents/{att_id}/content"
    )
    assert unauth_dl.status_code == 401

    # 7. Delete document attachment
    del_res = await real_db_client.delete(
        f"/api/v1/locations/{loc_id}/documents/{att_id}",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert del_res.status_code == 204

    # Verify attachment is gone
    refreshed_list = await real_db_client.get(
        f"/api/v1/locations/{loc_id}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert len(refreshed_list.json()) == 0

    # Verify file object and BYTEA content were purged (no other attachments reference it)
    async with session_factory() as session:
        check_f = await session.execute(
            text("SELECT count(*) FROM core.file_objects WHERE id = :fid"),
            {"fid": file_id},
        )
        assert check_f.scalar_one() == 0

        check_c = await session.execute(
            text("SELECT count(*) FROM core.file_contents WHERE file_object_id = :fid"),
            {"fid": file_id},
        )
        assert check_c.scalar_one() == 0
    await engine.dispose()


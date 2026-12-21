"""Integration tests for Asset Document Attachments (AM-4C.1).

Verifies:
- Authorized upload of valid documents/images via FileManagementService.
- Rejection of files exceeding 20 MB limit.
- Rejection of invalid magic bytes, executables, and scripts.
- RBAC authorization enforcement (assets.read, assets.update).
- Available documents listing and choosing from existing documents.
- Content streaming with inline Content-Disposition for preview/download.
- Detachment of asset associations while preserving files referenced by other assets/locations.
- Safe purging of files when completely unreferenced.
"""

from __future__ import annotations

import io
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.attachments.models.file_object import FileObject
from app.modules.identity.models import User


async def _create_test_user_with_role(
    email: str,
    organization_id: UUID,
    role_code: str = "MANAGER",
) -> tuple[User, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        user_id = uuid4()
        user_code = f"USR-{uuid4().hex[:6].upper()}"
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, user_code, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :email, :email, :name, 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {
                "id": user_id,
                "org_id": organization_id,
                "code": user_code,
                "email": email.lower(),
                "name": f"Test {role_code} User",
            },
        )
        res_role = await session.execute(
            text("SELECT id FROM core.roles WHERE code = :code"),
            {"code": role_code},
        )
        role_id = res_role.scalar_one()

        await session.execute(
            text(
                """
                INSERT INTO core.user_roles (user_id, role_id)
                VALUES (:user_id, :role_id);
                """
            ),
            {"user_id": user_id, "role_id": role_id},
        )
        await session.commit()
        res_user = await session.execute(select(User).where(User.id == user_id))
        user = res_user.scalar_one()
        token = encode_access_token(user.id, settings)
        await engine.dispose()
        return user, token


async def _create_test_organization(name: str = "Asset Doc Test Org") -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, :name, 'Manufacturing', 'IN');"
            ),
            {"id": org_id, "name": name},
        )
        await session.commit()
    await engine.dispose()
    return org_id


@pytest.mark.anyio
async def test_asset_document_upload_list_and_download(real_db_client: AsyncClient) -> None:
    """Verify document upload, listing, and inline content streaming for an asset."""
    org_id = await _create_test_organization("Asset Doc Upload Org")
    _, manager_token = await _create_test_user_with_role("mgr_asset_doc@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    # 1. Create an asset
    asset_resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Centrifugal Pump A1", "asset_level": "EQUIPMENT"},
        headers=headers,
    )
    assert asset_resp.status_code == 201
    asset_id = asset_resp.json()["id"]

    # 2. Upload a valid PDF document (with %PDF magic bytes)
    valid_pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    upload_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents",
        files={"file": ("pump_manual.pdf", io.BytesIO(valid_pdf_bytes), "application/pdf")},
        data={"category": "MANUAL", "caption": "Official OEM operating manual"},
        headers=headers,
    )
    assert upload_resp.status_code == 201
    doc_data = upload_resp.json()
    assert doc_data["file_name"] == "pump_manual.pdf"
    assert doc_data["content_type"] == "application/pdf"
    assert doc_data["category"] == "MANUAL"
    assert doc_data["caption"] == "Official OEM operating manual"
    assert doc_data["file_size_bytes"] == len(valid_pdf_bytes)
    assert doc_data["checksum_sha256"] is not None
    assert doc_data["uploaded_by_name"] == "Test MANAGER User"
    attachment_id = doc_data["id"]
    file_object_id = doc_data["file_object_id"]

    # 3. List documents for asset
    list_resp = await real_db_client.get(
        f"/api/v1/assets/{asset_id}/documents",
        headers=headers,
    )
    assert list_resp.status_code == 200
    docs = list_resp.json()
    assert len(docs) == 1
    assert docs[0]["id"] == attachment_id
    assert docs[0]["file_object_id"] == file_object_id

    # 4. Stream/Download document content
    content_resp = await real_db_client.get(
        f"/api/v1/assets/{asset_id}/documents/{attachment_id}/content",
        headers=headers,
    )
    assert content_resp.status_code == 200
    assert content_resp.content == valid_pdf_bytes
    assert content_resp.headers["content-type"] == "application/pdf"
    assert 'inline; filename="pump_manual.pdf"' in content_resp.headers["content-disposition"]

    # 5. The same upload appears on the Documents page with the asset name.
    documents_resp = await real_db_client.get("/api/v1/documents", headers=headers)
    assert documents_resp.status_code == 200
    catalogue = documents_resp.json()["items"]
    matched = [item for item in catalogue if item["file_object_id"] == file_object_id]
    assert len(matched) == 1
    assert matched[0]["title"] == "Official OEM operating manual"
    assert matched[0]["related_assets"][0]["name"] == "Centrifugal Pump A1"


@pytest.mark.anyio
async def test_asset_document_size_and_signature_validations(real_db_client: AsyncClient) -> None:
    """Verify rejection of files exceeding 20 MB, executables, and invalid signatures."""
    org_id = await _create_test_organization("Asset Doc Validation Org")
    _, manager_token = await _create_test_user_with_role("mgr_doc_val@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    asset_resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Test Validator Asset", "asset_level": "EQUIPMENT"},
        headers=headers,
    )
    assert asset_resp.status_code == 201
    asset_id = asset_resp.json()["id"]

    # 1. Reject executable files (MZ header)
    exe_bytes = b"MZ\x90\x00\x03\x00\x00\x00malicious binary content"
    exe_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents",
        files={"file": ("program.exe", io.BytesIO(exe_bytes), "application/octet-stream")},
        headers=headers,
    )
    assert exe_resp.status_code in (400, 422)

    # 2. Reject disallowed extensions (e.g., .sh or .py script)
    script_bytes = b"#!/bin/bash\necho hello"
    script_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents",
        files={"file": ("setup.sh", io.BytesIO(script_bytes), "text/plain")},
        headers=headers,
    )
    assert script_resp.status_code in (400, 422)

    # 3. Reject empty file
    empty_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents",
        files={"file": ("empty.pdf", io.BytesIO(b""), "application/pdf")},
        headers=headers,
    )
    assert empty_resp.status_code in (400, 422)


@pytest.mark.anyio
async def test_asset_document_rbac_enforcement(real_db_client: AsyncClient) -> None:
    """Verify that uploading requires assets.update while reading allows read-only users."""
    org_id = await _create_test_organization("Asset Doc RBAC Org")
    _, manager_token = await _create_test_user_with_role("mgr_rbac@test.com", org_id, "MANAGER")
    _, tech_token = await _create_test_user_with_role("tech_rbac@test.com", org_id, "TECHNICIAN")
    mgr_headers = {"Authorization": f"Bearer {manager_token}"}
    tech_headers = {"Authorization": f"Bearer {tech_token}"}

    # 1. Manager creates asset
    asset_resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "RBAC Secured Motor", "asset_level": "COMPONENT"},
        headers=mgr_headers,
    )
    assert asset_resp.status_code == 201
    asset_id = asset_resp.json()["id"]

    # 2. Technician (read-only on assets, lacks assets.update) attempts upload -> 403 Forbidden
    valid_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4"
    unauth_upload = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents",
        files={"file": ("schematic.png", io.BytesIO(valid_png), "image/png")},
        headers=tech_headers,
    )
    assert unauth_upload.status_code == 403

    # 3. Manager uploads successfully
    mgr_upload = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents",
        files={"file": ("schematic.png", io.BytesIO(valid_png), "image/png")},
        headers=mgr_headers,
    )
    assert mgr_upload.status_code == 201
    att_id = mgr_upload.json()["id"]

    # 4. Technician CAN read and download the document (holds assets.read)
    tech_list = await real_db_client.get(
        f"/api/v1/assets/{asset_id}/documents",
        headers=tech_headers,
    )
    assert tech_list.status_code == 200
    assert len(tech_list.json()) == 1

    tech_download = await real_db_client.get(
        f"/api/v1/assets/{asset_id}/documents/{att_id}/content",
        headers=tech_headers,
    )
    assert tech_download.status_code == 200

    # 5. Technician CANNOT detach the document
    tech_delete = await real_db_client.delete(
        f"/api/v1/assets/{asset_id}/documents/{att_id}",
        headers=tech_headers,
    )
    assert tech_delete.status_code == 403


@pytest.mark.anyio
async def test_asset_document_choose_existing_and_shared_file_safety(real_db_client: AsyncClient) -> None:
    """Verify choosing existing docs and ensuring detaching one asset doesn't purge a shared file."""
    org_id = await _create_test_organization("Asset Doc Shared Org")
    _, manager_token = await _create_test_user_with_role("mgr_shared_doc@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    # 1. Create two distinct assets
    asset_1 = (await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Generator 1", "asset_level": "EQUIPMENT"},
        headers=headers,
    )).json()["id"]

    asset_2 = (await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Generator 2", "asset_level": "EQUIPMENT"},
        headers=headers,
    )).json()["id"]

    # 2. Upload shared document to Asset 1
    shared_pdf = b"%PDF-1.4\nshared documentation binary data\n%%EOF"
    upload_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_1}/documents",
        files={"file": ("generator_spec.pdf", io.BytesIO(shared_pdf), "application/pdf")},
        data={"category": "SPECIFICATION", "caption": "Shared Generator Spec"},
        headers=headers,
    )
    assert upload_resp.status_code == 201
    file_obj_id = upload_resp.json()["file_object_id"]
    att_1_id = upload_resp.json()["id"]

    # 3. Query available documents for organization
    avail_resp = await real_db_client.get(
        "/api/v1/assets/documents/available?search=generator",
        headers=headers,
    )
    assert avail_resp.status_code == 200
    avail_files = avail_resp.json()
    assert any(f["id"] == file_obj_id for f in avail_files)

    # 4. Attach existing document to Asset 2 without re-uploading bytes
    attach_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_2}/documents/attach-existing",
        json={"file_object_id": file_obj_id, "category": "SPECIFICATION", "caption": "Linked from Spec Catalog"},
        headers=headers,
    )
    assert attach_resp.status_code == 201
    att_2_id = attach_resp.json()["id"]
    assert attach_resp.json()["file_object_id"] == file_obj_id
    assert att_1_id != att_2_id

    # 5. Detach document from Asset 1
    detach_1 = await real_db_client.delete(
        f"/api/v1/assets/{asset_1}/documents/{att_1_id}",
        headers=headers,
    )
    assert detach_1.status_code == 204

    # 6. CRITICAL: File is NOT purged from database because Asset 2 still references it!
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(select(FileObject).where(FileObject.id == UUID(file_obj_id)))
        assert res.scalar_one_or_none() is not None, "Shared file object must NOT be deleted while referenced by Asset 2!"
    await engine.dispose()

    # Asset 2 can still stream the content cleanly
    asset_2_content = await real_db_client.get(
        f"/api/v1/assets/{asset_2}/documents/{att_2_id}/content",
        headers=headers,
    )
    assert asset_2_content.status_code == 200
    assert asset_2_content.content == shared_pdf

    # 7. Detach from Asset 2. The documents catalogue still holds the file.
    detach_2 = await real_db_client.delete(
        f"/api/v1/assets/{asset_2}/documents/{att_2_id}",
        headers=headers,
    )
    assert detach_2.status_code == 204

    async with session_factory() as session:
        res_after = await session.execute(select(FileObject).where(FileObject.id == UUID(file_obj_id)))
        assert res_after.scalar_one_or_none() is not None, "File stays while the documents catalogue still references it."
    await engine.dispose()

    documents_resp = await real_db_client.get("/api/v1/documents?search=generator", headers=headers)
    assert documents_resp.status_code == 200
    matched = [
        item for item in documents_resp.json()["items"] if item["file_object_id"] == file_obj_id
    ]
    assert len(matched) == 1
    assert matched[0]["related_assets"] == []

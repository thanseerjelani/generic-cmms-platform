"""Focused integration tests for MaintOps Inventory V1 — Stage I-4.

Covers:
1. Add, list, replace, and remove compatible Assets + audit logging.
2. Duplicate link handling (409 on POST, 422 on duplicate PUT payload).
3. Archived, inactive, and decommissioned Asset validation + cross-org denial.
4. Upload, list, preview/download, attach-existing, validation, and detach Material Documents.
5. Shared file reference protection across Materials and Assets (never purging referenced files).
6. Cross-organization isolation and file authorization boundaries.
7. Explicit RBAC verification for ADMIN, MANAGER, and unauthorized roles.
8. Stock-balance repository organization-scope hardening verification.
9. Migration 0023 downgrade/re-upgrade verification on cmms_test.

Runs strictly against ``cmms_test``; never touches ``generic_cmms`` or ``generic_cmms_v1``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.inventory.repositories.stock_repository import StockRepository

VALID_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc`\x00\x00\x00\x02\x00\x01H\xaf\xa4q"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


async def _create_org(name: str) -> UUID:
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


async def _create_user_with_role(email: str, org_id: UUID, role_code: str) -> tuple[UUID, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    user_id = uuid4()
    async with session_factory() as session:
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
                "org_id": org_id,
                "code": user_code,
                "email": email.lower(),
                "name": f"Stage I4 {role_code} User",
            },
        )
        role_id = (
            await session.execute(
                text(
                    "SELECT id FROM core.roles "
                    "WHERE code = :code AND is_system = TRUE AND organization_id IS NULL;"
                ),
                {"code": role_code},
            )
        ).scalar_one()
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
    await engine.dispose()
    token = encode_access_token(user_id, settings)
    return user_id, token


async def _create_asset(
    org_id: UUID,
    *,
    name: str,
    status: str = "ACTIVE",
    archived: bool = False,
    asset_level: str = "EQUIPMENT",
) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    asset_id = uuid4()
    asset_code = f"AST-{uuid4().hex[:8].upper()}"
    archived_at = datetime.now(timezone.utc) if archived else None
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.assets (
                    id, organization_id, asset_code, name, asset_level, status,
                    manufacturer, model, archived_at, created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :name, :level, :status,
                    'Grundfos', 'CR-15', :archived_at, now(), now()
                );
                """
            ),
            {
                "id": asset_id,
                "org_id": org_id,
                "code": asset_code,
                "name": name,
                "level": asset_level,
                "status": status,
                "archived_at": archived_at,
            },
        )
        await session.commit()
    await engine.dispose()
    return asset_id


async def _setup_material(
    client: AsyncClient,
    token: str,
    *,
    name: str = "Mechanical Shaft Seal",
) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}"}
    cat_res = await client.post(
        "/api/v1/inventory/categories",
        json={"name": f"Seals {uuid4().hex[:6]}"},
        headers=headers,
    )
    assert cat_res.status_code == 201, cat_res.text
    cat_id = cat_res.json()["id"]

    mat_res = await client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": name,
            "category_id": cat_id,
            "opening_stock_quantity": "10",
        },
        headers=headers,
    )
    assert mat_res.status_code == 201, mat_res.text
    return mat_res.json()


async def _fetch_audit_events(
    target_id: UUID,
    event_code: str | None = None,
) -> list[dict[str, Any]]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        if event_code is not None:
            res = await session.execute(
                text(
                    "SELECT event_code, actor_user_id, target_type, target_id, metadata "
                    "FROM core.audit_logs "
                    "WHERE target_id = :tid AND event_code = :code "
                    "ORDER BY occurred_at ASC;"
                ),
                {"tid": target_id, "code": event_code},
            )
        else:
            res = await session.execute(
                text(
                    "SELECT event_code, actor_user_id, target_type, target_id, metadata "
                    "FROM core.audit_logs "
                    "WHERE target_id = :tid "
                    "ORDER BY occurred_at ASC;"
                ),
                {"tid": target_id},
            )
        rows = [
            {
                "event_code": r.event_code,
                "actor_user_id": r.actor_user_id,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "metadata": r.metadata,
            }
            for r in res.all()
        ]
    await engine.dispose()
    return rows


@pytest.mark.asyncio
async def test_compatible_assets_add_list_replace_remove_and_audit(
    real_db_client: AsyncClient,
) -> None:
    """Verify full compatible-asset CRUD lifecycle, duplicate rejection, and audit logs."""
    org_id = await _create_org("Stage I4 Compat Assets Org")
    mgr_id, mgr_token = await _create_user_with_role("mgr_ca@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {mgr_token}"}

    mat = await _setup_material(real_db_client, mgr_token)
    mat_id = UUID(mat["id"])

    asset_active = await _create_asset(org_id, name="Cooling Pump 01", status="ACTIVE")
    asset_maint = await _create_asset(
        org_id, name="Cooling Pump 02", status="UNDER_MAINTENANCE"
    )
    asset_third = await _create_asset(org_id, name="Booster Pump 03", status="ACTIVE")

    # Initially empty
    empty_res = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
        headers=headers,
    )
    assert empty_res.status_code == 200
    assert empty_res.json() == {"items": [], "total": 0}

    # Add ACTIVE asset with note
    add1 = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
        json={"asset_id": str(asset_active), "compatibility_note": "  Primary drive-end seal  "},
        headers=headers,
    )
    assert add1.status_code == 201, add1.text
    add1_body = add1.json()
    assert add1_body["asset_id"] == str(asset_active)
    assert add1_body["asset_name"] == "Cooling Pump 01"
    assert add1_body["asset_status"] == "ACTIVE"
    assert add1_body["is_archived"] is False
    assert add1_body["compatibility_note"] == "Primary drive-end seal"
    assert add1_body["created_by_user_id"] == str(mgr_id)

    # Duplicate link rejected with 409
    dup = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
        json={"asset_id": str(asset_active)},
        headers=headers,
    )
    assert dup.status_code == 409

    # Add UNDER_MAINTENANCE asset (eligible)
    add2 = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
        json={"asset_id": str(asset_maint)},
        headers=headers,
    )
    assert add2.status_code == 201

    # List returns both
    list_res = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
        headers=headers,
    )
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 2

    # Atomic PUT replaces set: retains asset_active with updated note, drops asset_maint, adds third
    put_res = await real_db_client.put(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
        json={
            "items": [
                {"asset_id": str(asset_active), "compatibility_note": "Updated note"},
                {"asset_id": str(asset_third), "compatibility_note": "Secondary pump"},
            ]
        },
        headers=headers,
    )
    assert put_res.status_code == 200, put_res.text
    put_items = {item["asset_id"]: item for item in put_res.json()["items"]}
    assert set(put_items.keys()) == {str(asset_active), str(asset_third)}
    assert put_items[str(asset_active)]["compatibility_note"] == "Updated note"
    assert put_items[str(asset_third)]["compatibility_note"] == "Secondary pump"

    # Remove single compatible asset
    del_res = await real_db_client.delete(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets/{asset_third}",
        headers=headers,
    )
    assert del_res.status_code == 204

    # Deleting again -> 404
    del_missing = await real_db_client.delete(
        f"/api/v1/inventory/materials/{mat_id}/compatible-assets/{asset_third}",
        headers=headers,
    )
    assert del_missing.status_code == 404

    # Verify audit trail recorded all 3 actions
    events = await _fetch_audit_events(mat_id)
    event_codes = [e["event_code"] for e in events]
    assert event_codes.count("MATERIAL_COMPATIBLE_ASSET_ADDED") == 2
    assert event_codes.count("MATERIAL_COMPATIBLE_ASSETS_REPLACED") == 1
    assert event_codes.count("MATERIAL_COMPATIBLE_ASSET_REMOVED") == 1


@pytest.mark.asyncio
async def test_compatible_assets_ineligible_and_cross_org_denial(
    real_db_client: AsyncClient,
) -> None:
    """Verify archived/inactive/decommissioned asset rejection and strict org isolation."""
    org_a = await _create_org("Stage I4 Org A")
    org_b = await _create_org("Stage I4 Org B")
    _, token_a = await _create_user_with_role("mgr_a_ca@test.com", org_a, "MANAGER")
    _, token_b = await _create_user_with_role("mgr_b_ca@test.com", org_b, "MANAGER")
    h_a = {"Authorization": f"Bearer {token_a}"}
    h_b = {"Authorization": f"Bearer {token_b}"}

    mat_a = await _setup_material(real_db_client, token_a)
    mat_a_id = UUID(mat_a["id"])

    asset_active = await _create_asset(org_a, name="Active Comp", status="ACTIVE")
    asset_archived = await _create_asset(
        org_a, name="Archived Comp", status="ACTIVE", archived=True
    )
    asset_inactive = await _create_asset(org_a, name="Inactive Comp", status="INACTIVE")
    asset_decomm = await _create_asset(org_a, name="Decomm Comp", status="DECOMMISSIONED")
    asset_org_b = await _create_asset(org_b, name="Foreign Org Asset", status="ACTIVE")

    # Archived, INACTIVE, and DECOMMISSIONED rejected with 409
    for bad_asset_id in (asset_archived, asset_inactive, asset_decomm):
        res = await real_db_client.post(
            f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
            json={"asset_id": str(bad_asset_id)},
            headers=h_a,
        )
        assert res.status_code == 409, f"Expected 409 for {bad_asset_id}, got {res.status_code}"

    # Cross-org Asset link rejected with 404 (no existence leak)
    cross_add = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
        json={"asset_id": str(asset_org_b)},
        headers=h_a,
    )
    assert cross_add.status_code == 404

    # Atomic PUT with one valid + one inactive asset rejects all changes
    bad_put = await real_db_client.put(
        f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
        json={
            "items": [
                {"asset_id": str(asset_active)},
                {"asset_id": str(asset_inactive)},
            ]
        },
        headers=h_a,
    )
    assert bad_put.status_code == 409
    after_bad_put = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
        headers=h_a,
    )
    assert after_bad_put.json()["total"] == 0

    # Link valid asset, then archive it later -> listing shows is_archived=True and DELETE succeeds
    ok_add = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
        json={"asset_id": str(asset_active)},
        headers=h_a,
    )
    assert ok_add.status_code == 201

    # Org B cannot list, add, replace, or delete on Org A's material -> 404
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets", headers=h_b
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
            json={"asset_id": str(asset_org_b)},
            headers=h_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.put(
            f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
            json={"items": []},
            headers=h_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.delete(
            f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets/{asset_active}",
            headers=h_b,
        )
    ).status_code == 404

    # Archive the linked asset directly in DB and verify list + remove still work cleanly
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        await session.execute(
            text("UPDATE core.assets SET archived_at = now() WHERE id = :aid;"),
            {"aid": asset_active},
        )
        await session.commit()
    await engine.dispose()

    listed_archived = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets",
        headers=h_a,
    )
    assert listed_archived.status_code == 200
    assert listed_archived.json()["items"][0]["is_archived"] is True

    del_archived = await real_db_client.delete(
        f"/api/v1/inventory/materials/{mat_a_id}/compatible-assets/{asset_active}",
        headers=h_a,
    )
    assert del_archived.status_code == 204


@pytest.mark.asyncio
async def test_material_documents_upload_download_attach_existing_and_cross_org(
    real_db_client: AsyncClient,
) -> None:
    """Verify upload via FileManagementService, magic-byte validation, download, and org scope."""
    org_a = await _create_org("Stage I4 Docs Org A")
    org_b = await _create_org("Stage I4 Docs Org B")
    _, token_a = await _create_user_with_role("mgr_docs_a@test.com", org_a, "MANAGER")
    _, token_b = await _create_user_with_role("mgr_docs_b@test.com", org_b, "MANAGER")
    h_a = {"Authorization": f"Bearer {token_a}"}
    h_b = {"Authorization": f"Bearer {token_b}"}

    mat_a1 = await _setup_material(real_db_client, token_a, name="Seal Kit A1")
    mat_a2 = await _setup_material(real_db_client, token_a, name="Seal Kit A2")
    mat_b = await _setup_material(real_db_client, token_b, name="Foreign Seal Kit")
    mat_a1_id = UUID(mat_a1["id"])
    mat_a2_id = UUID(mat_a2["id"])
    mat_b_id = UUID(mat_b["id"])

    # 1. Invalid file extension and mismatched magic bytes rejected by FileManagementService (422)
    bad_ext = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents",
        files={"file": ("payload.exe", b"MZ\x90\x00", "application/octet-stream")},
        data={"document_type": "DATASHEET"},
        headers=h_a,
    )
    assert bad_ext.status_code == 422

    fake_pdf = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents",
        files={"file": ("spoof.pdf", b"not-a-real-pdf", "application/pdf")},
        data={"document_type": "DATASHEET"},
        headers=h_a,
    )
    assert fake_pdf.status_code == 422

    # 2. Valid PDF upload succeeds (201)
    up_pdf = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents",
        files={"file": ("seal-spec.pdf", VALID_PDF_BYTES, "application/pdf")},
        data={"document_type": "DATASHEET", "caption": "OEM Datasheet", "sort_order": "2"},
        headers=h_a,
    )
    assert up_pdf.status_code == 201, up_pdf.text
    pdf_doc = up_pdf.json()
    file_obj_id = UUID(pdf_doc["file_object_id"])
    assert pdf_doc["file_name"] == "seal-spec.pdf"
    assert pdf_doc["content_type"] == "application/pdf"
    assert pdf_doc["file_size_bytes"] == len(VALID_PDF_BYTES)
    assert pdf_doc["document_type"] == "DATASHEET"
    assert pdf_doc["caption"] == "OEM Datasheet"
    assert pdf_doc["sort_order"] == 2

    # 3. Upload PNG with lower sort_order=1 -> listed first
    up_png = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents",
        files={"file": ("diagram.png", VALID_PNG_BYTES, "image/png")},
        data={"document_type": "DRAWING", "sort_order": "1"},
        headers=h_a,
    )
    assert up_png.status_code == 201

    list_res = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents",
        headers=h_a,
    )
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 2
    assert [d["file_name"] for d in list_res.json()["items"]] == ["diagram.png", "seal-spec.pdf"]

    # 4. Preview (inline) and Download (attachment) return exact binary bytes
    preview_res = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents/{pdf_doc['id']}/content",
        headers=h_a,
    )
    assert preview_res.status_code == 200
    assert preview_res.content == VALID_PDF_BYTES
    assert preview_res.headers["content-type"] == "application/pdf"
    assert 'inline; filename="seal-spec.pdf"' in preview_res.headers["content-disposition"]
    assert preview_res.headers["x-content-type-options"] == "nosniff"

    dl_res = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_a1_id}/documents/{pdf_doc['id']}/content",
        params={"download": "true"},
        headers=h_a,
    )
    assert dl_res.status_code == 200
    assert dl_res.content == VALID_PDF_BYTES
    assert 'attachment; filename="seal-spec.pdf"' in dl_res.headers["content-disposition"]

    # 5. Attach existing file to Material A2 (reuses shared file_object_id)
    attach_ok = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a2_id}/documents/attach-existing",
        json={"file_object_id": str(file_obj_id), "document_type": "MANUAL"},
        headers=h_a,
    )
    assert attach_ok.status_code == 201, attach_ok.text
    assert attach_ok.json()["file_object_id"] == str(file_obj_id)

    # Duplicate attach on same material -> 409
    attach_dup = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_a2_id}/documents/attach-existing",
        json={"file_object_id": str(file_obj_id)},
        headers=h_a,
    )
    assert attach_dup.status_code == 409

    # 6. Cross-organization denial: Org B cannot attach Org A's file, nor read/download/detach
    cross_attach = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat_b_id}/documents/attach-existing",
        json={"file_object_id": str(file_obj_id)},
        headers=h_b,
    )
    assert cross_attach.status_code == 404

    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_a1_id}/documents", headers=h_b
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_a1_id}/documents/{pdf_doc['id']}/content",
            headers=h_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.delete(
            f"/api/v1/inventory/materials/{mat_a1_id}/documents/{pdf_doc['id']}",
            headers=h_b,
        )
    ).status_code == 404


@pytest.mark.asyncio
async def test_shared_file_reference_protection_across_materials_and_assets(
    real_db_client: AsyncClient,
) -> None:
    """Verify shared core.file_objects row survives detaches while referenced in ANY module."""
    org_id = await _create_org("Stage I4 Shared File Protection Org")
    _, admin_token = await _create_user_with_role("admin_shared@test.com", org_id, "ADMIN")
    headers = {"Authorization": f"Bearer {admin_token}"}

    mat1 = await _setup_material(real_db_client, admin_token, name="Shared Bearing 1")
    mat2 = await _setup_material(real_db_client, admin_token, name="Shared Bearing 2")
    mat1_id = UUID(mat1["id"])
    mat2_id = UUID(mat2["id"])
    asset_id = await _create_asset(org_id, name="Main Turbine", status="ACTIVE")

    # 1. Upload PDF to Material 1
    up_res = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat1_id}/documents",
        files={"file": ("shared-manual.pdf", VALID_PDF_BYTES, "application/pdf")},
        data={"document_type": "MANUAL"},
        headers=headers,
    )
    assert up_res.status_code == 201
    doc1_id = up_res.json()["id"]
    file_id = UUID(up_res.json()["file_object_id"])

    # 2. Share same file_object with Material 2 AND with Asset
    att_mat2 = await real_db_client.post(
        f"/api/v1/inventory/materials/{mat2_id}/documents/attach-existing",
        json={"file_object_id": str(file_id), "document_type": "MANUAL"},
        headers=headers,
    )
    assert att_mat2.status_code == 201
    doc2_id = att_mat2.json()["id"]

    att_asset = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/documents/attach-existing",
        json={"file_object_id": str(file_id), "category": "MANUAL"},
        headers=headers,
    )
    assert att_asset.status_code == 201, att_asset.text
    asset_att_id = att_asset.json()["id"]

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def _file_exists(fid: UUID) -> bool:
        async with sf() as session:
            cnt = (
                await session.execute(
                    text("SELECT count(*) FROM core.file_objects WHERE id = :fid;"),
                    {"fid": fid},
                )
            ).scalar_one()
            return cnt == 1

    # 3. Detach from Material 1 -> file MUST remain intact (referenced by Material 2 and Asset)
    del1 = await real_db_client.delete(
        f"/api/v1/inventory/materials/{mat1_id}/documents/{doc1_id}",
        headers=headers,
    )
    assert del1.status_code == 204
    assert await _file_exists(file_id) is True

    # Audit log recorded MATERIAL_DOCUMENT_DETACHED with file_purged=False
    mat1_events = await _fetch_audit_events(mat1_id, "MATERIAL_DOCUMENT_DETACHED")
    assert len(mat1_events) == 1
    assert mat1_events[0]["metadata"]["file_purged"] is False

    # 4. Detach from Asset -> AssetService MUST see Material 2 reference and NOT purge file!
    del_asset = await real_db_client.delete(
        f"/api/v1/assets/{asset_id}/documents/{asset_att_id}",
        headers=headers,
    )
    assert del_asset.status_code == 204, del_asset.text
    assert await _file_exists(file_id) is True

    # Material 2 can still download intact binary bytes
    dl_mat2 = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat2_id}/documents/{doc2_id}/content",
        headers=headers,
    )
    assert dl_mat2.status_code == 200
    assert dl_mat2.content == VALID_PDF_BYTES

    # 5. Detach final link from Material 2 -> now zero references remain -> safely purged
    del2 = await real_db_client.delete(
        f"/api/v1/inventory/materials/{mat2_id}/documents/{doc2_id}",
        headers=headers,
    )
    assert del2.status_code == 204
    assert await _file_exists(file_id) is False

    mat2_events = await _fetch_audit_events(mat2_id, "MATERIAL_DOCUMENT_DETACHED")
    assert len(mat2_events) == 1
    assert mat2_events[0]["metadata"]["file_purged"] is True

    file_del_events = await _fetch_audit_events(file_id, "DOCUMENT_DELETED")
    assert len(file_del_events) == 1

    await engine.dispose()


@pytest.mark.asyncio
async def test_stage_i4_rbac_admin_manager_access_and_denied_roles(
    real_db_client: AsyncClient,
) -> None:
    """Verify ADMIN and MANAGER access and 403/401 enforcement on all Stage I-4 endpoints."""
    org_id = await _create_org("Stage I4 RBAC Org")
    _, admin_token = await _create_user_with_role("admin_i4@test.com", org_id, "ADMIN")
    _, mgr_token = await _create_user_with_role("mgr_i4@test.com", org_id, "MANAGER")
    _, sup_token = await _create_user_with_role("sup_i4@test.com", org_id, "SUPERVISOR")
    _, tech_token = await _create_user_with_role("tech_i4@test.com", org_id, "TECHNICIAN")

    mat = await _setup_material(real_db_client, admin_token)
    mat_id = mat["id"]
    asset_id = await _create_asset(org_id, name="RBAC Asset", status="ACTIVE")

    # Both ADMIN and MANAGER can add/list/remove compatible assets and upload/download/detach docs
    for idx, tok in enumerate((admin_token, mgr_token)):
        hdrs = {"Authorization": f"Bearer {tok}"}
        add_ca = await real_db_client.post(
            f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
            json={"asset_id": str(asset_id), "compatibility_note": f"Role check {idx}"},
            headers=hdrs,
        )
        assert add_ca.status_code == 201, add_ca.text
        list_ca = await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
            headers=hdrs,
        )
        assert list_ca.status_code == 200
        rem_ca = await real_db_client.delete(
            f"/api/v1/inventory/materials/{mat_id}/compatible-assets/{asset_id}",
            headers=hdrs,
        )
        assert rem_ca.status_code == 204

        up_doc = await real_db_client.post(
            f"/api/v1/inventory/materials/{mat_id}/documents",
            files={"file": (f"rbac-{idx}.pdf", VALID_PDF_BYTES, "application/pdf")},
            headers=hdrs,
        )
        assert up_doc.status_code == 201
        doc_id = up_doc.json()["id"]
        assert (
            await real_db_client.get(
                f"/api/v1/inventory/materials/{mat_id}/documents/{doc_id}/content",
                headers=hdrs,
            )
        ).status_code == 200
        assert (
            await real_db_client.delete(
                f"/api/v1/inventory/materials/{mat_id}/documents/{doc_id}",
                headers=hdrs,
            )
        ).status_code == 204

    # Supervisors remain denied. Technicians may read catalogue relationships
    # after materials.view is granted, but cannot mutate links or documents.
    dummy_id = str(uuid4())
    sup_headers = {"Authorization": f"Bearer {sup_token}"}
    tech_headers = {"Authorization": f"Bearer {tech_token}"}
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_id}/compatible-assets", headers=sup_headers
        )
    ).status_code == 403
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_id}/documents", headers=sup_headers
        )
    ).status_code == 403
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_id}/compatible-assets", headers=tech_headers
        )
    ).status_code == 200
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_id}/documents", headers=tech_headers
        )
    ).status_code == 200

    for denied_token in (sup_token, tech_token):
        dh = {"Authorization": f"Bearer {denied_token}"}
        assert (
            await real_db_client.post(
                f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
                json={"asset_id": str(asset_id)},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.put(
                f"/api/v1/inventory/materials/{mat_id}/compatible-assets",
                json={"items": []},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.delete(
                f"/api/v1/inventory/materials/{mat_id}/compatible-assets/{asset_id}",
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.post(
                f"/api/v1/inventory/materials/{mat_id}/documents",
                files={"file": ("denied.pdf", VALID_PDF_BYTES, "application/pdf")},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.post(
                f"/api/v1/inventory/materials/{mat_id}/documents/attach-existing",
                json={"file_object_id": dummy_id},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.get(
                f"/api/v1/inventory/materials/{mat_id}/documents/{dummy_id}/content",
                headers=sup_headers if denied_token == sup_token else tech_headers,
            )
        ).status_code == (403 if denied_token == sup_token else 404)
        assert (
            await real_db_client.delete(
                f"/api/v1/inventory/materials/{mat_id}/documents/{dummy_id}",
                headers=dh,
            )
        ).status_code == 403

    # Unauthenticated request -> 401
    assert (
        await real_db_client.get(f"/api/v1/inventory/materials/{mat_id}/compatible-assets")
    ).status_code == 401
    assert (
        await real_db_client.get(f"/api/v1/inventory/materials/{mat_id}/documents")
    ).status_code == 401


@pytest.mark.asyncio
async def test_stock_balance_repository_enforces_organization_scope(
    real_db_client: AsyncClient,
) -> None:
    """Verify hardened StockRepository balance queries enforce organization_id in SQL."""
    org_a = await _create_org("Stock Scope Org A")
    org_b = await _create_org("Stock Scope Org B")
    _, token_a = await _create_user_with_role("mgr_scope_a@test.com", org_a, "MANAGER")
    mat_a = await _setup_material(real_db_client, token_a, name="Scoped Bearing")
    mat_a_id = UUID(mat_a["id"])

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with sf() as session:
        repo = StockRepository(session)
        assert await repo.get_stock_balance(org_b, mat_a_id) is None
        assert await repo.lock_stock_balance(org_b, mat_a_id) is None

        bal_a = await repo.get_stock_balance(org_a, mat_a_id)
        assert bal_a is not None
        assert bal_a.material_id == mat_a_id

        locked_a = await repo.lock_stock_balance(org_a, mat_a_id)
        assert locked_a is not None
        assert locked_a.material_id == mat_a_id
        await session.rollback()

    await engine.dispose()


@pytest.mark.asyncio
async def test_migration_0026_downgrade_and_reupgrade_preserves_prior_stages() -> None:
    """Verify migration 0026 cleanly downgrades to 0025 and re-upgrades to head on cmms_test."""
    settings = get_settings()
    assert settings.postgres_db == "cmms_test", (
        f"Refusing migration round-trip test against non-test DB '{settings.postgres_db}'."
    )

    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))

    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    command.downgrade(alembic_cfg, "0025")

    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0025"
        tables = [
            r[0]
            for r in (
                await session.execute(
                    text(
                        "SELECT table_name FROM information_schema.tables "
                        "WHERE table_schema = 'inventory' ORDER BY table_name;"
                    )
                )
            ).all()
        ]
        assert "material_compatible_assets" not in tables
        assert "material_documents" not in tables
        assert "materials" in tables
        assert "inventory_transactions" in tables

    command.upgrade(alembic_cfg, "head")
    expected_head = ScriptDirectory.from_config(alembic_cfg).get_current_head()

    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == expected_head
        tables = [
            r[0]
            for r in (
                await session.execute(
                    text(
                        "SELECT table_name FROM information_schema.tables "
                        "WHERE table_schema = 'inventory' ORDER BY table_name;"
                    )
                )
            ).all()
        ]
        assert "material_compatible_assets" in tables
        assert "material_documents" in tables

    await engine.dispose()

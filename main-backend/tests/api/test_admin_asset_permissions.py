"""Focused RBAC, migration 0019, and endpoint verification tests for ADMIN Asset Management parity.

Verifies:
1. ADMIN holds every Asset Management permission granted to MANAGER (exact parity).
2. ADMIN can access Asset Master (list, summary, detail).
3. ADMIN can create, update, transition status, manage hierarchy, relocate, and archive Assets.
4. ADMIN can manage Asset Categories (list, create, update, archive).
5. ADMIN can view, upload, attach existing, download, and detach Asset Documents.
6. ADMIN can export Assets in PDF, CSV, and XLSX formats and download templates.
7. ADMIN can validate and commit Bulk Asset Upload.
8. MANAGER permissions remain completely unchanged.
9. Other built-in roles (SUPERVISOR, TECHNICIAN) do not receive unintended Asset permissions.
10. Organization isolation and Location Scope boundaries remain enforced for ADMIN.
11. Migration 0019 provisioning is idempotent (zero duplicates on repeat execution).
12. Existing installations receive the ADMIN grants via Alembic upgrade (0018 -> 0019).
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.assets.enums import AssetStatus
from app.modules.assets.models.asset import Asset
from app.modules.identity.models import User
from app.modules.locations.models.location import Location

EXPECTED_COMPLETE_ASSET_PERMS = {
    "assets.read",
    "assets.create",
    "assets.update",
    "assets.documents.read",
    "assets.documents.manage",
}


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


async def _create_user(email: str, org_id: UUID, role_code: str) -> tuple[User, str]:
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
                "org_id": org_id,
                "code": user_code,
                "email": email.lower(),
                "name": f"Test {role_code} User",
            },
        )
        res_role = await session.execute(
            text(
                "SELECT id FROM core.roles "
                "WHERE code = :code AND is_system = TRUE AND organization_id IS NULL;"
            ),
            {"code": role_code},
        )
        role_id = res_role.scalar_one()
        await session.execute(
            text(
                "INSERT INTO core.user_roles (user_id, role_id) VALUES (:user_id, :role_id);"
            ),
            {"user_id": user_id, "role_id": role_id},
        )
        await session.commit()
        res_user = await session.execute(select(User).where(User.id == user_id))
        user = res_user.scalar_one()
        token = encode_access_token(user.id, settings)
    await engine.dispose()
    return user, token


async def _fetch_role_asset_permissions(session: AsyncSession) -> dict[str, set[str]]:
    res = await session.execute(
        text(
            """
            SELECT r.code, p.code
            FROM core.role_permissions rp
            JOIN core.roles r ON rp.role_id = r.id
            JOIN core.permissions p ON rp.permission_id = p.id
            WHERE r.is_system = TRUE
              AND (p.module_code = 'assets' OR p.code LIKE 'assets.%');
            """
        )
    )
    grants: dict[str, set[str]] = {}
    for role_code, perm_code in res.fetchall():
        grants.setdefault(role_code, set()).add(perm_code)
    return grants


@pytest.mark.anyio
async def test_admin_manager_asset_permission_parity_and_role_isolation(
    real_db_client: AsyncClient,
) -> None:
    """Verify exact ADMIN/MANAGER Asset parity, auth/me payload, and other role boundaries."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        grants = await _fetch_role_asset_permissions(session)

        # 1. Exact parity between ADMIN and MANAGER for all Asset Management permissions
        assert grants.get("MANAGER") == EXPECTED_COMPLETE_ASSET_PERMS
        assert grants.get("ADMIN") == EXPECTED_COMPLETE_ASSET_PERMS
        assert grants["ADMIN"] == grants["MANAGER"]

        # 2. Other roles must remain unchanged (no unintended grants)
        assert grants.get("SUPERVISOR") == {"assets.read", "assets.update"}
        assert grants.get("TECHNICIAN") == {"assets.read", "assets.documents.read"}

        # 3. Verify no wildcard or unrelated module permissions were introduced on ADMIN
        res_admin_all = await session.execute(
            text(
                """
                SELECT p.code
                FROM core.role_permissions rp
                JOIN core.roles r ON rp.role_id = r.id
                JOIN core.permissions p ON rp.permission_id = p.id
                WHERE r.code = 'ADMIN' AND r.is_system = TRUE;
                """
            )
        )
        admin_all_perms = set(res_admin_all.scalars().all())
        assert "*" not in admin_all_perms
        assert "assets.*" not in admin_all_perms
        assert "work_orders.create" not in admin_all_perms
        assert "pm.schedules.manage" not in admin_all_perms

    await engine.dispose()

    # 4. Verify live /api/v1/auth/me exposes the exact Asset permission parity to the frontend
    org_id = await _create_org("Auth Me Parity Org")
    _, admin_token = await _create_user("admin.parity@plant.test", org_id, "ADMIN")
    _, mgr_token = await _create_user("mgr.parity@plant.test", org_id, "MANAGER")

    admin_me = await real_db_client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {admin_token}"}
    )
    mgr_me = await real_db_client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {mgr_token}"}
    )
    assert admin_me.status_code == 200
    assert mgr_me.status_code == 200

    admin_asset_perms = {
        p for p in admin_me.json()["effective_permissions"] if p.startswith("assets.")
    }
    mgr_asset_perms = {
        p for p in mgr_me.json()["effective_permissions"] if p.startswith("assets.")
    }
    assert admin_asset_perms == EXPECTED_COMPLETE_ASSET_PERMS
    assert mgr_asset_perms == EXPECTED_COMPLETE_ASSET_PERMS


@pytest.mark.anyio
async def test_migration_0019_upgrade_downgrade_and_idempotency(
    real_db_client: AsyncClient,
) -> None:
    """Verify existing installations upgrade 0018 -> 0019 cleanly and provisioning is idempotent."""
    settings = get_settings()
    assert "test" in (settings.postgres_db or "").lower()

    backend_root = Path(__file__).resolve().parents[2]
    alembic_ini = backend_root / "alembic.ini"
    cfg = Config(str(alembic_ini))
    cfg.set_main_option("script_location", str(backend_root / "migrations"))

    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # 1. Downgrade to 0018 (simulating an existing installation before this update)
        command.downgrade(cfg, "0018")

        async with session_factory() as session:
            grants_at_0018 = await _fetch_role_asset_permissions(session)
            # At 0018, ADMIN only had document grants while MANAGER had all 5
            assert grants_at_0018.get("ADMIN") == {
                "assets.documents.read",
                "assets.documents.manage",
            }
            assert grants_at_0018.get("MANAGER") == EXPECTED_COMPLETE_ASSET_PERMS
            assert grants_at_0018.get("SUPERVISOR") == {"assets.read", "assets.update"}
            assert grants_at_0018.get("TECHNICIAN") == {
                "assets.read",
                "assets.documents.read",
            }

        # 2. Upgrade 0018 -> 0019 (existing installation upgrade path)
        command.upgrade(cfg, "head")

        async with session_factory() as session:
            grants_at_0019 = await _fetch_role_asset_permissions(session)
            assert grants_at_0019.get("ADMIN") == EXPECTED_COMPLETE_ASSET_PERMS
            assert grants_at_0019.get("MANAGER") == EXPECTED_COMPLETE_ASSET_PERMS
            assert grants_at_0019.get("SUPERVISOR") == {"assets.read", "assets.update"}
            assert grants_at_0019.get("TECHNICIAN") == {
                "assets.read",
                "assets.documents.read",
            }

            # Count rows before re-running idempotent grant logic
            res_before = await session.execute(
                text(
                    """
                    SELECT count(*)
                    FROM core.role_permissions rp
                    JOIN core.roles r ON rp.role_id = r.id
                    JOIN core.permissions p ON rp.permission_id = p.id
                    WHERE r.code = 'ADMIN'
                      AND r.is_system = TRUE
                      AND p.module_code = 'assets';
                    """
                )
            )
            count_before = res_before.scalar_one()
            assert count_before == len(EXPECTED_COMPLETE_ASSET_PERMS)

            # 3. Re-execute the migration 0019 grant statement to prove idempotency
            mig_path = (
                backend_root / "migrations" / "versions" / "0019_grant_admin_asset_permissions.py"
            )
            spec = importlib.util.spec_from_file_location("mig_0019", mig_path)
            assert spec is not None and spec.loader is not None
            mig_mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mig_mod)

            for perm_code in mig_mod.ADMIN_COMPLETE_ASSET_PERMISSIONS:
                await session.execute(
                    text(
                        """
                        INSERT INTO core.role_permissions (role_id, permission_id)
                        SELECT r.id, p.id
                        FROM core.roles r
                        JOIN core.permissions p ON p.code = :perm_code
                        WHERE r.code = 'ADMIN'
                          AND r.is_system = TRUE
                          AND r.organization_id IS NULL
                        ON CONFLICT (role_id, permission_id) DO NOTHING;
                        """
                    ),
                    {"perm_code": perm_code},
                )
            await session.commit()

            res_after = await session.execute(
                text(
                    """
                    SELECT count(*)
                    FROM core.role_permissions rp
                    JOIN core.roles r ON rp.role_id = r.id
                    JOIN core.permissions p ON rp.permission_id = p.id
                    WHERE r.code = 'ADMIN'
                      AND r.is_system = TRUE
                      AND p.module_code = 'assets';
                    """
                )
            )
            assert res_after.scalar_one() == count_before
    finally:
        command.upgrade(cfg, "head")
        await engine.dispose()


@pytest.mark.anyio
async def test_admin_full_asset_lifecycle_categories_and_documents(
    real_db_client: AsyncClient,
) -> None:
    """Verify ADMIN manages Categories, Asset CRUD/status/hierarchy/relocate/archive, and Docs."""
    org_id = await _create_org("Admin Full Lifecycle Org")
    _, admin_token = await _create_user("admin.lifecycle@plant.test", org_id, "ADMIN")
    headers = {"Authorization": f"Bearer {admin_token}"}

    # Provision two locations for relocation testing
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
        loc_type_id = res_type.scalar_one()
        loc_a = Location(
            location_code=f"LOCA-{uuid4().hex[:4].upper()}",
            name="Bay A",
            location_type_id=loc_type_id,
            status="ACTIVE",
        )
        loc_b = Location(
            location_code=f"LOCB-{uuid4().hex[:4].upper()}",
            name="Bay B",
            location_type_id=loc_type_id,
            status="ACTIVE",
        )
        session.add_all([loc_a, loc_b])
        await session.commit()
        loc_a_id, loc_b_id = str(loc_a.id), str(loc_b.id)
    await engine.dispose()

    # ── 1. Asset Categories (list, create, update, archive) ──────────────────
    cat_list = await real_db_client.get("/api/v1/asset-categories", headers=headers)
    assert cat_list.status_code == 200

    cat_create = await real_db_client.post(
        "/api/v1/asset-categories",
        headers=headers,
        json={"name": "Admin CNC Machines", "description": "Created by ADMIN"},
    )
    assert cat_create.status_code == 201
    cat_id = cat_create.json()["id"]

    cat_update = await real_db_client.patch(
        f"/api/v1/asset-categories/{cat_id}",
        headers=headers,
        json={"name": "Admin Precision CNC"},
    )
    assert cat_update.status_code == 200
    assert cat_update.json()["name"] == "Admin Precision CNC"

    # Separate category to archive cleanly (no assets attached)
    cat_arch_create = await real_db_client.post(
        "/api/v1/asset-categories",
        headers=headers,
        json={"name": "Admin Temp Category"},
    )
    assert cat_arch_create.status_code == 201
    cat_arch_resp = await real_db_client.post(
        f"/api/v1/asset-categories/{cat_arch_create.json()['id']}/archive",
        headers=headers,
    )
    assert cat_arch_resp.status_code == 200
    assert cat_arch_resp.json()["is_active"] is False

    # ── 2. Asset Master (CRUD, status, hierarchy, relocate, archive) ─────────
    parent_resp = await real_db_client.post(
        "/api/v1/assets",
        headers=headers,
        json={
            "name": "Admin Main Compressor",
            "category_id": cat_id,
            "location_id": loc_a_id,
            "status": "ACTIVE",
        },
    )
    assert parent_resp.status_code == 201
    parent_id = parent_resp.json()["id"]

    child_resp = await real_db_client.post(
        "/api/v1/assets",
        headers=headers,
        json={
            "name": "Admin Air Dryer Unit",
            "category_id": cat_id,
            "location_id": loc_a_id,
            "status": "ACTIVE",
        },
    )
    assert child_resp.status_code == 201
    child_id = child_resp.json()["id"]

    list_resp = await real_db_client.get("/api/v1/assets", headers=headers)
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 2

    summary_resp = await real_db_client.get("/api/v1/assets/summary", headers=headers)
    assert summary_resp.status_code == 200
    assert summary_resp.json()["total_assets"] == 2

    detail_resp = await real_db_client.get(f"/api/v1/assets/{parent_id}", headers=headers)
    assert detail_resp.status_code == 200
    assert detail_resp.json()["name"] == "Admin Main Compressor"

    patch_resp = await real_db_client.patch(
        f"/api/v1/assets/{parent_id}",
        headers=headers,
        json={"name": "Admin Main Compressor V2"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["name"] == "Admin Main Compressor V2"

    status_resp = await real_db_client.post(
        f"/api/v1/assets/{parent_id}/status",
        headers=headers,
        json={"new_status": "UNDER_MAINTENANCE", "reason": "Scheduled inspection by ADMIN"},
    )
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "UNDER_MAINTENANCE"

    hist_resp = await real_db_client.get(
        f"/api/v1/assets/{parent_id}/status-history", headers=headers
    )
    assert hist_resp.status_code == 200
    assert hist_resp.json()["total"] >= 1

    # Hierarchy assign, inspect, and remove
    assign_parent = await real_db_client.post(
        f"/api/v1/assets/{child_id}/parent",
        headers=headers,
        json={"parent_asset_id": parent_id},
    )
    assert assign_parent.status_code == 200
    assert assign_parent.json()["parent"]["id"] == parent_id

    hier_resp = await real_db_client.get(f"/api/v1/assets/{parent_id}/hierarchy", headers=headers)
    assert hier_resp.status_code == 200

    remove_parent = await real_db_client.delete(
        f"/api/v1/assets/{child_id}/parent", headers=headers
    )
    assert remove_parent.status_code == 200
    assert remove_parent.json()["parent"] is None

    # Relocate
    relocate_resp = await real_db_client.post(
        f"/api/v1/assets/{child_id}/relocate",
        headers=headers,
        json={"location_id": loc_b_id},
    )
    assert relocate_resp.status_code == 200
    assert relocate_resp.json()["location"]["id"] == loc_b_id

    # ── 3. Asset Documents (upload, available, list, download, attach-existing, detach)
    pdf_bytes = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n"
    upload_resp = await real_db_client.post(
        f"/api/v1/assets/{parent_id}/documents",
        headers=headers,
        files={"file": ("admin_manual.pdf", pdf_bytes, "application/pdf")},
        data={"category": "MANUAL", "caption": "Admin Uploaded Manual"},
    )
    assert upload_resp.status_code == 201
    doc_data = upload_resp.json()
    att_id = doc_data["id"]
    file_obj_id = doc_data["file_object_id"]

    avail_resp = await real_db_client.get("/api/v1/assets/documents/available", headers=headers)
    assert avail_resp.status_code == 200
    assert any(f["id"] == file_obj_id for f in avail_resp.json())

    docs_list = await real_db_client.get(f"/api/v1/assets/{parent_id}/documents", headers=headers)
    assert docs_list.status_code == 200
    assert len(docs_list.json()) == 1

    download_resp = await real_db_client.get(
        f"/api/v1/assets/{parent_id}/documents/{att_id}/content", headers=headers
    )
    assert download_resp.status_code == 200
    assert download_resp.content.startswith(b"%PDF-1.4")

    attach_resp = await real_db_client.post(
        f"/api/v1/assets/{child_id}/documents/attach-existing",
        headers=headers,
        json={"file_object_id": file_obj_id, "category": "MANUAL"},
    )
    assert attach_resp.status_code == 201

    detach_resp = await real_db_client.delete(
        f"/api/v1/assets/{parent_id}/documents/{att_id}", headers=headers
    )
    assert detach_resp.status_code == 204

    # ── 4. Archive Asset ─────────────────────────────────────────────────────
    archive_resp = await real_db_client.post(
        f"/api/v1/assets/{child_id}/archive", headers=headers
    )
    assert archive_resp.status_code == 200
    assert archive_resp.json()["is_archived"] is True


@pytest.mark.anyio
async def test_admin_export_pdf_csv_xlsx_and_bulk_upload(
    real_db_client: AsyncClient,
) -> None:
    """Verify ADMIN can download templates, export PDF/CSV/XLSX, and validate/commit Bulk Upload."""
    org_id = await _create_org("Admin Export Import Org")
    _, admin_token = await _create_user("admin.expimp@plant.test", org_id, "ADMIN")
    headers = {"Authorization": f"Bearer {admin_token}"}

    # 1. Download blank and sample templates
    tpl_csv = await real_db_client.get(
        "/api/v1/assets/export/template?format=csv&sample=true", headers=headers
    )
    assert tpl_csv.status_code == 200

    tpl_xlsx = await real_db_client.get(
        "/api/v1/assets/export/template?format=xlsx&sample=false", headers=headers
    )
    assert tpl_xlsx.status_code == 200

    # 2. Validate and commit Bulk Asset Upload as ADMIN
    csv_payload = "\r\n".join(
        [
            "Asset Name,Status,Manufacturer",
            "Admin Bulk Lathe,Active,Haas",
            "Admin Bulk Mill,Active,DMG Mori",
        ]
    ).encode("utf-8")
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate",
        headers=headers,
        files={"file": ("admin_bulk.csv", csv_payload, "text/csv")},
    )
    assert val_resp.status_code == 200
    val_data = val_resp.json()
    assert val_data["can_commit"] is True
    assert val_data["valid_rows"] == 2
    assert val_data["validation_token"]

    commit_resp = await real_db_client.post(
        "/api/v1/assets/import/commit",
        headers=headers,
        json={"validation_token": val_data["validation_token"]},
    )
    assert commit_resp.status_code == 200
    assert commit_resp.json()["imported_count"] == 2

    # 3. Export CSV, XLSX, and PDF as ADMIN
    csv_exp = await real_db_client.post(
        "/api/v1/assets/export",
        headers=headers,
        json={"format": "csv", "scope": "all_matching"},
    )
    assert csv_exp.status_code == 200
    assert "Admin Bulk Lathe" in csv_exp.text
    assert "attachment;" in csv_exp.headers.get("content-disposition", "")

    xlsx_exp = await real_db_client.post(
        "/api/v1/assets/export",
        headers=headers,
        json={"format": "xlsx", "scope": "all_matching"},
    )
    assert xlsx_exp.status_code == 200
    assert xlsx_exp.content[:2] == b"PK"

    pdf_exp = await real_db_client.post(
        "/api/v1/assets/export",
        headers=headers,
        json={"format": "pdf", "scope": "all_matching"},
    )
    assert pdf_exp.status_code == 200
    assert pdf_exp.headers.get("content-type", "").startswith("application/pdf")
    assert pdf_exp.content.startswith(b"%PDF-")


@pytest.mark.anyio
async def test_admin_preserves_org_isolation_and_location_scope_boundaries(
    real_db_client: AsyncClient,
) -> None:
    """Verify ADMIN respects organization boundaries and explicit Location Scope restrictions."""
    org_a = await _create_org("Org Alpha")
    org_b = await _create_org("Org Beta")

    admin_a, token_a = await _create_user("admin.alpha@plant.test", org_a, "ADMIN")
    _, token_b = await _create_user("admin.beta@plant.test", org_b, "ADMIN")
    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
        loc_type_id = res_type.scalar_one()

        loc_in_code = f"IN-{uuid4().hex[:4].upper()}"
        loc_out_code = f"OUT-{uuid4().hex[:4].upper()}"
        loc_in = Location(
            location_code=loc_in_code,
            name="Admin Permitted Plant",
            location_type_id=loc_type_id,
            status="ACTIVE",
        )
        loc_out = Location(
            location_code=loc_out_code,
            name="Admin Restricted Plant",
            location_type_id=loc_type_id,
            status="ACTIVE",
        )
        session.add_all([loc_in, loc_out])
        await session.flush()

        # Assign explicit location scope to Admin A -> restricted to loc_in only
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id, created_at) "
                "VALUES (:uid, :lid, now())"
            ),
            {"uid": admin_a.id, "lid": loc_in.id},
        )

        asset_in = Asset(
            organization_id=org_a,
            asset_code=f"AST-IN-{uuid4().hex[:4].upper()}",
            name="OrgA In-Scope Pump",
            location_id=loc_in.id,
            status=AssetStatus.ACTIVE.value,
        )
        asset_out = Asset(
            organization_id=org_a,
            asset_code=f"AST-OUT-{uuid4().hex[:4].upper()}",
            name="OrgA Out-Of-Scope Pump",
            location_id=loc_out.id,
            status=AssetStatus.ACTIVE.value,
        )
        session.add_all([asset_in, asset_out])
        await session.commit()
        asset_in_id = str(asset_in.id)
        asset_out_id = str(asset_out.id)

    await engine.dispose()

    # ── 1. Location Scope enforcement for restricted ADMIN A ─────────────────
    list_a = await real_db_client.get("/api/v1/assets", headers=headers_a)
    assert list_a.status_code == 200
    returned_ids = {item["id"] for item in list_a.json()["items"]}
    assert asset_in_id in returned_ids
    assert asset_out_id not in returned_ids

    # Direct detail/update/archive of out-of-scope asset must be denied (404)
    assert (
        await real_db_client.get(f"/api/v1/assets/{asset_out_id}", headers=headers_a)
    ).status_code == 404
    assert (
        await real_db_client.patch(
            f"/api/v1/assets/{asset_out_id}", headers=headers_a, json={"name": "Hijack"}
        )
    ).status_code == 404
    assert (
        await real_db_client.post(f"/api/v1/assets/{asset_out_id}/archive", headers=headers_a)
    ).status_code == 404

    # Export all_matching must exclude out-of-scope asset
    exp_a = await real_db_client.post(
        "/api/v1/assets/export",
        headers=headers_a,
        json={"format": "csv", "scope": "all_matching"},
    )
    assert exp_a.status_code == 200
    assert "OrgA In-Scope Pump" in exp_a.text
    assert "OrgA Out-Of-Scope Pump" not in exp_a.text

    # Export selected out-of-scope asset must be rejected (422 SELECTED_ASSETS_OUT_OF_SCOPE)
    exp_sel_out = await real_db_client.post(
        "/api/v1/assets/export",
        headers=headers_a,
        json={"format": "csv", "scope": "selected", "asset_ids": [asset_out_id]},
    )
    assert exp_sel_out.status_code == 422

    # Bulk import targeting out-of-scope location must fail validation
    bad_csv = "\r\n".join(
        ["Asset Name,Status,Location Code", f"Out Scope Upload,Active,{loc_out_code}"]
    ).encode("utf-8")
    val_out = await real_db_client.post(
        "/api/v1/assets/import/validate",
        headers=headers_a,
        files={"file": ("out_scope.csv", bad_csv, "text/csv")},
    )
    assert val_out.status_code == 200
    assert val_out.json()["can_commit"] is False
    assert val_out.json()["error_rows"] == 1

    # ── 2. Cross-Organization Isolation (ADMIN B cannot see or mutate Org A assets)
    list_b = await real_db_client.get("/api/v1/assets", headers=headers_b)
    assert list_b.status_code == 200
    assert list_b.json()["total"] == 0

    assert (
        await real_db_client.get(f"/api/v1/assets/{asset_in_id}", headers=headers_b)
    ).status_code == 404
    assert (
        await real_db_client.patch(
            f"/api/v1/assets/{asset_in_id}", headers=headers_b, json={"name": "Cross Org Hack"}
        )
    ).status_code == 404
    assert (
        await real_db_client.post(f"/api/v1/assets/{asset_in_id}/archive", headers=headers_b)
    ).status_code == 404
    assert (
        await real_db_client.post(
            "/api/v1/assets/export",
            headers=headers_b,
            json={"format": "csv", "scope": "selected", "asset_ids": [asset_in_id]},
        )
    ).status_code == 422

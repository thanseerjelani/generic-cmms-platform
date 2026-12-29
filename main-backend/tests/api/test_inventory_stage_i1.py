"""Focused integration tests for Parts Inventory Stage I-1 against cmms_test.

Verifies:
1. Inventory schema, material_categories (no SAP fields), and units_of_measure state.
2. All 12 approved UOMs seeded with correct decimal precision & uniqueness constraint.
3. Material Category CRUD lifecycle: create, list (search/pagination/inactive),
   get, update, deactivate, activate, and no hard-delete endpoint.
4. Category organization-scope enforcement across separate organizations.
5. Case-insensitive and whitespace-trimmed duplicate category rejection (409 + DB unique index).
6. Explicit ADMIN and MANAGER granular Inventory permission grants.
7. MANAGER remains denied organization settings management and RBAC role management.
8. Legacy inventory.read and inventory.issue compatibility preserved for SUPERVISOR/TECHNICIAN.
9. Alembic migration 0020 downgrade -> upgrade round-trip on cmms_test.
"""

from __future__ import annotations

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.identity.models import User
from app.modules.inventory.permissions import ALL_GRANULAR_INVENTORY_PERMISSIONS

EXPECTED_BASELINE_UOMS: dict[str, tuple[str, int]] = {
    "PCS": ("Pieces", 0),
    "KG": ("Kilogram", 3),
    "LTR": ("Liter", 3),
    "MTR": ("Meter", 2),
    "SET": ("Set", 0),
    "BOX": ("Box", 0),
    "PACK": ("Pack", 0),
    "ROLL": ("Roll", 2),
    "SHEET": ("Sheet", 0),
    "TUBE": ("Tube", 0),
    "BOTTLE": ("Bottle", 0),
    "CAN": ("Can", 0),
    "MG": ("Milligram", 3),
    "G": ("Gram", 3),
    "LB": ("Pound", 3),
    "OZ": ("Ounce", 3),
    "TON": ("Metric Ton", 3),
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


async def _create_user_with_role(email: str, org_id: UUID, role_code: str) -> tuple[User, str]:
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
                "name": f"Inventory {role_code} User",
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
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
        user = (await session.execute(select(User).where(User.id == user_id))).scalar_one()
        token = encode_access_token(user.id, settings)
    await engine.dispose()
    return user, token


@pytest.mark.anyio
async def test_inventory_schema_tables_and_seeded_uoms(real_db_client: AsyncClient) -> None:
    """Verify inventory schema, Stage I-1 reference tables, no SAP columns, and 12 seeded UOMs."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        tables_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'inventory' ORDER BY table_name;"
            )
        )
        tables = {row[0] for row in tables_res.all()}
        assert {"material_categories", "units_of_measure"}.issubset(tables)

        # Confirm SAP column removed from material_categories
        cols_res = await session.execute(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'inventory' AND table_name = 'material_categories';"
            )
        )
        cat_cols = {row[0] for row in cols_res.all()}
        assert "sap_material_group" not in cat_cols

        uom_res = await session.execute(
            text(
                "SELECT code, name, decimal_precision, is_active "
                "FROM inventory.units_of_measure ORDER BY code;"
            )
        )
        rows = {r.code: (r.name, r.decimal_precision, r.is_active) for r in uom_res.all()}
        assert set(rows.keys()) == set(EXPECTED_BASELINE_UOMS.keys())
        for code, (expected_name, expected_precision) in EXPECTED_BASELINE_UOMS.items():
            assert rows[code] == (expected_name, expected_precision, True)

        with pytest.raises(IntegrityError):
            await session.execute(
                text(
                    "INSERT INTO inventory.units_of_measure (code, name, decimal_precision) "
                    "VALUES ('PCS', 'Duplicate Pieces', 0);"
                )
            )
        await session.rollback()

        with pytest.raises(IntegrityError):
            await session.execute(
                text(
                    "INSERT INTO inventory.units_of_measure (code, name, decimal_precision) "
                    "VALUES ('pcs ', 'Lowercase', 0);"
                )
            )
        await session.rollback()
    await engine.dispose()

    org_id = await _create_org("UOM Test Org")
    _, admin_token = await _create_user_with_role("admin_uom@test.com", org_id, "ADMIN")
    _, manager_token = await _create_user_with_role("mgr_uom@test.com", org_id, "MANAGER")

    for token in (admin_token, manager_token):
        resp = await real_db_client.get(
            "/api/v1/inventory/uoms",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["total"] == 17
        assert body["default_weight_unit_code"] == "KG"
        assert {item["code"] for item in body["items"]} == set(EXPECTED_BASELINE_UOMS.keys())

    search_resp = await real_db_client.get(
        "/api/v1/inventory/uoms",
        params={"search": "kilo"},
        headers={"Authorization": f"Bearer {manager_token}"},
    )
    assert search_resp.status_code == 200
    assert search_resp.json()["total"] == 1
    assert search_resp.json()["items"][0]["code"] == "KG"


@pytest.mark.anyio
async def test_material_category_crud_duplicates_and_org_scoping(
    real_db_client: AsyncClient,
) -> None:
    """Verify category creation, search/pagination, update, deactivation, reactivation,
    duplicate rejection, SAP field rejection, and strict organization isolation.
    """
    org_a = await _create_org("Inventory Org A")
    org_b = await _create_org("Inventory Org B")

    admin_a, admin_a_token = await _create_user_with_role("admin_a@test.com", org_a, "ADMIN")
    mgr_a, mgr_a_token = await _create_user_with_role("mgr_a@test.com", org_a, "MANAGER")
    _, mgr_b_token = await _create_user_with_role("mgr_b@test.com", org_b, "MANAGER")

    headers_admin_a = {"Authorization": f"Bearer {admin_a_token}"}
    headers_mgr_a = {"Authorization": f"Bearer {mgr_a_token}"}
    headers_mgr_b = {"Authorization": f"Bearer {mgr_b_token}"}

    # 1. Validation failures & SAP rejection
    resp_empty = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={"name": "   "},
        headers=headers_mgr_a,
    )
    assert resp_empty.status_code == 422

    resp_sap = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={"name": "Bearings", "sap_material_group": "SAP-01"},
        headers=headers_mgr_a,
    )
    assert resp_sap.status_code == 422

    # 2. Create category as MANAGER with whitespace trimming
    resp_create = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={
            "name": "  Bearings & Seals  ",
            "description": "  Rolling bearings and mechanical seals  ",
        },
        headers=headers_mgr_a,
    )
    assert resp_create.status_code == 201
    cat_a = resp_create.json()
    assert cat_a["name"] == "Bearings & Seals"
    assert cat_a["description"] == "Rolling bearings and mechanical seals"
    assert "sap_material_group" not in cat_a
    assert cat_a["is_active"] is True
    assert cat_a["organization_id"] == str(org_a)
    assert cat_a["created_by_user_id"] == str(mgr_a.id)
    assert cat_a["updated_by_user_id"] == str(mgr_a.id)

    # 3. Reject case-insensitive and padded duplicate in same organization (409)
    for dup_name in ("Bearings & Seals", "bearings & seals", "  BEARINGS & SEALS  "):
        dup_resp = await real_db_client.post(
            "/api/v1/inventory/categories",
            json={"name": dup_name},
            headers=headers_admin_a,
        )
        assert dup_resp.status_code == 409
        assert dup_resp.json()["error"] == "MATERIAL_CATEGORY_NAME_EXISTS"

    # 4. Same category name IS allowed in Org B (org-scoped uniqueness)
    resp_org_b = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={"name": "Bearings & Seals"},
        headers=headers_mgr_b,
    )
    assert resp_org_b.status_code == 201
    assert resp_org_b.json()["organization_id"] == str(org_b)

    # 5. Org B cannot view, update, deactivate, or activate Org A's category
    cat_a_id = cat_a["id"]
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/categories/{cat_a_id}",
            headers=headers_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.patch(
            f"/api/v1/inventory/categories/{cat_a_id}",
            json={"name": "Hijacked"},
            headers=headers_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            f"/api/v1/inventory/categories/{cat_a_id}/deactivate",
            headers=headers_mgr_b,
        )
    ).status_code == 404

    # 6. Create second category as ADMIN and verify search + pagination
    resp_create_2 = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={"name": "Hydraulic Lubricants"},
        headers=headers_admin_a,
    )
    assert resp_create_2.status_code == 201
    assert resp_create_2.json()["created_by_user_id"] == str(admin_a.id)

    list_page = await real_db_client.get(
        "/api/v1/inventory/categories",
        params={"page": 1, "page_size": 1},
        headers=headers_admin_a,
    )
    assert list_page.status_code == 200
    assert list_page.json()["total"] == 2
    assert len(list_page.json()["items"]) == 1
    assert list_page.json()["items"][0]["name"] == "Bearings & Seals"

    list_search = await real_db_client.get(
        "/api/v1/inventory/categories",
        params={"search": "Lubricants"},
        headers=headers_mgr_a,
    )
    assert list_search.status_code == 200
    assert list_search.json()["total"] == 1
    assert list_search.json()["items"][0]["name"] == "Hydraulic Lubricants"

    # 7. Update category as ADMIN (and verify duplicate rename rejected)
    dup_rename = await real_db_client.patch(
        f"/api/v1/inventory/categories/{cat_a_id}",
        json={"name": "hydraulic lubricants"},
        headers=headers_admin_a,
    )
    assert dup_rename.status_code == 409

    upd_resp = await real_db_client.patch(
        f"/api/v1/inventory/categories/{cat_a_id}",
        json={
            "name": "Bearings, Seals & Bushings",
            "description": None,
        },
        headers=headers_admin_a,
    )
    assert upd_resp.status_code == 200
    assert upd_resp.json()["name"] == "Bearings, Seals & Bushings"
    assert upd_resp.json()["description"] is None
    assert upd_resp.json()["updated_by_user_id"] == str(admin_a.id)

    # 8. Deactivate and verify excluded by default, included with include_inactive=true
    deact_resp = await real_db_client.post(
        f"/api/v1/inventory/categories/{cat_a_id}/deactivate",
        headers=headers_mgr_a,
    )
    assert deact_resp.status_code == 200
    assert deact_resp.json()["is_active"] is False

    deact_resp_2 = await real_db_client.post(
        f"/api/v1/inventory/categories/{cat_a_id}/deactivate",
        headers=headers_mgr_a,
    )
    assert deact_resp_2.status_code == 200
    assert deact_resp_2.json()["is_active"] is False

    active_only = await real_db_client.get(
        "/api/v1/inventory/categories",
        headers=headers_mgr_a,
    )
    assert active_only.json()["total"] == 1

    with_inactive = await real_db_client.get(
        "/api/v1/inventory/categories",
        params={"include_inactive": True},
        headers=headers_mgr_a,
    )
    assert with_inactive.json()["total"] == 2

    # 9. Reactivate category (idempotent)
    act_resp = await real_db_client.post(
        f"/api/v1/inventory/categories/{cat_a_id}/activate",
        headers=headers_admin_a,
    )
    assert act_resp.status_code == 200
    assert act_resp.json()["is_active"] is True

    # 10. Confirm no DELETE (hard-delete) endpoint exists
    del_resp = await real_db_client.delete(
        f"/api/v1/inventory/categories/{cat_a_id}",
        headers=headers_admin_a,
    )
    assert del_resp.status_code == 405


@pytest.mark.anyio
async def test_rbac_admin_manager_grants_boundaries_and_legacy_compatibility(
    real_db_client: AsyncClient,
) -> None:
    """Verify explicit ADMIN and MANAGER grants, global Admin-only boundaries,
    and preservation of legacy inventory.read / inventory.issue for SUPERVISOR & TECHNICIAN.
    """
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        async def _role_perms(role_code: str) -> set[str]:
            res = await session.execute(
                text(
                    """
                    SELECT p.code
                    FROM core.role_permissions rp
                    JOIN core.roles r ON r.id = rp.role_id
                    JOIN core.permissions p ON p.id = rp.permission_id
                    WHERE r.code = :role_code
                      AND r.is_system = TRUE
                      AND r.organization_id IS NULL;
                    """
                ),
                {"role_code": role_code},
            )
            return {row[0] for row in res.all()}

        admin_perms = await _role_perms("ADMIN")
        manager_perms = await _role_perms("MANAGER")
        supervisor_perms = await _role_perms("SUPERVISOR")
        technician_perms = await _role_perms("TECHNICIAN")

        expected_granular = set(ALL_GRANULAR_INVENTORY_PERMISSIONS)
        technician_view_grants = {
            "inventory.materials.view",
            "inventory.stock.view",
            "inventory.requests.create",
        }

        assert expected_granular.issubset(admin_perms)
        assert expected_granular.issubset(manager_perms)
        assert technician_view_grants.issubset(technician_perms)

        assert "organization.settings.manage" in admin_perms
        assert "rbac.roles.manage" in admin_perms
        assert "organization.profile.manage" in admin_perms
        assert "organization.settings.manage" not in manager_perms
        assert "rbac.roles.manage" not in manager_perms
        assert "organization.profile.manage" not in manager_perms

        assert "inventory.read" in manager_perms
        assert "inventory.issue" in manager_perms
        assert "inventory.read" in supervisor_perms
        assert "inventory.issue" in supervisor_perms
        assert "inventory.read" in technician_perms
        assert "inventory.issue" not in technician_perms

        supervisor_review_grants = {
            "inventory.materials.view",
            "inventory.stock.view",
            "inventory.requests.review",
        }
        assert supervisor_review_grants.issubset(supervisor_perms)
        assert (expected_granular - supervisor_review_grants).isdisjoint(supervisor_perms)
        assert (expected_granular - technician_view_grants).isdisjoint(technician_perms)
        assert "inventory.requests.review" not in technician_perms

    await engine.dispose()

    org_id = await _create_org("RBAC Boundary Org")
    _, mgr_token = await _create_user_with_role("mgr_rbac@test.com", org_id, "MANAGER")
    _, sup_token = await _create_user_with_role("sup_rbac@test.com", org_id, "SUPERVISOR")
    _, tech_token = await _create_user_with_role("tech_rbac@test.com", org_id, "TECHNICIAN")

    rbac_resp = await real_db_client.post(
        "/api/v1/roles",
        json={"name": "Unauthorized Role", "permission_codes": ["inventory.materials.view"]},
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert rbac_resp.status_code == 403

    org_settings_resp = await real_db_client.patch(
        "/api/v1/organization/settings",
        json={"settings": {"foo": "bar"}},
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert org_settings_resp.status_code in (403, 404, 405)
    if org_settings_resp.status_code == 403:
        assert org_settings_resp.json()["error"] == "PERMISSION_DENIED"

    for token in (sup_token, tech_token):
        cat_resp = await real_db_client.post(
            "/api/v1/inventory/categories",
            json={"name": "Unauthorized Cat"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert cat_resp.status_code == 403
        assert cat_resp.json()["error"] == "PERMISSION_DENIED"


@pytest.mark.anyio
async def test_migration_0023_downgrade_and_reupgrade_on_cmms_test(clean_db: None) -> None:
    """Verify full downgrade to 0022 (preserving Documents) and re-upgrade to head on cmms_test."""
    settings = get_settings()
    assert settings.postgres_db == "cmms_test"

    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))

    command.downgrade(alembic_cfg, "0022")

    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        rev_res = await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        rev = rev_res.scalar_one()
        assert rev == "0022"

        schema_exists = (
            await session.execute(
                text(
                    "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'inventory';"
                )
            )
        ).scalar_one_or_none()
        assert schema_exists is None

        legacy_count = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code IN ('inventory.read', 'inventory.issue');"
                )
            )
        ).scalar_one()
        assert legacy_count == 2

        new_perm_count = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code = 'inventory.materials.view';"
                )
            )
        ).scalar_one()
        assert new_perm_count == 0

    command.upgrade(alembic_cfg, "head")
    expected_head = ScriptDirectory.from_config(alembic_cfg).get_current_head()

    async with session_factory() as session:
        rev_res = await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        rev = rev_res.scalar_one()
        assert rev == expected_head

        uom_count = (
            await session.execute(text("SELECT count(*) FROM inventory.units_of_measure;"))
        ).scalar_one()
        assert uom_count == 17

        grant_counts = (
            await session.execute(
                text(
                    """
                    SELECT r.code, count(*)
                    FROM core.role_permissions rp
                    JOIN core.roles r ON r.id = rp.role_id
                    JOIN core.permissions p ON p.id = rp.permission_id
                    WHERE r.code IN ('ADMIN', 'MANAGER')
                      AND r.is_system = TRUE
                      AND r.organization_id IS NULL
                      AND p.module_code = 'inventory'
                      AND p.code NOT IN ('inventory.read', 'inventory.issue')
                    GROUP BY r.code
                    ORDER BY r.code;
                    """
                )
            )
        ).all()
        assert grant_counts == [("ADMIN", 13), ("MANAGER", 13)]

    await engine.dispose()

"""API integration tests for Asset Categories endpoints."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.identity.models import User


async def _create_test_user_with_role(
    email: str, org_id: UUID, role_code: str = "MANAGER"
) -> tuple[User, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        user_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :email, :email, 'Category Test User', 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {"id": user_id, "org_id": org_id, "email": email.lower()},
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


@pytest.mark.anyio
async def test_category_api_crud_lifecycle_and_validation(real_db_client: AsyncClient) -> None:
    """Full CRUD lifecycle, validation, and whitespace trimming via HTTP endpoints."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Test Categories Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()
    await engine.dispose()

    _, manager_token = await _create_test_user_with_role("mgr_cat@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    # 1. Reject empty category name (422)
    resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "", "description": "Empty"},
        headers=headers,
    )
    assert resp.status_code == 422

    # 2. Reject whitespace-only name (422)
    resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "   ", "description": "Spaces"},
        headers=headers,
    )
    assert resp.status_code == 422

    # 3. Create valid category with leading/trailing whitespace -> automatically trimmed
    resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "  Compressors & Pneumatics  ", "description": "Air compressor systems"},
        headers=headers,
    )
    assert resp.status_code == 201
    created_cat = resp.json()
    assert created_cat["name"] == "Compressors & Pneumatics"
    assert created_cat["description"] == "Air compressor systems"
    assert created_cat["is_active"] is True
    assert created_cat["archived_at"] is None
    cat_id = created_cat["id"]

    # 4. Reject duplicate name (case-insensitive) (409 Conflict)
    resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "compressors & pneumatics"},
        headers=headers,
    )
    assert resp.status_code == 409
    assert resp.json()["error"] == "CATEGORY_NAME_EXISTS"

    # 5. Reject duplicate name differing only by whitespace (409 Conflict)
    resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "   Compressors & Pneumatics   "},
        headers=headers,
    )
    assert resp.status_code == 409

    # 6. Retrieve category details (200 OK)
    resp = await real_db_client.get(f"/api/v1/asset-categories/{cat_id}", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["id"] == cat_id
    assert resp.json()["name"] == "Compressors & Pneumatics"

    # 7. Retrieve non-existent category (404 Not Found)
    non_existent = uuid4()
    resp = await real_db_client.get(f"/api/v1/asset-categories/{non_existent}", headers=headers)
    assert resp.status_code == 404
    assert resp.json()["error"] == "CATEGORY_NOT_FOUND"

    # 8. Update category name and description
    resp = await real_db_client.patch(
        f"/api/v1/asset-categories/{cat_id}",
        json={"name": "  Industrial Compressors  ", "description": "Updated description"},
        headers=headers,
    )
    assert resp.status_code == 200
    updated_cat = resp.json()
    assert updated_cat["name"] == "Industrial Compressors"
    assert updated_cat["description"] == "Updated description"

    # 9. Create a second category
    resp2 = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Conveyor Systems"},
        headers=headers,
    )
    assert resp2.status_code == 201
    cat_id_2 = resp2.json()["id"]

    # 10. Update name to conflict with second category (409 Conflict)
    resp = await real_db_client.patch(
        f"/api/v1/asset-categories/{cat_id}",
        json={"name": "conveyor systems"},
        headers=headers,
    )
    assert resp.status_code == 409
    assert resp.json()["error"] == "CATEGORY_NAME_EXISTS"

    # 11. Archive second category
    resp_arch = await real_db_client.post(
        f"/api/v1/asset-categories/{cat_id_2}/archive",
        headers=headers,
    )
    assert resp_arch.status_code == 200
    arch_data = resp_arch.json()
    assert arch_data["is_active"] is False
    assert arch_data["archived_at"] is not None

    # 12. Attempt to update archived category (409 Conflict)
    resp = await real_db_client.patch(
        f"/api/v1/asset-categories/{cat_id_2}",
        json={"name": "New Name"},
        headers=headers,
    )
    assert resp.status_code == 409
    assert resp.json()["error"] == "CATEGORY_ARCHIVED"

    # 13. Default list excludes archived categories
    resp_list = await real_db_client.get("/api/v1/asset-categories", headers=headers)
    assert resp_list.status_code == 200
    listed_items = resp_list.json()
    listed_ids = [item["id"] for item in listed_items]
    assert cat_id in listed_ids
    assert cat_id_2 not in listed_ids

    # 14. List with include_archived=true returns both
    resp_all = await real_db_client.get(
        "/api/v1/asset-categories?include_archived=true", headers=headers
    )
    assert resp_all.status_code == 200
    all_ids = [item["id"] for item in resp_all.json()]
    assert cat_id in all_ids
    assert cat_id_2 in all_ids

    # 15. Search filter
    resp_search = await real_db_client.get(
        "/api/v1/asset-categories?search=Industrial", headers=headers
    )
    assert resp_search.status_code == 200
    search_ids = [item["id"] for item in resp_search.json()]
    assert cat_id in search_ids

    # 16. Verify no Unassigned row exists in database
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        unassigned_check = await session.execute(
            text(
                "SELECT COUNT(*) FROM core.asset_categories "
                "WHERE lower(name) = 'unassigned';"
            )
        )
        assert unassigned_check.scalar() == 0
    await engine.dispose()


@pytest.mark.anyio
async def test_category_api_permissions_and_rbac(real_db_client: AsyncClient) -> None:
    """Verify role-based access control on category endpoints."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'RBAC Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()
    await engine.dispose()

    # Technician only has assets.read (no assets.create, no assets.update)
    _, tech_token = await _create_test_user_with_role(
        "tech_cat@test.com", org_id, "TECHNICIAN"
    )
    tech_headers = {"Authorization": f"Bearer {tech_token}"}

    # Unauthenticated request (401)
    resp_unauth = await real_db_client.get("/api/v1/asset-categories")
    assert resp_unauth.status_code == 401

    # Technician can read list (200)
    resp_tech_list = await real_db_client.get("/api/v1/asset-categories", headers=tech_headers)
    assert resp_tech_list.status_code == 200

    # Technician cannot create category (403 Forbidden)
    resp_tech_create = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Unauthorized Cat"},
        headers=tech_headers,
    )
    assert resp_tech_create.status_code == 403


@pytest.mark.anyio
async def test_category_asset_referential_integrity(real_db_client: AsyncClient) -> None:
    """Archiving category does not alter referencing assets; hard deletion is blocked."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    cat_id = uuid4()
    asset_id = uuid4()

    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Integrity Test Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.execute(
            text(
                "INSERT INTO core.asset_categories (id, organization_id, name, is_active) "
                "VALUES (:id, :org_id, 'Electric Motors', TRUE);"
            ),
            {"id": cat_id, "org_id": org_id},
        )
        await session.execute(
            text(
                "INSERT INTO core.assets "
                "(id, organization_id, asset_code, name, category_id, asset_level, status) "
                "VALUES (:id, :org_id, 'ASSET-777001', 'Drive Motor 01', :cat_id, "
                "'EQUIPMENT', 'ACTIVE');"
            ),
            {"id": asset_id, "org_id": org_id, "cat_id": cat_id},
        )
        await session.commit()
    await engine.dispose()

    _, manager_token = await _create_test_user_with_role("mgr_int@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    # Archive the category via API
    resp = await real_db_client.post(
        f"/api/v1/asset-categories/{cat_id}/archive",
        headers=headers,
    )
    assert resp.status_code == 200
    assert resp.json()["is_active"] is False

    # Check asset still points to the category
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(
            text("SELECT category_id FROM core.assets WHERE id = :id;"),
            {"id": asset_id},
        )
        assert res.scalar_one() == cat_id

        # Direct DB attempt to hard-delete referenced category
        # must be rejected by ON DELETE RESTRICT
        with pytest.raises((IntegrityError, DBAPIError)):
            await session.execute(
                text("DELETE FROM core.asset_categories WHERE id = :id;"),
                {"id": cat_id},
            )
            await session.commit()
        await session.rollback()
    await engine.dispose()


@pytest.mark.anyio
async def test_category_update_clears_description(real_db_client: AsyncClient) -> None:
    """Verify PATCH /api/v1/asset-categories/{id} with empty description clears it to null."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Desc Clear Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()
    await engine.dispose()

    _, manager_token = await _create_test_user_with_role("mgr_clear@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    created = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Clearable Category", "description": "Initial description"},
        headers=headers,
    )
    assert created.status_code == 201
    cat_id = created.json()["id"]
    assert created.json()["description"] == "Initial description"

    # PATCH without description preserves description
    patch_name = await real_db_client.patch(
        f"/api/v1/asset-categories/{cat_id}",
        json={"name": "Clearable Category Renamed"},
        headers=headers,
    )
    assert patch_name.status_code == 200
    assert patch_name.json()["description"] == "Initial description"

    # PATCH with empty description clears it to null
    patch_clear = await real_db_client.patch(
        f"/api/v1/asset-categories/{cat_id}",
        json={"description": ""},
        headers=headers,
    )
    assert patch_clear.status_code == 200
    assert patch_clear.json()["description"] is None


@pytest.mark.anyio
async def test_system_defined_categories_api_and_editability(real_db_client: AsyncClient) -> None:
    """Verify system categories returned via GET have is_system_defined=True,

    can be edited and archived by authorized users, and user creations have is_system_defined=False.
    """
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'System Categories API Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.commit()

    # 1. Provision system categories
    from app.modules.assets.repositories.category_repository import CategoryRepository
    from app.modules.assets.services.category_service import CategoryService

    async with session_factory() as session:
        service = CategoryService(CategoryRepository(session))
        await service.provision_system_categories(org_id)
    await engine.dispose()

    _, manager_token = await _create_test_user_with_role("mgr_syscat@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {manager_token}"}

    # 2. GET /api/v1/asset-categories returns all 5 system categories with is_system_defined=True
    get_resp = await real_db_client.get("/api/v1/asset-categories", headers=headers)
    assert get_resp.status_code == 200
    categories = get_resp.json()
    assert len(categories) == 5
    for cat in categories:
        assert cat["is_system_defined"] is True
        assert cat["is_active"] is True

    # 3. Create a customer-defined category -> is_system_defined must be False
    create_resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Packaging Line", "description": "Customer custom category"},
        headers=headers,
    )
    assert create_resp.status_code == 201
    cust_cat = create_resp.json()
    assert cust_cat["name"] == "Packaging Line"
    assert cust_cat["is_system_defined"] is False

    # 4. Edit a system category name and description -> allowed and is_system_defined remains True
    sys_cat = next(c for c in categories if c["name"] == "Conveyor Systems")
    patch_resp = await real_db_client.patch(
        f"/api/v1/asset-categories/{sys_cat['id']}",
        json={
            "name": "Conveyor & Sorting Systems",
            "description": "Updated description for sorting and conveyors",
        },
        headers=headers,
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["name"] == "Conveyor & Sorting Systems"
    assert patched["description"] == "Updated description for sorting and conveyors"
    assert patched["is_system_defined"] is True

    # 5. Archive a system category -> allowed
    archive_resp = await real_db_client.post(
        f"/api/v1/asset-categories/{sys_cat['id']}/archive",
        headers=headers,
    )
    assert archive_resp.status_code == 200
    archived = archive_resp.json()
    assert archived["is_active"] is False
    assert archived["is_system_defined"] is True
    assert archived["archived_at"] is not None

    # 6. Re-provisioning the organization does NOT reactivate the archived system category
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        service = CategoryService(CategoryRepository(session))
        await service.provision_system_categories(org_id)
        # Check in DB that the archived category is still inactive
        res = await session.execute(
            text("SELECT is_active, archived_at FROM core.asset_categories WHERE id = :id"),
            {"id": sys_cat["id"]},
        )
        row = res.fetchone()
        assert row is not None
        assert row[0] is False  # is_active still False
        assert row[1] is not None  # archived_at still set
    await engine.dispose()



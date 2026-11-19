"""Integration tests for Complete Location Scope Enforcement (Stage 3F).

Tests run against cmms_test and verify backend-authoritative scope enforcement across:
1. List/Search/Pagination with recursive SQL scope CTE and parent ID masking.
2. Root filter (is_root=True) scoping: effective roots for restricted users.
3. Tree hierarchy scoping: visible tree roots, child recursion, out-of-scope root_id rejection.
4. Detail reads: 404 on out-of-scope locations, parent ID masking, bounded breadcrumbs.
5. Child & descendant queries: 404 on out-of-scope targets.
6. Location creation: 403 on root creation for restricted users, 403 on out-of-scope parent.
7. Location update: 404 on out-of-scope target.
8. Location move: 404 on out-of-scope source, 403 on move to root, 403 on out-of-scope new parent.
9. Lifecycle operations: 404 on out-of-scope deactivate, reactivate, archive.
10. Subtree operations: 404 on out-of-scope dry-run and execution for deactivation and archival.
11. Team responsibility assignments: 404 on out-of-scope targets.
12. Document attachments: 404 on out-of-scope list, upload, download, and delete.
13. IDOR security: downloading or deleting attachment belonging to another location returns 404.
14. Immediate authorization update: scope changes take effect on immediate next request.
"""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import encode_access_token
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import User
from tests.api.test_access_control import _setup_active_admin
from tests.conftest import make_test_settings


async def _get_admin_user_and_org(email: str) -> tuple[UUID, UUID]:
    """Retrieve admin User ID and Organization ID from database."""
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(select(User).where(User.email == email))
        user = res.scalar_one()
        return user.id, user.organization_id


async def _create_user_with_role(
    email: str, org_id: UUID, role_code: str = "ADMIN"
) -> tuple[UUID, str]:
    """Create an active user in the database, assign specified role, and return (user_id, token)."""
    settings = make_test_settings()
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
                    :id, :org_id, :email, :email, 'Scoped Test User', 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {"id": user_id, "org_id": org_id, "email": email.lower()},
        )
        role_res = await session.execute(select(Role).where(Role.code == role_code))
        role = role_res.scalar_one()
        session.add(UserRole(user_id=user_id, role_id=role.id))
        await session.commit()

        token = encode_access_token(user_id, settings)
        return user_id, token


async def _create_standard_hierarchy(admin_user_id: UUID) -> dict[str, UUID]:
    """Create a standardized physical hierarchy:

    Site S (SITE)
      ├── Plant A (PLANT)
      │     └── Area A1 (AREA)
      │           └── Room A1 (ROOM)
      └── Plant B (PLANT)
            └── Area B1 (AREA)
    """
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        types_res = await session.execute(text("SELECT code, id FROM core.location_types;"))
        types = {row[0]: row[1] for row in types_res.fetchall()}

        site_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, status, timezone,
                    created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'SITE-S', 'Site S', :type_id, 'ACTIVE', 'Asia/Kolkata',
                    :admin_id, :admin_id, 1
                );
                """
            ),
            {"id": site_id, "type_id": types["SITE"], "admin_id": admin_user_id},
        )

        plant_a_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'PLANT-A', 'Plant A', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": plant_a_id,
                "type_id": types["PLANT"],
                "parent_id": site_id,
                "admin_id": admin_user_id,
            },
        )

        area_a1_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'AREA-A1', 'Area A1', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": area_a1_id,
                "type_id": types["AREA"],
                "parent_id": plant_a_id,
                "admin_id": admin_user_id,
            },
        )

        room_a1_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'ROOM-A1', 'Room A1', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": room_a1_id,
                "type_id": types["ROOM"],
                "parent_id": area_a1_id,
                "admin_id": admin_user_id,
            },
        )

        plant_b_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'PLANT-B', 'Plant B', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": plant_b_id,
                "type_id": types["PLANT"],
                "parent_id": site_id,
                "admin_id": admin_user_id,
            },
        )

        area_b1_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, created_by_user_id, updated_by_user_id, version
                ) VALUES (
                    :id, 'AREA-B1', 'Area B1', :type_id, :parent_id,
                    'ACTIVE', 'Asia/Kolkata', :admin_id, :admin_id, 1
                );
                """
            ),
            {
                "id": area_b1_id,
                "type_id": types["AREA"],
                "parent_id": plant_b_id,
                "admin_id": admin_user_id,
            },
        )

        await session.commit()
        return {
            "site_s": site_id,
            "plant_a": plant_a_id,
            "area_a1": area_a1_id,
            "room_a1": room_a1_id,
            "plant_b": plant_b_id,
            "area_b1": area_b1_id,
        }


# ── 1. Read Operations & Scope Isolation ──────────────────────────────────────


@pytest.mark.anyio
async def test_list_locations_scoped_filtering_and_parent_masking(
    real_db_client: AsyncClient,
) -> None:
    """Restricted list query returns only accessible subtree and masks scope root parents."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    # Create user restricted to Plant A
    user_a_id, token_a = await _create_user_with_role("user-a-list@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # Execute GET /locations as restricted user
    res = await real_db_client.get(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res.status_code == 200
    data = res.json()
    item_ids = {item["id"] for item in data["items"]}

    # Must contain Plant A, Area A1, Room A1; must NOT contain Site S, Plant B, Area B1
    assert str(locs["plant_a"]) in item_ids
    assert str(locs["area_a1"]) in item_ids
    assert str(locs["room_a1"]) in item_ids
    assert str(locs["site_s"]) not in item_ids
    assert str(locs["plant_b"]) not in item_ids
    assert str(locs["area_b1"]) not in item_ids
    assert data["total"] == 3

    # Check parent masking: Plant A is the scope root, so its parent must be None
    plant_a_item = next(item for item in data["items"] if item["id"] == str(locs["plant_a"]))
    assert plant_a_item["parent_location_id"] is None

    # Area A1's parent is in scope (Plant A), so it is preserved
    area_a1_item = next(item for item in data["items"] if item["id"] == str(locs["area_a1"]))
    assert area_a1_item["parent_location_id"] == str(locs["plant_a"])


@pytest.mark.anyio
async def test_list_locations_root_filtering_scoping(real_db_client: AsyncClient) -> None:
    """is_root=True returns installation root for Global, effective scope roots for restricted."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-roots@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Restricted user queries roots
    res_restr = await real_db_client.get(
        "/api/v1/locations?is_root=true",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_restr.status_code == 200
    restr_items = res_restr.json()["items"]
    assert len(restr_items) == 1
    assert restr_items[0]["id"] == str(locs["plant_a"])
    assert restr_items[0]["parent_location_id"] is None

    # 2. Global admin queries roots
    res_global = await real_db_client.get(
        "/api/v1/locations?is_root=true",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res_global.status_code == 200
    global_items = res_global.json()["items"]
    assert len(global_items) == 1
    assert global_items[0]["id"] == str(locs["site_s"])


@pytest.mark.anyio
async def test_get_location_tree_scoped(real_db_client: AsyncClient) -> None:
    """get_tree returns effective roots for restricted user and rejects out-of-scope root_id."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-tree@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Tree without root_id -> starts at Plant A
    res = await real_db_client.get(
        "/api/v1/locations/tree",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res.status_code == 200
    tree = res.json()
    assert len(tree) == 1
    assert tree[0]["id"] == str(locs["plant_a"])
    assert len(tree[0]["children"]) == 1
    assert tree[0]["children"][0]["id"] == str(locs["area_a1"])

    # 2. Tree with out-of-scope root_id -> 404
    res_bad = await real_db_client.get(
        f"/api/v1/locations/tree?root_id={locs['plant_b']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_bad.status_code == 404


@pytest.mark.anyio
async def test_get_location_detail_and_breadcrumbs_scoping(real_db_client: AsyncClient) -> None:
    """Detail endpoint returns 404 on out-of-scope, masks parent, and truncates breadcrumbs."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-detail@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. In-scope scope root (Plant A)
    res_plant = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_plant.status_code == 200
    data_plant = res_plant.json()
    assert data_plant["parent_location_id"] is None  # Masked!
    assert len(data_plant["breadcrumbs"]) == 1
    assert data_plant["breadcrumbs"][0]["id"] == str(locs["plant_a"])  # No Site S!

    # 2. In-scope descendant (Area A1)
    res_area = await real_db_client.get(
        f"/api/v1/locations/{locs['area_a1']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_area.status_code == 200
    data_area = res_area.json()
    assert data_area["parent_location_id"] == str(locs["plant_a"])
    assert len(data_area["breadcrumbs"]) == 2
    assert data_area["breadcrumbs"][0]["id"] == str(locs["plant_a"])
    assert data_area["breadcrumbs"][1]["id"] == str(locs["area_a1"])

    # 3. Out-of-scope sibling (Plant B) -> 404
    res_plant_b = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_plant_b.status_code == 404

    # 4. Out-of-scope ancestor (Site S) -> 404
    res_site = await real_db_client.get(
        f"/api/v1/locations/{locs['site_s']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_site.status_code == 404


@pytest.mark.anyio
async def test_get_children_and_descendants_scoping(real_db_client: AsyncClient) -> None:
    """Children and descendants endpoints enforce scope: in-scope succeeds, out-of-scope 404s."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-nav@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # In-scope children
    res_c_ok = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/children",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_c_ok.status_code == 200
    assert len(res_c_ok.json()) == 1
    assert res_c_ok.json()[0]["id"] == str(locs["area_a1"])

    # Out-of-scope children -> 404
    res_c_bad = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}/children",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_c_bad.status_code == 404

    # In-scope descendants
    res_d_ok = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/descendants",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_d_ok.status_code == 200
    desc_ids = {d["id"] for d in res_d_ok.json()}
    assert desc_ids == {str(locs["area_a1"]), str(locs["room_a1"])}

    # Out-of-scope descendants -> 404
    res_d_bad = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}/descendants",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_d_bad.status_code == 404


# ── 2. Write Operations & Boundary Checks ─────────────────────────────────────


@pytest.mark.anyio
async def test_location_creation_scope_boundaries(real_db_client: AsyncClient) -> None:
    """Restricted user cannot create root location (403) or child under bad parent (403)."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types_map = {t["code"]: t["id"] for t in types_res.json()}

    user_a_id, token_a = await _create_user_with_role("user-a-create@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Attempt root creation -> 403 Forbidden
    res_root = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "name": "Restricted Root Attempt",
            "location_type_id": types_map["PLANT"],
            "location_code": "PLANT-FORBIDDEN",
        },
    )
    assert res_root.status_code == 403
    assert "Restricted users cannot create root locations" in res_root.text

    # 2. Attempt child creation under out-of-scope parent (Plant B) -> 403 Forbidden
    res_child_bad = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "name": "Restricted Child Under Plant B",
            "location_type_id": types_map["AREA"],
            "parent_location_id": str(locs["plant_b"]),
            "location_code": "AREA-B-BAD",
        },
    )
    assert res_child_bad.status_code == 403
    assert "outside user access scope" in res_child_bad.text

    # 3. Create child under in-scope parent (Area A1) -> 201 Created
    res_child_ok = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "name": "Valid Child Room A2",
            "location_type_id": types_map["ROOM"],
            "parent_location_id": str(locs["area_a1"]),
            "location_code": "ROOM-A2",
        },
    )
    assert res_child_ok.status_code == 201
    assert res_child_ok.json()["parent_location_id"] == str(locs["area_a1"])


@pytest.mark.anyio
async def test_location_update_and_move_scope_boundaries(real_db_client: AsyncClient) -> None:
    """PATCH updates and moves enforce scope boundaries for source and target parents."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-update@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Update out-of-scope location (Plant B) -> 404
    res_up_bad = await real_db_client.patch(
        f"/api/v1/locations/{locs['plant_b']}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"name": "Hacked Plant B", "version": 1},
    )
    assert res_up_bad.status_code == 404

    # 2. Update in-scope location (Area A1) -> 200
    res_up_ok = await real_db_client.patch(
        f"/api/v1/locations/{locs['area_a1']}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"name": "Updated Area A1 Name", "version": 1},
    )
    assert res_up_ok.status_code == 200
    assert res_up_ok.json()["name"] == "Updated Area A1 Name"

    # 3. Move out-of-scope source (Area B1) -> 404
    res_move_src_bad = await real_db_client.patch(
        f"/api/v1/locations/{locs['area_b1']}/parent",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"new_parent_location_id": str(locs["plant_a"]), "version": 1},
    )
    assert res_move_src_bad.status_code == 404

    # 4. Move in-scope source to out-of-scope target parent (Plant B) -> 403 Forbidden
    res_move_tgt_bad = await real_db_client.patch(
        f"/api/v1/locations/{locs['room_a1']}/parent",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"new_parent_location_id": str(locs["area_b1"]), "version": 1},
    )
    assert res_move_tgt_bad.status_code == 403

    # 5. Move in-scope source to root level -> 403 Forbidden
    res_move_root_bad = await real_db_client.patch(
        f"/api/v1/locations/{locs['room_a1']}/parent",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"new_parent_location_id": None, "version": 1},
    )
    assert res_move_root_bad.status_code == 403


# ── 3. Lifecycle & Subtree Operations ─────────────────────────────────────────


@pytest.mark.anyio
async def test_lifecycle_and_subtree_operations_scoping(real_db_client: AsyncClient) -> None:
    """Lifecycle endpoints return 404 when target location is out of caller scope."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-life@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Summary on out-of-scope location -> 404
    res_sum = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}/summary",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_sum.status_code == 404

    # 1b. Summary on in-scope location -> 200
    res_sum_ok = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/summary",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_sum_ok.status_code == 200

    # 2. Deactivate out-of-scope location -> 404
    res_deact = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/deactivate",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"version": 1},
    )
    assert res_deact.status_code == 404

    # 3. Reactivate out-of-scope location -> 404
    res_react = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/reactivate",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"version": 1},
    )
    assert res_react.status_code == 404

    # 4. Archive out-of-scope location -> 404
    res_arch = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/archive",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"version": 1},
    )
    assert res_arch.status_code == 404

    # 5. Subtree dry-run deactivate out-of-scope -> 404
    res_sub_dry = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/deactivate-subtree/dry-run",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_sub_dry.status_code == 404

    # 5b. Subtree dry-run deactivate in-scope -> 200 OK
    res_sub_dry_ok = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/deactivate-subtree/dry-run",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_sub_dry_ok.status_code == 200
    assert "snapshot_hash" in res_sub_dry_ok.json()

    # 6. Subtree execute deactivate out-of-scope -> 404
    res_sub_exec = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/deactivate-subtree/execute",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "expected_root_version": 1,
            "snapshot_hash": "a" * 64,
            "confirm": True,
        },
    )
    assert res_sub_exec.status_code == 404

    # 7. Subtree dry-run archive out-of-scope -> 404
    res_arch_dry = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/archive-subtree/dry-run",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_arch_dry.status_code == 404

    # 7b. Subtree dry-run archive in-scope -> 200 OK
    res_arch_dry_ok = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/archive-subtree/dry-run",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_arch_dry_ok.status_code == 200
    assert "snapshot_hash" in res_arch_dry_ok.json()

    # 8. Subtree execute archive out-of-scope -> 404
    res_arch_exec = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/archive-subtree/execute",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "expected_root_version": 1,
            "snapshot_hash": "a" * 64,
            "confirm": True,
        },
    )
    assert res_arch_exec.status_code == 404


# ── 4. Team Responsibilities, Documents & IDOR Security ───────────────────────


@pytest.mark.anyio
async def test_teams_and_documents_scope_and_idor(real_db_client: AsyncClient) -> None:
    """Team/document operations reject out-of-scope locations and block IDOR attacks."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    # Attach document to Plant A and Plant B using admin client
    pdf_content = b"%PDF-1.4 minimal test pdf"
    att_a_res = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("doc_a.pdf", pdf_content, "application/pdf")},
    )
    assert att_a_res.status_code == 201
    att_a_id = att_a_res.json()["id"]

    att_b_res = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/documents",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("doc_b.pdf", pdf_content, "application/pdf")},
    )
    assert att_b_res.status_code == 201
    att_b_id = att_b_res.json()["id"]

    # Restricted user with access only to Plant A
    user_a_id, token_a = await _create_user_with_role("user-a-doc@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Access Plant B documents list -> 404
    res_list_b = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}/documents",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_list_b.status_code == 404

    # 2. Access Plant A documents list -> 200
    res_list_a = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/documents",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_list_a.status_code == 200
    assert len(res_list_a.json()) == 1
    assert res_list_a.json()[0]["id"] == att_a_id

    # 3. IDOR Attack: Attempt to download Plant B document using Plant A's URL
    res_idor = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/documents/{att_b_id}/content",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_idor.status_code == 404

    # 4. IDOR Attack: Attempt to delete Plant B document using Plant A's URL
    res_idor_del = await real_db_client.delete(
        f"/api/v1/locations/{locs['plant_a']}/documents/{att_b_id}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_idor_del.status_code == 404


# ── 5. Immediate Authorization Update ─────────────────────────────────────────


@pytest.mark.anyio
async def test_immediate_scope_authorization_update(real_db_client: AsyncClient) -> None:
    """Scope changes take effect immediately on next request without token refresh or restart."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-immediate@cmms.org", org_id)

    # 1. User initially restricted to Plant A
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # User cannot see Plant B
    res_before = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_before.status_code == 404

    # 2. Admin assigns Plant B to User A as well
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "scope_mode": "RESTRICTED",
            "location_ids": [str(locs["plant_a"]), str(locs["plant_b"])],
        },
    )

    # 3. User immediately requests Plant B with the SAME token -> 200 OK!
    res_after = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_after.status_code == 200
    assert res_after.json()["id"] == str(locs["plant_b"])


# ── 6. Additional Targeted Route-by-Route Scope Hardening ─────────────────────


@pytest.mark.anyio
async def test_teams_assignment_and_removal_scope_boundaries(
    real_db_client: AsyncClient,
) -> None:
    """Team assignment and removal endpoints enforce location scope boundaries."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    # Create team
    team_res = await real_db_client.post(
        "/api/v1/teams",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"team_code": "ELEC-SCOPE", "name": "Electrical Scope Team"},
    )
    assert team_res.status_code == 201
    team_id = team_res.json()["id"]

    # Restricted user with access only to Plant A
    user_a_id, token_a = await _create_user_with_role("user-a-team@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Assign team to out-of-scope location (Plant B) -> 404 Not Found
    res_assign_bad = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/teams",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"team_id": team_id, "responsibility_type": "PRIMARY"},
    )
    assert res_assign_bad.status_code == 404

    # 2. Assign team to in-scope location (Plant A) -> 200 OK
    res_assign_ok = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/teams",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"team_id": team_id, "responsibility_type": "PRIMARY"},
    )
    assert res_assign_ok.status_code == 200
    assert any(t["team_id"] == team_id for t in res_assign_ok.json()["teams"])

    # 3. Remove team from out-of-scope location (Plant B) -> 404 Not Found
    res_remove_bad = await real_db_client.delete(
        f"/api/v1/locations/{locs['plant_b']}/teams/{team_id}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_remove_bad.status_code == 404

    # 4. Remove team from in-scope location (Plant A) -> 200 OK
    res_remove_ok = await real_db_client.delete(
        f"/api/v1/locations/{locs['plant_a']}/teams/{team_id}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_remove_ok.status_code == 200
    assert not any(t["team_id"] == team_id for t in res_remove_ok.json()["teams"])


@pytest.mark.anyio
async def test_documents_upload_content_and_delete_scope_boundaries(
    real_db_client: AsyncClient,
) -> None:
    """Document upload, download content, and delete endpoints enforce scope boundaries."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-doc-ops@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    pdf_content = b"%PDF-1.4 test document upload content"

    # 1. Upload to out-of-scope location (Plant B) -> 404 Not Found
    res_up_bad = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_b']}/documents",
        headers={"Authorization": f"Bearer {token_a}"},
        files={"file": ("drawing.pdf", pdf_content, "application/pdf")},
    )
    assert res_up_bad.status_code == 404

    # 2. Upload to in-scope location (Plant A) -> 201 Created
    res_up_ok = await real_db_client.post(
        f"/api/v1/locations/{locs['plant_a']}/documents",
        headers={"Authorization": f"Bearer {token_a}"},
        files={"file": ("drawing.pdf", pdf_content, "application/pdf")},
    )
    assert res_up_ok.status_code == 201
    doc_id = res_up_ok.json()["id"]

    # 3. Download content from in-scope location -> 200 OK
    res_down_ok = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_a']}/documents/{doc_id}/content",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_down_ok.status_code == 200
    assert res_down_ok.content == pdf_content

    # 4. Download content via out-of-scope location -> 404 Not Found
    res_down_bad = await real_db_client.get(
        f"/api/v1/locations/{locs['plant_b']}/documents/{doc_id}/content",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_down_bad.status_code == 404

    # 5. Delete document on out-of-scope location -> 404 Not Found
    res_del_bad = await real_db_client.delete(
        f"/api/v1/locations/{locs['plant_b']}/documents/{doc_id}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_del_bad.status_code == 404

    # 6. Delete document on in-scope location -> 204 No Content
    res_del_ok = await real_db_client.delete(
        f"/api/v1/locations/{locs['plant_a']}/documents/{doc_id}",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_del_ok.status_code == 204


@pytest.mark.anyio
async def test_generic_patch_cannot_bypass_move_rules(
    real_db_client: AsyncClient,
) -> None:
    """Generic PATCH cannot modify parent_location_id (rejected 422) or out-of-scope (404)."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-patch@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Attempt to inject parent_location_id into generic PATCH -> 422 Unprocessable Entity
    res_inject = await real_db_client.patch(
        f"/api/v1/locations/{locs['area_a1']}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "name": "Area A1 Reparent Hack",
            "parent_location_id": str(locs["plant_b"]),
            "version": 1,
        },
    )
    assert res_inject.status_code == 422
    assert "extra_forbidden" in res_inject.text

    # 2. Attempt generic PATCH on out-of-scope location -> 404 Not Found
    res_patch_bad = await real_db_client.patch(
        f"/api/v1/locations/{locs['plant_b']}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"name": "Hacked Plant B", "version": 1},
    )
    assert res_patch_bad.status_code == 404


@pytest.mark.anyio
async def test_restricted_search_and_pagination_scoped_counts(
    real_db_client: AsyncClient,
) -> None:
    """Restricted users receive accurate scoped total counts with pagination and search."""
    admin = await _setup_active_admin(real_db_client)
    admin_id, org_id = await _get_admin_user_and_org(admin["email"])
    locs = await _create_standard_hierarchy(admin_id)

    user_a_id, token_a = await _create_user_with_role("user-a-page@cmms.org", org_id)
    await real_db_client.put(
        f"/api/v1/users/{user_a_id}/location-scopes",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"scope_mode": "RESTRICTED", "location_ids": [str(locs["plant_a"])]},
    )

    # 1. Search for "Plant": restricted user sees only Plant A; Plant B is excluded
    res_search = await real_db_client.get(
        "/api/v1/locations?search=Plant",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_search.status_code == 200
    search_data = res_search.json()
    assert search_data["total"] == 1
    assert len(search_data["items"]) == 1
    assert search_data["items"][0]["id"] == str(locs["plant_a"])

    # Global admin searching "Plant" sees both Plant A and Plant B
    res_admin_search = await real_db_client.get(
        "/api/v1/locations?search=Plant",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res_admin_search.status_code == 200
    assert res_admin_search.json()["total"] == 2

    # 2. Pagination: Restricted user has 3 accessible items (Plant A, Area A1, Room A1)
    res_page1 = await real_db_client.get(
        "/api/v1/locations?page=1&page_size=2",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_page1.status_code == 200
    page1_data = res_page1.json()
    assert page1_data["total"] == 3
    assert len(page1_data["items"]) == 2
    assert page1_data["page"] == 1

    res_page2 = await real_db_client.get(
        "/api/v1/locations?page=2&page_size=2",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_page2.status_code == 200
    page2_data = res_page2.json()
    assert page2_data["total"] == 3
    assert len(page2_data["items"]) == 1
    assert page2_data["page"] == 2

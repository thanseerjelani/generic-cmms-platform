"""API integration tests for Asset Master endpoints."""

from __future__ import annotations

import asyncio
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.assets.services.location_dependency import register_asset_location_dependency
from app.modules.identity.models import User
from app.modules.locations.protocols.dependency_checker import LocationDependencyRegistry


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
                    :id, :org_id, :email, :email, 'Asset Test User', 'ACTIVE',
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


async def _create_test_organization(name: str = "Asset Test Org") -> UUID:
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
async def test_asset_creation_lifecycle_and_validation(real_db_client: AsyncClient) -> None:
    """Verify asset creation, automatic code generation, validations, and field persistence."""
    org_id = await _create_test_organization("Asset Creation Org")
    _, manager_token = await _create_test_user_with_role("mgr_asset_create@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    # 1. Create a category
    cat_resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Rotary Equipment", "description": "Motors, pumps, and turbines"},
        headers=headers,
    )
    assert cat_resp.status_code == 201
    cat_id = cat_resp.json()["id"]

    # 2. Reject empty asset name (422)
    resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "", "category_id": cat_id},
        headers=headers,
    )
    assert resp.status_code == 422

    # 3. Create valid asset with full approved V1 fields
    payload = {
        "name": "  Centrifugal Feed Pump 01  ",
        "description": "Main boiler feedwater pump",
        "category_id": cat_id,
        "asset_level": "EQUIPMENT",
        "status": "ACTIVE",
        "technical_specifications": "Flow: 500 m3/h\nHead: 120 m\nPower: 75 kW",
        "manufacturer": "Sulzer",
        "model": "ZE-80",
        "serial_number": "SN-882910-X",
        "year_of_manufacture": 2022,
        "criticality_rating": "HIGH",
        "installation_date": "2022-04-15",
        "commissioning_date": "2022-05-01",
        "last_maintenance_date": "2023-01-10",
        "next_maintenance_date": "2023-07-10",
        "maintenance_type": "Preventive",
        "planned_production_time_hours": 160.5,
        "ideal_cycle_time_minutes": 12.0,
        "design_capacity": 500.0,
        "capacity_unit": "m3/h",
    }
    resp = await real_db_client.post("/api/v1/assets", json=payload, headers=headers)
    assert resp.status_code == 201
    created = resp.json()

    assert created["name"] == "Centrifugal Feed Pump 01"  # auto-trimmed
    assert created["asset_code"].startswith("ASSET-")
    assert created["category"]["id"] == cat_id
    assert created["category"]["name"] == "Rotary Equipment"
    assert created["asset_level"] == "EQUIPMENT"
    assert created["status"] == "ACTIVE"
    assert created["criticality_rating"] == "HIGH"
    assert created["manufacturer"] == "Sulzer"
    assert created["year_of_manufacture"] == 2022
    assert float(created["design_capacity"]) == 500.0
    assert created["capacity_unit"] == "m3/h"
    assert created["is_archived"] is False
    assert created["archived_at"] is None
    assert created["id"] is not None

    # 4. Create an asset with Unassigned category (category_id = None)
    unassigned_payload = {
        "name": "Uncategorized Motor",
        "category_id": None,
    }
    resp_unassigned = await real_db_client.post(
        "/api/v1/assets", json=unassigned_payload, headers=headers
    )
    assert resp_unassigned.status_code == 201
    data_unassigned = resp_unassigned.json()
    assert data_unassigned["category"] is None
    assert data_unassigned["asset_level"] == "UNASSIGNED"
    assert data_unassigned["status"] == "ACTIVE"

    # 5. Archive category and verify assigning it is rejected (409 Conflict)
    await real_db_client.post(f"/api/v1/asset-categories/{cat_id}/archive", headers=headers)
    resp_arch_cat = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Pump with Archived Cat", "category_id": cat_id},
        headers=headers,
    )
    assert resp_arch_cat.status_code == 409
    assert resp_arch_cat.json()["error"] == "CATEGORY_ARCHIVED"

    # 6. Reject non-existent category (404)
    resp_missing_cat = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Pump Missing Cat", "category_id": str(uuid4())},
        headers=headers,
    )
    assert resp_missing_cat.status_code == 404
    assert resp_missing_cat.json()["error"] == "CATEGORY_NOT_FOUND"


@pytest.mark.anyio
async def test_asset_search_filtering_and_pagination(real_db_client: AsyncClient) -> None:
    """Verify multi-parameter search, filtering by category/status/level, and pagination."""
    org_id = await _create_test_organization("Asset Search Org")
    _, manager_token = await _create_test_user_with_role("mgr_asset_search@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    # Create category
    cat_resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Hydraulics"},
        headers=headers,
    )
    cat_id = cat_resp.json()["id"]

    # Create 3 assets
    await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Hydraulic Press Alpha",
            "category_id": cat_id,
            "status": "ACTIVE",
            "asset_level": "STATION",
            "criticality_rating": "CRITICAL",
            "manufacturer": "Schuler",
            "model": "HP-500",
        },
        headers=headers,
    )
    await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Hydraulic Pump Beta",
            "category_id": cat_id,
            "status": "UNDER_MAINTENANCE",
            "asset_level": "EQUIPMENT",
            "criticality_rating": "HIGH",
            "manufacturer": "Bosch Rexroth",
            "model": "A10VSO",
        },
        headers=headers,
    )
    await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Standby Filter Unit",
            "category_id": None,
            "status": "INACTIVE",
            "asset_level": "COMPONENT",
            "criticality_rating": "LOW",
            "manufacturer": "Hydac",
        },
        headers=headers,
    )

    # 1. Search by name partial
    resp = await real_db_client.get("/api/v1/assets?search=Press", headers=headers)
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == 1
    assert items[0]["name"] == "Hydraulic Press Alpha"

    # 2. Search by manufacturer
    resp = await real_db_client.get("/api/v1/assets?search=Bosch", headers=headers)
    assert resp.status_code == 200
    assert len(resp.json()["items"]) == 1
    assert resp.json()["items"][0]["model"] == "A10VSO"

    # 3. Filter by status
    resp = await real_db_client.get(
        "/api/v1/assets?status=UNDER_MAINTENANCE", headers=headers
    )
    assert resp.status_code == 200
    assert len(resp.json()["items"]) == 1
    assert resp.json()["items"][0]["name"] == "Hydraulic Pump Beta"

    # 4. Filter by unassigned category
    resp = await real_db_client.get(
        "/api/v1/assets?is_category_unassigned=true", headers=headers
    )
    assert resp.status_code == 200
    assert len(resp.json()["items"]) == 1
    assert resp.json()["items"][0]["name"] == "Standby Filter Unit"

    # 5. Filter by category UUID
    resp = await real_db_client.get(f"/api/v1/assets?category_id={cat_id}", headers=headers)
    assert resp.status_code == 200
    assert len(resp.json()["items"]) == 2

    # 6. Pagination check
    resp_p1 = await real_db_client.get("/api/v1/assets?page=1&page_size=2", headers=headers)
    assert resp_p1.status_code == 200
    p1_data = resp_p1.json()
    assert len(p1_data["items"]) == 2
    assert p1_data["total"] == 3
    assert p1_data["total_pages"] == 2


@pytest.mark.anyio
async def test_global_location_filter_and_descendant_resolution(
    real_db_client: AsyncClient,
) -> None:
    """Selecting a parent location returns assets at that location plus all descendant locations."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = await _create_test_organization("Location Filter Org")
    _, manager_token = await _create_test_user_with_role("mgr_loc_filter@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    # Setup 3-tier location hierarchy: Plant -> Building -> Production Area
    plant_id = uuid4()
    bldg_id = uuid4()
    area_id = uuid4()
    unrelated_loc_id = uuid4()

    async with session_factory() as session:
        # Get a location type
        type_res = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
        type_id = type_res.scalar_one()

        await session.execute(
            text(
                """
                INSERT INTO core.locations (id, location_code, name, location_type_id, status)
                VALUES (:id, 'LOC-PLANT-01', 'Main Manufacturing Plant', :type_id, 'ACTIVE');
                """
            ),
            {"id": plant_id, "type_id": type_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO core.locations (id, location_code, name, location_type_id,
                                            parent_location_id, status)
                VALUES (:id, 'LOC-BLDG-01', 'Building A', :type_id, :parent_id, 'ACTIVE');
                """
            ),
            {"id": bldg_id, "type_id": type_id, "parent_id": plant_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO core.locations (id, location_code, name, location_type_id,
                                            parent_location_id, status)
                VALUES (:id, 'LOC-AREA-01', 'Machining Bay 1', :type_id, :parent_id, 'ACTIVE');
                """
            ),
            {"id": area_id, "type_id": type_id, "parent_id": bldg_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO core.locations (id, location_code, name, location_type_id, status)
                VALUES (:id, 'LOC-WAREHOUSE', 'Remote Warehouse', :type_id, 'ACTIVE');
                """
            ),
            {"id": unrelated_loc_id, "type_id": type_id},
        )
        await session.commit()
    await engine.dispose()

    # Create assets at each tier
    await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Plant Substation Transformer", "location_id": str(plant_id)},
        headers=headers,
    )
    await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Building HVAC Unit", "location_id": str(bldg_id)},
        headers=headers,
    )
    await real_db_client.post(
        "/api/v1/assets",
        json={"name": "CNC Milling Machine", "location_id": str(area_id)},
        headers=headers,
    )
    await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Forklift Charger", "location_id": str(unrelated_loc_id)},
        headers=headers,
    )

    # 1. Global location filter on Plant -> should return all 3 assets in hierarchy
    resp_plant = await real_db_client.get(
        f"/api/v1/assets?location_id={plant_id}", headers=headers
    )
    assert resp_plant.status_code == 200
    plant_names = [a["name"] for a in resp_plant.json()["items"]]
    assert len(plant_names) == 3
    assert "Plant Substation Transformer" in plant_names
    assert "Building HVAC Unit" in plant_names
    assert "CNC Milling Machine" in plant_names
    assert "Forklift Charger" not in plant_names

    # 2. Filter on Building -> should return Building HVAC + CNC Machine
    resp_bldg = await real_db_client.get(
        f"/api/v1/assets?location_id={bldg_id}", headers=headers
    )
    assert resp_bldg.status_code == 200
    bldg_names = [a["name"] for a in resp_bldg.json()["items"]]
    assert len(bldg_names) == 2
    assert "Building HVAC Unit" in bldg_names
    assert "CNC Milling Machine" in bldg_names
    assert "Plant Substation Transformer" not in bldg_names

    # 3. Exact location filter (include_descendant_locations=false) on Plant -> only Substation
    resp_exact = await real_db_client.get(
        f"/api/v1/assets?location_id={plant_id}&include_descendant_locations=false",
        headers=headers,
    )
    assert resp_exact.status_code == 200
    exact_names = [a["name"] for a in resp_exact.json()["items"]]
    assert len(exact_names) == 1
    assert "Plant Substation Transformer" in exact_names


@pytest.mark.anyio
async def test_asset_status_transition_and_history(real_db_client: AsyncClient) -> None:
    """Verify status change operations, immutability of status history, and no-op rejection."""
    org_id = await _create_test_organization("Status Change Org")
    _, manager_token = await _create_test_user_with_role("mgr_status@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    create_resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Conveyor Belt Line 1", "status": "ACTIVE"},
        headers=headers,
    )
    assert create_resp.status_code == 201
    asset_id = create_resp.json()["id"]

    # 1. No-op status transition rejected (409 Conflict)
    noop_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/status",
        json={"new_status": "ACTIVE", "reason": "Redundant activation"},
        headers=headers,
    )
    assert noop_resp.status_code == 409
    assert noop_resp.json()["error"] == "STATUS_TRANSITION_NOOP"

    # 2. Transition ACTIVE -> UNDER_MAINTENANCE
    maint_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/status",
        json={"new_status": "UNDER_MAINTENANCE", "reason": "Drive motor overheating"},
        headers=headers,
    )
    assert maint_resp.status_code == 200
    assert maint_resp.json()["status"] == "UNDER_MAINTENANCE"

    # 3. Transition UNDER_MAINTENANCE -> ACTIVE
    active_resp = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/status",
        json={"new_status": "ACTIVE", "reason": "Bearing replaced and aligned"},
        headers=headers,
    )
    assert active_resp.status_code == 200
    assert active_resp.json()["status"] == "ACTIVE"

    # 4. Query status history endpoint
    hist_resp = await real_db_client.get(
        f"/api/v1/assets/{asset_id}/status-history", headers=headers
    )
    assert hist_resp.status_code == 200
    history = hist_resp.json()
    assert history["total"] == 2
    assert len(history["items"]) == 2

    # Newest transition first
    assert history["items"][0]["previous_status"] == "UNDER_MAINTENANCE"
    assert history["items"][0]["new_status"] == "ACTIVE"
    assert history["items"][0]["reason"] == "Bearing replaced and aligned"

    assert history["items"][1]["previous_status"] == "ACTIVE"
    assert history["items"][1]["new_status"] == "UNDER_MAINTENANCE"
    assert history["items"][1]["reason"] == "Drive motor overheating"


@pytest.mark.anyio
async def test_parent_child_operations_and_cycle_prevention(real_db_client: AsyncClient) -> None:
    """Verify parent assignment, removal, self-parenting and cycle detection via endpoints."""
    org_id = await _create_test_organization("Hierarchy Reparent Org")
    _, manager_token = await _create_test_user_with_role("mgr_reparent@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    # Create 3 assets: Line A -> Station B -> Component C
    resp_a = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Packaging Line A", "asset_level": "LINE"},
        headers=headers,
    )
    id_a = resp_a.json()["id"]

    resp_b = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Robotic Packer Station", "asset_level": "STATION"},
        headers=headers,
    )
    id_b = resp_b.json()["id"]

    resp_c = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Gripper Servo Motor", "asset_level": "COMPONENT"},
        headers=headers,
    )
    id_c = resp_c.json()["id"]

    # 1. Assign A as parent of B
    resp_assign = await real_db_client.post(
        f"/api/v1/assets/{id_b}/parent",
        json={"parent_asset_id": id_a},
        headers=headers,
    )
    assert resp_assign.status_code == 200
    assert resp_assign.json()["parent"]["id"] == id_a

    # 2. Assign B as parent of C
    resp_assign_c = await real_db_client.post(
        f"/api/v1/assets/{id_c}/parent",
        json={"parent_asset_id": id_b},
        headers=headers,
    )
    assert resp_assign_c.status_code == 200
    assert resp_assign_c.json()["parent"]["id"] == id_b

    # 3. Reject self-parenting (422)
    resp_self = await real_db_client.post(
        f"/api/v1/assets/{id_a}/parent",
        json={"parent_asset_id": id_a},
        headers=headers,
    )
    assert resp_self.status_code == 422
    assert resp_self.json()["error"] == "SELF_PARENTING_PROHIBITED"

    # 4. Reject circular assignment: attempting to make C the parent of A (422)
    resp_cycle = await real_db_client.post(
        f"/api/v1/assets/{id_a}/parent",
        json={"parent_asset_id": id_c},
        headers=headers,
    )
    assert resp_cycle.status_code == 422
    assert resp_cycle.json()["error"] == "CIRCULAR_HIERARCHY_DETECTED"

    # 5. Hierarchy query returns correct ancestry
    resp_hier = await real_db_client.get(f"/api/v1/assets/{id_c}/hierarchy", headers=headers)
    assert resp_hier.status_code == 200
    hier_data = resp_hier.json()
    ancestry_ids = [n["id"] for n in hier_data["ancestry"]]
    assert id_b in ancestry_ids
    assert id_a in ancestry_ids

    # 6. Remove parent from C
    resp_remove = await real_db_client.delete(f"/api/v1/assets/{id_c}/parent", headers=headers)
    assert resp_remove.status_code == 200
    assert resp_remove.json()["parent"] is None


@pytest.mark.anyio
async def test_asset_archival_and_child_blocker(real_db_client: AsyncClient) -> None:
    """Archiving an asset with active children is blocked; childless assets archive safely."""
    org_id = await _create_test_organization("Archive Safety Org")
    _, manager_token = await _create_test_user_with_role("mgr_archive@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    resp_parent = await real_db_client.post(
        "/api/v1/assets", json={"name": "Parent Assembly"}, headers=headers
    )
    parent_id = resp_parent.json()["id"]

    resp_child = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Child Component", "parent_asset_id": parent_id},
        headers=headers,
    )
    child_id = resp_child.json()["id"]

    # 1. Attempt to archive parent -> blocked because active child exists (409)
    resp_block = await real_db_client.post(
        f"/api/v1/assets/{parent_id}/archive", headers=headers
    )
    assert resp_block.status_code == 409
    assert resp_block.json()["error"] == "ASSET_HAS_ACTIVE_CHILDREN"

    # 2. Archive child first -> succeeds
    resp_child_arch = await real_db_client.post(
        f"/api/v1/assets/{child_id}/archive", headers=headers
    )
    assert resp_child_arch.status_code == 200
    assert resp_child_arch.json()["is_archived"] is True
    assert resp_child_arch.json()["status"] == "ACTIVE"  # status is preserved!

    # 3. Archive parent now that child is archived -> succeeds
    resp_parent_arch = await real_db_client.post(
        f"/api/v1/assets/{parent_id}/archive", headers=headers
    )
    assert resp_parent_arch.status_code == 200
    assert resp_parent_arch.json()["is_archived"] is True

    # 4. Modifying archived asset is rejected (409)
    resp_update_arch = await real_db_client.patch(
        f"/api/v1/assets/{parent_id}",
        json={"name": "New Name After Archive"},
        headers=headers,
    )
    assert resp_update_arch.status_code == 409
    assert resp_update_arch.json()["error"] == "ASSET_ARCHIVED"


@pytest.mark.anyio
async def test_asset_summary_metrics(real_db_client: AsyncClient) -> None:
    """Summary metrics compute accurate counts and distribution from persisted records."""
    org_id = await _create_test_organization("Summary Metrics Org")
    _, manager_token = await _create_test_user_with_role("mgr_summary@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    # Create category
    cat_resp = await real_db_client.post(
        "/api/v1/asset-categories", json={"name": "Electrical"}, headers=headers
    )
    cat_id = cat_resp.json()["id"]

    # 1. Active asset with category and CRITICAL
    await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Generator 01",
            "category_id": cat_id,
            "status": "ACTIVE",
            "criticality_rating": "CRITICAL",
        },
        headers=headers,
    )

    # 2. Under maintenance asset with category and HIGH
    await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Generator 02",
            "category_id": cat_id,
            "status": "UNDER_MAINTENANCE",
            "criticality_rating": "HIGH",
        },
        headers=headers,
    )

    # 3. Inactive asset without category (Unassigned) and LOW
    await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Spare Motor",
            "category_id": None,
            "status": "INACTIVE",
            "criticality_rating": "LOW",
        },
        headers=headers,
    )

    # Query summary endpoint
    resp = await real_db_client.get("/api/v1/assets/summary", headers=headers)
    assert resp.status_code == 200
    summary = resp.json()

    assert summary["total_assets"] == 3
    assert summary["active_assets"] == 1
    assert summary["under_maintenance_assets"] == 1
    assert summary["inactive_assets"] == 1
    assert summary["decommissioned_assets"] == 0
    assert summary["archived_assets"] == 0
    assert summary["unassigned_category_assets"] == 1
    assert summary["criticality_distribution"]["CRITICAL"] == 1
    assert summary["criticality_distribution"]["HIGH"] == 1
    assert summary["criticality_distribution"]["LOW"] == 1
    assert summary["criticality_distribution"]["MEDIUM"] == 0


@pytest.mark.anyio
async def test_asset_rbac_permissions(real_db_client: AsyncClient) -> None:
    """Verify role-based access control across all Asset Master operations."""
    org_id = await _create_test_organization("Asset RBAC Org")
    _, manager_token = await _create_test_user_with_role("mgr_rbac@test.com", org_id, "MANAGER")
    _, tech_token = await _create_test_user_with_role("tech_rbac@test.com", org_id, "TECHNICIAN")

    mgr_headers = {"Authorization": f"Bearer {manager_token}"}
    tech_headers = {"Authorization": f"Bearer {tech_token}"}

    # 1. Unauthenticated request (401)
    resp_unauth = await real_db_client.get("/api/v1/assets")
    assert resp_unauth.status_code == 401

    # 2. Technician can read list (200)
    resp_tech_list = await real_db_client.get("/api/v1/assets", headers=tech_headers)
    assert resp_tech_list.status_code == 200

    # 3. Technician cannot create asset (403)
    resp_tech_create = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Unauthorized Machine"},
        headers=tech_headers,
    )
    assert resp_tech_create.status_code == 403

    # Manager creates asset
    resp_mgr_create = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Authorized Machine"},
        headers=mgr_headers,
    )
    assert resp_mgr_create.status_code == 201
    asset_id = resp_mgr_create.json()["id"]

    # 4. Technician cannot update asset (403)
    resp_tech_update = await real_db_client.patch(
        f"/api/v1/assets/{asset_id}",
        json={"name": "Hacked Name"},
        headers=tech_headers,
    )
    assert resp_tech_update.status_code == 403

    # 5. Technician cannot change status (403)
    resp_tech_status = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/status",
        json={"new_status": "INACTIVE"},
        headers=tech_headers,
    )
    assert resp_tech_status.status_code == 403

    # 6. Technician cannot archive (403)
    resp_tech_arch = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/archive",
        headers=tech_headers,
    )
    assert resp_tech_arch.status_code == 403


@pytest.mark.anyio
async def test_location_dependency_checker_blocks_deactivation(
    real_db_client: AsyncClient,
) -> None:
    """Active asset attached to a location blocks that location from being deactivated/archived."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = await _create_test_organization("Dep Checker Org")
    _, manager_token = await _create_test_user_with_role("mgr_dep@test.com", org_id)
    headers = {"Authorization": f"Bearer {manager_token}"}

    loc_id = uuid4()
    async with session_factory() as session:
        type_res = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
        type_id = type_res.scalar_one()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (id, location_code, name, location_type_id, status)
                VALUES (:id, 'LOC-DEP-TEST', 'Testing Cell 01', :type_id, 'ACTIVE');
                """
            ),
            {"id": loc_id, "type_id": type_id},
        )
        await session.commit()
    await engine.dispose()

    # Create active asset at this location
    resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Vibration Tester", "location_id": str(loc_id), "status": "ACTIVE"},
        headers=headers,
    )
    assert resp.status_code == 201

    # Check that LocationDependencyRegistry reports blockers
    register_asset_location_dependency()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        deact_blockers = await LocationDependencyRegistry.check_deactivation_blockers(
            loc_id, session
        )
        assert len(deact_blockers) == 1
        assert deact_blockers[0].module == "ASSETS"
        assert deact_blockers[0].code == "LOCATION_HAS_ACTIVE_ASSETS"

        arch_blockers = await LocationDependencyRegistry.check_archive_blockers(loc_id, session)
        assert len(arch_blockers) == 1
        assert arch_blockers[0].module == "ASSETS"
        assert arch_blockers[0].code == "LOCATION_HAS_ATTACHED_ASSETS"
    await engine.dispose()


async def _assign_user_location_scope(user_id: UUID, location_id: UUID) -> None:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.user_location_scopes (user_id, location_id, created_at)
                VALUES (:user_id, :location_id, now());
                """
            ),
            {"user_id": user_id, "location_id": location_id},
        )
        await session.commit()
    await engine.dispose()


async def _create_test_location(name: str, parent_id: UUID | None = None) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    loc_id = uuid4()
    code = f"LOC-{uuid4().hex[:6].upper()}"
    async with session_factory() as session:
        type_res = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
        type_id = type_res.scalar_one()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id, status
                ) VALUES (:id, :code, :name, :type_id, :parent_id, 'ACTIVE');
                """
            ),
            {
                "id": loc_id,
                "code": code,
                "name": name,
                "type_id": type_id,
                "parent_id": parent_id,
            },
        )
        await session.commit()
    await engine.dispose()
    return loc_id


@pytest.mark.anyio
async def test_user_location_scope_enforcement_on_assets(real_db_client: AsyncClient) -> None:
    """Verify complete location scope restriction across all Asset listing, summary, and CRUD."""
    org_id = await _create_test_organization("Location Scoped Org")
    _, global_token = await _create_test_user_with_role("global_mgr@test.com", org_id)
    restricted_user, restricted_token = await _create_test_user_with_role(
        "restricted_tech@test.com", org_id, role_code="MANAGER"
    )

    global_headers = {"Authorization": f"Bearer {global_token}"}
    restricted_headers = {"Authorization": f"Bearer {restricted_token}"}

    # Setup 2 location branches: Plant 1 -> Bay 1, Plant 2 -> Line 2
    plant1_id = await _create_test_location("Plant 01")
    bay1_id = await _create_test_location("Bay 01", parent_id=plant1_id)
    plant2_id = await _create_test_location("Plant 02")
    line2_id = await _create_test_location("Line 02", parent_id=plant2_id)

    # Assign restricted_user scope strictly to Bay 1
    await _assign_user_location_scope(restricted_user.id, bay1_id)

    # Create 4 assets
    # Asset 1 in Bay 1 (in scope)
    r1 = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Bay 1 Pump", "location_id": str(bay1_id)},
        headers=global_headers,
    )
    assert r1.status_code == 201
    asset1_id = r1.json()["id"]

    # Asset 2 in Plant 1 parent (out of scope for Bay 1-scoped user)
    r2 = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Plant 1 Chiller", "location_id": str(plant1_id)},
        headers=global_headers,
    )
    assert r2.status_code == 201
    asset2_id = r2.json()["id"]

    # Asset 3 in Line 2 / Plant 2 (completely out of scope)
    r3 = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Line 2 Conveyor", "location_id": str(line2_id)},
        headers=global_headers,
    )
    assert r3.status_code == 201
    asset3_id = r3.json()["id"]

    # Asset 4 unassigned location (out of scope for restricted users)
    r4 = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Spare Motor Unassigned"},
        headers=global_headers,
    )
    assert r4.status_code == 201
    asset4_id = r4.json()["id"]

    # 1. Global user lists all assets -> sees all 4
    g_list = await real_db_client.get("/api/v1/assets", headers=global_headers)
    assert g_list.status_code == 200
    g_ids = {a["id"] for a in g_list.json()["items"]}
    assert {asset1_id, asset2_id, asset3_id, asset4_id}.issubset(g_ids)

    # 2. Restricted user lists assets -> sees ONLY Asset 1 in Bay 1
    r_list = await real_db_client.get("/api/v1/assets", headers=restricted_headers)
    assert r_list.status_code == 200
    r_items = r_list.json()["items"]
    r_ids = {a["id"] for a in r_items}
    assert asset1_id in r_ids
    assert asset2_id not in r_ids
    assert asset3_id not in r_ids
    assert asset4_id not in r_ids

    # 3. Restricted user summary -> counts only Asset 1
    r_sum = await real_db_client.get("/api/v1/assets/summary", headers=restricted_headers)
    assert r_sum.status_code == 200
    assert r_sum.json()["total_assets"] == 1
    assert r_sum.json()["active_assets"] == 1

    # 4. Restricted user tries to read out-of-scope assets -> 404
    for out_id in [asset2_id, asset3_id, asset4_id]:
        resp = await real_db_client.get(f"/api/v1/assets/{out_id}", headers=restricted_headers)
        assert resp.status_code == 404, f"Expected 404 for {out_id}, got {resp.status_code}"

    # 5. Restricted user tries to mutate out-of-scope asset -> 404
    resp_patch = await real_db_client.patch(
        f"/api/v1/assets/{asset3_id}",
        json={"name": "Hacked Conveyor"},
        headers=restricted_headers,
    )
    assert resp_patch.status_code == 404

    resp_status = await real_db_client.post(
        f"/api/v1/assets/{asset3_id}/status",
        json={"new_status": "INACTIVE"},
        headers=restricted_headers,
    )
    assert resp_status.status_code == 404

    resp_arch = await real_db_client.post(
        f"/api/v1/assets/{asset3_id}/archive",
        headers=restricted_headers,
    )
    assert resp_arch.status_code == 404

    # 6. Restricted user attempts to relocate Asset 1 to out-of-scope Plant 2 -> 404
    resp_reloc = await real_db_client.post(
        f"/api/v1/assets/{asset1_id}/relocate",
        json={"location_id": str(plant2_id)},
        headers=restricted_headers,
    )
    assert resp_reloc.status_code == 404

    # 7. Restricted user creates asset without location -> rejected (422 LocationMandatoryError)
    resp_create_noloc = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Restricted Asset Without Location"},
        headers=restricted_headers,
    )
    assert resp_create_noloc.status_code == 422

    # 8. Restricted user creates asset in out-of-scope location -> rejected (404)
    resp_create_badloc = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Restricted Asset in Plant 2", "location_id": str(plant2_id)},
        headers=restricted_headers,
    )
    assert resp_create_badloc.status_code == 404

    # 9. Restricted user queries with is_location_unassigned=True -> 0 items
    r_unassigned = await real_db_client.get(
        "/api/v1/assets?is_location_unassigned=true", headers=restricted_headers
    )
    assert r_unassigned.status_code == 200
    assert r_unassigned.json()["total"] == 0
    assert len(r_unassigned.json()["items"]) == 0

    r_sum_unassigned = await real_db_client.get(
        "/api/v1/assets/summary?is_location_unassigned=true", headers=restricted_headers
    )
    assert r_sum_unassigned.status_code == 200
    assert r_sum_unassigned.json()["total_assets"] == 0


@pytest.mark.anyio
async def test_asset_summary_counting_and_filter_parity(real_db_client: AsyncClient) -> None:
    """Verify total_assets excludes archived items and summary respects all filter params."""
    org_id = await _create_test_organization("Summary Parity Org")
    _, token = await _create_test_user_with_role("summary_parity@test.com", org_id)
    headers = {"Authorization": f"Bearer {token}"}

    # Create 2 categories
    cat_resp = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Hydraulics"},
        headers=headers,
    )
    hydraulics_id = cat_resp.json()["id"]

    cat_resp2 = await real_db_client.post(
        "/api/v1/asset-categories",
        json={"name": "Electrical"},
        headers=headers,
    )
    electrical_id = cat_resp2.json()["id"]

    # Create 3 active assets
    a1_resp = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Hydraulic Pump Alpha",
            "category_id": hydraulics_id,
            "criticality_rating": "HIGH",
            "manufacturer": "Bosch Rexroth",
            "asset_level": "EQUIPMENT",
        },
        headers=headers,
    )
    assert a1_resp.status_code == 201

    a2_resp = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Electrical Transformer Beta",
            "category_id": electrical_id,
            "criticality_rating": "LOW",
            "manufacturer": "ABB",
            "asset_level": "PLANT",
        },
        headers=headers,
    )
    assert a2_resp.status_code == 201

    a3_resp = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Unassigned Category Asset",
            "criticality_rating": "CRITICAL",
            "asset_level": "LINE",
        },
        headers=headers,
    )
    assert a3_resp.status_code == 201

    # Create 2 assets and archive them
    arch1_resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Decommissioned Motor", "category_id": hydraulics_id},
        headers=headers,
    )
    arch1_id = arch1_resp.json()["id"]
    await real_db_client.post(f"/api/v1/assets/{arch1_id}/archive", headers=headers)

    arch2_resp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Old Turbine", "category_id": electrical_id},
        headers=headers,
    )
    arch2_id = arch2_resp.json()["id"]
    await real_db_client.post(f"/api/v1/assets/{arch2_id}/archive", headers=headers)

    # 1. Unfiltered summary: total_assets must equal active non-archived count (3), NOT 5!
    sum_resp = await real_db_client.get("/api/v1/assets/summary", headers=headers)
    assert sum_resp.status_code == 200
    s_data = sum_resp.json()
    assert s_data["total_assets"] == 3
    assert s_data["active_assets"] == 3
    assert s_data["archived_assets"] == 2
    assert s_data["unassigned_category_assets"] == 1
    assert s_data["criticality_distribution"]["HIGH"] == 1
    assert s_data["criticality_distribution"]["LOW"] == 1
    assert s_data["criticality_distribution"]["CRITICAL"] == 1

    # Parity check: total_assets == active + inactive + under_maintenance + decommissioned
    assert s_data["total_assets"] == (
        s_data["active_assets"]
        + s_data["inactive_assets"]
        + s_data["under_maintenance_assets"]
        + s_data["decommissioned_assets"]
    )

    # 2. Filter summary by search="Pump" -> exactly 1 matching
    sum_search = await real_db_client.get("/api/v1/assets/summary?search=Pump", headers=headers)
    assert sum_search.status_code == 200
    assert sum_search.json()["total_assets"] == 1

    # 3. Filter summary by category_id=hydraulics_id -> 1 active, 1 archived
    sum_cat = await real_db_client.get(
        f"/api/v1/assets/summary?category_id={hydraulics_id}", headers=headers
    )
    assert sum_cat.status_code == 200
    assert sum_cat.json()["total_assets"] == 1
    assert sum_cat.json()["archived_assets"] == 1

    # 4. Filter summary by is_category_unassigned=true -> 1 active
    sum_nocat = await real_db_client.get(
        "/api/v1/assets/summary?is_category_unassigned=true", headers=headers
    )
    assert sum_nocat.status_code == 200
    assert sum_nocat.json()["total_assets"] == 1

    # 5. Filter summary by manufacturer="ABB" -> 1
    sum_mfg = await real_db_client.get(
        "/api/v1/assets/summary?manufacturer=ABB", headers=headers
    )
    assert sum_mfg.status_code == 200
    assert sum_mfg.json()["total_assets"] == 1

    # 6. Filter summary by criticality_rating="CRITICAL" -> 1
    sum_crit = await real_db_client.get(
        "/api/v1/assets/summary?criticality_rating=CRITICAL", headers=headers
    )
    assert sum_crit.status_code == 200
    assert sum_crit.json()["total_assets"] == 1


@pytest.mark.anyio
async def test_asset_no_location_filter_and_validation(real_db_client: AsyncClient) -> None:
    """Verify is_location_unassigned filter and rejection of conflicting parameters."""
    org_id = await _create_test_organization("No Location Filter Org")
    _, token = await _create_test_user_with_role("noloc_filter@test.com", org_id)
    headers = {"Authorization": f"Bearer {token}"}

    loc_id = await _create_test_location("Specific Cell")

    # 1. Conflicting query: location_id + is_location_unassigned=True -> 422
    resp_conflict_list = await real_db_client.get(
        f"/api/v1/assets?location_id={loc_id}&is_location_unassigned=true",
        headers=headers,
    )
    assert resp_conflict_list.status_code == 422

    resp_conflict_sum = await real_db_client.get(
        f"/api/v1/assets/summary?location_id={loc_id}&is_location_unassigned=true",
        headers=headers,
    )
    assert resp_conflict_sum.status_code == 422

    # 2. Create 1 asset with location and 1 without location
    await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Located Asset", "location_id": str(loc_id)},
        headers=headers,
    )
    r_unloc = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Floating Asset"},
        headers=headers,
    )
    unloc_id = r_unloc.json()["id"]

    # 3. Query is_location_unassigned=true
    resp_unloc = await real_db_client.get(
        "/api/v1/assets?is_location_unassigned=true", headers=headers
    )
    assert resp_unloc.status_code == 200
    items = resp_unloc.json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == unloc_id
    assert items[0]["location"] is None


@pytest.mark.anyio
async def test_concurrent_hierarchy_cycles_prevented_by_advisory_lock(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent opposite and disjoint cycle attempts are serialized and rejected."""
    org_id = await _create_test_organization("Concurrency Advisory Org")
    _, token = await _create_test_user_with_role("conc_mgr@test.com", org_id)
    headers = {"Authorization": f"Bearer {token}"}

    # --- Test Case A: 2-node opposite cycle (A -> B vs B -> A) ---
    r_a = await real_db_client.post("/api/v1/assets", json={"name": "Node A"}, headers=headers)
    r_b = await real_db_client.post("/api/v1/assets", json={"name": "Node B"}, headers=headers)
    node_a = r_a.json()["id"]
    node_b = r_b.json()["id"]

    async def _assign_a_to_b() -> int:
        res = await real_db_client.post(
            f"/api/v1/assets/{node_a}/parent",
            json={"parent_asset_id": node_b},
            headers=headers,
        )
        return res.status_code

    async def _assign_b_to_a() -> int:
        res = await real_db_client.post(
            f"/api/v1/assets/{node_b}/parent",
            json={"parent_asset_id": node_a},
            headers=headers,
        )
        return res.status_code

    results = await asyncio.gather(_assign_a_to_b(), _assign_b_to_a())
    # Exactly one must succeed (200) and one must be rejected (422)
    assert sorted(results) == [200, 422], f"Expected [200, 422], got {results}"

    # --- Test Case B: 4-node disjoint cycle attempt ---
    # Setup initial valid chains: A -> B and C -> D
    r_n1 = await real_db_client.post("/api/v1/assets", json={"name": "Chain N1"}, headers=headers)
    r_n2 = await real_db_client.post("/api/v1/assets", json={"name": "Chain N2"}, headers=headers)
    r_n3 = await real_db_client.post("/api/v1/assets", json={"name": "Chain N3"}, headers=headers)
    r_n4 = await real_db_client.post("/api/v1/assets", json={"name": "Chain N4"}, headers=headers)
    n1, n2, n3, n4 = (
        r_n1.json()["id"],
        r_n2.json()["id"],
        r_n3.json()["id"],
        r_n4.json()["id"],
    )

    # N1 child of N2 (N1 -> N2)
    await real_db_client.post(
        f"/api/v1/assets/{n1}/parent", json={"parent_asset_id": n2}, headers=headers
    )
    # N3 child of N4 (N3 -> N4)
    await real_db_client.post(
        f"/api/v1/assets/{n3}/parent", json={"parent_asset_id": n4}, headers=headers
    )

    # Concurrently attempt N2 -> N3 AND N4 -> N1 (which would create cycle)
    async def _link_2_to_3() -> int:
        res = await real_db_client.post(
            f"/api/v1/assets/{n2}/parent",
            json={"parent_asset_id": n3},
            headers=headers,
        )
        return res.status_code

    async def _link_4_to_1() -> int:
        res = await real_db_client.post(
            f"/api/v1/assets/{n4}/parent",
            json={"parent_asset_id": n1},
            headers=headers,
        )
        return res.status_code

    res_disjoint = await asyncio.gather(_link_2_to_3(), _link_4_to_1())
    assert sorted(res_disjoint) == [200, 422], f"Expected [200, 422], got {res_disjoint}"


@pytest.mark.anyio
async def test_location_scope_relationship_and_hierarchy_redaction(
    real_db_client: AsyncClient,
) -> None:
    """Verify relationship summaries and hierarchy subtrees redact inaccessible assets."""
    org_id = await _create_test_organization("Hierarchy Redaction Org")
    _, global_token = await _create_test_user_with_role("global_redact@test.com", org_id)
    restricted_user, restricted_token = await _create_test_user_with_role(
        "restricted_redact@test.com", org_id, role_code="MANAGER"
    )

    global_headers = {"Authorization": f"Bearer {global_token}"}
    restricted_headers = {"Authorization": f"Bearer {restricted_token}"}

    # Setup locations: Plant 1 -> Bay 1; Plant 2 -> Line 2
    plant1_id = await _create_test_location("Redact Plant 1")
    bay1_id = await _create_test_location("Redact Bay 1", parent_id=plant1_id)
    plant2_id = await _create_test_location("Redact Plant 2")
    line2_id = await _create_test_location("Redact Line 2", parent_id=plant2_id)

    # User is restricted ONLY to Bay 1
    await _assign_user_location_scope(restricted_user.id, bay1_id)

    # 1. Parent Asset P in Plant 1 (out of scope for restricted user)
    rp = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Plant 1 Header System", "location_id": str(plant1_id)},
        headers=global_headers,
    )
    assert rp.status_code == 201
    parent_p_id = rp.json()["id"]

    # 2. Main Asset A in Bay 1 (in scope for restricted user), child of P
    ra = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Bay 1 Main Skid",
            "location_id": str(bay1_id),
            "parent_asset_id": parent_p_id,
        },
        headers=global_headers,
    )
    assert ra.status_code == 201
    asset_a_id = ra.json()["id"]

    # 3. Child C1 in Bay 1 (in scope for restricted user), child of A
    rc1 = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Bay 1 Gauge C1",
            "location_id": str(bay1_id),
            "parent_asset_id": asset_a_id,
        },
        headers=global_headers,
    )
    assert rc1.status_code == 201
    child_c1_id = rc1.json()["id"]

    # 4. Child C2 in Line 2 (out of scope for restricted user), child of A
    rc2 = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Line 2 Sensor C2",
            "location_id": str(line2_id),
            "parent_asset_id": asset_a_id,
        },
        headers=global_headers,
    )
    assert rc2.status_code == 201
    child_c2_id = rc2.json()["id"]

    # --- A. Global User View of Asset A ---
    g_detail = await real_db_client.get(f"/api/v1/assets/{asset_a_id}", headers=global_headers)
    assert g_detail.status_code == 200
    g_data = g_detail.json()
    assert g_data["parent"] is not None
    assert g_data["parent"]["id"] == parent_p_id
    g_child_ids = {c["id"] for c in g_data["children"]}
    assert g_child_ids == {child_c1_id, child_c2_id}

    # --- B. Restricted User View of Asset A (Redaction of Inaccessible Assets) ---
    r_detail = await real_db_client.get(f"/api/v1/assets/{asset_a_id}", headers=restricted_headers)
    assert r_detail.status_code == 200
    r_data = r_detail.json()
    # Parent P is in Plant 1 (outside Bay 1 scope) -> MUST be redacted (None)
    assert r_data["parent"] is None, "Inaccessible parent was disclosed to restricted user!"
    # Child C2 is in Line 2 (outside Bay 1 scope) -> MUST be redacted from children list
    r_child_ids = {c["id"] for c in r_data["children"]}
    assert r_child_ids == {child_c1_id}, "Inaccessible child C2 was disclosed to restricted user!"

    # --- C. Restricted User View in Asset Listing ---
    r_list = await real_db_client.get("/api/v1/assets", headers=restricted_headers)
    assert r_list.status_code == 200
    r_items = {item["id"]: item for item in r_list.json()["items"]}
    assert r_items[asset_a_id]["parent"] is None, "Inaccessible parent leaked in asset list!"

    # --- D. Hierarchy API Redaction ---
    # Global user hierarchy on A: ancestry includes P; descendants include C1 and C2
    g_hier = await real_db_client.get(
        f"/api/v1/assets/{asset_a_id}/hierarchy", headers=global_headers
    )
    assert g_hier.status_code == 200
    g_h_data = g_hier.json()
    assert any(node["id"] == parent_p_id for node in g_h_data["ancestry"])
    g_desc_ids = {node["id"] for node in g_h_data["descendants"]}
    assert {child_c1_id, child_c2_id}.issubset(g_desc_ids)

    # Restricted user hierarchy on A:
    # Ancestry must NOT disclose P; descendants must NOT disclose C2
    r_hier = await real_db_client.get(
        f"/api/v1/assets/{asset_a_id}/hierarchy", headers=restricted_headers
    )
    assert r_hier.status_code == 200
    r_h_data = r_hier.json()
    assert not any(node["id"] == parent_p_id for node in r_h_data["ancestry"])
    r_desc_ids = {node["id"] for node in r_h_data["descendants"]}
    assert child_c1_id in r_desc_ids
    assert child_c2_id not in r_desc_ids, "Inaccessible descendant C2 leaked in hierarchy API!"

    # --- E. Status History Access Control ---
    # Change status of A and C2
    await real_db_client.post(
        f"/api/v1/assets/{asset_a_id}/status",
        json={"new_status": "INACTIVE", "reason": "Test status A"},
        headers=global_headers,
    )
    await real_db_client.post(
        f"/api/v1/assets/{child_c2_id}/status",
        json={"new_status": "INACTIVE", "reason": "Test status C2"},
        headers=global_headers,
    )

    # Restricted user accesses status-history of in-scope A -> 200
    r_hist_a = await real_db_client.get(
        f"/api/v1/assets/{asset_a_id}/status-history", headers=restricted_headers
    )
    assert r_hist_a.status_code == 200
    assert r_hist_a.json()["total"] >= 1

    # Restricted user accesses status-history of out-of-scope C2 -> 404
    r_hist_c2 = await real_db_client.get(
        f"/api/v1/assets/{child_c2_id}/status-history", headers=restricted_headers
    )
    assert r_hist_c2.status_code == 404

    # --- F. Parent Assignment and Removal by Restricted User ---
    # Create in-scope standalone node S1 in Bay 1
    rs1 = await real_db_client.post(
        "/api/v1/assets",
        json={"name": "Bay 1 Standalone S1", "location_id": str(bay1_id)},
        headers=restricted_headers,
    )
    assert rs1.status_code == 201
    s1_id = rs1.json()["id"]

    # Assigning out-of-scope parent P to S1 -> 404
    r_bad_parent = await real_db_client.post(
        f"/api/v1/assets/{s1_id}/parent",
        json={"parent_asset_id": parent_p_id},
        headers=restricted_headers,
    )
    assert r_bad_parent.status_code == 404

    # Assigning in-scope parent A to S1 -> 200
    r_good_parent = await real_db_client.post(
        f"/api/v1/assets/{s1_id}/parent",
        json={"parent_asset_id": asset_a_id},
        headers=restricted_headers,
    )
    assert r_good_parent.status_code == 200
    assert r_good_parent.json()["parent"]["id"] == asset_a_id

    # Removing parent on in-scope S1 -> 200
    r_rem_parent = await real_db_client.delete(
        f"/api/v1/assets/{s1_id}/parent",
        headers=restricted_headers,
    )
    assert r_rem_parent.status_code == 200
    assert r_rem_parent.json()["parent"] is None

    # Removing parent on out-of-scope C2 -> 404
    r_rem_bad = await real_db_client.delete(
        f"/api/v1/assets/{child_c2_id}/parent",
        headers=restricted_headers,
    )
    assert r_rem_bad.status_code == 404


@pytest.mark.anyio
async def test_summary_filter_parity_eleven_dimensions_fixture(
    real_db_client: AsyncClient,
) -> None:
    """Validate exact parity between Asset list and summary across all 11 filters."""
    org_id = await _create_test_organization("Parity Eleven Org")
    _, token = await _create_test_user_with_role("parity_eleven@test.com", org_id)
    headers = {"Authorization": f"Bearer {token}"}

    # Setup locations
    root_loc_id = await _create_test_location("Complex Root Location")
    child_loc_id = await _create_test_location("Complex Child Cell", parent_id=root_loc_id)
    other_loc_id = await _create_test_location("Other Plant Cell")

    # Setup categories
    cat_rot_resp = await real_db_client.post(
        "/api/v1/asset-categories", json={"name": "Rotary Category"}, headers=headers
    )
    cat_rot_id = cat_rot_resp.json()["id"]

    cat_stat_resp = await real_db_client.post(
        "/api/v1/asset-categories", json={"name": "Static Category"}, headers=headers
    )
    cat_stat_id = cat_stat_resp.json()["id"]

    # Seed Parent Asset
    parent_resp = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Master Turbine Generator",
            "category_id": cat_rot_id,
            "location_id": str(root_loc_id),
            "asset_level": "PLANT",
            "criticality_rating": "CRITICAL",
            "manufacturer": "Siemens Energy",
            "status": "ACTIVE",
        },
        headers=headers,
    )
    assert parent_resp.status_code == 201
    parent_id = parent_resp.json()["id"]

    # Seed child asset with parent
    c_child = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Turbine Blade Unit",
            "category_id": cat_rot_id,
            "location_id": str(child_loc_id),
            "parent_asset_id": parent_id,
            "asset_level": "COMPONENT",
            "criticality_rating": "HIGH",
            "manufacturer": "Siemens Energy",
            "status": "ACTIVE",
        },
        headers=headers,
    )
    assert c_child.status_code == 201

    # Seed inactive asset in child loc
    c_inact = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Standby Auxiliary Pump",
            "category_id": cat_stat_id,
            "location_id": str(child_loc_id),
            "asset_level": "EQUIPMENT",
            "criticality_rating": "MEDIUM",
            "manufacturer": "Sulzer",
            "status": "INACTIVE",
        },
        headers=headers,
    )
    assert c_inact.status_code == 201

    # Seed under_maintenance asset in other loc
    c_maint = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Emergency Feedwater System",
            "category_id": cat_rot_id,
            "location_id": str(other_loc_id),
            "asset_level": "LINE",
            "criticality_rating": "HIGH",
            "manufacturer": "Flowserve",
            "status": "UNDER_MAINTENANCE",
        },
        headers=headers,
    )
    assert c_maint.status_code == 201

    # Seed decommissioned asset with NO category and NO location
    c_decom = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Obsolete Scrubber",
            "asset_level": "EQUIPMENT",
            "criticality_rating": "LOW",
            "manufacturer": "Generic Corp",
            "status": "DECOMMISSIONED",
        },
        headers=headers,
    )
    assert c_decom.status_code == 201

    # Seed 2 archived assets (one in root loc, one in other loc)
    arch1 = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Archived Cooler A",
            "category_id": cat_stat_id,
            "location_id": str(root_loc_id),
            "criticality_rating": "LOW",
            "manufacturer": "Siemens Energy",
        },
        headers=headers,
    )
    await real_db_client.post(f"/api/v1/assets/{arch1.json()['id']}/archive", headers=headers)

    arch2 = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "Archived Valve B",
            "category_id": cat_rot_id,
            "location_id": str(other_loc_id),
            "criticality_rating": "MEDIUM",
            "manufacturer": "Sulzer",
        },
        headers=headers,
    )
    await real_db_client.post(f"/api/v1/assets/{arch2.json()['id']}/archive", headers=headers)

    # Helper to assert parity between list and summary
    async def assert_parity(query_str: str) -> None:
        q_prefix = f"?{query_str}" if query_str else ""
        list_resp = await real_db_client.get(f"/api/v1/assets{q_prefix}", headers=headers)
        assert list_resp.status_code == 200, f"List failed for query {query_str}"
        l_total = list_resp.json()["total"]

        sum_resp = await real_db_client.get(f"/api/v1/assets/summary{q_prefix}", headers=headers)
        assert sum_resp.status_code == 200, f"Summary failed for query {query_str}"
        s_data = sum_resp.json()

        assert l_total == s_data["total_assets"], (
            f"Parity mismatch for '{query_str}': list total={l_total}, "
            f"summary total={s_data['total_assets']}"
        )
        assert s_data["total_assets"] == (
            s_data["active_assets"]
            + s_data["inactive_assets"]
            + s_data["under_maintenance_assets"]
            + s_data["decommissioned_assets"]
        ), f"Sum of statuses mismatch for '{query_str}'"

    # 1. Unfiltered baseline
    await assert_parity("")

    # 2. Search
    await assert_parity("search=Turbine")
    await assert_parity("search=Siemens")

    # 3. Category
    await assert_parity(f"category_id={cat_rot_id}")
    await assert_parity(f"category_id={cat_stat_id}")

    # 4. Unassigned Category
    await assert_parity("is_category_unassigned=true")

    # 5. Asset Level
    await assert_parity("asset_level=EQUIPMENT")
    await assert_parity("asset_level=PLANT")
    await assert_parity("asset_level=COMPONENT")

    # 6. Criticality Rating
    await assert_parity("criticality_rating=CRITICAL")
    await assert_parity("criticality_rating=HIGH")
    await assert_parity("criticality_rating=MEDIUM")
    await assert_parity("criticality_rating=LOW")

    # 7. Parent Asset
    await assert_parity(f"parent_asset_id={parent_id}")

    # 8. Manufacturer
    await assert_parity("manufacturer=Siemens")
    await assert_parity("manufacturer=Sulzer")
    await assert_parity("manufacturer=Flowserve")

    # 9. Exact Location (without descendants)
    await assert_parity(f"location_id={root_loc_id}&include_descendant_locations=false")

    # 10. Descendant Location (including descendants)
    await assert_parity(f"location_id={root_loc_id}&include_descendant_locations=true")

    # 11. No Location
    await assert_parity("is_location_unassigned=true")

    # 12. Verification of Pagination Independence
    # When list is paginated to 1 item per page, summary must STILL return total matching
    p_list = await real_db_client.get(
        f"/api/v1/assets?category_id={cat_rot_id}&page=1&page_size=1",
        headers=headers,
    )
    assert p_list.status_code == 200
    assert len(p_list.json()["items"]) == 1
    assert p_list.json()["total"] == 3  # Master Turbine, Turbine Blade, Emergency Feedwater

    p_sum = await real_db_client.get(
        f"/api/v1/assets/summary?category_id={cat_rot_id}",
        headers=headers,
    )
    assert p_sum.status_code == 200
    assert p_sum.json()["total_assets"] == 3
    assert p_sum.json()["archived_assets"] == 1


@pytest.mark.anyio
async def test_concurrent_asset_creation_and_reassignment(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent asset creation with parent and parent reassignment are serialized."""
    org_id = await _create_test_organization("Concurrent Create Org")
    _, token = await _create_test_user_with_role("conc_create@test.com", org_id)
    headers = {"Authorization": f"Bearer {token}"}

    # Setup nodes P and Q
    rp = await real_db_client.post("/api/v1/assets", json={"name": "Parent P"}, headers=headers)
    rq = await real_db_client.post("/api/v1/assets", json={"name": "Target Q"}, headers=headers)
    pid = rp.json()["id"]
    qid = rq.json()["id"]

    # Concurrent Task 1: Create a new asset with parent = P
    # Concurrent Task 2: Reassign P's parent to Q
    async def _task_create() -> int:
        res = await real_db_client.post(
            "/api/v1/assets",
            json={"name": "Child of P", "parent_asset_id": pid},
            headers=headers,
        )
        return res.status_code

    async def _task_reassign() -> int:
        res = await real_db_client.post(
            f"/api/v1/assets/{pid}/parent",
            json={"parent_asset_id": qid},
            headers=headers,
        )
        return res.status_code

    results = await asyncio.gather(_task_create(), _task_reassign())
    assert results == [201, 200], f"Both concurrent operations should succeed: {results}"

    # Verify resulting hierarchy is valid and cycle-free
    hier_resp = await real_db_client.get(f"/api/v1/assets/{pid}/hierarchy", headers=headers)
    assert hier_resp.status_code == 200
    ancestry = hier_resp.json()["ancestry"]
    assert len(ancestry) == 1
    assert ancestry[0]["id"] == qid

    # Test Parent Removal Concurrency:
    # Concurrent Task 1: remove P's parent
    # Concurrent Task 2: reassign P's parent to another node
    rr = await real_db_client.post("/api/v1/assets", json={"name": "Target R"}, headers=headers)
    rid = rr.json()["id"]

    async def _task_remove() -> int:
        res = await real_db_client.delete(f"/api/v1/assets/{pid}/parent", headers=headers)
        return res.status_code

    async def _task_reassign_r() -> int:
        res = await real_db_client.post(
            f"/api/v1/assets/{pid}/parent",
            json={"parent_asset_id": rid},
            headers=headers,
        )
        return res.status_code

    rem_results = await asyncio.gather(_task_remove(), _task_reassign_r())
    assert rem_results == [200, 200], f"Expected [200, 200], got {rem_results}"


@pytest.mark.anyio
async def test_relocate_clear_location_and_capacity_unit_validation_am4b(
    real_db_client: AsyncClient,
) -> None:
    """Verify clearing location via relocate and capacity_unit enforcement on PATCH."""
    org_id = await _create_test_organization("AM4B Patch & Relocate Org")
    _, global_token = await _create_test_user_with_role("am4b_global@test.com", org_id)
    restricted_user, restricted_token = await _create_test_user_with_role(
        "am4b_restricted@test.com", org_id, role_code="MANAGER"
    )
    global_headers = {"Authorization": f"Bearer {global_token}"}
    restricted_headers = {"Authorization": f"Bearer {restricted_token}"}

    loc_id = await _create_test_location("AM4B Test Bay")
    await _assign_user_location_scope(restricted_user.id, loc_id)

    # Create asset with location and performance metrics
    create_resp = await real_db_client.post(
        "/api/v1/assets",
        json={
            "name": "AM4B Lathe",
            "location_id": str(loc_id),
            "design_capacity": "100.5",
            "capacity_unit": "parts/hr",
        },
        headers=global_headers,
    )
    assert create_resp.status_code == 201
    asset_id = create_resp.json()["id"]

    # 1. PATCH clearing capacity_unit while design_capacity remains set -> 422
    bad_patch = await real_db_client.patch(
        f"/api/v1/assets/{asset_id}",
        json={"capacity_unit": ""},
        headers=global_headers,
    )
    assert bad_patch.status_code == 422

    # 2. Restricted user cannot clear asset location -> 422
    restricted_clear = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/relocate",
        json={"location_id": None},
        headers=restricted_headers,
    )
    assert restricted_clear.status_code == 422

    # 3. Global user can clear asset location when mandatory_site_for_assets=False -> 200
    global_clear = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/relocate",
        json={"location_id": None},
        headers=global_headers,
    )
    assert global_clear.status_code == 200
    assert global_clear.json()["location"] is None

    # 4. Global user cannot clear asset location when mandatory_site_for_assets=True -> 422
    relocate_back = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/relocate",
        json={"location_id": str(loc_id)},
        headers=global_headers,
    )
    assert relocate_back.status_code == 200

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organization_settings "
                "(organization_id, mandatory_site_for_assets) "
                "VALUES (:org_id, TRUE) "
                "ON CONFLICT (organization_id) DO UPDATE SET mandatory_site_for_assets = TRUE;"
            ),
            {"org_id": org_id},
        )
        await session.commit()
    await engine.dispose()

    mandatory_clear = await real_db_client.post(
        f"/api/v1/assets/{asset_id}/relocate",
        json={"location_id": None},
        headers=global_headers,
    )
    assert mandatory_clear.status_code == 422




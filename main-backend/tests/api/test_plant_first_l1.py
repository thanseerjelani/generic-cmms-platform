"""Integration tests for MaintOps Plant-First Location Architecture (L1).

Covers:
1. Configuration parsing, defaults, safety, and mode switching guards (409 Conflict).
2. Location Type catalogue filtering (6 types default, dynamic root metadata, Site hidden).
3. Multiple independent root Plants creation (CRITICAL - no single-root limit).
4. Parent selection and hierarchy enforcement (valid/invalid transitions).
5. Bulk import hierarchy and type validation (multiple root Plants, Site rejection).
6. Transition matrix operations (dormant Site preservation, in-use removal guard).
7. Concurrency cases A through F (advisory shared/exclusive transaction locks).
"""

from __future__ import annotations

import asyncio
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.locations.services.configuration import parse_multi_site_enabled
from tests.api.test_access_control import _setup_active_admin
from tests.api.test_location_import import CANONICAL_HEADERS, _build_csv


# ══════════════════════════════════════════════════════════════════════════════
# 1. Configuration Tests
# ══════════════════════════════════════════════════════════════════════════════


def test_parse_multi_site_enabled_unit() -> None:
    """Verify parse_multi_site_enabled correctly handles bool, None, string, int, list."""
    assert parse_multi_site_enabled(None) is False
    assert parse_multi_site_enabled({}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": False}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": True}) is True
    # Non-boolean values fail safely to False
    assert parse_multi_site_enabled({"location.multi_site_enabled": "true"}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": "True"}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": "1"}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": 1}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": 0}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": ["true"]}) is False
    assert parse_multi_site_enabled({"location.multi_site_enabled": None}) is False


@pytest.mark.asyncio
async def test_configuration_api_and_guards(real_db_client: AsyncClient) -> None:
    """Verify organization setting updates, mode switching guards, and 409 conflict checks."""
    admin = await _setup_active_admin(real_db_client)

    # Ensure single-factory mode is default
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )

    # 1. Default should be false
    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert types_res.status_code == 200
    types = types_res.json()
    assert len(types) == 6
    assert "SITE" not in [t["code"] for t in types]
    plant_type = next(t for t in types if t["code"] == "PLANT")
    assert plant_type["is_root_type"] is True

    # 2. Create a root Plant
    plant_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": f"Guard Test Plant {uuid4().hex[:6]}",
            "location_type_id": plant_type["id"],
        },
    )
    assert plant_res.status_code == 201

    # 3. Attempt to enable multi-site when root Plants exist -> must reject with 409 Conflict
    patch_enable = await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": True}},
    )
    assert patch_enable.status_code == 409
    assert "Cannot enable multi-site mode" in patch_enable.json()["message"]

    # 4. Attempt setting a malformed non-boolean value -> rejected with 422
    patch_malformed = await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": "true"}},
    )
    assert patch_malformed.status_code == 422


# ══════════════════════════════════════════════════════════════════════════════
# 2. Catalogue Tests
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_catalogue_six_types_and_metadata(real_db_client: AsyncClient) -> None:
    """When multi-site is disabled, exactly 6 types are returned with proper root metadata."""
    admin = await _setup_active_admin(real_db_client)

    res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 200
    types = res.json()
    assert len(types) == 6
    codes = [t["code"] for t in types]
    assert set(codes) == {"PLANT", "AREA", "BUILDING", "FLOOR", "ZONE", "ROOM"}
    assert "SITE" not in codes

    # Metadata check
    plant_t = next(t for t in types if t["code"] == "PLANT")
    assert plant_t["is_root_type"] is True
    assert plant_t["is_site_level"] is False

    for non_plant in types:
        if non_plant["code"] != "PLANT":
            assert non_plant["is_root_type"] is False

    # include_inactive=true must still hide SITE
    res_inactive = await real_db_client.get(
        "/api/v1/location-types?include_inactive=true",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res_inactive.status_code == 200
    inactive_codes = [t["code"] for t in res_inactive.json()]
    assert "SITE" not in inactive_codes


# ══════════════════════════════════════════════════════════════════════════════
# 3. Multiple Root Plants Tests (CRITICAL REQUIREMENT)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_multiple_independent_root_plants(real_db_client: AsyncClient) -> None:
    """Verify that multiple root Plants can be created independently without limits."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types = types_res.json()
    plant_type_id = next(t["id"] for t in types if t["code"] == "PLANT")
    area_type_id = next(t["id"] for t in types if t["code"] == "AREA")
    bld_type_id = next(t["id"] for t in types if t["code"] == "BUILDING")

    # A single installation can contain multiple root Plants (HAL Tumkur: Plant A, B, C)
    p_a = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": f"HAL Tumkur Plant A {uuid4().hex[:6]}", "location_type_id": plant_type_id},
    )
    assert p_a.status_code == 201
    loc_a = p_a.json()
    assert loc_a["parent_location_id"] is None

    p_b = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": f"HAL Tumkur Plant B {uuid4().hex[:6]}", "location_type_id": plant_type_id},
    )
    assert p_b.status_code == 201
    loc_b = p_b.json()
    assert loc_b["parent_location_id"] is None

    p_c = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": f"HAL Tumkur Plant C {uuid4().hex[:6]}", "location_type_id": plant_type_id},
    )
    assert p_c.status_code == 201
    loc_c = p_c.json()
    assert loc_c["parent_location_id"] is None

    # All three exist independently
    for loc_id in [loc_a["id"], loc_b["id"], loc_c["id"]]:
        fetch_res = await real_db_client.get(
            f"/api/v1/locations/{loc_id}",
            headers={"Authorization": f"Bearer {admin['token']}"},
        )
        assert fetch_res.status_code == 200
        assert fetch_res.json()["parent_location_id"] is None

    # Non-plant as root must be rejected with 422
    area_root = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Illegal Root Area", "location_type_id": area_type_id},
    )
    assert area_root.status_code == 422
    assert "is not permitted as a root location" in area_root.json()["message"]

    bld_root = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"name": "Illegal Root Building", "location_type_id": bld_type_id},
    )
    assert bld_root.status_code == 422
    assert "is not permitted as a root location" in bld_root.json()["message"]


@pytest.mark.asyncio
async def test_concurrent_root_plants_creation(real_db_client: AsyncClient) -> None:
    """Verify concurrent root Plant creation succeeds without collision or cardinality locks."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_type_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    async def create_one(idx: int):
        return await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={
                "name": f"Concurrent Plant {idx} {uuid4().hex[:6]}",
                "location_type_id": plant_type_id,
            },
        )

    res_1, res_2 = await asyncio.gather(create_one(1), create_one(2))
    assert res_1.status_code == 201
    assert res_2.status_code == 201


# ══════════════════════════════════════════════════════════════════════════════
# 4. Parent Selection and Hierarchy Enforcement Tests
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_hierarchy_enforcement_under_plant(real_db_client: AsyncClient) -> None:
    """Verify building and area can be attached to plants, and invalid transitions fail."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types = types_res.json()
    plant_id = next(t["id"] for t in types if t["code"] == "PLANT")
    bld_id = next(t["id"] for t in types if t["code"] == "BUILDING")
    floor_id = next(t["id"] for t in types if t["code"] == "FLOOR")

    # Create Plant A and Plant B
    p_a = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Hier Plant A {uuid4().hex[:6]}", "location_type_id": plant_id},
        )
    ).json()

    p_b = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Hier Plant B {uuid4().hex[:6]}", "location_type_id": plant_id},
        )
    ).json()

    # Building under Plant A succeeds
    b_a = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Building Under Plant A",
            "location_type_id": bld_id,
            "parent_location_id": p_a["id"],
        },
    )
    assert b_a.status_code == 201

    # Building under Plant B succeeds
    b_b = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Building Under Plant B",
            "location_type_id": bld_id,
            "parent_location_id": p_b["id"],
        },
    )
    assert b_b.status_code == 201

    # Floor under Building Under Plant A succeeds
    fl = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Floor 1",
            "location_type_id": floor_id,
            "parent_location_id": b_a.json()["id"],
        },
    )
    assert fl.status_code == 201

    # Attempting Floor directly under Plant A fails (invalid transition)
    fl_illegal = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Illegal Direct Floor",
            "location_type_id": floor_id,
            "parent_location_id": p_a["id"],
        },
    )
    assert fl_illegal.status_code == 422
    assert "transition from 'PLANT' to 'FLOOR' is not permitted" in fl_illegal.json()["message"]


# ══════════════════════════════════════════════════════════════════════════════
# 5. Bulk Import Tests
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_bulk_import_multiple_root_plants_and_children(real_db_client: AsyncClient) -> None:
    """Verify bulk import accepts multiple root Plants and children under each."""
    admin = await _setup_active_admin(real_db_client)

    tag = uuid4().hex[:6].upper()
    rows = [
        # Multiple root Plants
        [f"PLT-R1-{tag}", "Root Plant 1", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        [f"PLT-R2-{tag}", "Root Plant 2", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        # Children attached to different root Plants
        [f"BLD-1A-{tag}", "Building 1A", "BUILDING", f"PLT-R1-{tag}", "ACTIVE", "", "", "", "", ""],
        [f"BLD-2A-{tag}", "Building 2A", "BUILDING", f"PLT-R2-{tag}", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("multi_plant_import.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is True
    assert data["total_rows"] == 4
    assert len(data["errors"]) == 0

    # Commit the import
    commit_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("multi_plant_import.csv", csv_bytes, "text/csv")},
        data={"validation_token": data["validation_token"]},
    )
    assert commit_res.status_code == 201


@pytest.mark.asyncio
async def test_bulk_import_rejects_site_and_non_plant_roots(real_db_client: AsyncClient) -> None:
    """Verify import rejects rows with type SITE (TYPE_DISABLED) and non-plant roots."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Row using type SITE
    csv_site = _build_csv(
        CANONICAL_HEADERS,
        [["SITE-BAD", "Bad Site", "SITE", "", "ACTIVE", "", "", "", "", ""]],
    )
    res_site = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bad_site.csv", csv_site, "text/csv")},
    )
    assert res_site.status_code == 200
    data_site = res_site.json()
    assert data_site["can_commit"] is False
    assert any(e["error_code"] == "TYPE_DISABLED" for e in data_site["errors"])

    # 2. Row using non-plant root (e.g. BUILDING with no parent)
    csv_root = _build_csv(
        CANONICAL_HEADERS,
        [["BLD-NOROOT", "Bad Root Bld", "BUILDING", "", "ACTIVE", "", "", "", "", ""]],
    )
    res_root = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bad_root.csv", csv_root, "text/csv")},
    )
    assert res_root.status_code == 200
    data_root = res_root.json()
    assert data_root["can_commit"] is False
    assert any(e["error_code"] == "NOT_ROOT_TYPE" for e in data_root["errors"])


# ══════════════════════════════════════════════════════════════════════════════
# 6. Transition Matrix Tests
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_transition_matrix_dormant_preservation_and_in_use_guard(
    real_db_client: AsyncClient,
) -> None:
    """Verify 6-type transition updates preserve dormant Site transitions and guard in-use."""
    admin = await _setup_active_admin(real_db_client)

    # 1. Fetch current matrix (GET endpoint)
    matrix_res = await real_db_client.get(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert matrix_res.status_code == 200
    matrix_data = matrix_res.json()
    # Exactly 6 types returned
    assert len(matrix_data["types"]) == 6
    assert "SITE" not in [t["code"] for t in matrix_data["types"]]

    # 2. Plant A has a Building child in use
    types = matrix_data["types"]
    plant_t = next(t for t in types if t["code"] == "PLANT")
    bld_t = next(t for t in types if t["code"] == "BUILDING")

    plant = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Matrix Plant {uuid4().hex[:6]}", "location_type_id": plant_t["id"]},
        )
    ).json()

    bld = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={
                "name": f"Matrix Bld {uuid4().hex[:6]}",
                "location_type_id": bld_t["id"],
                "parent_location_id": plant["id"],
            },
        )
    ).json()
    assert bld["id"] is not None

    # 3. Attempt to update matrix removing PLANT -> BUILDING transition
    new_transitions = []
    for tr in matrix_data["transitions"]:
        if tr["parent_type_id"] == plant_t["id"] and tr["child_type_id"] == bld_t["id"]:
            continue  # remove it
        new_transitions.append(tr)

    conflict_res = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": new_transitions},
    )
    assert conflict_res.status_code == 409
    assert "Cannot remove transition" in conflict_res.json()["message"]
    assert "existing locations currently use this relationship" in conflict_res.json()["message"]

    # 4. Successful update preserving PLANT -> BUILDING preserves dormant Site transitions in DB
    put_ok = await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": matrix_data["transitions"]},
    )
    assert put_ok.status_code == 200

    # Verify dormant Site transitions still exist in database
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        site_tr_count = await session.scalar(
            text(
                "SELECT COUNT(*) FROM core.location_type_transitions tr "
                "JOIN core.location_types p ON p.id = tr.parent_type_id "
                "WHERE p.code = 'SITE'"
            )
        )
        assert site_tr_count > 0, "Dormant SITE transitions must be preserved in DB"


# ══════════════════════════════════════════════════════════════════════════════
# 7. Concurrency Hardening Tests (Advisory Shared / Exclusive Lock)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_concurrency_enable_multi_site_vs_root_plant_creation(
    real_db_client: AsyncClient,
) -> None:
    """Case A: Enabling multi-site versus root Plant creation under advisory lock serialization."""
    admin = await _setup_active_admin(real_db_client)

    # Ensure single-factory mode
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    plant_id = next(t["id"] for t in types_res.json() if t["code"] == "PLANT")

    async def create_plant():
        return await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Race Plant {uuid4().hex[:6]}", "location_type_id": plant_id},
        )

    async def enable_multi_site():
        return await real_db_client.patch(
            "/api/v1/organization/settings",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"settings_json": {"location.multi_site_enabled": True}},
        )

    # Execute both concurrently
    res_plant, res_enable = await asyncio.gather(create_plant(), enable_multi_site())

    # Deterministic mutual exclusion:
    # If create_plant commits first (shared lock), enable_multi_site fails with 409.
    # If enable_multi_site commits first (exclusive lock), create_plant fails with 422.
    # Both must NEVER succeed simultaneously!
    statuses = {res_plant.status_code, res_enable.status_code}
    assert statuses in ({201, 409}, {422, 200}), f"Incompatible concurrent outcome: {statuses}"


@pytest.mark.asyncio
async def test_concurrency_disable_multi_site_vs_site_creation(
    real_db_client: AsyncClient,
) -> None:
    """Case B: Disabling multi-site versus Site creation under advisory lock serialization."""
    admin = await _setup_active_admin(real_db_client)

    # First enable multi-site mode cleanly
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": True}},
    )

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    site_id = next(t["id"] for t in types_res.json() if t["code"] == "SITE")

    async def create_site():
        return await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Race Site {uuid4().hex[:6]}", "location_type_id": site_id},
        )

    async def disable_multi_site():
        return await real_db_client.patch(
            "/api/v1/organization/settings",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"settings_json": {"location.multi_site_enabled": False}},
        )

    res_site, res_disable = await asyncio.gather(create_site(), disable_multi_site())

    statuses = {res_site.status_code, res_disable.status_code}
    assert statuses in ({201, 409}, {422, 200}), f"Incompatible concurrent outcome: {statuses}"

    # Clean up setting back to False
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )


@pytest.mark.asyncio
async def test_concurrency_import_vs_configuration_change(
    real_db_client: AsyncClient,
) -> None:
    """Case C: Bulk import commit versus configuration change under advisory locking."""
    admin = await _setup_active_admin(real_db_client)

    # Ensure single-factory mode
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )

    tag = uuid4().hex[:6].upper()
    rows = [[f"PLT-CFG-{tag}", "Config Race Plant", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    val_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("race_cfg.csv", csv_bytes, "text/csv")},
    )
    assert val_res.status_code == 200
    token = val_res.json()["validation_token"]

    async def commit_import_call():
        return await real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("race_cfg.csv", csv_bytes, "text/csv")},
            data={"validation_token": token},
        )

    async def enable_multi_site():
        return await real_db_client.patch(
            "/api/v1/organization/settings",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"settings_json": {"location.multi_site_enabled": True}},
        )

    res_commit, res_enable = await asyncio.gather(commit_import_call(), enable_multi_site())

    statuses = {res_commit.status_code, res_enable.status_code}
    assert statuses in ({201, 409}, {409, 200}), f"Incompatible concurrent outcome: {statuses}"

    # Reset
    await real_db_client.patch(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"settings_json": {"location.multi_site_enabled": False}},
    )


@pytest.mark.asyncio
async def test_concurrency_matrix_removal_vs_location_creation(
    real_db_client: AsyncClient,
) -> None:
    """Case D: Matrix removal versus location creation under advisory locking."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types = types_res.json()
    plant_t = next(t for t in types if t["code"] == "PLANT")
    bld_t = next(t for t in types if t["code"] == "BUILDING")

    # Create root Plant
    plant = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={
                "name": f"Matrix Race Plant {uuid4().hex[:6]}",
                "location_type_id": plant_t["id"],
            },
        )
    ).json()

    matrix_res = await real_db_client.get(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    matrix_data = matrix_res.json()

    # Construct transitions removing PLANT -> BUILDING
    new_transitions = [
        tr for tr in matrix_data["transitions"]
        if not (tr["parent_type_id"] == plant_t["id"] and tr["child_type_id"] == bld_t["id"])
    ]

    async def create_building():
        return await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={
                "name": f"Race Bld {uuid4().hex[:6]}",
                "location_type_id": bld_t["id"],
                "parent_location_id": plant["id"],
            },
        )

    async def remove_transition():
        return await real_db_client.put(
            "/api/v1/location-types/transitions",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"transitions": new_transitions},
        )

    res_create, res_matrix = await asyncio.gather(create_building(), remove_transition())

    # If create succeeds (201), matrix removal must see building in use and fail (409)
    # If matrix removal succeeds (200), create must see transition removed and fail (422)
    statuses = {res_create.status_code, res_matrix.status_code}
    assert statuses in ({201, 409}, {422, 200}), f"Incompatible concurrent outcome: {statuses}"

    # Restore matrix transitions
    await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": matrix_data["transitions"]},
    )


@pytest.mark.asyncio
async def test_concurrency_matrix_removal_vs_location_movement(
    real_db_client: AsyncClient,
) -> None:
    """Case E: Matrix removal versus location movement under advisory locking."""
    admin = await _setup_active_admin(real_db_client)

    types_res = await real_db_client.get(
        "/api/v1/location-types",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    types = types_res.json()
    plant_t = next(t for t in types if t["code"] == "PLANT")
    area_t = next(t for t in types if t["code"] == "AREA")

    # Create Plant 1 and Plant 2
    p1 = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Move P1 {uuid4().hex[:6]}", "location_type_id": plant_t["id"]},
        )
    ).json()

    p2 = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"name": f"Move P2 {uuid4().hex[:6]}", "location_type_id": plant_t["id"]},
        )
    ).json()

    # Create Area under Plant 1
    area = (
        await real_db_client.post(
            "/api/v1/locations",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={
                "name": f"Move Area {uuid4().hex[:6]}",
                "location_type_id": area_t["id"],
                "parent_location_id": p1["id"],
            },
        )
    ).json()

    matrix_res = await real_db_client.get(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    matrix_data = matrix_res.json()

    # Move area from P1 to P2 while removing PLANT -> AREA
    new_transitions = [
        tr for tr in matrix_data["transitions"]
        if not (tr["parent_type_id"] == plant_t["id"] and tr["child_type_id"] == area_t["id"])
    ]

    async def move_area():
        return await real_db_client.patch(
            f"/api/v1/locations/{area['id']}/parent",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"version": 1, "new_parent_location_id": p2["id"]},
        )

    async def remove_transition():
        return await real_db_client.put(
            "/api/v1/location-types/transitions",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"transitions": new_transitions},
        )

    res_move, res_matrix = await asyncio.gather(move_area(), remove_transition())

    # Notice: even if move_area is in flight, PLANT -> AREA was already in use by area under P1,
    # so remove_transition will see area in use and return 409!
    assert res_matrix.status_code == 409 or res_move.status_code == 422

    # Restore matrix transitions
    await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": matrix_data["transitions"]},
    )


@pytest.mark.asyncio
async def test_concurrency_matrix_removal_vs_import(
    real_db_client: AsyncClient,
) -> None:
    """Case F: Matrix removal versus bulk import commit under advisory locking."""
    admin = await _setup_active_admin(real_db_client)

    tag = uuid4().hex[:6].upper()
    rows = [
        [f"PLT-MTRX-{tag}", "Root Plant", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        [
            f"BLD-MTRX-{tag}",
            "Child Bld",
            "BUILDING",
            f"PLT-MTRX-{tag}",
            "ACTIVE",
            "",
            "",
            "",
            "",
            "",
        ],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    val_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("race_matrix.csv", csv_bytes, "text/csv")},
    )
    assert val_res.status_code == 200
    token = val_res.json()["validation_token"]

    matrix_res = await real_db_client.get(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    matrix_data = matrix_res.json()
    types = matrix_data["types"]
    plant_t = next(t for t in types if t["code"] == "PLANT")
    bld_t = next(t for t in types if t["code"] == "BUILDING")

    new_transitions = [
        tr for tr in matrix_data["transitions"]
        if not (tr["parent_type_id"] == plant_t["id"] and tr["child_type_id"] == bld_t["id"])
    ]

    async def commit_import_call():
        return await real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("race_matrix.csv", csv_bytes, "text/csv")},
            data={"validation_token": token},
        )

    async def remove_transition():
        return await real_db_client.put(
            "/api/v1/location-types/transitions",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"transitions": new_transitions},
        )

    res_commit, res_matrix = await asyncio.gather(commit_import_call(), remove_transition())

    statuses = {res_commit.status_code, res_matrix.status_code}
    assert statuses in ({201, 409}, {409, 200}), f"Incompatible concurrent outcome: {statuses}"

    # Restore matrix transitions
    await real_db_client.put(
        "/api/v1/location-types/transitions",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={"transitions": matrix_data["transitions"]},
    )

"""Integration tests for Recursive User Location Scope Query Engine and Authorization Helpers.

Tests execute against cmms_test and verify:
- GLOBAL vs RESTRICTED user detection.
- Recursive CTE accessible subtree resolution.
- Bounded ancestor and breadcrumb truncation.
- Effective scope root deduction and tree root filtering.
- Overlapping scope deduplication and list query pagination.
- Create and move authorization validation helpers.
"""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.exceptions import AuthorizationError, NotFoundError
from app.modules.locations.dependencies import (
    assert_location_in_scope,
    assert_parent_location_in_scope,
    validate_can_create_location,
    validate_can_move_location,
)
from app.modules.locations.repositories.location_repository import LocationRepository
from app.modules.locations.services.location_service import LocationService
from tests.api.test_access_control import _setup_active_admin


async def _create_test_hierarchy(
    session: AsyncSession, admin_user_id: UUID
) -> dict[str, UUID]:
    """Create a standardized test hierarchy:

    Site S (SITE)
      ├── Plant A (PLANT)
      │     └── Area A1 (AREA)
      │           └── Room A1 (ROOM)
      └── Plant B (PLANT)
            └── Area B1 (AREA)
    """
    types_res = await session.execute(
        text("SELECT code, id FROM core.location_types;")
    )
    types = {row[0]: row[1] for row in types_res.fetchall()}

    # Site S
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

    # Plant A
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

    # Area A1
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

    # Room A1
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

    # Plant B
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

    # Area B1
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


async def _create_test_user(session: AsyncSession, email: str, org_id: UUID) -> UUID:
    """Create a secondary test user in core.users."""
    user_id = uuid4()
    await session.execute(
        text(
            """
            INSERT INTO core.users (
                id, organization_id, email, normalized_email, full_name, status,
                created_at, updated_at
            ) VALUES (
                :id, :org_id, :email, :email, 'Test Scoped User', 'ACTIVE',
                now(), now()
            );
            """
        ),
        {"id": user_id, "org_id": org_id, "email": email.lower()},
    )
    await session.commit()
    return user_id


async def _assign_user_scope(
    session: AsyncSession, user_id: UUID, location_id: UUID, admin_id: UUID
) -> None:
    """Assign a user location scope row in core.user_location_scopes."""
    await session.execute(
        text(
            """
            INSERT INTO core.user_location_scopes (user_id, location_id, created_by_user_id)
            VALUES (:user_id, :location_id, :admin_id)
            ON CONFLICT DO NOTHING;
            """
        ),
        {"user_id": user_id, "location_id": location_id, "admin_id": admin_id},
    )
    await session.commit()


def _get_session_factory():
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    return engine, async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.anyio
async def test_global_scope_resolution(real_db_client: AsyncClient) -> None:
    """Verify that a user with 0 scope rows has GLOBAL access to all locations."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_id = admin_res.scalar_one()

        locs = await _create_test_hierarchy(session, admin_id)
        repo = LocationRepository(session)
        service = LocationService(session)

        # 1. Admin has 0 rows in user_location_scopes -> GLOBAL
        assert await repo.is_user_globally_scoped(admin_id) is True
        assert await service.is_user_globally_scoped(admin_id) is True

        # 2. get_scoped_location_ids returns None (unrestricted)
        assert await repo.get_scoped_location_ids(admin_id) is None
        assert await service.get_scoped_location_ids(admin_id) is None

        # 3. Every location in the hierarchy is within scope
        for loc_id in locs.values():
            assert await repo.is_location_in_user_scope(admin_id, loc_id) is True
            assert await service.is_location_in_user_scope(admin_id, loc_id) is True

        # 4. Visible tree roots are the actual root locations (Site S)
        visible_roots = await repo.get_visible_tree_roots(admin_id)
        assert len(visible_roots) == 1
        assert visible_roots[0].id == locs["site_s"]

        # 5. Full ancestors chain from installation root down to Room A1
        ancestors = await repo.get_bounded_ancestors_chain(locs["room_a1"], admin_id)
        assert len(ancestors) == 4
        ancestor_codes = [a["location_code"] for a in ancestors]
        assert ancestor_codes == ["SITE-S", "PLANT-A", "AREA-A1", "ROOM-A1"]

    await engine.dispose()


@pytest.mark.anyio
async def test_restricted_scope_single_assignment(real_db_client: AsyncClient) -> None:
    """Verify RESTRICTED scope: user assigned to Plant A has access only to its descendants."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]

        locs = await _create_test_hierarchy(session, admin_id)
        tech_id = await _create_test_user(session, "tech_plant_a@test.com", org_id)

        # Assign user to Plant A only
        await _assign_user_scope(session, tech_id, locs["plant_a"], admin_id)

        repo = LocationRepository(session)
        service = LocationService(session)

        # 1. User is RESTRICTED (not global)
        assert await repo.is_user_globally_scoped(tech_id) is False
        assert await service.is_user_globally_scoped(tech_id) is False

        # 2. Accessible locations: exactly Plant A, Area A1, Room A1 (union of descendants)
        accessible = await repo.get_scoped_location_ids(tech_id)
        assert accessible is not None
        assert accessible == {locs["plant_a"], locs["area_a1"], locs["room_a1"]}

        # 3. Upward/sibling isolation
        # Plant A and its descendants: accessible
        assert await repo.is_location_in_user_scope(tech_id, locs["plant_a"]) is True
        assert await repo.is_location_in_user_scope(tech_id, locs["area_a1"]) is True
        assert await repo.is_location_in_user_scope(tech_id, locs["room_a1"]) is True

        # Parent Site S and sibling Plant B / Area B1: inaccessible
        assert await repo.is_location_in_user_scope(tech_id, locs["site_s"]) is False
        assert await repo.is_location_in_user_scope(tech_id, locs["plant_b"]) is False
        assert await repo.is_location_in_user_scope(tech_id, locs["area_b1"]) is False

        # 4. Visible tree roots: Plant A becomes the visible root (Site S excluded)
        tree_roots = await repo.get_visible_tree_roots(tech_id)
        assert len(tree_roots) == 1
        assert tree_roots[0].id == locs["plant_a"]
        assert tree_roots[0].location_code == "PLANT-A"

        # 5. Bounded ancestors / breadcrumbs: starts at Plant A, excludes Site S
        bounded = await repo.get_bounded_ancestors_chain(locs["room_a1"], tech_id)
        assert len(bounded) == 3
        codes = [b["location_code"] for b in bounded]
        assert codes == ["PLANT-A", "AREA-A1", "ROOM-A1"]
        assert "SITE-S" not in codes

        # Bounded breadcrumbs for Plant A itself: exactly [Plant A]
        plant_crumbs = await service.get_bounded_breadcrumbs(locs["plant_a"], tech_id)
        assert len(plant_crumbs) == 1
        assert plant_crumbs[0].location_code == "PLANT-A"

        # Direct breadcrumb request for inaccessible location raises NotFoundError (404)
        with pytest.raises(NotFoundError):
            await service.get_bounded_breadcrumbs(locs["site_s"], tech_id)

    await engine.dispose()


@pytest.mark.anyio
async def test_multiple_and_overlapping_scopes(real_db_client: AsyncClient) -> None:
    """Verify multiple disjoint scopes union cleanly, and overlapping scopes do not duplicate."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]

        locs = await _create_test_hierarchy(session, admin_id)
        repo = LocationRepository(session)

        # ── Disjoint scopes: User assigned to Plant A AND Plant B ──────────────
        user_multi = await _create_test_user(session, "user_multi@test.com", org_id)
        await _assign_user_scope(session, user_multi, locs["plant_a"], admin_id)
        await _assign_user_scope(session, user_multi, locs["plant_b"], admin_id)

        accessible_multi = await repo.get_scoped_location_ids(user_multi)
        expected_multi = {
            locs["plant_a"],
            locs["area_a1"],
            locs["room_a1"],
            locs["plant_b"],
            locs["area_b1"],
        }
        assert accessible_multi == expected_multi

        # Both plants appear as visible tree roots
        multi_roots = await repo.get_visible_tree_roots(user_multi)
        assert len(multi_roots) == 2
        root_codes = {r.location_code for r in multi_roots}
        assert root_codes == {"PLANT-A", "PLANT-B"}

        # ── Overlapping scopes: User assigned to Plant A AND Area A1 ───────────
        user_overlap = await _create_test_user(session, "user_overlap@test.com", org_id)
        await _assign_user_scope(session, user_overlap, locs["plant_a"], admin_id)
        await _assign_user_scope(session, user_overlap, locs["area_a1"], admin_id)

        # 1. Accessible set is deduplicated
        accessible_overlap = await repo.get_scoped_location_ids(user_overlap)
        assert accessible_overlap == {locs["plant_a"], locs["area_a1"], locs["room_a1"]}

        # 2. Effective scope roots: Area A1 is pruned because its parent Plant A is also assigned
        eff_roots = await repo.get_user_effective_scope_root_ids(user_overlap)
        assert eff_roots == [locs["plant_a"]]

        # 3. Visible tree roots displays Plant A ONLY (Area A1 is NOT duplicated as a root)
        overlap_roots = await repo.get_visible_tree_roots(user_overlap)
        assert len(overlap_roots) == 1
        assert overlap_roots[0].id == locs["plant_a"]

        # 4. List query does not duplicate results
        items, total = await repo.list_locations(user_id=user_overlap)
        assert total == 3
        assert len(items) == 3
        item_ids = [item.id for item in items]
        assert len(item_ids) == len(set(item_ids))  # strictly distinct

    await engine.dispose()


@pytest.mark.anyio
async def test_creation_and_movement_validation_helpers(real_db_client: AsyncClient) -> None:
    """Verify create and move authorization validation helpers for global and restricted users."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]

        locs = await _create_test_hierarchy(session, admin_id)
        tech_id = await _create_test_user(session, "tech_move_create@test.com", org_id)
        await _assign_user_scope(session, tech_id, locs["plant_a"], admin_id)

        # ── Creation Rules ─────────────────────────────────────────────────────
        # GLOBAL user may create root locations
        await validate_can_create_location(admin_id, None, session)

        # GLOBAL user may create children under valid parent
        await validate_can_create_location(admin_id, locs["site_s"], session)

        # RESTRICTED user CANNOT create root locations (403 Forbidden)
        with pytest.raises(AuthorizationError) as exc_create_root:
            await validate_can_create_location(tech_id, None, session)
        assert "cannot create root locations" in str(exc_create_root.value)

        # RESTRICTED user CAN create children under accessible parent (Plant A)
        await validate_can_create_location(tech_id, locs["plant_a"], session)

        # RESTRICTED user CANNOT create children under inaccessible parent (Site S or Plant B)
        with pytest.raises(AuthorizationError):
            await validate_can_create_location(tech_id, locs["site_s"], session)

        with pytest.raises(AuthorizationError):
            await validate_can_create_location(tech_id, locs["plant_b"], session)

        # ── Movement Rules ─────────────────────────────────────────────────────
        # RESTRICTED user CANNOT move an assigned scope root whose existing parent is outside
        # scope (Plant A's parent is Site S, which is outside scope -> 403 Forbidden)
        with pytest.raises(AuthorizationError) as exc_move_root_node:
            await validate_can_move_location(tech_id, locs["plant_a"], locs["area_a1"], session)
        assert "existing parent is outside user access scope" in str(exc_move_root_node.value)

        # RESTRICTED user CAN perform legitimate moves entirely within their authorized subtree
        # (Room A1's parent is Area A1, both in scope; target parent Plant A is in scope)
        await validate_can_move_location(tech_id, locs["room_a1"], locs["plant_a"], session)

        # RESTRICTED user CANNOT move a location to root level (new_parent_id is None -> 403)
        with pytest.raises(AuthorizationError) as exc_move_root:
            await validate_can_move_location(tech_id, locs["area_a1"], None, session)
        assert "cannot move locations to the root level" in str(exc_move_root.value)

        # RESTRICTED user CANNOT move an authorized location into an inaccessible parent (403)
        with pytest.raises(AuthorizationError):
            await validate_can_move_location(tech_id, locs["room_a1"], locs["plant_b"], session)

        # RESTRICTED user CANNOT move an inaccessible location (404 Not Found)
        with pytest.raises(NotFoundError):
            await validate_can_move_location(tech_id, locs["area_b1"], locs["plant_a"], session)

        # ── Direct Scope Assertion Helpers ─────────────────────────────────────
        # Accessible location succeeds
        await assert_location_in_scope(locs["plant_a"], tech_id, session)
        await assert_location_in_scope(locs["room_a1"], tech_id, session)

        # Inaccessible locations raise NotFoundError (404)
        with pytest.raises(NotFoundError):
            await assert_location_in_scope(locs["site_s"], tech_id, session)

        with pytest.raises(NotFoundError):
            await assert_location_in_scope(locs["plant_b"], tech_id, session)

        # Non-existent location raises identical NotFoundError (404), preventing ID enumeration
        with pytest.raises(NotFoundError):
            await assert_location_in_scope(uuid4(), tech_id, session)

        # Inaccessible proposed parent raises AuthorizationError (403)
        with pytest.raises(AuthorizationError):
            await assert_parent_location_in_scope(locs["site_s"], tech_id, session)

    await engine.dispose()


@pytest.mark.anyio
async def test_sql_scope_filtering_and_pagination(real_db_client: AsyncClient) -> None:
    """Verify SQL-level scope filtering occurs before pagination and total counts are correct."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]

        locs = await _create_test_hierarchy(session, admin_id)
        tech_id = await _create_test_user(session, "tech_pagination@test.com", org_id)
        await _assign_user_scope(session, tech_id, locs["plant_a"], admin_id)

        repo = LocationRepository(session)

        # Total locations in installation = 6
        admin_items, admin_total = await repo.list_locations(user_id=admin_id)
        assert admin_total == 6
        assert len(admin_items) == 6

        # Restricted user list_locations: total must be exactly 3 (Plant A, Area A1, Room A1)
        tech_items, tech_total = await repo.list_locations(user_id=tech_id)
        assert tech_total == 3
        assert len(tech_items) == 3
        tech_codes = {t.location_code for t in tech_items}
        assert tech_codes == {"PLANT-A", "AREA-A1", "ROOM-A1"}

        # Pagination: page_size=2, page 1
        page1_items, page1_total = await repo.list_locations(user_id=tech_id, page=1, page_size=2)
        assert page1_total == 3
        assert len(page1_items) == 2

        # Pagination: page_size=2, page 2
        page2_items, page2_total = await repo.list_locations(user_id=tech_id, page=2, page_size=2)
        assert page2_total == 3
        assert len(page2_items) == 1

        # Search within scope
        search_items, search_total = await repo.list_locations(
            user_id=tech_id, search="Room"
        )
        assert search_total == 1
        assert search_items[0].location_code == "ROOM-A1"

        # Search for something outside scope returns 0
        search_out_items, search_out_total = await repo.list_locations(
            user_id=tech_id, search="Plant B"
        )
        assert search_out_total == 0
        assert len(search_out_items) == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_scope_context_and_fastapi_dependency(real_db_client: AsyncClient) -> None:
    """Verify get_location_scope_context and require_location_scope dependency behavior."""
    admin = await _setup_active_admin(real_db_client)
    engine, session_factory = _get_session_factory()

    async with session_factory() as session:
        admin_res = await session.execute(
            text("SELECT id, organization_id FROM core.users WHERE email = :email;"),
            {"email": admin["email"]},
        )
        admin_row = admin_res.fetchone()
        assert admin_row is not None
        admin_id, org_id = admin_row[0], admin_row[1]

        locs = await _create_test_hierarchy(session, admin_id)
        tech_id = await _create_test_user(session, "tech_context@test.com", org_id)
        await _assign_user_scope(session, tech_id, locs["plant_a"], admin_id)
        await _assign_user_scope(session, tech_id, locs["area_a1"], admin_id)

        # 1. Fetch user entities
        admin_user = (
            await session.execute(
                text("SELECT id, email, status FROM core.users WHERE id = :id;"),
                {"id": admin_id},
            )
        ).mappings().one()
        admin_mock_user = type("MockUser", (), dict(admin_user))()

        tech_user = (
            await session.execute(
                text("SELECT id, email, status FROM core.users WHERE id = :id;"),
                {"id": tech_id},
            )
        ).mappings().one()
        tech_mock_user = type("MockUser", (), dict(tech_user))()

        # 2. Test get_location_scope_context
        from app.modules.locations.dependencies import (
            get_location_scope_context,
            require_location_scope,
        )

        ctx_admin = await get_location_scope_context(admin_mock_user, session)
        assert ctx_admin.is_global is True
        assert ctx_admin.assigned_scope_ids == []
        assert ctx_admin.effective_scope_root_ids == []

        ctx_tech = await get_location_scope_context(tech_mock_user, session)
        assert ctx_tech.is_global is False
        assert set(ctx_tech.assigned_scope_ids) == {locs["plant_a"], locs["area_a1"]}
        assert ctx_tech.effective_scope_root_ids == [locs["plant_a"]]

        # 3. Test require_location_scope dependency
        dep = require_location_scope(location_id_param="location_id")

        class MockRequest:

            def __init__(self, path_params: dict[str, str]) -> None:
                self.path_params = path_params

        # Accessible location succeeds
        req_ok = MockRequest({"location_id": str(locs["plant_a"])})
        await dep(req_ok, tech_mock_user, session)

        req_ok_child = MockRequest({"location_id": str(locs["room_a1"])})
        await dep(req_ok_child, tech_mock_user, session)

        # Inaccessible location raises NotFoundError (404)
        req_forbidden = MockRequest({"location_id": str(locs["site_s"])})
        with pytest.raises(NotFoundError):
            await dep(req_forbidden, tech_mock_user, session)

        req_sibling = MockRequest({"location_id": str(locs["plant_b"])})
        with pytest.raises(NotFoundError):
            await dep(req_sibling, tech_mock_user, session)

    await engine.dispose()

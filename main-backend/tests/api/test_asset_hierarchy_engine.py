"""Integration tests for the Asset Hierarchy engine, cycle detection, and recursive traversal."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.assets.exceptions import (
    CircularHierarchyError,
    ParentAssetNotFoundError,
    SelfParentingError,
)
from app.modules.assets.repositories.hierarchy_repository import HierarchyRepository
from app.modules.assets.services.hierarchy_service import HierarchyService


async def _insert_asset(
    session: AsyncSession,
    *,
    asset_id: UUID,
    org_id: UUID,
    code: str,
    name: str,
    level: str = "EQUIPMENT",
    status: str = "ACTIVE",
    parent_id: UUID | None = None,
    location_id: UUID | None = None,
) -> None:
    await session.execute(
        text(
            """
            INSERT INTO core.assets (
                id, organization_id, asset_code, name, asset_level, status,
                parent_asset_id, location_id
            ) VALUES (
                :id, :org_id, :code, :name, :level, :status, :parent_id, :location_id
            );
            """
        ),
        {
            "id": asset_id,
            "org_id": org_id,
            "code": code,
            "name": name,
            "level": level,
            "status": status,
            "parent_id": parent_id,
            "location_id": location_id,
        },
    )


@pytest.mark.anyio
async def test_hierarchy_validation_rules_and_cases() -> None:
    """Validate hierarchy service rules: self-parenting, cycles, missing parents."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Hierarchy Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )

        # Create assets A, B, C
        a_id = uuid4()
        b_id = uuid4()
        c_id = uuid4()
        standalone_id = uuid4()

        await _insert_asset(
            session,
            asset_id=a_id,
            org_id=org_id,
            code="ASSET-100001",
            name="Asset A",
            level="EQUIPMENT",
        )
        await _insert_asset(
            session,
            asset_id=b_id,
            org_id=org_id,
            code="ASSET-100002",
            name="Asset B",
            level="COMPONENT",
            parent_id=a_id,
        )
        await _insert_asset(
            session,
            asset_id=c_id,
            org_id=org_id,
            code="ASSET-100003",
            name="Asset C",
            level="COMPONENT",
            parent_id=b_id,
        )
        await _insert_asset(
            session,
            asset_id=standalone_id,
            org_id=org_id,
            code="ASSET-100004",
            name="Standalone",
            level="PLANT",
        )
        await session.commit()

        repo = HierarchyRepository(session)
        service = HierarchyService(repo)

        # 1. Standalone / root asset (None parent) is accepted
        await service.validate_parent_assignment(org_id, standalone_id, None)

        # 2. Self-parenting rejected
        with pytest.raises(SelfParentingError, match="cannot be its own parent"):
            await service.validate_parent_assignment(org_id, a_id, a_id)

        # 3. Missing parent rejected
        non_existent_id = uuid4()
        with pytest.raises(ParentAssetNotFoundError, match="was not found in the organization"):
            await service.validate_parent_assignment(org_id, a_id, non_existent_id)

        # 4. Direct circular relationship rejected (A -> B, attempt B -> A)
        with pytest.raises(CircularHierarchyError, match="already a descendant"):
            await service.validate_parent_assignment(org_id, a_id, b_id)

        # 5. Multi-level circular relationship rejected (A -> B -> C, attempt C -> A)
        with pytest.raises(CircularHierarchyError, match="already a descendant"):
            await service.validate_parent_assignment(org_id, a_id, c_id)

        # 6. Valid arbitrary level combinations accepted
        d_id = uuid4()
        await _insert_asset(
            session,
            asset_id=d_id,
            org_id=org_id,
            code="ASSET-100005",
            name="Asset D",
            level="PLANT",
        )
        await session.commit()

        # Plant D can be child of Equipment A
        await service.validate_parent_assignment(org_id, d_id, a_id)

        # Component B is parent of Component C (already valid)
        await service.validate_parent_assignment(org_id, c_id, b_id)

        # 7. Valid reparenting accepted (move C from B to A)
        await service.validate_parent_assignment(org_id, c_id, a_id)

    await engine.dispose()


@pytest.mark.anyio
async def test_recursive_ancestry_and_descendant_traversal() -> None:
    """Verify recursive CTE parent ancestry and descendant subtree queries."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Traversal Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )

        # Create hierarchy: Line 1 -> Station A -> Sub-station -> Motor 1, Motor 2
        line_id = uuid4()
        station_id = uuid4()
        substation_id = uuid4()
        motor1_id = uuid4()
        motor2_id = uuid4()

        await _insert_asset(
            session,
            asset_id=line_id,
            org_id=org_id,
            code="ASSET-200001",
            name="Packaging Line 1",
            level="LINE",
        )
        await _insert_asset(
            session,
            asset_id=station_id,
            org_id=org_id,
            code="ASSET-200002",
            name="Capping Station",
            level="STATION",
            parent_id=line_id,
        )
        await _insert_asset(
            session,
            asset_id=substation_id,
            org_id=org_id,
            code="ASSET-200003",
            name="Feeder Unit",
            level="EQUIPMENT",
            parent_id=station_id,
        )
        await _insert_asset(
            session,
            asset_id=motor1_id,
            org_id=org_id,
            code="ASSET-200004",
            name="Drive Motor A",
            level="COMPONENT",
            parent_id=substation_id,
        )
        await _insert_asset(
            session,
            asset_id=motor2_id,
            org_id=org_id,
            code="ASSET-200005",
            name="Drive Motor B",
            level="COMPONENT",
            parent_id=substation_id,
        )
        await session.commit()

        repo = HierarchyRepository(session)
        service = HierarchyService(repo)

        # 1. Parent ancestry of motor1_id: Feeder Unit (1) -> Capping Station (2) -> Line 1 (3)
        ancestry = await service.get_parent_ancestry(org_id, motor1_id)
        assert len(ancestry) == 3
        assert ancestry[0].id == substation_id
        assert ancestry[0].depth == 1
        assert ancestry[1].id == station_id
        assert ancestry[1].depth == 2
        assert ancestry[2].id == line_id
        assert ancestry[2].depth == 3

        # 2. Descendant subtree of line_id: Capping Station (1), Feeder (2), Motor A & B (3)
        descendants = await service.get_descendant_subtree(org_id, line_id)
        assert len(descendants) == 4
        desc_ids = [d.id for d in descendants]
        assert station_id in desc_ids
        assert substation_id in desc_ids
        assert motor1_id in desc_ids
        assert motor2_id in desc_ids

        # 3. Direct children of substation_id: Motor A and Motor B
        children = await service.get_direct_children(org_id, substation_id)
        assert len(children) == 2
        child_names = [c.name for c in children]
        assert "Drive Motor A" in child_names
        assert "Drive Motor B" in child_names

        # 4. Direct parent of substation_id
        parent = await service.get_direct_parent(org_id, substation_id)
        assert parent is not None
        assert parent.id == station_id

    await engine.dispose()


@pytest.mark.anyio
async def test_deeply_nested_hierarchy_exceeding_twenty_levels() -> None:
    """Verify that a 25-level deep hierarchy is supported without arbitrary level restrictions."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    total_levels = 25
    asset_ids: list[UUID] = []

    async with session_factory() as session:
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Deep Hierarchy Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )

        parent: UUID | None = None
        for i in range(1, total_levels + 1):
            curr_id = uuid4()
            asset_ids.append(curr_id)
            code = f"ASSET-3000{i:02d}"
            name = f"Hierarchy Level Node {i}"
            await _insert_asset(
                session,
                asset_id=curr_id,
                org_id=org_id,
                code=code,
                name=name,
                parent_id=parent,
            )
            parent = curr_id

        await session.commit()

        repo = HierarchyRepository(session)
        service = HierarchyService(repo)

        # Query ancestry from leaf (level 25)
        leaf_id = asset_ids[-1]
        ancestry = await service.get_parent_ancestry(org_id, leaf_id)
        assert len(ancestry) == total_levels - 1  # 24 ancestors
        assert ancestry[0].id == asset_ids[-2]  # Immediate parent
        assert ancestry[-1].id == asset_ids[0]  # Root

        # Query descendant subtree from root (level 1)
        root_id = asset_ids[0]
        descendants = await service.get_descendant_subtree(org_id, root_id)
        assert len(descendants) == total_levels - 1  # 24 descendants
        assert descendants[-1].id == leaf_id

    await engine.dispose()


@pytest.mark.anyio
async def test_cycle_guard_defense_against_corrupted_data() -> None:
    """Verify recursive CTE queries terminate safely even if legacy data has cycles."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        org_id = uuid4()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Cycle Guard Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )

        # Create two nodes X and Y
        x_id = uuid4()
        y_id = uuid4()

        await _insert_asset(
            session,
            asset_id=x_id,
            org_id=org_id,
            code="ASSET-400001",
            name="Corrupted X",
        )
        await _insert_asset(
            session,
            asset_id=y_id,
            org_id=org_id,
            code="ASSET-400002",
            name="Corrupted Y",
            parent_id=x_id,
        )
        # Deliberately inject circular cycle X -> Y and Y -> X
        await session.execute(
            text("UPDATE core.assets SET parent_asset_id = :y_id WHERE id = :x_id;"),
            {"x_id": x_id, "y_id": y_id},
        )
        await session.commit()

        repo = HierarchyRepository(session)

        # Traversal must NOT loop indefinitely because the CTE uses `NOT (p.id = ANY(anc.path))`
        ancestry = await repo.get_parent_ancestry(org_id, x_id)
        assert isinstance(ancestry, list)
        assert len(ancestry) <= 2  # Terminated safely

        descendants = await repo.get_descendant_subtree(org_id, x_id)
        assert isinstance(descendants, list)
        assert len(descendants) <= 2  # Terminated safely

    await engine.dispose()

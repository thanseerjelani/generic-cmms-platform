"""Verification script for MaintOps local manufacturing asset demo data in `generic_cmms_v1`."""

import asyncio
import os
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import app.database.all_models  # registers all ORM relationships
from app.core.config import Settings
from app.database.session import _build_engine
from app.modules.assets.models.asset import Asset
from app.modules.assets.repositories.hierarchy_repository import HierarchyRepository
from app.modules.assets.services.hierarchy_service import HierarchyService
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from uuid import UUID

async def verify():
    settings = Settings()
    engine = _build_engine(settings)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        org_id = UUID("04b8c97f-b257-4119-bb3d-fe4e77f62d81")

        # 1. Total Count
        res = await session.execute(select(func.count()).select_from(Asset).where(Asset.organization_id == org_id))
        total_assets = res.scalar_one()
        print(f"TOTAL ASSETS: {total_assets}")

        # 2. Status Distribution
        res = await session.execute(
            select(Asset.status, func.count()).where(Asset.organization_id == org_id).group_by(Asset.status)
        )
        print("\nSTATUS DISTRIBUTION:")
        for s, count in res.fetchall():
            print(f"  {s}: {count}")

        # 3. Asset Level Distribution
        res = await session.execute(
            select(Asset.asset_level, func.count()).where(Asset.organization_id == org_id).group_by(Asset.asset_level)
        )
        print("\nASSET LEVEL DISTRIBUTION:")
        for lvl, count in res.fetchall():
            print(f"  {lvl}: {count}")

        # 4. Criticality Distribution
        res = await session.execute(
            select(Asset.criticality_rating, func.count()).where(Asset.organization_id == org_id).group_by(Asset.criticality_rating)
        )
        print("\nCRITICALITY DISTRIBUTION:")
        for crit, count in res.fetchall():
            print(f"  {crit if crit is not None else 'NULL (Unassigned)'}: {count}")

        # 5. Category Distribution
        stmt = text("""
            SELECT COALESCE(c.name, 'Unassigned Category') as cat_name, count(a.id)
            FROM core.assets a
            LEFT JOIN core.asset_categories c ON a.category_id = c.id
            WHERE a.organization_id = :org_id
            GROUP BY c.name
            ORDER BY count(a.id) DESC;
        """)
        res = await session.execute(stmt, {"org_id": org_id})
        print("\nCATEGORY DISTRIBUTION:")
        for cat, count in res.fetchall():
            print(f"  {cat}: {count}")

        # 6. Department Distribution
        stmt = text("""
            SELECT COALESCE(d.name, 'Unassigned Department') as dept_name, count(a.id)
            FROM core.assets a
            LEFT JOIN core.departments d ON a.department_id = d.id
            WHERE a.organization_id = :org_id
            GROUP BY d.name
            ORDER BY count(a.id) DESC;
        """)
        res = await session.execute(stmt, {"org_id": org_id})
        print("\nDEPARTMENT DISTRIBUTION:")
        for dept, count in res.fetchall():
            print(f"  {dept}: {count}")

        # 7. Location Distribution
        stmt = text("""
            SELECT COALESCE(l.location_code || ' - ' || l.name, 'Unassigned Location') as loc_name, count(a.id)
            FROM core.assets a
            LEFT JOIN core.locations l ON a.location_id = l.id
            WHERE a.organization_id = :org_id
            GROUP BY l.location_code, l.name
            ORDER BY count(a.id) DESC;
        """)
        res = await session.execute(stmt, {"org_id": org_id})
        print("\nLOCATION DISTRIBUTION:")
        for loc, count in res.fetchall():
            print(f"  {loc}: {count}")

        # 8. Hierarchy Engine Traversal
        hier_repo = HierarchyRepository(session)
        hier_service = HierarchyService(hier_repo)

        # Inspect Group 1 parent (CNC Machining Line)
        line_res = await session.execute(select(Asset).where(Asset.name == "CNC Automated Machining Line - LINE-01"))
        line_asset = line_res.scalar_one()
        descendants = await hier_service.get_descendant_subtree(org_id, line_asset.id)
        print(f"\nHIERARCHY ENGINE VERIFICATION FOR {line_asset.asset_code} ({line_asset.name}):")
        print(f"  Direct/Indirect descendants count: {len(descendants)}")
        for node in descendants:
            print(f"    - {node.asset_code} | {node.name} | Level: {node.asset_level} | Depth: {node.depth}")

        # Inspect Grandchild (High-Speed Spindle Unit) ancestry
        spn_res = await session.execute(select(Asset).where(Asset.name == "High-Speed Spindle Unit - SPN-01"))
        spn_asset = spn_res.scalar_one()
        ancestry = await hier_service.get_parent_ancestry(org_id, spn_asset.id)
        print(f"\nHIERARCHY ANCESTRY VERIFICATION FOR {spn_asset.asset_code} ({spn_asset.name}):")
        print(f"  Ancestors count: {len(ancestry)}")
        for node in ancestry:
            print(f"    - {node.asset_code} | {node.name} | Level: {node.asset_level} | Depth: {node.depth}")

        # 9. Verify pre-existing ASSET-000001
        res = await session.execute(select(Asset).where(Asset.asset_code == "ASSET-000001"))
        orig = res.scalar_one()
        print(f"\nPRE-EXISTING ASSET VERIFICATION:")
        print(f"  ASSET-000001 intact: name={orig.name}, status={orig.status}, serial={orig.serial_number}")

    await engine.dispose()

if __name__ == "__main__":
    asyncio.run(verify())

import asyncio
import sys
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
from sqlalchemy import text
from app.database.session import init_engine, get_session_factory
from app.core.config import get_settings

init_engine(get_settings())

async def check():
    factory = get_session_factory()
    async with factory() as db:
        rev = await db.execute(text("SELECT version_num FROM alembic_version"))
        print("Database Current Alembic Revision:", rev.scalars().all())
        perm_count = await db.execute(text("SELECT count(*) FROM core.permissions"))
        print("Total Permissions Count in core.permissions:", perm_count.scalar())
        role_perm_count = await db.execute(text("SELECT count(*) FROM core.role_permissions"))
        print("Total Role-Permission Grants Count in core.role_permissions:", role_perm_count.scalar())
        
        roles = ["ADMIN", "MANAGER", "SUPERVISOR", "TECHNICIAN"]
        for r in roles:
            q = await db.execute(text("""
                SELECT p.code FROM core.permissions p
                JOIN core.role_permissions rp ON rp.permission_id = p.id
                JOIN core.roles r ON r.id = rp.role_id
                WHERE r.code = :rcode
                ORDER BY p.code
            """), {"rcode": r})
            perms = q.scalars().all()
            print(f"\nRole {r} ({len(perms)} perms):")
            for p in perms:
                print(f"  - {p}")

asyncio.run(check())

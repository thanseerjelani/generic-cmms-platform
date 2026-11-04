import asyncio
asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy import text
from app.core.config import get_settings

async def main():
    engine = create_async_engine(get_settings().async_database_url)
    async with engine.connect() as conn:
        res = await conn.execute(text("""
            SELECT conname, contype 
            FROM pg_constraint c
            JOIN pg_namespace n ON n.oid = c.connamespace
            JOIN pg_class t ON t.oid = c.conrelid
            WHERE n.nspname = 'core' AND t.relname = 'roles'
        """))
        for r in res.fetchall():
            print(f"Constraint: {r[0]} ({r[1]})")

        idx_res = await conn.execute(text("""
            SELECT indexname, indexdef
            FROM pg_indexes
            WHERE schemaname = 'core' AND tablename = 'roles'
        """))
        for r in idx_res.fetchall():
            print(f"Index: {r[0]} -> {r[1]}")

asyncio.run(main())

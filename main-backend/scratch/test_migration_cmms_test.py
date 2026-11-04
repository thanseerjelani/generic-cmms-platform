import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.conftest import make_test_settings

def run_alembic_command(cmd_name: str, *args):
    settings = make_test_settings()
    assert "test" in settings.postgres_db.lower() and settings.postgres_db.lower() not in ("generic_cmms", "generic_cmms_v1")
    
    # Set env vars so migrations/env.py picks up cmms_test
    os.environ["POSTGRES_DB"] = settings.postgres_db
    os.environ["POSTGRES_USER"] = settings.postgres_user
    os.environ["POSTGRES_PASSWORD"] = settings.postgres_password
    os.environ["POSTGRES_HOST"] = settings.postgres_host

    alembic_cfg = Config("alembic.ini")
    if cmd_name == "upgrade":
        command.upgrade(alembic_cfg, args[0])
    elif cmd_name == "downgrade":
        command.downgrade(alembic_cfg, args[0])
    elif cmd_name == "current":
        command.current(alembic_cfg)

async def test_migration():
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    async with engine.connect() as conn:
        db_name = (await conn.execute(text("SELECT current_database();"))).scalar()
        print(f"VERIFIED DATABASE: {db_name}")
        if db_name.lower() in ("generic_cmms", "generic_cmms_v1") or "test" not in db_name.lower():
            raise RuntimeError(f"ABORTING: Connected to protected database {db_name}")

    print("--- 1. Testing Alembic Upgrade to 0005 on cmms_test ---")
    run_alembic_command("upgrade", "0005")

    async with engine.connect() as conn:
        rev = (await conn.execute(text("SELECT version_num FROM alembic_version;"))).scalar()
        print(f"Alembic current revision: {rev}")
        assert rev == "0005"

        # Verify column and indexes
        cols = (await conn.execute(text("""
            SELECT column_name, is_nullable 
            FROM information_schema.columns 
            WHERE table_schema = 'core' AND table_name = 'roles' AND column_name = 'organization_id';
        """))).fetchall()
        print("Column check:", cols)
        assert len(cols) == 1
        assert cols[0][1] == "YES"

        indexes = (await conn.execute(text("""
            SELECT indexname FROM pg_indexes WHERE schemaname = 'core' AND tablename = 'roles';
        """))).fetchall()
        idx_names = {r[0] for r in indexes}
        print("Indexes present:", idx_names)
        assert "uq_roles_system_code" in idx_names
        assert "uq_roles_org_code" in idx_names
        assert "uq_roles_org_name_lower" in idx_names
        assert "uq_roles_code" not in idx_names

        # Verify built-in roles remain intact
        sys_roles = (await conn.execute(text("SELECT code, organization_id, is_system FROM core.roles ORDER BY code;"))).fetchall()
        print("System roles in DB:", sys_roles)
        assert len(sys_roles) >= 4
        for r in sys_roles:
            assert r[1] is None  # organization_id is NULL
            assert r[2] is True  # is_system is True

    print("--- 2. Testing Alembic Downgrade to 0004 on cmms_test ---")
    run_alembic_command("downgrade", "0004")

    async with engine.connect() as conn:
        rev = (await conn.execute(text("SELECT version_num FROM alembic_version;"))).scalar()
        print(f"Downgraded revision: {rev}")
        assert rev == "0004"

        indexes = (await conn.execute(text("""
            SELECT indexname FROM pg_indexes WHERE schemaname = 'core' AND tablename = 'roles';
        """))).fetchall()
        idx_names = {r[0] for r in indexes}
        print("Indexes after downgrade:", idx_names)
        assert "uq_roles_code" in idx_names
        assert "uq_roles_system_code" not in idx_names

    print("--- 3. Re-applying Upgrade to 0005 on cmms_test ---")
    run_alembic_command("upgrade", "0005")

    async with engine.connect() as conn:
        rev = (await conn.execute(text("SELECT version_num FROM alembic_version;"))).scalar()
        print(f"Final revision on cmms_test: {rev}")
        assert rev == "0005"

    print("MIGRATION TESTS PASSED CLEANLY ON cmms_test!")

if __name__ == "__main__":
    asyncio.run(test_migration())

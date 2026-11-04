"""Verify full migration chain from base to head on cmms_test."""

import os
os.environ["POSTGRES_DB"] = "cmms_test"
os.environ["POSTGRES_USER"] = os.environ.get("POSTGRES_USER", "postgres")
os.environ["POSTGRES_PASSWORD"] = os.environ.get("POSTGRES_PASSWORD", "postgres")
os.environ["POSTGRES_HOST"] = os.environ.get("POSTGRES_HOST", "127.0.0.1")
os.environ["POSTGRES_PORT"] = os.environ.get("POSTGRES_PORT", "5432")

import sqlalchemy as sa
from alembic.config import Config
from alembic import command
from app.core.config import get_settings


def test_full_chain():
    settings = get_settings()
    assert settings.postgres_db == "cmms_test", "SAFETY: Target DB must be cmms_test"

    engine = sa.create_engine(settings.sync_database_url)
    alembic_cfg = Config("alembic.ini")

    print("\n--- 1. Testing full chain: Downgrade to base ---")
    command.downgrade(alembic_cfg, "base")

    with engine.connect() as conn:
        rev = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        print(f"Revision at base: {rev}")
        assert rev is None

    print("\n--- 2. Testing full chain: Upgrade to head (0007) ---")
    command.upgrade(alembic_cfg, "head")

    with engine.connect() as conn:
        rev = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        print(f"Revision at head: {rev}")
        assert rev == "0007"

        # Verify built-in roles
        roles = conn.execute(
            sa.text("SELECT code, name, is_system FROM core.roles WHERE is_system = TRUE ORDER BY code")
        ).fetchall()
        role_codes = [r.code for r in roles]
        print(f"Final built-in roles in DB: {role_codes}")
        assert role_codes == ["ADMIN", "MANAGER", "SUPERVISOR", "TECHNICIAN"]

        tech = [r for r in roles if r.code == "TECHNICIAN"][0]
        assert tech.name == "Technician"
        print(f"Verified built-in TECHNICIAN role name is '{tech.name}'")

    print("\nPASSED: Full migration chain from base to head successfully produces TECHNICIAN!")


if __name__ == "__main__":
    test_full_chain()


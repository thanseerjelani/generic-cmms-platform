"""Automated verification script for Alembic migration 0007 on isolated cmms_test DB."""

import os
import sys

# Ensure main-backend is on path and target test db
os.environ["POSTGRES_DB"] = "cmms_test"
os.environ["POSTGRES_USER"] = os.environ.get("POSTGRES_USER", "postgres")
os.environ["POSTGRES_PASSWORD"] = os.environ.get("POSTGRES_PASSWORD", "postgres")
os.environ["POSTGRES_HOST"] = os.environ.get("POSTGRES_HOST", "127.0.0.1")
os.environ["POSTGRES_PORT"] = os.environ.get("POSTGRES_PORT", "5432")

from alembic.config import Config
from alembic import command
import sqlalchemy as sa
from app.core.config import get_settings


def verify_migration():
    settings = get_settings()
    assert settings.postgres_db == "cmms_test", f"SAFETY CHECK FAILED: Target DB is {settings.postgres_db}, NOT cmms_test!"
    print(f"Target DB confirmed: {settings.postgres_db} at {settings.postgres_host}:{settings.postgres_port}")

    sync_url = settings.sync_database_url
    engine = sa.create_engine(sync_url)

    alembic_cfg = Config("alembic.ini")

    # Step 1: Ensure we are at head (or upgrade to 0007)
    print("\n--- 1. Upgrading to 0007 ---")
    command.upgrade(alembic_cfg, "0007")

    with engine.connect() as conn:
        # Check current revision
        rev = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        print(f"Current Alembic revision: {rev}")
        assert rev == "0007", f"Expected revision 0007, got {rev}"

        # Check role table
        roles = conn.execute(
            sa.text("SELECT id, code, name, is_system FROM core.roles WHERE is_system = TRUE ORDER BY code")
        ).fetchall()
        role_map = {r.code: r for r in roles}
        print("System roles in DB:", list(role_map.keys()))
        assert "TECHNICIAN" in role_map, "TECHNICIAN role missing!"
        assert "OPERATOR_TECHNICIAN" not in role_map, "OPERATOR_TECHNICIAN still present!"
        assert role_map["TECHNICIAN"].name == "Technician", f"Expected name 'Technician', got {role_map['TECHNICIAN'].name}"
        assert role_map["TECHNICIAN"].is_system is True, "TECHNICIAN must have is_system=True"
        tech_id = role_map["TECHNICIAN"].id
        print(f"Verified: TECHNICIAN role ID is {tech_id}")

        # Check role_permissions count
        perm_count = conn.execute(
            sa.text("SELECT count(*) FROM core.role_permissions WHERE role_id = :role_id"),
            {"role_id": tech_id}
        ).scalar()
        print(f"Role permissions associated with TECHNICIAN: {perm_count}")
        assert perm_count > 0, "TECHNICIAN should have permission associations preserved!"

        # Check total system roles = 4
        assert len(roles) == 4, f"Expected exactly 4 system roles, found {len(roles)}"

    # Step 2: Test Downgrade to 0006
    print("\n--- 2. Testing Downgrade to 0006 ---")
    command.downgrade(alembic_cfg, "0006")

    with engine.connect() as conn:
        rev = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        print(f"Alembic revision after downgrade: {rev}")
        assert rev == "0006", f"Expected revision 0006, got {rev}"

        reverted_role = conn.execute(
            sa.text("SELECT id, code, name, is_system FROM core.roles WHERE code = 'OPERATOR_TECHNICIAN'")
        ).fetchone()
        assert reverted_role is not None, "OPERATOR_TECHNICIAN not restored on downgrade!"
        assert reverted_role.id == tech_id, "UUID changed on downgrade!"
        assert reverted_role.name == "Operator/Technician"
        print(f"Verified: Downgrade restored OPERATOR_TECHNICIAN with identical UUID {reverted_role.id}")

    # Step 3: Test Re-upgrade to 0007
    print("\n--- 3. Testing Re-upgrade to 0007 ---")
    command.upgrade(alembic_cfg, "0007")

    with engine.connect() as conn:
        rev = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        print(f"Alembic revision after re-upgrade: {rev}")
        assert rev == "0007", f"Expected revision 0007, got {rev}"

        reupgraded_role = conn.execute(
            sa.text("SELECT id, code, name, is_system FROM core.roles WHERE code = 'TECHNICIAN'")
        ).fetchone()
        assert reupgraded_role is not None, "TECHNICIAN not present on re-upgrade!"
        assert reupgraded_role.id == tech_id, "UUID changed on re-upgrade!"
        assert reupgraded_role.name == "Technician"
        print(f"Verified: Re-upgrade cleanly restored TECHNICIAN with identical UUID {reupgraded_role.id}")

    # Step 4: Test Idempotence (upgrading when already at TECHNICIAN)
    print("\n--- 4. Testing Migration Idempotence ---")
    # Calling upgrade when already at 0007 should be a no-op in alembic
    command.upgrade(alembic_cfg, "0007")
    print("Idempotent upgrade check passed!")

    print("\nALL STAGE 1 MIGRATION CHECKS PASSED ON cmms_test DATABASE!")


if __name__ == "__main__":
    verify_migration()


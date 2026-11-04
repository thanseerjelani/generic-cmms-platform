"""Verification of collision and safety constraints in migration 0007."""

import os
os.environ["POSTGRES_DB"] = "cmms_test"
os.environ["POSTGRES_USER"] = os.environ.get("POSTGRES_USER", "postgres")
os.environ["POSTGRES_PASSWORD"] = os.environ.get("POSTGRES_PASSWORD", "postgres")
os.environ["POSTGRES_HOST"] = os.environ.get("POSTGRES_HOST", "127.0.0.1")
os.environ["POSTGRES_PORT"] = os.environ.get("POSTGRES_PORT", "5432")

import pytest
import sqlalchemy as sa
from alembic.config import Config
from alembic import command
from app.core.config import get_settings


def test_safety_checks():
    settings = get_settings()
    assert settings.postgres_db == "cmms_test", "SAFETY: Target DB must be cmms_test"

    engine = sa.create_engine(settings.sync_database_url)
    alembic_cfg = Config("alembic.ini")

    # Ensure starting at 0006
    command.downgrade(alembic_cfg, "0006")

    # Ensure an organization exists
    with engine.connect() as conn:
        org_id = conn.execute(sa.text("SELECT id FROM core.organizations LIMIT 1")).scalar()
        if not org_id:
            org_id = conn.execute(sa.text("""
                INSERT INTO core.organizations (id, name, industry, country_code)
                VALUES (gen_random_uuid(), 'Test Org', 'Manufacturing', 'IN')
                RETURNING id
            """)).scalar()
            conn.commit()

        # Clean any prior test custom role
        conn.execute(sa.text("DELETE FROM core.roles WHERE code = 'TECHNICIAN' AND is_system = FALSE"))
        conn.commit()

        # Insert conflicting custom role and commit
        conn.execute(sa.text("""
            INSERT INTO core.roles (id, organization_id, code, name, description, is_system, is_active)
            VALUES (gen_random_uuid(), :org_id, 'TECHNICIAN', 'Conflicting Custom Tech', 'Custom', FALSE, TRUE)
        """), {"org_id": org_id})
        conn.commit()

    # Now upgrade should fail due to custom role code collision
    raised = False
    try:
        command.upgrade(alembic_cfg, "0007")
    except Exception as exc:
        raised = True
        print(f"Caught expected collision exception: {exc}")
        assert "A custom role with code 'TECHNICIAN' already exists" in str(exc)
    assert raised, "Expected RuntimeError for custom role collision was not raised!"
    print("PASSED: Custom role collision check rejected unsafe upgrade.")

    # Clean up the conflicting custom role
    with engine.connect() as conn:
        conn.execute(sa.text("DELETE FROM core.roles WHERE code = 'TECHNICIAN' AND is_system = FALSE"))
        conn.commit()

    # Now clean upgrade should succeed
    command.upgrade(alembic_cfg, "0007")

    with engine.connect() as conn:
        rev = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        assert rev == "0007"
        print("PASSED: Clean upgrade to 0007 verified.")


if __name__ == "__main__":
    test_safety_checks()

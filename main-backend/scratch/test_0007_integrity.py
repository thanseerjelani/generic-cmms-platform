"""Verify TECHNICIAN permissions and assignments in cmms_test."""

import os
os.environ["POSTGRES_DB"] = "cmms_test"

import sqlalchemy as sa
from app.core.config import get_settings

s = get_settings()
e = sa.create_engine(s.sync_database_url)
with e.connect() as c:
    tid = c.execute(sa.text("SELECT id FROM core.roles WHERE code = 'TECHNICIAN'")).scalar()
    print("Role ID for TECHNICIAN:", tid)

    perms = c.execute(
        sa.text("SELECT p.code FROM core.permissions p JOIN core.role_permissions rp ON rp.permission_id = p.id WHERE rp.role_id = :role_id ORDER BY p.code"),
        {"role_id": tid}
    ).scalars().all()
    print(f"Granted Permissions ({len(perms)}):")
    for p in perms:
        print(f"  - {p}")

    ucount = c.execute(
        sa.text("SELECT count(*) FROM core.user_roles WHERE role_id = :role_id"),
        {"role_id": tid}
    ).scalar()
    print(f"User assignments preserved: {ucount}")


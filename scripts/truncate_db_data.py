#!/usr/bin/env python3
"""Truncate all row data in the CMMS PostgreSQL database (keep tables/columns).

Intended for local testing of register / organization setup / login.

What it does
------------
* Deletes **all rows** from every table in the ``core`` schema
* Restarts identity / serial columns
* Resets ``organization_code_seq`` and ``user_code_seq``
* Leaves table structure and Alembic revision tables untouched
* Re-seeds built-in system roles + permissions so ``/register`` works again

What it does NOT do
-------------------
* Drop tables or columns
* Touch ``alembic_version`` / ``alembic_version_pm``
* Change migration history

Usage
-----
From the repository root (with the same ``.env`` the backend uses):

    python scripts/truncate_db_data.py --yes

Dry-run (list tables only):

    python scripts/truncate_db_data.py --dry-run

Skip RBAC reseed (not recommended for setup testing):

    python scripts/truncate_db_data.py --yes --no-reseed
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

try:
    import psycopg
except ImportError:  # pragma: no cover
    print("Missing dependency: psycopg. Install with: pip install 'psycopg[binary]'", file=sys.stderr)
    sys.exit(1)

REPO_ROOT = Path(__file__).resolve().parents[1]
ENV_CANDIDATES = (
    REPO_ROOT / ".env",
    REPO_ROOT / "main-backend" / ".env",
)

EXCLUDE_TABLES = {
    "alembic_version",
    "alembic_version_pm",
}

# Current system catalogue after migrations 0002–0007 (TECHNICIAN, not OPERATOR_TECHNICIAN).
SYSTEM_ROLES = [
    (
        "ADMIN",
        "Admin",
        "Organization/system configuration, workflow/node configuration, and access-control configuration.",
    ),
    (
        "MANAGER",
        "Manager",
        "Day-to-day operational management across enabled maintenance modules.",
    ),
    (
        "SUPERVISOR",
        "Supervisor",
        "Team coordination, assignment, review, and verification within granted scope.",
    ),
    (
        "TECHNICIAN",
        "Technician",
        "Performs assigned operational and maintenance work.",
    ),
]

SYSTEM_PERMISSIONS = [
    # code, module, resource, action, description, assignable_to_custom_roles
    ("organization.profile.read", "organization", "profile", "read", "View organization profile", False),
    ("organization.profile.manage", "organization", "profile", "manage", "Manage organization profile", False),
    ("organization.settings.manage", "organization", "settings", "manage", "Manage organization settings", False),
    ("rbac.roles.manage", "rbac", "roles", "manage", "Define and assign roles", False),
    ("rbac.permissions.read", "rbac", "permissions", "read", "View permissions catalogue", False),
    ("users.read", "users", "users", "read", "View users in organization", True),
    ("users.invite", "users", "users", "invite", "Invite new users", True),
    ("users.assign_roles", "users", "roles", "assign", "Assign permitted roles to users", False),
    ("users.deactivate", "users", "users", "deactivate", "Deactivate or suspend users", False),
    ("users.update", "users", "users", "update", "Update user profile and details", True),
    ("users.manage_profiles", "users", "profiles", "manage", "Manage official employee profiles and identities", False),
    ("work_orders.read", "work_orders", "work_orders", "read", "View work orders", True),
    ("work_orders.create", "work_orders", "work_orders", "create", "Create work orders", True),
    ("work_orders.assign", "work_orders", "work_orders", "assign", "Assign work orders", True),
    ("work_orders.approve", "work_orders", "work_orders", "approve", "Approve work orders", True),
    ("work_orders.start", "work_orders", "work_orders", "start", "Start execution of work order", True),
    ("work_orders.complete", "work_orders", "work_orders", "complete", "Mark work order as completed", True),
    ("work_orders.verify", "work_orders", "work_orders", "verify", "Verify completed work order", True),
    ("work_orders.close", "work_orders", "work_orders", "close", "Close work order", True),
    ("assets.read", "assets", "assets", "read", "View assets", True),
    ("assets.create", "assets", "assets", "create", "Create assets", True),
    ("assets.update", "assets", "assets", "update", "Update assets", True),
    ("pm.schedules.read", "pm", "schedules", "read", "View PM schedules", True),
    ("pm.schedules.manage", "pm", "schedules", "manage", "Create and manage PM schedules", True),
    ("inventory.read", "inventory", "inventory", "read", "View inventory items", True),
    ("inventory.issue", "inventory", "inventory", "issue", "Issue inventory parts", True),
    ("teams.read", "teams", "teams", "read", "View teams and team memberships", True),
    ("teams.create", "teams", "teams", "create", "Create operational teams", True),
    ("teams.update", "teams", "teams", "update", "Update operational team details and status", True),
    ("teams.manage_members", "teams", "members", "manage", "Manage team members and assign team leads", True),
    ("departments.read", "organization", "departments", "read", "View departments", True),
    ("departments.manage", "organization", "departments", "manage", "Create and manage departments", False),
    ("shifts.read", "organization", "shifts", "read", "View operational shifts", True),
    ("shifts.manage", "organization", "shifts", "manage", "Create and manage operational shifts", False),
]

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "ADMIN": [
        "organization.profile.read",
        "organization.profile.manage",
        "organization.settings.manage",
        "rbac.roles.manage",
        "rbac.permissions.read",
        "users.read",
        "users.invite",
        "users.assign_roles",
        "users.deactivate",
        "users.update",
        "users.manage_profiles",
        "departments.read",
        "departments.manage",
        "shifts.read",
        "shifts.manage",
        "teams.read",
        "teams.create",
        "teams.update",
        "teams.manage_members",
    ],
    "MANAGER": [
        "organization.profile.read",
        "rbac.permissions.read",
        "users.read",
        "users.assign_roles",
        "users.deactivate",
        "users.update",
        "work_orders.read",
        "work_orders.create",
        "work_orders.assign",
        "work_orders.approve",
        "work_orders.close",
        "assets.read",
        "assets.create",
        "assets.update",
        "pm.schedules.read",
        "pm.schedules.manage",
        "inventory.read",
        "inventory.issue",
        "teams.read",
        "teams.create",
        "teams.update",
        "teams.manage_members",
        "departments.read",
        "shifts.read",
    ],
    "SUPERVISOR": [
        "users.read",
        "work_orders.read",
        "work_orders.create",
        "work_orders.assign",
        "work_orders.approve",
        "work_orders.start",
        "work_orders.complete",
        "work_orders.verify",
        "work_orders.close",
        "assets.read",
        "assets.update",
        "pm.schedules.read",
        "inventory.read",
        "inventory.issue",
        "teams.read",
        "departments.read",
        "shifts.read",
    ],
    "TECHNICIAN": [
        "work_orders.read",
        "work_orders.create",
        "work_orders.start",
        "work_orders.complete",
        "assets.read",
        "pm.schedules.read",
        "inventory.read",
        "teams.read",
    ],
}


def load_env_file(path: Path) -> None:
    """Load KEY=VALUE pairs into os.environ without overriding existing values."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip("'").strip('"')
        if key and key not in os.environ:
            os.environ[key] = value


def load_settings() -> dict[str, str | int]:
    for candidate in ENV_CANDIDATES:
        load_env_file(candidate)

    required = ("POSTGRES_HOST", "POSTGRES_PORT", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD")
    missing = [k for k in required if not os.environ.get(k)]
    if missing:
        raise SystemExit(
            f"Missing env vars: {', '.join(missing)}. "
            f"Create a root .env (see .env.example) or export them."
        )

    return {
        "host": os.environ["POSTGRES_HOST"],
        "port": int(os.environ["POSTGRES_PORT"]),
        "dbname": os.environ["POSTGRES_DB"],
        "user": os.environ["POSTGRES_USER"],
        "password": os.environ["POSTGRES_PASSWORD"],
    }


def connect(settings: dict[str, str | int]):
    return psycopg.connect(
        host=settings["host"],
        port=settings["port"],
        dbname=settings["dbname"],
        user=settings["user"],
        password=settings["password"],
        autocommit=False,
    )


def list_core_tables(conn) -> list[str]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT tablename
            FROM pg_tables
            WHERE schemaname = 'core'
            ORDER BY tablename
            """
        )
        return [row[0] for row in cur.fetchall() if row[0] not in EXCLUDE_TABLES]


def truncate_tables(conn, tables: list[str]) -> None:
    if not tables:
        print("No tables found in schema core.")
        return

    qualified = ", ".join(f'core."{name}"' for name in tables)
    sql = f"TRUNCATE TABLE {qualified} RESTART IDENTITY CASCADE;"
    with conn.cursor() as cur:
        cur.execute(sql)
        # Explicitly restart business code sequences used by setup.
        cur.execute(
            """
            DO $$
            BEGIN
              IF EXISTS (
                SELECT 1 FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'core' AND c.relname = 'organization_code_seq'
              ) THEN
                ALTER SEQUENCE core.organization_code_seq RESTART WITH 1;
              END IF;
              IF EXISTS (
                SELECT 1 FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'core' AND c.relname = 'user_code_seq'
              ) THEN
                ALTER SEQUENCE core.user_code_seq RESTART WITH 1;
              END IF;
            END $$;
            """
        )


def reseed_installation_setup(conn) -> None:
    """Recreate the bootstrap singleton required by /setup/register-admin."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO core.installation_setup (singleton, state)
            VALUES (TRUE, 'NOT_STARTED')
            ON CONFLICT (singleton) DO UPDATE
            SET state = 'NOT_STARTED',
                initial_admin_user_id = NULL,
                organization_id = NULL,
                setup_started_at = NULL,
                completed_at = NULL,
                updated_at = now()
            """
        )


def reseed_rbac(conn) -> None:
    with conn.cursor() as cur:
        for code, name, description in SYSTEM_ROLES:
            cur.execute(
                """
                INSERT INTO core.roles (code, name, description, is_system, is_active)
                SELECT %s, %s, %s, TRUE, TRUE
                WHERE NOT EXISTS (
                    SELECT 1
                    FROM core.roles r
                    WHERE r.code = %s AND r.organization_id IS NULL
                )
                """,
                (code, name, description, code),
            )

        # ON CONFLICT for partial unique indexes can be awkward; use WHERE NOT EXISTS.
        for code, module, resource, action, description, assignable in SYSTEM_PERMISSIONS:
            cur.execute(
                """
                INSERT INTO core.permissions (
                    code, module_code, resource_code, action_code, description,
                    assignable_to_custom_roles
                )
                SELECT %s, %s, %s, %s, %s, %s
                WHERE NOT EXISTS (
                    SELECT 1 FROM core.permissions p WHERE p.code = %s
                )
                """,
                (code, module, resource, action, description, assignable, code),
            )

        for role_code, perm_codes in ROLE_PERMISSIONS.items():
            for perm_code in perm_codes:
                cur.execute(
                    """
                    INSERT INTO core.role_permissions (role_id, permission_id)
                    SELECT r.id, p.id
                    FROM core.roles r
                    CROSS JOIN core.permissions p
                    WHERE r.code = %s
                      AND r.organization_id IS NULL
                      AND p.code = %s
                      AND NOT EXISTS (
                        SELECT 1
                        FROM core.role_permissions rp
                        WHERE rp.role_id = r.id AND rp.permission_id = p.id
                      )
                    """,
                    (role_code, perm_code),
                )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Truncate all CMMS core table data without dropping schema."
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Required confirmation flag to actually truncate.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="List target tables and exit without changing data.",
    )
    parser.add_argument(
        "--no-reseed",
        action="store_true",
        help="Do not re-seed system roles/permissions after truncate.",
    )
    parser.add_argument(
        "--schema",
        default="core",
        help="Schema to truncate (default: core).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.schema != "core":
        print("This script currently only supports schema 'core'.", file=sys.stderr)
        return 2

    settings = load_settings()
    target = f"{settings['host']}:{settings['port']}/{settings['dbname']}"
    print(f"Database target: {target} (schema=core)")

    with connect(settings) as conn:
        tables = list_core_tables(conn)
        print(f"Tables to truncate ({len(tables)}):")
        for name in tables:
            print(f"  - core.{name}")

        if args.dry_run:
            print("Dry-run only — no changes made.")
            return 0

        if not args.yes:
            print(
                "\nRefusing to run without --yes.\n"
                "Example: python scripts/truncate_db_data.py --yes",
                file=sys.stderr,
            )
            return 2

        print("\nTruncating…")
        truncate_tables(conn, tables)

        print("Restoring installation_setup singleton (NOT_STARTED)…")
        reseed_installation_setup(conn)

        if args.no_reseed:
            print("Skipped RBAC reseed (--no-reseed).")
        else:
            print("Reseeding system roles & permissions…")
            reseed_rbac(conn)

        conn.commit()
        print("Done. Tables/columns kept; row data cleared.")
        print("You can now test fresh /register → /setup/organization → /login.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Alembic migration environment for main-backend.

Database URL contract
---------------------
The database URL is **always** resolved from application settings (pydantic-settings
+ environment variables). It is **never** read from ``alembic.ini`` — the
``sqlalchemy.url`` key in that file is intentionally blank.

This avoids committing credentials to version control and ensures the same
settings validation path is used whether running the application or migrations.

Version table isolation
-----------------------
This service uses ``alembic_version`` in the ``public`` schema.
The pm-scheduler service uses ``alembic_version_pm`` to avoid conflicts when
both services share a single PostgreSQL server.

Autogenerate support
--------------------
``target_metadata`` is set to ``Base.metadata``. As models are added under
``app/modules/*/models``, import them in ``app/database/all_models.py`` (which
will be created in Milestone 1) so Alembic can detect schema changes.
"""

from __future__ import annotations

import sys
from logging.config import fileConfig
from pathlib import Path

import sqlalchemy as sa
from alembic import context
from sqlalchemy import create_engine, pool

# Schemas owned and managed by main-backend migrations.
# Explicitly excludes notification-service's 'notifications' schema.
MANAGED_SCHEMAS: frozenset[str | None] = frozenset({None, "public", "core", "inventory"})


def include_object(
    object_: sa.schema.SchemaItem,
    name: str | None,
    type_: str,
    reflected: bool,
    compare_to: sa.schema.SchemaItem | None,
) -> bool:
    """Restrict Alembic autogeneration to schemas owned by main-backend."""
    if type_ == "table":
        return getattr(object_, "schema", None) in MANAGED_SCHEMAS
    table = getattr(object_, "table", None)
    if table is not None:
        return getattr(table, "schema", None) in MANAGED_SCHEMAS
    return True

# ── Ensure the app package is importable when Alembic runs from the service root.
_service_root = Path(__file__).resolve().parents[1]
if str(_service_root) not in sys.path:
    sys.path.insert(0, str(_service_root))

from app.core.config import get_settings  # noqa: E402
from app.database import all_models  # noqa: E402, F401
from app.database.base import Base  # noqa: E402

# ── Alembic config object — provides access to alembic.ini values.
config = context.config

# ── Python logging from alembic.ini [loggers] sections.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# ── Target metadata for ``alembic revision --autogenerate``.
# Import all model modules before Milestone 1 ships — when models/tables
# are defined, import them here (or via app/database/all_models.py) so
# autogenerate picks them up.
target_metadata = Base.metadata


def _get_url() -> str:
    """Return the synchronous database URL from validated application settings.

    Uses ``sync_database_url`` (psycopg3 sync dialect) because Alembic migration
    routines are synchronous. The async engine used by the running application
    is separate and unaffected.

    This value must **never** be logged.
    """
    return get_settings().sync_database_url


def run_migrations_offline() -> None:
    """Run migrations without a live database connection.

    Produces a SQL script that can be reviewed and applied manually. Useful for
    environments where the migration runner does not have direct database access.

    Usage: ``alembic upgrade head --sql``
    """
    url = _get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        # Isolate version tracking from pm-scheduler's version table.
        version_table="alembic_version",
        include_schemas=True,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations against a live database connection.

    Uses ``NullPool`` so that the temporary migration connection is released
    immediately after the migration completes — no persistent pool is created.

    Usage: ``alembic upgrade head``
    """
    url = _get_url()
    connectable = create_engine(url, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            version_table="alembic_version",
            include_schemas=True,
            include_object=include_object,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

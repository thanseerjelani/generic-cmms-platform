"""Alembic migration environment for pm-scheduler.

Database URL contract
---------------------
The database URL is resolved from ``PmSettings`` (pydantic-settings), never
from ``alembic.ini``.

Version table isolation
-----------------------
This service uses ``public.alembic_version_pm`` to remain strictly independent
from ``main-backend``'s ``public.alembic_version`` and ``notification-service``'s
version table.

Schema ownership isolation
--------------------------
All pm-scheduler tables live exclusively in PostgreSQL schema ``pm``.
Strict ``include_name`` and ``include_object`` filters ensure Alembic
autogenerate ONLY inspects and manages schema ``pm`` — never ``core``,
``inventory``, ``notifications``, or ``public``.
"""

from __future__ import annotations

import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import create_engine, pool

_service_root = Path(__file__).resolve().parents[1]
if str(_service_root) not in sys.path:
    sys.path.insert(0, str(_service_root))

import app.database.all_models  # noqa: E402, F401
from app.core.config import get_pm_settings  # noqa: E402
from app.database.alembic_filters import (  # noqa: E402
    MANAGED_SCHEMAS,
    include_name,
    include_object,
)
from app.database.base import PmBase  # noqa: E402

__all__ = ["MANAGED_SCHEMAS", "include_name", "include_object"]

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = PmBase.metadata


def _get_url() -> str:
    """Return the synchronous DSN from pm-scheduler settings. Never log this."""
    return get_pm_settings().sync_database_url


def run_migrations_offline() -> None:
    """Generate SQL script without a live connection."""
    url = _get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        version_table="alembic_version_pm",
        version_table_schema="public",
        include_schemas=True,
        include_name=include_name,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations against a live database connection."""
    url = _get_url()
    connectable = create_engine(url, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            version_table="alembic_version_pm",
            version_table_schema="public",
            include_schemas=True,
            include_name=include_name,
            include_object=include_object,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

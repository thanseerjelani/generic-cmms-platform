"""Alembic migration environment for pm-scheduler.

Database URL contract
---------------------
The database URL is resolved from ``PmSettings`` (pydantic-settings), never
from ``alembic.ini``.

Version table isolation
-----------------------
This service uses ``alembic_version_pm`` to avoid conflicting with
main-backend's ``alembic_version`` table when both services share a PostgreSQL
server. Both tables sit in the ``public`` schema.

Schema ownership
----------------
All pm-scheduler tables are created inside the ``pm`` PostgreSQL schema.
The ``pm`` schema will be created by the first pm-scheduler migration.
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

from app.core.config import get_pm_settings  # noqa: E402
from app.database.base import PmBase  # noqa: E402

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = PmBase.metadata


def _get_url() -> str:
    """Return the synchronous DSN from pm-scheduler settings. Never log this."""
    return get_pm_settings().sync_database_url


def run_migrations_offline() -> None:
    """Generate SQL script without a live connection.

    Usage: ``alembic upgrade head --sql``
    """
    url = _get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        version_table="alembic_version_pm",
        include_schemas=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations against a live database connection.

    Usage: ``alembic upgrade head``
    """
    url = _get_url()
    connectable = create_engine(url, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            version_table="alembic_version_pm",
            include_schemas=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

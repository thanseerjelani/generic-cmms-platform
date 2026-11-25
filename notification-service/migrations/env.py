"""Independent Alembic environment for Notification Service.

Manages strictly the 'notifications' schema.
Uses notifications.alembic_version table to prevent interference with main-backend.
"""

from __future__ import annotations

from logging.config import fileConfig

import sqlalchemy as sa
from alembic import context
from sqlalchemy import pool

# Register all models on Base.metadata
import app.modules.notifications.models  # noqa: F401
from app.core.config import get_notification_settings
from app.database.base import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_url() -> str:
    """Retrieve synchronous database URL from NotificationSettings."""
    settings = get_notification_settings()
    return settings.sync_database_url


def include_object(
    object_: sa.schema.SchemaItem,
    name: str | None,
    type_: str,
    reflected: bool,
    compare_to: sa.schema.SchemaItem | None,
) -> bool:
    """Filter to ensure migrations touch ONLY the 'notifications' schema."""
    if type_ == "table":
        table = object_
        return getattr(table, "schema", None) == "notifications"
    return True


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    url = get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        version_table="alembic_version",
        version_table_schema="notifications",
        include_schemas=True,
        include_object=include_object,
    )

    with context.begin_transaction():
        context.execute("CREATE SCHEMA IF NOT EXISTS notifications;")
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    url = get_url()
    connectable = sa.create_engine(
        url,
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        # Guarantee notifications schema exists before accessing version table.
        # Check existence first so migration role does not require broad CREATE ON DATABASE.
        schema_exists = connection.execute(
            sa.text(
                "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'notifications';"
            )
        ).scalar()
        if not schema_exists:
            connection.execute(sa.text("CREATE SCHEMA IF NOT EXISTS notifications;"))
        connection.commit()

        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            version_table="alembic_version",
            version_table_schema="notifications",
            include_schemas=True,
            include_object=include_object,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

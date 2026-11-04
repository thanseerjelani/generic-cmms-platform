"""SQLAlchemy declarative base for the main-backend service.

All SQLAlchemy models owned by this service must subclass ``Base``.
Models owned by other services (pm-scheduler, cbm-service, etc.) must define
their own ``Base`` in their own service package.

The constraint naming convention is applied globally so that Alembic can produce
deterministic, non-conflicting ``ALTER TABLE`` statements during autogeneration.
"""

from __future__ import annotations

from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

# Alembic-recommended naming convention for constraints and indexes.
# Using explicit names avoids anonymous constraints that Alembic cannot
# reliably DROP/RENAME across database dialects.
NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Shared declarative base for all main-backend SQLAlchemy models.

    Usage::

        from app.database.base import Base

        class MyModel(Base):
            __tablename__ = "my_table"
            __table_args__ = {"schema": "core"}
            ...
    """

    metadata = MetaData(naming_convention=NAMING_CONVENTION)

"""SQLAlchemy declarative base for the Notification Service.

All models owned by the Notification Service inherit from this Base.
All tables are strictly contained within the 'notifications' schema.
Zero models from main-backend or other services are imported here.
"""

from __future__ import annotations

from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Shared declarative base for all Notification Service SQLAlchemy models."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)

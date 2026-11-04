"""SQLAlchemy declarative base for the PM Scheduler service.

All SQLAlchemy models owned by pm-scheduler must subclass ``PmBase``.
Do not import or reuse main-backend's ``Base`` here — each service maintains
an independent metadata and migration lineage.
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


class PmBase(DeclarativeBase):
    """Declarative base for all PM Scheduler SQLAlchemy models.

    All models must use ``schema="pm"`` in their ``__table_args__`` so that
    tables are created inside the ``pm`` PostgreSQL schema.
    """

    metadata = MetaData(naming_convention=NAMING_CONVENTION)  # type: ignore[assignment]

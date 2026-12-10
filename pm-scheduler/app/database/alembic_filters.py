"""Strict Alembic reflection filters isolating PM Scheduler migrations to schema ``pm``."""

from __future__ import annotations

from typing import Any

MANAGED_SCHEMAS: frozenset[str] = frozenset({"pm"})


def include_name(
    name: str | None,
    type_: str,
    _parent_names: dict[str, Any],
) -> bool:
    """Restrict Alembic schema reflection strictly to schema ``pm``."""
    if type_ == "schema":
        return name in MANAGED_SCHEMAS
    return True


def include_object(
    obj: Any,
    name: str | None,
    type_: str,
    _reflected: bool,
    _compare_to: Any,
) -> bool:
    """Allow only database objects owned by schema ``pm``."""
    if type_ == "table":
        return getattr(obj, "schema", None) in MANAGED_SCHEMAS and name != "alembic_version_pm"
    table = getattr(obj, "table", None)
    if table is not None:
        return getattr(table, "schema", None) in MANAGED_SCHEMAS
    schema = getattr(obj, "schema", None)
    if schema is not None:
        return schema in MANAGED_SCHEMAS
    return True

"""Configuration resolution, locking, and validation for Location hierarchy architecture."""

from __future__ import annotations

import hashlib
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError
from app.modules.identity.models import InstallationSetup, OrganizationSetting
from app.modules.locations.models.location import Location
from app.modules.locations.models.location_type import LocationType

# Deterministic 64-bit signed integer key for hierarchy configuration advisory locks
HIERARCHY_CONFIG_LOCK_KEY: int = int.from_bytes(
    hashlib.sha256(b"core.locations.hierarchy_configuration").digest()[:8],
    "big",
    signed=True,
)


async def acquire_hierarchy_shared_lock(session: AsyncSession) -> None:
    """Acquire transaction-scoped shared advisory lock for location hierarchy mutations.

    Allows concurrent normal Location operations (create, move, import commit) while
    blocking during exclusive hierarchy configuration updates or transition matrix
    replacements. Automatically released on transaction commit or rollback.
    """
    await session.execute(
        text("SELECT pg_advisory_xact_lock_shared(:lock_id)"),
        {"lock_id": HIERARCHY_CONFIG_LOCK_KEY},
    )


async def acquire_hierarchy_exclusive_lock(session: AsyncSession) -> None:
    """Acquire transaction-scoped exclusive advisory lock for configuration/matrix updates.

    Blocks all concurrent Location mutations while validating and applying multi-site
    mode changes or transition matrix replacements. Automatically released on
    transaction commit or rollback.
    """
    await session.execute(
        text("SELECT pg_advisory_xact_lock(:lock_id)"),
        {"lock_id": HIERARCHY_CONFIG_LOCK_KEY},
    )


def parse_multi_site_enabled(settings_json: Any) -> bool:
    """Parse location.multi_site_enabled from settings_json dictionary.

    Returns True strictly when explicitly boolean True. Missing keys,
    explicit False, and malformed values (strings, numbers, nulls) safely
    resolve to False without throwing exceptions.
    """
    if not isinstance(settings_json, dict):
        return False
    val = settings_json.get("location.multi_site_enabled")
    if val is True:
        return True
    return False


async def is_multi_site_enabled(session: AsyncSession) -> bool:
    """Resolve whether multi-site hierarchy mode is enabled for this installation.

    Queries the canonical OrganizationSetting record via InstallationSetup singleton,
    with fallback to the installation's primary settings record.
    """
    stmt = (
        select(OrganizationSetting.settings_json)
        .join(
            InstallationSetup,
            OrganizationSetting.organization_id == InstallationSetup.organization_id,
        )
        .where(InstallationSetup.singleton.is_(True))
    )
    res = await session.execute(stmt)
    settings_json = res.scalar_one_or_none()

    if settings_json is None:
        stmt_fallback = select(OrganizationSetting.settings_json).limit(1)
        res_fallback = await session.execute(stmt_fallback)
        settings_json = res_fallback.scalar_one_or_none()

    return parse_multi_site_enabled(settings_json)


async def validate_multi_site_transition(session: AsyncSession, new_enabled: bool) -> None:
    """Validate whether changing the multi-site setting is permitted given existing locations.

    - Enabling multi-site is blocked if any root Plant locations exist,
      preventing invalid root states until a controlled conversion is executed.
    - Disabling multi-site is blocked if any non-deleted Site locations exist.
    """
    table_check = text(
        "SELECT EXISTS ("
        "  SELECT 1 FROM information_schema.tables "
        "  WHERE table_schema = 'core' AND table_name = 'locations'"
        ");"
    )
    res = await session.execute(table_check)
    if not res.scalar():
        return

    if new_enabled is True:
        stmt_plants = (
            select(Location.id)
            .join(LocationType, Location.location_type_id == LocationType.id)
            .where(
                Location.parent_location_id.is_(None),
                LocationType.code == "PLANT",
                Location.status != "ARCHIVED",
            )
            .limit(1)
        )
        has_root_plants = (await session.execute(stmt_plants)).scalar_one_or_none() is not None
        if has_root_plants:
            raise ConflictError(
                "Cannot enable multi-site mode because root Plant locations already exist "
                "in this installation. A controlled conversion to assign Site parents is "
                "required before enabling multi-site."
            )
    else:
        stmt_sites = (
            select(Location.id)
            .join(LocationType, Location.location_type_id == LocationType.id)
            .where(
                LocationType.code == "SITE",
                Location.status != "ARCHIVED",
            )
            .limit(1)
        )
        has_site_locations = (await session.execute(stmt_sites)).scalar_one_or_none() is not None
        if has_site_locations:
            raise ConflictError(
                "Cannot disable multi-site mode because Site locations already exist "
                "in this installation."
            )

"""plant_first_default_transitions

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-18 12:00:00.000000

MaintOps Plant-First Architecture (Stage L2):
- Establishes the approved 5-tier default hierarchy for single-factory installations:
    PLANT -> AREA -> BUILDING -> FLOOR -> ZONE -> ROOM
- Preserves the 3 dormant SITE transitions for future multi-site compatibility:
    SITE -> PLANT, SITE -> AREA, SITE -> BUILDING
- Safe automatic execution: applies ONLY when the existing matrix matches the
  untouched 0008 seed set, multi-site is disabled, no SITE locations exist,
  and no existing location records use a transition being removed.
- Non-destructive downgrade: downgrade is a deliberate, data-preserving no-op
  for transition data to ensure no customer-configured matrix is ever overwritten.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence

from alembic import op
from sqlalchemy import text

logger = logging.getLogger("alembic.runtime.migration")

# revision identifiers, used by Alembic.
revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ORIGINAL_SEED_TRANSITIONS: set[tuple[str, str]] = {
    ("SITE", "PLANT"),
    ("SITE", "AREA"),
    ("SITE", "BUILDING"),
    ("PLANT", "AREA"),
    ("PLANT", "BUILDING"),
    ("AREA", "BUILDING"),
    ("AREA", "FLOOR"),
    ("AREA", "ROOM"),
    ("AREA", "ZONE"),
    ("BUILDING", "FLOOR"),
    ("BUILDING", "ROOM"),
    ("BUILDING", "ZONE"),
    ("FLOOR", "ROOM"),
    ("ZONE", "ROOM"),
}

L2_TARGET_TRANSITIONS: set[tuple[str, str]] = {
    ("PLANT", "AREA"),
    ("AREA", "BUILDING"),
    ("BUILDING", "FLOOR"),
    ("FLOOR", "ZONE"),
    ("ZONE", "ROOM"),
    ("SITE", "PLANT"),
    ("SITE", "AREA"),
    ("SITE", "BUILDING"),
}

TRANSITIONS_TO_REMOVE: set[tuple[str, str]] = {
    ("PLANT", "BUILDING"),
    ("AREA", "FLOOR"),
    ("AREA", "ROOM"),
    ("AREA", "ZONE"),
    ("BUILDING", "ROOM"),
    ("BUILDING", "ZONE"),
    ("FLOOR", "ROOM"),
}


def upgrade() -> None:
    """Transition untouched seed matrices to the 5-tier Plant-first default hierarchy."""
    conn = op.get_bind()

    # 1. Condition 1: Check multi-site enabled in organization settings
    settings_table_exists: bool = bool(
        conn.execute(
            text(
                "SELECT EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'organization_settings'"
                ");"
            )
        ).scalar()
    )

    if settings_table_exists:
        opt_res = conn.execute(
            text("SELECT settings_json FROM core.organization_settings LIMIT 1;")
        ).fetchone()
        if opt_res and opt_res[0]:
            settings_json = opt_res[0]
            val = settings_json.get("location.multi_site_enabled")
            if val is True or val == "true":
                logger.info(
                    "Skipping migration 0011: Multi-site mode is enabled "
                    "(location.multi_site_enabled = true). Seven-type matrix preserved."
                )
                return

    # 2. Condition 2: Inspect existing transitions in database
    trans_res = conn.execute(
        text(
            "SELECT p.code, c.code "
            "FROM core.location_type_transitions tr "
            "JOIN core.location_types p ON tr.parent_type_id = p.id "
            "JOIN core.location_types c ON tr.child_type_id = c.id;"
        )
    ).fetchall()
    current_transitions = {(row[0], row[1]) for row in trans_res}

    if current_transitions != ORIGINAL_SEED_TRANSITIONS:
        logger.info(
            "Skipping migration 0011: Current transition matrix differs from original "
            "0008 seed set (presumed administrator-customized). Configuration preserved."
        )
        return

    # 3. Condition 3: Check whether non-archived SITE locations exist
    loc_table_exists: bool = bool(
        conn.execute(
            text(
                "SELECT EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'core' AND table_name = 'locations'"
                ");"
            )
        ).scalar()
    )

    if loc_table_exists:
        has_site_locs: bool = bool(
            conn.execute(
                text(
                    "SELECT EXISTS ("
                    "  SELECT 1 FROM core.locations l "
                    "  JOIN core.location_types lt ON l.location_type_id = lt.id "
                    "  WHERE lt.code = 'SITE' AND l.status != 'ARCHIVED'"
                    ");"
                )
            ).scalar()
        )
        if has_site_locs:
            logger.info(
                "Skipping migration 0011: Existing non-archived SITE locations require "
                "preservation under an active site hierarchy."
            )
            return

        # 4. Condition 4: Check if any transition to be removed is currently in use
        in_use_res = conn.execute(
            text(
                "SELECT DISTINCT p_type.code, c_type.code "
                "FROM core.locations c "
                "JOIN core.locations p ON c.parent_location_id = p.id "
                "JOIN core.location_types p_type ON p.location_type_id = p_type.id "
                "JOIN core.location_types c_type ON c.location_type_id = c_type.id "
                "WHERE c.status != 'ARCHIVED' AND p.status != 'ARCHIVED';"
            )
        ).fetchall()
        in_use_pairs = {(row[0], row[1]) for row in in_use_res}
        conflicts = in_use_pairs & TRANSITIONS_TO_REMOVE

        if conflicts:
            logger.info(
                "Skipping migration 0011: Existing non-archived locations use transitions "
                "that would be removed: %s. Preserving complete existing matrix.",
                sorted(conflicts),
            )
            return

    # 5. Condition 5: Verify expected Location Types exist
    types_res = conn.execute(
        text("SELECT code FROM core.location_types WHERE is_active = TRUE;")
    ).fetchall()
    active_codes = {row[0] for row in types_res}
    expected_codes = {"PLANT", "AREA", "BUILDING", "FLOOR", "ZONE", "ROOM", "SITE"}
    if not expected_codes.issubset(active_codes):
        logger.info(
            "Skipping migration 0011: Expected location types missing from core.location_types. "
            "Expected: %s, Found: %s",
            sorted(expected_codes),
            sorted(active_codes),
        )
        return

    # All conditions satisfied: apply the Plant-first default transitions
    # Delete the 7 removed active transitions
    conn.execute(
        text(
            "DELETE FROM core.location_type_transitions "
            "WHERE (parent_type_id, child_type_id) IN ("
            "  SELECT p.id, c.id "
            "  FROM core.location_types p, core.location_types c "
            "  WHERE (p.code, c.code) IN ("
            "    ('PLANT', 'BUILDING'),"
            "    ('AREA', 'FLOOR'),"
            "    ('AREA', 'ROOM'),"
            "    ('AREA', 'ZONE'),"
            "    ('BUILDING', 'ROOM'),"
            "    ('BUILDING', 'ZONE'),"
            "    ('FLOOR', 'ROOM')"
            "  )"
            ");"
        )
    )

    # Insert the new default transition: FLOOR -> ZONE
    conn.execute(
        text(
            "INSERT INTO core.location_type_transitions (parent_type_id, child_type_id) "
            "SELECT p.id, c.id "
            "FROM core.location_types p, core.location_types c "
            "WHERE p.code = 'FLOOR' AND c.code = 'ZONE' "
            "ON CONFLICT (parent_type_id, child_type_id) DO NOTHING;"
        )
    )

    logger.info(
        "Successfully applied migration 0011: Plant-first default transitions "
        "(PLANT -> AREA -> BUILDING -> FLOOR -> ZONE -> ROOM) active. "
        "Dormant SITE transitions preserved."
    )


def downgrade() -> None:
    """Non-destructive downgrade no-op for Location Type transition data.

    Downgrading revision 0011 intentionally preserves the current transition matrix
    without modifying, inserting, or deleting rows in core.location_type_transitions.

    Rationale:
    Migration 0011's upgrade is conditional: it applies the 5-tier default hierarchy
    only when the installation exactly matches the untouched 0008 seed set, multi-site
    is disabled, no SITE locations exist, and no removed shortcuts are in active use.
    If any of these conditions was not met during upgrade, the upgrade skipped modifying
    the transition matrix while Alembic still advanced its revision marker to 0011.

    Because migration 0011 does not persist an execution marker or alter schema,
    downgrade cannot reliably determine whether the transition matrix was modified by
    upgrade() or was pre-existing / administrator-configured. Attempting to restore the
    original 14 transitions or delete ('FLOOR', 'ZONE') could destructively overwrite
    a customer's intentional configuration.

    Therefore, downgrade safely updates Alembic's revision bookkeeping back to 0010
    while leaving all Location Type transitions, Location records, and organization
    settings untouched.
    """
    logger.info(
        "Downgrade 0011: Preserving Location Type transition matrix and data without "
        "modifications (deliberate non-destructive no-op for transition data)."
    )


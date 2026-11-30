"""Enumerations for the Asset Management module.

Defines:
- AssetLevel: 7 levels from UNASSIGNED to PLANT.
- AssetStatus: 4 operational statuses (ACTIVE, INACTIVE, UNDER_MAINTENANCE, DECOMMISSIONED).
- CriticalityRating: 4 criticality levels (LOW, MEDIUM, HIGH, CRITICAL).
"""

from __future__ import annotations

from enum import Enum


class AssetLevel(str, Enum):
    """Hierarchical classification level of an asset.

    Independent of physical location and parent-child tree structure.
    Default: UNASSIGNED.
    """

    UNASSIGNED = "UNASSIGNED"
    COMPONENT = "COMPONENT"
    EQUIPMENT = "EQUIPMENT"
    STATION = "STATION"
    LINE = "LINE"
    AREA = "AREA"
    PLANT = "PLANT"


class AssetStatus(str, Enum):
    """Operational status of an asset.

    Archival state is maintained separately via archived_at.
    Default: ACTIVE.
    """

    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    UNDER_MAINTENANCE = "UNDER_MAINTENANCE"
    DECOMMISSIONED = "DECOMMISSIONED"


class CriticalityRating(str, Enum):
    """Fixed criticality rating for maintenance prioritization.

    Optional with no default value.
    """

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"

"""Repositories exported by the preventive_maintenance module."""

from __future__ import annotations

from app.modules.preventive_maintenance.repositories.assignment_repository import (
    PmAssignmentRepository,
)
from app.modules.preventive_maintenance.repositories.occurrence_repository import (
    PmOccurrenceRepository,
)

__all__ = ["PmAssignmentRepository", "PmOccurrenceRepository"]

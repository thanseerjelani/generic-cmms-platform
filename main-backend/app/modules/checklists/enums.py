"""Enumerations for the Checklist Catalogue and Templates module (Phase 1)."""

from __future__ import annotations

from enum import Enum


class TemplateVersionState(str, Enum):
    """Lifecycle states for a checklist template version."""

    DRAFT = "DRAFT"
    PUBLISHED = "PUBLISHED"
    RETIRED = "RETIRED"


class CheckpointResponseType(str, Enum):
    """Approved Phase 1 checkpoint response types."""

    BOOLEAN = "BOOLEAN"
    NUMERIC = "NUMERIC"
    TEXT = "TEXT"


class LibraryValidationState(str, Enum):
    """Governance review status for a checkpoint library item."""

    UNREVIEWED = "UNREVIEWED"
    REVIEWED = "REVIEWED"
    APPROVED_FOR_TEMPLATE = "APPROVED_FOR_TEMPLATE"

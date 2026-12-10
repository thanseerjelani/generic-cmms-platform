"""Canonical Phase 1 permission codes for the Checklists module.

All eight Phase 1 permissions are seeded additively in migration ``0030`` and
explicitly granted to built-in roles per the approved Phase 1 RBAC matrix:
- ADMIN: all 8 permissions
- MANAGER: catalogue.view + all 6 template permissions (no catalogue.manage)
- SUPERVISOR: catalogue.view, templates.view, templates.compare_versions
- TECHNICIAN: catalogue.view, templates.view

Note on ``checklists.catalogue.manage``:
In V1, the shared global canonical catalogue (9 groups, 119 checkpoints) is
strictly read-only to organization users over HTTP so no organization-level
ADMIN can mutate shared system records or inject global items visible to other
organizations. ``checklists.catalogue.manage`` remains seeded in migration
``0030`` and reserved for future platform-level catalogue governance.

Execution, submission, review, and history permissions belong to later phases
and are intentionally omitted from Phase 1.
"""

from __future__ import annotations

CHECKLISTS_CATALOGUE_VIEW = "checklists.catalogue.view"
CHECKLISTS_CATALOGUE_MANAGE = "checklists.catalogue.manage"

CHECKLISTS_TEMPLATES_VIEW = "checklists.templates.view"
CHECKLISTS_TEMPLATES_CREATE = "checklists.templates.create"
CHECKLISTS_TEMPLATES_UPDATE_DRAFT = "checklists.templates.update_draft"
CHECKLISTS_TEMPLATES_PUBLISH = "checklists.templates.publish"
CHECKLISTS_TEMPLATES_RETIRE = "checklists.templates.retire"
CHECKLISTS_TEMPLATES_COMPARE_VERSIONS = "checklists.templates.compare_versions"

ALL_PHASE1_CHECKLIST_PERMISSIONS: tuple[str, ...] = (
    CHECKLISTS_CATALOGUE_VIEW,
    CHECKLISTS_CATALOGUE_MANAGE,
    CHECKLISTS_TEMPLATES_VIEW,
    CHECKLISTS_TEMPLATES_CREATE,
    CHECKLISTS_TEMPLATES_UPDATE_DRAFT,
    CHECKLISTS_TEMPLATES_PUBLISH,
    CHECKLISTS_TEMPLATES_RETIRE,
    CHECKLISTS_TEMPLATES_COMPARE_VERSIONS,
)

ADMIN_CHECKLIST_PERMISSIONS: tuple[str, ...] = ALL_PHASE1_CHECKLIST_PERMISSIONS

MANAGER_CHECKLIST_PERMISSIONS: tuple[str, ...] = (
    CHECKLISTS_CATALOGUE_VIEW,
    CHECKLISTS_TEMPLATES_VIEW,
    CHECKLISTS_TEMPLATES_CREATE,
    CHECKLISTS_TEMPLATES_UPDATE_DRAFT,
    CHECKLISTS_TEMPLATES_PUBLISH,
    CHECKLISTS_TEMPLATES_RETIRE,
    CHECKLISTS_TEMPLATES_COMPARE_VERSIONS,
)

SUPERVISOR_CHECKLIST_PERMISSIONS: tuple[str, ...] = (
    CHECKLISTS_CATALOGUE_VIEW,
    CHECKLISTS_TEMPLATES_VIEW,
    CHECKLISTS_TEMPLATES_COMPARE_VERSIONS,
)

TECHNICIAN_CHECKLIST_PERMISSIONS: tuple[str, ...] = (
    CHECKLISTS_CATALOGUE_VIEW,
    CHECKLISTS_TEMPLATES_VIEW,
)

BUILTIN_ROLE_CHECKLIST_GRANTS: dict[str, tuple[str, ...]] = {
    "ADMIN": ADMIN_CHECKLIST_PERMISSIONS,
    "MANAGER": MANAGER_CHECKLIST_PERMISSIONS,
    "SUPERVISOR": SUPERVISOR_CHECKLIST_PERMISSIONS,
    "TECHNICIAN": TECHNICIAN_CHECKLIST_PERMISSIONS,
}

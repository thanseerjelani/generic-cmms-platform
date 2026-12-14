"""Canonical permission codes for the Parts Inventory module.

All granular permissions are seeded in migration 0020 and explicitly granted
to built-in ADMIN and MANAGER roles.

Legacy compatibility:
- `inventory.read` and `inventory.issue` were seeded in migration 0002 for
  MANAGER, SUPERVISOR, and TECHNICIAN.
- They are preserved intact in Stage I-1 so existing custom-role bindings,
  Supervisor/Technician legacy grants, and frontend tests remain unbroken until
  a dedicated deprecation/migration stage is approved.
"""

from __future__ import annotations

# ── Granular Parts Inventory Permissions (Stage I-1+) ─────────────────────────
INVENTORY_MATERIALS_VIEW = "inventory.materials.view"
INVENTORY_MATERIALS_CREATE = "inventory.materials.create"
INVENTORY_MATERIALS_UPDATE = "inventory.materials.update"
INVENTORY_MATERIALS_ACTIVATE = "inventory.materials.activate"
INVENTORY_MATERIALS_DEACTIVATE = "inventory.materials.deactivate"
INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS = "inventory.materials.manage_relationships"

INVENTORY_CATEGORIES_MANAGE = "inventory.categories.manage"

INVENTORY_STOCK_VIEW = "inventory.stock.view"
INVENTORY_STOCK_RECEIVE = "inventory.stock.receive"
INVENTORY_STOCK_ISSUE = "inventory.stock.issue"
INVENTORY_STOCK_RETURN = "inventory.stock.return"
INVENTORY_STOCK_ADJUST = "inventory.stock.adjust"

INVENTORY_TRANSACTIONS_VIEW = "inventory.transactions.view"
INVENTORY_REQUESTS_CREATE = "inventory.requests.create"
INVENTORY_REQUESTS_REVIEW = "inventory.requests.review"

ALL_GRANULAR_INVENTORY_PERMISSIONS: tuple[str, ...] = (
    INVENTORY_MATERIALS_VIEW,
    INVENTORY_MATERIALS_CREATE,
    INVENTORY_MATERIALS_UPDATE,
    INVENTORY_MATERIALS_ACTIVATE,
    INVENTORY_MATERIALS_DEACTIVATE,
    INVENTORY_MATERIALS_MANAGE_RELATIONSHIPS,
    INVENTORY_CATEGORIES_MANAGE,
    INVENTORY_STOCK_VIEW,
    INVENTORY_STOCK_RECEIVE,
    INVENTORY_STOCK_ISSUE,
    INVENTORY_STOCK_RETURN,
    INVENTORY_STOCK_ADJUST,
    INVENTORY_TRANSACTIONS_VIEW,
    INVENTORY_REQUESTS_CREATE,
    INVENTORY_REQUESTS_REVIEW,
)

# ── Legacy Inventory Permissions (Seeded in 0002; Preserved for Compatibility) ─
LEGACY_INVENTORY_READ = "inventory.read"
LEGACY_INVENTORY_ISSUE = "inventory.issue"
LEGACY_INVENTORY_PERMISSIONS: tuple[str, ...] = (
    LEGACY_INVENTORY_READ,
    LEGACY_INVENTORY_ISSUE,
)

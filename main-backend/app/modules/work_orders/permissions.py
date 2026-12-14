"""Permission constants for Core Work Orders (seeded in migrations 0002 & 0034)."""

from __future__ import annotations

WORK_ORDERS_READ = "work_orders.read"
WORK_ORDERS_CREATE = "work_orders.create"
WORK_ORDERS_UPDATE = "work_orders.update"
WORK_ORDERS_ASSIGN = "work_orders.assign"
WORK_ORDERS_APPROVE = "work_orders.approve"
WORK_ORDERS_START = "work_orders.start"
WORK_ORDERS_COMPLETE = "work_orders.complete"
WORK_ORDERS_VERIFY = "work_orders.verify"
WORK_ORDERS_CLOSE = "work_orders.close"
WORK_ORDERS_CANCEL = "work_orders.cancel"
WORK_ORDERS_EXECUTE_OVERRIDE = "work_orders.execute_override"

# Permissions granting scoped org/location read visibility across Work Orders
# (as opposed to personal/team ASSIGNED_ONLY visibility for technicians).
WORK_ORDER_SCOPED_VIEW_PERMISSIONS: frozenset[str] = frozenset(
    {
        WORK_ORDERS_ASSIGN,
        WORK_ORDERS_APPROVE,
        WORK_ORDERS_VERIFY,
        WORK_ORDERS_CLOSE,
        WORK_ORDERS_CANCEL,
        WORK_ORDERS_UPDATE,
        WORK_ORDERS_EXECUTE_OVERRIDE,
    }
)

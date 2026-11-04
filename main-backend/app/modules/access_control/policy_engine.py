"""Pure functions for evaluating permissions and role assignability rules."""

from __future__ import annotations

from collections.abc import Iterable

from app.modules.access_control.exceptions import RoleAssignmentViolationError


def has_permission(effective_permissions: Iterable[str], permission_code: str) -> bool:
    """Check whether a granted permission set includes the requested permission code."""
    return permission_code in set(effective_permissions)


def is_role_assignable(
    actor_role_codes: Iterable[str],
    target_role_code: str,
    actor_permissions: Iterable[str] | None = None,
    target_is_custom: bool = False,
) -> bool:
    """Return True if the caller has authority to assign the target role, False otherwise."""
    try:
        check_role_assignability(
            actor_role_codes,
            target_role_code,
            actor_permissions,
            target_is_custom=target_is_custom,
        )
        return True
    except RoleAssignmentViolationError:
        return False


def check_role_assignability(
    actor_role_codes: Iterable[str],
    target_role_code: str,
    actor_permissions: Iterable[str] | None = None,
    target_is_custom: bool = False,
) -> None:
    """Enforce role assignment boundaries.

    Rules:
    - Custom roles: Only ADMIN role holders holding ``rbac.roles.manage`` may assign custom roles.
    - System roles:
      - ADMIN role holders may assign any built-in role, provided they hold ``rbac.roles.manage``
        when assigning the ``ADMIN`` role itself.
      - MANAGER role holders may assign only ``SUPERVISOR`` and ``TECHNICIAN``
        roles (and must hold ``users.assign_roles``).
      - Other roles (SUPERVISOR, TECHNICIAN) may not assign any roles.
    """
    roles = set(actor_role_codes)
    perms = set(actor_permissions or [])

    if target_is_custom:
        if "ADMIN" in roles:
            if actor_permissions is not None and "rbac.roles.manage" not in perms:
                raise RoleAssignmentViolationError(
                    "Assigning custom roles requires the 'rbac.roles.manage' permission."
                )
            return
        raise RoleAssignmentViolationError(
            "Only Administrators with 'rbac.roles.manage' may assign custom roles."
        )

    if "ADMIN" in roles:
        if target_role_code == "ADMIN":
            if actor_permissions is not None and "rbac.roles.manage" not in perms:
                raise RoleAssignmentViolationError(
                    "Assigning the Admin role requires the 'rbac.roles.manage' permission."
                )
        return

    if "MANAGER" in roles:
        if actor_permissions is not None and "users.assign_roles" not in perms:
            raise RoleAssignmentViolationError(
                "Assigning roles requires the 'users.assign_roles' permission."
            )
        if target_role_code not in {"SUPERVISOR", "TECHNICIAN"}:
            raise RoleAssignmentViolationError(
                f"Managers are not permitted to assign the '{target_role_code}' role. "
                "Only Supervisor and Technician roles may be assigned by a Manager."
            )
        return

    raise RoleAssignmentViolationError("Caller lacks authority to assign roles.")


def check_role_revocability(
    actor_role_codes: Iterable[str],
    target_role_code: str,
    actor_permissions: Iterable[str] | None = None,
    target_is_custom: bool = False,
) -> None:
    """Enforce role revocation boundaries.

    Rules:
    - Custom roles: Only ADMIN role holders holding ``rbac.roles.manage`` may revoke custom roles.
    - System roles:
      - ADMIN role holders may revoke any built-in role, provided they hold ``rbac.roles.manage``
        when revoking the ``ADMIN`` role itself.
      - MANAGER role holders may revoke only ``SUPERVISOR`` and ``TECHNICIAN``
        roles (and must hold ``users.assign_roles``).
      - Other roles (SUPERVISOR, TECHNICIAN) may not revoke any roles.
    """
    roles = set(actor_role_codes)
    perms = set(actor_permissions or [])

    if target_is_custom:
        if "ADMIN" in roles:
            if actor_permissions is not None and "rbac.roles.manage" not in perms:
                raise RoleAssignmentViolationError(
                    "Revoking custom roles requires the 'rbac.roles.manage' permission."
                )
            return
        raise RoleAssignmentViolationError(
            "Only Administrators with 'rbac.roles.manage' may revoke custom roles."
        )

    if "ADMIN" in roles:
        if target_role_code == "ADMIN":
            if actor_permissions is not None and "rbac.roles.manage" not in perms:
                raise RoleAssignmentViolationError(
                    "Revoking the Admin role requires the 'rbac.roles.manage' permission."
                )
        return

    if "MANAGER" in roles:
        if actor_permissions is not None and "users.assign_roles" not in perms:
            raise RoleAssignmentViolationError(
                "Revoking roles requires the 'users.assign_roles' permission."
            )
        if target_role_code not in {"SUPERVISOR", "TECHNICIAN"}:
            raise RoleAssignmentViolationError(
                f"Managers are not permitted to revoke the '{target_role_code}' role. "
                "Only Supervisor and Technician roles may be revoked by a Manager."
            )
        return

    raise RoleAssignmentViolationError("Caller lacks authority to revoke roles.")

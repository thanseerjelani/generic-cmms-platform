"""Exceptions specific to access control and RBAC."""

from __future__ import annotations

from app.core.exceptions import AuthorizationError, LastAdminProtectionError


class PermissionDeniedError(AuthorizationError):
    """Caller does not hold the required permission to perform this action."""

    error_code = "PERMISSION_DENIED"


class RoleAssignmentViolationError(AuthorizationError):
    """The caller is not permitted to assign or revoke the specified role."""

    error_code = "ROLE_ASSIGNMENT_NOT_PERMITTED"


__all__ = [
    "LastAdminProtectionError",
    "PermissionDeniedError",
    "RoleAssignmentViolationError",
]

"""Unit tests for the RBAC policy engine."""

from __future__ import annotations

import pytest

from app.modules.access_control.exceptions import RoleAssignmentViolationError
from app.modules.access_control.policy_engine import (
    check_role_assignability,
    check_role_revocability,
    has_permission,
    is_role_assignable,
)


class TestPolicyEngine:
    def test_has_permission(self) -> None:
        perms = {"work_orders.read", "work_orders.create", "assets.read"}
        assert has_permission(perms, "work_orders.read") is True
        assert has_permission(perms, "work_orders.create") is True
        assert has_permission(perms, "pm.schedules.manage") is False

    def test_admin_role_assignment(self) -> None:
        # Admin assigning standard roles
        check_role_assignability({"ADMIN"}, "SUPERVISOR")
        check_role_assignability({"ADMIN"}, "MANAGER")
        check_role_assignability({"ADMIN"}, "TECHNICIAN")

        # Admin assigning ADMIN role requires rbac.roles.manage
        check_role_assignability(
            {"ADMIN"},
            "ADMIN",
            actor_permissions={"rbac.roles.manage"},
        )

        with pytest.raises(
            RoleAssignmentViolationError, match=r"requires the 'rbac\.roles\.manage'"
        ):
            check_role_assignability(
                {"ADMIN"},
                "ADMIN",
                actor_permissions={"users.assign_roles"},
            )

    def test_manager_role_assignment_boundaries(self) -> None:
        manager_perms = {"users.assign_roles", "work_orders.read"}

        # Manager can assign Supervisor and Technician
        check_role_assignability({"MANAGER"}, "SUPERVISOR", actor_permissions=manager_perms)
        check_role_assignability(
            {"MANAGER"}, "TECHNICIAN", actor_permissions=manager_perms
        )

        # Manager cannot assign Admin or Manager
        with pytest.raises(
            RoleAssignmentViolationError, match="not permitted to assign the 'ADMIN' role"
        ):
            check_role_assignability({"MANAGER"}, "ADMIN", actor_permissions=manager_perms)

        with pytest.raises(
            RoleAssignmentViolationError, match="not permitted to assign the 'MANAGER' role"
        ):
            check_role_assignability({"MANAGER"}, "MANAGER", actor_permissions=manager_perms)

        # Manager cannot assign deprecated role code OPERATOR_TECHNICIAN
        with pytest.raises(
            RoleAssignmentViolationError, match="not permitted to assign the 'OPERATOR_TECHNICIAN' role"
        ):
            check_role_assignability({"MANAGER"}, "OPERATOR_TECHNICIAN", actor_permissions=manager_perms)

        # Manager without users.assign_roles cannot assign
        with pytest.raises(
            RoleAssignmentViolationError, match=r"requires the 'users\.assign_roles'"
        ):
            check_role_assignability(
                {"MANAGER"}, "SUPERVISOR", actor_permissions={"work_orders.read"}
            )

    def test_manager_role_revocation_boundaries(self) -> None:
        manager_perms = {"users.assign_roles", "work_orders.read"}

        # Manager can revoke Supervisor and Technician
        check_role_revocability({"MANAGER"}, "SUPERVISOR", actor_permissions=manager_perms)
        check_role_revocability({"MANAGER"}, "TECHNICIAN", actor_permissions=manager_perms)

        # Manager cannot revoke Admin or Manager
        with pytest.raises(
            RoleAssignmentViolationError, match="not permitted to revoke the 'ADMIN' role"
        ):
            check_role_revocability({"MANAGER"}, "ADMIN", actor_permissions=manager_perms)

        with pytest.raises(
            RoleAssignmentViolationError, match="not permitted to revoke the 'MANAGER' role"
        ):
            check_role_revocability({"MANAGER"}, "MANAGER", actor_permissions=manager_perms)

        # Manager cannot revoke deprecated role code OPERATOR_TECHNICIAN
        with pytest.raises(
            RoleAssignmentViolationError, match="not permitted to revoke the 'OPERATOR_TECHNICIAN' role"
        ):
            check_role_revocability({"MANAGER"}, "OPERATOR_TECHNICIAN", actor_permissions=manager_perms)

        # Manager without users.assign_roles cannot revoke
        with pytest.raises(
            RoleAssignmentViolationError, match=r"requires the 'users\.assign_roles'"
        ):
            check_role_revocability(
                {"MANAGER"}, "SUPERVISOR", actor_permissions={"work_orders.read"}
            )

    def test_admin_role_revocation(self) -> None:
        # Admin revoking standard roles
        check_role_revocability({"ADMIN"}, "SUPERVISOR")
        check_role_revocability({"ADMIN"}, "MANAGER")
        check_role_revocability({"ADMIN"}, "TECHNICIAN")

        # Admin revoking ADMIN requires rbac.roles.manage
        check_role_revocability({"ADMIN"}, "ADMIN", actor_permissions={"rbac.roles.manage"})
        with pytest.raises(
            RoleAssignmentViolationError, match=r"requires the 'rbac\.roles\.manage'"
        ):
            check_role_revocability({"ADMIN"}, "ADMIN", actor_permissions={"users.assign_roles"})

    def test_unauthorized_role_assignment(self) -> None:
        with pytest.raises(RoleAssignmentViolationError, match="Caller lacks authority"):
            check_role_assignability({"SUPERVISOR"}, "TECHNICIAN")

        with pytest.raises(RoleAssignmentViolationError, match="Caller lacks authority"):
            check_role_assignability({"TECHNICIAN"}, "TECHNICIAN")

    def test_unauthorized_role_revocation(self) -> None:
        with pytest.raises(RoleAssignmentViolationError, match="Caller lacks authority"):
            check_role_revocability({"SUPERVISOR"}, "TECHNICIAN")

        with pytest.raises(RoleAssignmentViolationError, match="Caller lacks authority"):
            check_role_revocability({"TECHNICIAN"}, "TECHNICIAN")

    def test_is_role_assignable(self) -> None:
        # Admin with rbac.roles.manage can assign all roles
        admin_perms = {"rbac.roles.manage", "users.assign_roles"}
        assert is_role_assignable({"ADMIN"}, "ADMIN", actor_permissions=admin_perms) is True
        assert is_role_assignable({"ADMIN"}, "MANAGER", actor_permissions=admin_perms) is True
        assert is_role_assignable({"ADMIN"}, "SUPERVISOR", actor_permissions=admin_perms) is True
        assert is_role_assignable({"ADMIN"}, "TECHNICIAN", actor_permissions=admin_perms) is True

        # Manager with users.assign_roles can assign Supervisor and Technician, NOT Admin or Manager
        mgr_perms = {"users.assign_roles"}
        assert is_role_assignable({"MANAGER"}, "SUPERVISOR", actor_permissions=mgr_perms) is True
        assert is_role_assignable({"MANAGER"}, "TECHNICIAN", actor_permissions=mgr_perms) is True
        assert is_role_assignable({"MANAGER"}, "ADMIN", actor_permissions=mgr_perms) is False
        assert is_role_assignable({"MANAGER"}, "MANAGER", actor_permissions=mgr_perms) is False
        assert is_role_assignable({"MANAGER"}, "OPERATOR_TECHNICIAN", actor_permissions=mgr_perms) is False

        # Manager without users.assign_roles cannot assign any role
        assert is_role_assignable({"MANAGER"}, "SUPERVISOR", actor_permissions=set()) is False

        # Technician or Supervisor cannot assign any role
        assert is_role_assignable({"TECHNICIAN"}, "TECHNICIAN") is False
        assert is_role_assignable({"SUPERVISOR"}, "TECHNICIAN") is False

    def test_custom_role_policy_boundaries(self) -> None:
        admin_perms = {"rbac.roles.manage", "users.assign_roles"}
        mgr_perms = {"users.assign_roles", "work_orders.read"}

        # Admin with rbac.roles.manage can assign and revoke custom roles
        check_role_assignability({"ADMIN"}, "CUSTOM_ROLE", actor_permissions=admin_perms, target_is_custom=True)
        check_role_revocability({"ADMIN"}, "CUSTOM_ROLE", actor_permissions=admin_perms, target_is_custom=True)
        assert is_role_assignable({"ADMIN"}, "CUSTOM_ROLE", actor_permissions=admin_perms, target_is_custom=True) is True

        # Admin without rbac.roles.manage cannot assign or revoke custom roles
        with pytest.raises(RoleAssignmentViolationError, match="requires the 'rbac.roles.manage'"):
            check_role_assignability({"ADMIN"}, "CUSTOM_ROLE", actor_permissions={"users.assign_roles"}, target_is_custom=True)
        with pytest.raises(RoleAssignmentViolationError, match="requires the 'rbac.roles.manage'"):
            check_role_revocability({"ADMIN"}, "CUSTOM_ROLE", actor_permissions={"users.assign_roles"}, target_is_custom=True)
        assert is_role_assignable({"ADMIN"}, "CUSTOM_ROLE", actor_permissions={"users.assign_roles"}, target_is_custom=True) is False

        # Manager cannot assign or revoke custom roles
        with pytest.raises(RoleAssignmentViolationError, match="Only Administrators with 'rbac.roles.manage'"):
            check_role_assignability({"MANAGER"}, "CUSTOM_ROLE", actor_permissions=mgr_perms, target_is_custom=True)
        with pytest.raises(RoleAssignmentViolationError, match="Only Administrators with 'rbac.roles.manage'"):
            check_role_revocability({"MANAGER"}, "CUSTOM_ROLE", actor_permissions=mgr_perms, target_is_custom=True)
        assert is_role_assignable({"MANAGER"}, "CUSTOM_ROLE", actor_permissions=mgr_perms, target_is_custom=True) is False

        # Supervisor and Technician cannot assign or revoke custom roles
        with pytest.raises(RoleAssignmentViolationError, match="Only Administrators with 'rbac.roles.manage'"):
            check_role_assignability({"SUPERVISOR"}, "CUSTOM_ROLE", target_is_custom=True)
        with pytest.raises(RoleAssignmentViolationError, match="Only Administrators with 'rbac.roles.manage'"):
            check_role_revocability({"TECHNICIAN"}, "CUSTOM_ROLE", target_is_custom=True)
        assert is_role_assignable({"SUPERVISOR"}, "CUSTOM_ROLE", target_is_custom=True) is False


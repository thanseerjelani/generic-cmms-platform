"""FastAPI HTTP router for User Management, Invitations, and Role Assignments."""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, status, UploadFile

from app.core.exceptions import NotFoundError, ValidationError
from app.database.session import DbSession
from app.modules.access_control.dependencies import require_active_user, require_permission
from app.modules.identity.models import User
from app.modules.locations.schemas.scope_admin import (
    UserLocationScopesOut,
    UserLocationScopesReplaceRequest,
)
from app.modules.locations.services.scope_admin_service import LocationScopeAdminService
from app.modules.teams.schemas import TeamOut
from app.modules.teams.service import TeamService
from app.modules.users.schemas import (
    EmailChangeInitiateRequest,
    EmailChangeVerificationOut,
    EmailChangeVerifyRequest,
    InvitationAcceptRequest,
    InvitationOut,
    MyProfileOut,
    MyProfileUpdateRequest,
    UserDetailOut,
    UserEffectivePermissionsOut,
    UserInviteRequest,
    UserListResponse,
    UserRoleAssignRequest,
    UserStatusUpdateRequest,
    UserUpdateRequest,
)
from app.modules.users.service import UserService
from app.modules.users.services.user_import_service import UserImportService

router = APIRouter(tags=["users"])


# ── Public Invitation Acceptance ─────────────────────────────────────────────


@router.post(
    "/invitations/accept",
    status_code=status.HTTP_200_OK,
    summary="Accept invitation and activate account",
    description=(
        "Consume a one-time invitation token to activate user account and set local password."
    ),
)
async def accept_invitation(
    payload: InvitationAcceptRequest,
    db: DbSession,
) -> dict[str, str]:
    """Public onboarding endpoint to activate an account using an invitation token."""
    service = UserService(db)
    res = await service.accept_invitation(payload)
    await db.commit()
    return res


# ── User Invitations ─────────────────────────────────────────────────────────


@router.post(
    "/users/invitations",
    response_model=InvitationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Invite a new user",
    description="Provision a new user account with assigned role(s) and issue an invitation token.",
)
async def invite_user(
    payload: UserInviteRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.invite"))],
) -> InvitationOut:
    """Create a user with status INVITED and generate a secure invitation token."""
    service = UserService(db)
    invitation = await service.invite_user(current_user, payload)
    await db.commit()
    return invitation


@router.get(
    "/users/invitations",
    response_model=list[InvitationOut],
    summary="List organization invitations",
    description="List all pending or recent user invitations within the organization.",
)
async def list_invitations(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.read"))],
    status_filter: str | None = Query(None, alias="status"),
) -> list[InvitationOut]:
    """List invitations for the current organization."""
    service = UserService(db)
    return await service.list_invitations(current_user, status=status_filter)


@router.post(
    "/users/invitations/{invitation_id}/resend",
    response_model=InvitationOut,
    summary="Resend invitation",
    description="Invalidate previous invitation token and issue a fresh one.",
)
async def resend_invitation(
    invitation_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.invite"))],
) -> InvitationOut:
    """Reissue an invitation token for a user."""
    service = UserService(db)
    new_invitation = await service.resend_invitation(current_user, invitation_id)
    await db.commit()
    return new_invitation


@router.post(
    "/users/invitations/{invitation_id}/revoke",
    summary="Revoke invitation",
    description="Revoke a pending user invitation.",
)
async def revoke_invitation(
    invitation_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.invite"))],
) -> dict[str, str]:
    """Revoke a pending invitation."""
    service = UserService(db)
    res = await service.revoke_invitation(current_user, invitation_id)
    await db.commit()
    return res


# ── Bulk User Import ─────────────────────────────────────────────────────────


@router.post(
    "/users/bulk-upload",
    summary="Bulk upload users",
    description="Upload CSV or XLSX file to bulk import users.",
)
async def bulk_upload_users(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.invite"))],
    file: UploadFile = File(..., description="CSV or XLSX file to import"),
) -> dict[str, Any]:
    """Bulk import users from CSV or XLSX file."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("User is not associated with an organization.")
    
    import_service = UserImportService(db)
    content = await file.read()
    result = await import_service.validate_and_import(
        organization_id=org_id,
        user_id=current_user.id,
        raw_bytes=content,
        filename=file.filename or "upload.csv",
    )
    
    # Create users using the validated data
    user_service = UserService(db)
    for user_data in result["validated_users"]:
        try:
            invite_payload = UserInviteRequest(**user_data)
            await user_service.invite_user(current_user, invite_payload)
        except Exception as e:
            result["failed_count"] += 1
            result["created_count"] -= 1
            if result["errors"] is None:
                result["errors"] = []
            result["errors"].append({
                "email": user_data["email"],
                "errors": [str(e)],
            })
    
    await db.commit()
    
    return {
        "message": result["message"],
        "created_count": result["created_count"],
        "failed_count": result["failed_count"],
        "errors": result["errors"],
    }


# ── Authenticated Self-Profile Endpoints ─────────────────────────────────────


@router.get(
    "/users/me/profile",
    response_model=MyProfileOut,
    summary="Get current user self-profile",
    description="Retrieve personal profile, organization info, department, teams, and assigned roles for the authenticated caller.",
)
async def get_my_profile(
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> MyProfileOut:
    """Fetch self-profile for the authenticated user without administrative permission gates."""
    service = UserService(db)
    return await service.get_my_profile(current_user)


@router.patch(
    "/users/me/profile",
    response_model=MyProfileOut,
    summary="Update current user preferred display name",
    description="Self-service update allowing any active authenticated user to update their preferred display name.",
)
async def update_my_profile(
    payload: MyProfileUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> MyProfileOut:
    """Update caller's preferred display name without modifying official/legal name or IDs."""
    service = UserService(db)
    updated = await service.update_my_profile(current_user, payload)
    await db.commit()
    return updated


@router.get(
    "/users/me/effective-permissions",
    response_model=UserEffectivePermissionsOut,
    summary="Get current user effective permissions with provenance",
    description="Compute authoritative effective permissions and granting role provenance for the authenticated caller.",
)
async def get_my_effective_permissions(
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> UserEffectivePermissionsOut:
    """Compute authoritative effective permissions and source roles for the authenticated caller."""
    service = UserService(db)
    return await service.get_user_effective_permissions_with_provenance(
        current_user, current_user.id
    )


# ── User Directory & Profiles ────────────────────────────────────────────────


@router.get(
    "/users",
    response_model=UserListResponse,
    summary="List users",
    description="Query users with filtering by department, status, role, and name/code search.",
)
async def list_users(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.read"))],
    department_id: UUID | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    role_code: str | None = Query(None),
    search: str | None = Query(None),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> UserListResponse:
    """List users for the caller's organization."""
    service = UserService(db)
    return await service.list_users(
        actor=current_user,
        department_id=department_id,
        status=status_filter,
        role_code=role_code,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/users/email-change/verify",
    status_code=status.HTTP_200_OK,
    summary="Verify email change token",
    description="Public endpoint to verify an email change token and activate the new email address.",
)
async def verify_email_change(
    payload: EmailChangeVerifyRequest,
    db: DbSession,
) -> dict[str, str]:
    """Consume a single-use verification token to activate a proposed email address."""
    service = UserService(db)
    res = await service.verify_email_change(payload)
    await db.commit()
    return res


@router.get(
    "/users/{user_identifier}",
    response_model=UserDetailOut,
    summary="Get user details",
    description="Retrieve user profile and assigned roles by UUID or user_code.",
)
async def get_user(
    user_identifier: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.read"))],
) -> UserDetailOut:
    """Fetch details of a single user."""
    service = UserService(db)
    return await service.get_user_detail(current_user, user_identifier)


@router.get(
    "/users/{user_identifier}/effective-permissions",
    response_model=UserEffectivePermissionsOut,
    summary="Get user effective permissions with provenance",
    description="Compute authoritative effective permissions and the active roles that grant each one.",
)
async def get_user_effective_permissions(
    user_identifier: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.read"))],
) -> UserEffectivePermissionsOut:
    """Fetch effective permissions and their granting roles for transparent RBAC inspection."""
    service = UserService(db)
    return await service.get_user_effective_permissions_with_provenance(current_user, user_identifier)


@router.patch(
    "/users/{user_identifier}",
    response_model=UserDetailOut,
    summary="Update user profile",
    description="Update allowed user profile fields such as name, department, or phone number.",
)
async def update_user(
    user_identifier: str,
    payload: UserUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.manage_profiles"))],
) -> UserDetailOut:
    """Update user profile information by an authorized administrator."""
    service = UserService(db)
    updated = await service.update_user(current_user, user_identifier, payload)
    await db.commit()
    return updated


@router.post(
    "/users/{user_identifier}/email-change",
    response_model=EmailChangeVerificationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Initiate verified email change",
    description="Generate a single-use verification token to change user login email address.",
)
async def initiate_email_change(
    user_identifier: str,
    payload: EmailChangeInitiateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.manage_profiles"))],
) -> EmailChangeVerificationOut:
    """Initiate verified email change workflow."""
    service = UserService(db)
    verification = await service.initiate_email_change(current_user, user_identifier, payload)
    await db.commit()
    return verification


@router.get(
    "/users/{user_identifier}/email-change/pending",
    response_model=EmailChangeVerificationOut | None,
    summary="Get pending email change",
    description="Retrieve pending email change details for an account.",
)
async def get_pending_email_change(
    user_identifier: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_active_user)],
) -> EmailChangeVerificationOut | None:
    """Retrieve pending email change for user."""
    service = UserService(db)
    # Check if caller is self or has users.manage_profiles
    if str(current_user.id) != user_identifier and current_user.user_code != user_identifier:
        perms = await service.ac_repo.get_effective_permissions(current_user.id)
        if "users.manage_profiles" not in perms:
            raise NotFoundError("User not found.")
    return await service.get_pending_email_change(current_user, user_identifier)


@router.post(
    "/users/{user_identifier}/email-change/resend",
    response_model=EmailChangeVerificationOut,
    summary="Resend email change verification",
    description="Invalidate previous email change verification token and issue a fresh one.",
)
async def resend_email_change(
    user_identifier: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.manage_profiles"))],
) -> EmailChangeVerificationOut:
    """Resend email change verification link."""
    service = UserService(db)
    verification = await service.resend_email_change(current_user, user_identifier)
    await db.commit()
    return verification


@router.delete(
    "/users/{user_identifier}/email-change",
    summary="Cancel pending email change",
    description="Cancel an active pending email change for an account.",
)
async def cancel_email_change(
    user_identifier: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.manage_profiles"))],
) -> dict[str, str]:
    """Cancel pending email change."""
    service = UserService(db)
    res = await service.cancel_email_change(current_user, user_identifier)
    await db.commit()
    return res


@router.patch(
    "/users/{user_identifier}/status",
    response_model=UserDetailOut,
    summary="Update user account status",
    description=(
        "Transition account status to ACTIVE, SUSPENDED, or DISABLED. "
        "Enforces last-Admin protection."
    ),
)
async def update_user_status(
    user_identifier: str,
    payload: UserStatusUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.deactivate"))],
) -> UserDetailOut:
    """Suspend, disable, or reactivate a user account."""
    service = UserService(db)
    updated = await service.update_user_status(current_user, user_identifier, payload)
    await db.commit()
    return updated


# ── Direct Role Management ───────────────────────────────────────────────────


@router.post(
    "/users/{user_identifier}/roles",
    response_model=UserDetailOut,
    summary="Assign role to user",
    description="Assign a role to an existing user with role-hierarchy boundary checks.",
)
async def assign_role(
    user_identifier: str,
    payload: UserRoleAssignRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.assign_roles"))],
) -> UserDetailOut:
    """Assign an active role to an existing user."""
    service = UserService(db)
    updated = await service.assign_role(current_user, user_identifier, payload.role_code)
    await db.commit()
    return updated


@router.delete(
    "/users/{user_identifier}/roles/{role_code}",
    response_model=UserDetailOut,
    summary="Revoke role from user",
    description="Revoke an assigned role from a user. Enforces last-Admin protection.",
)
async def revoke_role(
    user_identifier: str,
    role_code: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("users.assign_roles"))],
) -> UserDetailOut:
    """Revoke a role from a user."""
    service = UserService(db)
    updated = await service.revoke_role(current_user, user_identifier, role_code.strip().upper())
    await db.commit()
    return updated


@router.get(
    "/users/{user_identifier}/teams",
    response_model=list[TeamOut],
    summary="List teams for a user",
    description="Retrieve all operational teams that the specified user belongs to.",
)
async def list_user_teams(
    user_identifier: str,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.read"))],
) -> list[TeamOut]:
    """Fetch teams that the given user belongs to."""
    user_service = UserService(db)
    user = await user_service._resolve_user(current_user, user_identifier)
    team_service = TeamService(db)
    return await team_service.list_teams(actor=current_user, user_id=user.id)


# ── Location Scope Administration ────────────────────────────────────────────


@router.get(
    "/users/{user_id}/location-scopes",
    response_model=UserLocationScopesOut,
    summary="Get user location scopes",
    description="Inspect user location access scope configuration and assigned roots.",
)
async def get_user_location_scopes(
    user_id: UUID,
    db: DbSession,
    current_user: Annotated[
        User, Depends(require_permission("locations.manage_scopes"))
    ],
) -> UserLocationScopesOut:
    """Retrieve location access scope configuration for a user."""
    service = LocationScopeAdminService(db)
    return await service.get_user_scopes(user_id, current_user)


@router.put(
    "/users/{user_id}/location-scopes",
    response_model=UserLocationScopesOut,
    summary="Replace user location scopes",
    description="Atomically replace user location access scope configuration.",
)
async def replace_user_location_scopes(
    user_id: UUID,
    payload: UserLocationScopesReplaceRequest,
    db: DbSession,
    current_user: Annotated[
        User, Depends(require_permission("locations.manage_scopes"))
    ],
) -> UserLocationScopesOut:
    """Atomically set, replace, or clear location access scopes for a user."""
    service = LocationScopeAdminService(db)
    result = await service.replace_user_scopes(user_id, payload, current_user)
    await db.commit()
    return result


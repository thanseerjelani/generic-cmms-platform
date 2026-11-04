"""API routes for Setup, Authentication, and Organization management."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.exceptions import ValidationError
from app.database.session import _get_db_session
from app.modules.access_control.dependencies import (
    require_active_user,
    require_permission,
    require_setup_token,
)
from app.modules.identity.models import InstallationSetup, User
from app.modules.identity.schemas import (
    AdminRegisterRequest,
    ChangePasswordRequest,
    LoginRequest,
    MeResponse,
    OrganizationOut,
    OrgSettingsOut,
    OrgSettingsUpdateRequest,
    OrgSetupRequest,
    OrgUpdateRequest,
    RefreshResponse,
    SetupResumeRequest,
    SetupStatusResponse,
    SetupTokenResponse,
    TokenResponse,
)
from app.modules.identity.service import IdentityService

router = APIRouter()

REFRESH_COOKIE_NAME = "refresh_token"
REFRESH_COOKIE_PATH = "/api/v1/auth"


def _set_refresh_cookie(
    response: Response,
    token: str,
    settings: Settings,
) -> None:
    max_age = settings.jwt_refresh_ttl_days * 86400
    is_secure = settings.app_env != "local"
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=is_secure,
        samesite="lax",
        path=REFRESH_COOKIE_PATH,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        samesite="lax",
    )


# ── Setup routes ──────────────────────────────────────────────────────────────


@router.get("/setup/status", response_model=SetupStatusResponse, tags=["Setup"])
async def get_setup_status(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SetupStatusResponse:
    """Return the current installation setup status."""
    service = IdentityService(session, settings)
    return await service.get_setup_status()


@router.post(
    "/setup/register-admin",
    response_model=SetupTokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Setup"],
)
async def register_admin(
    req: AdminRegisterRequest,
    request: Request,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SetupTokenResponse:
    """Register the initial Administrator during bootstrap."""
    service = IdentityService(session, settings)
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    return await service.register_admin(req, ip_address=ip, user_agent=ua)


@router.post("/setup/resume", response_model=SetupTokenResponse, tags=["Setup"])
async def resume_setup(
    req: SetupResumeRequest,
    request: Request,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SetupTokenResponse:
    """Authenticate the pending Administrator to receive a new setup-scoped token."""
    service = IdentityService(session, settings)
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    return await service.resume_setup(req, ip_address=ip, user_agent=ua)


@router.get("/setup/organization", response_model=SetupStatusResponse, tags=["Setup"])
async def get_setup_wizard_state(
    setup_context: Annotated[tuple[User, InstallationSetup], Depends(require_setup_token)],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SetupStatusResponse:
    """Verify setup token and return wizard state."""
    service = IdentityService(session, settings)
    return await service.get_setup_status()


@router.post(
    "/setup/organization",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Setup"],
)
async def finalize_organization_setup(
    req: OrgSetupRequest,
    setup_context: Annotated[tuple[User, InstallationSetup], Depends(require_setup_token)],
    request: Request,
    response: Response,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> TokenResponse:
    """Finalize organization setup and transition to COMPLETED."""
    initial_admin, setup = setup_context
    service = IdentityService(session, settings)
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")

    token_resp, refresh_token = await service.finalize_org_setup(
        req,
        initial_admin=initial_admin,
        setup=setup,
        ip_address=ip,
        user_agent=ua,
    )
    _set_refresh_cookie(response, refresh_token, settings)
    return token_resp


# ── Auth routes ───────────────────────────────────────────────────────────────


@router.post("/auth/login", response_model=TokenResponse, tags=["Authentication"])
async def login(
    req: LoginRequest,
    request: Request,
    response: Response,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> TokenResponse:
    """Authenticate with local email/password."""
    service = IdentityService(session, settings)
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")

    token_resp, refresh_token = await service.login(req, ip_address=ip, user_agent=ua)
    _set_refresh_cookie(response, refresh_token, settings)
    return token_resp


@router.post("/auth/refresh", response_model=RefreshResponse, tags=["Authentication"])
async def refresh_token(
    request: Request,
    response: Response,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    refresh_token: Annotated[str | None, Cookie()] = None,
) -> RefreshResponse:
    """Rotate refresh token and issue new access token."""
    service = IdentityService(session, settings)
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")

    refresh_resp, new_refresh_token = await service.refresh_tokens(
        refresh_token,
        ip_address=ip,
        user_agent=ua,
    )
    _set_refresh_cookie(response, new_refresh_token, settings)
    return refresh_resp


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT, tags=["Authentication"])
async def logout(
    current_user: Annotated[User, Depends(require_active_user)],
    response: Response,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    refresh_token: Annotated[str | None, Cookie()] = None,
) -> None:
    """Revoke session and clear refresh cookie."""
    service = IdentityService(session, settings)
    await service.logout(current_user, refresh_token)
    _clear_refresh_cookie(response)


@router.get("/auth/me", response_model=MeResponse, tags=["Authentication"])
async def get_current_user_profile(
    current_user: Annotated[User, Depends(require_active_user)],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MeResponse:
    """Return profile, roles, and effective permissions for authenticated user."""
    service = IdentityService(session, settings)
    return await service.get_me(current_user)


@router.post(
    "/auth/password/change",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Authentication"],
)
async def change_password(
    req: ChangePasswordRequest,
    current_user: Annotated[User, Depends(require_active_user)],
    request: Request,
    response: Response,
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Change current user's password and revoke all active sessions."""
    service = IdentityService(session, settings)
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    await service.change_password(current_user, req, ip_address=ip, user_agent=ua)
    _clear_refresh_cookie(response)


# ── Organization routes ───────────────────────────────────────────────────────


@router.get("/organization", response_model=OrganizationOut, tags=["Organization"])
async def get_organization_profile(
    current_user: Annotated[User, Depends(require_permission("organization.profile.read"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> OrganizationOut:
    """Get organization profile."""
    if current_user.organization_id is None:
        raise ValidationError("User has no associated organization.")
    service = IdentityService(session, settings)
    return await service.get_organization(current_user.organization_id)


@router.patch("/organization", response_model=OrganizationOut, tags=["Organization"])
async def update_organization_profile(
    req: OrgUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("organization.profile.manage"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> OrganizationOut:
    """Update organization profile allow-listed fields."""
    if current_user.organization_id is None:
        raise ValidationError("User has no associated organization.")
    service = IdentityService(session, settings)
    return await service.update_organization(current_user.organization_id, req, current_user)


@router.get(
    "/organization/settings",
    response_model=OrgSettingsOut,
    tags=["Organization Settings"],
)
async def get_organization_settings(
    current_user: Annotated[User, Depends(require_permission("organization.settings.manage"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> OrgSettingsOut:
    """Get organization operational settings."""
    if current_user.organization_id is None:
        raise ValidationError("User has no associated organization.")
    service = IdentityService(session, settings)
    return await service.get_organization_settings(current_user.organization_id)


@router.patch(
    "/organization/settings",
    response_model=OrgSettingsOut,
    tags=["Organization Settings"],
)
async def update_organization_settings(
    req: OrgSettingsUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("organization.settings.manage"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> OrgSettingsOut:
    """Update organization operational settings allow-listed fields."""
    if current_user.organization_id is None:
        raise ValidationError("User has no associated organization.")
    service = IdentityService(session, settings)
    return await service.update_organization_settings(
        current_user.organization_id,
        req,
        current_user,
    )

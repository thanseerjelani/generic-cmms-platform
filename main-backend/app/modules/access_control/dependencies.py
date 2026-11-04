"""FastAPI dependencies for authentication, setup tokens, and permission enforcement."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError
from app.core.security import decode_access_token, decode_setup_token
from app.core.security_schemes import access_token_bearer, setup_token_bearer
from app.database.session import _get_db_session
from app.modules.access_control.exceptions import PermissionDeniedError
from app.modules.access_control.repository import AccessControlRepository
from app.modules.identity.models import InstallationSetup, User


async def get_current_user(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(access_token_bearer)],
) -> User:
    """Validate Bearer access token and return the active User entity.

    The ``access_token_bearer`` HTTPBearer dependency handles the
    ``WWW-Authenticate: Bearer`` challenge and registers the ``AccessToken``
    security scheme in the OpenAPI spec so Swagger UI shows the shared
    Authorize dialog.  The caller only needs to paste the raw JWT — Swagger
    prepends ``Bearer `` automatically.
    """
    token = credentials.credentials
    payload = decode_access_token(token, settings)

    user_id_str = payload.get("sub")
    if not user_id_str:
        raise AuthenticationError("Malformed token payload.")

    try:
        user_id = UUID(user_id_str)
    except ValueError as exc:
        raise AuthenticationError("Invalid user ID in token.") from exc

    stmt = select(User).where(User.id == user_id)
    res = await session.execute(stmt)
    user = res.scalar_one_or_none()

    if user is None:
        raise AuthenticationError("User not found.")

    if user.status != "ACTIVE":
        raise AuthenticationError("User account is not active.")

    return user


async def require_active_user(user: Annotated[User, Depends(get_current_user)]) -> User:
    """Ensure the authenticated caller is an ACTIVE user."""
    return user


async def require_setup_token(
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(setup_token_bearer)],
) -> tuple[User, InstallationSetup]:
    """Validate a setup-scoped token and ensure installation state is ADMIN_CREATED.

    The ``setup_token_bearer`` HTTPBearer dependency registers the ``SetupToken``
    security scheme in the OpenAPI spec — kept strictly separate from the normal
    ``AccessToken`` scheme to prevent scope confusion.
    """
    token = credentials.credentials
    payload = decode_setup_token(token, settings)

    user_id_str = payload.get("sub")
    if not user_id_str:
        raise AuthenticationError("Malformed setup token payload.")

    try:
        user_id = UUID(user_id_str)
    except ValueError as exc:
        raise AuthenticationError("Invalid user ID in token.") from exc

    # Check setup state is ADMIN_CREATED
    stmt_setup = select(InstallationSetup).where(InstallationSetup.singleton.is_(True))
    res_setup = await session.execute(stmt_setup)
    setup = res_setup.scalar_one_or_none()

    if setup is None or setup.state != "ADMIN_CREATED":
        raise AuthenticationError("Setup is not currently in organization configuration state.")

    # Check user is SETUP_PENDING initial admin
    stmt_user = select(User).where(User.id == user_id)
    res_user = await session.execute(stmt_user)
    user = res_user.scalar_one_or_none()

    if user is None or user.status != "SETUP_PENDING":
        raise AuthenticationError("Invalid initial admin user for setup.")

    return user, setup


def require_permission(permission_code: str) -> Callable[..., Any]:
    """Dependency factory that checks whether the active user holds the specified permission."""

    async def _dependency(
        user: Annotated[User, Depends(require_active_user)],
        session: Annotated[AsyncSession, Depends(_get_db_session)],
    ) -> User:
        repo = AccessControlRepository(session)
        perms = await repo.get_effective_permissions(user.id)
        if permission_code not in perms:
            raise PermissionDeniedError(f"User lacks required permission: '{permission_code}'")
        return user

    return _dependency

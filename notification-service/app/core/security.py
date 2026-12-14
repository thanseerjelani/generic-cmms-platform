"""Authentication dependency for Notification Service HTTP endpoints.

Delegates authoritative token verification to ``main-backend``'s
``GET /api/v1/auth/me`` endpoint.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

import httpx
from fastapi import Depends, Header, HTTPException, status

from app.core.config import NotificationSettings, get_notification_settings


@dataclass(frozen=True)
class AuthenticatedNotificationUser:
    """Verified caller identity scoped to a single organization."""

    user_id: UUID
    organization_id: UUID


async def get_current_notification_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
    settings: NotificationSettings = Depends(get_notification_settings),
) -> AuthenticatedNotificationUser:
    """Validate incoming Bearer token via ``main-backend`` and return user + org IDs."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Bearer authorization header.",
        )

    base_url = settings.main_backend_internal_url.rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                f"{base_url}/api/v1/auth/me",
                headers={"Authorization": authorization},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Authentication service unavailable ({type(exc).__name__}).",
        ) from exc

    if resp.status_code == status.HTTP_401_UNAUTHORIZED:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )
    if resp.status_code != status.HTTP_200_OK:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unable to authorize caller.",
        )

    data = resp.json()
    user_obj = data.get("user") if isinstance(data.get("user"), dict) else data
    raw_user_id = user_obj.get("id")
    raw_org_id = user_obj.get("organization_id")
    if not raw_user_id or not raw_org_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organization-scoped user context required.",
        )

    return AuthenticatedNotificationUser(
        user_id=UUID(str(raw_user_id)),
        organization_id=UUID(str(raw_org_id)),
    )

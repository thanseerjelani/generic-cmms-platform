"""Internal service-to-service authentication dependency."""

from __future__ import annotations

import secrets

from fastapi import Header, HTTPException, status

from app.core.config import get_settings


async def verify_internal_service_key(
    x_internal_service_key: str | None = Header(default=None, alias="X-Internal-Service-Key"),
) -> None:
    """Verify that the X-Internal-Service-Key header matches the configured key."""
    settings = get_settings()
    configured_key = settings.internal_service_api_key
    if not configured_key and settings.app_env in {"local", "test"}:
        configured_key = "dev-internal-service-key-change-in-production"

    if not configured_key or not x_internal_service_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid internal service credentials.",
        )

    if not secrets.compare_digest(x_internal_service_key, configured_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid internal service credentials.",
        )

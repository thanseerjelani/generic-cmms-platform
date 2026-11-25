"""Structured logging utilities for Notification Service."""

from __future__ import annotations

import logging
import re
from typing import Any

logger = logging.getLogger("app.notification_service")

_EMAIL_PATTERN = re.compile(r"^([^@]{1,3})[^@]*(@.+)$")


def setup_logging(log_level: str = "INFO", service_name: str = "notification-service") -> None:
    """Configure structured logging format and log level for Notification Service."""
    numeric_level = getattr(logging, log_level.upper(), logging.INFO)
    logging.basicConfig(
        level=numeric_level,
        format=f"%(asctime)s [%(levelname)s] [{service_name}] %(name)s: %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%S%z",
        force=True,
    )


def mask_email(email: str) -> str:
    """Mask email address for audit and logging (e.g. j***@example.com)."""
    if not email or "@" not in email:
        return "***"
    match = _EMAIL_PATTERN.match(email)
    if match:
        return f"{match.group(1)}***{match.group(2)}"
    parts = email.split("@", 1)
    return f"{parts[0][:1]}***@{parts[1]}"


def sanitize_log_dict(data: dict[str, Any]) -> dict[str, Any]:
    """Return a sanitized shallow copy of a dict omitting sensitive fields."""
    sensitive_keys = {
        "password",
        "token",
        "raw_token",
        "encrypted_token",
        "secret",
        "token_hash",
        "authorization",
        "access_token",
        "refresh_token",
    }
    sanitized: dict[str, Any] = {}
    for key, value in data.items():
        if key.lower() in sensitive_keys:
            sanitized[key] = "[REDACTED]"
        elif key.lower() in {"email", "recipient_email", "recipient_destination"}:
            sanitized[key] = mask_email(str(value))
        else:
            sanitized[key] = value
    return sanitized

"""Service-level exception hierarchy and FastAPI error handlers for PM Scheduler.

Follows the same normalized JSON error response shape as ``main-backend``::

    {"error": "<ERROR_CODE>", "message": "<human-readable>", "detail": ...}
"""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import HTTPException, Request, status
from fastapi.responses import JSONResponse


class AppError(Exception):
    """Base application exception for PM Scheduler."""

    status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR
    error_code: str = "INTERNAL_ERROR"

    def __init__(self, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.message = message
        self.detail = detail


class NotFoundError(AppError):
    """Requested resource does not exist or is outside caller scope."""

    status_code = status.HTTP_404_NOT_FOUND
    error_code = "NOT_FOUND"


class ConflictError(AppError):
    """Operation conflicts with current resource state or uniqueness constraint."""

    status_code = status.HTTP_409_CONFLICT
    error_code = "CONFLICT"


class ValidationError(AppError):
    """Semantic business validation failure."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    error_code = "VALIDATION_ERROR"


class AuthenticationError(AppError):
    """Caller token is missing, invalid, expired, or belongs to an inactive user."""

    status_code = status.HTTP_401_UNAUTHORIZED
    error_code = "AUTHENTICATION_REQUIRED"


class AuthorizationError(AppError):
    """Caller is authenticated but lacks the required permission or scope."""

    status_code = status.HTTP_403_FORBIDDEN
    error_code = "FORBIDDEN"


class ServiceUnavailableError(AppError):
    """Required downstream dependency (Core backend or database) is unavailable."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    error_code = "SERVICE_UNAVAILABLE"


def _build_error_response(
    status_code: int,
    error_code: str,
    message: str,
    detail: Any = None,
) -> JSONResponse:
    body: dict[str, Any] = {"error": error_code, "message": message}
    if detail is not None:
        body["detail"] = detail
    return JSONResponse(status_code=status_code, content=body)


async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
    """Serialize domain ``AppError`` subclasses cleanly."""
    return _build_error_response(exc.status_code, exc.error_code, exc.message, exc.detail)


async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    """Normalize FastAPI HTTPException to the standard JSON error shape."""
    return _build_error_response(exc.status_code, "HTTP_ERROR", str(exc.detail))


async def unhandled_exception_handler(request: Request, _exc: Exception) -> JSONResponse:
    """Catch-all handler that logs safely without exposing internal errors."""
    logger = structlog.get_logger(__name__)
    logger.exception("Unhandled exception in pm-scheduler", path=str(request.url.path))
    return _build_error_response(
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        "INTERNAL_ERROR",
        "An unexpected error occurred.",
    )

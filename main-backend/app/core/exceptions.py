"""Service-level exception types and HTTP error response conventions.

All HTTP error responses produced by this service follow the shape::

    {"error": "<ERROR_CODE>", "message": "<human-readable>"}

Handlers are registered on the FastAPI app in ``app.main``.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException, Request, status
from fastapi.responses import JSONResponse

# ── Domain exception hierarchy ────────────────────────────────────────────────


class AppError(Exception):
    """Base for all CMMS application errors.

    Subclass and override ``status_code`` and ``error_code`` for specific
    domain errors. Use ``message`` for a human-readable description and
    ``detail`` for optional structured context (never include secrets).
    """

    status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR
    error_code: str = "INTERNAL_ERROR"

    def __init__(self, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.message = message
        self.detail = detail


class NotFoundError(AppError):
    """Resource does not exist or the caller is not permitted to see it."""

    status_code = status.HTTP_404_NOT_FOUND
    error_code = "NOT_FOUND"


class ConflictError(AppError):
    """Operation conflicts with current resource state (e.g. duplicate key)."""

    status_code = status.HTTP_409_CONFLICT
    error_code = "CONFLICT"


class ValidationError(AppError):
    """Semantic validation failure that FastAPI's request parsing did not catch."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    error_code = "VALIDATION_ERROR"


class AuthenticationError(AppError):
    """Caller is not authenticated or the credential is invalid/expired."""

    status_code = status.HTTP_401_UNAUTHORIZED
    error_code = "AUTHENTICATION_REQUIRED"


class AuthorizationError(AppError):
    """Caller is authenticated but lacks the required permission or scope."""

    status_code = status.HTTP_403_FORBIDDEN
    error_code = "FORBIDDEN"


class ServiceUnavailableError(AppError):
    """A required downstream dependency (e.g. database) is temporarily unavailable."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    error_code = "SERVICE_UNAVAILABLE"


# ── Milestone 1 Identity & RBAC domain exceptions ────────────────────────────


class SetupStateError(ConflictError):
    """The installation setup state does not permit the requested setup operation."""

    error_code = "SETUP_STATE_INVALID"


class BootstrapClosedError(ConflictError):
    """Bootstrap registration has already been initiated or completed."""

    error_code = "BOOTSTRAP_CLOSED"


class SetupTokenExpiredError(AuthenticationError):
    """The setup-scoped token has expired or is invalid."""

    error_code = "SETUP_TOKEN_EXPIRED"


class LastAdminProtectionError(ConflictError):
    """The operation would leave the organization without any active administrators."""

    error_code = "LAST_ADMIN_PROTECTION"


class AdminSelfProtectionError(ConflictError):
    """The administrator cannot perform self-suspension or self-revocation of the built-in ADMIN role."""

    error_code = "ADMIN_SELF_PROTECTION"


# ── Response helpers ──────────────────────────────────────────────────────────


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


# ── FastAPI exception handlers ────────────────────────────────────────────────


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    """Handle domain ``AppError`` subclasses."""
    return _build_error_response(exc.status_code, exc.error_code, exc.message, exc.detail)


async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    """Normalise FastAPI/Starlette ``HTTPException`` to the standard error shape."""
    return _build_error_response(exc.status_code, "HTTP_ERROR", str(exc.detail))


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch-all for unexpected exceptions; log without leaking internals."""
    import structlog

    logger = structlog.get_logger(__name__)
    logger.exception("Unhandled exception", path=str(request.url.path))
    return _build_error_response(
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        "INTERNAL_ERROR",
        "An unexpected error occurred.",
    )

"""Reusable FastAPI HTTPBearer security scheme instances.

Two distinct schemes are defined to maintain strict scope separation:

- ``access_token_bearer``  — validates normal access tokens (scope ``access``,
  15-minute TTL).  Used by all protected endpoints that require an authenticated
  active user.

- ``setup_token_bearer``   — validates setup-scoped tokens (scope ``setup:org``,
  30-minute TTL).  Used exclusively by the first-run organisation setup wizard.

Both schemes use FastAPI's built-in ``HTTPBearer``, which:
* Adds a named ``securitySchemes`` entry to the OpenAPI ``components`` block.
* Renders a shared **Authorize** button in Swagger UI where the user pastes
  only the raw JWT — Swagger prepends ``Bearer `` automatically on outgoing
  requests.
* Does NOT silently return ``None`` for missing/malformed credentials
  (``auto_error=True`` is the default and is intentionally kept).

Never import raw ``Header`` for Bearer extraction — use these scheme instances
as ``Depends`` / ``Security`` arguments instead.
"""

from __future__ import annotations

from fastapi.security import HTTPBearer

# Standard access-token scheme — shown in Swagger UI as "AccessToken"
access_token_bearer = HTTPBearer(
    scheme_name="AccessToken",
    description=(
        "Paste the raw JWT access token returned by `/api/v1/auth/login` or "
        "`/api/v1/auth/refresh`.  Swagger UI will prepend `Bearer ` automatically."
    ),
    auto_error=True,
)

# Setup-scoped token scheme — shown in Swagger UI as "SetupToken"
setup_token_bearer = HTTPBearer(
    scheme_name="SetupToken",
    description=(
        "Paste the raw JWT setup token returned by `/api/v1/setup/register-admin` "
        "or `/api/v1/setup/resume`.  Used only during the initial organisation "
        "setup wizard.  Swagger UI will prepend `Bearer ` automatically."
    ),
    auto_error=True,
)

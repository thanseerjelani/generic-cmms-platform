"""Tests for OpenAPI security scheme generation.

Verifies that:
- The OpenAPI spec exposes ``AccessToken`` and ``SetupToken`` securitySchemes.
- Both schemes are ``http`` / ``bearer`` type.
- Protected endpoints reference the correct scheme.
- Public endpoints carry no security requirement.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.anyio
async def test_openapi_security_schemes_present(client: AsyncClient) -> None:
    """AccessToken and SetupToken securitySchemes must appear in the OpenAPI spec."""
    res = await client.get("/api/openapi.json")
    assert res.status_code == 200

    spec = res.json()
    schemes = spec.get("components", {}).get("securitySchemes", {})

    assert "AccessToken" in schemes, "AccessToken securityScheme missing from OpenAPI spec"
    assert "SetupToken" in schemes, "SetupToken securityScheme missing from OpenAPI spec"


@pytest.mark.anyio
async def test_access_token_scheme_is_http_bearer(client: AsyncClient) -> None:
    """AccessToken securityScheme must be type=http, scheme=bearer."""
    res = await client.get("/api/openapi.json")
    spec = res.json()
    access_scheme = spec["components"]["securitySchemes"]["AccessToken"]

    assert access_scheme["type"] == "http"
    assert access_scheme["scheme"] == "bearer"


@pytest.mark.anyio
async def test_setup_token_scheme_is_http_bearer(client: AsyncClient) -> None:
    """SetupToken securityScheme must be type=http, scheme=bearer."""
    res = await client.get("/api/openapi.json")
    spec = res.json()
    setup_scheme = spec["components"]["securitySchemes"]["SetupToken"]

    assert setup_scheme["type"] == "http"
    assert setup_scheme["scheme"] == "bearer"


@pytest.mark.anyio
async def test_protected_access_endpoints_reference_access_token_scheme(
    client: AsyncClient,
) -> None:
    """Endpoints that require an active user must reference the AccessToken scheme."""
    res = await client.get("/api/openapi.json")
    spec = res.json()
    paths = spec.get("paths", {})

    # Endpoints that should require AccessToken
    protected_routes = [
        ("/api/v1/auth/me", "get"),
        ("/api/v1/auth/logout", "post"),
        ("/api/v1/auth/password/change", "post"),
        ("/api/v1/organization", "get"),
        ("/api/v1/organization", "patch"),
        ("/api/v1/organization/settings", "get"),
        ("/api/v1/organization/settings", "patch"),
        ("/api/v1/roles", "get"),
        ("/api/v1/permissions", "get"),
    ]

    for path, method in protected_routes:
        operation = paths.get(path, {}).get(method, {})
        security = operation.get("security", [])
        scheme_names = {k for entry in security for k in entry}
        assert "AccessToken" in scheme_names, (
            f"{method.upper()} {path} is missing AccessToken security requirement"
        )


@pytest.mark.anyio
async def test_setup_wizard_endpoints_reference_setup_token_scheme(
    client: AsyncClient,
) -> None:
    """Setup wizard endpoints that require a setup token must reference the SetupToken scheme."""
    res = await client.get("/api/openapi.json")
    spec = res.json()
    paths = spec.get("paths", {})

    setup_protected_routes = [
        ("/api/v1/setup/organization", "get"),
        ("/api/v1/setup/organization", "post"),
    ]

    for path, method in setup_protected_routes:
        operation = paths.get(path, {}).get(method, {})
        security = operation.get("security", [])
        scheme_names = {k for entry in security for k in entry}
        assert "SetupToken" in scheme_names, (
            f"{method.upper()} {path} is missing SetupToken security requirement"
        )


@pytest.mark.anyio
async def test_public_endpoints_have_no_security_requirement(client: AsyncClient) -> None:
    """Fully public endpoints must not carry any security requirement."""
    res = await client.get("/api/openapi.json")
    spec = res.json()
    paths = spec.get("paths", {})

    public_routes = [
        ("/api/v1/setup/status", "get"),
        ("/api/v1/setup/register-admin", "post"),
        ("/api/v1/setup/resume", "post"),
        ("/api/v1/auth/login", "post"),
        ("/api/v1/auth/refresh", "post"),
        ("/health/live", "get"),
        ("/health/ready", "get"),
    ]

    for path, method in public_routes:
        operation = paths.get(path, {}).get(method, {})
        # Either no security key at all, or an explicit empty list [] — both mean public
        security = operation.get("security")
        assert security is None or security == [], (
            f"{method.upper()} {path} unexpectedly declares a security requirement: {security}"
        )

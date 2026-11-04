"""Cryptographic and token management utilities.

Provides Argon2id password hashing and verification, opaque token generation
and hashing (SHA-256), and HS256 JWT access and setup token handling.
Never logs raw passwords, token hashes, or tokens.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID

import argon2
import argon2.exceptions
import jwt

from app.core.exceptions import AuthenticationError, SetupTokenExpiredError

if TYPE_CHECKING:
    from app.core.config import Settings

_PASSWORD_HASHER = argon2.PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)


def hash_password(raw: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _PASSWORD_HASHER.hash(raw)


def verify_password(raw: str, hashed: str) -> bool:
    """Verify a plaintext password against an Argon2id hash."""
    try:
        return _PASSWORD_HASHER.verify(hashed, raw)
    except (argon2.exceptions.VerifyMismatchError, argon2.exceptions.InvalidHashError):
        return False


def needs_rehash(hashed: str) -> bool:
    """Check whether a stored password hash requires rehashing."""
    return _PASSWORD_HASHER.check_needs_rehash(hashed)


def generate_opaque_token() -> str:
    """Generate a cryptographically secure URL-safe opaque token (e.g. for refresh tokens)."""
    return secrets.token_urlsafe(32)


def hash_token(raw: str) -> str:
    """Compute hex-encoded SHA-256 hash of an opaque token for database storage."""
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def encode_access_token(user_id: UUID, settings: Settings) -> str:
    """Generate an HS256 JWT access token for an authenticated user."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.jwt_access_ttl_minutes)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "iss": settings.jwt_issuer,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "token_type": "access",
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    """Decode and validate an HS256 JWT access token."""
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=["HS256"],
            issuer=settings.jwt_issuer,
        )
        if payload.get("token_type") != "access":
            raise AuthenticationError("Invalid token type.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Access token has expired.") from exc
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid access token.") from exc


def encode_setup_token(user_id: UUID, settings: Settings) -> str:
    """Generate a short-lived HS256 JWT scoped exclusively to setup completion."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.setup_token_ttl_minutes)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "iss": settings.jwt_issuer,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "scope": "setup:org",
        "token_type": "setup",
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_setup_token(token: str, settings: Settings) -> dict[str, Any]:
    """Decode and validate a setup-scoped JWT token."""
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=["HS256"],
            issuer=settings.jwt_issuer,
        )
        if payload.get("scope") != "setup:org" or payload.get("token_type") != "setup":
            raise AuthenticationError("Invalid token scope.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise SetupTokenExpiredError("Setup token has expired.") from exc
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid setup token.") from exc

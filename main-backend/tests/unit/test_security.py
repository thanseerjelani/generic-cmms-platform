"""Unit tests for security utilities in app.core.security."""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.core.config import Settings
from app.core.exceptions import AuthenticationError, SetupTokenExpiredError
from app.core.security import (
    decode_access_token,
    decode_setup_token,
    encode_access_token,
    encode_setup_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    verify_password,
)


def _make_settings(**overrides: object) -> Settings:
    defaults: dict[str, object] = {
        "app_env": "local",
        "log_level": "WARNING",
        "postgres_host": "127.0.0.1",
        "postgres_port": 5432,
        "postgres_db": "cmms_test",
        "postgres_user": "cmms_test",
        "postgres_password": "test-password-not-real",
        "jwt_secret": "ci-test-jwt-secret-not-real-at-least-32-chars-long",
    }
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


class TestPasswordHashing:
    def test_hash_and_verify_success(self) -> None:
        raw = "correct horse battery staple"
        hashed = hash_password(raw)
        assert hashed.startswith("$argon2id$")
        assert verify_password(raw, hashed) is True

    def test_verify_failure(self) -> None:
        hashed = hash_password("Password123!")
        assert verify_password("WrongPassword123!", hashed) is False

    def test_verify_invalid_hash(self) -> None:
        assert verify_password("Password123!", "invalid_hash_string") is False


class TestOpaqueToken:
    def test_generate_opaque_token(self) -> None:
        t1 = generate_opaque_token()
        t2 = generate_opaque_token()
        assert len(t1) >= 32
        assert t1 != t2

    def test_hash_token_sha256(self) -> None:
        raw = "sample_opaque_token_string"
        h1 = hash_token(raw)
        h2 = hash_token(raw)
        assert len(h1) == 64
        assert h1 == h2
        assert hash_token("different") != h1


class TestJWTTokens:
    def test_access_token_lifecycle(self) -> None:
        settings = _make_settings(jwt_access_ttl_minutes=15)
        user_id = uuid4()
        token = encode_access_token(user_id, settings)
        payload = decode_access_token(token, settings)

        assert payload["sub"] == str(user_id)
        assert payload["iss"] == settings.jwt_issuer
        assert payload["token_type"] == "access"
        assert payload["exp"] > payload["iat"]

    def test_expired_access_token(self) -> None:
        # Create a setting that expired in the past or manipulate token
        settings = _make_settings(jwt_access_ttl_minutes=1)
        user_id = uuid4()
        # Mocking time by manipulating or encoding an expired token
        from datetime import datetime, timedelta, timezone

        import jwt as pyjwt

        expired_payload = {
            "sub": str(user_id),
            "iss": settings.jwt_issuer,
            "iat": int((datetime.now(timezone.utc) - timedelta(minutes=10)).timestamp()),
            "exp": int((datetime.now(timezone.utc) - timedelta(minutes=5)).timestamp()),
            "token_type": "access",
        }
        expired_token = pyjwt.encode(expired_payload, settings.jwt_secret, algorithm="HS256")

        with pytest.raises(AuthenticationError, match="expired"):
            decode_access_token(expired_token, settings)

    def test_invalid_signature_access_token(self) -> None:
        settings = _make_settings()
        user_id = uuid4()
        token = encode_access_token(user_id, settings)

        wrong_settings = _make_settings(jwt_secret="different-secret-key-at-least-32-chars")
        with pytest.raises(AuthenticationError, match="Invalid access token"):
            decode_access_token(token, wrong_settings)

    def test_setup_token_lifecycle(self) -> None:
        settings = _make_settings(setup_token_ttl_minutes=60)
        user_id = uuid4()
        token = encode_setup_token(user_id, settings)
        payload = decode_setup_token(token, settings)

        assert payload["sub"] == str(user_id)
        assert payload["scope"] == "setup:org"
        assert payload["token_type"] == "setup"

    def test_setup_token_scope_enforcement(self) -> None:
        settings = _make_settings()
        user_id = uuid4()
        # An access token must not be accepted as a setup token
        access_token = encode_access_token(user_id, settings)
        with pytest.raises(AuthenticationError, match="Invalid token scope"):
            decode_setup_token(access_token, settings)

    def test_expired_setup_token(self) -> None:
        settings = _make_settings()
        user_id = uuid4()
        from datetime import datetime, timedelta, timezone

        import jwt as pyjwt

        expired_payload = {
            "sub": str(user_id),
            "iss": settings.jwt_issuer,
            "iat": int((datetime.now(timezone.utc) - timedelta(minutes=70)).timestamp()),
            "exp": int((datetime.now(timezone.utc) - timedelta(minutes=10)).timestamp()),
            "scope": "setup:org",
            "token_type": "setup",
        }
        expired_token = pyjwt.encode(expired_payload, settings.jwt_secret, algorithm="HS256")

        with pytest.raises(SetupTokenExpiredError, match="expired"):
            decode_setup_token(expired_token, settings)

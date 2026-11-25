"""Unit tests for Notification Service configuration and logging utilities."""

from __future__ import annotations

import json
import os
from unittest.mock import patch

import pytest

from app.core.config import NotificationSettings
from app.core.logging import mask_email, sanitize_log_dict


def test_notification_settings_load_with_prefix() -> None:
    """Verify settings load from NOTIFICATION_ prefixed environment variables."""
    with patch.dict(
        os.environ,
        {
            "NOTIFICATION_APP_ENV": "staging",
            "NOTIFICATION_LOG_LEVEL": "DEBUG",
            "NOTIFICATION_POSTGRES_DB": "cmms_notifications_custom",
            "NOTIFICATION_POSTGRES_USER": "notif_user",
            "NOTIFICATION_POSTGRES_PASSWORD": "secret_password",
            "NOTIFICATION_POSTGRES_HOST": "db.internal",
            "NOTIFICATION_POSTGRES_PORT": "5433",
            "NOTIFICATION_DB_POOL_SIZE": "15",
        },
        clear=False,
    ):
        settings = NotificationSettings()
        assert settings.app_env == "staging"
        assert settings.log_level == "DEBUG"
        assert settings.postgres_db == "cmms_notifications_custom"
        assert settings.postgres_user == "notif_user"
        assert settings.postgres_host == "db.internal"
        assert settings.postgres_port == 5433
        assert settings.db_pool_size == 15
        assert "secret_password" not in settings.safe_db_repr()
        assert "secret_password" not in repr(settings)
        assert "db.internal:5433/cmms_notifications_custom" in settings.safe_db_repr()


def test_notification_settings_ignores_unprefixed_aliases() -> None:
    """Verify settings do not silently fall back to generic variables like POSTGRES_DB."""
    with patch.dict(
        os.environ,
        {
            # Generic variables belonging to other services
            "POSTGRES_DB": "other_service_db",
            "POSTGRES_HOST": "other_service_host",
        },
        clear=False,
    ):
        # Remove NOTIFICATION_ env vars to test isolation
        env_without_notif = {
            k: v for k, v in os.environ.items() if not k.startswith("NOTIFICATION_")
        }
        with patch.dict(os.environ, env_without_notif, clear=True):
            settings = NotificationSettings()
            # Must NOT adopt POSTGRES_DB="other_service_db"
            assert settings.postgres_db != "other_service_db"
            assert settings.postgres_host != "other_service_host"
            assert settings.postgres_db == "generic_cmms_v1"
            assert settings.postgres_host == "localhost"


def test_email_masking_utility() -> None:
    """Verify email masking hides identifying components."""
    assert mask_email("technician@example.com") == "tec***@example.com"
    assert mask_email("a@b.com") == "a***@b.com"
    assert mask_email("invalid-email") == "***"
    assert mask_email("") == "***"


def test_sanitize_log_dict() -> None:
    """Verify dict sanitizer strips passwords, tokens, and masks emails."""
    data = {
        "user_id": "123",
        "email": "admin@maintops.com",
        "password": "super-secret-password",
        "token": "raw-token-12345",
        "safe_field": "visible",
    }
    sanitized = sanitize_log_dict(data)
    assert sanitized["password"] == "[REDACTED]"
    assert sanitized["token"] == "[REDACTED]"
    assert sanitized["email"] == "adm***@maintops.com"
    assert sanitized["safe_field"] == "visible"


def test_app_public_url_validation() -> None:
    """Verify app_public_url must be absolute and requires HTTPS in production."""
    # Valid in local
    s = NotificationSettings(app_env="local", app_public_url="http://localhost:3000")
    assert s.app_public_url == "http://localhost:3000"

    # Relative URL rejected
    with pytest.raises(ValueError, match="app_public_url must be an absolute URL"):
        NotificationSettings(app_env="local", app_public_url="/relative/path")

    # Non-HTTPS rejected in production
    valid_key = "0" * 64
    with pytest.raises(
        ValueError, match="Production environment requires app_public_url to use HTTPS"
    ):
        NotificationSettings(
            app_env="production",
            app_public_url="http://insecure.cmms.com",
            invitation_handoff_key=valid_key,
            smtp_host="mailpit",
            smtp_port=1025,
        )


def test_invitation_handoff_key_validation() -> None:
    """Verify invitation_handoff_key requires 32 bytes and is required in production."""
    # Missing in production rejected
    with pytest.raises(ValueError, match="invitation_handoff_key is required in production"):
        NotificationSettings(
            app_env="production",
            app_public_url="https://secure.cmms.com",
            invitation_handoff_key=None,
            smtp_host="mailpit",
            smtp_port=1025,
        )

    from app.core.crypto import InvalidKeyError

    # Invalid length rejected
    with pytest.raises((ValueError, InvalidKeyError)):
        NotificationSettings(
            app_env="local",
            invitation_handoff_key="too-short-key",
        )


def test_invitation_handoff_keyring_validation() -> None:
    """Verify keyring parsing from JSON string and dict, and individual key validation."""
    valid_key_1 = "0" * 64
    valid_key_2 = "a" * 64

    # Dict representation
    s = NotificationSettings(
        app_env="local",
        invitation_handoff_keyring={"k1": valid_key_1, "k2": valid_key_2},
    )
    assert s.invitation_handoff_keyring["k1"] == valid_key_1
    assert s.invitation_handoff_keyring["k2"] == valid_key_2

    # JSON string representation
    json_str = json.dumps({"k1": valid_key_1, "k2": valid_key_2})
    s2 = NotificationSettings(
        app_env="local",
        invitation_handoff_keyring=json_str,
    )
    assert s2.invitation_handoff_keyring["k1"] == valid_key_1

    # Invalid key in keyring rejected
    with pytest.raises(ValueError, match="Invalid encryption key in keyring for kid 'k3'"):
        NotificationSettings(
            app_env="local",
            invitation_handoff_keyring={"k3": "invalid-length"},
        )


def test_dispatcher_allowed_templates_includes_business_and_smoke() -> None:
    """Verify dispatcher_allowed_templates includes all business and smoke templates."""
    from app.core.config import (
        BUSINESS_PERMITTED_TEMPLATES,
        SMOKE_PERMITTED_TEMPLATES,
    )

    s = NotificationSettings(app_env="local")
    for tmpl in BUSINESS_PERMITTED_TEMPLATES:
        assert tmpl in s.dispatcher_allowed_templates
    for tmpl in SMOKE_PERMITTED_TEMPLATES:
        assert tmpl in s.dispatcher_allowed_templates

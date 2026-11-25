"""Unit tests for Notification Service SMTP and Dispatcher configuration."""

from __future__ import annotations

import os
from unittest.mock import patch

import pytest
from pydantic import ValidationError

from app.core.config import NotificationSettings


def test_smtp_default_configuration() -> None:
    """Verify default SMTP settings match local development requirements."""
    with patch.dict(os.environ, {}, clear=True):
        settings = NotificationSettings()
        assert settings.smtp_host == "mailpit"
        assert settings.smtp_port == 1025
        assert settings.smtp_use_tls is False
        assert settings.smtp_starttls is False
        assert settings.smtp_from_email == "notifications@generic-cmms.local"
        assert settings.smtp_from_name == "MaintOps System"
        assert settings.dispatcher_enabled is False
        assert "TEST_SMOKE_PROBE" in settings.dispatcher_allowed_templates
        assert "USER_INVITATION" in settings.dispatcher_allowed_templates
        assert "ORGANIZATION_SETUP_COMPLETED" in settings.dispatcher_allowed_templates
        assert "USER_WELCOME" in settings.dispatcher_allowed_templates
        assert "mailpit:1025" in settings.safe_smtp_repr()


def test_smtp_local_guard_rejects_external_hosts() -> None:
    """Verify local app_env strictly rejects any non-mailpit or non-1025 configuration."""
    with pytest.raises(ValidationError) as exc_info:
        NotificationSettings(
            app_env="local",
            smtp_host="smtp.gmail.com",
            smtp_port=587,
        )
    assert "External SMTP hosts are strictly prohibited" in str(exc_info.value)

    with pytest.raises(ValidationError) as exc_info:
        NotificationSettings(
            app_env="local",
            smtp_host="mailpit",
            smtp_port=25,
        )
    assert "External SMTP hosts are strictly prohibited" in str(exc_info.value)


def test_smtp_staging_allows_configured_smtp() -> None:
    """Verify non-local environments allow custom SMTP hosts and ports."""
    settings = NotificationSettings(
        app_env="staging",
        smtp_host="smtp.sendgrid.net",
        smtp_port=587,
        smtp_starttls=True,
    )
    assert settings.smtp_host == "smtp.sendgrid.net"
    assert settings.smtp_port == 587
    assert settings.smtp_starttls is True


def test_smtp_tls_and_starttls_mutually_exclusive() -> None:
    """Verify enabling both SMTPS and STARTTLS raises ValidationError."""
    with pytest.raises(ValidationError) as exc_info:
        NotificationSettings(
            app_env="staging",
            smtp_host="smtp.example.com",
            smtp_port=465,
            smtp_use_tls=True,
            smtp_starttls=True,
        )
    assert "mutually exclusive" in str(exc_info.value)


def test_smtp_header_injection_in_sender_rejected() -> None:
    """Verify CRLF in sender email or name raises ValidationError."""
    with pytest.raises(ValidationError) as exc_info:
        NotificationSettings(
            app_env="staging",
            smtp_from_email="attacker@example.com\r\nBcc: evil@example.com",
        )
    assert "newline characters" in str(exc_info.value)

    with pytest.raises(ValidationError) as exc_info:
        NotificationSettings(
            app_env="staging",
            smtp_from_name="Evil System\nBcc: evil@example.com",
        )
    assert "newline characters" in str(exc_info.value)


def test_smtp_password_omitted_from_repr() -> None:
    """Verify SMTP credentials are never exposed in logs or repr."""
    settings = NotificationSettings(
        app_env="staging",
        smtp_host="smtp.example.com",
        smtp_port=587,
        smtp_username="my_user",
        smtp_password="super_secret_smtp_password",
    )
    assert "super_secret_smtp_password" not in repr(settings)
    assert "super_secret_smtp_password" not in settings.safe_smtp_repr()
    assert "authenticated" in settings.safe_smtp_repr()

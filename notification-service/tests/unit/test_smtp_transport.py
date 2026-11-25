"""Unit tests for AsyncSMTPTransport MIME construction, header safety, and mock dispatch."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import aiosmtplib
import pytest

from app.core.config import NotificationSettings
from app.transport.smtp import AsyncSMTPTransport


@pytest.fixture
def mock_settings() -> NotificationSettings:
    """Create test notification settings."""
    return NotificationSettings(
        app_env="test",
        smtp_host="mailpit",
        smtp_port=1025,
        smtp_from_email="notifications@generic-cmms.local",
        smtp_from_name="MaintOps System",
    )


def test_build_mime_message_structure(mock_settings: NotificationSettings) -> None:
    """Verify MIME message headers, alternatives, UTF-8, and Message-ID formatting."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()
    msg = transport.build_mime_message(
        job_id=job_id,
        to_email="technician@generic-cmms.local",
        subject="Maintenance Alert: Hydraulic Pump #4",
        plain_text="Hydraulic pressure threshold warning.",
        html_body="<p>Hydraulic pressure <strong>threshold warning</strong>.</p>",
    )

    assert msg["To"] == "technician@generic-cmms.local"
    assert "notifications@generic-cmms.local" in msg["From"]
    assert "MaintOps System" in msg["From"]
    assert msg["Subject"] == "Maintenance Alert: Hydraulic Pump #4"
    assert msg["Message-ID"] == f"<notification-job-{job_id}@generic-cmms.local>"
    assert msg.is_multipart()

    # Verify UTF-8 plain and HTML bodies
    parts = list(msg.iter_parts())
    assert len(parts) == 2
    assert parts[0].get_content_type() == "text/plain"
    assert "Hydraulic pressure threshold warning." in parts[0].get_content()
    assert parts[1].get_content_type() == "text/html"
    assert "<strong>threshold warning</strong>" in parts[1].get_content()


def test_build_mime_message_crlf_injection_prevention(
    mock_settings: NotificationSettings,
) -> None:
    """Verify header injection attempts via CR/LF in any field are strictly rejected."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    # Recipient CR/LF
    with pytest.raises(ValueError, match="Header injection"):
        transport.build_mime_message(
            job_id=job_id,
            to_email="test@example.com\r\nBcc: evil@example.com",
            subject="Valid Subject",
            plain_text="Body",
        )

    # Subject CR/LF
    with pytest.raises(ValueError, match="Header injection"):
        transport.build_mime_message(
            job_id=job_id,
            to_email="valid@example.com",
            subject="Alert\nBcc: evil@example.com",
            plain_text="Body",
        )

    # Custom Header CR/LF
    with pytest.raises(ValueError, match="Header injection"):
        transport.build_mime_message(
            job_id=job_id,
            to_email="valid@example.com",
            subject="Alert",
            plain_text="Body",
            custom_headers={"X-Priority": "High\r\nInjected: True"},
        )


def test_build_mime_message_invalid_recipient(mock_settings: NotificationSettings) -> None:
    """Verify invalid email syntax is caught and raises ValueError."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    with pytest.raises(ValueError, match="Invalid recipient email address"):
        transport.build_mime_message(
            job_id=job_id,
            to_email="invalid-not-an-email",
            subject="Alert",
            plain_text="Body",
        )


@pytest.mark.asyncio
async def test_send_notification_email_success(mock_settings: NotificationSettings) -> None:
    """Verify successful email delivery through mock SMTP client."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.return_value = ({}, "250 2.0.0 Ok: queued")

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="technician@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is True
    assert result.response_code == 250
    assert result.error_code is None
    assert result.message_id == f"<notification-job-{job_id}@generic-cmms.local>"
    assert result.duration_ms >= 0


@pytest.mark.asyncio
async def test_send_notification_email_recipient_rejected_permanent(
    mock_settings: NotificationSettings,
) -> None:
    """Verify 5xx recipient rejection maps to SMTP_PERMANENT_REJECTION."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    refusal = aiosmtplib.SMTPRecipientRefused(550, "User unknown", "bad@example.com")
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.return_value = ({"bad@example.com": refusal}, "Partial failure")

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="bad@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 550
    assert result.error_code == "SMTP_PERMANENT_REJECTION"


@pytest.mark.asyncio
async def test_send_notification_email_transient_failure(
    mock_settings: NotificationSettings,
) -> None:
    """Verify 4xx response exception maps to SMTP_TRANSIENT_FAILURE."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = aiosmtplib.SMTPResponseException(
        421, "Service not available"
    )

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 421
    assert result.error_code == "SMTP_TRANSIENT_FAILURE"


@pytest.mark.asyncio
async def test_send_notification_email_timeout(mock_settings: NotificationSettings) -> None:
    """Verify timeout maps to SMTP_TIMEOUT."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = asyncio.TimeoutError("Connection timed out")

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code is None
    assert result.error_code == "SMTP_TIMEOUT"


@pytest.mark.asyncio
async def test_send_notification_email_connection_failure(
    mock_settings: NotificationSettings,
) -> None:
    """Verify connection error maps to SMTP_CONNECTION_FAILED."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.side_effect = aiosmtplib.SMTPConnectError("Connection refused")

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.error_code == "SMTP_CONNECTION_FAILED"


@pytest.mark.asyncio
async def test_send_notification_email_header_injection_handled(
    mock_settings: NotificationSettings,
) -> None:
    """Verify CRLF validation failure returns structured result without raising exception."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    result = await transport.send_notification_email(
        job_id=job_id,
        to_email="tech@example.com\r\nBcc: evil@example.com",
        subject="Smoke Test",
        plain_text="Testing body.",
    )

    assert result.success is False
    assert result.error_code == "HEADER_INJECTION_DETECTED"


@pytest.mark.asyncio
async def test_send_notification_email_authentication_failure(
    mock_settings: NotificationSettings,
) -> None:
    """Verify SMTPAuthenticationError maps to SMTP_AUTH_FAILED."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = aiosmtplib.SMTPAuthenticationError(
        535, "Authentication credentials invalid"
    )

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 535
    assert result.error_code == "SMTP_AUTH_FAILED"


@pytest.mark.asyncio
async def test_send_notification_email_recipient_refused_permanent(
    mock_settings: NotificationSettings,
) -> None:
    """Verify SMTPRecipientRefused (5xx) maps to SMTP_PERMANENT_REJECTION."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = aiosmtplib.SMTPRecipientRefused(
        550, "User mailbox not found", "tech@example.com"
    )

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 550
    assert result.error_code == "SMTP_PERMANENT_REJECTION"


@pytest.mark.asyncio
async def test_send_notification_email_smtp_535_response_error(
    mock_settings: NotificationSettings,
) -> None:
    """Verify SMTPResponseException with code 535 maps to SMTP_AUTH_FAILED."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = aiosmtplib.SMTPResponseException(
        535, "5.7.8 Authentication credentials invalid"
    )

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 535
    assert result.error_code == "SMTP_AUTH_FAILED"


@pytest.mark.asyncio
async def test_send_notification_email_generic_500_server_error(
    mock_settings: NotificationSettings,
) -> None:
    """Verify generic SMTP 500 response maps to SMTP_SERVER_ERROR, not recipient failure."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = aiosmtplib.SMTPResponseException(
        500, "5.0.0 Command unrecognized / internal error"
    )

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 500
    assert result.error_code == "SMTP_SERVER_ERROR"


@pytest.mark.asyncio
async def test_send_notification_email_generic_550_server_error_without_recipient(
    mock_settings: NotificationSettings,
) -> None:
    """Verify generic SMTP 550 response without recipient context maps to SMTP_SERVER_ERROR."""
    transport = AsyncSMTPTransport(settings=mock_settings)
    job_id = uuid4()

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.send_message.side_effect = aiosmtplib.SMTPResponseException(
        550, "5.7.1 Relaying denied / policy violation"
    )

    with patch("aiosmtplib.SMTP", return_value=mock_client):
        result = await transport.send_notification_email(
            job_id=job_id,
            to_email="tech@example.com",
            subject="Smoke Test",
            plain_text="Testing plain body.",
        )

    assert result.success is False
    assert result.response_code == 550
    assert result.error_code == "SMTP_SERVER_ERROR"

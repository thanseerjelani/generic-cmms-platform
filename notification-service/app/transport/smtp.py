"""Asynchronous SMTP transport adapter using aiosmtplib.

Provides:
- Strict RFC 5322 MIME message construction with UTF-8 character encoding.
- Deterministic Message-ID generation: <notification-job-{job_id}@{domain}>.
  NOTE ON DELIVERY GUARANTEE:
  Delivery is strictly AT-LEAST-ONCE. Deterministic Message-ID enables consistent
  correlation and log tracing across Mail Transfer Agents (MTAs), but does NOT
  guarantee recipient deduplication or exactly-once delivery. If a dispatcher
  worker or host crashes after SMTP acceptance but before database outcome
  persistence commits, the job lease will expire and be recovered, resulting
  in redelivery on retry.
- Multi-part alternative email rendering (plain text and optional HTML).
- Header injection prevention (CR/LF rejection in headers).
- Recipient email address validation.
- Standardized error classification and timing telemetry:
  * Global authentication failures (SMTP_AUTH_FAILED)
  * Recipient-specific permanent rejections (SMTP_PERMANENT_REJECTION)
  * Transient connection/timeout errors (SMTP_TIMEOUT, SMTP_TRANSIENT_FAILURE)
- Zero sensitive data exposure in logs.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate
from uuid import UUID

import aiosmtplib
from email_validator import EmailNotValidError, validate_email

from app.core.config import NotificationSettings, get_notification_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SMTPTransportResult:
    """Structured result returned by the SMTP transport."""

    success: bool
    response_code: int | None
    error_code: str | None
    error_message: str | None
    message_id: str | None
    duration_ms: int


class AsyncSMTPTransport:
    """Asynchronous SMTP transport backed by aiosmtplib."""

    def __init__(self, settings: NotificationSettings | None = None) -> None:
        self.settings = settings or get_notification_settings()

    def build_mime_message(
        self,
        job_id: UUID,
        to_email: str,
        subject: str,
        plain_text: str,
        html_body: str | None = None,
        from_email: str | None = None,
        from_name: str | None = None,
        custom_headers: dict[str, str] | None = None,
    ) -> EmailMessage:
        """Construct a secure RFC 5322 EmailMessage.

        Raises:
            ValueError: If header injection is detected or recipient address is invalid.
        """
        sender_email = from_email or self.settings.smtp_from_email
        sender_name = from_name or self.settings.smtp_from_name

        # 1. Header injection guard (reject CR or LF)
        headers_to_check = [
            ("To", to_email),
            ("Subject", subject),
            ("From email", sender_email),
            ("From name", sender_name),
        ]
        if custom_headers:
            for k, v in custom_headers.items():
                headers_to_check.append((f"Header {k}", f"{k}: {v}"))

        for name, value in headers_to_check:
            if "\r" in value or "\n" in value:
                raise ValueError(
                    f"Header injection detected in '{name}': contains CR or LF character."
                )

        # 2. Recipient address validation (test_environment=True permits .test domains)
        try:
            valid_to = validate_email(
                to_email,
                check_deliverability=False,
                test_environment=True,
            )
            normalized_to = valid_to.normalized
        except EmailNotValidError as exc:
            # Allow .local and .internal domains in development/testing if structure is valid
            domain_part = to_email.split("@")[-1].lower() if "@" in to_email else ""
            if (
                domain_part.endswith(".local") or domain_part.endswith(".internal")
            ) and "special-use or reserved" in str(exc):
                if " " not in to_email and "@" in to_email and len(to_email.split("@")) == 2:
                    normalized_to = to_email.strip()
                else:
                    raise ValueError(
                        f"Invalid recipient email address '{to_email}': {exc}"
                    ) from exc
            else:
                raise ValueError(f"Invalid recipient email address '{to_email}': {exc}") from exc

        # 3. Deterministic Message-ID generation
        domain = sender_email.split("@")[1] if "@" in sender_email else "generic-cmms.local"
        message_id = f"<notification-job-{job_id}@{domain}>"

        # 4. Construct EmailMessage
        msg = EmailMessage()
        msg["Message-ID"] = message_id
        msg["Date"] = formatdate(localtime=False)
        msg["Subject"] = subject
        msg["To"] = normalized_to

        if sender_name:
            # Safe address construction
            sender_parts = sender_email.split("@", 1)
            username = sender_parts[0]
            domain_part = sender_parts[1] if len(sender_parts) > 1 else ""
            msg["From"] = str(
                Address(display_name=sender_name, username=username, domain=domain_part)
            )
        else:
            msg["From"] = sender_email

        if custom_headers:
            for k, v in custom_headers.items():
                msg[k] = v

        # Set plain-text body
        msg.set_content(plain_text, charset="utf-8")

        # Set optional HTML alternative
        if html_body:
            msg.add_alternative(html_body, subtype="html", charset="utf-8")

        return msg

    async def send_notification_email(
        self,
        job_id: UUID,
        to_email: str,
        subject: str,
        plain_text: str,
        html_body: str | None = None,
        custom_headers: dict[str, str] | None = None,
    ) -> SMTPTransportResult:
        """Send an email notification via the configured SMTP server.

        Catches all connection, protocol, and timeout errors and returns
        a structured SMTPTransportResult with zero sensitive data logged.
        """
        start_time = time.perf_counter()
        message_id: str | None = None

        # Build message and validate headers/recipient
        try:
            msg = self.build_mime_message(
                job_id=job_id,
                to_email=to_email,
                subject=subject,
                plain_text=plain_text,
                html_body=html_body,
                custom_headers=custom_headers,
            )
            message_id = msg.get("Message-ID")
        except ValueError as val_err:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            err_msg = str(val_err)
            err_code = (
                "HEADER_INJECTION_DETECTED"
                if "Header injection" in err_msg
                else "INVALID_RECIPIENT_ADDRESS"
            )
            logger.warning(
                "SMTP dispatch validation failed for job %s: %s (code=%s)",
                job_id,
                err_code,
                err_code,
            )
            return SMTPTransportResult(
                success=False,
                response_code=None,
                error_code=err_code,
                error_message=err_msg,
                message_id=message_id,
                duration_ms=duration_ms,
            )

        # Initialize aiosmtplib client
        client = aiosmtplib.SMTP(
            hostname=self.settings.smtp_host,
            port=self.settings.smtp_port,
            use_tls=self.settings.smtp_use_tls,
            start_tls=self.settings.smtp_starttls,
            timeout=self.settings.smtp_timeout_seconds,
        )

        try:
            async with client:
                if self.settings.smtp_username and self.settings.smtp_password:
                    await client.login(
                        self.settings.smtp_username,
                        self.settings.smtp_password,
                    )
                errors, _response_text = await client.send_message(msg)

                # Check if recipient was refused in partial delivery errors
                if errors and to_email in errors:
                    refusal = errors[to_email]
                    duration_ms = int((time.perf_counter() - start_time) * 1000)
                    resp_code = getattr(refusal, "code", None)
                    err_code = (
                        "SMTP_PERMANENT_REJECTION"
                        if resp_code and resp_code >= 500
                        else "SMTP_TRANSIENT_FAILURE"
                    )
                    return SMTPTransportResult(
                        success=False,
                        response_code=resp_code,
                        error_code=err_code,
                        error_message=str(refusal),
                        message_id=message_id,
                        duration_ms=duration_ms,
                    )

                duration_ms = int((time.perf_counter() - start_time) * 1000)
                # Successful delivery
                logger.info(
                    "SMTP message sent successfully for job %s (message_id=%s, duration=%dms)",
                    job_id,
                    message_id,
                    duration_ms,
                )
                return SMTPTransportResult(
                    success=True,
                    response_code=250,
                    error_code=None,
                    error_message=None,
                    message_id=message_id,
                    duration_ms=duration_ms,
                )

        except aiosmtplib.SMTPAuthenticationError as auth_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            logger.critical(
                "SMTP authentication failed for job %s: code=%s (duration=%dms)",
                job_id,
                auth_exc.code,
                duration_ms,
            )
            return SMTPTransportResult(
                success=False,
                response_code=auth_exc.code or 535,
                error_code="SMTP_AUTH_FAILED",
                error_message="SMTP authentication failed. Verify credentials.",
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except aiosmtplib.SMTPRecipientRefused as recip_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            code = recip_exc.code
            is_permanent = code >= 500 if code else True
            err_code = "SMTP_PERMANENT_REJECTION" if is_permanent else "SMTP_TRANSIENT_FAILURE"
            logger.warning(
                "SMTP recipient refused for job %s: code=%s (%s, duration=%dms)",
                job_id,
                code,
                err_code,
                duration_ms,
            )
            return SMTPTransportResult(
                success=False,
                response_code=code,
                error_code=err_code,
                error_message=str(recip_exc.message),
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except aiosmtplib.SMTPRecipientsRefused as recips_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            matching = [
                r for r in recips_exc.recipients if getattr(r, "recipient", None) == to_email
            ]
            recip_refusal = (
                matching[0]
                if matching
                else (recips_exc.recipients[0] if recips_exc.recipients else None)
            )
            refusal_code: int | None = (
                getattr(recip_refusal, "code", None) if recip_refusal else None
            )
            is_permanent = (refusal_code >= 500) if refusal_code is not None else True
            err_code = "SMTP_PERMANENT_REJECTION" if is_permanent else "SMTP_TRANSIENT_FAILURE"
            logger.warning(
                "SMTP recipients refused for job %s: code=%s (%s, duration=%dms)",
                job_id,
                refusal_code,
                err_code,
                duration_ms,
            )
            return SMTPTransportResult(
                success=False,
                response_code=refusal_code,
                error_code=err_code,
                error_message=str(recips_exc),
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except aiosmtplib.SMTPResponseException as resp_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            code = resp_exc.code
            if code in (534, 535, 538):
                err_code = "SMTP_AUTH_FAILED"
                logger.critical(
                    "SMTP authentication error code %d for job %s (duration=%dms)",
                    code,
                    job_id,
                    duration_ms,
                )
            elif code >= 500:
                # Server-level 5xx rejection (e.g. 500 internal error or generic 550 without
                # recipient context). Classified as global server failure, NOT recipient error.
                err_code = "SMTP_SERVER_ERROR"
                logger.warning(
                    "SMTP general server 5xx error for job %s: code=%s (%s, duration=%dms)",
                    job_id,
                    code,
                    err_code,
                    duration_ms,
                )
            else:
                err_code = "SMTP_TRANSIENT_FAILURE"
                logger.warning(
                    "SMTP transient response for job %s: code=%s (%s, duration=%dms)",
                    job_id,
                    code,
                    err_code,
                    duration_ms,
                )
            return SMTPTransportResult(
                success=False,
                response_code=code,
                error_code=err_code,
                error_message=str(resp_exc.message),
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except (aiosmtplib.SMTPTimeoutError, TimeoutError, asyncio.TimeoutError) as to_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            logger.warning(
                "SMTP timeout for job %s after %dms",
                job_id,
                duration_ms,
            )
            return SMTPTransportResult(
                success=False,
                response_code=None,
                error_code="SMTP_TIMEOUT",
                error_message=str(to_exc),
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except (
            OSError,
            aiosmtplib.SMTPConnectError,
            aiosmtplib.SMTPServerDisconnected,
            ConnectionError,
        ) as conn_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            logger.warning(
                "SMTP connection failure for job %s: %s (duration=%dms)",
                job_id,
                type(conn_exc).__name__,
                duration_ms,
            )
            return SMTPTransportResult(
                success=False,
                response_code=None,
                error_code="SMTP_CONNECTION_FAILED",
                error_message=str(conn_exc),
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except aiosmtplib.SMTPException as smtp_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            logger.warning(
                "SMTP protocol error for job %s: %s",
                job_id,
                type(smtp_exc).__name__,
            )
            return SMTPTransportResult(
                success=False,
                response_code=None,
                error_code="SMTP_PROTOCOL_ERROR",
                error_message=str(smtp_exc),
                message_id=message_id,
                duration_ms=duration_ms,
            )

        except Exception as unk_exc:
            duration_ms = int((time.perf_counter() - start_time) * 1000)
            logger.error(
                "Unexpected SMTP transport exception for job %s: %s",
                job_id,
                type(unk_exc).__name__,
            )
            return SMTPTransportResult(
                success=False,
                response_code=None,
                error_code="SMTP_UNKNOWN_ERROR",
                error_message=str(unk_exc),
                message_id=message_id,
                duration_ms=duration_ms,
            )

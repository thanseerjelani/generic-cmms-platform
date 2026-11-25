"""Transport abstractions for Notification Service."""

from __future__ import annotations

from app.transport.smtp import AsyncSMTPTransport, SMTPTransportResult

__all__ = ["AsyncSMTPTransport", "SMTPTransportResult"]

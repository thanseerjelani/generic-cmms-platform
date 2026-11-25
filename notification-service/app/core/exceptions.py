"""Domain exception types for Notification Service."""

from __future__ import annotations


class NotificationServiceError(Exception):
    """Base exception for all Notification Service failures."""


class DatabaseConnectionError(NotificationServiceError):
    """Raised when the database is unreachable or connection fails."""


class EventPayloadMismatchError(NotificationServiceError):
    """Raised when a re-delivered event ID contains a different payload fingerprint."""


class DuplicateJobError(NotificationServiceError):
    """Raised when a duplicate notification job is detected."""


class InvalidEventError(NotificationServiceError):
    """Raised when an incoming event fails schema or contract validation."""

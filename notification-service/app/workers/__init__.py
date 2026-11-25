"""Notification Service background workers."""

from __future__ import annotations

from app.workers.event_consumer import NotificationEventConsumer, run_consumer

__all__ = ["NotificationEventConsumer", "run_consumer"]

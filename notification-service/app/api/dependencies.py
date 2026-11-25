"""Shared FastAPI dependencies for Notification Service."""

from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import get_db_session

__all__ = ["AsyncGenerator", "AsyncSession", "get_db_session"]

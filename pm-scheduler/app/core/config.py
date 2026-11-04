"""Typed runtime configuration for the PM Scheduler service.

Mirrors the main-backend Settings pattern. Secrets are read from environment
variables and are never logged.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class PmSettings(BaseSettings):
    """Application settings for the PM Scheduler service."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ───────────────────────────────────────────────────────────
    app_env: Literal["local", "staging", "production"] = "local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # ── PostgreSQL — same server as main-backend; pm-scheduler owns the ``pm`` schema.
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_db: str = "cmms_core"
    postgres_user: str = "cmms_app"
    postgres_password: str = Field(repr=False)

    # ── Connection pool
    db_pool_size: int = Field(default=5, ge=1, le=50)
    db_max_overflow: int = Field(default=10, ge=0, le=50)
    db_pool_timeout: int = Field(default=30, ge=5)
    db_echo: bool = False

    @property
    def sync_database_url(self) -> str:
        """Synchronous Psycopg 3 DSN for Alembic. Never log this value."""
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    def safe_db_repr(self) -> str:
        """Return a credential-free database target string for logging."""
        return f"{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"


@lru_cache
def get_pm_settings() -> PmSettings:
    """Return the cached PM Scheduler settings singleton."""
    return PmSettings()  # type: ignore[call-arg]

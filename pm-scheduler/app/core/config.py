"""Typed runtime configuration for the PM Scheduler service.

Mirrors the main-backend Settings pattern. Secrets and internal service keys are
read from environment variables and are never logged.

SECURITY INVARIANT:
PM Scheduler does NOT hold ``JWT_SECRET`` and never verifies JWTs locally. All
user authentication, permission checks, and Core entity validations are
delegated to ``main-backend`` over authenticated internal HTTP endpoints.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal
from urllib.parse import quote

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class PmSettings(BaseSettings):
    """Application settings for the PM Scheduler service."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ───────────────────────────────────────────────────────────
    app_env: Literal["local", "test", "staging", "production"] = "local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # ── PostgreSQL — same server as main-backend; pm-scheduler owns schema ``pm``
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

    # ── Core Backend Internal Integration ─────────────────────────────────────
    main_backend_internal_url: str = "http://localhost:8000"
    internal_service_api_key: str = Field(
        default="dev-internal-service-key-change-in-production",
        repr=False,
    )
    core_http_timeout_seconds: float = Field(default=10.0, ge=1.0, le=60.0)

    # ── Durable Due Evaluator Worker (Phase 3) ────────────────────────────────
    evaluator_enabled: bool = True
    evaluator_poll_interval_seconds: float = Field(default=15.0, ge=0.5, le=3600.0)
    evaluator_batch_size: int = Field(default=50, ge=1, le=500)

    # ── RabbitMQ Messaging & Workers (Phase 4) ────────────────────────────────
    rabbitmq_host: str = "localhost"
    rabbitmq_port: int = 5672
    rabbitmq_user: str = "guest"
    rabbitmq_password: str = Field(default="guest", repr=False)
    rabbitmq_vhost: str = "/"
    rabbitmq_url: str | None = Field(default=None, repr=False)

    outbox_batch_size: int = Field(default=50, ge=1, le=500)
    outbox_poll_interval_seconds: float = Field(default=2.0, ge=0.2, le=300.0)
    outbox_lease_seconds: int = Field(default=60, ge=10, le=3600)
    outbox_max_retries: int = Field(default=10, ge=1, le=100)

    consumer_prefetch_count: int = Field(default=10, ge=1, le=100)
    consumer_max_retries: int = Field(default=3, ge=1, le=20)
    consumer_retry_backoff_seconds: float = Field(default=0.5, ge=0.05, le=60.0)
    consumer_reconnect_delay_seconds: float = Field(default=5.0, ge=0.5, le=120.0)

    reconciliation_stale_after_seconds: int = Field(default=300, ge=30, le=86400)
    reconciliation_batch_size: int = Field(default=50, ge=1, le=500)
    reconciliation_poll_interval_seconds: float = Field(default=60.0, ge=5.0, le=3600.0)

    @property
    def amqp_url(self) -> str:
        """Full AMQP connection URL. Never log this value."""
        if self.rabbitmq_url:
            return self.rabbitmq_url
        user = quote(self.rabbitmq_user, safe="")
        password = quote(self.rabbitmq_password, safe="")
        vhost = quote(self.rabbitmq_vhost.lstrip("/"), safe="")
        return f"amqp://{user}:{password}@{self.rabbitmq_host}:{self.rabbitmq_port}/{vhost}"

    @property
    def safe_rabbitmq_repr(self) -> str:
        """Credential-free RabbitMQ target string for logging."""
        return f"{self.rabbitmq_host}:{self.rabbitmq_port}{self.rabbitmq_vhost}"

    @property
    def sync_database_url(self) -> str:
        """Synchronous Psycopg 3 DSN for Alembic. Never log this value."""
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def async_database_url(self) -> str:
        """Asynchronous Psycopg 3 DSN for SQLAlchemy async engine. Never log this value."""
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
    return PmSettings()

"""Typed runtime configuration.

All secrets and connection strings are read from environment variables and are
never logged. Access ``settings.safe_db_repr()`` for a loggable database target.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing_extensions import Self


class Settings(BaseSettings):
    """Application settings resolved from environment variables.

    Prefix rules:
    - No prefix: env var name matches the field name (case-insensitive).
    - ``postgres_password`` → ``POSTGRES_PASSWORD`` env var.
    """

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ───────────────────────────────────────────────────────────
    app_env: Literal["local", "staging", "production"] = "local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    cmms_public_url: str = "http://localhost"
    core_api_base_url: str = "http://localhost/api/v1"
    api_prefix: str = "/api/v1"

    # ── PostgreSQL ─────────────────────────────────────────────────────────────
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_db: str = "cmms_core"
    postgres_user: str = "cmms_app"
    # ``repr=False`` prevents the value from appearing in Settings.__repr__.
    postgres_password: str = Field(repr=False)

    # ── Connection pool ────────────────────────────────────────────────────────
    db_pool_size: int = Field(default=10, ge=1, le=100)
    db_max_overflow: int = Field(default=20, ge=0, le=100)
    db_pool_timeout: int = Field(default=30, ge=5)
    # Emit SQL to stdout; keep False in non-local environments.
    db_echo: bool = False

    # ── JWT (Milestone 1) ─────────────────────────────────────────────────────
    jwt_secret: str = Field(repr=False)
    jwt_issuer: str = "generic-cmms"
    jwt_access_ttl_minutes: int = Field(
        default=15,
        ge=1,
        le=1440,
        validation_alias=AliasChoices("jwt_access_ttl_minutes", "jwt_access_token_minutes"),
    )
    jwt_refresh_ttl_days: int = Field(default=7, ge=1, le=90)
    setup_token_ttl_minutes: int = Field(default=60, ge=5, le=1440)
    invitation_token_ttl_days: int = Field(default=7, ge=1, le=90)
    expose_invitation_tokens_in_dev: bool = True

    # ── Encryption & Token Handoff (Phase 6) ───────────────────────────────────
    invitation_handoff_key: str | None = Field(
        default=None,
        repr=False,
        description="256-bit base64-encoded symmetric key for invitation token handoff (AES-256-GCM).",
    )
    invitation_handoff_key_id: str = Field(
        default="k1",
        description="Key identifier for the current invitation handoff key.",
    )
    internal_service_api_key: str | None = Field(
        default=None,
        repr=False,
        description="Shared secret for internal service-to-service communication.",
        validation_alias=AliasChoices(
            "internal_service_api_key",
            "cmms_internal_service_api_key",
            "maintops_internal_service_api_key",
        ),
    )

    # ── RabbitMQ & Outbox (Phase 3) ───────────────────────────────────────────
    rabbitmq_host: str = "localhost"
    rabbitmq_port: int = 5672
    rabbitmq_user: str = "cmms_app"
    rabbitmq_password: str = Field(default="change-me-before-use", repr=False)
    rabbitmq_vhost: str = "/"
    rabbitmq_url: str | None = None
    outbox_batch_size: int = Field(default=50, ge=1, le=500)
    outbox_poll_interval_seconds: float = Field(default=2.0, ge=0.1, le=60.0)
    outbox_lease_seconds: int = Field(default=30, ge=5, le=300)
    outbox_max_retries: int = Field(default=5, ge=1, le=20)

    @model_validator(mode="after")
    def validate_invitation_handoff_key(self) -> Self:
        """Validate encryption key when supplied, and enforce presence in production."""
        if self.app_env == "production" and not self.invitation_handoff_key:
            raise ValueError(
                "invitation_handoff_key is required in production environment."
            )
        if self.invitation_handoff_key:
            from app.core.crypto import parse_encryption_key
            parse_encryption_key(self.invitation_handoff_key)
        return self

    # ── Properties (not env vars) ──────────────────────────────────────────────

    @property
    def async_database_url(self) -> str:
        """Async Psycopg 3 DSN for the SQLAlchemy async engine.

        **Never log this value** — it contains the database password.
        """
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def sync_database_url(self) -> str:
        """Synchronous Psycopg 3 DSN for Alembic migration tooling.

        **Never log this value** — it contains the database password.
        """
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    def safe_db_repr(self) -> str:
        """Return a credential-free description of the database target for logging."""
        return f"{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"

    @property
    def amqp_url(self) -> str:
        """AMQP connection URL.

        **Never log this value** — it contains the broker password.
        """
        if self.rabbitmq_url:
            return self.rabbitmq_url
        vhost = self.rabbitmq_vhost
        if vhost == "/":
            vhost = "%2f"
        elif vhost.startswith("/"):
            vhost = "%2f" + vhost[1:]
        return (
            f"amqp://{self.rabbitmq_user}:{self.rabbitmq_password}"
            f"@{self.rabbitmq_host}:{self.rabbitmq_port}/{vhost}"
        )

    def safe_rabbitmq_repr(self) -> str:
        """Return a credential-free description of the RabbitMQ target for logging."""
        return f"{self.rabbitmq_host}:{self.rabbitmq_port}{self.rabbitmq_vhost}"


@lru_cache
def get_settings() -> Settings:
    """Return the cached application settings singleton.

    In tests, call ``get_settings.cache_clear()`` after monkeypatching env vars
    to force re-evaluation. FastAPI dependency overrides are the recommended
    approach for request-scoped test configuration.
    """
    return Settings()  # type: ignore[call-arg]

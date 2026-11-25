"""Typed runtime configuration for Notification Service."""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Any, Literal

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing_extensions import Self

# Frozen compile-time template allowlists (strictly enforced in code)
BUSINESS_PERMITTED_TEMPLATES: tuple[str, ...] = (
    "USER_INVITATION",
    "ORGANIZATION_SETUP_COMPLETED",
    "USER_WELCOME",
)
SMOKE_PERMITTED_TEMPLATES: tuple[str, ...] = ("TEST_SMOKE_PROBE",)
PERMITTED_TEMPLATES: tuple[str, ...] = BUSINESS_PERMITTED_TEMPLATES + SMOKE_PERMITTED_TEMPLATES
PHASE_5_PERMITTED_TEMPLATES: tuple[str, ...] = SMOKE_PERMITTED_TEMPLATES


class NotificationSettings(BaseSettings):
    """Notification Service settings with strict NOTIFICATION_ prefix enforcement."""

    model_config = SettingsConfigDict(
        env_prefix="NOTIFICATION_",
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ───────────────────────────────────────────────────────────
    app_env: Literal["local", "test", "staging", "production"] = "local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    service_name: str = "notification-service"
    host: str = "127.0.0.1"
    port: int = 8002
    app_public_url: str = Field(
        default="http://localhost",
        description="Public base URL of the CMMS web application for constructing links.",
        validation_alias=AliasChoices(
            "notification_app_public_url",
            "app_public_url",
            "cmms_public_url",
        ),
    )

    # ── Internal Service Communication (Stage 6E) ───────────────────────────
    main_backend_internal_url: str = Field(
        default="http://127.0.0.1:8000",
        description="Internal base URL for communicating with Main Backend.",
        validation_alias=AliasChoices(
            "notification_main_backend_internal_url",
            "main_backend_internal_url",
            "cmms_backend_url",
        ),
    )
    internal_service_api_key: str | None = Field(
        default=None,
        repr=False,
        description="Shared secret for internal service-to-service communication.",
        validation_alias=AliasChoices(
            "notification_internal_service_api_key",
            "internal_service_api_key",
            "cmms_internal_service_api_key",
            "maintops_internal_service_api_key",
        ),
    )

    # ── Token Handoff & Decryption (Phase 6) ──────────────────────────────────
    invitation_handoff_key: str | None = Field(
        default=None,
        repr=False,
        description="256-bit base64-encoded symmetric key for invitation token handoff.",
        validation_alias=AliasChoices(
            "notification_invitation_handoff_key",
            "invitation_handoff_key",
        ),
    )
    invitation_handoff_key_id: str = Field(
        default="k1",
        description="Key identifier for the current invitation handoff key.",
        validation_alias=AliasChoices(
            "notification_invitation_handoff_key_id",
            "invitation_handoff_key_id",
        ),
    )
    invitation_handoff_keyring: dict[str, str] = Field(
        default_factory=dict,
        repr=False,
        description="Keyring mapping key identifiers (kid) to base64/hex keys for rotation.",
        validation_alias=AliasChoices(
            "notification_invitation_handoff_keyring",
            "invitation_handoff_keyring",
        ),
    )

    @field_validator("invitation_handoff_keyring", mode="before")
    @classmethod
    def parse_keyring(cls, v: Any) -> dict[str, str]:
        if isinstance(v, str):
            if not v.strip():
                return {}
            try:
                parsed = json.loads(v)
                if isinstance(parsed, dict):
                    return parsed
            except Exception as exc:
                raise ValueError(f"Invalid JSON for invitation_handoff_keyring: {exc}") from exc
        if isinstance(v, dict):
            return v
        return {}

    # ── PostgreSQL Connection ─────────────────────────────────────────────────
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_user: str = "postgres"
    postgres_password: str = Field(default="postgres", repr=False)
    postgres_db: str = "generic_cmms_v1"

    # ── RabbitMQ & Consumer Worker ────────────────────────────────────────────
    rabbitmq_host: str = "127.0.0.1"
    rabbitmq_port: int = 5672
    rabbitmq_user: str = "cmms_app"
    rabbitmq_password: str = Field(default="change-me-before-use", repr=False)
    rabbitmq_vhost: str = "/"
    consumer_queue_name: str = "notification.events"
    consumer_prefetch_count: int = Field(default=20, ge=1, le=1000)
    consumer_reconnect_delay_seconds: float = Field(default=5.0, ge=0.5)
    consumer_max_retries: int = Field(default=3, ge=1, le=10)
    consumer_retry_backoff_seconds: float = Field(default=0.5, ge=0.1)
    consumer_shutdown_timeout_seconds: float = Field(default=10.0, ge=1.0)

    # ── SMTP Transport (Phase 5) ──────────────────────────────────────────────
    smtp_host: str = "mailpit"
    smtp_port: int = 1025
    smtp_username: str = ""
    smtp_password: str = Field(default="", repr=False)
    smtp_use_tls: bool = False
    smtp_starttls: bool = False
    smtp_timeout_seconds: float = Field(default=10.0, ge=1.0, le=120.0)
    smtp_from_email: str = "notifications@generic-cmms.local"
    smtp_from_name: str = "MaintOps System"

    # ── Email Dispatcher Worker (Phase 5) ─────────────────────────────────────
    dispatcher_enabled: bool = False
    dispatcher_batch_size: int = Field(default=20, ge=1, le=100)
    dispatcher_poll_interval_seconds: float = Field(default=2.0, ge=0.5, le=60.0)
    dispatcher_lease_duration_seconds: int = Field(default=60, ge=10, le=600)
    dispatcher_max_retries: int = Field(default=5, ge=1, le=20)
    dispatcher_retry_base_delay_seconds: float = Field(default=2.0, ge=0.5, le=60.0)
    dispatcher_retry_max_delay_seconds: float = Field(default=300.0, ge=5.0, le=3600.0)
    dispatcher_max_concurrency: int = Field(default=5, ge=1, le=50)

    @property
    def dispatcher_allowed_templates(self) -> tuple[str, ...]:
        """Frozen compile-time allowed template list for business & test smoke templates."""
        return PERMITTED_TEMPLATES

    @model_validator(mode="after")
    def validate_smtp_and_dispatcher_settings(self) -> Self:
        """Enforce strict security and isolation boundaries for SMTP transport."""
        # 1. TLS and STARTTLS mutual exclusivity
        if self.smtp_use_tls and self.smtp_starttls:
            raise ValueError(
                "smtp_use_tls (SMTPS) and smtp_starttls (STARTTLS) are mutually exclusive."
            )

        # 2. Local environment guard: external SMTP hosts strictly prohibited
        if self.app_env == "local":
            if self.smtp_host.lower() != "mailpit" or self.smtp_port != 1025:
                raise ValueError(
                    "Local environment requires smtp_host='mailpit' and smtp_port=1025. "
                    "External SMTP hosts are strictly prohibited."
                )

        # 3. Header injection prevention in configured sender identity
        if not self.smtp_from_email or "@" not in self.smtp_from_email:
            raise ValueError("smtp_from_email must be a valid email address.")
        if any(c in self.smtp_from_email for c in ("\r", "\n")):
            raise ValueError("smtp_from_email must not contain newline characters.")
        if any(c in self.smtp_from_name for c in ("\r", "\n")):
            raise ValueError("smtp_from_name must not contain newline characters.")

        # 4. App public URL validation
        if not self.app_public_url.startswith(("http://", "https://")):
            raise ValueError(
                "app_public_url must be an absolute URL starting with http:// or https://"
            )
        if self.app_env == "production" and not self.app_public_url.startswith("https://"):
            raise ValueError("Production environment requires app_public_url to use HTTPS.")

        # 5. Encryption key validation
        if self.app_env == "production" and not self.invitation_handoff_key:
            raise ValueError("invitation_handoff_key is required in production environment.")
        if self.invitation_handoff_key:
            from app.core.crypto import parse_encryption_key

            parse_encryption_key(self.invitation_handoff_key)

        for kid, k_val in self.invitation_handoff_keyring.items():
            from app.core.crypto import parse_encryption_key

            try:
                parse_encryption_key(k_val)
            except Exception as exc:
                raise ValueError(
                    f"Invalid encryption key in keyring for kid '{kid}': {exc}"
                ) from exc

        return self

    @property
    def amqp_url(self) -> str:
        """AMQP connection URL with URL-encoded virtual host."""
        from urllib.parse import quote

        vhost = quote(self.rabbitmq_vhost, safe="")
        return (
            f"amqp://{self.rabbitmq_user}:{self.rabbitmq_password}"
            f"@{self.rabbitmq_host}:{self.rabbitmq_port}/{vhost}"
        )

    def safe_amqp_repr(self) -> str:
        """Sanitized AMQP representation omitting password."""
        return (
            f"amqp://{self.rabbitmq_user}:***"
            f"@{self.rabbitmq_host}:{self.rabbitmq_port}/{self.rabbitmq_vhost}"
        )

    # ── Connection Pool ───────────────────────────────────────────────────────
    db_pool_size: int = Field(default=5, ge=1, le=50)
    db_max_overflow: int = Field(default=10, ge=0, le=50)
    db_pool_timeout: int = Field(default=30, ge=5)
    db_echo: bool = False

    @property
    def async_database_url(self) -> str:
        """Asynchronous SQLAlchemy database URL using psycopg driver."""
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def sync_database_url(self) -> str:
        """Synchronous database URL for Alembic migrations using psycopg driver."""
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def raw_database_url(self) -> str:
        """Standard libpq/psycopg connection URL without SQLAlchemy dialect prefix."""
        return (
            f"postgresql://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    def safe_db_repr(self) -> str:
        """Return a sanitized database connection string without passwords."""
        return (
            f"{self.postgres_host}:{self.postgres_port}/{self.postgres_db} "
            f"(user: {self.postgres_user})"
        )

    def safe_smtp_repr(self) -> str:
        """Return a sanitized SMTP connection string without credentials."""
        auth_status = "authenticated" if self.smtp_username else "anonymous"
        security = "tls" if self.smtp_use_tls else ("starttls" if self.smtp_starttls else "plain")
        return (
            f"{self.smtp_host}:{self.smtp_port} "
            f"({auth_status}, {security}, from: {self.smtp_from_email})"
        )


@lru_cache
def get_notification_settings() -> NotificationSettings:
    """Return cached NotificationSettings singleton."""
    return NotificationSettings()  # type: ignore[call-arg]

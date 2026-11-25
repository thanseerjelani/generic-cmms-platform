"""Central entry point for rendering Notification Service email templates."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import ValidationError

from app.templates.models import (
    InvalidTemplateDataError,
    OrganizationSetupCompletedTemplateData,
    TemplateRenderingError,
    UserInvitationTemplateData,
    UserWelcomeTemplateData,
)
from app.templates.organization_setup import render_organization_setup_email
from app.templates.test_smoke import (
    SMOKE_TEST_TEMPLATE_CODE,
    render_smoke_test_email,
)
from app.templates.user_invitation import render_user_invitation_email
from app.templates.user_welcome import render_user_welcome_email

TEMPLATE_CODE_USER_INVITATION = "USER_INVITATION"
TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED = "ORGANIZATION_SETUP_COMPLETED"
TEMPLATE_CODE_USER_WELCOME = "USER_WELCOME"

SUPPORTED_BUSINESS_TEMPLATES = (
    TEMPLATE_CODE_USER_INVITATION,
    TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED,
    TEMPLATE_CODE_USER_WELCOME,
)


def render_notification_email(
    template_code: str,
    payload: dict[str, Any],
    public_url: str,
    key_bytes: bytes | None = None,
    expected_kid: str | None = None,
    keyring: dict[str, bytes] | None = None,
    is_production: bool = False,
    now: datetime | None = None,
) -> tuple[str, str, str]:
    """Render a notification job payload to (subject, plain_text, html_body).

    Args:
        template_code: Trusted internal template identifier.
        payload: Stored job payload dictionary.
        public_url: Application public base URL from service configuration.
        key_bytes: 32-byte AES-256 decryption key (required for USER_INVITATION if not in keyring).
        expected_kid: Expected key ID for envelope validation.
        keyring: Optional keyring mapping kid to 32-byte AES keys for key rotation.
        is_production: Whether running in production (enforces HTTPS).
        now: Optional reference datetime for expiration checks (defaults to UTC now).

    Returns:
        tuple of (subject, plain_text, html_body)

    Raises:
        TemplateRenderingError: For unsupported template codes, missing keys, or rendering errors.
        InvalidTemplateDataError: If payload fails schema validation.
        InvitationExpiredError: If an invitation has expired.
        TokenDecryptionError: If invitation token decryption fails.
    """
    if template_code == SMOKE_TEST_TEMPLATE_CODE:
        return render_smoke_test_email(payload)

    if template_code == TEMPLATE_CODE_USER_INVITATION:
        if not key_bytes and not keyring:
            raise TemplateRenderingError(
                "Encryption key material (key_bytes or keyring) is required for USER_INVITATION."
            )
        try:
            inv_data = UserInvitationTemplateData.model_validate(payload)
        except ValidationError as exc:
            raise InvalidTemplateDataError(
                f"Invalid USER_INVITATION template payload: {exc}"
            ) from exc

        return render_user_invitation_email(
            data=inv_data,
            public_url=public_url,
            key_bytes=key_bytes,
            expected_kid=expected_kid,
            keyring=keyring,
            is_production=is_production,
            now=now,
        )

    if template_code == TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED:
        try:
            setup_data = OrganizationSetupCompletedTemplateData.model_validate(payload)
        except ValidationError as exc:
            raise InvalidTemplateDataError(
                f"Invalid ORGANIZATION_SETUP_COMPLETED template payload: {exc}"
            ) from exc

        return render_organization_setup_email(
            data=setup_data,
            public_url=public_url,
            is_production=is_production,
        )

    if template_code == TEMPLATE_CODE_USER_WELCOME:
        try:
            welcome_data = UserWelcomeTemplateData.model_validate(payload)
        except ValidationError as exc:
            raise InvalidTemplateDataError(f"Invalid USER_WELCOME template payload: {exc}") from exc

        return render_user_welcome_email(
            data=welcome_data,
            public_url=public_url,
            is_production=is_production,
        )

    raise TemplateRenderingError(f"Unsupported or unknown template code: '{template_code}'")

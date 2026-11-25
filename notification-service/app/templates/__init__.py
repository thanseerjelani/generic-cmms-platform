"""Template catalog and rendering for Notification Service."""

from __future__ import annotations

from app.templates.models import (
    InvalidTemplateDataError,
    InvitationExpiredError,
    OrganizationSetupCompletedTemplateData,
    TemplateRenderingError,
    UserInvitationTemplateData,
    UserWelcomeTemplateData,
)
from app.templates.organization_setup import render_organization_setup_email
from app.templates.renderer import (
    SUPPORTED_BUSINESS_TEMPLATES,
    TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED,
    TEMPLATE_CODE_USER_INVITATION,
    TEMPLATE_CODE_USER_WELCOME,
    render_notification_email,
)
from app.templates.test_smoke import (
    SMOKE_TEST_DEFAULT_RECIPIENT,
    SMOKE_TEST_HTML_BODY,
    SMOKE_TEST_PLAIN_BODY,
    SMOKE_TEST_SUBJECT,
    SMOKE_TEST_TEMPLATE_CODE,
    render_smoke_test_email,
)
from app.templates.user_invitation import render_user_invitation_email
from app.templates.user_welcome import render_user_welcome_email

__all__ = [
    "SMOKE_TEST_DEFAULT_RECIPIENT",
    "SMOKE_TEST_HTML_BODY",
    "SMOKE_TEST_PLAIN_BODY",
    "SMOKE_TEST_SUBJECT",
    "SMOKE_TEST_TEMPLATE_CODE",
    "SUPPORTED_BUSINESS_TEMPLATES",
    "TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED",
    "TEMPLATE_CODE_USER_INVITATION",
    "TEMPLATE_CODE_USER_WELCOME",
    "InvalidTemplateDataError",
    "InvitationExpiredError",
    "OrganizationSetupCompletedTemplateData",
    "TemplateRenderingError",
    "UserInvitationTemplateData",
    "UserWelcomeTemplateData",
    "render_notification_email",
    "render_organization_setup_email",
    "render_smoke_test_email",
    "render_user_invitation_email",
    "render_user_welcome_email",
]

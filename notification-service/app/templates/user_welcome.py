"""USER_WELCOME email template renderer for MaintOps."""

from __future__ import annotations

from app.templates.base import (
    escape_html,
    render_maintops_html_layout,
    render_maintops_plain_layout,
    validate_and_build_public_url,
)
from app.templates.models import UserWelcomeTemplateData


def render_user_welcome_email(
    data: UserWelcomeTemplateData,
    public_url: str,
    is_production: bool = False,
) -> tuple[str, str, str]:
    """Render USER_WELCOME transactional email.

    Returns:
        tuple of (subject, plain_text, html_body)
    """
    login_url = validate_and_build_public_url(
        base_url=public_url,
        path="/login",
        is_production=is_production,
    )

    subject = f"Welcome to MaintOps - {data.organization_name}"
    esc_org = escape_html(data.organization_name)

    greeting = f"Hello {escape_html(data.display_name)}," if data.display_name else "Hello,"

    account_box_style = (
        "background-color: #f1f5f9; border: 1px solid #e2e8f0; "
        "border-radius: 6px; padding: 16px; margin: 24px 0;"
    )

    ul_style = (
        "margin: 0 0 24px 0; padding-left: 20px; font-size: 14px; color: #475569; line-height: 1.6;"
    )

    # HTML content
    content_html = f"""
    <p style="margin-top: 0; font-size: 16px; font-weight: 600; color: #0f172a;">{greeting}</p>
    <p>Welcome to MaintOps! Your user account for <strong>{esc_org}</strong>
    has been successfully activated.</p>

    <div style="{account_box_style}">
      <div style="font-size: 14px; font-weight: 600; color: #0f172a; margin-bottom: 6px;">
        Account Details
      </div>
      <div style="font-size: 13px; color: #475569; line-height: 1.6;">
        <div><strong>Organization:</strong> {esc_org}</div>
        <div><strong>Username / Email:</strong> {escape_html(str(data.recipient_email))}</div>
      </div>
    </div>

    <p style="font-size: 14px; color: #334155; margin-bottom: 12px;">
      <strong>What you can do next:</strong>
    </p>
    <ul style="{ul_style}">
      <li>Sign in to your account and review your assigned facility or equipment.</li>
      <li>View open work orders and scheduled maintenance tasks assigned to you.</li>
      <li>Review or update your profile details and operational notification preferences.</li>
    </ul>

    <p style="margin-bottom: 0;">Click the button below to sign in to your MaintOps account:</p>
    """

    esc_login_url = escape_html(login_url)
    link_style = "color: #1e40af; text-decoration: underline;"
    mono_style = (
        "margin: 0; word-break: break-all; font-family: monospace; font-size: 12px; color: #1e40af;"
    )
    secondary_html = f"""
    <p style="margin: 0 0 8px 0;">If you have trouble with the sign-in button,
    copy and paste this link into your browser:</p>
    <p style="{mono_style}">
      <a href="{esc_login_url}" style="{link_style}">{esc_login_url}</a>
    </p>
    """

    preheader_text = (
        f"Your account for {data.organization_name} has been activated. Sign in to MaintOps."
    )

    html_body = render_maintops_html_layout(
        title=subject,
        preheader=preheader_text,
        content_html=content_html,
        cta_label="Sign In to MaintOps",
        cta_url=login_url,
        secondary_html=secondary_html,
    )

    # Plain text content
    greeting_plain = f"Hello {data.display_name}," if data.display_name else "Hello,"

    plain_body = f"""{greeting_plain}

Welcome to MaintOps! Your user account for {data.organization_name} has been successfully activated.

Account Details:
- Organization: {data.organization_name}
- Username / Email: {data.recipient_email}

What you can do next:
1. Sign in to your account and review your assigned facility or equipment.
2. View open work orders and scheduled maintenance tasks assigned to you.
3. Review or update your profile details and operational notification preferences.

Sign in to your MaintOps account using the link below."""

    plain_text = render_maintops_plain_layout(
        title=f"Welcome to MaintOps - {data.organization_name}",
        body_text=plain_body,
        action_label="Sign In URL",
        action_url=login_url,
    )

    return subject, plain_text, html_body

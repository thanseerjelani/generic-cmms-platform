"""ORGANIZATION_SETUP_COMPLETED email template renderer for MaintOps."""

from __future__ import annotations

from app.templates.base import (
    escape_html,
    render_maintops_html_layout,
    render_maintops_plain_layout,
    validate_and_build_public_url,
)
from app.templates.models import OrganizationSetupCompletedTemplateData


def render_organization_setup_email(
    data: OrganizationSetupCompletedTemplateData,
    public_url: str,
    is_production: bool = False,
) -> tuple[str, str, str]:
    """Render ORGANIZATION_SETUP_COMPLETED transactional email.

    Returns:
        tuple of (subject, plain_text, html_body)
    """
    login_url = validate_and_build_public_url(
        base_url=public_url,
        path="/login",
        is_production=is_production,
    )

    subject = f"Organization setup completed: {data.organization_name}"
    esc_org = escape_html(data.organization_name)
    esc_admin_email = escape_html(str(data.initial_admin_email))
    timestamp_str = data.setup_completed_at.strftime("%Y-%m-%d %H:%M:%S UTC")
    esc_timestamp = escape_html(timestamp_str)

    greeting = (
        f"Hello {escape_html(data.initial_admin_display_name)},"
        if data.initial_admin_display_name
        else "Hello,"
    )

    summary_box_style = (
        "background-color: #f1f5f9; border: 1px solid #e2e8f0; "
        "border-radius: 6px; padding: 16px; margin: 24px 0;"
    )

    ul_style = (
        "margin: 0 0 24px 0; padding-left: 20px; font-size: 14px; color: #475569; line-height: 1.6;"
    )

    # HTML content
    content_html = f"""
    <p style="margin-top: 0; font-size: 16px; font-weight: 600; color: #0f172a;">{greeting}</p>
    <p>Your organization setup for <strong>{esc_org}</strong> is now complete.
    The initial administrator account has been provisioned and is ready for use.</p>

    <div style="{summary_box_style}">
      <div style="font-size: 14px; font-weight: 600; color: #0f172a; margin-bottom: 6px;">
        Setup Summary
      </div>
      <div style="font-size: 13px; color: #475569; line-height: 1.6;">
        <div><strong>Organization:</strong> {esc_org}</div>
        <div><strong>Administrator Account:</strong> {esc_admin_email}</div>
        <div><strong>Completed At:</strong> {esc_timestamp}</div>
      </div>
    </div>

    <p style="font-size: 14px; color: #334155; margin-bottom: 12px;">
      <strong>Next steps for your organization:</strong>
    </p>
    <ul style="{ul_style}">
      <li>Invite team members, operators, and maintenance technicians.</li>
      <li>Configure departments, shifts, and team assignments.</li>
      <li>Set up your location hierarchy and asset registry.</li>
      <li>Establish preventive maintenance (PM) schedules and procedures.</li>
    </ul>

    <p style="margin-bottom: 0;">Sign in to your administrator dashboard
    to begin managing your facility operations:</p>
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
        f"Organization setup for {data.organization_name} is complete. Sign in to get started."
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
    greeting_plain = (
        f"Hello {data.initial_admin_display_name}," if data.initial_admin_display_name else "Hello,"
    )

    plain_body = f"""{greeting_plain}

Your organization setup for {data.organization_name} is now complete.
The initial administrator account has been provisioned and is ready for use.

Setup Summary:
- Organization: {data.organization_name}
- Administrator Account: {data.initial_admin_email}
- Completed At: {timestamp_str}

Next steps for your organization:
1. Invite team members, operators, and maintenance technicians.
2. Configure departments, shifts, and team assignments.
3. Set up your location hierarchy and asset registry.
4. Establish preventive maintenance (PM) schedules and procedures.

Sign in to your administrator dashboard to begin managing your facility operations."""

    plain_text = render_maintops_plain_layout(
        title=f"Organization Setup Completed - {data.organization_name}",
        body_text=plain_body,
        action_label="Sign In URL",
        action_url=login_url,
    )

    return subject, plain_text, html_body

"""USER_INVITATION email template renderer for MaintOps."""

from __future__ import annotations

from datetime import datetime, timezone

from app.core.crypto import decrypt_invitation_token, resolve_decryption_key
from app.templates.base import (
    escape_html,
    render_maintops_html_layout,
    render_maintops_plain_layout,
    validate_and_build_public_url,
)
from app.templates.models import (
    InvitationExpiredError,
    UserInvitationTemplateData,
)


def render_user_invitation_email(
    data: UserInvitationTemplateData,
    public_url: str,
    key_bytes: bytes | None = None,
    expected_kid: str | None = None,
    keyring: dict[str, bytes] | None = None,
    is_production: bool = False,
    now: datetime | None = None,
) -> tuple[str, str, str]:
    """Render USER_INVITATION transactional email with confidential token decryption.

    Returns:
        tuple of (subject, plain_text, html_body)

    Raises:
        InvitationExpiredError: If the invitation expiration time has elapsed.
        TokenDecryptionError: If token decryption or context authentication fails.
        TemplateRenderingError: If URL construction or layout fails.
    """
    check_time = now or datetime.now(timezone.utc)
    if check_time >= data.expires_at:
        raise InvitationExpiredError(
            f"Invitation {data.invitation_id} has expired "
            f"(expired at {data.expires_at.isoformat()})."
        )

    # 1. Resolve key via active key or keyring and transiently decrypt token
    effective_key = resolve_decryption_key(
        kid=data.encrypted_token.kid,
        primary_key_bytes=key_bytes,
        active_kid=expected_kid or "k1",
        keyring=keyring,
    )

    raw_token = decrypt_invitation_token(
        envelope=data.encrypted_token,
        key_bytes=effective_key,
        expected_kid=data.encrypted_token.kid,
        invitation_id=data.invitation_id,
        event_id=data.event_id,
        purpose="user_invitation",
    )

    # 2. Build secure invitation URL
    accept_url = validate_and_build_public_url(
        base_url=public_url,
        path="/invitations/accept",
        query_params={"token": raw_token},
        is_production=is_production,
    )

    # 3. Format dynamic fields with strict escaping
    subject = f"Invitation to join {data.organization_name} on MaintOps"
    esc_org = escape_html(data.organization_name)
    esc_inviter = escape_html(data.inviter_display_name)
    esc_email = escape_html(str(data.recipient_email))
    expires_str = data.expires_at.strftime("%Y-%m-%d %H:%M:%S UTC")
    esc_expires = escape_html(expires_str)

    roles_html = ""
    roles_plain = ""
    if data.roles:
        escaped_roles = ", ".join(escape_html(r) for r in data.roles)
        roles_html = (
            '<div style="margin-top: 8px; font-size: 14px; color: #475569;">'
            f"<strong>Assigned Roles:</strong> {escaped_roles}</div>"
        )
        roles_plain = f"Assigned Roles: {', '.join(data.roles)}\n"

    box_style = (
        "background-color: #f1f5f9; border: 1px solid #e2e8f0; "
        "border-radius: 6px; padding: 16px; margin: 24px 0;"
    )

    content_html = f"""
    <p style="margin-top: 0; font-size: 16px; font-weight: 600; color: #0f172a;">Hello,</p>
    <p><strong>{esc_inviter}</strong> has invited you to join
    <strong>{esc_org}</strong> on MaintOps.</p>

    <div style="{box_style}">
      <div style="font-size: 14px; font-weight: 600; color: #0f172a;">
        Organization: {esc_org}
      </div>
      {roles_html}
      <div style="margin-top: 8px; font-size: 13px; color: #64748b;">
        This invitation will expire on <strong>{esc_expires}</strong>.
      </div>
    </div>

    <p style="margin-bottom: 0;">Click the button below to accept your invitation
    and activate your account:</p>
    """

    esc_accept_url = escape_html(accept_url)
    link_style = "color: #1e40af; text-decoration: underline;"
    mono_style = (
        "margin: 0 0 12px 0; word-break: break-all; font-family: monospace; "
        "font-size: 12px; color: #1e40af;"
    )
    secondary_html = f"""
    <p style="margin: 0 0 8px 0;">If the button above does not work,
    copy and paste this link into your browser:</p>
    <p style="{mono_style}">
      <a href="{esc_accept_url}" style="{link_style}">{esc_accept_url}</a>
    </p>
    <p style="margin: 0;">This invitation was sent to <strong>{esc_email}</strong>
    and is intended solely for this recipient.</p>
    """

    preheader_text = (
        f"{data.inviter_display_name} has invited you to join {data.organization_name} on MaintOps."
    )

    html_body = render_maintops_html_layout(
        title=subject,
        preheader=preheader_text,
        content_html=content_html,
        cta_label="Accept Invitation",
        cta_url=accept_url,
        secondary_html=secondary_html,
    )

    # 5. Construct plain-text alternative
    plain_body_text = f"""Hello,

{data.inviter_display_name} has invited you to join {data.organization_name} on MaintOps.

Organization: {data.organization_name}
{roles_plain}Expires on: {expires_str}

Please accept your invitation and activate your account by following the link below."""

    additional_plain = (
        "If clicking the link does not work, copy and paste the entire URL "
        "above into your browser.\n\n"
        f"This invitation was sent to {data.recipient_email} and is intended "
        "solely for this recipient."
    )

    plain_text = render_maintops_plain_layout(
        title=f"Invitation to join {data.organization_name}",
        body_text=plain_body_text,
        action_label="Accept Invitation Link",
        action_url=accept_url,
        additional_text=additional_plain,
    )

    return subject, plain_text, html_body

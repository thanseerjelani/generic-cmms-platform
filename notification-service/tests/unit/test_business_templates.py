"""Unit tests for production-quality business email templates and rendering."""

from __future__ import annotations

import base64
import html
import logging
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app.core.crypto import (
    TokenDecryptionError,
    encrypt_invitation_token,
    parse_encryption_key,
)
from app.templates.base import (
    validate_and_build_public_url,
)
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
    TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED,
    TEMPLATE_CODE_USER_INVITATION,
    TEMPLATE_CODE_USER_WELCOME,
    render_notification_email,
)
from app.templates.user_invitation import render_user_invitation_email
from app.templates.user_welcome import render_user_welcome_email


@pytest.fixture
def sample_key() -> bytes:
    """Provide valid 256-bit test key bytes."""
    return parse_encryption_key(base64.b64encode(b"0123456789abcdef0123456789abcdef").decode())


@pytest.fixture
def public_url() -> str:
    return "http://localhost:8080"


# ── 1. USER_INVITATION Tests ─────────────────────────────────────────────────


def test_user_invitation_rendering_success(sample_key: bytes, public_url: str) -> None:
    inv_id = uuid4()
    evt_id = uuid4()
    org_id = uuid4()
    token = "synthetic_raw_token_xyz_123"
    expires_at = datetime.now(timezone.utc) + timedelta(days=3)

    encrypted = encrypt_invitation_token(
        token=token,
        key_bytes=sample_key,
        invitation_id=inv_id,
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id,
        organization_id=org_id,
        organization_name="Apex Refining & Chemicals",
        recipient_email="tech.bob@example.com",
        inviter_display_name="Sarah Connor",
        roles=["TECHNICIAN", "SAFETY_INSPECTOR"],
        expires_at=expires_at,
        encrypted_token=encrypted,
    )

    subject, plain, html_body = render_user_invitation_email(
        data=data,
        public_url=public_url,
        key_bytes=sample_key,
    )

    # 1. Subject verification
    assert subject == "Invitation to join Apex Refining & Chemicals on MaintOps"

    # 2. Body checks
    assert "Sarah Connor" in html_body
    assert "Apex Refining &amp; Chemicals" in html_body
    assert "TECHNICIAN" in html_body
    assert "SAFETY_INSPECTOR" in html_body
    assert "Sarah Connor" in plain
    assert "Apex Refining & Chemicals" in plain
    assert "TECHNICIAN" in plain

    # 3. URL verification
    expected_url = f"{public_url}/invitations/accept?token={token}"
    assert expected_url in plain
    assert html.escape(expected_url, quote=True) in html_body
    assert "Accept Invitation" in html_body

    # 4. Token confidentiality: raw token must not appear outside the intended URL query param
    assert f"token={token}" in plain
    assert f"token={token}" in html_body
    # Ensure raw token isn't dumped as a separate field or text block
    plain_without_url = plain.replace(expected_url, "")
    assert token not in plain_without_url


def test_user_invitation_url_encoding_special_chars(sample_key: bytes, public_url: str) -> None:
    """Verify special URL characters in synthetic token are properly percent-encoded."""
    inv_id = uuid4()
    evt_id = uuid4()
    token_with_special = "token+with/special=chars&more?data#part"
    expires_at = datetime.now(timezone.utc) + timedelta(days=1)

    encrypted = encrypt_invitation_token(
        token=token_with_special,
        key_bytes=sample_key,
        invitation_id=inv_id,
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id,
        organization_name="Industrial Corp",
        recipient_email="special@example.com",
        inviter_display_name="Admin",
        roles=["OPERATOR"],
        expires_at=expires_at,
        encrypted_token=encrypted,
    )

    _subj, plain, html_body = render_user_invitation_email(
        data=data,
        public_url=public_url,
        key_bytes=sample_key,
    )

    # Verify token is safely percent-encoded in query string
    from urllib.parse import quote

    encoded_token = quote(token_with_special, safe="")
    assert f"token={encoded_token}" in plain
    assert f"token={encoded_token}" in html_body


def test_user_invitation_expired_raises_error(sample_key: bytes, public_url: str) -> None:
    """Verify expired invitation raises InvitationExpiredError before rendering."""
    inv_id = uuid4()
    evt_id = uuid4()
    # Expired 1 hour ago
    expires_at = datetime.now(timezone.utc) - timedelta(hours=1)

    encrypted = encrypt_invitation_token(
        token="expired_token",
        key_bytes=sample_key,
        invitation_id=inv_id,
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id,
        organization_name="Expired Org",
        recipient_email="expired@example.com",
        inviter_display_name="Admin",
        roles=[],
        expires_at=expires_at,
        encrypted_token=encrypted,
    )

    with pytest.raises(InvitationExpiredError) as exc_info:
        render_user_invitation_email(
            data=data,
            public_url=public_url,
            key_bytes=sample_key,
        )
    assert "has expired" in str(exc_info.value)


def test_user_invitation_context_mismatch_fails_decryption(
    sample_key: bytes, public_url: str
) -> None:
    """Verify decryption fails when AAD context does not match envelope binding."""
    inv_id_1 = uuid4()
    inv_id_2 = uuid4()
    evt_id = uuid4()

    encrypted = encrypt_invitation_token(
        token="some_token",
        key_bytes=sample_key,
        invitation_id=inv_id_1,  # Encrypted with inv_id_1
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id_2,  # Payload claims inv_id_2
        organization_name="Test Org",
        recipient_email="test@example.com",
        inviter_display_name="Admin",
        roles=[],
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
        encrypted_token=encrypted,
    )

    with pytest.raises(TokenDecryptionError):
        render_user_invitation_email(
            data=data,
            public_url=public_url,
            key_bytes=sample_key,
        )


def test_user_invitation_html_escaping(sample_key: bytes, public_url: str) -> None:
    """Verify HTML dynamic escaping protects against XSS in all fields."""
    inv_id = uuid4()
    evt_id = uuid4()
    xss_org = "<script>alert('org')</script> & Plant \"A\" 'Quote'"
    xss_inviter = "<img src=x onerror=alert('inviter')>"
    xss_role = "<b>SUPERVISOR</b> & <admin>"

    encrypted = encrypt_invitation_token(
        token="clean_token",
        key_bytes=sample_key,
        invitation_id=inv_id,
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id,
        organization_name=xss_org,
        recipient_email="xss@example.com",
        inviter_display_name=xss_inviter,
        roles=[xss_role],
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
        encrypted_token=encrypted,
    )

    _subj, _plain, html_body = render_user_invitation_email(
        data=data,
        public_url=public_url,
        key_bytes=sample_key,
    )

    # Malicious tags must NOT be present as unescaped HTML
    assert "<script>" not in html_body
    assert "<img src=x" not in html_body
    assert "<b>SUPERVISOR</b>" not in html_body

    # Escaped inert entities must be present
    expected_escaped_org = (
        "&lt;script&gt;alert(&#x27;org&#x27;)&lt;/script&gt; "
        "&amp; Plant &quot;A&quot; &#x27;Quote&#x27;"
    )
    assert expected_escaped_org in html_body
    assert "&lt;img src=x onerror=alert(&#x27;inviter&#x27;)&gt;" in html_body
    assert "&lt;b&gt;SUPERVISOR&lt;/b&gt; &amp; &lt;admin&gt;" in html_body


# ── 2. ORGANIZATION_SETUP_COMPLETED Tests ────────────────────────────────────


def test_organization_setup_completed_rendering(public_url: str) -> None:
    now = datetime(2026, 11, 24, 12, 0, 0, tzinfo=timezone.utc)
    data = OrganizationSetupCompletedTemplateData(
        event_version=2,
        organization_id=uuid4(),
        organization_name="Global Operations Inc.",
        initial_admin_email="lead.admin@global-ops.example.com",
        initial_admin_display_name="Elena Rostova",
        setup_completed_at=now,
    )

    subject, plain, html_body = render_organization_setup_email(
        data=data,
        public_url=public_url,
    )

    assert subject == "Organization setup completed: Global Operations Inc."
    assert "Hello Elena Rostova," in html_body
    assert "Hello Elena Rostova," in plain
    assert "Global Operations Inc." in html_body
    assert "lead.admin@global-ops.example.com" in html_body
    assert f"{public_url}/login" in plain
    assert f"{public_url}/login" in html_body
    assert "Sign In to MaintOps" in html_body
    assert "Next steps for your organization" in html_body


def test_organization_setup_completed_generic_greeting(public_url: str) -> None:
    """Verify fallback to generic greeting when administrator display name is None."""
    data = OrganizationSetupCompletedTemplateData(
        event_version=2,
        organization_id=uuid4(),
        organization_name="Acme Corp",
        initial_admin_email="admin@acme.example.com",
        initial_admin_display_name=None,
        setup_completed_at=datetime.now(timezone.utc),
    )

    _subj, plain, html_body = render_organization_setup_email(
        data=data,
        public_url=public_url,
    )

    expected_p = (
        '<p style="margin-top: 0; font-size: 16px; font-weight: 600; color: #0f172a;">Hello,</p>'
    )
    assert expected_p in html_body
    assert "Hello,\n\nYour organization setup" in plain


def test_organization_setup_completed_html_escaping(public_url: str) -> None:
    """Verify XSS strings in organization setup are escaped."""
    data = OrganizationSetupCompletedTemplateData(
        event_version=2,
        organization_id=uuid4(),
        organization_name="<script>alert('pwn')</script> & Facilities",
        initial_admin_email="admin@pwn.example.com",
        initial_admin_display_name='<b>Admin</b> "Chief"',
        setup_completed_at=datetime.now(timezone.utc),
    )

    _subj, _plain, html_body = render_organization_setup_email(
        data=data,
        public_url=public_url,
    )

    assert "<script>" not in html_body
    assert "<b>Admin</b>" not in html_body
    assert "&lt;script&gt;alert(&#x27;pwn&#x27;)&lt;/script&gt; &amp; Facilities" in html_body
    assert "&lt;b&gt;Admin&lt;/b&gt; &quot;Chief&quot;" in html_body


# ── 3. USER_WELCOME Tests ────────────────────────────────────────────────────


def test_user_welcome_rendering_personalized(public_url: str) -> None:
    data = UserWelcomeTemplateData(
        event_version=2,
        user_id=uuid4(),
        organization_id=uuid4(),
        organization_name="Starlight Energy",
        recipient_email="marcus@starlight.example.com",
        display_name="Marcus Vance",
        activated_at=datetime.now(timezone.utc),
    )

    subject, plain, html_body = render_user_welcome_email(
        data=data,
        public_url=public_url,
    )

    assert subject == "Welcome to MaintOps - Starlight Energy"
    assert "Hello Marcus Vance," in html_body
    assert "Hello Marcus Vance," in plain
    assert "Starlight Energy" in html_body
    assert "marcus@starlight.example.com" in html_body
    assert f"{public_url}/login" in plain
    assert f"{public_url}/login" in html_body
    assert "Sign In to MaintOps" in html_body
    assert "token" not in html_body.lower()


def test_user_welcome_generic_greeting(public_url: str) -> None:
    """Verify generic greeting when user display name is None."""
    data = UserWelcomeTemplateData(
        event_version=2,
        user_id=uuid4(),
        organization_id=uuid4(),
        organization_name="Starlight Energy",
        recipient_email="user@starlight.example.com",
        display_name=None,
        activated_at=datetime.now(timezone.utc),
    )

    _subj, plain, html_body = render_user_welcome_email(
        data=data,
        public_url=public_url,
    )

    expected_p = (
        '<p style="margin-top: 0; font-size: 16px; font-weight: 600; color: #0f172a;">Hello,</p>'
    )
    assert expected_p in html_body
    assert "Hello,\n\nWelcome to MaintOps!" in plain


def test_user_welcome_html_escaping(public_url: str) -> None:
    """Verify XSS strings in user welcome are escaped."""
    data = UserWelcomeTemplateData(
        event_version=2,
        user_id=uuid4(),
        organization_id=uuid4(),
        organization_name="<script>alert(1)</script> & Co",
        recipient_email="xss@example.com",
        display_name="<svg onload=alert(2)>",
        activated_at=datetime.now(timezone.utc),
    )

    _subj, _plain, html_body = render_user_welcome_email(
        data=data,
        public_url=public_url,
    )

    assert "<script>" not in html_body
    assert "<svg onload" not in html_body
    assert "&lt;script&gt;alert(1)&lt;/script&gt; &amp; Co" in html_body
    assert "&lt;svg onload=alert(2)&gt;" in html_body


# ── 4. URL Validation & Security Tests ───────────────────────────────────────


def test_public_url_validation_invalid_scheme() -> None:
    with pytest.raises(TemplateRenderingError) as exc_info:
        validate_and_build_public_url(
            base_url="ftp://invalid.example.com",
            path="/login",
        )
    assert "Must be an absolute HTTP or HTTPS URL" in str(exc_info.value)


def test_public_url_validation_production_https_enforcement() -> None:
    with pytest.raises(TemplateRenderingError) as exc_info:
        validate_and_build_public_url(
            base_url="http://insecure.example.com",
            path="/login",
            is_production=True,
        )
    assert "Production environment requires HTTPS" in str(exc_info.value)


def test_public_url_validation_valid_production_https() -> None:
    url = validate_and_build_public_url(
        base_url="https://cmms.enterprise.com",
        path="/login",
        is_production=True,
    )
    assert url == "https://cmms.enterprise.com/login"


def test_public_url_preserves_clean_paths_and_params() -> None:
    url = validate_and_build_public_url(
        base_url="https://cmms.example.com/app/",
        path="/invitations/accept/",
        query_params={"token": "abc 123", "ref": "email"},
    )
    assert url == "https://cmms.example.com/app/invitations/accept?token=abc%20123&ref=email"


# ── 5. Central Router (render_notification_email) & Validation Tests ──────────


def test_render_notification_email_dispatch_all_templates(sample_key: bytes) -> None:
    """Verify central router dispatches to appropriate renderer for each template code."""
    # 1. TEST_SMOKE_PROBE
    subj, _plain, _html = render_notification_email(
        template_code="TEST_SMOKE_PROBE",
        payload={"probe_id": "test-p1"},
        public_url="http://localhost:8080",
    )
    assert "[test-p1]" in subj

    # 2. ORGANIZATION_SETUP_COMPLETED
    setup_payload = {
        "event_version": 2,
        "organization_id": str(uuid4()),
        "organization_name": "Test Plant",
        "initial_admin_email": "admin@plant.example.com",
        "initial_admin_display_name": "Chief",
        "setup_completed_at": datetime.now(timezone.utc).isoformat(),
    }
    subj2, _plain2, _html2 = render_notification_email(
        template_code=TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED,
        payload=setup_payload,
        public_url="http://localhost:8080",
    )
    assert "Test Plant" in subj2

    # 3. USER_WELCOME
    welcome_payload = {
        "event_version": 2,
        "user_id": str(uuid4()),
        "organization_id": str(uuid4()),
        "organization_name": "Test Plant",
        "recipient_email": "user@plant.example.com",
        "display_name": "Sam",
        "activated_at": datetime.now(timezone.utc).isoformat(),
    }
    subj3, _plain3, _html3 = render_notification_email(
        template_code=TEMPLATE_CODE_USER_WELCOME,
        payload=welcome_payload,
        public_url="http://localhost:8080",
    )
    assert "Welcome to MaintOps" in subj3

    # 4. USER_INVITATION
    inv_id = uuid4()
    evt_id = uuid4()
    enc = encrypt_invitation_token(
        token="token_dispatch_123",
        key_bytes=sample_key,
        invitation_id=inv_id,
        event_id=evt_id,
    )
    invite_payload = {
        "event_version": 2,
        "event_id": str(evt_id),
        "invitation_id": str(inv_id),
        "organization_id": str(uuid4()),
        "organization_name": "Test Plant",
        "recipient_email": "invitee@plant.example.com",
        "inviter_display_name": "Director",
        "roles": ["ENGINEER"],
        "expires_at": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
        "encrypted_token": enc.model_dump(),
    }
    subj4, _plain4, _html4 = render_notification_email(
        template_code=TEMPLATE_CODE_USER_INVITATION,
        payload=invite_payload,
        public_url="http://localhost:8080",
        key_bytes=sample_key,
    )
    assert "Invitation to join Test Plant" in subj4


def test_render_notification_email_unsupported_template() -> None:
    with pytest.raises(TemplateRenderingError) as exc_info:
        render_notification_email(
            template_code="UNSUPPORTED_RANDOM_CODE",
            payload={},
            public_url="http://localhost:8080",
        )
    assert "Unsupported or unknown template code" in str(exc_info.value)


def test_render_notification_email_v1_version_rejected() -> None:
    """Verify v1 payload is safely rejected with InvalidTemplateDataError."""
    setup_v1_payload = {
        "event_version": 1,  # Version 1 is not supported by v2 template models
        "organization_id": str(uuid4()),
        "organization_name": "Legacy Plant",
        "initial_admin_email": "admin@legacy.example.com",
        "setup_completed_at": datetime.now(timezone.utc).isoformat(),
    }
    with pytest.raises(InvalidTemplateDataError):
        render_notification_email(
            template_code=TEMPLATE_CODE_ORGANIZATION_SETUP_COMPLETED,
            payload=setup_v1_payload,
            public_url="http://localhost:8080",
        )


def test_user_invitation_requires_key_bytes() -> None:
    """Verify attempting to render USER_INVITATION without key raises TemplateRenderingError."""
    with pytest.raises(TemplateRenderingError) as exc_info:
        render_notification_email(
            template_code=TEMPLATE_CODE_USER_INVITATION,
            payload={},
            public_url="http://localhost:8080",
            key_bytes=None,
        )
    assert "Encryption key material" in str(exc_info.value)


def test_no_raw_token_in_captured_logs(
    sample_key: bytes, public_url: str, caplog: pytest.LogCaptureFixture
) -> None:
    """Verify sensitive token plaintext never appears in any log emitted during rendering."""
    caplog.set_level(logging.DEBUG)
    token = "secret_raw_token_must_not_leak_in_logs_777"
    inv_id = uuid4()
    evt_id = uuid4()

    encrypted = encrypt_invitation_token(
        token=token,
        key_bytes=sample_key,
        invitation_id=inv_id,
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id,
        organization_name="Confidential Plant",
        recipient_email="audit@example.com",
        inviter_display_name="Auditor",
        roles=[],
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
        encrypted_token=encrypted,
    )

    render_user_invitation_email(
        data=data,
        public_url=public_url,
        key_bytes=sample_key,
    )

    # Check all captured log output
    full_log_text = caplog.text
    assert token not in full_log_text
    assert f"token={token}" not in full_log_text


def test_user_invitation_rendering_with_keyring_rotation(
    sample_key: bytes,
    public_url: str,
) -> None:
    """Verify invitation encrypted with old key (kid='k_old') is decrypted using keyring."""
    import secrets

    old_key = secrets.token_bytes(32)
    token = "token_from_rotated_key_999"
    inv_id = uuid4()
    evt_id = uuid4()

    encrypted = encrypt_invitation_token(
        token=token,
        key_bytes=old_key,
        kid="k_old",
        invitation_id=inv_id,
        event_id=evt_id,
    )

    data = UserInvitationTemplateData(
        event_version=2,
        event_id=evt_id,
        invitation_id=inv_id,
        organization_name="Rotated Plant",
        recipient_email="rotate@example.com",
        inviter_display_name="Admin",
        roles=[],
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
        encrypted_token=encrypted,
    )

    keyring = {"k_old": old_key}
    _subject, plain, html = render_notification_email(
        template_code=TEMPLATE_CODE_USER_INVITATION,
        payload=data.model_dump(),
        public_url=public_url,
        key_bytes=sample_key,  # current active key
        expected_kid="k1",
        keyring=keyring,
    )
    assert f"token={token}" in plain
    assert f"token={token}" in html

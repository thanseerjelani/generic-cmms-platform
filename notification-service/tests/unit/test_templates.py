"""Unit tests for Phase 5 test-smoke template rendering and isolation."""

from __future__ import annotations

from app.templates.test_smoke import (
    SMOKE_TEST_DEFAULT_RECIPIENT,
    SMOKE_TEST_HTML_BODY,
    SMOKE_TEST_PLAIN_BODY,
    SMOKE_TEST_SUBJECT,
    SMOKE_TEST_TEMPLATE_CODE,
    render_smoke_test_email,
)


def test_smoke_template_constants() -> None:
    """Verify smoke test probe constants adhere to isolation requirements."""
    assert SMOKE_TEST_TEMPLATE_CODE == "TEST_SMOKE_PROBE"
    assert SMOKE_TEST_DEFAULT_RECIPIENT == "smoke-test@generic-cmms.local"
    assert "MaintOps SMTP Integration Test" in SMOKE_TEST_SUBJECT

    # Verify absence of business URLs, tokens, or credentials
    for body in (SMOKE_TEST_PLAIN_BODY, SMOKE_TEST_HTML_BODY):
        assert "http://" not in body
        assert "https://" not in body
        assert "token" not in body.lower()
        assert "password" not in body.lower()
        assert "invitation" not in body.lower()


def test_render_smoke_test_email_default() -> None:
    """Verify standard rendering without payload."""
    subject, plain, html = render_smoke_test_email()
    assert subject == SMOKE_TEST_SUBJECT
    assert plain == SMOKE_TEST_PLAIN_BODY
    assert html == SMOKE_TEST_HTML_BODY


def test_render_smoke_test_email_with_probe_id() -> None:
    """Verify probe_id annotation in subject when payload provides it."""
    subject, plain, html = render_smoke_test_email(payload={"probe_id": "probe-9876"})
    assert "[probe-9876]" in subject
    assert plain == SMOKE_TEST_PLAIN_BODY
    assert html == SMOKE_TEST_HTML_BODY

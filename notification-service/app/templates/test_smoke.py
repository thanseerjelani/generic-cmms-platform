"""Test-only smoke probe template for Phase 5 SMTP transport verification.

This template is strictly isolated from production and business notification templates:
- Template code: TEST_SMOKE_PROBE
- Contains NO sensitive tenant data, business URLs, invitation tokens, or passwords.
- Designed solely for end-to-end integration and smoke delivery testing.
"""

from __future__ import annotations

from typing import Any

SMOKE_TEST_TEMPLATE_CODE: str = "TEST_SMOKE_PROBE"
SMOKE_TEST_DEFAULT_RECIPIENT: str = "smoke-test@generic-cmms.local"
SMOKE_TEST_SUBJECT: str = "MaintOps SMTP Integration Test"
SMOKE_TEST_PLAIN_BODY: str = (
    "This is a local SMTP integration smoke test from MaintOps Notification Service.\n\n"
    "Status: Verification probe\n"
    "Environment: Local Development\n\n"
    "No business notification or action is required."
)
SMOKE_TEST_HTML_BODY: str = (
    "<!DOCTYPE html>"
    "<html>"
    "<head><meta charset='utf-8'></head>"
    "<body style='font-family: sans-serif; line-height: 1.5; color: #1e293b; padding: 20px;'>"
    "<div style='max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; "
    "border-radius: 8px; padding: 24px;'>"
    "<h2 style='color: #0f172a; margin-top: 0;'>MaintOps SMTP Integration Test</h2>"
    "<p>This is a local SMTP integration smoke test from MaintOps Notification Service.</p>"
    "<div style='background-color: #f1f5f9; padding: 12px 16px; border-radius: 6px; "
    "font-family: monospace; font-size: 14px;'>"
    "Status: Verification probe<br>"
    "Environment: Local Development"
    "</div>"
    "<p style='color: #64748b; font-size: 13px; margin-top: 24px; margin-bottom: 0;'>"
    "No business notification or action is required."
    "</p>"
    "</div>"
    "</body>"
    "</html>"
)


def render_smoke_test_email(payload: dict[str, Any] | None = None) -> tuple[str, str, str]:
    """Render the test smoke probe email.

    Returns:
        tuple of (subject, plain_text, html_body)
    """
    subject = SMOKE_TEST_SUBJECT
    plain_text = SMOKE_TEST_PLAIN_BODY
    html_body = SMOKE_TEST_HTML_BODY

    # Optional test metadata annotation if provided in test payload
    if payload and "probe_id" in payload:
        probe_id = str(payload["probe_id"])
        subject = f"{SMOKE_TEST_SUBJECT} [{probe_id}]"

    return subject, plain_text, html_body

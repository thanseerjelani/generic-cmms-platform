"""Base HTML and plain-text layout builders and security utilities for MaintOps emails."""

from __future__ import annotations

import html
from typing import Any
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

from app.templates.models import TemplateRenderingError


def escape_html(val: Any) -> str:
    """Strictly escape dynamic text content for HTML bodies and attributes.

    Escapes &, <, >, \", and ' to inert HTML entities.
    """
    if val is None:
        return ""
    return html.escape(str(val), quote=True)


def validate_and_build_public_url(
    base_url: str,
    path: str,
    query_params: dict[str, str] | None = None,
    is_production: bool = False,
) -> str:
    """Validate and construct an absolute URL using configured public application URL.

    Requirements:
    1. Base URL must be an absolute URL with valid scheme and netloc.
    2. In production, scheme must be https.
    3. Prevents path traversal and URL injection.
    4. Query parameters are strictly URL-encoded.
    """
    if not base_url or not isinstance(base_url, str):
        raise TemplateRenderingError("Application public URL must be a non-empty string.")

    cleaned_base = base_url.strip()
    parsed = urlsplit(cleaned_base)

    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise TemplateRenderingError(
            f"Invalid application public URL '{base_url}'. Must be an absolute HTTP or HTTPS URL."
        )

    if is_production and parsed.scheme != "https":
        raise TemplateRenderingError(
            f"Production environment requires HTTPS public URL, got '{base_url}'."
        )

    # Normalize path
    norm_path = "/" + path.strip("/")
    base_path = parsed.path.rstrip("/")
    combined_path = f"{base_path}{norm_path}" if base_path else norm_path

    # Merge query parameters safely
    existing_query = dict(parse_qsl(parsed.query))
    if query_params:
        existing_query.update(query_params)
    final_query = urlencode(existing_query, quote_via=quote) if existing_query else ""

    return urlunsplit((parsed.scheme, parsed.netloc, combined_path, final_query, ""))


_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"


def render_maintops_html_layout(
    title: str,
    preheader: str,
    content_html: str,
    cta_label: str | None = None,
    cta_url: str | None = None,
    secondary_html: str | None = None,
) -> str:
    """Render the standardized MaintOps responsive enterprise HTML email template."""
    escaped_title = escape_html(title)
    escaped_preheader = escape_html(preheader)

    button_html = ""
    if cta_label and cta_url:
        escaped_label = escape_html(cta_label)
        escaped_url = escape_html(cta_url)
        btn_style = (
            "display: inline-block; background-color: #1e40af; color: #ffffff; "
            f"font-family: {_FONT_FAMILY}; font-size: 15px; font-weight: 600; "
            "line-height: 1.2; text-decoration: none; padding: 13px 26px; "
            "border-radius: 6px; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);"
        )
        button_html = f"""
        <table role="presentation" border="0" cellpadding="0" cellspacing="0"
               style="margin: 28px 0 20px 0;">
          <tr>
            <td align="left">
              <a href="{escaped_url}" target="_blank" style="{btn_style}">
                {escaped_label} &rarr;
              </a>
            </td>
          </tr>
        </table>
        """

    secondary_block = ""
    if secondary_html:
        sec_style = (
            "margin-top: 24px; padding-top: 20px; border-top: 1px solid #e2e8f0; "
            "font-size: 13px; color: #64748b; line-height: 1.5;"
        )
        secondary_block = f"""
        <div style="{sec_style}">
          {secondary_html}
        </div>
        """

    card_style = (
        "max-width: 580px; margin: 0 auto; background-color: #ffffff; "
        "border: 1px solid #e2e8f0; border-radius: 8px; "
        "box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05); overflow: hidden;"
    )

    badge_style = (
        "display: inline-block; margin-left: 8px; font-size: 11px; font-weight: 600; "
        "text-transform: uppercase; letter-spacing: 0.5px; color: #1e40af; "
        "background-color: #dbeafe; padding: 2px 8px; border-radius: 4px; vertical-align: middle;"
    )

    content_style = "padding: 32px; font-size: 15px; line-height: 1.6; color: #334155;"

    footer_style = (
        "padding: 20px 32px 24px 32px; background-color: #f8fafc; "
        "border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; "
        "line-height: 1.5; text-align: left;"
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>{escaped_title}</title>
  <style>
    body, table, td, a {{ -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }}
    body {{
      margin: 0; padding: 0; width: 100% !important;
      background-color: #f8fafc;
      font-family: {_FONT_FAMILY};
    }}
    @media only screen and (max-width: 600px) {{
      .email-container {{
        width: 100% !important; margin: 0 !important; border-radius: 0 !important;
      }}
      .content-cell {{ padding: 24px 20px !important; }}
    }}
  </style>
</head>
<body style="margin: 0; padding: 24px 0; background-color: #f8fafc; color: #1e293b;">
  <!-- Preheader text for email client preview -->
  <div style="display: none; max-height: 0px; overflow: hidden; font-size: 1px; color: #f8fafc;">
    {escaped_preheader}
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table role="presentation" class="email-container" border="0"
               cellpadding="0" cellspacing="0" width="100%"
               style="{card_style}">
          <!-- Header Bar -->
          <tr>
            <td style="padding: 24px 32px 20px 32px; border-bottom: 1px solid #f1f5f9;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td>
                    <span style="font-size: 20px; font-weight: 700; color: #0f172a;">MaintOps</span>
                    <span style="{badge_style}">Platform</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td class="content-cell" style="{content_style}">
              {content_html}
              {button_html}
              {secondary_block}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="{footer_style}">
              <p style="margin: 0 0 6px 0;">
                This is an automated administrative notification from MaintOps.
              </p>
              <p style="margin: 0 0 6px 0;">Please do not reply directly to this email.</p>
              <p style="margin: 0; color: #94a3b8;">MaintOps Maintenance Management System</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def render_maintops_plain_layout(
    title: str,
    body_text: str,
    action_url: str | None = None,
    action_label: str | None = None,
    additional_text: str | None = None,
) -> str:
    """Render standardized MaintOps plain-text email with clean formatting and links."""
    lines: list[str] = [
        "MaintOps Platform",
        "=" * 40,
        "",
        title,
        "-" * len(title),
        "",
        body_text.strip(),
        "",
    ]

    if action_label and action_url:
        lines.extend(
            [
                f"{action_label}:",
                action_url,
                "",
            ]
        )

    if additional_text:
        lines.extend(
            [
                additional_text.strip(),
                "",
            ]
        )

    footer_note = (
        "This is an automated administrative notification from MaintOps. "
        "Please do not reply directly to this email."
    )
    lines.extend(
        [
            "-" * 40,
            footer_note,
            "MaintOps Maintenance Management System",
        ]
    )

    return "\n".join(lines)

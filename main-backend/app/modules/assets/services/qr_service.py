"""Generate printable Asset QR PNGs with MaintOps branding, asset name/code, and bulk ZIP export."""

from __future__ import annotations

import io
import re
import zipfile
from collections import defaultdict
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import qrcode
from PIL import Image, ImageDraw, ImageFont
from qrcode.constants import ERROR_CORRECT_H

# Project MaintOps logo only — same asset used by web-frontend MaintOpsLogo.
_LOGO_PATH = (
    Path(__file__).resolve().parents[3] / "static" / "branding" / "maintops-logo-2.png"
)


def _load_font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Load a crisp TrueType font if available, falling back to Pillow's default."""
    candidates = (
        ["arialbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"]
        if bold
        else ["arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"]
    )
    for name in candidates:
        try:
            return ImageFont.truetype(name, size=size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def sanitize_filename_part(value: str, *, max_length: int = 48) -> str:
    """Sanitize a string for safe ZIP folder/file naming."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", value.strip()).strip("_")
    return (cleaned or "item")[:max_length]


def build_asset_scan_url(*, public_base_url: str, asset_code: str) -> str:
    """Build the public scan URL encoded into the QR payload."""
    base = public_base_url.rstrip("/")
    return f"{base}/a/{asset_code.strip()}"


def generate_asset_qr_png(
    *,
    scan_url: str,
    asset_name: str | None = None,
    asset_code: str | None = None,
    box_size: int = 12,
    border: int = 2,
) -> bytes:
    """Return a PNG QR code for ``scan_url`` with MaintOps logo and optional asset label."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_H,
        box_size=box_size,
        border=border,
    )
    qr.add_data(scan_url)
    qr.make(fit=True)

    qr_img = qr.make_image(fill_color="#0f172a", back_color="white").convert("RGBA")

    if _LOGO_PATH.is_file():
        logo = Image.open(_LOGO_PATH).convert("RGBA")
        # Logo occupies ~22% of QR width so modules remain scannable.
        logo_max = max(48, int(qr_img.size[0] * 0.22))
        logo.thumbnail((logo_max, logo_max), Image.Resampling.LANCZOS)

        # White pad behind logo for contrast on dense modules.
        pad = 8
        badge_size = (logo.size[0] + pad * 2, logo.size[1] + pad * 2)
        badge = Image.new("RGBA", badge_size, (255, 255, 255, 255))
        badge.paste(logo, (pad, pad), logo)

        pos = (
            (qr_img.size[0] - badge.size[0]) // 2,
            (qr_img.size[1] - badge.size[1]) // 2,
        )
        qr_img.paste(badge, pos, badge)

    if asset_name or asset_code:
        width, qr_height = qr_img.size
        footer_height = 96
        canvas = Image.new("RGBA", (width, qr_height + footer_height), (255, 255, 255, 255))
        canvas.paste(qr_img, (0, 0))
        draw = ImageDraw.Draw(canvas)

        name_font = _load_font(22, bold=True)
        code_font = _load_font(15, bold=True)
        brand_font = _load_font(16, bold=True)

        y_cursor = qr_height + 6
        if asset_name:
            display_name = asset_name.strip()
            if len(display_name) > 32:
                display_name = display_name[:29].rstrip() + "..."
            bbox = draw.textbbox((0, 0), display_name, font=name_font)
            text_w = bbox[2] - bbox[0]
            draw.text(((width - text_w) // 2, y_cursor), display_name, fill="#0f172a", font=name_font)
            y_cursor += 30

        if asset_code:
            display_code = asset_code.strip()
            bbox = draw.textbbox((0, 0), display_code, font=code_font)
            text_w = bbox[2] - bbox[0]
            draw.text(((width - text_w) // 2, y_cursor), display_code, fill="#475569", font=code_font)
            y_cursor += 24

        brand_text = "MAINTOPS"
        bbox = draw.textbbox((0, 0), brand_text, font=brand_font)
        brand_w = bbox[2] - bbox[0]
        draw.text(((width - brand_w) // 2, y_cursor + 2), brand_text, fill="#1e3a8a", font=brand_font)

        qr_img = canvas

    buffer = io.BytesIO()
    qr_img.convert("RGB").save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def build_bulk_qr_zip(*, assets: Sequence[Any], public_base_url: str) -> bytes:
    """Package all asset QR PNGs into a category-organized ZIP archive."""
    grouped: dict[str, list[Any]] = defaultdict(list)
    for asset in assets:
        cat_name = getattr(getattr(asset, "category", None), "name", None) or "Unassigned"
        grouped[cat_name].append(asset)

    sorted_categories = sorted(grouped.keys(), key=lambda c: (c != "Unassigned", c.lower()))

    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for cat_idx, cat_name in enumerate(sorted_categories, start=1):
            folder_name = f"asset_qr_codes/{cat_idx:02d}__{sanitize_filename_part(cat_name)}"
            cat_assets = sorted(
                grouped[cat_name],
                key=lambda a: (getattr(a, "asset_code", ""), getattr(a, "name", "")),
            )
            for item_idx, asset in enumerate(cat_assets, start=1):
                scan_url = build_asset_scan_url(
                    public_base_url=public_base_url,
                    asset_code=asset.asset_code,
                )
                png_bytes = generate_asset_qr_png(
                    scan_url=scan_url,
                    asset_name=asset.name,
                    asset_code=asset.asset_code,
                )
                safe_code = sanitize_filename_part(asset.asset_code)
                safe_name = sanitize_filename_part(asset.name)
                filename = f"{folder_name}/{item_idx:02d}_{safe_code}_{safe_name}.png"
                zf.writestr(filename, png_bytes)

    return zip_buffer.getvalue()

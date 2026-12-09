"""Unauthenticated Asset QR scan endpoints.

Basic machine identity is public so field staff can scan a pasted label without
logging in. Maintenance actions remain behind authenticated routes.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response

from app.core.config import get_settings
from app.modules.assets.dependencies import get_asset_service
from app.modules.assets.schemas.public_asset import PublicAssetOut
from app.modules.assets.services.asset_service import AssetService
from app.modules.assets.services.qr_service import generate_asset_qr_png

router = APIRouter(prefix="/public/assets", tags=["Public Assets"])


@router.get(
    "/{asset_code}",
    response_model=PublicAssetOut,
    summary="Get public asset by code",
    description=(
        "Return basic asset identity for a QR scan landing page. "
        "Does not require authentication. Archived assets return 404."
    ),
)
async def get_public_asset(
    asset_code: Annotated[str, Path(min_length=1, max_length=40)],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> PublicAssetOut:
    """Resolve a globally unique asset code to a public identity payload."""
    settings = get_settings()
    return await service.get_public_asset_by_code(
        asset_code,
        public_base_url=settings.cmms_public_url,
    )


@router.get(
    "/{asset_code}/qr.png",
    summary="Download asset QR PNG",
    description=(
        "Generate a printable QR PNG for the asset scan URL with the MaintOps "
        "logo centered. Does not require authentication."
    ),
    responses={200: {"content": {"image/png": {}}}},
)
async def get_public_asset_qr_png(
    asset_code: Annotated[str, Path(min_length=1, max_length=40)],
    service: Annotated[AssetService, Depends(get_asset_service)],
) -> Response:
    """Return a printable QR label PNG encoding the public scan URL."""
    settings = get_settings()
    public = await service.get_public_asset_by_code(
        asset_code,
        public_base_url=settings.cmms_public_url,
    )
    png = generate_asset_qr_png(scan_url=public.scan_url)
    filename = f"{public.asset_code}-qr.png"
    return Response(
        content=png,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

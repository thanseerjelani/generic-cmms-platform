"""Internal HTTP client for verifying delivery eligibility with Main Backend."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from uuid import UUID

import httpx

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DeliveryStatusResult:
    """Result of an internal delivery status verification check."""

    is_eligible: bool
    status: str
    rejection_reason: str | None = None
    is_transient_failure: bool = False


class InternalDeliveryStatusClient:
    """Client for calling Main Backend's /internal/invitations/{id}/delivery-status."""

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:8000",
        api_key: str | None = None,
        timeout: float = 5.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key or "dev-internal-service-key-change-in-production"
        self.timeout = timeout

    async def verify_invitation_delivery(
        self,
        invitation_id: UUID | str,
        event_id: UUID | str | None = None,
    ) -> DeliveryStatusResult:
        """Query Main Backend to check if the invitation is still eligible for delivery."""
        url = f"{self.base_url}/internal/invitations/{invitation_id}/delivery-status"
        params: dict[str, str] = {}
        if event_id is not None:
            params["event_id"] = str(event_id)

        headers = {
            "X-Internal-Service-Key": self.api_key,
            "Accept": "application/json",
        }

        max_attempts = 2
        for attempt in range(1, max_attempts + 1):
            try:
                async with httpx.AsyncClient(timeout=self.timeout) as client:
                    response = await client.get(url, params=params, headers=headers)

                if response.status_code == 200:
                    data = response.json()
                    return DeliveryStatusResult(
                        is_eligible=bool(data.get("is_eligible_for_delivery", False)),
                        status=str(data.get("status", "UNKNOWN")),
                        rejection_reason=data.get("rejection_reason"),
                        is_transient_failure=False,
                    )
                elif response.status_code in {401, 403}:
                    logger.error(
                        "Internal delivery status client authentication failed (status %d).",
                        response.status_code,
                    )
                    return DeliveryStatusResult(
                        is_eligible=False,
                        status="UNAUTHORIZED",
                        rejection_reason="INTERNAL_AUTH_FAILURE",
                        is_transient_failure=True,
                    )
                elif response.status_code == 404:
                    return DeliveryStatusResult(
                        is_eligible=False,
                        status="NOT_FOUND",
                        rejection_reason="NOT_FOUND",
                        is_transient_failure=False,
                    )
                elif 500 <= response.status_code < 600:
                    logger.warning(
                        "Main Backend internal status check returned 5xx (attempt %d/%d): %d",
                        attempt,
                        max_attempts,
                        response.status_code,
                    )
                    if attempt == max_attempts:
                        return DeliveryStatusResult(
                            is_eligible=False,
                            status="SERVER_ERROR",
                            rejection_reason=f"MB_HTTP_{response.status_code}",
                            is_transient_failure=True,
                        )
                else:
                    return DeliveryStatusResult(
                        is_eligible=False,
                        status=f"HTTP_{response.status_code}",
                        rejection_reason=f"UNEXPECTED_STATUS_{response.status_code}",
                        is_transient_failure=False,
                    )
            except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
                logger.warning(
                    "Network error verifying delivery status for %s (attempt %d/%d): %s",
                    invitation_id,
                    attempt,
                    max_attempts,
                    exc,
                )
                if attempt == max_attempts:
                    return DeliveryStatusResult(
                        is_eligible=False,
                        status="NETWORK_ERROR",
                        rejection_reason="MAIN_BACKEND_UNREACHABLE",
                        is_transient_failure=True,
                    )

        return DeliveryStatusResult(
            is_eligible=False,
            status="UNKNOWN",
            rejection_reason="UNKNOWN",
            is_transient_failure=True,
        )

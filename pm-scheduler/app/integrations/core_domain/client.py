"""Authenticated HTTP client for Core backend internal PM endpoints.

Communicates exclusively over ``main-backend``'s ``/internal/pm/*`` contract
using ``X-Internal-Service-Key`` and forwarding the caller's Bearer token via
``X-User-Authorization``. Never logs tokens or internal service keys.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

import httpx
import structlog
from pydantic import BaseModel, Field

from app.core.config import PmSettings
from app.core.exceptions import (
    AuthenticationError,
    AuthorizationError,
    ServiceUnavailableError,
)

logger = structlog.get_logger(__name__)


class CoreAuthContext(BaseModel):
    """Authoritative caller context returned by Core ``/internal/pm/authorize``."""

    authorized: bool
    status_code: int
    error_code: str | None = None
    message: str | None = None
    user_id: UUID | None = None
    organization_id: UUID | None = None
    user_full_name: str | None = None
    organization_timezone: str | None = None
    working_days: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5])
    effective_permissions: list[str] = Field(default_factory=list)
    team_ids: list[UUID] = Field(default_factory=list)
    is_globally_location_scoped: bool = True
    visibility_scope: Literal["ORG_SCOPED", "ASSIGNED_ONLY"] = "ASSIGNED_ONLY"
    accessible_asset_ids: list[UUID] | None = None
    archived_asset_ids: list[UUID] = Field(default_factory=list)


class CoreCheckpointSnapshot(BaseModel):
    """Immutable published checkpoint definition returned by Core."""

    template_group_id: UUID
    group_catalog_id: UUID
    group_name_snapshot: str
    group_display_order: int
    template_checkpoint_id: UUID
    code: str
    prompt_snapshot: str
    response_type: str
    is_required: bool
    display_order: int
    instructions: str | None = None
    unit: str | None = None
    expected_value: str | None = None


class CoreTemplateVersionSnapshot(BaseModel):
    """Immutable published checklist template version returned by Core."""

    template_id: UUID
    template_code: str
    template_name: str
    version_id: UUID
    version_number: int
    content_hash: str
    checkpoints: list[CoreCheckpointSnapshot]


class CoreAssetValidation(BaseModel):
    """Per-asset eligibility & IANA timezone decision returned by Core."""

    asset_id: UUID
    eligible: bool
    error_code: str | None = None
    error_message: str | None = None
    asset_code: str | None = None
    asset_name: str | None = None
    location_id: UUID | None = None
    resolved_timezone: str | None = None
    timezone_source: Literal[
        "ASSET_LOCATION", "ANCESTOR_LOCATION", "ORGANIZATION_FALLBACK"
    ] | None = None


class CoreAssignmentValidationResult(BaseModel):
    """Complete Core response from ``/internal/pm/validate-assignment``."""

    auth: CoreAuthContext
    template_valid: bool = False
    template_error_code: str | None = None
    template_error: str | None = None
    template_snapshot: CoreTemplateVersionSnapshot | None = None
    template_snapshots: list[CoreTemplateVersionSnapshot] = Field(default_factory=list)
    assignee_valid: bool = False
    assignee_error_code: str | None = None
    assignee_error: str | None = None
    assignee_display_name: str | None = None
    assets: list[CoreAssetValidation] = Field(default_factory=list)


class CoreAssetLocationItem(BaseModel):
    """Resolved location snapshot for one organization asset."""

    asset_id: UUID
    location_id: UUID | None = None


class CoreResolveAssetLocationsResult(BaseModel):
    """Combined Core response from ``/internal/pm/resolve-asset-locations``."""

    auth: CoreAuthContext
    asset_locations: list[CoreAssetLocationItem] = Field(default_factory=list)
    matching_location_ids: list[UUID] | None = None


class CorePmWorkOrderLookupResult(BaseModel):
    """Authoritative Core Work Order state returned by ``/internal/work-orders/pm-lookup``."""

    found: bool
    work_order_id: UUID | None = None
    work_order_number: str | None = None
    status: str | None = None
    requires_verification: bool | None = None
    verified_at: datetime | None = None
    closed_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    idempotency_key: str | None = None
    created_at: datetime | None = None
    qualifying_milestone_reached: Literal["NONE", "VERIFIED", "CLOSED"] = "NONE"


class CoreNotificationRecipientsResult(BaseModel):
    """Resolved governance + assignee recipients returned by Core."""

    recipient_user_ids: list[UUID] = Field(default_factory=list)


def _raise_if_unauthorized(auth: CoreAuthContext) -> None:
    if auth.authorized and auth.user_id is not None and auth.organization_id is not None:
        return
    if auth.status_code == 401:
        raise AuthenticationError(auth.message or "Authentication required.")
    raise AuthorizationError(auth.message or "Caller is not authorized for this action.")


class CoreDomainClient:
    """Async internal HTTP client to ``main-backend``."""

    def __init__(
        self,
        settings: PmSettings,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = settings.main_backend_internal_url.rstrip("/")
        self._service_key = settings.internal_service_api_key
        self._timeout = settings.core_http_timeout_seconds
        self._transport = transport

    def _headers(self, user_authorization: str | None) -> dict[str, str]:
        headers = {"X-Internal-Service-Key": self._service_key}
        if user_authorization:
            headers["X-User-Authorization"] = user_authorization
        return headers

    async def _post(
        self,
        path: str,
        *,
        json_body: dict[str, object],
        user_authorization: str | None,
    ) -> dict[str, object]:
        try:
            async with httpx.AsyncClient(
                base_url=self._base_url,
                timeout=self._timeout,
                transport=self._transport,
            ) as client:
                response = await client.post(
                    path,
                    json=json_body,
                    headers=self._headers(user_authorization),
                )
        except httpx.HTTPError as exc:
            logger.error("Core backend internal call failed", path=path, error=type(exc).__name__)
            raise ServiceUnavailableError(
                "Core authorization/validation service is unavailable."
            ) from exc

        if response.status_code == 401:
            logger.error("Internal service key rejected by Core backend", path=path)
            raise ServiceUnavailableError("Internal service authentication with Core failed.")
        if response.status_code >= 500:
            logger.error(
                "Core backend internal error", path=path, status_code=response.status_code
            )
            raise ServiceUnavailableError("Core backend returned an internal error.")
        if response.status_code != 200:
            logger.warning(
                "Unexpected Core backend response", path=path, status_code=response.status_code
            )
            raise ServiceUnavailableError("Unexpected response from Core backend.")

        data = response.json()
        if not isinstance(data, dict):
            raise ServiceUnavailableError("Invalid JSON payload from Core backend.")
        return data

    async def authorize(
        self,
        *,
        user_authorization: str | None,
        required_permission: str,
    ) -> CoreAuthContext:
        """Delegate user token verification and permission evaluation to Core."""
        if not user_authorization:
            raise AuthenticationError("Missing Bearer authorization header.")
        raw = await self._post(
            "/internal/pm/authorize",
            json_body={"required_permission": required_permission},
            user_authorization=user_authorization,
        )
        auth = CoreAuthContext.model_validate(raw)
        _raise_if_unauthorized(auth)
        return auth

    async def validate_assignment(
        self,
        *,
        user_authorization: str | None,
        required_permission: str,
        checklist_template_version_id: UUID | None = None,
        checklist_template_version_ids: list[UUID] | None = None,
        assignee_type: str,
        assignee_user_id: UUID | None,
        assignee_team_id: UUID | None,
        asset_ids: list[UUID],
    ) -> CoreAssignmentValidationResult:
        """Validate caller auth, template version(s), assignee, assets, scope, and timezones."""
        if not user_authorization:
            raise AuthenticationError("Missing Bearer authorization header.")
        version_ids = list(checklist_template_version_ids or [])
        if (
            checklist_template_version_id is not None
            and checklist_template_version_id not in version_ids
        ):
            version_ids.insert(0, checklist_template_version_id)
        json_body: dict[str, object] = {
            "required_permission": required_permission,
            "assignee_type": assignee_type,
            "assignee_user_id": str(assignee_user_id) if assignee_user_id else None,
            "assignee_team_id": str(assignee_team_id) if assignee_team_id else None,
            "asset_ids": [str(aid) for aid in asset_ids],
        }
        if checklist_template_version_id is not None:
            json_body["checklist_template_version_id"] = str(checklist_template_version_id)
        if version_ids:
            json_body["checklist_template_version_ids"] = [str(vid) for vid in version_ids]
        raw = await self._post(
            "/internal/pm/validate-assignment",
            json_body=json_body,
            user_authorization=user_authorization,
        )
        result = CoreAssignmentValidationResult.model_validate(raw)
        if not result.template_snapshots and result.template_snapshot is not None:
            result.template_snapshots = [result.template_snapshot]
        _raise_if_unauthorized(result.auth)
        return result

    async def resolve_asset_locations(
        self,
        *,
        user_authorization: str | None,
        required_permission: str,
        asset_ids: list[UUID] | None = None,
        filter_location_id: UUID | None = None,
    ) -> CoreResolveAssetLocationsResult:
        """Resolve asset locations for legacy backfill and optional location subtree filtering."""
        if not user_authorization:
            raise AuthenticationError("Missing Bearer authorization header.")
        raw = await self._post(
            "/internal/pm/resolve-asset-locations",
            json_body={
                "required_permission": required_permission,
                "asset_ids": [str(aid) for aid in (asset_ids or [])],
                "filter_location_id": str(filter_location_id) if filter_location_id else None,
            },
            user_authorization=user_authorization,
        )
        result = CoreResolveAssetLocationsResult.model_validate(raw)
        _raise_if_unauthorized(result.auth)
        return result

    async def lookup_pm_work_order(
        self,
        *,
        organization_id: UUID,
        pm_occurrence_id: UUID,
    ) -> CorePmWorkOrderLookupResult:
        """Query Core for authoritative Work Order status during PM reconciliation."""
        raw = await self._post(
            "/internal/work-orders/pm-lookup",
            json_body={
                "organization_id": str(organization_id),
                "pm_occurrence_id": str(pm_occurrence_id),
            },
            user_authorization=None,
        )
        return CorePmWorkOrderLookupResult.model_validate(raw)

    async def resolve_notification_recipients(
        self,
        *,
        organization_id: UUID,
        assignee_type: str | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        exclude_user_id: UUID | None = None,
    ) -> CoreNotificationRecipientsResult:
        """Resolve active ADMIN, MANAGER, SUPERVISOR + assignee recipients from Core."""
        raw = await self._post(
            "/internal/pm/notification-recipients",
            json_body={
                "organization_id": str(organization_id),
                "assignee_type": assignee_type,
                "assignee_user_id": str(assignee_user_id) if assignee_user_id else None,
                "assignee_team_id": str(assignee_team_id) if assignee_team_id else None,
                "exclude_user_id": str(exclude_user_id) if exclude_user_id else None,
            },
            user_authorization=None,
        )
        return CoreNotificationRecipientsResult.model_validate(raw)

"""Internal Core API endpoints for PM Scheduler authorization and entity validation.

Protected exclusively by ``X-Internal-Service-Key`` and excluded from the public
OpenAPI schema. PM Scheduler calls these endpoints so Core remains the single
authoritative boundary for:
1. User JWT verification, active-account status, organization identity, live
   effective permissions, team memberships, and location scope.
2. Published checklist template version eligibility and immutable snapshot export.
3. Asset eligibility (organization ownership, active/non-archived status,
   caller's location scope) and IANA timezone cascade resolution.
4. Primary Technician / Team assignee validation (including active team
   membership constraints).

PM Scheduler must never directly query ``core.*`` database tables.
"""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError
from app.core.internal_auth import verify_internal_service_key
from app.core.security import decode_access_token
from app.database.session import DbSession
from app.modules.access_control.repository import AccessControlRepository
from app.modules.assets.enums import AssetStatus
from app.modules.assets.models.asset import Asset
from app.modules.checklists.enums import TemplateVersionState
from app.modules.checklists.models.template import (
    ChecklistTemplate,
    ChecklistTemplateGroup,
    ChecklistTemplateVersion,
)
from app.modules.identity.models import (
    Organization,
    OrganizationSetting,
    Team,
    TeamExternalMember,
    TeamMembership,
    User,
)
from app.modules.locations.repositories.location_repository import LocationRepository

router = APIRouter(
    prefix="/pm",
    tags=["internal-pm"],
    dependencies=[Depends(verify_internal_service_key)],
    include_in_schema=False,
)

# Permissions granting location/asset-scoped visibility across PM assignments
# and schedules (as opposed to personal/team ASSIGNED_ONLY visibility).
# Derived strictly from PM permission codes — zero hardcoded role names and
# zero reliance on unrelated module permissions such as ``users.read``.
PM_MANAGEMENT_PERMISSIONS: frozenset[str] = frozenset(
    {
        "pm.assignments.create",
        "pm.assignments.activate",
        "pm.assignments.pause",
        "pm.assignments.archive",
        "pm.schedules.manage",
    }
)
PM_ASSIGNMENT_SCOPED_VIEW_PERMISSIONS: frozenset[str] = (
    PM_MANAGEMENT_PERMISSIONS | frozenset({"pm.assignments.view_scoped"})
)
PM_SCHEDULE_SCOPED_VIEW_PERMISSIONS: frozenset[str] = (
    PM_MANAGEMENT_PERMISSIONS | frozenset({"pm.schedules.view_scoped"})
)
PM_OCCURRENCE_SCOPED_VIEW_PERMISSIONS: frozenset[str] = (
    PM_MANAGEMENT_PERMISSIONS | frozenset({"pm.occurrences.view_scoped"})
)


def _derive_pm_visibility_scope(
    *,
    required_permission: str,
    effective_permissions: set[str],
) -> Literal["ORG_SCOPED", "ASSIGNED_ONLY"]:
    """Derive PM visibility scope strictly from explicit PM permission codes.

    Action-specific permissions such as ``pm.assignments.resume`` never expand
    resource visibility on their own; broad scope requires an explicit scoped
    view or full assignment-management grant.
    """
    if required_permission in ("pm.assignments.view", "pm.assignments.resume"):
        return (
            "ORG_SCOPED"
            if (effective_permissions & PM_ASSIGNMENT_SCOPED_VIEW_PERMISSIONS)
            else "ASSIGNED_ONLY"
        )
    if required_permission == "pm.schedules.view":
        return (
            "ORG_SCOPED"
            if (effective_permissions & PM_SCHEDULE_SCOPED_VIEW_PERMISSIONS)
            else "ASSIGNED_ONLY"
        )
    if required_permission in (
        "pm.occurrences.view",
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
        "pm.occurrences.skip",
    ):
        return (
            "ORG_SCOPED"
            if (effective_permissions & PM_OCCURRENCE_SCOPED_VIEW_PERMISSIONS)
            else "ASSIGNED_ONLY"
        )
    return (
        "ORG_SCOPED"
        if (effective_permissions & PM_MANAGEMENT_PERMISSIONS)
        else "ASSIGNED_ONLY"
    )


# ── Request / Response Contracts ──────────────────────────────────────────────


class PmAuthorizeRequest(BaseModel):
    """Request to authenticate a user token and evaluate a PM permission."""

    model_config = ConfigDict(extra="forbid")

    required_permission: str = Field(..., min_length=1, max_length=120)


class PmAuthorizeResponse(BaseModel):
    """Authoritative Core decision for a user-initiated PM Scheduler request."""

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


class PmValidateAssignmentRequest(BaseModel):
    """Authoritative pre-persistence / pre-activation validation payload."""

    model_config = ConfigDict(extra="forbid")

    required_permission: str = Field(default="pm.assignments.create", min_length=1, max_length=120)
    checklist_template_version_id: UUID | None = None
    checklist_template_version_ids: list[UUID] = Field(default_factory=list)
    assignee_type: Literal["TECHNICIAN", "TEAM"]
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    asset_ids: list[UUID] = Field(..., min_length=1)

    @model_validator(mode="after")
    def validate_version_ids_present(self) -> PmValidateAssignmentRequest:
        if self.checklist_template_version_id is None and not self.checklist_template_version_ids:
            raise ValueError(
                "At least one checklist_template_version_id or "
                "checklist_template_version_ids is required."
            )
        return self

    def resolved_version_ids(self) -> list[UUID]:
        ordered: list[UUID] = []
        seen: set[UUID] = set()
        for vid in (
            [self.checklist_template_version_id] if self.checklist_template_version_id else []
        ) + list(self.checklist_template_version_ids):
            if vid not in seen:
                seen.add(vid)
                ordered.append(vid)
        return ordered


class PmCheckpointSnapshotOut(BaseModel):
    """Immutable checkpoint snapshot exported from a published template version."""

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


class PmTemplateVersionSnapshotOut(BaseModel):
    """Immutable published template version snapshot for PM assignment expansion."""

    template_id: UUID
    template_code: str
    template_name: str
    version_id: UUID
    version_number: int
    content_hash: str
    checkpoints: list[PmCheckpointSnapshotOut]


class PmAssetValidationOut(BaseModel):
    """Per-asset eligibility and timezone resolution decision."""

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


class PmValidateAssignmentResponse(BaseModel):
    """Complete Core authorization and entity validation result for a PM batch."""

    auth: PmAuthorizeResponse
    template_valid: bool = False
    template_error_code: str | None = None
    template_error: str | None = None
    template_snapshot: PmTemplateVersionSnapshotOut | None = None
    template_snapshots: list[PmTemplateVersionSnapshotOut] = Field(default_factory=list)
    assignee_valid: bool = False
    assignee_error_code: str | None = None
    assignee_error: str | None = None
    assignee_display_name: str | None = None
    assets: list[PmAssetValidationOut] = Field(default_factory=list)


class PmResolveAssetLocationsRequest(BaseModel):
    """Resolve current location IDs for organization assets and optional location subtrees."""

    model_config = ConfigDict(extra="forbid")

    required_permission: str = Field(default="pm.occurrences.view", min_length=1, max_length=120)
    asset_ids: list[UUID] = Field(default_factory=list, max_length=500)
    filter_location_id: UUID | None = None


class PmAssetLocationItemOut(BaseModel):
    """Resolved location snapshot for one organization-owned asset."""

    asset_id: UUID
    location_id: UUID | None = None


class PmResolveAssetLocationsResponse(BaseModel):
    """Authorized asset-location mappings and optional location subtree IDs."""

    auth: PmAuthorizeResponse
    asset_locations: list[PmAssetLocationItemOut] = Field(default_factory=list)
    matching_location_ids: list[UUID] | None = None


# ── Helpers ───────────────────────────────────────────────────────────────────


def _extract_bearer_token(header_value: str | None) -> str | None:
    if not header_value:
        return None
    parts = header_value.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        return None
    return parts[1].strip()


def _is_valid_iana_timezone(tz_name: str | None) -> bool:
    if not tz_name or not tz_name.strip():
        return False
    try:
        ZoneInfo(tz_name.strip())
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return False
    return True


async def _evaluate_user_auth(
    *,
    db: DbSession,
    settings: Settings,
    user_auth_header: str | None,
    required_permission: str,
) -> tuple[PmAuthorizeResponse, User | None, Organization | None, set[UUID] | None]:
    """Verify user Bearer token, active state, org, permission, teams, and location scope."""
    raw_token = _extract_bearer_token(user_auth_header)
    if not raw_token:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=401,
                error_code="AUTHENTICATION_REQUIRED",
                message="Missing or malformed Bearer authorization token.",
            ),
            None,
            None,
            None,
        )

    try:
        payload = decode_access_token(raw_token, settings)
    except AuthenticationError as exc:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=401,
                error_code=exc.error_code,
                message=exc.message,
            ),
            None,
            None,
            None,
        )

    sub = payload.get("sub")
    if not sub:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=401,
                error_code="AUTHENTICATION_REQUIRED",
                message="Malformed token payload.",
            ),
            None,
            None,
            None,
        )

    try:
        user_id = UUID(str(sub))
    except ValueError:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=401,
                error_code="AUTHENTICATION_REQUIRED",
                message="Invalid user ID in token.",
            ),
            None,
            None,
            None,
        )

    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=401,
                error_code="AUTHENTICATION_REQUIRED",
                message="User not found.",
            ),
            None,
            None,
            None,
        )
    if user.status != "ACTIVE":
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=401,
                error_code="AUTHENTICATION_REQUIRED",
                message="User account is not active.",
            ),
            None,
            None,
            None,
        )
    if user.organization_id is None:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=403,
                error_code="FORBIDDEN",
                message="Authenticated user is not associated with an organization.",
            ),
            None,
            None,
            None,
        )

    org = (
        await db.execute(select(Organization).where(Organization.id == user.organization_id))
    ).scalar_one_or_none()
    if org is None or org.status != "ACTIVE":
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=403,
                error_code="FORBIDDEN",
                message="Organization is not active.",
            ),
            None,
            None,
            None,
        )

    ac_repo = AccessControlRepository(db)
    effective_perms = sorted(await ac_repo.get_effective_permissions(user.id))
    if required_permission not in effective_perms:
        return (
            PmAuthorizeResponse(
                authorized=False,
                status_code=403,
                error_code="PERMISSION_DENIED",
                message=f"User lacks required permission: '{required_permission}'",
                user_id=user.id,
                organization_id=user.organization_id,
                effective_permissions=effective_perms,
            ),
            user,
            org,
            None,
        )

    # Resolve user's active team memberships within the organization
    team_rows = (
        await db.execute(
            select(TeamMembership.team_id)
            .join(Team, Team.id == TeamMembership.team_id)
            .where(
                TeamMembership.user_id == user.id,
                Team.organization_id == user.organization_id,
                Team.status == "ACTIVE",
            )
        )
    ).scalars()
    team_ids = list(team_rows)

    # Resolve location scope and accessible assets when restricted
    loc_repo = LocationRepository(db)
    scoped_location_ids = await loc_repo.get_scoped_location_ids(user.id)
    is_global_scope = scoped_location_ids is None
    accessible_asset_ids: list[UUID] | None = None
    if scoped_location_ids is not None:
        if scoped_location_ids:
            asset_rows = (
                await db.execute(
                    select(Asset.id).where(
                        Asset.organization_id == user.organization_id,
                        Asset.location_id.in_(scoped_location_ids),
                    )
                )
            ).scalars()
            accessible_asset_ids = list(asset_rows)
        else:
            accessible_asset_ids = []

    visibility_scope = _derive_pm_visibility_scope(
        required_permission=required_permission,
        effective_permissions=set(effective_perms),
    )
    org_tz = org.timezone if _is_valid_iana_timezone(org.timezone) else "UTC"
    settings_row = (
        await db.execute(
            select(OrganizationSetting.working_days).where(
                OrganizationSetting.organization_id == user.organization_id
            )
        )
    ).scalar_one_or_none()
    working_days = sorted({d for d in (settings_row or [1, 2, 3, 4, 5]) if 1 <= d <= 7}) or [
        1,
        2,
        3,
        4,
        5,
    ]

    archived_rows = (
        await db.execute(
            select(Asset.id).where(
                Asset.organization_id == user.organization_id,
                Asset.archived_at.is_not(None),
            )
        )
    ).scalars()
    archived_asset_ids = list(archived_rows)

    auth_res = PmAuthorizeResponse(
        authorized=True,
        status_code=200,
        user_id=user.id,
        organization_id=user.organization_id,
        user_full_name=user.preferred_display_name or user.full_name,
        organization_timezone=org_tz,
        working_days=working_days,
        effective_permissions=effective_perms,
        team_ids=team_ids,
        is_globally_location_scoped=is_global_scope,
        visibility_scope=visibility_scope,
        accessible_asset_ids=accessible_asset_ids,
        archived_asset_ids=archived_asset_ids,
    )
    return auth_res, user, org, scoped_location_ids


# ── Internal Endpoints ────────────────────────────────────────────────────────


@router.post(
    "/authorize",
    response_model=PmAuthorizeResponse,
    summary="Verify user JWT, live PM permission, teams, and location scope (internal)",
)
async def authorize_pm_request(
    payload: PmAuthorizeRequest,
    db: DbSession,
    settings: Annotated[Settings, Depends(get_settings)],
    x_user_authorization: str | None = Header(default=None, alias="X-User-Authorization"),
) -> PmAuthorizeResponse:
    """Authoritative Core user authentication and permission decision for PM Scheduler."""
    auth_res, _, _, _ = await _evaluate_user_auth(
        db=db,
        settings=settings,
        user_auth_header=x_user_authorization,
        required_permission=payload.required_permission,
    )
    return auth_res


@router.post(
    "/validate-assignment",
    response_model=PmValidateAssignmentResponse,
    summary="Validate template version, assignee, assets, scope, and timezones (internal)",
)
async def validate_pm_assignment(
    payload: PmValidateAssignmentRequest,
    db: DbSession,
    settings: Annotated[Settings, Depends(get_settings)],
    x_user_authorization: str | None = Header(default=None, alias="X-User-Authorization"),
) -> PmValidateAssignmentResponse:
    """Validate all Core-owned references for PM batch creation, update, or activation."""
    auth_res, user, org, scoped_location_ids = await _evaluate_user_auth(
        db=db,
        settings=settings,
        user_auth_header=x_user_authorization,
        required_permission=payload.required_permission,
    )
    if not auth_res.authorized or user is None or org is None or user.organization_id is None:
        return PmValidateAssignmentResponse(auth=auth_res)

    org_id = user.organization_id
    org_tz = auth_res.organization_timezone or "UTC"

    # ── 1. Validate Published Checklist Template Version(s) ───────────────────
    requested_version_ids = payload.resolved_version_ids()
    ver_stmt = (
        select(ChecklistTemplateVersion)
        .join(ChecklistTemplate, ChecklistTemplateVersion.template_id == ChecklistTemplate.id)
        .where(
            ChecklistTemplateVersion.id.in_(requested_version_ids),
            ChecklistTemplate.organization_id == org_id,
        )
        .options(
            selectinload(ChecklistTemplateVersion.template),
            selectinload(ChecklistTemplateVersion.checkpoints),
            selectinload(ChecklistTemplateVersion.groups).selectinload(
                ChecklistTemplateGroup.checkpoints
            ),
        )
    )
    versions_by_id = {
        v.id: v for v in (await db.execute(ver_stmt)).scalars().all()
    }

    template_valid = True
    template_error_code: str | None = None
    template_error: str | None = None
    template_snapshots: list[PmTemplateVersionSnapshotOut] = []

    for version_id in requested_version_ids:
        version = versions_by_id.get(version_id)
        if version is None:
            template_valid = False
            template_error_code = "TEMPLATE_VERSION_NOT_FOUND"
            template_error = (
                f"Checklist template version '{version_id}' was not found in this organization."
            )
            break
        if not version.template.is_active:
            template_valid = False
            template_error_code = "TEMPLATE_RETIRED"
            template_error = (
                f"Checklist '{version.template.name}' is retired and "
                "not eligible for new assignments."
            )
            break
        if version.state != TemplateVersionState.PUBLISHED.value:
            template_valid = False
            template_error_code = "TEMPLATE_VERSION_NOT_PUBLISHED"
            template_error = (
                f"Checklist '{version.template.name}' version state is '{version.state}'; "
                "only PUBLISHED versions can be assigned."
            )
            break

        ordered_groups = sorted(version.groups, key=lambda g: g.display_order)
        checkpoints: list[PmCheckpointSnapshotOut] = []
        if ordered_groups:
            for grp in ordered_groups:
                for cp in sorted(grp.checkpoints, key=lambda c: c.display_order):
                    checkpoints.append(
                        PmCheckpointSnapshotOut(
                            template_group_id=grp.id,
                            group_catalog_id=grp.group_catalog_id,
                            group_name_snapshot=grp.group_name_snapshot,
                            group_display_order=grp.display_order,
                            template_checkpoint_id=cp.id,
                            code=cp.code,
                            prompt_snapshot=cp.prompt_snapshot,
                            response_type=cp.response_type,
                            is_required=cp.is_required,
                            display_order=cp.display_order,
                            instructions=cp.instructions,
                            unit=cp.unit,
                            expected_value=cp.expected_value,
                        )
                    )
        else:
            fallback_group_catalog_id = (
                version.template.source_group_catalog_id or version.template_id
            )
            for cp in sorted(version.checkpoints, key=lambda c: c.display_order):
                checkpoints.append(
                    PmCheckpointSnapshotOut(
                        template_group_id=version.id,
                        group_catalog_id=fallback_group_catalog_id,
                        group_name_snapshot=version.title_snapshot,
                        group_display_order=1,
                        template_checkpoint_id=cp.id,
                        code=cp.code,
                        prompt_snapshot=cp.prompt_snapshot,
                        response_type=cp.response_type,
                        is_required=cp.is_required,
                        display_order=cp.display_order,
                        instructions=cp.instructions,
                        unit=cp.unit,
                        expected_value=cp.expected_value,
                    )
                )
        template_snapshots.append(
            PmTemplateVersionSnapshotOut(
                template_id=version.template_id,
                template_code=version.template.template_code,
                template_name=version.template.name,
                version_id=version.id,
                version_number=version.version_number,
                content_hash=version.content_hash or "",
                checkpoints=checkpoints,
            )
        )

    template_snapshot: PmTemplateVersionSnapshotOut | None = (
        template_snapshots[0] if template_valid and template_snapshots else None
    )
    if not template_valid:
        template_snapshots = []

    # ── 2. Validate Primary Assignee (TECHNICIAN or TEAM) ─────────────────────
    assignee_valid = False
    assignee_error_code: str | None = None
    assignee_error: str | None = None
    assignee_display_name: str | None = None

    if payload.assignee_type == "TECHNICIAN":
        if payload.assignee_user_id is None or payload.assignee_team_id is not None:
            assignee_error_code = "INVALID_ASSIGNEE_CARDINALITY"
            assignee_error = (
                "TECHNICIAN assignee requires assignee_user_id and no assignee_team_id."
            )
        else:
            tech = (
                await db.execute(
                    select(User).where(
                        User.id == payload.assignee_user_id,
                        User.organization_id == org_id,
                    )
                )
            ).scalar_one_or_none()
            if tech is None:
                assignee_error_code = "TECHNICIAN_NOT_FOUND"
                assignee_error = "Assigned technician was not found in this organization."
            elif tech.status != "ACTIVE":
                assignee_error_code = "TECHNICIAN_INACTIVE"
                assignee_error = f"Assigned technician is not active (status: {tech.status})."
            else:
                assignee_valid = True
                assignee_display_name = tech.preferred_display_name or tech.full_name
    else:
        if payload.assignee_team_id is None or payload.assignee_user_id is not None:
            assignee_error_code = "INVALID_ASSIGNEE_CARDINALITY"
            assignee_error = "TEAM assignee requires assignee_team_id and no assignee_user_id."
        else:
            team = (
                await db.execute(
                    select(Team).where(
                        Team.id == payload.assignee_team_id,
                        Team.organization_id == org_id,
                    )
                )
            ).scalar_one_or_none()
            if team is None:
                assignee_error_code = "TEAM_NOT_FOUND"
                assignee_error = "Assigned maintenance team was not found in this organization."
            elif team.status != "ACTIVE":
                assignee_error_code = "TEAM_INACTIVE"
                assignee_error = f"Assigned maintenance team is not active (status: {team.status})."
            elif team.team_type == "EXTERNAL":
                ext_member_id = (
                    await db.execute(
                        select(TeamExternalMember.id)
                        .where(TeamExternalMember.team_id == team.id)
                        .limit(1)
                    )
                ).scalar_one_or_none()
                if ext_member_id is None:
                    assignee_error_code = "TEAM_HAS_NO_ACTIVE_MEMBERS"
                    assignee_error = (
                        "External maintenance team must contain at least one member."
                    )
                else:
                    assignee_valid = True
                    assignee_display_name = team.name
            else:
                active_member_id = (
                    await db.execute(
                        select(TeamMembership.user_id)
                        .join(User, User.id == TeamMembership.user_id)
                        .where(
                            TeamMembership.team_id == team.id,
                            User.organization_id == org_id,
                            User.status == "ACTIVE",
                        )
                        .limit(1)
                    )
                ).scalar_one_or_none()
                if active_member_id is None:
                    assignee_error_code = "TEAM_HAS_NO_ACTIVE_MEMBERS"
                    assignee_error = (
                        "Assigned maintenance team must contain at least one active member."
                    )
                else:
                    assignee_valid = True
                    assignee_display_name = team.name

    # ── 3. Validate Each Selected Asset & Resolve Timezone Cascade ────────────
    unique_asset_ids = list(dict.fromkeys(payload.asset_ids))
    asset_rows = (
        await db.execute(
            select(Asset).where(
                Asset.id.in_(unique_asset_ids),
                Asset.organization_id == org_id,
            )
        )
    ).scalars()
    assets_by_id = {asset.id: asset for asset in asset_rows}

    loc_repo = LocationRepository(db)
    location_tz_cache: dict[
        UUID, tuple[str, Literal["ASSET_LOCATION", "ANCESTOR_LOCATION", "ORGANIZATION_FALLBACK"]]
    ] = {}

    asset_results: list[PmAssetValidationOut] = []
    for aid in unique_asset_ids:
        asset = assets_by_id.get(aid)
        if asset is None:
            asset_results.append(
                PmAssetValidationOut(
                    asset_id=aid,
                    eligible=False,
                    error_code="ASSET_NOT_FOUND",
                    error_message="Asset was not found in this organization.",
                )
            )
            continue

        if asset.archived_at is not None:
            asset_results.append(
                PmAssetValidationOut(
                    asset_id=aid,
                    eligible=False,
                    error_code="ASSET_ARCHIVED",
                    error_message="Archived assets are not eligible for PM assignment.",
                    asset_code=asset.asset_code,
                    asset_name=asset.name,
                    location_id=asset.location_id,
                )
            )
            continue

        if asset.status != AssetStatus.ACTIVE.value:
            asset_results.append(
                PmAssetValidationOut(
                    asset_id=aid,
                    eligible=False,
                    error_code="ASSET_INACTIVE",
                    error_message=(
                        f"Asset status is '{asset.status}'; only ACTIVE assets are eligible."
                    ),
                    asset_code=asset.asset_code,
                    asset_name=asset.name,
                    location_id=asset.location_id,
                )
            )
            continue

        # Enforce caller's location scope
        if scoped_location_ids is not None:
            if asset.location_id is None or asset.location_id not in scoped_location_ids:
                asset_results.append(
                    PmAssetValidationOut(
                        asset_id=aid,
                        eligible=False,
                        error_code="ASSET_OUT_OF_SCOPE",
                        error_message="Asset is outside the caller's permitted location scope.",
                        asset_code=asset.asset_code,
                        asset_name=asset.name,
                        location_id=asset.location_id,
                    )
                )
                continue

        # Resolve IANA timezone cascade:
        # 1. Asset's assigned location -> 2. Parent location chain -> 3. Organization fallback
        resolved_tz = org_tz
        tz_source: Literal[
            "ASSET_LOCATION", "ANCESTOR_LOCATION", "ORGANIZATION_FALLBACK"
        ] = "ORGANIZATION_FALLBACK"
        if asset.location_id is not None:
            if asset.location_id in location_tz_cache:
                resolved_tz, tz_source = location_tz_cache[asset.location_id]
            else:
                chain = await loc_repo.get_ancestors_chain(asset.location_id)
                # get_ancestors_chain returns root -> leaf; reverse to inspect leaf -> ancestors
                for idx, node in enumerate(reversed(chain)):
                    candidate_tz = node.get("timezone")
                    if _is_valid_iana_timezone(candidate_tz):
                        resolved_tz = str(candidate_tz).strip()
                        tz_source = "ASSET_LOCATION" if idx == 0 else "ANCESTOR_LOCATION"
                        break
                location_tz_cache[asset.location_id] = (resolved_tz, tz_source)

        asset_results.append(
            PmAssetValidationOut(
                asset_id=aid,
                eligible=True,
                asset_code=asset.asset_code,
                asset_name=asset.name,
                location_id=asset.location_id,
                resolved_timezone=resolved_tz,
                timezone_source=tz_source,
            )
        )

    return PmValidateAssignmentResponse(
        auth=auth_res,
        template_valid=template_valid,
        template_error_code=template_error_code,
        template_error=template_error,
        template_snapshot=template_snapshot,
        template_snapshots=template_snapshots,
        assignee_valid=assignee_valid,
        assignee_error_code=assignee_error_code,
        assignee_error=assignee_error,
        assignee_display_name=assignee_display_name,
        assets=asset_results,
    )


@router.post(
    "/resolve-asset-locations",
    response_model=PmResolveAssetLocationsResponse,
    summary="Resolve asset location IDs and optional location subtrees for PM queries (internal)",
)
async def resolve_pm_asset_locations(
    payload: PmResolveAssetLocationsRequest,
    db: DbSession,
    settings: Annotated[Settings, Depends(get_settings)],
    x_user_authorization: str | None = Header(default=None, alias="X-User-Authorization"),
) -> PmResolveAssetLocationsResponse:
    """Resolve organization-scoped asset locations for legacy PM schedule backfill & filtering."""
    from sqlalchemy import text as sa_text

    from app.modules.locations.models.location import Location

    auth_res, user, _org, scoped_location_ids = await _evaluate_user_auth(
        db=db,
        settings=settings,
        user_auth_header=x_user_authorization,
        required_permission=payload.required_permission,
    )
    if not auth_res.authorized or user is None:
        return PmResolveAssetLocationsResponse(auth=auth_res)

    org_id = user.organization_id
    resolved_items: list[PmAssetLocationItemOut] = []
    unique_asset_ids = list(dict.fromkeys(payload.asset_ids))
    if unique_asset_ids:
        rows = (
            await db.execute(
                select(Asset.id, Asset.location_id).where(
                    Asset.organization_id == org_id,
                    Asset.id.in_(unique_asset_ids),
                )
            )
        ).all()
        for aid, loc_id in rows:
            if scoped_location_ids is not None and (
                loc_id is None or loc_id not in scoped_location_ids
            ):
                continue
            resolved_items.append(PmAssetLocationItemOut(asset_id=aid, location_id=loc_id))

    matching_locations: list[UUID] | None = None
    if payload.filter_location_id is not None:
        loc_exists = (
            await db.execute(
                select(Location.id).where(Location.id == payload.filter_location_id)
            )
        ).scalar_one_or_none()
        if loc_exists is None:
            matching_locations = []
        else:
            subtree_rows = (
                await db.execute(
                    sa_text(
                        """
                        WITH RECURSIVE subtree AS (
                            SELECT id FROM core.locations
                            WHERE id = :root_id
                            UNION ALL
                            SELECT c.id FROM core.locations c
                            JOIN subtree s ON c.parent_location_id = s.id
                        )
                        SELECT id FROM subtree;
                        """
                    ),
                    {"root_id": payload.filter_location_id},
                )
            ).scalars()
            subtree_ids = list(subtree_rows)
            if scoped_location_ids is not None:
                subtree_ids = [lid for lid in subtree_ids if lid in scoped_location_ids]
            matching_locations = subtree_ids

    return PmResolveAssetLocationsResponse(
        auth=auth_res,
        asset_locations=resolved_items,
        matching_location_ids=matching_locations,
    )


class PmNotificationRecipientsRequest(BaseModel):
    """Internal request to resolve governance + assignee notification recipients."""

    organization_id: UUID
    assignee_type: str | None = None
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    exclude_user_id: UUID | None = None


class PmNotificationRecipientsResponse(BaseModel):
    """Resolved deduplicated recipient user IDs for PM notifications."""

    recipient_user_ids: list[UUID] = Field(default_factory=list)


@router.post(
    "/notification-recipients",
    response_model=PmNotificationRecipientsResponse,
    summary="Resolve organization governance and assignee recipients for PM notifications (internal)",
)
async def resolve_pm_notification_recipients(
    payload: PmNotificationRecipientsRequest,
    db: DbSession,
) -> PmNotificationRecipientsResponse:
    """Return active ADMIN, MANAGER, SUPERVISOR + assigned Technician/Team user IDs."""
    from app.modules.users.recipient_resolver import resolve_notification_recipients

    recipients = await resolve_notification_recipients(
        db,
        payload.organization_id,
        include_governance=True,
        assignee_type=payload.assignee_type,
        assignee_user_id=payload.assignee_user_id,
        assignee_team_id=payload.assignee_team_id,
        exclude_user_id=payload.exclude_user_id,
    )
    return PmNotificationRecipientsResponse(recipient_user_ids=recipients)

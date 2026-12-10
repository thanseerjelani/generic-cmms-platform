"""End-to-end Phase 2 PM Scheduler API, DB, Migration, Concurrency & Security tests.

Runs against the real isolated ``cmms_test`` PostgreSQL database using the real
``pm-scheduler`` FastAPI app and a deterministic mock/stub CoreDomainClient that
mirrors the verified ``main-backend`` ``/internal/pm/*`` contract.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.exceptions import AuthenticationError, AuthorizationError
from app.database import alembic_filters as pm_alembic_env
from app.database.base import PmBase
from app.database.session import _get_db_session
from app.integrations.core_domain.client import (
    CoreAssetValidation,
    CoreAssignmentValidationResult,
    CoreAuthContext,
    CoreCheckpointSnapshot,
    CoreDomainClient,
    CoreTemplateVersionSnapshot,
)
from app.main import create_app
from app.modules.preventive_maintenance.dependencies import get_core_domain_client
from tests.conftest import make_pm_test_settings


class InMemoryCoreStub(CoreDomainClient):
    """Stateful in-memory Core backend contract double for PM Scheduler API tests."""

    def __init__(self) -> None:
        self.tokens: dict[str, CoreAuthContext] = {}
        self.templates: dict[
            UUID, tuple[UUID, bool, CoreTemplateVersionSnapshot | None, str | None]
        ] = {}
        self.technicians: dict[UUID, tuple[UUID, bool, str, str | None]] = {}
        self.teams: dict[UUID, tuple[UUID, bool, str, str | None]] = {}
        self.assets: dict[UUID, tuple[UUID, CoreAssetValidation]] = {}

    async def authorize(
        self,
        *,
        user_authorization: str | None,
        required_permission: str,
    ) -> CoreAuthContext:
        if not user_authorization or not user_authorization.startswith("Bearer "):
            raise AuthenticationError("Missing Bearer token.")
        token = user_authorization.split(" ", 1)[1]
        ctx = self.tokens.get(token)
        if ctx is None:
            raise AuthenticationError("Invalid or expired token.")
        if not ctx.authorized:
            if ctx.status_code == 401:
                raise AuthenticationError(ctx.message or "User is inactive.")
            raise AuthorizationError(ctx.message or "Forbidden.")
        if required_permission not in ctx.effective_permissions:
            raise AuthorizationError(f"User lacks required permission: '{required_permission}'")
        return ctx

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
        auth = await self.authorize(
            user_authorization=user_authorization,
            required_permission=required_permission,
        )
        assert auth.organization_id is not None
        org_id = auth.organization_id

        requested_vids: list[UUID] = []
        for vid in (
            ([checklist_template_version_id] if checklist_template_version_id else [])
            + list(checklist_template_version_ids or [])
        ):
            if vid not in requested_vids:
                requested_vids.append(vid)

        tpl_valid = True
        tpl_snaps: list[CoreTemplateVersionSnapshot] = []
        tpl_err_code: str | None = None
        tpl_err: str | None = None
        for vid in requested_vids:
            tpl_entry = self.templates.get(vid)
            if tpl_entry is None or tpl_entry[0] != org_id:
                tpl_valid = False
                tpl_err_code = "TEMPLATE_VERSION_NOT_FOUND"
                tpl_err = "Template version not found in organization."
                tpl_snaps = []
                break
            if not tpl_entry[1]:
                tpl_valid = False
                tpl_err_code = tpl_entry[3] or "TEMPLATE_VERSION_NOT_PUBLISHED"
                tpl_err = "Template version is not eligible."
                tpl_snaps = []
                break
            if tpl_entry[2] is not None:
                tpl_snaps.append(tpl_entry[2])
        tpl_snap = tpl_snaps[0] if tpl_valid and tpl_snaps else None

        # Assignee validation
        if assignee_type == "TECHNICIAN" and assignee_user_id is not None:
            tech = self.technicians.get(assignee_user_id)
            if tech is None or tech[0] != org_id:
                asg_valid, asg_name, asg_code, asg_err = (
                    False,
                    None,
                    "TECHNICIAN_NOT_FOUND",
                    "Technician not found.",
                )
            elif not tech[1]:
                asg_valid, asg_name, asg_code, asg_err = (
                    False,
                    None,
                    tech[3] or "TECHNICIAN_INACTIVE",
                    "Technician is inactive.",
                )
            else:
                asg_valid, asg_name, asg_code, asg_err = True, tech[2], None, None
        elif assignee_type == "TEAM" and assignee_team_id is not None:
            team = self.teams.get(assignee_team_id)
            if team is None or team[0] != org_id:
                asg_valid, asg_name, asg_code, asg_err = (
                    False,
                    None,
                    "TEAM_NOT_FOUND",
                    "Team not found.",
                )
            elif not team[1]:
                asg_valid, asg_name, asg_code, asg_err = (
                    False,
                    None,
                    team[3] or "TEAM_INACTIVE",
                    "Team is not eligible.",
                )
            else:
                asg_valid, asg_name, asg_code, asg_err = True, team[2], None, None
        else:
            asg_valid, asg_name, asg_code, asg_err = (
                False,
                None,
                "INVALID_ASSIGNEE_CARDINALITY",
                "Invalid assignee.",
            )

        # Per-asset validation including location scope
        scoped_set = (
            set(auth.accessible_asset_ids) if auth.accessible_asset_ids is not None else None
        )
        asset_results: list[CoreAssetValidation] = []
        for aid in asset_ids:
            entry = self.assets.get(aid)
            if entry is None or entry[0] != org_id:
                asset_results.append(
                    CoreAssetValidation(
                        asset_id=aid,
                        eligible=False,
                        error_code="ASSET_NOT_FOUND",
                        error_message="Asset not found in organization.",
                    )
                )
            else:
                val = entry[1]
                if val.eligible and scoped_set is not None and aid not in scoped_set:
                    asset_results.append(
                        CoreAssetValidation(
                            asset_id=aid,
                            eligible=False,
                            error_code="ASSET_OUT_OF_SCOPE",
                            error_message="Asset is outside caller location scope.",
                            asset_code=val.asset_code,
                            asset_name=val.asset_name,
                        )
                    )
                else:
                    asset_results.append(val)

        return CoreAssignmentValidationResult(
            auth=auth,
            template_valid=tpl_valid,
            template_error_code=tpl_err_code,
            template_error=tpl_err,
            template_snapshot=tpl_snap,
            template_snapshots=tpl_snaps,
            assignee_valid=asg_valid,
            assignee_error_code=asg_code,
            assignee_error=asg_err,
            assignee_display_name=asg_name,
            assets=asset_results,
        )


def _make_pm_app_with_stub(stub: InMemoryCoreStub):
    application = create_app()
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def _db_override() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            try:
                yield session
            except Exception:
                await session.rollback()
                raise
            finally:
                await session.close()

    application.dependency_overrides[_get_db_session] = _db_override
    application.dependency_overrides[get_core_domain_client] = lambda: stub
    return application, engine


def _seed_stub_fixture() -> tuple[InMemoryCoreStub, dict[str, UUID | str]]:
    stub = InMemoryCoreStub()
    org_a = uuid4()
    org_b = uuid4()
    mgr_a = uuid4()
    mgr_b = uuid4()
    tech_1 = uuid4()
    tech_2 = uuid4()
    sup_scoped = uuid4()
    team_1 = uuid4()
    team_empty = uuid4()

    tpl_id = uuid4()
    ver_pub_id = uuid4()
    ver_draft_id = uuid4()
    grp_1 = uuid4()
    cp_lube = uuid4()
    cp_guide = uuid4()
    cp_belt = uuid4()

    asset_a = uuid4()
    asset_b = uuid4()
    asset_c = uuid4()
    asset_inactive = uuid4()
    asset_foreign = uuid4()

    all_pm_perms = [
        "pm.assignments.view",
        "pm.assignments.create",
        "pm.assignments.activate",
        "pm.assignments.pause",
        "pm.assignments.archive",
        "pm.schedules.view",
    ]
    stub.tokens["mgr_a"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=mgr_a,
        organization_id=org_a,
        user_full_name="Manager Alpha",
        organization_timezone="Asia/Kolkata",
        effective_permissions=all_pm_perms,
        visibility_scope="ORG_SCOPED",
    )
    stub.tokens["mgr_b"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=mgr_b,
        organization_id=org_b,
        user_full_name="Manager Beta",
        organization_timezone="UTC",
        effective_permissions=all_pm_perms,
        visibility_scope="ORG_SCOPED",
    )
    stub.tokens["tech_1"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=tech_1,
        organization_id=org_a,
        user_full_name="Tech One",
        organization_timezone="Asia/Kolkata",
        effective_permissions=["pm.assignments.view", "pm.schedules.view"],
        team_ids=[team_1],
        visibility_scope="ASSIGNED_ONLY",
    )
    stub.tokens["tech_2"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=tech_2,
        organization_id=org_a,
        user_full_name="Tech Two",
        organization_timezone="Asia/Kolkata",
        effective_permissions=["pm.assignments.view", "pm.schedules.view"],
        team_ids=[],
        visibility_scope="ASSIGNED_ONLY",
    )
    stub.tokens["sup_scoped"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=sup_scoped,
        organization_id=org_a,
        user_full_name="Scoped Supervisor",
        organization_timezone="Asia/Kolkata",
        effective_permissions=all_pm_perms,
        is_globally_location_scoped=False,
        accessible_asset_ids=[asset_a],
        visibility_scope="ORG_SCOPED",
    )

    snap = CoreTemplateVersionSnapshot(
        template_id=tpl_id,
        template_code="CHK-000001",
        template_name="CNC Preventive Checklist",
        version_id=ver_pub_id,
        version_number=1,
        content_hash="a" * 64,
        checkpoints=[
            CoreCheckpointSnapshot(
                template_group_id=grp_1,
                group_catalog_id=uuid4(),
                group_name_snapshot="Lubrication & Greasing",
                group_display_order=1,
                template_checkpoint_id=cp_lube,
                code="CHKLIB-017",
                prompt_snapshot="Check lubrication oil level in the pump / reservoir.",
                response_type="BOOLEAN",
                is_required=True,
                display_order=1,
            ),
            CoreCheckpointSnapshot(
                template_group_id=grp_1,
                group_catalog_id=uuid4(),
                group_name_snapshot="Lubrication & Greasing",
                group_display_order=1,
                template_checkpoint_id=cp_guide,
                code="CHKLIB-021",
                prompt_snapshot="Check lubrication of guideways and ball screws.",
                response_type="NUMERIC",
                is_required=True,
                display_order=2,
                unit="mm",
            ),
            CoreCheckpointSnapshot(
                template_group_id=grp_1,
                group_catalog_id=uuid4(),
                group_name_snapshot="Mechanical Inspection, Wear & Replacement",
                group_display_order=2,
                template_checkpoint_id=cp_belt,
                code="CHKLIB-064",
                prompt_snapshot="Inspect belts for wear and tear; replace if necessary.",
                response_type="TEXT",
                is_required=False,
                display_order=3,
            ),
        ],
    )
    stub.templates[ver_pub_id] = (org_a, True, snap, None)
    stub.templates[ver_draft_id] = (org_a, False, None, "TEMPLATE_VERSION_NOT_PUBLISHED")

    stub.technicians[tech_1] = (org_a, True, "Tech One", None)
    stub.technicians[tech_2] = (org_a, True, "Tech Two", None)
    stub.teams[team_1] = (org_a, True, "Mechanical Crew A", None)
    stub.teams[team_empty] = (org_a, False, "Empty Crew", "TEAM_HAS_NO_ACTIVE_MEMBERS")

    def _ok_asset(
        aid: UUID,
        code: str,
        name: str,
        tz: str,
        tz_src: Literal["ASSET_LOCATION", "ANCESTOR_LOCATION", "ORGANIZATION_FALLBACK"],
    ) -> CoreAssetValidation:
        return CoreAssetValidation(
            asset_id=aid,
            eligible=True,
            asset_code=code,
            asset_name=name,
            resolved_timezone=tz,
            timezone_source=tz_src,
        )

    stub.assets[asset_a] = (
        org_a,
        _ok_asset(asset_a, "AST-000001", "Machine A", "America/New_York", "ASSET_LOCATION"),
    )
    stub.assets[asset_b] = (
        org_a,
        _ok_asset(asset_b, "AST-000002", "Machine B", "Europe/Berlin", "ANCESTOR_LOCATION"),
    )
    stub.assets[asset_c] = (
        org_a,
        _ok_asset(asset_c, "AST-000003", "Machine C", "Asia/Kolkata", "ORGANIZATION_FALLBACK"),
    )
    stub.assets[asset_inactive] = (
        org_a,
        CoreAssetValidation(
            asset_id=asset_inactive,
            eligible=False,
            error_code="ASSET_INACTIVE",
            error_message="Asset is INACTIVE.",
            asset_code="AST-000099",
            asset_name="Decommissioned Mill",
        ),
    )
    stub.assets[asset_foreign] = (
        org_b,
        _ok_asset(asset_foreign, "AST-999999", "Foreign Asset", "UTC", "ORGANIZATION_FALLBACK"),
    )

    ids: dict[str, UUID | str] = {
        "org_a": org_a,
        "org_b": org_b,
        "tech_1": tech_1,
        "tech_2": tech_2,
        "team_1": team_1,
        "team_empty": team_empty,
        "ver_pub_id": ver_pub_id,
        "ver_draft_id": ver_draft_id,
        "cp_lube": cp_lube,
        "cp_guide": cp_guide,
        "cp_belt": cp_belt,
        "asset_a": asset_a,
        "asset_b": asset_b,
        "asset_c": asset_c,
        "asset_inactive": asset_inactive,
        "asset_foreign": asset_foreign,
    }
    return stub, ids


def _auth(tok: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {tok}"}


@pytest.mark.anyio
async def test_health_endpoints_and_pm_migration_0003_isolation_roundtrip(
    clean_pm_db: None,
) -> None:
    """Verify /health, migration 0003 legacy defaults, and 0003->base->head isolation."""
    stub, _ = _seed_stub_fixture()
    application, engine = _make_pm_app_with_stub(stub)
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        assert (await client.get("/health/live")).status_code == 200
        ready = await client.get("/health/ready")
        assert ready.status_code == 200
        assert ready.json()["database"] == "ok"
    await engine.dispose()

    # Verify Alembic downgrade 0003 -> 0002, legacy row upgrade 0002 -> 0003 -> DISABLED defaults,
    # then full round-trip 0003 -> 0002 -> 0001 -> base -> head (0003) touching ONLY pm schema.
    pm_root = Path(__file__).resolve().parents[2]
    cfg = Config(str(pm_root / "alembic.ini"))
    cfg.set_main_option("script_location", str(pm_root / "migrations"))

    settings = make_pm_test_settings()
    sync_engine = create_engine(settings.sync_database_url)
    with sync_engine.connect() as conn:
        core_rev_before = conn.execute(
            text("SELECT version_num FROM public.alembic_version;")
        ).scalar_one()
        pm_rev_before = conn.execute(
            text("SELECT version_num FROM public.alembic_version_pm;")
        ).scalar_one()

    command.downgrade(cfg, "0002")
    legacy_batch_id = uuid4()
    legacy_batch_rule_id = uuid4()
    legacy_sched_id = uuid4()
    legacy_sched_rule_id = uuid4()
    legacy_org_id = uuid4()
    legacy_tpl_id = uuid4()
    legacy_ver_id = uuid4()
    legacy_grp_id = uuid4()
    legacy_cp_id = uuid4()
    legacy_asset_id = uuid4()
    legacy_user_id = uuid4()

    with sync_engine.begin() as conn:
        pm_rev = conn.execute(
            text("SELECT version_num FROM public.alembic_version_pm;")
        ).scalar_one()
        assert pm_rev == "0002"
        ev_cols = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.columns "
                "WHERE table_schema = 'pm' "
                "AND column_name IN ("
                "'photo_evidence_policy', 'video_evidence_policy', 'document_evidence_policy'"
                ");"
            )
        ).scalar_one()
        assert ev_cols == 0

        # Insert realistic Phase 2 (rev 0002) batch + batch rule + schedule + schedule rule
        conn.execute(
            text(
                "INSERT INTO pm.assignment_batches ("
                "id, organization_id, batch_code, name, "
                "checklist_template_id, checklist_template_version_id, "
                "checklist_template_code_snapshot, checklist_template_name_snapshot, "
                "checklist_version_number_snapshot, "
                "assignee_type, assignee_user_id, effective_start_date, status, "
                "created_by_user_id, updated_by_user_id"
                ") VALUES ("
                ":id, :org_id, 'PMB-900001', 'Legacy 0002 Batch', "
                ":tpl_id, :ver_id, 'CHK-000001', 'Legacy Checklist', 1, "
                "'TECHNICIAN', :user_id, DATE '2026-12-01', 'DRAFT', :user_id, :user_id"
                ");"
            ),
            {
                "id": legacy_batch_id,
                "org_id": legacy_org_id,
                "tpl_id": legacy_tpl_id,
                "ver_id": legacy_ver_id,
                "user_id": legacy_user_id,
            },
        )
        conn.execute(
            text(
                "INSERT INTO pm.assignment_batch_checkpoint_rules ("
                "id, organization_id, assignment_batch_id, checklist_template_version_id, "
                "template_group_id, template_checkpoint_id, checkpoint_code_snapshot, "
                "group_name_snapshot, prompt_snapshot, "
                "response_type_snapshot, is_required_snapshot, display_order, "
                "frequency_type, interval_value, interval_unit, "
                "created_by_user_id, updated_by_user_id"
                ") VALUES ("
                ":id, :org_id, :batch_id, :ver_id, :grp_id, :cp_id, 'CHKLIB-001', "
                "'Cleaning', 'Legacy checkpoint', 'BOOLEAN', true, 1, "
                "'TIME_BASED', 7, 'DAY', :user_id, :user_id"
                ");"
            ),
            {
                "id": legacy_batch_rule_id,
                "org_id": legacy_org_id,
                "batch_id": legacy_batch_id,
                "ver_id": legacy_ver_id,
                "grp_id": legacy_grp_id,
                "cp_id": legacy_cp_id,
                "user_id": legacy_user_id,
            },
        )
        conn.execute(
            text(
                "INSERT INTO pm.pm_schedules ("
                "id, organization_id, assignment_batch_id, schedule_code, asset_id, "
                "checklist_template_id, checklist_template_version_id, "
                "checklist_template_code_snapshot, checklist_template_name_snapshot, "
                "checklist_version_number_snapshot, "
                "assignee_type, assignee_user_id, effective_start_date, timezone, "
                "timezone_source, status, created_by_user_id, updated_by_user_id"
                ") VALUES ("
                ":id, :org_id, :batch_id, 'PMS-900001', :asset_id, :tpl_id, :ver_id, "
                "'CHK-000001', 'Legacy Checklist', 1, "
                "'TECHNICIAN', :user_id, DATE '2026-12-01', 'UTC', 'ORGANIZATION_FALLBACK', "
                "'DRAFT', :user_id, :user_id"
                ");"
            ),
            {
                "id": legacy_sched_id,
                "org_id": legacy_org_id,
                "batch_id": legacy_batch_id,
                "asset_id": legacy_asset_id,
                "tpl_id": legacy_tpl_id,
                "ver_id": legacy_ver_id,
                "user_id": legacy_user_id,
            },
        )
        conn.execute(
            text(
                "INSERT INTO pm.schedule_checkpoint_rules ("
                "id, organization_id, pm_schedule_id, checklist_template_version_id, "
                "template_group_id, template_checkpoint_id, checkpoint_code_snapshot, "
                "group_name_snapshot, prompt_snapshot, "
                "response_type_snapshot, is_required_snapshot, display_order, "
                "frequency_type, interval_value, interval_unit, is_active, "
                "created_by_user_id, updated_by_user_id"
                ") VALUES ("
                ":id, :org_id, :sched_id, :ver_id, :grp_id, :cp_id, 'CHKLIB-001', "
                "'Cleaning', 'Legacy checkpoint', 'BOOLEAN', true, 1, "
                "'TIME_BASED', 7, 'DAY', true, :user_id, :user_id"
                ");"
            ),
            {
                "id": legacy_sched_rule_id,
                "org_id": legacy_org_id,
                "sched_id": legacy_sched_id,
                "ver_id": legacy_ver_id,
                "grp_id": legacy_grp_id,
                "cp_id": legacy_cp_id,
                "user_id": legacy_user_id,
            },
        )

    # Upgrade 0002 -> 0003 and verify legacy records survive with DISABLED defaults
    command.upgrade(cfg, "0003")
    with sync_engine.connect() as conn:
        pm_rev = conn.execute(
            text("SELECT version_num FROM public.alembic_version_pm;")
        ).scalar_one()
        assert pm_rev == "0003"
        b_row = conn.execute(
            text(
                "SELECT photo_evidence_policy, video_evidence_policy, document_evidence_policy "
                "FROM pm.assignment_batch_checkpoint_rules WHERE id = :id;"
            ),
            {"id": legacy_batch_rule_id},
        ).one()
        assert tuple(b_row) == ("DISABLED", "DISABLED", "DISABLED")
        s_row = conn.execute(
            text(
                "SELECT photo_evidence_policy, video_evidence_policy, document_evidence_policy "
                "FROM pm.schedule_checkpoint_rules WHERE id = :id;"
            ),
            {"id": legacy_sched_rule_id},
        ).one()
        assert tuple(s_row) == ("DISABLED", "DISABLED", "DISABLED")

    # Full downgrade chain 0003 -> 0002 -> 0001 -> base -> head (0004)
    command.downgrade(cfg, "0002")
    command.downgrade(cfg, "0001")
    with sync_engine.connect() as conn:
        pm_rev = conn.execute(
            text("SELECT version_num FROM public.alembic_version_pm;")
        ).scalar_one()
        assert pm_rev == "0001"
        batch_rules_tbl = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.tables "
                "WHERE table_schema = 'pm' AND table_name = 'assignment_batch_checkpoint_rules';"
            )
        ).scalar_one()
        assert batch_rules_tbl == 0

    command.downgrade(cfg, "base")
    with sync_engine.connect() as conn:
        pm_tables = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'pm';"
            )
        ).scalar_one()
        assert pm_tables == 0
        # Core & Inventory must remain completely intact!
        core_rev = conn.execute(
            text("SELECT version_num FROM public.alembic_version;")
        ).scalar_one()
        assert core_rev == core_rev_before
        core_orgs = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.tables "
                "WHERE table_schema = 'core' AND table_name = 'checklist_templates';"
            )
        ).scalar_one()
        assert core_orgs == 1

    command.upgrade(cfg, "head")
    with sync_engine.connect() as conn:
        pm_rev = conn.execute(
            text("SELECT version_num FROM public.alembic_version_pm;")
        ).scalar_one()
        assert pm_rev == pm_rev_before
        pm_tables = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'pm';"
            )
        ).scalar_one()
        assert pm_tables == 11
        ev_cols = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.columns "
                "WHERE table_schema = 'pm' "
                "AND column_name IN ("
                "'photo_evidence_policy', 'video_evidence_policy', 'document_evidence_policy'"
                ");"
            )
        ).scalar_one()
        assert ev_cols == 9

        # Autogenerate metadata comparison with pm-only filters must yield ZERO remove_table diffs
        mc = MigrationContext.configure(
            conn,
            opts={
                "include_schemas": True,
                "include_name": pm_alembic_env.include_name,
                "include_object": pm_alembic_env.include_object,
                "version_table": "alembic_version_pm",
                "version_table_schema": "public",
            },
        )
        diffs = autogenerate.compare_metadata(mc, PmBase.metadata)
        assert not any(
            isinstance(d, tuple) and d[0] == "remove_table" for d in diffs
        ), f"Unexpected remove_table diffs: {diffs}"
    sync_engine.dispose()


@pytest.mark.anyio
async def test_multi_asset_batch_common_checkpoint_frequencies_propagation_and_rollback(
    clean_pm_db: None,
) -> None:
    """One batch-level common rule set expands identically to N independent asset PM schedules."""
    stub, ids = _seed_stub_fixture()
    application, engine = _make_pm_app_with_stub(stub)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        # 1. Per-asset override payload (`assets: [...]`) MUST be rejected with HTTP 422
        per_asset_override = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Per-Asset Override Forbidden",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-15",
                "assets": [
                    {
                        "asset_id": str(ids["asset_a"]),
                        "checkpoint_rules": [
                            {
                                "template_checkpoint_id": str(ids["cp_lube"]),
                                "interval_value": 1,
                                "interval_unit": "DAY",
                            }
                        ],
                    },
                    {
                        "asset_id": str(ids["asset_b"]),
                        "checkpoint_rules": [
                            {
                                "template_checkpoint_id": str(ids["cp_lube"]),
                                "interval_value": 7,
                                "interval_unit": "DAY",
                            }
                        ],
                    },
                ],
            },
        )
        assert per_asset_override.status_code == 422

        # 2. Reject USAGE_BASED frequency, draft template version, and empty team
        bad_usage = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Bad Usage",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-15",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "frequency_type": "USAGE_BASED",
                        "interval_value": 100,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        assert bad_usage.status_code == 422

        bad_tpl = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Draft Template Rejected",
                "checklist_template_version_id": str(ids["ver_draft_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-15",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 7,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        assert bad_tpl.status_code == 422

        bad_team = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Empty Team Rejected",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_empty"]),
                "effective_start_date": "2026-12-15",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 7,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        assert bad_team.status_code == 422

        # 2b. Reject invalid evidence policy value with HTTP 422
        bad_evidence = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Invalid Evidence Policy Rejected",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-15",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 7,
                        "interval_unit": "DAY",
                        "photo_evidence_policy": "MANDATORY",
                    }
                ],
            },
        )
        assert bad_evidence.status_code == 422

        # 2c. Single-asset batch with omitted evidence policies -> defaults to DISABLED
        #     and propagates both is_required_snapshot=True (cp_lube) and False (cp_belt)
        single_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Single Asset Defaults Batch",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-15",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 1,
                        "interval_unit": "DAY",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_belt"]),
                        "interval_value": 14,
                        "interval_unit": "DAY",
                    },
                ],
            },
        )
        assert single_res.status_code == 201
        single_batch = single_res.json()

        def _sig_tuples(rules_list: list[dict]) -> list[tuple]:
            return [
                (
                    r["template_checkpoint_id"],
                    r["frequency_type"],
                    r["interval_value"],
                    r["interval_unit"],
                    r["is_required_snapshot"],
                    r["photo_evidence_policy"],
                    r["video_evidence_policy"],
                    r["document_evidence_policy"],
                )
                for r in rules_list
            ]

        expected_single = [
            (str(ids["cp_lube"]), "TIME_BASED", 1, "DAY", True, "DISABLED", "DISABLED", "DISABLED"),
            (
                str(ids["cp_belt"]),
                "TIME_BASED",
                14,
                "DAY",
                False,
                "DISABLED",
                "DISABLED",
                "DISABLED",
            ),
        ]
        assert _sig_tuples(single_batch["checkpoint_rules"]) == expected_single
        assert _sig_tuples(single_batch["schedules"][0]["checkpoint_rules"]) == expected_single

        # 3. Create 3-machine batch with ONE common checkpoint configuration (3 rules + evidence)
        common_rules_v1 = [
            {
                "template_checkpoint_id": str(ids["cp_lube"]),
                "interval_value": 1,
                "interval_unit": "DAY",
                "photo_evidence_policy": "REQUIRED",
                "video_evidence_policy": "DISABLED",
                "document_evidence_policy": "OPTIONAL",
            },
            {
                "template_checkpoint_id": str(ids["cp_guide"]),
                "interval_value": 7,
                "interval_unit": "DAY",
                "photo_evidence_policy": "REQUIRED",
                "video_evidence_policy": "OPTIONAL",
                "document_evidence_policy": "DISABLED",
            },
            {
                "template_checkpoint_id": str(ids["cp_belt"]),
                "interval_value": 30,
                "interval_unit": "DAY",
                # Omitted evidence fields MUST default to DISABLED
            },
        ]
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "CNC Line Q4 Common PM Assignment",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-15",
                "asset_ids": [
                    str(ids["asset_a"]),
                    str(ids["asset_b"]),
                    str(ids["asset_c"]),
                ],
                "checkpoint_rules": common_rules_v1,
            },
        )
        assert create_res.status_code == 201
        batch = create_res.json()
        assert batch["batch_code"].startswith("PMB-")
        assert batch["status"] == "DRAFT"
        assert batch["asset_count"] == 3
        assert batch["checkpoint_rule_count"] == 3
        assert len(batch["checkpoint_rules"]) == 3
        assert len(batch["schedules"]) == 3

        # Authoritative batch-level 7-field checkpoint rules exposed directly on batch detail
        expected_rule_tuples = [
            (
                str(ids["cp_lube"]),
                "TIME_BASED",
                1,
                "DAY",
                True,
                "REQUIRED",
                "DISABLED",
                "OPTIONAL",
            ),
            (
                str(ids["cp_guide"]),
                "TIME_BASED",
                7,
                "DAY",
                True,
                "REQUIRED",
                "OPTIONAL",
                "DISABLED",
            ),
            (
                str(ids["cp_belt"]),
                "TIME_BASED",
                30,
                "DAY",
                False,
                "DISABLED",
                "DISABLED",
                "DISABLED",
            ),
        ]
        assert _sig_tuples(batch["checkpoint_rules"]) == expected_rule_tuples

        # Independent per-asset IANA timezones are preserved while 7-field rules match identically
        sched_by_asset = {s["asset_id"]: s for s in batch["schedules"]}
        assert sched_by_asset[str(ids["asset_a"])]["timezone"] == "America/New_York"
        assert sched_by_asset[str(ids["asset_a"])]["timezone_source"] == "ASSET_LOCATION"
        assert sched_by_asset[str(ids["asset_b"])]["timezone"] == "Europe/Berlin"
        assert sched_by_asset[str(ids["asset_b"])]["timezone_source"] == "ANCESTOR_LOCATION"
        assert sched_by_asset[str(ids["asset_c"])]["timezone"] == "Asia/Kolkata"
        assert sched_by_asset[str(ids["asset_c"])]["timezone_source"] == "ORGANIZATION_FALLBACK"

        original_schedule_ids = {s["asset_id"]: s["id"] for s in batch["schedules"]}
        for s in batch["schedules"]:
            assert s["schedule_code"].startswith("PMS-")
            assert s["assignee_type"] == "TECHNICIAN"
            assert s["assignee_user_id"] == str(ids["tech_1"])
            assert s["assignee_team_id"] is None
            assert s["checkpoint_rule_count"] == 3
            assert _sig_tuples(s["checkpoint_rules"]) == expected_rule_tuples

        # Verify DB stores 3 authoritative batch rules + 9 separate schedule_checkpoint_rules rows
        # for this 3-asset batch
        async with engine.connect() as conn:
            batch_rule_rows = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.assignment_batch_checkpoint_rules "
                        "WHERE assignment_batch_id = :bid;"
                    ),
                    {"bid": batch["id"]},
                )
            ).scalar_one()
            sched_rule_rows = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.schedule_checkpoint_rules scr "
                        "JOIN pm.pm_schedules s ON s.id = scr.pm_schedule_id "
                        "WHERE s.assignment_batch_id = :bid;"
                    ),
                    {"bid": batch["id"]},
                )
            ).scalar_one()
            assert batch_rule_rows == 3
            assert sched_rule_rows == 9

        # Verify GET /schedules/{id} returns ONLY Machine B's own 3 instantiated rule rows
        sched_b_id = sched_by_asset[str(ids["asset_b"])]["id"]
        sched_b_detail = (
            await client.get(f"/api/v1/pm/schedules/{sched_b_id}", headers=_auth("mgr_a"))
        ).json()
        assert len(sched_b_detail["checkpoint_rules"]) == 3
        assert all(r["pm_schedule_id"] == sched_b_id for r in sched_b_detail["checkpoint_rules"])
        assert _sig_tuples(sched_b_detail["checkpoint_rules"]) == expected_rule_tuples

        # 4a. Draft update (D1 policy preservation + explicit update):
        #     - Omit evidence policies on cp_lube -> MUST preserve (REQUIRED, DISABLED, OPTIONAL)
        #     - Explicitly set document_evidence_policy=REQUIRED on cp_guide -> updates, keeping
        #       omitted photo=REQUIRED & video=OPTIONAL intact
        #     - Remove cp_belt and switch assignee to TEAM
        upd_1_res = await client.put(
            f"/api/v1/pm/assignments/{batch['id']}",
            headers=_auth("mgr_a"),
            json={
                "name": "CNC Line Q4 PM — Team Assigned",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_1"]),
                "effective_start_date": "2026-12-20",
                "asset_ids": [
                    str(ids["asset_a"]),
                    str(ids["asset_b"]),
                    str(ids["asset_c"]),
                ],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 3,
                        "interval_unit": "DAY",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_guide"]),
                        "interval_value": 2,
                        "interval_unit": "WEEK",
                        "document_evidence_policy": "REQUIRED",
                    },
                ],
            },
        )
        assert upd_1_res.status_code == 200
        upd_1 = upd_1_res.json()
        assert upd_1["assignee_type"] == "TEAM"
        assert upd_1["assignee_team_id"] == str(ids["team_1"])
        assert upd_1["assignee_user_id"] is None
        assert upd_1["checkpoint_rule_count"] == 2
        expected_v2 = [
            (
                str(ids["cp_lube"]),
                "TIME_BASED",
                3,
                "DAY",
                True,
                "REQUIRED",
                "DISABLED",
                "OPTIONAL",
            ),
            (
                str(ids["cp_guide"]),
                "TIME_BASED",
                2,
                "WEEK",
                True,
                "REQUIRED",
                "OPTIONAL",
                "REQUIRED",
            ),
        ]
        assert _sig_tuples(upd_1["checkpoint_rules"]) == expected_v2
        # Existing schedules keep their IDs while receiving updated common rules atomically
        for s in upd_1["schedules"]:
            assert s["id"] == original_schedule_ids[s["asset_id"]]
            assert s["assignee_type"] == "TEAM"
            assert _sig_tuples(s["checkpoint_rules"]) == expected_v2

        # Verify zero duplicate rule rows after repeated updates
        async with engine.connect() as conn:
            upd_sched_rule_rows = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.schedule_checkpoint_rules scr "
                        "JOIN pm.pm_schedules s ON s.id = scr.pm_schedule_id "
                        "WHERE s.assignment_batch_id = :bid;"
                    ),
                    {"bid": batch["id"]},
                )
            ).scalar_one()
            assert upd_sched_rule_rows == 6

        # 4b. Draft update: explicitly reset photo_evidence_policy=DISABLED on cp_lube,
        #     remove Machine C, and re-add cp_belt with video_evidence_policy=REQUIRED
        upd_2_res = await client.put(
            f"/api/v1/pm/assignments/{batch['id']}",
            headers=_auth("mgr_a"),
            json={
                "name": "CNC Line Q4 PM — 2 Machines",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_1"]),
                "effective_start_date": "2026-12-20",
                "asset_ids": [str(ids["asset_a"]), str(ids["asset_b"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 3,
                        "interval_unit": "DAY",
                        "photo_evidence_policy": "DISABLED",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_guide"]),
                        "interval_value": 2,
                        "interval_unit": "WEEK",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_belt"]),
                        "interval_value": 1,
                        "interval_unit": "MONTH",
                        "video_evidence_policy": "REQUIRED",
                    },
                ],
            },
        )
        assert upd_2_res.status_code == 200
        upd_2 = upd_2_res.json()
        assert len(upd_2["schedules"]) == 2
        expected_v3 = [
            (
                str(ids["cp_lube"]),
                "TIME_BASED",
                3,
                "DAY",
                True,
                "DISABLED",
                "DISABLED",
                "OPTIONAL",
            ),
            (
                str(ids["cp_guide"]),
                "TIME_BASED",
                2,
                "WEEK",
                True,
                "REQUIRED",
                "OPTIONAL",
                "REQUIRED",
            ),
            (
                str(ids["cp_belt"]),
                "TIME_BASED",
                1,
                "MONTH",
                False,
                "DISABLED",
                "REQUIRED",
                "DISABLED",
            ),
        ]
        assert _sig_tuples(upd_2["checkpoint_rules"]) == expected_v3
        for s in upd_2["schedules"]:
            assert _sig_tuples(s["checkpoint_rules"]) == expected_v3

        # 4c. Draft update: add Machine C back -> newly added machine gets ALL 3 7-field rules
        upd_3_res = await client.put(
            f"/api/v1/pm/assignments/{batch['id']}",
            headers=_auth("mgr_a"),
            json={
                "name": "CNC Line Q4 PM — 3 Machines Again",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_1"]),
                "effective_start_date": "2026-12-20",
                "asset_ids": [
                    str(ids["asset_a"]),
                    str(ids["asset_b"]),
                    str(ids["asset_c"]),
                ],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 3,
                        "interval_unit": "DAY",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_guide"]),
                        "interval_value": 2,
                        "interval_unit": "WEEK",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_belt"]),
                        "interval_value": 1,
                        "interval_unit": "MONTH",
                    },
                ],
            },
        )
        assert upd_3_res.status_code == 200
        upd_3 = upd_3_res.json()
        assert len(upd_3["schedules"]) == 3
        for s in upd_3["schedules"]:
            assert _sig_tuples(s["checkpoint_rules"]) == expected_v3

        # 4d. Failed draft update (unknown checkpoint) rolls back with ZERO partial divergence
        bad_upd = await client.put(
            f"/api/v1/pm/assignments/{batch['id']}",
            headers=_auth("mgr_a"),
            json={
                "name": "Should Rollback",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_1"]),
                "effective_start_date": "2026-12-25",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(uuid4()),
                        "interval_value": 99,
                        "interval_unit": "DAY",
                        "photo_evidence_policy": "REQUIRED",
                    }
                ],
            },
        )
        assert bad_upd.status_code == 422
        after_bad_upd = (
            await client.get(f"/api/v1/pm/assignments/{batch['id']}", headers=_auth("mgr_a"))
        ).json()
        assert after_bad_upd["name"] == "CNC Line Q4 PM — 3 Machines Again"
        assert len(after_bad_upd["schedules"]) == 3
        assert _sig_tuples(after_bad_upd["checkpoint_rules"]) == expected_v3
        for s in after_bad_upd["schedules"]:
            assert _sig_tuples(s["checkpoint_rules"]) == expected_v3

        # 5. Visibility & location scope isolation
        # Tech 1 (member of team_1) can view; Tech 2 (not in team_1) gets 404; Org B gets 404
        assert (
            await client.get(f"/api/v1/pm/assignments/{batch['id']}", headers=_auth("tech_1"))
        ).status_code == 200
        assert (
            await client.get(f"/api/v1/pm/assignments/{batch['id']}", headers=_auth("tech_2"))
        ).status_code == 404
        assert (
            await client.get(f"/api/v1/pm/assignments/{batch['id']}", headers=_auth("mgr_b"))
        ).status_code == 404

        # Scoped supervisor sees ONLY asset_a (not asset_b / asset_c) in schedules list
        # (1 from single_batch + 1 from 3-asset batch = 2 schedules, all asset_a)
        sup_scheds = (
            await client.get("/api/v1/pm/schedules", headers=_auth("sup_scoped"))
        ).json()
        assert sup_scheds["total"] == 2
        assert all(item["asset_id"] == str(ids["asset_a"]) for item in sup_scheds["items"])

        # Scoped supervisor cannot create batch with ONLY out-of-scope asset_b -> 403
        oos_create = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("sup_scoped"),
            json={
                "name": "Out of Scope",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_1"]),
                "effective_start_date": "2026-12-20",
                "asset_ids": [str(ids["asset_b"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_lube"]),
                        "interval_value": 7,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        assert oos_create.status_code == 403

    await engine.dispose()


@pytest.mark.anyio
async def test_activation_all_or_nothing_partial_consistency_idempotent_concurrent_pause_archive(
    clean_pm_db: None,
) -> None:
    """Verify all-or-nothing, partial, consistency guard, concurrent activate, pause & archive."""
    stub, ids = _seed_stub_fixture()
    application, engine = _make_pm_app_with_stub(stub)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        # Create draft with 1 valid asset + 1 inactive asset using common batch rules
        draft = (
            await client.post(
                "/api/v1/pm/assignments",
                headers=_auth("mgr_a"),
                json={
                    "name": "Mixed Eligibility Batch",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-15",
                    "asset_ids": [str(ids["asset_a"]), str(ids["asset_inactive"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_lube"]),
                            "interval_value": 7,
                            "interval_unit": "DAY",
                        }
                    ],
                },
            )
        ).json()
        batch_id = draft["id"]

        # Explicit validate endpoint reports exact per-asset status
        val = (
            await client.post(
                f"/api/v1/pm/assignments/{batch_id}/validate",
                headers=_auth("mgr_a"),
            )
        ).json()
        assert val["can_activate_all"] is False
        assert val["can_partially_activate"] is True
        assert val["valid_asset_count"] == 1
        assert val["invalid_asset_count"] == 1

        # Default activation (all-or-nothing) MUST block with 409 and activate ZERO schedules
        blocked = await client.post(
            f"/api/v1/pm/assignments/{batch_id}/activate",
            headers=_auth("mgr_a"),
        )
        assert blocked.status_code == 409
        after_blocked = (
            await client.get(f"/api/v1/pm/assignments/{batch_id}", headers=_auth("mgr_a"))
        ).json()
        assert after_blocked["status"] == "DRAFT"
        assert all(s["status"] == "DRAFT" for s in after_blocked["schedules"])

        # Explicit partial activation succeeds -> PARTIALLY_ACTIVE (valid ACTIVE, invalid REJECTED)
        partial_res = await client.post(
            f"/api/v1/pm/assignments/{batch_id}/activate",
            headers=_auth("mgr_a"),
            json={"allow_partial_activation": True},
        )
        assert partial_res.status_code == 200
        partial = partial_res.json()
        assert partial["status"] == "PARTIALLY_ACTIVE"
        assert partial["active_asset_count"] == 1
        assert partial["rejected_asset_count"] == 1
        by_asset_status = {s["asset_id"]: s["status"] for s in partial["schedules"]}
        assert by_asset_status[str(ids["asset_a"])] == "ACTIVE"
        assert by_asset_status[str(ids["asset_inactive"])] == "REJECTED"

        # Editing an activated batch is forbidden (409)
        assert (
            await client.put(
                f"/api/v1/pm/assignments/{batch_id}",
                headers=_auth("mgr_a"),
                json={
                    "name": "Illegal Edit",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-15",
                    "asset_ids": [str(ids["asset_a"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_lube"]),
                            "interval_value": 7,
                            "interval_unit": "DAY",
                        }
                    ],
                },
            )
        ).status_code == 409

        # Idempotent retry of activation does not duplicate schedules
        retry = await client.post(
            f"/api/v1/pm/assignments/{batch_id}/activate",
            headers=_auth("mgr_a"),
            json={"allow_partial_activation": True},
        )
        assert retry.status_code == 200
        assert len(retry.json()["schedules"]) == 2

        # Pause propagates PAUSED to ACTIVE schedule while keeping REJECTED schedule REJECTED
        paused = (
            await client.post(
                f"/api/v1/pm/assignments/{batch_id}/pause",
                headers=_auth("mgr_a"),
            )
        ).json()
        assert paused["status"] == "PAUSED"
        paused_map = {s["asset_id"]: s["status"] for s in paused["schedules"]}
        assert paused_map[str(ids["asset_a"])] == "PAUSED"
        assert paused_map[str(ids["asset_inactive"])] == "REJECTED"

        # Pausing again -> invalid transition (409)
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{batch_id}/pause",
                headers=_auth("mgr_a"),
            )
        ).status_code == 409

        # Archive preserves all historical records without hard deletion
        archived = (
            await client.post(
                f"/api/v1/pm/assignments/{batch_id}/archive",
                headers=_auth("mgr_a"),
            )
        ).json()
        assert archived["status"] == "ARCHIVED"
        assert len(archived["schedules"]) == 2
        assert (
            await client.get(f"/api/v1/pm/assignments/{batch_id}", headers=_auth("mgr_a"))
        ).status_code == 200

        # Activation consistency guard: if a child schedule's rule diverges from batch rules
        # on ANY of the 7 signature fields (frequency, compulsory flag, photo/video/document
        # evidence policy), validation and activation MUST reject with 409
        # PM_ASSIGNMENT_RULE_INCONSISTENCY (both default AND allow_partial_activation=True).
        inconsistent = (
            await client.post(
                "/api/v1/pm/assignments",
                headers=_auth("mgr_a"),
                json={
                    "name": "Consistency Guard Batch",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-15",
                    "asset_ids": [str(ids["asset_a"]), str(ids["asset_b"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_lube"]),
                            "interval_value": 7,
                            "interval_unit": "DAY",
                            "photo_evidence_policy": "REQUIRED",
                            "video_evidence_policy": "DISABLED",
                            "document_evidence_policy": "OPTIONAL",
                        }
                    ],
                },
            )
        ).json()
        sched_b_id = next(
            s["id"] for s in inconsistent["schedules"] if s["asset_id"] == str(ids["asset_b"])
        )

        drift_cases = [
            (
                "interval_value",
                "UPDATE pm.schedule_checkpoint_rules SET interval_value = 99 "
                "WHERE pm_schedule_id = :sid;",
                "UPDATE pm.schedule_checkpoint_rules SET interval_value = 7 "
                "WHERE pm_schedule_id = :sid;",
            ),
            (
                "interval_unit",
                "UPDATE pm.schedule_checkpoint_rules SET interval_unit = 'WEEK' "
                "WHERE pm_schedule_id = :sid;",
                "UPDATE pm.schedule_checkpoint_rules SET interval_unit = 'DAY' "
                "WHERE pm_schedule_id = :sid;",
            ),
            (
                "is_required_snapshot",
                "UPDATE pm.schedule_checkpoint_rules SET is_required_snapshot = FALSE "
                "WHERE pm_schedule_id = :sid;",
                "UPDATE pm.schedule_checkpoint_rules SET is_required_snapshot = TRUE "
                "WHERE pm_schedule_id = :sid;",
            ),
            (
                "photo_evidence_policy",
                "UPDATE pm.schedule_checkpoint_rules SET photo_evidence_policy = 'OPTIONAL' "
                "WHERE pm_schedule_id = :sid;",
                "UPDATE pm.schedule_checkpoint_rules SET photo_evidence_policy = 'REQUIRED' "
                "WHERE pm_schedule_id = :sid;",
            ),
            (
                "video_evidence_policy",
                "UPDATE pm.schedule_checkpoint_rules SET video_evidence_policy = 'REQUIRED' "
                "WHERE pm_schedule_id = :sid;",
                "UPDATE pm.schedule_checkpoint_rules SET video_evidence_policy = 'DISABLED' "
                "WHERE pm_schedule_id = :sid;",
            ),
            (
                "document_evidence_policy",
                "UPDATE pm.schedule_checkpoint_rules SET document_evidence_policy = 'DISABLED' "
                "WHERE pm_schedule_id = :sid;",
                "UPDATE pm.schedule_checkpoint_rules SET document_evidence_policy = 'OPTIONAL' "
                "WHERE pm_schedule_id = :sid;",
            ),
        ]

        for expected_field, corrupt_sql, restore_sql in drift_cases:
            async with engine.begin() as conn:
                await conn.execute(text(corrupt_sql), {"sid": sched_b_id})

            val_drift = (
                await client.post(
                    f"/api/v1/pm/assignments/{inconsistent['id']}/validate",
                    headers=_auth("mgr_a"),
                )
            ).json()
            assert val_drift["can_activate_all"] is False, expected_field
            assert val_drift["can_partially_activate"] is False, expected_field

            act_drift_default = await client.post(
                f"/api/v1/pm/assignments/{inconsistent['id']}/activate",
                headers=_auth("mgr_a"),
            )
            assert act_drift_default.status_code == 409, expected_field
            body = act_drift_default.json()
            assert body["error"] == "PM_ASSIGNMENT_RULE_INCONSISTENCY"
            assert str(ids["asset_b"]) in body["detail"]["inconsistent_asset_ids"]
            inconsistencies = body["detail"]["inconsistencies"]
            assert len(inconsistencies) == 1
            assert inconsistencies[0]["asset_id"] == str(ids["asset_b"])
            assert inconsistencies[0]["template_checkpoint_id"] == str(ids["cp_lube"])
            assert expected_field in inconsistencies[0]["mismatched_fields"]

            act_drift_partial = await client.post(
                f"/api/v1/pm/assignments/{inconsistent['id']}/activate",
                headers=_auth("mgr_a"),
                json={"allow_partial_activation": True},
            )
            assert act_drift_partial.status_code == 409, expected_field
            assert act_drift_partial.json()["error"] == "PM_ASSIGNMENT_RULE_INCONSISTENCY"

            async with engine.begin() as conn:
                await conn.execute(text(restore_sql), {"sid": sched_b_id})

        # Seventh field (`frequency_type`): PostgreSQL CHECK constraints physically forbid
        # persisting any value other than 'TIME_BASED' on both batch and schedule rule tables.
        with pytest.raises(IntegrityError) as sched_ft_exc:
            async with engine.begin() as conn:
                await conn.execute(
                    text(
                        "UPDATE pm.schedule_checkpoint_rules SET frequency_type = 'USAGE_BASED' "
                        "WHERE pm_schedule_id = :sid;"
                    ),
                    {"sid": sched_b_id},
                )
        assert "CheckViolation" in str(sched_ft_exc.value)
        assert "violates check constraint" in str(sched_ft_exc.value)

        with pytest.raises(IntegrityError) as batch_ft_exc:
            async with engine.begin() as conn:
                await conn.execute(
                    text(
                        "UPDATE pm.assignment_batch_checkpoint_rules "
                        "SET frequency_type = 'CONDITION_BASED' "
                        "WHERE assignment_batch_id = :bid;"
                    ),
                    {"bid": inconsistent["id"]},
                )
        assert "CheckViolation" in str(batch_ft_exc.value)
        assert "violates check constraint" in str(batch_ft_exc.value)

        # Consistency restored -> concurrent activation succeeds with zero duplicate schedules

        r1, r2 = await asyncio.gather(
            client.post(
                f"/api/v1/pm/assignments/{inconsistent['id']}/activate",
                headers=_auth("mgr_a"),
            ),
            client.post(
                f"/api/v1/pm/assignments/{inconsistent['id']}/activate",
                headers=_auth("mgr_a"),
            ),
        )
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert len(r1.json()["schedules"]) == 2
        assert len(r2.json()["schedules"]) == 2
        assert r1.json()["status"] == "ACTIVE"

        # Technician lacks create/activate/pause/archive -> 403
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{inconsistent['id']}/pause",
                headers=_auth("tech_1"),
            )
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{inconsistent['id']}/archive",
                headers=_auth("tech_1"),
            )
        ).status_code == 403

    await engine.dispose()

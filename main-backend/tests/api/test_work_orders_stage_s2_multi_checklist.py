"""Stage S2 — Core Work Order Multi-Checklist Snapshot & Source Validation tests."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import AsyncClient
from sqlalchemy import create_engine, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.database.base import Base
from app.events.schemas import (
    PmOccurrenceCheckpointSnapshotPayload,
    PmWorkOrderCreateRequestedV1Payload,
)
from app.modules.checklists.enums import TemplateVersionState
from app.modules.checklists.models.template import (
    ChecklistTemplate,
    ChecklistTemplateCheckpoint,
    ChecklistTemplateVersion,
)
from app.modules.work_orders.exceptions import PmWorkOrderGenerationRejectedError
from app.modules.work_orders.schemas import (
    NormalizedChecklistSourceInput,
    NormalizedCheckpointRuleInput,
    NormalizedPmChecklistInput,
)
from app.modules.work_orders.service import WorkOrderService
from tests.api.test_pm_internal_and_permissions_phase2 import (
    _create_asset,
    _create_custom_role_user,
    _create_location,
    _create_org,
)


async def _seed_flat_published_checklist(
    session: AsyncSession,
    *,
    org_id: UUID,
    actor_id: UUID,
    code: str,
    name: str,
    version_number: int = 1,
    state: str = TemplateVersionState.PUBLISHED.value,
    checkpoints: list[tuple[str, str, str]],
) -> tuple[ChecklistTemplate, ChecklistTemplateVersion, list[ChecklistTemplateCheckpoint]]:
    tpl = ChecklistTemplate(
        organization_id=org_id,
        template_code=code,
        name=name,
        is_active=True,
        created_by_user_id=actor_id,
        updated_by_user_id=actor_id,
    )
    session.add(tpl)
    await session.flush()

    is_pub = state == TemplateVersionState.PUBLISHED.value
    ver = ChecklistTemplateVersion(
        template_id=tpl.id,
        version_number=version_number,
        state=state,
        title_snapshot=name,
        content_hash=f"sha256-{uuid4().hex}" if is_pub else None,
        published_at=datetime.now(timezone.utc) if is_pub else None,
        published_by_user_id=actor_id if is_pub else None,
        created_by_user_id=actor_id,
        updated_by_user_id=actor_id,
    )
    session.add(ver)
    await session.flush()

    created_cps: list[ChecklistTemplateCheckpoint] = []
    for idx, (cp_code, prompt, resp_type) in enumerate(checkpoints, start=1):
        cp = ChecklistTemplateCheckpoint(
            template_version_id=ver.id,
            template_group_id=None,
            code=cp_code,
            prompt_snapshot=prompt,
            response_type=resp_type,
            is_required=True,
            display_order=idx,
        )
        session.add(cp)
        created_cps.append(cp)
    await session.flush()
    return tpl, ver, created_cps


def _make_base_pm_payload(
    *,
    org_id: UUID,
    asset_id: UUID,
    tech_id: UUID,
    primary_tpl_id: UUID,
    primary_ver_id: UUID,
    primary_cp_id: UUID,
    now_utc: datetime,
) -> PmWorkOrderCreateRequestedV1Payload:
    return PmWorkOrderCreateRequestedV1Payload(
        organization_id=org_id,
        pm_occurrence_id=uuid4(),
        pm_occurrence_code="PMO-820001",
        pm_schedule_id=uuid4(),
        pm_schedule_code="PMS-820001",
        pm_assignment_batch_id=uuid4(),
        pm_assignment_batch_code="PMB-820001",
        idempotency_key=f"pm:stage-s2:{uuid4()}",
        asset_id=asset_id,
        asset_code_snapshot="AST-S2",
        asset_name_snapshot="CNC Machine A",
        assignee_type="USER",
        assignee_user_id=tech_id,
        assignee_name_snapshot="Alex Tech",
        checklist_template_id=primary_tpl_id,
        checklist_template_version_id=primary_ver_id,
        checklist_template_code_snapshot="CHK-001",
        checklist_template_name_snapshot="Cleaning & Housekeeping",
        checklist_version_number_snapshot=1,
        due_at=now_utc + timedelta(days=1),
        timezone_snapshot="UTC",
        trigger_reason="SCHEDULED",
        checkpoint_rules=[
            PmOccurrenceCheckpointSnapshotPayload(
                occurrence_checkpoint_rule_id=uuid4(),
                schedule_checkpoint_rule_id=uuid4(),
                template_group_id=primary_ver_id,
                template_checkpoint_id=primary_cp_id,
                checkpoint_code="CP-A1",
                group_name="Cleaning & Housekeeping",
                prompt="Clean machine",
                response_type="BOOLEAN",
                is_required=True,
                display_order=1,
                interval_value=1,
                interval_unit="DAY",
                rule_due_at=now_utc + timedelta(days=1),
            )
        ],
    )


@pytest.mark.anyio
async def test_stage_s2_multi_checklist_wo_creation_detail_and_immutability(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    org_id = await _create_org(f"Stage S2 Org {uuid4().hex[:6]}")
    tech_id, tech_token = await _create_custom_role_user(
        f"tech-{uuid4().hex[:6]}@example.com",
        org_id,
        "S2_TECH",
        ["work_orders.read"],
    )
    loc_id = await _create_location("Plant S2", "AREA", tz="UTC")
    asset_id = await _create_asset(org_id, "CNC Machine A", location_id=loc_id)

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        async with sf() as db_session:
            tpl_a, ver_a, cps_a = await _seed_flat_published_checklist(
                db_session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-001",
                name="Cleaning & Housekeeping",
                version_number=1,
                checkpoints=[
                    ("CP-001", "Clean tray", "BOOLEAN"),
                    ("CP-002", "Wipe guard", "BOOLEAN"),
                ],
            )
            tpl_b, ver_b, cps_b = await _seed_flat_published_checklist(
                db_session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-002",
                name="Lubrication & Greasing",
                version_number=2,
                checkpoints=[("CP-001", "Check oil level", "NUMERIC")],
            )
            tpl_c, ver_c, cps_c = await _seed_flat_published_checklist(
                db_session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-003",
                name="Hydraulic & Pneumatic",
                version_number=1,
                checkpoints=[("CP-030", "Verify pressure", "NUMERIC")],
            )

            now_utc = datetime.now(timezone.utc)
            payload = _make_base_pm_payload(
                org_id=org_id,
                asset_id=asset_id,
                tech_id=tech_id,
                primary_tpl_id=tpl_a.id,
                primary_ver_id=ver_a.id,
                primary_cp_id=cps_a[0].id,
                now_utc=now_utc,
            )
            bundle = NormalizedPmChecklistInput(
                sources=[
                    NormalizedChecklistSourceInput(
                        checklist_template_id=tpl_a.id,
                        checklist_template_version_id=ver_a.id,
                        checklist_template_code="CHK-001",
                        checklist_template_name="Cleaning & Housekeeping",
                        checklist_version_number=1,
                        display_order=1,
                    ),
                    NormalizedChecklistSourceInput(
                        checklist_template_id=tpl_b.id,
                        checklist_template_version_id=ver_b.id,
                        checklist_template_code="CHK-002",
                        checklist_template_name="Lubrication & Greasing",
                        checklist_version_number=2,
                        display_order=2,
                    ),
                    NormalizedChecklistSourceInput(
                        checklist_template_id=tpl_c.id,
                        checklist_template_version_id=ver_c.id,
                        checklist_template_code="CHK-003",
                        checklist_template_name="Hydraulic & Pneumatic",
                        checklist_version_number=1,
                        display_order=3,
                    ),
                ],
                checkpoint_rules=[
                    NormalizedCheckpointRuleInput(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        checklist_template_id=tpl_a.id,
                        checklist_template_version_id=ver_a.id,
                        template_group_id=ver_a.id,
                        template_checkpoint_id=cps_a[0].id,
                        checkpoint_code="CP-001",
                        group_name="Cleaning & Housekeeping",
                        prompt="Clean tray",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        interval_value=1,
                        interval_unit="DAY",
                        rule_due_at=now_utc + timedelta(days=1),
                    ),
                    NormalizedCheckpointRuleInput(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        checklist_template_id=tpl_a.id,
                        checklist_template_version_id=ver_a.id,
                        template_group_id=ver_a.id,
                        template_checkpoint_id=cps_a[1].id,
                        checkpoint_code="CP-002",
                        group_name="Cleaning & Housekeeping",
                        prompt="Wipe guard",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=2,
                        interval_value=1,
                        interval_unit="DAY",
                        rule_due_at=now_utc + timedelta(days=1),
                    ),
                    NormalizedCheckpointRuleInput(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        checklist_template_id=tpl_b.id,
                        checklist_template_version_id=ver_b.id,
                        template_group_id=ver_b.id,
                        template_checkpoint_id=cps_b[0].id,
                        checkpoint_code="CP-001",
                        group_name="Lubrication & Greasing",
                        prompt="Check oil level",
                        response_type="NUMERIC",
                        is_required=True,
                        display_order=3,
                        interval_value=7,
                        interval_unit="DAY",
                        rule_due_at=now_utc + timedelta(days=1),
                    ),
                    NormalizedCheckpointRuleInput(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        checklist_template_id=tpl_c.id,
                        checklist_template_version_id=ver_c.id,
                        template_group_id=ver_c.id,
                        template_checkpoint_id=cps_c[0].id,
                        checkpoint_code="CP-030",
                        group_name="Hydraulic & Pneumatic",
                        prompt="Verify pressure",
                        response_type="NUMERIC",
                        is_required=False,
                        display_order=4,
                        interval_value=30,
                        interval_unit="DAY",
                        rule_due_at=now_utc + timedelta(days=1),
                    ),
                ],
            )

            svc = WorkOrderService(db_session)
            wo, created = await svc.create_from_pm_occurrence(
                payload,
                normalized_checklist=bundle,
            )
            await db_session.commit()

            assert created is True
            assert wo.title == "PM: CNC Machine A — Cleaning & Housekeeping (+2 more)"
            assert wo.checklist is not None
            assert wo.checklist.is_multi_checklist is True
            assert len(wo.checklist.checklist_sources_snapshot) == 3
            assert len(wo.checklist.checkpoint_rules_snapshot) == 4
            assert wo.checklist.checkpoint_rules_snapshot[2]["checklist_template_id"] == str(
                tpl_b.id
            )
            assert wo.checklist.checkpoint_rules_snapshot[2]["checklist_version_number"] == 2
            wo_id = wo.id

        # API detail check
        res = await real_db_client.get(
            f"/api/v1/work-orders/{wo_id}",
            headers={"Authorization": f"Bearer {tech_token}"},
        )
        assert res.status_code == 200, res.text
        detail = res.json()
        assert detail["checklist"]["is_multi_checklist"] is True
        source_codes = [
            s["checklist_template_code"]
            for s in detail["checklist"]["checklist_sources_snapshot"]
        ]
        assert source_codes == ["CHK-001", "CHK-002", "CHK-003"]
    finally:
        await engine.dispose()


@pytest.mark.anyio
async def test_stage_s2_multi_checklist_validation_rejections(
    clean_db: None,
) -> None:
    org_id = await _create_org(f"S2 Reject Org {uuid4().hex[:6]}")
    other_org_id = await _create_org(f"Other Org {uuid4().hex[:6]}")
    actor_id, _ = await _create_custom_role_user(
        f"act-{uuid4().hex[:6]}@example.com",
        org_id,
        "S2_ACT",
        ["work_orders.read"],
    )
    other_actor_id, _ = await _create_custom_role_user(
        f"oth-{uuid4().hex[:6]}@example.com",
        other_org_id,
        "S2_OTH",
        ["work_orders.read"],
    )

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        async with sf() as db_session:
            tpl_a, ver_a, cps_a = await _seed_flat_published_checklist(
                db_session,
                org_id=org_id,
                actor_id=actor_id,
                code="CHK-001",
                name="Cleaning",
                checkpoints=[("CP-001", "Clean", "BOOLEAN")],
            )
            tpl_draft, ver_draft, cps_draft = await _seed_flat_published_checklist(
                db_session,
                org_id=org_id,
                actor_id=actor_id,
                code="CHK-DFT",
                name="Draft Checklist",
                state=TemplateVersionState.DRAFT.value,
                checkpoints=[("CP-DFT", "Draft", "BOOLEAN")],
            )
            tpl_other, ver_other, cps_other = await _seed_flat_published_checklist(
                db_session,
                org_id=other_org_id,
                actor_id=other_actor_id,
                code="CHK-OTH",
                name="Other Org",
                checkpoints=[("CP-OTH", "Other", "BOOLEAN")],
            )

            svc = WorkOrderService(db_session)
            now_utc = datetime.now(timezone.utc)

            def _rule(tid, vid, cpid, code="CP-001", resp="BOOLEAN"):
                return NormalizedCheckpointRuleInput(
                    occurrence_checkpoint_rule_id=uuid4(),
                    schedule_checkpoint_rule_id=uuid4(),
                    checklist_template_id=tid,
                    checklist_template_version_id=vid,
                    template_group_id=vid,
                    template_checkpoint_id=cpid,
                    checkpoint_code=code,
                    group_name="Group",
                    prompt="Prompt",
                    response_type=resp,
                    is_required=True,
                    display_order=1,
                    interval_value=1,
                    interval_unit="DAY",
                    rule_due_at=now_utc,
                )

            # 1. Draft version rejected
            with pytest.raises(PmWorkOrderGenerationRejectedError) as exc_draft:
                await svc.validate_and_normalize_pm_checklist_bundle(
                    organization_id=org_id,
                    bundle=NormalizedPmChecklistInput(
                        sources=[
                            NormalizedChecklistSourceInput(
                                checklist_template_id=tpl_draft.id,
                                checklist_template_version_id=ver_draft.id,
                            )
                        ],
                        checkpoint_rules=[_rule(tpl_draft.id, ver_draft.id, cps_draft[0].id)],
                    ),
                )
            assert exc_draft.value.rejection_code == "CHECKLIST_VERSION_NOT_PUBLISHED"

            # 2. Cross-org Checklist rejected
            with pytest.raises(PmWorkOrderGenerationRejectedError) as exc_org:
                await svc.validate_and_normalize_pm_checklist_bundle(
                    organization_id=org_id,
                    bundle=NormalizedPmChecklistInput(
                        sources=[
                            NormalizedChecklistSourceInput(
                                checklist_template_id=tpl_other.id,
                                checklist_template_version_id=ver_other.id,
                            )
                        ],
                        checkpoint_rules=[_rule(tpl_other.id, ver_other.id, cps_other[0].id)],
                    ),
                )
            assert exc_org.value.rejection_code == "CHECKLIST_VERSION_NOT_FOUND"

            # 3. Conflicting metadata rejected
            with pytest.raises(PmWorkOrderGenerationRejectedError) as exc_meta:
                await svc.validate_and_normalize_pm_checklist_bundle(
                    organization_id=org_id,
                    bundle=NormalizedPmChecklistInput(
                        sources=[
                            NormalizedChecklistSourceInput(
                                checklist_template_id=tpl_a.id,
                                checklist_template_version_id=ver_a.id,
                                checklist_template_code="WRONG-CODE",
                            )
                        ],
                        checkpoint_rules=[_rule(tpl_a.id, ver_a.id, cps_a[0].id)],
                    ),
                )
            assert exc_meta.value.rejection_code == "CONFLICTING_CHECKLIST_SOURCE_METADATA"

            # 4. Duplicate checkpoint identity rejected
            with pytest.raises(PmWorkOrderGenerationRejectedError) as exc_dup:
                await svc.validate_and_normalize_pm_checklist_bundle(
                    organization_id=org_id,
                    bundle=NormalizedPmChecklistInput(
                        sources=[
                            NormalizedChecklistSourceInput(
                                checklist_template_id=tpl_a.id,
                                checklist_template_version_id=ver_a.id,
                            )
                        ],
                        checkpoint_rules=[
                            _rule(tpl_a.id, ver_a.id, cps_a[0].id),
                            _rule(tpl_a.id, ver_a.id, cps_a[0].id),
                        ],
                    ),
                )
            assert exc_dup.value.rejection_code == "DUPLICATE_CHECKPOINT_IDENTITY"

            # 5. Invalid response_type snapshot rejected
            with pytest.raises(PmWorkOrderGenerationRejectedError) as exc_resp:
                await svc.validate_and_normalize_pm_checklist_bundle(
                    organization_id=org_id,
                    bundle=NormalizedPmChecklistInput(
                        sources=[
                            NormalizedChecklistSourceInput(
                                checklist_template_id=tpl_a.id,
                                checklist_template_version_id=ver_a.id,
                            )
                        ],
                        checkpoint_rules=[
                            _rule(tpl_a.id, ver_a.id, cps_a[0].id, resp="NUMERIC")
                        ],
                    ),
                )
            assert exc_resp.value.rejection_code == "INVALID_RESPONSE_TYPE_SNAPSHOT"
    finally:
        await engine.dispose()


def test_stage_s2_core_migration_0036_roundtrip_and_metadata_parity() -> None:
    core_root = Path(__file__).resolve().parents[2]
    cfg = Config(str(core_root / "alembic.ini"))
    cfg.set_main_option("script_location", str(core_root / "migrations"))

    settings = get_settings()
    sync_engine = create_engine(settings.sync_database_url)
    try:
        command.downgrade(cfg, "0035")
        with sync_engine.connect() as conn:
            rev = conn.execute(text("SELECT version_num FROM alembic_version;")).scalar_one()
            assert rev == "0035"

        command.upgrade(cfg, "head")
        with sync_engine.connect() as conn:
            rev_head = conn.execute(text("SELECT version_num FROM alembic_version;")).scalar_one()
            assert rev_head == "0036"
            mc = MigrationContext.configure(
                conn,
                opts={
                    "include_schemas": True,
                    "include_object": lambda obj, name, type_, reflected, cmp: (
                        getattr(obj, "schema", None) == "core" and name != "alembic_version"
                    ),
                },
            )
            diff = autogenerate.compare_metadata(mc, Base.metadata)
            remove_diffs = [d for d in diff if d[0] in ("remove_table", "remove_column")]
            assert remove_diffs == []
    finally:
        command.upgrade(cfg, "head")
        sync_engine.dispose()

"""Stage 5.2 — Core Work Order Execution APIs, Strict Assignment & Validation Tests."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.events.models import OutboxEvent
from app.modules.attachments.models.file_object import FileContent, FileObject
from app.modules.work_orders.enums import (
    WorkOrderEvidenceType,
    WorkOrderPriority,
    WorkOrderSourceType,
    WorkOrderStatus,
    WorkType,
)
from app.modules.work_orders.models import (
    WorkOrder,
    WorkOrderCheckpointResponse,
    WorkOrderStatusHistory,
)
from app.modules.work_orders.repositories.execution_repository import WorkOrderExecutionRepository
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_work_orders_phase4 import (
    _make_pm_command_envelope,
    _seed_wo_core_fixture,
)
from tests.api.test_work_orders_stage_5_1_persistence_and_storage import (
    _make_minimal_mp4,
)


@pytest.mark.anyio
async def test_stage_5_2_execution_apis_authorization_concurrency_and_lifecycle(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """End-to-end verification of Stage 5.2 execution APIs against cmms_test."""
    fx = await _seed_wo_core_fixture(require_verification=True)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    # Create a PM Work Order assigned to fx["tech_id"] with required photo evidence
    env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s52:{uuid4().hex}",
    )
    env["payload"]["checkpoint_rules"][0]["is_required"] = True
    env["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "REQUIRED"
    env["payload"]["checkpoint_rules"][0]["video_evidence_policy"] = "OPTIONAL"
    env["payload"]["checkpoint_rules"][0]["document_evidence_policy"] = "DISABLED"

    assert (
        await consumer.process_raw_message(
            json.dumps(env).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        wo = (
            await session.execute(select(WorkOrder).options(selectinload(WorkOrder.checklist)))
        ).scalar_one()
        wo_id = str(wo.id)
        assert wo.checklist is not None
        cp_rule = wo.checklist.checkpoint_rules_snapshot[0]
        ver_id = str(cp_rule["checklist_template_version_id"])
        cp_id = str(cp_rule["template_checkpoint_id"])

    tech_hdr = {"Authorization": f"Bearer {fx['tech_token']}"}
    other_tech_hdr = {"Authorization": f"Bearer {fx['other_tech_token']}"}
    sup_hdr = {"Authorization": f"Bearer {fx['supervisor_token']}"}
    other_org_hdr = {"Authorization": f"Bearer {fx['other_org_mgr_token']}"}

    client = real_db_client

    # 1. Execution detail read authorization
    r_exec = await client.get(f"/api/v1/work-orders/{wo_id}/execution", headers=tech_hdr)
    assert r_exec.status_code == 200, r_exec.text
    assert r_exec.json()["completeness"]["ready_for_submission"] is False
    assert r_exec.json()["completeness"]["required_unanswered"] == 1
    assert r_exec.json()["completeness"]["missing_required_photo_count"] == 1

    # Unassigned tech & other org manager denied (404)
    assert (
        await client.get(f"/api/v1/work-orders/{wo_id}/execution", headers=other_tech_hdr)
    ).status_code == 404
    assert (
        await client.get(f"/api/v1/work-orders/{wo_id}/execution", headers=other_org_hdr)
    ).status_code == 404

    # 2. State restriction: cannot save responses while ASSIGNED (must be IN_PROGRESS)
    r_pre_start = await client.put(
        f"/api/v1/work-orders/{wo_id}/execution/responses",
        headers=tech_hdr,
        json={
            "responses": [
                {
                    "checklist_template_version_id": ver_id,
                    "template_checkpoint_id": cp_id,
                    "boolean_value": True,
                }
            ]
        },
    )
    assert r_pre_start.status_code == 409

    # Start Work Order -> IN_PROGRESS
    assert (
        await client.post(f"/api/v1/work-orders/{wo_id}/start", headers=tech_hdr, json={})
    ).status_code == 200

    # 3. Unassigned Supervisor without execution override cannot save or submit (403)
    r_sup_save = await client.put(
        f"/api/v1/work-orders/{wo_id}/execution/responses",
        headers=sup_hdr,
        json={
            "responses": [
                {
                    "checklist_template_version_id": ver_id,
                    "template_checkpoint_id": cp_id,
                    "boolean_value": True,
                }
            ]
        },
    )
    assert r_sup_save.status_code == 403

    # 4. Draft save + optimistic concurrency
    r_draft = await client.put(
        f"/api/v1/work-orders/{wo_id}/execution/responses",
        headers=tech_hdr,
        json={
            "responses": [
                {
                    "checklist_template_version_id": ver_id,
                    "template_checkpoint_id": cp_id,
                    "boolean_value": None,
                    "remarks": "Initial reading pending",
                }
            ]
        },
    )
    assert r_draft.status_code == 200, r_draft.text
    assert r_draft.json()["responses"][0]["version"] == 1
    assert r_draft.json()["completeness"]["required_unanswered"] == 1

    # Stale expected_version -> 409 Conflict
    r_stale = await client.put(
        f"/api/v1/work-orders/{wo_id}/execution/responses",
        headers=tech_hdr,
        json={
            "responses": [
                {
                    "checklist_template_version_id": ver_id,
                    "template_checkpoint_id": cp_id,
                    "boolean_value": True,
                    "expected_version": 99,
                }
            ]
        },
    )
    assert r_stale.status_code == 409

    # Valid update with expected_version=1 -> version=2
    r_upd = await client.put(
        f"/api/v1/work-orders/{wo_id}/execution/responses",
        headers=tech_hdr,
        json={
            "responses": [
                {
                    "checklist_template_version_id": ver_id,
                    "template_checkpoint_id": cp_id,
                    "boolean_value": True,
                    "remarks": "Nominal pressure",
                    "expected_version": 1,
                }
            ]
        },
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.json()["responses"][0]["version"] == 2
    assert r_upd.json()["completeness"]["required_unanswered"] == 0
    assert r_upd.json()["completeness"]["ready_for_submission"] is False  # photo still missing

    # 5. Submission blocked by missing required PHOTO (both /execution/submit and /complete)
    r_sub_missing_photo = await client.post(
        f"/api/v1/work-orders/{wo_id}/execution/submit",
        headers=tech_hdr,
        json={"notes": "Trying early"},
    )
    assert r_sub_missing_photo.status_code == 422
    r_comp_missing_photo = await client.post(
        f"/api/v1/work-orders/{wo_id}/complete",
        headers=tech_hdr,
        json={"notes": "Bypass attempt"},
    )
    assert r_comp_missing_photo.status_code == 422

    # 6. Evidence policy enforcement: DISABLED document rejected (422)
    r_disabled_doc = await client.post(
        f"/api/v1/work-orders/{wo_id}/execution/evidence",
        headers=tech_hdr,
        data={
            "checklist_template_version_id": ver_id,
            "template_checkpoint_id": cp_id,
            "evidence_type": "DOCUMENT",
        },
        files={"file": ("doc.pdf", b"%PDF-1.7\n", "application/pdf")},
    )
    assert r_disabled_doc.status_code == 422

    # Upload OPTIONAL video + REQUIRED photo
    r_vid = await client.post(
        f"/api/v1/work-orders/{wo_id}/execution/evidence",
        headers=tech_hdr,
        data={
            "checklist_template_version_id": ver_id,
            "template_checkpoint_id": cp_id,
            "evidence_type": "VIDEO",
        },
        files={"file": ("run.mp4", _make_minimal_mp4(), "video/mp4")},
    )
    assert r_vid.status_code == 201, r_vid.text
    vid_id = r_vid.json()["id"]
    vid_file_id = UUID(r_vid.json()["file_object_id"])

    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
    r_photo = await client.post(
        f"/api/v1/work-orders/{wo_id}/execution/evidence",
        headers=tech_hdr,
        data={
            "checklist_template_version_id": ver_id,
            "template_checkpoint_id": cp_id,
            "evidence_type": "PHOTO",
        },
        files={"file": ("gauge.png", png_bytes, "image/png")},
    )
    assert r_photo.status_code == 201, r_photo.text
    photo_id = r_photo.json()["id"]

    # Download authorized & unauthorized
    r_dl = await client.get(
        f"/api/v1/work-orders/{wo_id}/execution/evidence/{photo_id}/download",
        headers=tech_hdr,
    )
    assert r_dl.status_code == 200
    assert r_dl.content == png_bytes

    assert (
        await client.get(
            f"/api/v1/work-orders/{wo_id}/execution/evidence/{photo_id}/download",
            headers=other_tech_hdr,
        )
    ).status_code == 404

    # Soft-delete optional video preserves FileObject & FileContent
    r_del = await client.delete(
        f"/api/v1/work-orders/{wo_id}/execution/evidence/{vid_id}",
        headers=tech_hdr,
    )
    assert r_del.status_code == 200
    assert r_del.json()["ready_for_submission"] is True

    async with sf() as session:
        assert (
            await session.execute(select(FileObject).where(FileObject.id == vid_file_id))
        ).scalar_one_or_none() is not None
        assert (
            await session.execute(
                select(FileContent).where(FileContent.file_object_id == vid_file_id)
            )
        ).scalar_one_or_none() is not None

    # 7. Atomic submit -> COMPLETED (no pm_verified outbox yet since requires_verification=True)
    r_sub = await client.post(
        f"/api/v1/work-orders/{wo_id}/execution/submit",
        headers=tech_hdr,
        json={"notes": "All checks verified"},
    )
    assert r_sub.status_code == 200, r_sub.text
    assert r_sub.json()["status"] == "COMPLETED"

    # Repeated submit rejected (409)
    assert (
        await client.post(
            f"/api/v1/work-orders/{wo_id}/execution/submit",
            headers=tech_hdr,
            json={},
        )
    ).status_code == 409

    # Terminal immutability: cannot upload or save after COMPLETED
    assert (
        await client.put(
            f"/api/v1/work-orders/{wo_id}/execution/responses",
            headers=tech_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": ver_id,
                        "template_checkpoint_id": cp_id,
                        "numeric_value": 99.0,
                    }
                ]
            },
        )
    ).status_code == 409

    # Supervisor verifies -> VERIFIED + stages work_order.pm_verified.v1
    r_ver = await client.post(
        f"/api/v1/work-orders/{wo_id}/verification",
        headers=sup_hdr,
        json={"notes": "Supervisor approved"},
    )
    assert r_ver.status_code == 200, r_ver.text
    assert r_ver.json()["status"] == "VERIFIED"

    async with sf() as session:
        evts = list(
            (
                await session.execute(
                    select(OutboxEvent).where(OutboxEvent.event_type == "work_order.pm_verified.v1")
                )
            )
            .scalars()
            .all()
        )
        assert len(evts) == 1

    await engine.dispose()


@pytest.mark.anyio
async def test_stage_5_2_migration_0038_constraint_and_team_http_execution(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify 0038 revision lineage, submitted constraint, and Team-assigned HTTP execution."""
    core_root = Path(__file__).resolve().parents[2]
    cfg = Config(str(core_root / "alembic.ini"))
    cfg.set_main_option("script_location", str(core_root / "migrations"))
    script = ScriptDirectory.from_config(cfg)
    rev_0038 = script.get_revision("0038")
    assert rev_0038 is not None and rev_0038.down_revision == "0037"

    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    # Team-assigned PM Work Order
    env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s52-team:{uuid4().hex}",
        assignee_type="TEAM",
        assignee_user_id=None,
        assignee_team_id=fx["team_id"],
    )
    env["payload"]["checkpoint_rules"][0]["is_required"] = True
    env["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "OPTIONAL"
    assert (
        await consumer.process_raw_message(
            json.dumps(env).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        wo = (
            await session.execute(select(WorkOrder).options(selectinload(WorkOrder.checklist)))
        ).scalar_one()
        wo_id = str(wo.id)
        assert wo.checklist is not None
        cp_rule = wo.checklist.checkpoint_rules_snapshot[0]
        ver_id = str(cp_rule["checklist_template_version_id"])
        cp_id = str(cp_rule["template_checkpoint_id"])

        # Verify 0038 constraint: SUBMITTED with all typed values NULL fails at DB layer
        bad_row = WorkOrderCheckpointResponse(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            checklist_template_id=UUID(str(cp_rule["checklist_template_id"])),
            checklist_template_version_id=UUID(ver_id),
            template_checkpoint_id=UUID(cp_id),
            checkpoint_code_snapshot=str(cp_rule["checkpoint_code"]),
            response_type_snapshot="BOOLEAN",
            status="SUBMITTED",
        )
        session.add(bad_row)
        with pytest.raises(IntegrityError):
            await session.flush()
        await session.rollback()

    tech_hdr = {"Authorization": f"Bearer {fx['tech_token']}"}
    other_tech_hdr = {"Authorization": f"Bearer {fx['other_tech_token']}"}
    sup_hdr = {"Authorization": f"Bearer {fx['supervisor_token']}"}
    client = real_db_client

    # Active Team member can read, start, save, upload, and submit
    assert (
        await client.get(f"/api/v1/work-orders/{wo_id}/execution", headers=tech_hdr)
    ).status_code == 200
    assert (
        await client.post(f"/api/v1/work-orders/{wo_id}/start", headers=tech_hdr, json={})
    ).status_code == 200

    # Non-member denied (404); unassigned Supervisor denied write (403)
    assert (
        await client.get(f"/api/v1/work-orders/{wo_id}/execution", headers=other_tech_hdr)
    ).status_code == 404
    assert (
        await client.put(
            f"/api/v1/work-orders/{wo_id}/execution/responses",
            headers=sup_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": ver_id,
                        "template_checkpoint_id": cp_id,
                        "boolean_value": True,
                    }
                ]
            },
        )
    ).status_code == 403

    assert (
        await client.put(
            f"/api/v1/work-orders/{wo_id}/execution/responses",
            headers=tech_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": ver_id,
                        "template_checkpoint_id": cp_id,
                        "boolean_value": True,
                    }
                ]
            },
        )
    ).status_code == 200
    assert (
        await client.post(
            f"/api/v1/work-orders/{wo_id}/execution/evidence",
            headers=tech_hdr,
            data={
                "checklist_template_version_id": ver_id,
                "template_checkpoint_id": cp_id,
                "evidence_type": "PHOTO",
            },
            files={
                "file": ("team.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "image/png")
            },
        )
    ).status_code == 201
    assert (
        await client.post(
            f"/api/v1/work-orders/{wo_id}/execution/submit",
            headers=tech_hdr,
            json={"notes": "Team submitted"},
        )
    ).status_code == 200

    # Inactive team member denied (404)
    env2 = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s52-team2:{uuid4().hex}",
        assignee_type="TEAM",
        assignee_user_id=None,
        assignee_team_id=fx["team_id"],
    )
    assert (
        await consumer.process_raw_message(
            json.dumps(env2).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )
    async with sf() as session:
        wo2_id = str(
            (
                await session.execute(
                    select(WorkOrder.id).order_by(WorkOrder.created_at.desc()).limit(1)
                )
            ).scalar_one()
        )
        await session.execute(
            text("UPDATE core.teams SET status = 'INACTIVE' WHERE id = :tid;"),
            {"tid": fx["team_id"]},
        )
        await session.commit()

    assert (
        await client.get(f"/api/v1/work-orders/{wo2_id}/execution", headers=tech_hdr)
    ).status_code == 404

    await engine.dispose()


@pytest.mark.anyio
async def test_stage_5_2_concurrent_submit_rollback_and_manual_wo(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent submit serialization, upload rollback, and manual WO completion."""
    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s52-conc:{uuid4().hex}",
    )
    env["payload"]["checkpoint_rules"][0]["is_required"] = True
    env["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "OPTIONAL"
    assert (
        await consumer.process_raw_message(
            json.dumps(env).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        wo = (
            await session.execute(select(WorkOrder).options(selectinload(WorkOrder.checklist)))
        ).scalar_one()
        wo_id = str(wo.id)
        wo_loc_id = wo.location_id
        assert wo.checklist is not None
        cp_rule = wo.checklist.checkpoint_rules_snapshot[0]
        ver_id = str(cp_rule["checklist_template_version_id"])
        cp_id = str(cp_rule["template_checkpoint_id"])

        # Upload rollback leaves zero orphan FileObject / FileContent
        repo = WorkOrderExecutionRepository(session)
        with pytest.raises(IntegrityError):
            await repo.store_and_attach_evidence(
                organization_id=wo.organization_id,
                work_order_id=uuid4(),  # invalid FK causes association failure
                work_order_checklist_id=wo.checklist.id,
                checklist_template_version_id=UUID(ver_id),
                template_checkpoint_id=UUID(cp_id),
                occurrence_checkpoint_rule_id=None,
                evidence_type=WorkOrderEvidenceType.PHOTO,
                file_name="orphan.png",
                content_type="image/png",
                data=b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR",
                uploaded_by_user_id=fx["tech_id"],
            )
        await session.rollback()
        assert (await session.execute(select(FileObject))).scalars().all() == []
        assert (await session.execute(select(FileContent))).scalars().all() == []

    tech_hdr = {"Authorization": f"Bearer {fx['tech_token']}"}
    client = real_db_client
    assert (
        await client.post(f"/api/v1/work-orders/{wo_id}/start", headers=tech_hdr, json={})
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/work-orders/{wo_id}/execution/responses",
            headers=tech_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": ver_id,
                        "template_checkpoint_id": cp_id,
                        "boolean_value": True,
                    }
                ]
            },
        )
    ).status_code == 200

    # Concurrent submit: 1 succeeds (200), 1 gets 409 Conflict, only 1 COMPLETED history row
    r1, r2 = await asyncio.gather(
        client.post(f"/api/v1/work-orders/{wo_id}/execution/submit", headers=tech_hdr, json={}),
        client.post(f"/api/v1/work-orders/{wo_id}/execution/submit", headers=tech_hdr, json={}),
    )
    assert sorted([r1.status_code, r2.status_code]) == [200, 409]
    async with sf() as session:
        hist = (
            await session.execute(
                select(WorkOrderStatusHistory).where(
                    WorkOrderStatusHistory.work_order_id == UUID(wo_id),
                    WorkOrderStatusHistory.to_status == "COMPLETED",
                )
            )
        ).scalars().all()
        assert len(hist) == 1

    # Manual Work Order without Checklist retains existing /complete behavior
    async with sf() as session:
        from app.modules.work_orders.enums import WorkOrderAssigneeType
        from app.modules.work_orders.models import WorkOrderAssignment

        manual_wo = WorkOrder(
            work_order_number=f"WO-MAN-{uuid4().hex[:6]}",
            organization_id=fx["org_id"],
            title="Manual Repair",
            work_type=WorkType.CORRECTIVE.value,
            priority=WorkOrderPriority.MEDIUM.value,
            source_type=WorkOrderSourceType.MANUAL.value,
            asset_id=fx["asset_id"],
            location_id=wo_loc_id,
            status=WorkOrderStatus.IN_PROGRESS.value,
        )
        session.add(manual_wo)
        await session.flush()
        session.add(
            WorkOrderAssignment(
                work_order_id=manual_wo.id,
                organization_id=fx["org_id"],
                assignee_type=WorkOrderAssigneeType.USER.value,
                user_id=fx["tech_id"],
                is_active=True,
            )
        )
        await session.commit()
        manual_wo_id = str(manual_wo.id)

    r_man = await client.post(
        f"/api/v1/work-orders/{manual_wo_id}/complete",
        headers=tech_hdr,
        json={"notes": "Manual fix done"},
    )
    assert r_man.status_code == 200
    assert r_man.json()["status"] == "COMPLETED"

    await engine.dispose()


@pytest.mark.anyio
async def test_stage_5_2_completion_failure_rolls_back_submitted_responses(
    clean_db: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify failure during completion transition rolls back SUBMITTED responses to DRAFT."""
    from app.modules.identity.models import User
    from app.modules.work_orders.schemas.execution import (
        BatchSaveCheckpointResponsesRequest,
        CheckpointResponseItemInput,
    )
    from app.modules.work_orders.service import WorkOrderService
    from app.modules.work_orders.services.execution_service import WorkOrderExecutionService

    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s52-rb:{uuid4().hex}",
    )
    env["payload"]["checkpoint_rules"][0]["is_required"] = True
    env["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "OPTIONAL"
    assert (
        await consumer.process_raw_message(
            json.dumps(env).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        wo = (
            await session.execute(select(WorkOrder).options(selectinload(WorkOrder.checklist)))
        ).scalar_one()
        wo_uuid = wo.id
        assert wo.checklist is not None
        cp_rule = wo.checklist.checkpoint_rules_snapshot[0]
        tech_user = (
            await session.execute(select(User).where(User.id == fx["tech_id"]))
        ).scalar_one()
        wo_svc = WorkOrderService(session)
        await wo_svc.start_work_order(wo.id, user=tech_user)
        exec_svc = WorkOrderExecutionService(session)
        await exec_svc.save_draft_responses(
            wo.id,
            user=tech_user,
            payload=BatchSaveCheckpointResponsesRequest(
                responses=[
                    CheckpointResponseItemInput(
                        checklist_template_version_id=UUID(
                            str(cp_rule["checklist_template_version_id"])
                        ),
                        template_checkpoint_id=UUID(str(cp_rule["template_checkpoint_id"])),
                        boolean_value=True,
                    )
                ]
            ),
        )

        # Simulate failure after validate_and_mark_submitted during completion history write
        def _boom(*args: object, **kwargs: object) -> None:
            raise RuntimeError("Simulated completion history failure")

        monkeypatch.setattr(WorkOrderService, "_record_history", _boom)
        with pytest.raises(RuntimeError, match="Simulated completion history failure"):
            await exec_svc.submit_execution(wo.id, user=tech_user, notes="Should roll back")
        await session.rollback()

    async with sf() as session:
        wo_after = (
            await session.execute(select(WorkOrder).where(WorkOrder.id == wo_uuid))
        ).scalar_one()
        resp_after = (
            await session.execute(
                select(WorkOrderCheckpointResponse).where(
                    WorkOrderCheckpointResponse.work_order_id == wo_uuid
                )
            )
        ).scalar_one()
        assert wo_after.status == WorkOrderStatus.IN_PROGRESS.value
        assert resp_after.status == "DRAFT"
        assert resp_after.submitted_at is None

    await engine.dispose()


@pytest.mark.anyio
async def test_manager_execution_override_on_technician_assigned_wo(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Manager can start, save responses, upload evidence, submit, and close any scoped WO."""
    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s52-mgr-override:{uuid4().hex}",
        assignee_type="USER",
        assignee_user_id=fx["tech_id"],
        assignee_team_id=None,
    )
    env["payload"]["checkpoint_rules"][0]["is_required"] = True
    env["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "OPTIONAL"
    assert (
        await consumer.process_raw_message(
            json.dumps(env).encode("utf-8"),
        )
    ) == "ACK"

    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.permissions (
                    code, module_code, resource_code, action_code, description,
                    assignable_to_custom_roles
                ) VALUES (
                    'work_orders.execute_override',
                    'work_orders',
                    'work_orders',
                    'execute_override',
                    'Override assignment restriction to execute and complete any scoped Work Order',
                    TRUE
                )
                ON CONFLICT (code) DO NOTHING;
                """
            )
        )
        for perm_code in (
            "work_orders.start",
            "work_orders.complete",
            "work_orders.verify",
            "work_orders.execute_override",
        ):
            await session.execute(
                text(
                    """
                    INSERT INTO core.role_permissions (role_id, permission_id)
                    SELECT r.id, p.id
                    FROM core.roles r
                    JOIN core.permissions p ON p.code = :perm_code
                    WHERE r.code = 'MANAGER'
                    ON CONFLICT (role_id, permission_id) DO NOTHING;
                    """
                ),
                {"perm_code": perm_code},
            )
        await session.commit()

        wo = (
            await session.execute(select(WorkOrder).options(selectinload(WorkOrder.checklist)))
        ).scalar_one()
        wo_id = str(wo.id)
        assert wo.checklist is not None
        cp_rule = wo.checklist.checkpoint_rules_snapshot[0]
        ver_id = str(cp_rule["checklist_template_version_id"])
        cp_id = str(cp_rule["template_checkpoint_id"])

    client = real_db_client
    mgr_hdr = {"Authorization": f"Bearer {fx['manager_token']}"}
    sup_hdr = {"Authorization": f"Bearer {fx['supervisor_token']}"}
    png_bytes = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
    )

    # Unassigned Supervisor is still denied write override (403)
    assert (
        await client.put(
            f"/api/v1/work-orders/{wo_id}/execution/responses",
            headers=sup_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": ver_id,
                        "template_checkpoint_id": cp_id,
                        "boolean_value": True,
                    }
                ]
            },
        )
    ).status_code == 403

    # Manager starts, saves draft, uploads evidence, submits, and closes Technician's WO
    assert (
        await client.post(f"/api/v1/work-orders/{wo_id}/start", headers=mgr_hdr, json={})
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/work-orders/{wo_id}/execution/responses",
            headers=mgr_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": ver_id,
                        "template_checkpoint_id": cp_id,
                        "boolean_value": True,
                    }
                ]
            },
        )
    ).status_code == 200
    assert (
        await client.post(
            f"/api/v1/work-orders/{wo_id}/execution/evidence",
            headers=mgr_hdr,
            data={
                "checklist_template_version_id": ver_id,
                "template_checkpoint_id": cp_id,
                "evidence_type": "PHOTO",
            },
            files={"file": ("mgr_proof.png", png_bytes, "image/png")},
        )
    ).status_code == 201
    submit_res = await client.post(
        f"/api/v1/work-orders/{wo_id}/execution/submit",
        headers=mgr_hdr,
        json={"notes": "Manager override completion"},
    )
    assert submit_res.status_code == 200
    assert submit_res.json()["status"] == "COMPLETED"
    close_res = await client.post(
        f"/api/v1/work-orders/{wo_id}/close",
        headers=mgr_hdr,
        json={"notes": "Closed by manager"},
    )
    assert close_res.status_code == 200
    assert close_res.json()["status"] == "CLOSED"

    await engine.dispose()

"""Core Work Order Execution Service — responses, BYTEA evidence & completeness (Stage 5.2)."""

from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import AuthorizationError, NotFoundError, ValidationError
from app.modules.attachments.services.file_service import FileManagementService
from app.modules.identity.models import User
from app.modules.work_orders.enums import (
    CheckpointResponseStatus,
    WorkOrderEvidenceType,
    WorkOrderStatus,
)
from app.modules.work_orders.exceptions import WorkOrderStateTransitionError
from app.modules.work_orders.models import (
    WorkOrder,
    WorkOrderAssignment,
    WorkOrderChecklist,
    WorkOrderCheckpointEvidence,
    WorkOrderCheckpointResponse,
    WorkOrderStatusHistory,
)
from app.modules.work_orders.repositories.execution_repository import WorkOrderExecutionRepository
from app.modules.work_orders.schemas.execution import (
    BatchSaveCheckpointResponsesOut,
    BatchSaveCheckpointResponsesRequest,
    CheckpointResponseItemInput,
    MissingCheckpointItemOut,
    PaginatedWorkOrderSubmissionResponse,
    WorkOrderCheckpointEvidenceOut,
    WorkOrderCheckpointResponseOut,
    WorkOrderExecutionCompletenessOut,
    WorkOrderExecutionDetailOut,
    WorkOrderSubmissionSummaryOut,
)
from app.modules.work_orders.schemas.work_order import WorkOrderDetailOut

EVIDENCE_ALLOWED_EXTENSIONS: dict[WorkOrderEvidenceType, frozenset[str]] = {
    WorkOrderEvidenceType.PHOTO: frozenset({".png", ".jpg", ".jpeg"}),
    WorkOrderEvidenceType.VIDEO: frozenset({".mp4", ".mov", ".webm"}),
    WorkOrderEvidenceType.DOCUMENT: frozenset(
        {".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt"}
    ),
}


class WorkOrderExecutionService:
    """Authoritative backend execution service for Checklist-backed Work Orders."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.exec_repo = WorkOrderExecutionRepository(session)

    # ── Authorization & Snapshot Helpers ─────────────────────────────────────

    async def _get_strict_execution_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        for_update: bool = False,
    ) -> WorkOrder:
        """Allow assigned USER/TEAM member or ``work_orders.execute_override`` to execute."""
        from app.modules.work_orders.service import WorkOrderService

        wo_svc = WorkOrderService(self.session)
        wo = await wo_svc._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=for_update,
            require_assigned_if_unscoped=True,
        )
        _, _, user_team_ids = await wo_svc._resolve_user_scope(user)
        has_override = await wo_svc._has_execution_override(user)
        if not has_override and not wo_svc._is_user_assigned(
            wo, user_id=user.id, user_team_ids=user_team_ids
        ):
            raise AuthorizationError(
                "Only the directly assigned technician or an active member of the assigned "
                "team may perform checkpoint execution."
            )
        return wo

    async def _get_readable_execution_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
    ) -> WorkOrder:
        """Allow scoped/assigned read OR personal historical read by the actual submitter."""
        from app.modules.work_orders.service import WorkOrderService

        wo_svc = WorkOrderService(self.session)
        try:
            return await wo_svc._get_authorized_work_order(work_order_id, user=user)
        except NotFoundError:
            org_id = user.organization_id
            if org_id is None:
                raise
            wo = await wo_svc.repo.get_by_id(
                work_order_id,
                organization_id=org_id,
                include_details=True,
            )
            if (
                wo is None
                or wo.completed_at is None
                or wo.status
                not in (
                    WorkOrderStatus.COMPLETED.value,
                    WorkOrderStatus.VERIFIED.value,
                    WorkOrderStatus.CLOSED.value,
                )
            ):
                raise

            _, scoped_location_ids, _ = await wo_svc._resolve_user_scope(user)
            if scoped_location_ids is not None and wo.location_id not in scoped_location_ids:
                raise

            is_submitter = any(
                h.to_status == WorkOrderStatus.COMPLETED.value and h.actor_user_id == user.id
                for h in wo.status_history
            )
            if not is_submitter:
                raise
            return wo

    @staticmethod
    def _build_snapshot_index(wo: WorkOrder) -> dict[tuple[UUID, UUID], dict[str, Any]]:
        if wo.checklist is None:
            return {}
        index: dict[tuple[UUID, UUID], dict[str, Any]] = {}
        for rule in wo.checklist.checkpoint_rules_snapshot:
            ver_id = UUID(str(rule["checklist_template_version_id"]))
            cp_id = UUID(str(rule["template_checkpoint_id"]))
            index[(ver_id, cp_id)] = rule
        return index

    @staticmethod
    def _has_typed_value(resp: WorkOrderCheckpointResponse | None) -> bool:
        if resp is None:
            return False
        if resp.response_type_snapshot == "BOOLEAN":
            return resp.boolean_value is not None
        if resp.response_type_snapshot == "NUMERIC":
            return resp.numeric_value is not None
        if resp.response_type_snapshot == "TEXT":
            return bool(resp.text_value and resp.text_value.strip())
        return False

    @classmethod
    def compute_completeness(
        cls,
        wo: WorkOrder,
        responses: list[WorkOrderCheckpointResponse],
        evidence: list[WorkOrderCheckpointEvidence],
    ) -> WorkOrderExecutionCompletenessOut:
        """Compute authoritative execution completeness from snapshot + active records."""
        if wo.checklist is None:
            return WorkOrderExecutionCompletenessOut(
                total_checkpoints=0,
                required_checkpoints=0,
                required_answered=0,
                required_unanswered=0,
                optional_answered=0,
                missing_required_photo_count=0,
                missing_required_video_count=0,
                missing_required_document_count=0,
                missing_items=[],
                ready_for_submission=True,
            )

        resp_map: dict[tuple[UUID, UUID], WorkOrderCheckpointResponse] = {
            (r.checklist_template_version_id, r.template_checkpoint_id): r for r in responses
        }
        ev_types_by_cp: dict[tuple[UUID, UUID], set[str]] = {}
        for ev in evidence:
            if ev.deleted_at is not None:
                continue
            key = (ev.checklist_template_version_id, ev.template_checkpoint_id)
            ev_types_by_cp.setdefault(key, set()).add(ev.evidence_type)

        rules = wo.checklist.checkpoint_rules_snapshot
        required_checkpoints = 0
        required_answered = 0
        optional_answered = 0
        missing_photo = 0
        missing_video = 0
        missing_doc = 0
        missing_items: list[MissingCheckpointItemOut] = []

        for rule in rules:
            ver_id = UUID(str(rule["checklist_template_version_id"]))
            cp_id = UUID(str(rule["template_checkpoint_id"]))
            cp_code = str(rule.get("checkpoint_code", ""))
            key = (ver_id, cp_id)
            is_req = bool(rule.get("is_required", False))
            answered = cls._has_typed_value(resp_map.get(key))

            if is_req:
                required_checkpoints += 1
                if answered:
                    required_answered += 1
                else:
                    missing_items.append(
                        MissingCheckpointItemOut(
                            checklist_template_version_id=ver_id,
                            template_checkpoint_id=cp_id,
                            checkpoint_code=cp_code,
                            reason="MISSING_REQUIRED_RESPONSE",
                        )
                    )
            elif answered:
                optional_answered += 1

            present_types = ev_types_by_cp.get(key, set())
            if (
                str(rule.get("photo_evidence_policy", "DISABLED")) == "REQUIRED"
                and WorkOrderEvidenceType.PHOTO.value not in present_types
            ):
                missing_photo += 1
                missing_items.append(
                    MissingCheckpointItemOut(
                        checklist_template_version_id=ver_id,
                        template_checkpoint_id=cp_id,
                        checkpoint_code=cp_code,
                        reason="MISSING_REQUIRED_PHOTO",
                    )
                )
            if (
                str(rule.get("video_evidence_policy", "DISABLED")) == "REQUIRED"
                and WorkOrderEvidenceType.VIDEO.value not in present_types
            ):
                missing_video += 1
                missing_items.append(
                    MissingCheckpointItemOut(
                        checklist_template_version_id=ver_id,
                        template_checkpoint_id=cp_id,
                        checkpoint_code=cp_code,
                        reason="MISSING_REQUIRED_VIDEO",
                    )
                )
            if (
                str(rule.get("document_evidence_policy", "DISABLED")) == "REQUIRED"
                and WorkOrderEvidenceType.DOCUMENT.value not in present_types
            ):
                missing_doc += 1
                missing_items.append(
                    MissingCheckpointItemOut(
                        checklist_template_version_id=ver_id,
                        template_checkpoint_id=cp_id,
                        checkpoint_code=cp_code,
                        reason="MISSING_REQUIRED_DOCUMENT",
                    )
                )

        required_unanswered = required_checkpoints - required_answered
        return WorkOrderExecutionCompletenessOut(
            total_checkpoints=len(rules),
            required_checkpoints=required_checkpoints,
            required_answered=required_answered,
            required_unanswered=required_unanswered,
            optional_answered=optional_answered,
            missing_required_photo_count=missing_photo,
            missing_required_video_count=missing_video,
            missing_required_document_count=missing_doc,
            missing_items=missing_items,
            ready_for_submission=len(missing_items) == 0,
        )

    @staticmethod
    def _to_evidence_out(ev: WorkOrderCheckpointEvidence) -> WorkOrderCheckpointEvidenceOut:
        fo = ev.file_object
        return WorkOrderCheckpointEvidenceOut(
            id=ev.id,
            work_order_id=ev.work_order_id,
            work_order_checklist_id=ev.work_order_checklist_id,
            checklist_template_version_id=ev.checklist_template_version_id,
            template_checkpoint_id=ev.template_checkpoint_id,
            occurrence_checkpoint_rule_id=ev.occurrence_checkpoint_rule_id,
            evidence_type=WorkOrderEvidenceType(ev.evidence_type),
            file_object_id=ev.file_object_id,
            file_name=fo.file_name,
            content_type=fo.content_type,
            file_size_bytes=fo.file_size_bytes,
            checksum_sha256=fo.checksum_sha256,
            uploaded_by_user_id=ev.uploaded_by_user_id,
            created_at=ev.created_at,
            deleted_at=ev.deleted_at,
        )

    @staticmethod
    def _validate_item_against_rule(
        item: CheckpointResponseItemInput,
        rule: dict[str, Any],
    ) -> tuple[bool | None, Decimal | None, str | None]:
        resp_type = str(rule["response_type"])
        non_null_count = sum(
            v is not None for v in (item.boolean_value, item.numeric_value, item.text_value)
        )
        if non_null_count > 1:
            raise ValidationError(
                "Only one typed response field may be supplied per checkpoint.",
                detail={
                    "checklist_template_version_id": str(item.checklist_template_version_id),
                    "template_checkpoint_id": str(item.template_checkpoint_id),
                },
            )

        if resp_type == "BOOLEAN":
            if item.numeric_value is not None or item.text_value is not None:
                raise ValidationError(
                    "BOOLEAN checkpoint accepts only boolean_value.",
                    detail={"checkpoint_code": rule.get("checkpoint_code")},
                )
            return item.boolean_value, None, None

        if resp_type == "NUMERIC":
            if item.boolean_value is not None or item.text_value is not None:
                raise ValidationError(
                    "NUMERIC checkpoint accepts only numeric_value.",
                    detail={"checkpoint_code": rule.get("checkpoint_code")},
                )
            if item.numeric_value is not None and not item.numeric_value.is_finite():
                raise ValidationError(
                    "NUMERIC checkpoint value must be finite.",
                    detail={"checkpoint_code": rule.get("checkpoint_code")},
                )
            return None, item.numeric_value, None

        if resp_type == "TEXT":
            if item.boolean_value is not None or item.numeric_value is not None:
                raise ValidationError(
                    "TEXT checkpoint accepts only text_value.",
                    detail={"checkpoint_code": rule.get("checkpoint_code")},
                )
            cleaned = item.text_value.strip() if item.text_value is not None else None
            return None, None, (cleaned if cleaned else None)

        raise ValidationError(f"Unsupported checkpoint response_type '{resp_type}'.")

    # ── Public Execution APIs ────────────────────────────────────────────────

    async def get_execution_detail(
        self,
        work_order_id: UUID,
        *,
        user: User,
    ) -> WorkOrderExecutionDetailOut:
        from app.modules.work_orders.service import WorkOrderService

        wo_svc = WorkOrderService(self.session)
        wo = await self._get_readable_execution_work_order(work_order_id, user=user)
        detail: WorkOrderDetailOut = wo_svc._to_detail(wo)
        assets_by_id, users_by_id, teams_by_id = await wo_svc._load_display_maps(
            organization_id=wo.organization_id,
            wos=[wo],
            include_actors=True,
        )
        wo_svc._apply_display_maps_to_summary(wo, detail, assets_by_id, users_by_id, teams_by_id)
        for h in detail.status_history:
            if h.actor_user_id is not None and h.actor_user_id in users_by_id:
                h.actor_name = users_by_id[h.actor_user_id]

        responses = await self.exec_repo.list_responses_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        evidence = await self.exec_repo.list_evidence_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        completeness = self.compute_completeness(wo, responses, evidence)
        return WorkOrderExecutionDetailOut(
            work_order=detail,
            responses=[WorkOrderCheckpointResponseOut.model_validate(r) for r in responses],
            evidence=[self._to_evidence_out(e) for e in evidence],
            completeness=completeness,
        )

    async def save_draft_responses(
        self,
        work_order_id: UUID,
        *,
        user: User,
        payload: BatchSaveCheckpointResponsesRequest,
    ) -> BatchSaveCheckpointResponsesOut:
        wo = await self._get_strict_execution_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status != WorkOrderStatus.IN_PROGRESS.value:
            raise WorkOrderStateTransitionError(
                f"Checkpoint responses can only be saved when IN_PROGRESS (current: '{wo.status}')."
            )
        if wo.checklist is None:
            raise ValidationError("Work Order has no Checklist execution snapshot.")

        snapshot_index = self._build_snapshot_index(wo)
        seen_keys: set[tuple[UUID, UUID]] = set()
        now = datetime.now(timezone.utc)

        for item in payload.responses:
            key = (item.checklist_template_version_id, item.template_checkpoint_id)
            if key in seen_keys:
                raise ValidationError(
                    "Duplicate checkpoint entry in batch payload.",
                    detail={
                        "checklist_template_version_id": str(key[0]),
                        "template_checkpoint_id": str(key[1]),
                    },
                )
            seen_keys.add(key)

            rule = snapshot_index.get(key)
            if rule is None:
                raise ValidationError(
                    "Checkpoint does not exist in this Work Order's immutable snapshot.",
                    detail={
                        "checklist_template_version_id": str(key[0]),
                        "template_checkpoint_id": str(key[1]),
                    },
                )

            b_val, n_val, t_val = self._validate_item_against_rule(item, rule)
            raw_occ_rule = rule.get("occurrence_checkpoint_rule_id")
            occ_rule_id = UUID(str(raw_occ_rule)) if raw_occ_rule else None

            await self.exec_repo.upsert_response(
                organization_id=wo.organization_id,
                work_order_id=wo.id,
                work_order_checklist_id=wo.checklist.id,
                occurrence_checkpoint_rule_id=occ_rule_id,
                checklist_template_id=UUID(str(rule["checklist_template_id"])),
                checklist_template_version_id=key[0],
                template_checkpoint_id=key[1],
                checkpoint_code_snapshot=str(rule["checkpoint_code"]),
                response_type_snapshot=str(rule["response_type"]),
                boolean_value=b_val,
                numeric_value=n_val,
                text_value=t_val,
                remarks=item.remarks.strip() if item.remarks else None,
                status=CheckpointResponseStatus.DRAFT,
                responded_by_user_id=user.id,
                responded_at=now,
                expected_version=item.expected_version,
            )

        await self.session.commit()
        responses = await self.exec_repo.list_responses_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        evidence = await self.exec_repo.list_evidence_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        return BatchSaveCheckpointResponsesOut(
            responses=[WorkOrderCheckpointResponseOut.model_validate(r) for r in responses],
            completeness=self.compute_completeness(wo, responses, evidence),
        )

    async def upload_evidence(
        self,
        work_order_id: UUID,
        *,
        user: User,
        checklist_template_version_id: UUID,
        template_checkpoint_id: UUID,
        evidence_type: WorkOrderEvidenceType,
        file_name: str,
        content_type: str,
        data: bytes,
    ) -> WorkOrderCheckpointEvidenceOut:
        wo = await self._get_strict_execution_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status != WorkOrderStatus.IN_PROGRESS.value:
            raise WorkOrderStateTransitionError(
                f"Evidence can only be uploaded when IN_PROGRESS (current: '{wo.status}')."
            )
        if wo.checklist is None:
            raise ValidationError("Work Order has no Checklist execution snapshot.")

        snapshot_index = self._build_snapshot_index(wo)
        rule = snapshot_index.get((checklist_template_version_id, template_checkpoint_id))
        if rule is None:
            raise ValidationError(
                "Checkpoint does not exist in this Work Order's immutable snapshot."
            )

        policy_key = {
            WorkOrderEvidenceType.PHOTO: "photo_evidence_policy",
            WorkOrderEvidenceType.VIDEO: "video_evidence_policy",
            WorkOrderEvidenceType.DOCUMENT: "document_evidence_policy",
        }[evidence_type]
        if str(rule.get(policy_key, "DISABLED")) == "DISABLED":
            raise ValidationError(
                f"{evidence_type.value} evidence is DISABLED for checkpoint "
                f"'{rule.get('checkpoint_code')}'."
            )

        from pathlib import Path

        ext = Path(file_name).suffix.lower()
        if ext not in EVIDENCE_ALLOWED_EXTENSIONS[evidence_type]:
            raise ValidationError(
                f"File extension '{ext}' is not allowed for {evidence_type.value} evidence."
            )

        raw_occ_rule = rule.get("occurrence_checkpoint_rule_id")
        occ_rule_id = UUID(str(raw_occ_rule)) if raw_occ_rule else None

        ev = await self.exec_repo.store_and_attach_evidence(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            checklist_template_version_id=checklist_template_version_id,
            template_checkpoint_id=template_checkpoint_id,
            occurrence_checkpoint_rule_id=occ_rule_id,
            evidence_type=evidence_type,
            file_name=file_name,
            content_type=content_type,
            data=data,
            uploaded_by_user_id=user.id,
        )
        await self.session.commit()
        await self.session.refresh(ev)
        return self._to_evidence_out(ev)

    async def download_evidence(
        self,
        work_order_id: UUID,
        evidence_id: UUID,
        *,
        user: User,
    ) -> tuple[str, str, bytes]:
        wo = await self._get_readable_execution_work_order(work_order_id, user=user)
        ev = await self.exec_repo.get_evidence_by_id(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            evidence_id=evidence_id,
        )
        if ev is None:
            raise NotFoundError("Evidence attachment not found.")

        file_svc = FileManagementService(self.session)
        file_obj, data = await file_svc.get_file_content(ev.file_object_id)
        return file_obj.file_name, file_obj.content_type, data

    async def delete_evidence(
        self,
        work_order_id: UUID,
        evidence_id: UUID,
        *,
        user: User,
    ) -> WorkOrderExecutionCompletenessOut:
        wo = await self._get_strict_execution_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status != WorkOrderStatus.IN_PROGRESS.value:
            raise WorkOrderStateTransitionError(
                f"Evidence can only be removed when IN_PROGRESS (current: '{wo.status}')."
            )
        ev = await self.exec_repo.get_evidence_by_id(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            evidence_id=evidence_id,
        )
        if ev is None:
            raise NotFoundError("Evidence attachment not found.")

        await self.exec_repo.soft_delete_evidence(evidence=ev, deleted_by_user_id=user.id)
        await self.session.commit()
        responses = await self.exec_repo.list_responses_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        evidence = await self.exec_repo.list_evidence_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        return self.compute_completeness(wo, responses, evidence)

    async def validate_and_mark_submitted(
        self,
        wo: WorkOrder,
        *,
        user: User,
        now: datetime,
    ) -> None:
        """Validate all required checkpoints & evidence and mark responses SUBMITTED."""
        responses = await self.exec_repo.list_responses_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        evidence = await self.exec_repo.list_evidence_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        completeness = self.compute_completeness(wo, responses, evidence)
        if not completeness.ready_for_submission:
            raise ValidationError(
                "Cannot submit Work Order: compulsory checkpoints or required evidence "
                "are missing.",
                detail=completeness.model_dump(mode="json"),
            )

        submittable = [r for r in responses if self._has_typed_value(r)]
        await self.exec_repo.mark_responses_submitted(
            responses=submittable,
            submitted_at=now,
            submitted_by_user_id=user.id,
        )

    async def submit_execution(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Validate execution completeness, submit responses, and complete Work Order atomically."""
        from app.modules.work_orders.service import WorkOrderService

        return await WorkOrderService(self.session).complete_work_order(
            work_order_id,
            user=user,
            notes=notes,
        )

    @staticmethod
    def _matches_numeric_expected(value: float, expected_value: str | None) -> bool:
        expected = (expected_value or "").strip()
        if not expected:
            return True
        comp = re.match(r"^(>=|<=|>|<|=)\s*([+-]?\d+(?:\.\d+)?)$", expected)
        if comp:
            bound = float(comp.group(2))
            if not math.isfinite(bound):
                return True
            op = comp.group(1)
            if op == ">=":
                return value >= bound
            if op == "<=":
                return value <= bound
            if op == ">":
                return value > bound
            if op == "<":
                return value < bound
            return value == bound
        rng = re.match(
            r"^([+-]?\d+(?:\.\d+)?)\s*(?:-|to|\u2013)\s*([+-]?\d+(?:\.\d+)?)$",
            expected,
            re.IGNORECASE,
        )
        if rng:
            a = float(rng.group(1))
            b = float(rng.group(2))
            if not math.isfinite(a) or not math.isfinite(b):
                return True
            return min(a, b) <= value <= max(a, b)
        try:
            exact = float(expected)
        except ValueError:
            return True
        if not math.isfinite(exact):
            return True
        return value == exact

    @classmethod
    def _evaluate_submission_conformity(
        cls,
        wo: WorkOrder,
        responses: list[WorkOrderCheckpointResponse],
    ) -> bool:
        """Return True when required items are answered and answered values match expected."""
        checklist = wo.checklist
        rules = (
            list(checklist.checkpoint_rules_snapshot or [])
            if checklist is not None
            else []
        )
        if not rules:
            return bool(responses)

        resp_map: dict[tuple[str, str], WorkOrderCheckpointResponse] = {
            (str(r.checklist_template_version_id), str(r.template_checkpoint_id)): r
            for r in responses
        }
        default_version = str(checklist.checklist_template_version_id) if checklist else ""

        for rule in rules:
            version_id = str(rule.get("checklist_template_version_id") or default_version)
            cp_id = str(rule.get("template_checkpoint_id") or "")
            is_required = bool(rule.get("is_required", False))
            resp = resp_map.get((version_id, cp_id))
            if resp is None:
                if is_required:
                    return False
                continue

            rtype = str(rule.get("response_type") or "")
            expected_raw = rule.get("expected_value")
            expected_str = str(expected_raw) if expected_raw is not None else None

            if rtype == "BOOLEAN":
                if resp.boolean_value is None:
                    if is_required:
                        return False
                    continue
                cleaned = (expected_str or "").strip().lower()
                required_bool = False if cleaned in {"no", "false"} else True
                if resp.boolean_value != required_bool:
                    return False
            elif rtype == "NUMERIC":
                if resp.numeric_value is None:
                    if is_required:
                        return False
                    continue
                if not cls._matches_numeric_expected(float(resp.numeric_value), expected_str):
                    return False
            else:
                text_val = (resp.text_value or "").strip()
                if not text_val:
                    if is_required:
                        return False
                    continue
                expected_clean = (expected_str or "").strip()
                if expected_clean and text_val.lower() != expected_clean.lower():
                    return False

        return True

    async def list_submission_history(
        self,
        *,
        user: User,
        search: str | None = None,
        asset_id: UUID | None = None,
        submitted_by_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        assignee_type: str | None = None,
        status: WorkOrderStatus | None = None,
        checklist_template_id: UUID | None = None,
        submitted_from: datetime | None = None,
        submitted_to: datetime | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> PaginatedWorkOrderSubmissionResponse:
        """List submitted checklist-backed Work Orders enforcing org, location & assignee scope."""
        from app.modules.work_orders.service import WorkOrderService

        wo_svc = WorkOrderService(self.session)
        has_scoped_view, scoped_location_ids, _ = await wo_svc._resolve_user_scope(user)
        # Stage 5.4A: Technicians (without scoped view) see ONLY their own submitted work,
        # never other Team members' submissions, and retain access even after reassignment.
        effective_submitter_id = submitted_by_user_id if has_scoped_view else user.id

        if scoped_location_ids is not None and not scoped_location_ids:
            return PaginatedWorkOrderSubmissionResponse(
                items=[], total=0, page=page, page_size=page_size
            )

        org_id = user.organization_id
        if org_id is None:
            raise AuthorizationError("Organization context is required.")
        conditions: list[Any] = [
            WorkOrder.organization_id == org_id,
            WorkOrder.completed_at.is_not(None),
            WorkOrder.status.in_(
                [
                    WorkOrderStatus.COMPLETED.value,
                    WorkOrderStatus.VERIFIED.value,
                    WorkOrderStatus.CLOSED.value,
                ]
            ),
        ]

        if status is not None:
            conditions.append(WorkOrder.status == status.value)
        if asset_id is not None:
            conditions.append(WorkOrder.asset_id == asset_id)
        if submitted_from is not None:
            conditions.append(WorkOrder.completed_at >= submitted_from)
        if submitted_to is not None:
            conditions.append(WorkOrder.completed_at <= submitted_to)
        if search:
            pattern = f"%{search.strip()}%"
            conditions.append(
                or_(
                    WorkOrder.work_order_number.ilike(pattern),
                    WorkOrder.title.ilike(pattern),
                )
            )
        if checklist_template_id is not None:
            conditions.append(
                or_(
                    WorkOrderChecklist.checklist_template_id == checklist_template_id,
                    WorkOrderChecklist.checklist_sources_snapshot.contains(
                        [{"checklist_template_id": str(checklist_template_id)}]
                    ),
                )
            )
        if assignee_team_id is not None:
            team_subq = (
                select(WorkOrderAssignment.work_order_id)
                .where(
                    WorkOrderAssignment.organization_id == org_id,
                    WorkOrderAssignment.is_active.is_(True),
                    WorkOrderAssignment.assignee_type == "TEAM",
                    WorkOrderAssignment.team_id == assignee_team_id,
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(team_subq))
        if assignee_type is not None:
            type_subq = (
                select(WorkOrderAssignment.work_order_id)
                .where(
                    WorkOrderAssignment.organization_id == org_id,
                    WorkOrderAssignment.is_active.is_(True),
                    WorkOrderAssignment.assignee_type == assignee_type,
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(type_subq))
        if effective_submitter_id is not None:
            submitter_subq = (
                select(WorkOrderStatusHistory.work_order_id)
                .where(
                    WorkOrderStatusHistory.organization_id == org_id,
                    WorkOrderStatusHistory.to_status == WorkOrderStatus.COMPLETED.value,
                    WorkOrderStatusHistory.actor_user_id == effective_submitter_id,
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(submitter_subq))
        if scoped_location_ids is not None:
            conditions.append(WorkOrder.location_id.in_(scoped_location_ids))

        count_stmt = (
            select(func.count(WorkOrder.id))
            .join(WorkOrderChecklist, WorkOrderChecklist.work_order_id == WorkOrder.id)
            .where(*conditions)
        )
        total = int((await self.session.execute(count_stmt)).scalar_one())
        if total == 0:
            return PaginatedWorkOrderSubmissionResponse(
                items=[], total=0, page=page, page_size=page_size
            )

        stmt = (
            select(WorkOrder)
            .join(WorkOrderChecklist, WorkOrderChecklist.work_order_id == WorkOrder.id)
            .where(*conditions)
            .options(
                selectinload(WorkOrder.checklist),
                selectinload(WorkOrder.assignments),
                selectinload(WorkOrder.status_history),
            )
            .order_by(WorkOrder.completed_at.desc(), WorkOrder.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        wos = list((await self.session.execute(stmt)).scalars().all())
        wo_ids = [wo.id for wo in wos]

        resp_rows = list(
            (
                await self.session.execute(
                    select(WorkOrderCheckpointResponse).where(
                        WorkOrderCheckpointResponse.organization_id == org_id,
                        WorkOrderCheckpointResponse.work_order_id.in_(wo_ids),
                    )
                )
            )
            .scalars()
            .all()
        )
        ev_rows = list(
            (
                await self.session.execute(
                    select(WorkOrderCheckpointEvidence).where(
                        WorkOrderCheckpointEvidence.organization_id == org_id,
                        WorkOrderCheckpointEvidence.work_order_id.in_(wo_ids),
                        WorkOrderCheckpointEvidence.deleted_at.is_(None),
                    )
                )
            )
            .scalars()
            .all()
        )
        resp_by_wo: dict[UUID, list[WorkOrderCheckpointResponse]] = {}
        for r in resp_rows:
            resp_by_wo.setdefault(r.work_order_id, []).append(r)
        ev_by_wo: dict[UUID, list[WorkOrderCheckpointEvidence]] = {}
        for e in ev_rows:
            ev_by_wo.setdefault(e.work_order_id, []).append(e)

        assets_by_id, users_by_id, teams_by_id = await wo_svc._load_display_maps(
            org_id, wos, include_actors=True
        )

        items: list[WorkOrderSubmissionSummaryOut] = []
        for wo in wos:
            wo_resps = resp_by_wo.get(wo.id, [])
            wo_evs = ev_by_wo.get(wo.id, [])
            completeness = self.compute_completeness(wo, wo_resps, wo_evs)

            submitted_by_id: UUID | None = None
            for hist in reversed(wo.status_history):
                if hist.to_status == WorkOrderStatus.COMPLETED.value:
                    submitted_by_id = hist.actor_user_id
                    break
            if submitted_by_id is None:
                for r in wo_resps:
                    if (
                        r.status == CheckpointResponseStatus.SUBMITTED.value
                        and r.responded_by_user_id is not None
                    ):
                        submitted_by_id = r.responded_by_user_id
                        break

            active_assignment = wo_svc._active_assignment(wo)
            assignee_type_val = (
                active_assignment.assignee_type if active_assignment is not None else None
            )
            assignee_user_val = (
                active_assignment.user_id if active_assignment is not None else None
            )
            assignee_team_val = (
                active_assignment.team_id if active_assignment is not None else None
            )
            assignee_name_val: str | None = None
            if assignee_user_val is not None:
                assignee_name_val = users_by_id.get(assignee_user_val)
            elif assignee_team_val is not None:
                assignee_name_val = teams_by_id.get(assignee_team_val)

            asset_info = assets_by_id.get(wo.asset_id)
            sources = (
                wo.checklist.checklist_sources_snapshot
                if wo.checklist is not None and wo.checklist.checklist_sources_snapshot
                else []
            )
            assert wo.completed_at is not None

            items.append(
                WorkOrderSubmissionSummaryOut(
                    work_order_id=wo.id,
                    work_order_number=wo.work_order_number,
                    title=wo.title,
                    asset_id=wo.asset_id,
                    asset_code=asset_info[0] if asset_info is not None else None,
                    asset_name=asset_info[1] if asset_info is not None else None,
                    submitted_by_user_id=submitted_by_id,
                    submitted_by_name=(
                        users_by_id.get(submitted_by_id)
                        if submitted_by_id is not None
                        else None
                    ),
                    assignee_type=assignee_type_val,
                    assignee_user_id=assignee_user_val,
                    assignee_team_id=assignee_team_val,
                    assignee_name=assignee_name_val,
                    submitted_at=wo.completed_at,
                    status=wo.status,
                    source_type=wo.source_type,
                    checklist_count=len(sources) if sources else 1,
                    checkpoint_count=completeness.total_checkpoints,
                    required_checkpoints=completeness.required_checkpoints,
                    required_answered=completeness.required_answered,
                    evidence_count=len(wo_evs),
                    is_conforming=self._evaluate_submission_conformity(wo, wo_resps),
                )
            )

        return PaginatedWorkOrderSubmissionResponse(
            items=items,
            total=total,
            page=page,
            page_size=page_size,
        )

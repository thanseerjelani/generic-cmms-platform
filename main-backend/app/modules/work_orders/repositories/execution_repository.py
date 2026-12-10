"""Persistence repository for Work Order checkpoint execution responses & evidence."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError
from app.modules.attachments.services.file_service import FileManagementService
from app.modules.work_orders.enums import CheckpointResponseStatus, WorkOrderEvidenceType
from app.modules.work_orders.models.execution import (
    WorkOrderCheckpointEvidence,
    WorkOrderCheckpointResponse,
)


class WorkOrderExecutionRepository:
    """Data-access layer for Core Work Order checkpoint responses and evidence."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_responses_for_work_order(
        self,
        *,
        organization_id: UUID,
        work_order_id: UUID,
    ) -> list[WorkOrderCheckpointResponse]:
        stmt = (
            select(WorkOrderCheckpointResponse)
            .where(
                WorkOrderCheckpointResponse.organization_id == organization_id,
                WorkOrderCheckpointResponse.work_order_id == work_order_id,
            )
            .order_by(
                WorkOrderCheckpointResponse.created_at.asc(),
                WorkOrderCheckpointResponse.id.asc(),
            )
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_response_by_checkpoint(
        self,
        *,
        organization_id: UUID,
        work_order_id: UUID,
        checklist_template_version_id: UUID,
        template_checkpoint_id: UUID,
    ) -> WorkOrderCheckpointResponse | None:
        stmt = select(WorkOrderCheckpointResponse).where(
            WorkOrderCheckpointResponse.organization_id == organization_id,
            WorkOrderCheckpointResponse.work_order_id == work_order_id,
            WorkOrderCheckpointResponse.checklist_template_version_id
            == checklist_template_version_id,
            WorkOrderCheckpointResponse.template_checkpoint_id == template_checkpoint_id,
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def upsert_response(
        self,
        *,
        organization_id: UUID,
        work_order_id: UUID,
        work_order_checklist_id: UUID,
        occurrence_checkpoint_rule_id: UUID | None,
        checklist_template_id: UUID,
        checklist_template_version_id: UUID,
        template_checkpoint_id: UUID,
        checkpoint_code_snapshot: str,
        response_type_snapshot: str,
        boolean_value: bool | None = None,
        numeric_value: Decimal | None = None,
        text_value: str | None = None,
        remarks: str | None = None,
        status: CheckpointResponseStatus = CheckpointResponseStatus.DRAFT,
        responded_by_user_id: UUID | None = None,
        responded_at: datetime | None = None,
        expected_version: int | None = None,
    ) -> WorkOrderCheckpointResponse:
        existing = await self.get_response_by_checkpoint(
            organization_id=organization_id,
            work_order_id=work_order_id,
            checklist_template_version_id=checklist_template_version_id,
            template_checkpoint_id=template_checkpoint_id,
        )
        now = datetime.now(timezone.utc)
        if existing is None:
            if expected_version is not None:
                raise ConflictError(
                    "Checkpoint response does not exist yet for the supplied expected_version.",
                    detail={
                        "checklist_template_version_id": str(checklist_template_version_id),
                        "template_checkpoint_id": str(template_checkpoint_id),
                        "expected_version": expected_version,
                        "current_version": None,
                    },
                )
            row = WorkOrderCheckpointResponse(
                organization_id=organization_id,
                work_order_id=work_order_id,
                work_order_checklist_id=work_order_checklist_id,
                occurrence_checkpoint_rule_id=occurrence_checkpoint_rule_id,
                checklist_template_id=checklist_template_id,
                checklist_template_version_id=checklist_template_version_id,
                template_checkpoint_id=template_checkpoint_id,
                checkpoint_code_snapshot=checkpoint_code_snapshot,
                response_type_snapshot=response_type_snapshot,
                boolean_value=boolean_value,
                numeric_value=numeric_value,
                text_value=text_value,
                remarks=remarks,
                status=status.value,
                responded_by_user_id=responded_by_user_id,
                responded_at=responded_at,
                version=1,
            )
            self.session.add(row)
            await self.session.flush()
            return row

        if expected_version is not None and existing.version != expected_version:
            raise ConflictError(
                "Checkpoint response was modified concurrently; refresh before retrying.",
                detail={
                    "checklist_template_version_id": str(checklist_template_version_id),
                    "template_checkpoint_id": str(template_checkpoint_id),
                    "expected_version": expected_version,
                    "current_version": existing.version,
                },
            )

        existing.boolean_value = boolean_value
        existing.numeric_value = numeric_value
        existing.text_value = text_value
        existing.remarks = remarks
        existing.status = status.value
        existing.responded_by_user_id = responded_by_user_id
        existing.responded_at = responded_at or now
        existing.version += 1
        existing.updated_at = now
        await self.session.flush()
        return existing

    async def mark_responses_submitted(
        self,
        *,
        responses: list[WorkOrderCheckpointResponse],
        submitted_at: datetime,
        submitted_by_user_id: UUID,
    ) -> None:
        for resp in responses:
            resp.status = CheckpointResponseStatus.SUBMITTED.value
            resp.submitted_at = submitted_at
            if resp.responded_by_user_id is None:
                resp.responded_by_user_id = submitted_by_user_id
            if resp.responded_at is None:
                resp.responded_at = submitted_at
            resp.updated_at = submitted_at
        await self.session.flush()

    async def list_evidence_for_work_order(
        self,
        *,
        organization_id: UUID,
        work_order_id: UUID,
        include_deleted: bool = False,
    ) -> list[WorkOrderCheckpointEvidence]:
        stmt = select(WorkOrderCheckpointEvidence).where(
            WorkOrderCheckpointEvidence.organization_id == organization_id,
            WorkOrderCheckpointEvidence.work_order_id == work_order_id,
        )
        if not include_deleted:
            stmt = stmt.where(WorkOrderCheckpointEvidence.deleted_at.is_(None))
        stmt = stmt.order_by(
            WorkOrderCheckpointEvidence.created_at.asc(),
            WorkOrderCheckpointEvidence.id.asc(),
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_evidence_by_id(
        self,
        *,
        organization_id: UUID,
        work_order_id: UUID,
        evidence_id: UUID,
    ) -> WorkOrderCheckpointEvidence | None:
        stmt = select(WorkOrderCheckpointEvidence).where(
            WorkOrderCheckpointEvidence.id == evidence_id,
            WorkOrderCheckpointEvidence.organization_id == organization_id,
            WorkOrderCheckpointEvidence.work_order_id == work_order_id,
            WorkOrderCheckpointEvidence.deleted_at.is_(None),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def store_and_attach_evidence(
        self,
        *,
        organization_id: UUID,
        work_order_id: UUID,
        work_order_checklist_id: UUID,
        checklist_template_version_id: UUID,
        template_checkpoint_id: UUID,
        occurrence_checkpoint_rule_id: UUID | None,
        evidence_type: WorkOrderEvidenceType,
        file_name: str,
        content_type: str,
        data: bytes,
        uploaded_by_user_id: UUID | None,
    ) -> WorkOrderCheckpointEvidence:
        """Persist binary via FileManagementService and associate it atomically."""
        file_service = FileManagementService(self.session)
        file_obj = await file_service.store_file(
            file_name=file_name,
            content_type=content_type,
            data=data,
            uploaded_by_user_id=uploaded_by_user_id,
        )
        ev = WorkOrderCheckpointEvidence(
            organization_id=organization_id,
            work_order_id=work_order_id,
            work_order_checklist_id=work_order_checklist_id,
            checklist_template_version_id=checklist_template_version_id,
            template_checkpoint_id=template_checkpoint_id,
            occurrence_checkpoint_rule_id=occurrence_checkpoint_rule_id,
            evidence_type=evidence_type.value,
            file_object_id=file_obj.id,
            uploaded_by_user_id=uploaded_by_user_id,
        )
        self.session.add(ev)
        await self.session.flush()
        return ev

    async def soft_delete_evidence(
        self,
        *,
        evidence: WorkOrderCheckpointEvidence,
        deleted_by_user_id: UUID | None,
    ) -> WorkOrderCheckpointEvidence:
        """Soft-delete evidence association while preserving FileObject/FileContent auditability."""
        evidence.deleted_at = datetime.now(timezone.utc)
        evidence.deleted_by_user_id = deleted_by_user_id
        await self.session.flush()
        return evidence

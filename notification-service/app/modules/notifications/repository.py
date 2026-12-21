"""Repository layer for idempotent event ingestion and notification job management."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import PERMITTED_TEMPLATES
from app.core.exceptions import EventPayloadMismatchError
from app.core.logging import mask_email
from app.modules.notifications.models import (
    InAppNotification,
    InboxEvent,
    NotificationDeliveryAttempt,
    NotificationJob,
)

logger = logging.getLogger("app.notifications.repository")


def compute_event_fingerprint(
    event_id: UUID,
    event_type: str,
    event_version: int,
    producer: str,
    aggregate_type: str,
    aggregate_id: str,
    occurred_at: datetime,
    payload: dict[str, Any],
    organization_id: UUID | None = None,
    correlation_id: str | None = None,
) -> str:
    """Compute deterministic SHA-256 canonical hex digest of the full event envelope."""
    iso_occurred = (
        occurred_at.astimezone(timezone.utc).isoformat()
        if occurred_at.tzinfo
        else occurred_at.replace(tzinfo=timezone.utc).isoformat()
    )
    envelope_dict = {
        "aggregate_id": str(aggregate_id),
        "aggregate_type": aggregate_type,
        "correlation_id": correlation_id,
        "event_id": str(event_id),
        "event_type": event_type,
        "event_version": event_version,
        "occurred_at": iso_occurred,
        "organization_id": str(organization_id) if organization_id else None,
        "payload": payload,
        "producer": producer,
    }
    canonical = json.dumps(
        envelope_dict,
        sort_keys=True,
        default=str,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def compute_payload_fingerprint(payload: dict[str, Any]) -> str:
    """Legacy helper computing payload-only fingerprint."""
    canonical = json.dumps(payload, sort_keys=True, default=str, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class NotificationRepository:
    """Async repository for Notification Service persistence."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_inbox_event(self, event_id: UUID) -> InboxEvent | None:
        """Fetch inbox event by event_id primary key."""
        stmt = select(InboxEvent).where(InboxEvent.event_id == event_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_jobs_for_event(self, inbox_event_id: UUID) -> list[NotificationJob]:
        """Fetch all notification jobs associated with an inbox event."""
        stmt = (
            select(NotificationJob)
            .where(NotificationJob.inbox_event_id == inbox_event_id)
            .order_by(NotificationJob.created_at.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_job(self, job_id: UUID) -> NotificationJob | None:
        """Fetch notification job by primary key ID."""
        stmt = select(NotificationJob).where(NotificationJob.id == job_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_due_pending_jobs(self, limit: int = 50) -> list[NotificationJob]:
        """Fetch due pending notification jobs eligible for dispatch."""
        now = datetime.now(timezone.utc)
        stmt = (
            select(NotificationJob)
            .where(
                NotificationJob.status == "PENDING",
                NotificationJob.next_attempt_at <= now,
            )
            .order_by(NotificationJob.next_attempt_at.asc(), NotificationJob.created_at.asc())
            .limit(limit)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def record_inbox_and_jobs_atomic(
        self,
        event_id: UUID,
        event_type: str,
        event_version: int,
        producer: str,
        aggregate_type: str,
        aggregate_id: str,
        payload: dict[str, Any],
        organization_id: UUID | None = None,
        correlation_id: str | None = None,
        occurred_at: datetime | None = None,
        status: str = "PROCESSED",
        jobs_data: list[dict[str, Any]] | None = None,
        in_app_data: list[dict[str, Any]] | None = None,
    ) -> tuple[InboxEvent, bool]:
        """Atomically record an inbox event and its generated notification jobs.

        Invariants:
        1. Unique event_id prevents duplicate processing.
        2. Re-delivered event ID with matching full fingerprint is recognized as duplicate.
        3. Re-delivered event ID with mismatched fingerprint raises EventPayloadMismatchError.
        4. Inbox record and generated jobs commit atomically within the same transaction.

        Returns:
            (inbox_event, is_new): is_new is True if newly created, False if duplicate.
        """
        now = datetime.now(timezone.utc)
        effective_occurred_at = occurred_at or now

        fingerprint = compute_event_fingerprint(
            event_id=event_id,
            event_type=event_type,
            event_version=event_version,
            producer=producer,
            aggregate_type=aggregate_type,
            aggregate_id=str(aggregate_id),
            organization_id=organization_id,
            correlation_id=correlation_id,
            occurred_at=effective_occurred_at,
            payload=payload,
        )

        # 1. Atomic insertion with ON CONFLICT DO NOTHING (handles concurrent race)
        stmt = (
            pg_insert(InboxEvent)
            .values(
                event_id=event_id,
                event_type=event_type,
                event_version=event_version,
                producer=producer,
                aggregate_type=aggregate_type,
                aggregate_id=str(aggregate_id),
                organization_id=organization_id,
                correlation_id=correlation_id,
                occurred_at=effective_occurred_at,
                event_fingerprint=fingerprint,
                fingerprint_version=2,
                status=status,
                received_at=now,
                processed_at=now if status in ("PROCESSED", "IGNORED") else None,
                last_error_code=None,
            )
            .on_conflict_do_nothing(index_elements=["event_id"])
            .returning(InboxEvent.event_id)
        )
        res = await self.session.execute(stmt)
        inserted_id = res.scalar_one_or_none()

        if inserted_id is not None:
            # Caller won insertion race
            if jobs_data:
                for job_info in jobs_data:
                    job = NotificationJob(
                        inbox_event_id=event_id,
                        organization_id=organization_id,
                        recipient_user_id=job_info.get("recipient_user_id"),
                        recipient_destination=job_info["recipient_destination"],
                        channel=job_info.get("channel", "EMAIL"),
                        template_code=job_info["template_code"],
                        payload=job_info.get("payload", {}),
                        dispatch_eligible=job_info.get("dispatch_eligible", False),
                        status=job_info.get("status", "PENDING"),
                        attempts=job_info.get("attempts", 0),
                        max_attempts=job_info.get("max_attempts", 5),
                        next_attempt_at=now,
                        correlation_id=correlation_id,
                        created_at=now,
                        updated_at=now,
                    )
                    self.session.add(job)
                    logger.debug(
                        "Staged notification job for event %s (dest=%s, tmpl=%s)",
                        event_id,
                        mask_email(job_info["recipient_destination"]),
                        job_info["template_code"],
                    )

            if in_app_data:
                for item in in_app_data:
                    in_app = InAppNotification(
                        inbox_event_id=event_id,
                        organization_id=item["organization_id"],
                        recipient_user_id=item["recipient_user_id"],
                        event_type=item["event_type"],
                        category=item["category"],
                        title=item["title"],
                        message=item["message"],
                        entity_type=item.get("entity_type"),
                        entity_id=item.get("entity_id"),
                        action_url=item.get("action_url"),
                        actor_user_id=item.get("actor_user_id"),
                        actor_name=item.get("actor_name"),
                        metadata_json=item.get("metadata_json", {}),
                        is_read=False,
                        created_at=now,
                    )
                    self.session.add(in_app)

            await self.session.commit()
            inbox_event = await self.get_inbox_event(event_id)
            if inbox_event is None:
                raise RuntimeError(f"Unexpected: event {event_id} missing after commit.")
            return inbox_event, True

        # Conflict occurred: retrieve existing row
        existing = await self.get_inbox_event(event_id)
        if existing is None:
            raise RuntimeError(f"Conflict occurred but event {event_id} not found.")

        # Version 2 check: compare full-envelope fingerprints
        if existing.fingerprint_version == 2:
            if existing.event_fingerprint != fingerprint:
                logger.error(
                    "Contract violation: Event %s redelivered with altered event fingerprint.",
                    event_id,
                )
                raise EventPayloadMismatchError(
                    f"Event ID {event_id} already exists with a different event fingerprint."
                )
            logger.info("Duplicate delivery for event %s (type=%s, v2)", event_id, event_type)
            return existing, False

        # Version 1 check: strict 9-field legacy verification
        iso_existing = (
            existing.occurred_at.astimezone(timezone.utc).isoformat()
            if existing.occurred_at.tzinfo
            else existing.occurred_at.replace(tzinfo=timezone.utc).isoformat()
        )
        iso_incoming = (
            effective_occurred_at.astimezone(timezone.utc).isoformat()
            if effective_occurred_at.tzinfo
            else effective_occurred_at.replace(tzinfo=timezone.utc).isoformat()
        )
        legacy_payload_hash = compute_payload_fingerprint(payload)

        is_legacy_match = (
            existing.event_type == event_type
            and existing.event_version == event_version
            and existing.producer == producer
            and existing.aggregate_type == aggregate_type
            and str(existing.aggregate_id) == str(aggregate_id)
            and existing.organization_id == organization_id
            and existing.correlation_id == correlation_id
            and iso_existing == iso_incoming
            and existing.event_fingerprint == legacy_payload_hash
        )

        if not is_legacy_match:
            logger.error(
                "Contract violation: Legacy event %s redelivered with altered metadata/payload.",
                event_id,
            )
            raise EventPayloadMismatchError(
                f"Legacy event ID {event_id} does not match incoming metadata or payload."
            )

        # In-place upgrade from version 1 to version 2
        logger.info(
            "Exact legacy event %s verified; upgrading to fingerprint_version 2 in-place.",
            event_id,
        )
        existing.event_fingerprint = fingerprint
        existing.fingerprint_version = 2
        await self.session.commit()
        await self.session.refresh(existing)
        return existing, False

    async def update_inbox_event_status(
        self,
        event_id: UUID,
        status: str,
        last_error_code: str | None = None,
    ) -> InboxEvent | None:
        """Update inbox event status with bounded error code."""
        event = await self.get_inbox_event(event_id)
        if event is None:
            return None

        event.status = status
        if last_error_code:
            # Bound error code to 50 chars, no raw traceback strings
            event.last_error_code = last_error_code[:50]
        if status in ("PROCESSED", "FAILED", "DEAD_LETTERED", "IGNORED"):
            event.processed_at = datetime.now(timezone.utc)

        await self.session.commit()
        await self.session.refresh(event)
        return event

    async def update_job_status(
        self,
        job_id: UUID,
        status: str,
        last_error_code: str | None = None,
        sent_at: datetime | None = None,
    ) -> NotificationJob | None:
        """Update notification job status and attempt history with bounded error code."""
        stmt = select(NotificationJob).where(NotificationJob.id == job_id)
        res = await self.session.execute(stmt)
        job = res.scalar_one_or_none()
        if job is None:
            return None

        job.status = status
        job.updated_at = datetime.now(timezone.utc)
        if last_error_code:
            job.last_error_code = last_error_code[:50]
        if sent_at:
            job.sent_at = sent_at

        await self.session.commit()
        await self.session.refresh(job)
        return job

    async def claim_due_jobs(
        self,
        claim_token: str,
        batch_size: int = 10,
        now: datetime | None = None,
        permitted_templates: tuple[str, ...] = PERMITTED_TEMPLATES,
    ) -> list[NotificationJob]:
        """Atomically claim eligible pending notification jobs using SELECT FOR UPDATE SKIP LOCKED.

        Delivery Guarantee:
        Provides AT-LEAST-ONCE dispatch guarantees. Jobs are claimed under an active
        lease fenced by a unique claim ownership token (claim_token).

        Invariants:
        1. Only claims jobs matching status='PENDING', dispatch_eligible=True, channel='EMAIL',
           next_attempt_at <= now.
        2. Strictly restricts template_code to permitted_templates (compile-time allowlist).
        3. Never claims jobs that have exhausted max_attempts.
        4. Transitions claimed jobs to DISPATCHING and attaches unique claim token (locked_by).
        5. DOES NOT increment job attempts on claim (attempts increment on actual start).
        """
        effective_now = now or datetime.now(timezone.utc)
        stmt = (
            select(NotificationJob)
            .where(
                NotificationJob.status == "PENDING",
                NotificationJob.dispatch_eligible.is_(True),
                NotificationJob.next_attempt_at <= effective_now,
                NotificationJob.channel == "EMAIL",
                NotificationJob.template_code.in_(permitted_templates),
                NotificationJob.attempts < NotificationJob.max_attempts,
            )
            .order_by(NotificationJob.next_attempt_at.asc(), NotificationJob.created_at.asc())
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
        res = await self.session.execute(stmt)
        claimed_jobs = list(res.scalars().all())

        for job in claimed_jobs:
            job.status = "DISPATCHING"
            job.locked_at = effective_now
            job.locked_by = claim_token
            job.updated_at = effective_now

        if claimed_jobs:
            await self.session.commit()
            for job in claimed_jobs:
                await self.session.refresh(job)

        return claimed_jobs

    async def record_attempt_started(
        self,
        job_id: UUID,
        claim_token: str,
        now: datetime | None = None,
    ) -> NotificationDeliveryAttempt | None:
        """Atomically increment job attempt count and record a STARTED delivery attempt row.

        Fenced by claim_token ownership token to prevent split-brain / expired lease execution.
        """
        effective_now = now or datetime.now(timezone.utc)
        stmt = (
            select(NotificationJob)
            .where(
                NotificationJob.id == job_id,
                NotificationJob.locked_by == claim_token,
                NotificationJob.status == "DISPATCHING",
            )
            .with_for_update()
        )
        res = await self.session.execute(stmt)
        job = res.scalar_one_or_none()
        if job is None:
            logger.warning(
                "Fencing check failed for job %s start (token=%s): lease expired or lost",
                job_id,
                claim_token,
            )
            return None

        job.attempts += 1
        attempt_number = job.attempts
        job.updated_at = effective_now

        attempt = NotificationDeliveryAttempt(
            job_id=job_id,
            attempt_number=attempt_number,
            status="STARTED",
            started_at=effective_now,
            created_at=effective_now,
        )
        self.session.add(attempt)
        await self.session.commit()
        await self.session.refresh(attempt)
        return attempt

    async def record_attempt_outcome(
        self,
        job_id: UUID,
        claim_token: str,
        attempt_status: str,
        next_job_status: str,
        response_code: int | None = None,
        error_code: str | None = None,
        duration_ms: int | None = None,
        next_attempt_at: datetime | None = None,
        sent_at: datetime | None = None,
        now: datetime | None = None,
    ) -> tuple[NotificationJob | None, NotificationDeliveryAttempt | None]:
        """Atomically record delivery outcome, transition job state, and clear lease.

        Fenced by claim_token ownership token.
        """
        effective_now = now or datetime.now(timezone.utc)
        stmt_job = (
            select(NotificationJob)
            .where(
                NotificationJob.id == job_id,
                NotificationJob.locked_by == claim_token,
                NotificationJob.status == "DISPATCHING",
            )
            .with_for_update()
        )
        res_job = await self.session.execute(stmt_job)
        job = res_job.scalar_one_or_none()
        if job is None:
            logger.error(
                "Fencing check failed for job %s outcome update (token=%s): lease lost",
                job_id,
                claim_token,
            )
            return None, None

        stmt_att = (
            select(NotificationDeliveryAttempt)
            .where(
                NotificationDeliveryAttempt.job_id == job_id,
                NotificationDeliveryAttempt.attempt_number == job.attempts,
            )
            .with_for_update()
        )
        res_att = await self.session.execute(stmt_att)
        attempt = res_att.scalar_one_or_none()
        if attempt is not None:
            attempt.status = attempt_status
            attempt.completed_at = effective_now
            attempt.response_code = response_code
            attempt.error_code = error_code[:50] if error_code else None
            attempt.duration_ms = duration_ms

        job.status = next_job_status
        job.locked_at = None
        job.locked_by = None
        job.updated_at = effective_now
        if error_code:
            job.last_error_code = error_code[:50]
        if next_attempt_at is not None:
            job.next_attempt_at = next_attempt_at
        if sent_at is not None:
            job.sent_at = sent_at

        await self.session.commit()
        await self.session.refresh(job)
        if attempt is not None:
            await self.session.refresh(attempt)
        return job, attempt

    async def renew_job_lease(
        self,
        job_id: UUID,
        claim_token: str,
        now: datetime | None = None,
    ) -> bool:
        """Renew active lease for in-flight job processing."""
        effective_now = now or datetime.now(timezone.utc)
        stmt = (
            select(NotificationJob)
            .where(
                NotificationJob.id == job_id,
                NotificationJob.locked_by == claim_token,
                NotificationJob.status == "DISPATCHING",
            )
            .with_for_update()
        )
        res = await self.session.execute(stmt)
        job = res.scalar_one_or_none()
        if job is None:
            return False

        job.locked_at = effective_now
        job.updated_at = effective_now
        await self.session.commit()
        return True

    async def release_job_lease(
        self,
        job_id: UUID,
        claim_token: str,
        reset_status: str = "PENDING",
        error_code: str | None = None,
        next_attempt_at: datetime | None = None,
        now: datetime | None = None,
    ) -> bool:
        """Safely release lease without incrementing attempts (e.g. transport setup error)."""
        effective_now = now or datetime.now(timezone.utc)
        stmt = (
            select(NotificationJob)
            .where(
                NotificationJob.id == job_id,
                NotificationJob.locked_by == claim_token,
                NotificationJob.status == "DISPATCHING",
            )
            .with_for_update()
        )
        res = await self.session.execute(stmt)
        job = res.scalar_one_or_none()
        if job is None:
            return False

        job.status = reset_status
        job.locked_at = None
        job.locked_by = None
        job.updated_at = effective_now
        if error_code:
            job.last_error_code = error_code[:50]
        if next_attempt_at is not None:
            job.next_attempt_at = next_attempt_at

        await self.session.commit()
        return True
        return True

    async def recover_expired_leases(
        self,
        lease_duration_seconds: int,
        retry_base_delay: float = 2.0,
        retry_max_delay: float = 300.0,
        now: datetime | None = None,
    ) -> tuple[int, int]:
        """Inspect and recover jobs stuck in DISPATCHING whose lease has expired.

        Returns (recovered_unstarted_count, recovered_started_count):
        - Case A (unstarted): Lease expired before SMTP attempt began. Reset to PENDING,
          attempts unchanged.
        - Case B (started): Lease expired while attempt was STARTED. Mark attempt
          UNKNOWN_OUTCOME, apply backoff or DEAD_LETTERED if attempts exhausted.
        """
        effective_now = now or datetime.now(timezone.utc)
        cutoff = effective_now - timedelta(seconds=lease_duration_seconds)

        stmt = (
            select(NotificationJob)
            .where(
                NotificationJob.status == "DISPATCHING",
                NotificationJob.locked_at < cutoff,
            )
            .order_by(NotificationJob.locked_at.asc())
            .with_for_update(skip_locked=True)
        )
        res = await self.session.execute(stmt)
        expired_jobs = list(res.scalars().all())

        unstarted_count = 0
        started_count = 0

        for job in expired_jobs:
            stmt_att = (
                select(NotificationDeliveryAttempt)
                .where(NotificationDeliveryAttempt.job_id == job.id)
                .order_by(NotificationDeliveryAttempt.attempt_number.desc())
                .limit(1)
                .with_for_update()
            )
            res_att = await self.session.execute(stmt_att)
            latest_attempt = res_att.scalar_one_or_none()

            if latest_attempt is None or latest_attempt.status != "STARTED":
                # Case A: Lease expired before SMTP attempt started
                job.status = "PENDING"
                job.locked_at = None
                job.locked_by = None
                job.updated_at = effective_now
                job.last_error_code = "LEASE_EXPIRED_BEFORE_ATTEMPT"
                unstarted_count += 1
            else:
                # Case B: Lease expired while attempt was STARTED
                latest_attempt.status = "UNKNOWN_OUTCOME"
                latest_attempt.completed_at = effective_now
                latest_attempt.error_code = "DISPATCH_WORKER_LOST_DURING_SMTP"

                if job.attempts < job.max_attempts:
                    delay = min(
                        retry_base_delay * (2 ** max(0, job.attempts - 1)),
                        retry_max_delay,
                    )
                    job.status = "PENDING"
                    job.next_attempt_at = effective_now + timedelta(seconds=delay)
                    job.locked_at = None
                    job.locked_by = None
                    job.updated_at = effective_now
                    job.last_error_code = "DISPATCH_WORKER_LOST_DURING_SMTP"
                else:
                    job.status = "DEAD_LETTERED"
                    job.locked_at = None
                    job.locked_by = None
                    job.updated_at = effective_now
                    job.last_error_code = "DISPATCH_WORKER_LOST_MAX_RETRIES"
                started_count += 1

        if expired_jobs:
            await self.session.commit()

        return unstarted_count, started_count

    # ── In-App Notifications Feed & Read State ───────────────────────────────

    async def list_in_app_notifications(
        self,
        *,
        organization_id: UUID,
        recipient_user_id: UUID,
        unread_only: bool = False,
        category: str | None = None,
        search: str | None = None,
        from_at: datetime | None = None,
        to_at: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[InAppNotification], int, int]:
        """Return paginated in-app notifications, filtered total, and unread total."""
        base_filters = [
            InAppNotification.organization_id == organization_id,
            InAppNotification.recipient_user_id == recipient_user_id,
        ]
        if unread_only:
            base_filters.append(InAppNotification.is_read.is_(False))
        if category:
            base_filters.append(InAppNotification.category == category.upper())
        if search and search.strip():
            term = f"%{search.strip()}%"
            base_filters.append(
                or_(
                    InAppNotification.title.ilike(term),
                    InAppNotification.message.ilike(term),
                    InAppNotification.actor_name.ilike(term),
                )
            )
        if from_at is not None:
            base_filters.append(InAppNotification.created_at >= from_at)
        if to_at is not None:
            base_filters.append(InAppNotification.created_at <= to_at)

        total = int(
            (
                await self.session.execute(
                    select(func.count(InAppNotification.id)).where(*base_filters)
                )
            ).scalar_one()
        )
        unread_count = await self.get_unread_in_app_count(
            organization_id=organization_id,
            recipient_user_id=recipient_user_id,
        )

        stmt = (
            select(InAppNotification)
            .where(*base_filters)
            .order_by(InAppNotification.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = list((await self.session.execute(stmt)).scalars().all())
        return rows, total, unread_count

    async def get_unread_in_app_count(
        self,
        *,
        organization_id: UUID,
        recipient_user_id: UUID,
    ) -> int:
        """Return total unread in-app notifications for one user."""
        stmt = select(func.count(InAppNotification.id)).where(
            InAppNotification.organization_id == organization_id,
            InAppNotification.recipient_user_id == recipient_user_id,
            InAppNotification.is_read.is_(False),
        )
        return int((await self.session.execute(stmt)).scalar_one())

    async def mark_in_app_read(
        self,
        *,
        organization_id: UUID,
        recipient_user_id: UUID,
        notification_id: UUID,
    ) -> InAppNotification | None:
        """Mark a single notification as read if owned by ``recipient_user_id``."""
        stmt = select(InAppNotification).where(
            InAppNotification.id == notification_id,
            InAppNotification.organization_id == organization_id,
            InAppNotification.recipient_user_id == recipient_user_id,
        )
        row = (await self.session.execute(stmt)).scalar_one_or_none()
        if row is None:
            return None
        if not row.is_read:
            row.is_read = True
            row.read_at = datetime.now(timezone.utc)
            await self.session.commit()
            await self.session.refresh(row)
        return row

    async def mark_all_in_app_read(
        self,
        *,
        organization_id: UUID,
        recipient_user_id: UUID,
    ) -> int:
        """Mark all unread notifications as read for ``recipient_user_id``."""
        now = datetime.now(timezone.utc)
        stmt = (
            update(InAppNotification)
            .where(
                InAppNotification.organization_id == organization_id,
                InAppNotification.recipient_user_id == recipient_user_id,
                InAppNotification.is_read.is_(False),
            )
            .values(is_read=True, read_at=now)
        )
        res = await self.session.execute(stmt)
        await self.session.commit()
        return int(res.rowcount or 0)

"""Idempotent seed script for isolated Stage 5D TEST_SMOKE_PROBE notification job.

Strict constraints:
- Destination is hardcoded to smoke-test@generic-cmms.local (no CLI override).
- Template is hardcoded to TEST_SMOKE_PROBE (no CLI override).
- Uses deterministic synthetic IDs:
    Event: 00000000-0000-5000-a000-000000000001
    Job:   00000000-0000-5000-b000-000000000001
- Idempotent: refuses to create a duplicate if a smoke job already exists.
- Does NOT create or publish Main Backend outbox events.
- Does NOT alter database schema or execute migrations.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import sys
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select

from app.core.config import get_notification_settings
from app.core.logging import setup_logging
from app.database.session import dispose_engine, get_session_factory
from app.modules.notifications.models import InboxEvent, NotificationJob
from app.templates.test_smoke import (
    SMOKE_TEST_DEFAULT_RECIPIENT,
    SMOKE_TEST_TEMPLATE_CODE,
)

logger = logging.getLogger("app.scripts.seed_smoke_job")

SMOKE_SYNTHETIC_EVENT_ID = UUID("00000000-0000-5000-a000-000000000001")
SMOKE_SYNTHETIC_JOB_ID = UUID("00000000-0000-5000-b000-000000000001")
SMOKE_PROBE_IDENTIFIER = "stage-5d-smoke-001"


async def seed_smoke_job() -> int:
    """Seed exactly one isolated TEST_SMOKE_PROBE notification job."""
    settings = get_notification_settings()
    setup_logging(settings.log_level, settings.service_name)
    session_factory = get_session_factory(settings)

    now = datetime.now(timezone.utc)

    async with session_factory() as session:
        # 1. Check if any TEST_SMOKE_PROBE job already exists
        existing_smoke_job_query = select(NotificationJob).where(
            NotificationJob.template_code == SMOKE_TEST_TEMPLATE_CODE
        )
        existing_smoke_res = await session.execute(existing_smoke_job_query)
        existing_smoke_jobs = existing_smoke_res.scalars().all()

        if existing_smoke_jobs:
            logger.warning(
                "Idempotency check: %d smoke job(s) already exist (IDs: %s). "
                "Refusing to create another smoke job.",
                len(existing_smoke_jobs),
                [str(j.id) for j in existing_smoke_jobs],
            )
            print(
                f"SMOKE_JOB_ALREADY_EXISTS: {len(existing_smoke_jobs)} job(s) found. "
                f"Existing ID: {existing_smoke_jobs[0].id}, status: {existing_smoke_jobs[0].status}"
            )
            return 0

        # 2. Check or create synthetic InboxEvent
        event_query = select(InboxEvent).where(InboxEvent.event_id == SMOKE_SYNTHETIC_EVENT_ID)
        event_res = await session.execute(event_query)
        inbox_event = event_res.scalar_one_or_none()

        if inbox_event is None:
            # Deterministic fingerprint
            raw_fingerprint_data = f"system.smoke_test.probe:{SMOKE_SYNTHETIC_EVENT_ID}:1"
            fingerprint = hashlib.sha256(raw_fingerprint_data.encode("utf-8")).hexdigest()

            inbox_event = InboxEvent(
                event_id=SMOKE_SYNTHETIC_EVENT_ID,
                event_type="system.smoke_test.probe",
                event_version=1,
                producer="notification-service-smoke-test",
                aggregate_type="system_probe",
                aggregate_id="probe-001",
                organization_id=None,
                correlation_id=f"smoke-test-{SMOKE_PROBE_IDENTIFIER}",
                occurred_at=now,
                event_fingerprint=fingerprint,
                fingerprint_version=2,
                status="PROCESSED",
                received_at=now,
                processed_at=now,
                last_error_code=None,
            )
            session.add(inbox_event)
            await session.flush()
            logger.info("Created synthetic inbox event %s", SMOKE_SYNTHETIC_EVENT_ID)

        # 3. Create isolated smoke NotificationJob
        smoke_job = NotificationJob(
            id=SMOKE_SYNTHETIC_JOB_ID,
            inbox_event_id=SMOKE_SYNTHETIC_EVENT_ID,
            organization_id=None,
            recipient_user_id=None,
            recipient_destination=SMOKE_TEST_DEFAULT_RECIPIENT,
            channel="EMAIL",
            template_code=SMOKE_TEST_TEMPLATE_CODE,
            payload={"probe_id": SMOKE_PROBE_IDENTIFIER},
            status="PENDING",
            attempts=0,
            max_attempts=5,
            next_attempt_at=now,
            sent_at=None,
            last_error_code=None,
            correlation_id=f"smoke-test-{SMOKE_PROBE_IDENTIFIER}",
            locked_at=None,
            locked_by=None,
            created_at=now,
            updated_at=now,
        )
        session.add(smoke_job)
        await session.commit()

        logger.info(
            "Successfully seeded isolated smoke job: id=%s, template=%s, recipient=%s, status=%s",
            smoke_job.id,
            smoke_job.template_code,
            smoke_job.recipient_destination,
            smoke_job.status,
        )
        print(
            f"SMOKE_JOB_SEEDED: id={smoke_job.id}, template={smoke_job.template_code}, "
            f"recipient={smoke_job.recipient_destination}, status={smoke_job.status}"
        )
        return 1


async def main() -> None:
    try:
        await seed_smoke_job()
    finally:
        await dispose_engine()


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())

"""Stage 6F — Complete Verification and Evidence Gathering Script."""

from __future__ import annotations

import asyncio
import json
import sys
from uuid import UUID

import httpx

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine

DB_URL = "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/generic_cmms_v1"
MAILPIT_API_URL = "http://127.0.0.1:8025/api/v1"


async def main() -> None:
    engine = create_async_engine(DB_URL)

    print("=" * 80)
    print("STAGE 6F: FINAL NOTIFICATION, SMTP, AND AUDIT VERIFICATION")
    print("=" * 80)

    evidence = {}

    # ── 1. DATABASE REVISIONS ────────────────────────────────────────────────
    print("\n[Audit 1] Database Migrations...")
    async with engine.connect() as conn:
        main_rev = (await conn.execute(text("SELECT version_num FROM alembic_version;"))).scalar()
        notif_rev = (await conn.execute(text("SELECT version_num FROM notifications.alembic_version;"))).scalar()
        evidence["main_backend_revision"] = main_rev
        evidence["notification_service_revision"] = notif_rev
        print(f"Main Backend Revision: {main_rev} (Expected: 0012)")
        print(f"Notification Service Revision: {notif_rev} (Expected: 0006)")
        assert main_rev == "0012"
        assert notif_rev == "0006"

    # ── 2. HISTORICAL 22 JOBS INTEGRITY ──────────────────────────────────────
    print("\n[Audit 2] Historical 22 Business Jobs Preservation...")
    async with engine.connect() as conn:
        hist_rows = (
            await conn.execute(
                text(
                    """
                SELECT id, template_code, status, attempts, dispatch_eligible, locked_by
                FROM notifications.notification_jobs
                WHERE id != '00000000-0000-5000-b000-000000000001'
                  AND created_at < '2026-11-24 12:00:00+00';
            """
                )
            )
        ).fetchall()
        evidence["historical_job_count"] = len(hist_rows)
        print(f"Historical business jobs found: {len(hist_rows)} (Expected: exactly 22)")
        assert len(hist_rows) == 22

        all_pending = all(r.status == "PENDING" for r in hist_rows)
        all_zero_attempts = all(r.attempts == 0 for r in hist_rows)
        all_unlocked = all(r.locked_by is None for r in hist_rows)
        all_ineligible = all(r.dispatch_eligible is False for r in hist_rows)

        print(f"All 22 remain PENDING: {all_pending}")
        print(f"All 22 have zero attempts: {all_zero_attempts}")
        print(f"All 22 remain unlocked: {all_unlocked}")
        print(f"All 22 remain dispatch_eligible=false: {all_ineligible}")

        assert all_pending and all_zero_attempts and all_unlocked and all_ineligible

        # Check smoke probe job
        smoke_job = (
            await conn.execute(
                text(
                    """
                SELECT id, template_code, status, attempts, dispatch_eligible
                FROM notifications.notification_jobs
                WHERE id = '00000000-0000-5000-b000-000000000001';
            """
                )
            )
        ).fetchone()
        print(f"Stage 5D Smoke Job: ID={smoke_job.id} | Status={smoke_job.status} | Attempts={smoke_job.attempts}")
        assert smoke_job.status == "SENT"
        assert smoke_job.attempts == 1

    # ── 3. NEW STAGE 6F NOTIFICATION JOBS ────────────────────────────────────
    print("\n[Audit 3] Stage 6F Business Notification Jobs...")
    async with engine.connect() as conn:
        new_jobs = (
            await conn.execute(
                text(
                    """
                SELECT id, template_code, recipient_destination, status, attempts, dispatch_eligible, locked_by, created_at
                FROM notifications.notification_jobs
                WHERE created_at >= '2026-11-24 12:00:00+00'
                ORDER BY created_at ASC;
            """
                )
            )
        ).fetchall()
        print(f"New Stage 6F jobs found: {len(new_jobs)}")
        for j in new_jobs:
            print(f"  Job {j.id} | Template: {j.template_code:<28} | Recipient: {j.recipient_destination:<35} | Status: {j.status:<10} | Attempts: {j.attempts} | Eligible: {j.dispatch_eligible}")

        evidence["new_jobs"] = [
            {
                "id": str(j.id),
                "template": j.template_code,
                "recipient": j.recipient_destination,
                "status": j.status,
                "attempts": j.attempts,
                "eligible": j.dispatch_eligible,
            }
            for j in new_jobs
        ]

        # Verify stale invitation job was CANCELLED with 0 attempts
        stale_jobs = [j for j in new_jobs if j.status == "CANCELLED"]
        assert len(stale_jobs) == 1, f"Expected 1 CANCELLED stale job, got {len(stale_jobs)}"
        assert stale_jobs[0].attempts == 0
        assert stale_jobs[0].template_code == "USER_INVITATION"
        print(f"Confirmed stale invitation job {stale_jobs[0].id} was CANCELLED with 0 attempts.")

    # ── 4. DELIVERY ATTEMPTS HISTORY ─────────────────────────────────────────
    print("\n[Audit 4] Durable Delivery Attempts Table...")
    async with engine.connect() as conn:
        attempts = (
            await conn.execute(
                text(
                    """
                SELECT a.id, a.job_id, a.attempt_number, a.status, a.response_code, j.template_code, j.recipient_destination, a.created_at
                FROM notifications.notification_delivery_attempts a
                JOIN notifications.notification_jobs j ON a.job_id = j.id
                ORDER BY a.created_at ASC;
            """
                )
            )
        ).fetchall()
        print(f"Total delivery attempts in generic_cmms_v1: {len(attempts)}")
        for a in attempts:
            print(f"  Attempt {a.id} | Job: {a.job_id} | Template: {a.template_code:<28} | Status: {a.status} | Code: {a.response_code} | Recipient: {a.recipient_destination}")

        evidence["delivery_attempts"] = [
            {
                "id": str(a.id),
                "job_id": str(a.job_id),
                "template": a.template_code,
                "status": a.status,
                "code": a.response_code,
                "recipient": a.recipient_destination,
            }
            for a in attempts
        ]

    # ── 5. MAILPIT MESSAGES ──────────────────────────────────────────────────
    print("\n[Audit 5] Mailpit Live SMTP Delivery Inspection...")
    async with httpx.AsyncClient(timeout=10.0) as http_client:
        res = await http_client.get(f"{MAILPIT_API_URL}/messages")
        assert res.status_code == 200
        mailpit_data = res.json()
        messages = mailpit_data["messages"]
        print(f"Total Mailpit messages: {len(messages)}")

        evidence["mailpit_messages"] = []
        for m in messages:
            detail = (await http_client.get(f"{MAILPIT_API_URL}/message/{m['ID']}")).json()
            to_addr = m["To"][0]["Address"] if m.get("To") else "N/A"
            print(f"  Mailpit ID: {m['ID']} | Subject: {m['Subject']} | To: {to_addr} | Created: {m['Created']}")
            evidence["mailpit_messages"].append(
                {
                    "id": m["ID"],
                    "subject": m["Subject"],
                    "to": to_addr,
                    "created": m["Created"],
                    "has_plain": bool(detail.get("Text")),
                    "has_html": bool(detail.get("HTML")),
                }
            )

    # ── 6. OUTBOX & INBOX METRICS ────────────────────────────────────────────
    print("\n[Audit 6] Transactional Outbox & Inbox Metrics...")
    async with engine.connect() as conn:
        outbox_rows = (
            await conn.execute(
                text(
                    """
                SELECT id, event_type, event_version, status, published_at, created_at
                FROM core.outbox_events
                WHERE event_type LIKE '%.v2'
                ORDER BY created_at ASC;
            """
                )
            )
        ).fetchall()
        print(f"Stage 6F v2 Outbox events staged: {len(outbox_rows)}")
        for o in outbox_rows:
            print(f"  Outbox {o.id} | Type: {o.event_type} (v{o.event_version}) | Status: {o.status} | PublishedAt: {o.published_at}")

        inbox_count = (await conn.execute(text("SELECT count(*) FROM notifications.inbox_events;"))).scalar()
        print(f"Total inbox events recorded: {inbox_count}")

    await engine.dispose()
    print("\n" + "=" * 80)
    print("ALL AUDIT VERIFICATIONS PASSED")
    print("=" * 80)


if __name__ == "__main__":
    asyncio.run(main())

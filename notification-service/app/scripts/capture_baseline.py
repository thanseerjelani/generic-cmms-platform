"""Authoritative baseline audit script for Stage 6F."""

from __future__ import annotations

import asyncio
import sys
import httpx

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine


async def capture_baseline() -> None:
    engine = create_async_engine("postgresql+psycopg://postgres:postgres@127.0.0.1:5432/generic_cmms_v1")
    async with engine.connect() as conn:
        res_jobs = await conn.execute(
            text(
                """
            SELECT id, template_code, status, attempts, dispatch_eligible, locked_by, locked_at, next_attempt_at, created_at
            FROM notifications.notification_jobs
            ORDER BY created_at ASC;
        """
            )
        )
        jobs = [dict(r._mapping) for r in res_jobs.fetchall()]
        print("=== ALL NOTIFICATION JOBS ===")
        print(f"Total jobs: {len(jobs)}")
        for j in jobs:
            print(
                f"ID: {j['id']} | Code: {j['template_code']} | Status: {j['status']} | "
                f"Attempts: {j['attempts']} | Eligible: {j['dispatch_eligible']} | "
                f"LockedBy: {j['locked_by']} | LockedAt: {j['locked_at']}"
            )

        res_attempts = await conn.execute(
            text(
                """
            SELECT id, job_id, attempt_number, status, response_code, error_code, started_at, completed_at
            FROM notifications.notification_delivery_attempts
            ORDER BY started_at ASC;
        """
            )
        )
        attempts = [dict(r._mapping) for r in res_attempts.fetchall()]
        print(f"\nTotal delivery attempts: {len(attempts)}")
        for a in attempts:
            print(
                f"Attempt ID: {a['id']} | Job ID: {a['job_id']} | Num: {a['attempt_number']} | "
                f"Status: {a['status']} | Resp: {a['response_code']} | Error: {a['error_code']}"
            )

        res_outbox = await conn.execute(text("SELECT count(*) FROM core.outbox_events;"))
        outbox_count = res_outbox.scalar()
        print(f"\nTotal outbox events: {outbox_count}")

        res_inbox = await conn.execute(text("SELECT count(*) FROM notifications.inbox_events;"))
        inbox_count = res_inbox.scalar()
        print(f"Total inbox events: {inbox_count}")

        res_notif_rev = await conn.execute(text("SELECT version_num FROM notifications.alembic_version;"))
        print(f"Notification alembic revision: {res_notif_rev.scalar()}")

        res_mb_rev = await conn.execute(text("SELECT version_num FROM public.alembic_version;"))
        print(f"Main backend alembic revision: {res_mb_rev.scalar()}")

    await engine.dispose()

    async with httpx.AsyncClient() as client:
        resp = await client.get("http://127.0.0.1:8025/api/v1/messages")
        data = resp.json()
        total_msgs = data.get("total", len(data.get("messages", [])))
        print(f"\nMailpit total messages: {total_msgs}")
        for m in data.get("messages", []):
            recips = [t["Address"] for t in m.get("To", [])]
            print(f"Mailpit Msg ID: {m['ID']} | Subject: {m['Subject']} | To: {recips} | Date: {m['Created']}")


if __name__ == "__main__":
    asyncio.run(capture_baseline())

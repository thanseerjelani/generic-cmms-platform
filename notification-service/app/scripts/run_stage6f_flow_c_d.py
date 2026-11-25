"""Stage 6F — Complete Flows C & D: Invitation Inspection, Acceptance, and Final State Verification."""

from __future__ import annotations

import asyncio
import re
import sys
from urllib.parse import parse_qs, urlparse

import httpx

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine

DB_URL = "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/generic_cmms_v1"
GATEWAY_URL = "http://127.0.0.1:8080"
MAILPIT_API_URL = "http://127.0.0.1:8025/api/v1"

INVITEE_EMAIL = "invite-e2e@generic-cmms.example.com"
INVITEE_PASSWORD = "E2eTechnicianPassword123!"


async def main() -> None:
    engine = create_async_engine(DB_URL)

    print("=" * 70)
    print("STAGE 6F: FLOWS C & D — INVITATION INSPECTION & ACCEPTANCE")
    print("=" * 70)

    # ── STEP 1: INSPECT CURRENT INVITATION EMAIL IN MAILPIT ─────────────────
    print("\n[Step 1] Fetching invitation email from Mailpit API...")
    async with httpx.AsyncClient(timeout=10.0) as http_client:
        messages_res = await http_client.get(f"{MAILPIT_API_URL}/messages")
        assert messages_res.status_code == 200
        messages = messages_res.json()["messages"]

        invite_msg_summary = None
        for m in messages:
            for to in m.get("To", []):
                if to.get("Address") == INVITEE_EMAIL and "Invitation" in m.get("Subject", ""):
                    invite_msg_summary = m
                    break
            if invite_msg_summary:
                break

        assert invite_msg_summary is not None, "Invitation email message not found in Mailpit!"
        msg_id = invite_msg_summary["ID"]
        print(f"Found Invitation Email in Mailpit: ID={msg_id}")

        detail_res = await http_client.get(f"{MAILPIT_API_URL}/message/{msg_id}")
        assert detail_res.status_code == 200
        msg_detail = detail_res.json()

        subject = msg_detail.get("Subject", "")
        text_body = msg_detail.get("Text", "")
        html_body = msg_detail.get("HTML", "")

        print(f"Subject: {subject}")
        print(f"Plaintext body present: {bool(text_body)} (length={len(text_body)})")
        print(f"HTML body present: {bool(html_body)} (length={len(html_body)})")

        assert "MaintOps E2E Industrial Corp" in text_body
        assert "E2E Administrator" in text_body
        assert "Technician" in text_body
        assert "http" in text_body

        # Extract token safely without logging or printing token value
        urls = re.findall(r"https?://[^\s\"<>']+", text_body)
        extracted_token = None
        for u in urls:
            parsed = urlparse(u)
            qs = parse_qs(parsed.query)
            if "token" in qs:
                extracted_token = qs["token"][0]
                break

        assert extracted_token is not None, "Failed to extract invitation token from invitation email URL!"
        print(f"Invitation token successfully extracted from email URL (length={len(extracted_token)}, token value NOT logged).")

        # ── STEP 2: ACCEPT INVITATION VIA MAIN BACKEND API ───────────────────
        print("\n[Step 2] Submitting invitation token to POST /api/v1/invitations/accept...")
        accept_res = await http_client.post(
            f"{GATEWAY_URL}/api/v1/invitations/accept",
            json={
                "token": extracted_token,
                "password": INVITEE_PASSWORD,
                "confirm_password": INVITEE_PASSWORD,
            },
        )
        assert accept_res.status_code == 200, f"Accept failed: {accept_res.status_code} {accept_res.text}"
        print(f"Accept Invitation API response: {accept_res.json()}")

        # ── STEP 3: VERIFY IDEMPOTENCY (DUPLICATE ACCEPTANCE REJECTION) ──────
        print("\n[Step 3] Verifying duplicate invitation acceptance rejection...")
        dup_accept_res = await http_client.post(
            f"{GATEWAY_URL}/api/v1/invitations/accept",
            json={
                "token": extracted_token,
                "password": INVITEE_PASSWORD,
                "confirm_password": INVITEE_PASSWORD,
            },
        )
        assert dup_accept_res.status_code in {400, 422}, f"Expected duplicate rejection, got: {dup_accept_res.status_code}"
        print(f"Duplicate acceptance properly rejected with status {dup_accept_res.status_code}: {dup_accept_res.text}")

    # ── STEP 4: VERIFY MAIN BACKEND DATABASE STATE ───────────────────────────
    print("\n[Step 4] Verifying Main Backend database status and outbox event...")
    async with engine.connect() as conn:
        user_row = (
            await conn.execute(
                text("SELECT id, status, activated_at FROM core.users WHERE normalized_email = :email;"),
                {"email": INVITEE_EMAIL.lower()},
            )
        ).fetchone()
        assert user_row is not None
        assert user_row.status == "ACTIVE", f"Expected user status ACTIVE, got {user_row.status}"
        assert user_row.activated_at is not None
        print(f"Invited User Activated: ID={user_row.id} | Status={user_row.status} | ActivatedAt={user_row.activated_at}")

        inv_row = (
            await conn.execute(
                text("SELECT id, status, accepted_at FROM core.user_invitations WHERE user_id = :uid;"),
                {"uid": user_row.id},
            )
        ).fetchall()
        # Find accepted invitation
        accepted_inv = next((i for i in inv_row if i.status == "ACCEPTED"), None)
        assert accepted_inv is not None, "No invitation with status ACCEPTED found!"
        assert accepted_inv.accepted_at is not None
        print(f"Invitation Status Confirmed: ID={accepted_inv.id} | Status={accepted_inv.status} | AcceptedAt={accepted_inv.accepted_at}")

        # Verify exactly one user.welcome.v2 outbox event for invitee
        welcome_outbox = (
            await conn.execute(
                text(
                    """
                SELECT id, event_type, event_version, aggregate_type, aggregate_id, payload
                FROM core.outbox_events
                WHERE event_type = 'user.welcome.v2'
                  AND payload->>'recipient_email' = :email;
            """
                ),
                {"email": INVITEE_EMAIL},
            )
        ).fetchall()
        assert len(welcome_outbox) == 1, f"Expected exactly 1 welcome outbox event for invitee, found {len(welcome_outbox)}"
        wb = welcome_outbox[0]
        print(f"Outbox Event Staged: ID={wb.id} | Type={wb.event_type} (v{wb.event_version})")
        assert "raw_token" not in str(wb.payload)
        assert "token" not in str(wb.payload)
        print("Confirmed no token material present in welcome outbox payload.")

    # ── STEP 5: WAIT FOR CONSUMER TO INGEST WELCOME NOTIFICATION JOB ─────────
    print("\n[Step 5] Waiting for Notification Consumer to ingest USER_WELCOME job...")
    invitee_welcome_job = None
    for _ in range(15):
        await asyncio.sleep(1.0)
        async with engine.connect() as conn:
            job_row = (
                await conn.execute(
                    text(
                        """
                    SELECT id, template_code, status, attempts, dispatch_eligible, payload
                    FROM notifications.notification_jobs
                    WHERE template_code = 'USER_WELCOME'
                      AND recipient_destination = :email;
                """
                    ),
                    {"email": INVITEE_EMAIL},
                )
            ).fetchone()
            if job_row:
                invitee_welcome_job = job_row
                break

    assert invitee_welcome_job is not None, "Invitee USER_WELCOME notification job not ingested!"
    assert invitee_welcome_job.dispatch_eligible is True
    print(f"Invitee USER_WELCOME Notification Job: ID={invitee_welcome_job.id} | Eligible={invitee_welcome_job.dispatch_eligible} | Status={invitee_welcome_job.status}")

    await engine.dispose()
    print("\nInvitation accepted and welcome job created successfully. Ready for final dispatch cycle.")
    print(f"Invitee Welcome Job ID: {invitee_welcome_job.id}")


if __name__ == "__main__":
    asyncio.run(main())

"""Stage 6F — Live End-to-End Business Notification Integration Runner."""

from __future__ import annotations

import asyncio
import sys
import time
from uuid import UUID

import httpx

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine

DB_URL = "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/generic_cmms_v1"
GATEWAY_URL = "http://127.0.0.1:8080"
MAILPIT_API_URL = "http://127.0.0.1:8025/api/v1"

ADMIN_EMAIL = "admin-e2e@generic-cmms.example.com"
ADMIN_PASSWORD = "E2eAdminPassword123!"
ADMIN_NAME = "E2E Administrator"
ORG_NAME = "MaintOps E2E Industrial Corp"

INVITEE_EMAIL = "invite-e2e@generic-cmms.example.com"
INVITEE_NAME = "E2E Synthetic Technician"
INVITEE_PASSWORD = "E2eTechnicianPassword123!"


async def main() -> None:
    engine = create_async_engine(DB_URL)

    print("=" * 70)
    print("STAGE 6F: LIVE END-TO-END BUSINESS NOTIFICATION INTEGRATION")
    print("=" * 70)

    # ── STEP 1: PREPARE INSTALLATION SETUP FOR BOOTSTRAP ─────────────────────
    print("\n[Step 1] Preparing installation setup for bootstrap...")
    cleanup_statements = [
        "UPDATE core.installation_setup SET state = 'NOT_STARTED', initial_admin_user_id = NULL, organization_id = NULL, setup_started_at = NULL, completed_at = NULL WHERE singleton = TRUE;",
        "DELETE FROM notifications.notification_jobs WHERE recipient_destination IN (:admin_email, :invitee_email);",
        "DELETE FROM notifications.inbox_events WHERE event_type LIKE '%.v2';",
        "DELETE FROM core.outbox_events WHERE payload->>'recipient_email' IN (:admin_email, :invitee_email) OR payload->>'initial_admin_email' = :admin_email;",
        "DELETE FROM core.user_invitations WHERE user_id IN (SELECT id FROM core.users WHERE normalized_email IN (:admin_email, :invitee_email));",
        "DELETE FROM core.user_roles WHERE user_id IN (SELECT id FROM core.users WHERE normalized_email IN (:admin_email, :invitee_email));",
        "DELETE FROM core.auth_identities WHERE user_id IN (SELECT id FROM core.users WHERE normalized_email IN (:admin_email, :invitee_email));",
        "DELETE FROM core.users WHERE normalized_email IN (:admin_email, :invitee_email);",
        "DELETE FROM core.organizations WHERE name = :org_name;",
    ]
    params = {
        "admin_email": ADMIN_EMAIL.lower(),
        "invitee_email": INVITEE_EMAIL.lower(),
        "org_name": ORG_NAME,
    }
    async with engine.begin() as conn:
        for stmt in cleanup_statements:
            await conn.execute(text(stmt), params)
    print("Installation setup state reset to NOT_STARTED for authentic bootstrap flow.")

    async with httpx.AsyncClient(base_url=GATEWAY_URL, timeout=10.0) as client:
        # ── STEP 2: FLOW A — BOOTSTRAP ORGANIZATION & ADMIN ──────────────────
        print("\n[Step 2] Executing Flow A: Register Administrator & Finalize Setup...")
        # 2a. Start setup
        start_res = await client.post(
            "/api/v1/setup/register-admin",
            json={
                "email": ADMIN_EMAIL,
                "password": ADMIN_PASSWORD,
                "confirm_password": ADMIN_PASSWORD,
                "full_name": ADMIN_NAME,
            },
        )
        assert start_res.status_code == 201, f"Setup start failed: {start_res.status_code} {start_res.text}"
        setup_token = start_res.json()["setup_token"]
        print("Setup started successfully. Received setup token.")

        # 2b. Finalize setup
        finalize_res = await client.post(
            "/api/v1/setup/organization",
            headers={"Authorization": f"Bearer {setup_token}"},
            json={
                "name": ORG_NAME,
                "industry": "Manufacturing",
                "country_code": "US",
                "organization_type": "Plant",
                "timezone": "UTC",
                "currency_code": "USD",
            },
        )
        assert finalize_res.status_code == 201, f"Setup finalize failed: {finalize_res.status_code} {finalize_res.text}"
        admin_token = finalize_res.json()["access_token"]
        print("Setup finalized successfully. Received administrator access token.")

        # Verify Outbox events staged for Flow A
        print("\n[Step 3] Verifying Flow A outbox events...")
        async with engine.connect() as conn:
            outbox_rows = (
                await conn.execute(
                    text(
                        """
                SELECT id, event_type, event_version, aggregate_type, aggregate_id, payload
                FROM core.outbox_events
                WHERE event_type IN ('organization.setup_completed.v2', 'user.welcome.v2')
                  AND payload->>'recipient_email' = :admin_email OR payload->>'initial_admin_email' = :admin_email
                ORDER BY created_at ASC;
            """
                    ),
                    {"admin_email": ADMIN_EMAIL},
                )
            ).fetchall()

            assert len(outbox_rows) >= 2, f"Expected at least 2 outbox events, found {len(outbox_rows)}"
            for r in outbox_rows:
                print(f"Outbox Event: ID={r.id} | Type={r.event_type} (v{r.event_version}) | Agg={r.aggregate_type}:{r.aggregate_id}")
                # Verify no raw token in payload
                assert "raw_token" not in str(r.payload)

        # Wait for Outbox Publisher to publish and Notification Consumer to process
        print("\n[Step 4] Waiting for outbox publisher and consumer to ingest Flow A jobs...")
        setup_job = None
        admin_welcome_job = None
        for _ in range(15):
            await asyncio.sleep(1.0)
            async with engine.connect() as conn:
                jobs = (
                    await conn.execute(
                        text(
                            """
                    SELECT id, template_code, status, attempts, dispatch_eligible, payload
                    FROM notifications.notification_jobs
                    WHERE template_code IN ('ORGANIZATION_SETUP_COMPLETED', 'USER_WELCOME')
                      AND recipient_destination = :admin_email;
                """
                        ),
                        {"admin_email": ADMIN_EMAIL},
                    )
                ).fetchall()

                for j in jobs:
                    if j.template_code == "ORGANIZATION_SETUP_COMPLETED":
                        setup_job = j
                    elif j.template_code == "USER_WELCOME":
                        admin_welcome_job = j

            if setup_job and admin_welcome_job:
                break

        assert setup_job is not None, "ORGANIZATION_SETUP_COMPLETED notification job not created!"
        assert admin_welcome_job is not None, "Initial Admin USER_WELCOME notification job not created!"
        assert setup_job.dispatch_eligible is True, "ORGANIZATION_SETUP_COMPLETED job must have dispatch_eligible=True!"
        assert admin_welcome_job.dispatch_eligible is True, "Initial Admin USER_WELCOME job must have dispatch_eligible=True!"
        print(f"Flow A Notification Job (ORGANIZATION_SETUP_COMPLETED): ID={setup_job.id} | Eligible={setup_job.dispatch_eligible}")
        print(f"Flow A Notification Job (USER_WELCOME): ID={admin_welcome_job.id} | Eligible={admin_welcome_job.dispatch_eligible}")

        # ── STEP 5: FLOW B — INVITATION CREATION & RESEND ─────────────────────
        print("\n[Step 5] Executing Flow B: Create Invitation for invitee...")
        invite_res = await client.post(
            "/api/v1/users/invitations",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={
                "email": INVITEE_EMAIL,
                "full_name": INVITEE_NAME,
                "role_codes": ["TECHNICIAN"],
            },
        )
        assert invite_res.status_code == 201, f"Invite failed: {invite_res.status_code} {invite_res.text}"
        inv_data = invite_res.json()
        orig_inv_id = UUID(inv_data["id"])
        print(f"Initial Invitation created: ID={orig_inv_id} | Email={inv_data['email']} | Status={inv_data['status']}")

        # Wait for consumer to process initial invitation job
        print("Waiting for initial invitation notification job to be ingested...")
        orig_job = None
        for _ in range(15):
            await asyncio.sleep(1.0)
            async with engine.connect() as conn:
                res = await conn.execute(
                    text(
                        """
                    SELECT id, template_code, status, attempts, dispatch_eligible, payload
                    FROM notifications.notification_jobs
                    WHERE template_code = 'USER_INVITATION'
                      AND recipient_destination = :email
                      AND payload->>'invitation_id' = :inv_id;
                """
                    ),
                    {"email": INVITEE_EMAIL, "inv_id": str(orig_inv_id)},
                )
                orig_job = res.fetchone()
            if orig_job:
                break

        assert orig_job is not None, "Initial USER_INVITATION notification job not created!"
        assert orig_job.dispatch_eligible is True
        print(f"Initial USER_INVITATION Job: ID={orig_job.id} | Eligible={orig_job.dispatch_eligible}")

        # 2b. Now RESEND the invitation BEFORE enabling the dispatcher
        print("\n[Step 6] Invoking Resend Invitation API for old invitation...")
        resend_res = await client.post(
            f"/api/v1/users/invitations/{orig_inv_id}/resend",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert resend_res.status_code == 200, f"Resend failed: {resend_res.status_code} {resend_res.text}"
        resend_data = resend_res.json()
        new_inv_id = UUID(resend_data["id"])
        assert new_inv_id != orig_inv_id
        print(f"Resend succeeded. New Invitation ID: {new_inv_id} (Previous: {orig_inv_id})")

        # Verify old invitation status is REVOKED
        async with engine.connect() as conn:
            old_inv_status = (
                await conn.execute(
                    text("SELECT status, revoked_at FROM core.user_invitations WHERE id = :id;"),
                    {"id": orig_inv_id},
                )
            ).fetchone()
            assert old_inv_status.status == "REVOKED", f"Old invitation status is {old_inv_status.status}, expected REVOKED"
            print(f"Confirmed database status of old invitation {orig_inv_id} is REVOKED (revoked_at={old_inv_status.revoked_at})")

        # Wait for consumer to process new invitation job
        print("Waiting for new invitation notification job to be ingested...")
        new_job = None
        for _ in range(15):
            await asyncio.sleep(1.0)
            async with engine.connect() as conn:
                res = await conn.execute(
                    text(
                        """
                    SELECT id, template_code, status, attempts, dispatch_eligible, payload
                    FROM notifications.notification_jobs
                    WHERE template_code = 'USER_INVITATION'
                      AND recipient_destination = :email
                      AND payload->>'invitation_id' = :inv_id;
                """
                    ),
                    {"email": INVITEE_EMAIL, "inv_id": str(new_inv_id)},
                )
                new_job = res.fetchone()
            if new_job:
                break

        assert new_job is not None, "New USER_INVITATION notification job not created!"
        assert new_job.dispatch_eligible is True
        print(f"New USER_INVITATION Job: ID={new_job.id} | Eligible={new_job.dispatch_eligible}")

    await engine.dispose()
    print("\nPhase A & B setup complete. Ready for controlled dispatcher activation.")
    print(f"Setup Job ID: {setup_job.id}")
    print(f"Admin Welcome Job ID: {admin_welcome_job.id}")
    print(f"Stale (Superseded) Invitation Job ID: {orig_job.id} (Invitation {orig_inv_id})")
    print(f"Current Invitation Job ID: {new_job.id} (Invitation {new_inv_id})")


if __name__ == "__main__":
    asyncio.run(main())

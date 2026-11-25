"""Integration tests verifying independent Alembic migrations and schema constraints."""

from __future__ import annotations

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import NotificationSettings


@pytest.mark.asyncio
async def test_independent_alembic_migration_on_test_db(
    db_session: AsyncSession,
    async_engine,
) -> None:
    """Verify notification migration creates independent notifications.alembic_version table."""
    cfg = Config("notification-service/alembic.ini")
    cfg.set_main_option("script_location", "notification-service/migrations")

    # Ensure we are at head (0006)
    command.upgrade(cfg, "head")

    # 1. Verify notifications.alembic_version exists separately from public or core
    res_ver = await db_session.execute(
        text("SELECT version_num FROM notifications.alembic_version;")
    )
    current_rev = res_ver.scalar_one_or_none()
    assert current_rev == "0006", "Notification Service revision must advance to 0006"

    # 2. Verify main-backend alembic_version table remains distinct and unaffected
    res_main = await db_session.execute(text("SELECT version_num FROM alembic_version;"))
    main_rev = res_main.scalar_one_or_none()
    assert main_rev == "0012", "Main Backend revision must remain at 0012"

    # 3. Verify column structure of notifications.inbox_events at 0005
    res_cols = await db_session.execute(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'notifications' AND table_name = 'inbox_events';"
        )
    )
    cols = {r[0] for r in res_cols.fetchall()}
    assert "event_id" in cols, "Primary key column must be named event_id"
    assert "occurred_at" in cols, "inbox_events must have occurred_at timestamp"
    assert "event_fingerprint" in cols, "inbox_events must have event_fingerprint"
    assert "fingerprint_version" in cols, "inbox_events must have fingerprint_version"
    assert "payload_fingerprint" not in cols, (
        "payload_fingerprint must be renamed to event_fingerprint"
    )
    assert "id" not in cols, "Legacy id column must be replaced by event_id"

    # 3b. Verify column structure of notifications.notification_jobs at 0005
    res_job_cols = await db_session.execute(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'notifications' AND table_name = 'notification_jobs';"
        )
    )
    job_cols = {r[0] for r in res_job_cols.fetchall()}
    assert "locked_at" in job_cols, "notification_jobs must have locked_at timestamp"
    assert "locked_by" in job_cols, "notification_jobs must have locked_by worker identifier"
    assert "dispatch_eligible" in job_cols, "notification_jobs must have dispatch_eligible boolean"

    # 3c. Verify table and column structure of notifications.notification_delivery_attempts
    res_attempt_cols = await db_session.execute(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'notifications' "
            "AND table_name = 'notification_delivery_attempts';"
        )
    )
    attempt_cols = {r[0] for r in res_attempt_cols.fetchall()}
    expected_attempt_cols = {
        "id",
        "job_id",
        "attempt_number",
        "status",
        "started_at",
        "completed_at",
        "response_code",
        "error_code",
        "duration_ms",
        "created_at",
    }
    assert expected_attempt_cols.issubset(attempt_cols)

    # 4. Test downgrade to base drops tables cleanly
    await db_session.close()
    await async_engine.dispose()

    try:
        command.downgrade(cfg, "base")

        async with AsyncSession(async_engine) as check_session:
            res_tables_down = await check_session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'notifications' "
                    "AND table_name IN ("
                    "'inbox_events', 'notification_jobs', 'notification_delivery_attempts'"
                    ");"
                )
            )
            assert len(res_tables_down.fetchall()) == 0
    finally:
        # Re-upgrade to head (0005)
        await async_engine.dispose()
        command.upgrade(cfg, "head")

    async with AsyncSession(async_engine) as check_session:
        res_tables = await check_session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'notifications' "
                "AND table_name IN ("
                "'inbox_events', 'notification_jobs', 'notification_delivery_attempts'"
                ");"
            )
        )
        tables = {r[0] for r in res_tables.fetchall()}
        assert tables == {"inbox_events", "notification_jobs", "notification_delivery_attempts"}


@pytest.mark.asyncio
async def test_migrations_0001_to_0005_data_preservation_and_downgrade(
    async_engine,
    test_settings: NotificationSettings,
) -> None:
    """Verify data is safely preserved across migrations 0001 through 0005."""
    await async_engine.dispose()

    cfg = Config("notification-service/alembic.ini")
    cfg.set_main_option("script_location", "notification-service/migrations")

    try:
        # Start at 0001
        command.downgrade(cfg, "base")
        command.upgrade(cfg, "0001")

        # Insert a sample row under 0001 schema (uses 'id' and 'payload_fingerprint')
        conn = psycopg.connect(test_settings.raw_database_url)
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO notifications.inbox_events "
                "(id, event_type, event_version, producer, aggregate_type, "
                "aggregate_id, payload_fingerprint, status) "
                "VALUES ('11111111-1111-1111-1111-111111111111', 'user.invited.v1', 1, "
                "'main-backend', 'user_invitation', 'inv-1', 'fingerprint-abc', 'RECEIVED');"
            )
            cur.execute(
                "INSERT INTO notifications.notification_jobs "
                "(id, inbox_event_id, recipient_destination, template_code, status) "
                "VALUES ('22222222-2222-2222-2222-222222222222', "
                "'11111111-1111-1111-1111-111111111111', "
                "'preserve@example.com', 'INVITE_TMPL', 'PENDING');"
            )
            conn.commit()
        conn.close()

        # Upgrade to 0002
        command.upgrade(cfg, "0002")

        # Upgrade to 0003 (renames payload_fingerprint -> event_fingerprint)
        command.upgrade(cfg, "0003")

        # Upgrade to 0004 (adds fingerprint_version and backfills existing to 1)
        command.upgrade(cfg, "0004")

        # Upgrade to 0005 (adds locked_at, locked_by and notification_delivery_attempts)
        command.upgrade(cfg, "0005")

        # Verify data preserved under 0005 schema
        conn = psycopg.connect(test_settings.raw_database_url)
        with conn.cursor() as cur:
            cur.execute(
                "SELECT event_id, occurred_at, event_fingerprint, fingerprint_version "
                "FROM notifications.inbox_events "
                "WHERE event_id = '11111111-1111-1111-1111-111111111111';"
            )
            inbox_row = cur.fetchone()
            assert inbox_row is not None
            assert str(inbox_row[0]) == "11111111-1111-1111-1111-111111111111"
            assert inbox_row[1] is not None
            assert inbox_row[2] == "fingerprint-abc"
            assert inbox_row[3] == 1, (
                "Legacy existing row must be backfilled to fingerprint_version=1"
            )

            # Verify existing job preserves values and has NULL lease columns
            cur.execute(
                "SELECT id, status, attempts, locked_at, locked_by "
                "FROM notifications.notification_jobs "
                "WHERE id = '22222222-2222-2222-2222-222222222222';"
            )
            job_row = cur.fetchone()
            assert job_row is not None
            assert str(job_row[0]) == "22222222-2222-2222-2222-222222222222"
            assert job_row[1] == "PENDING"
            assert job_row[2] == 0
            assert job_row[3] is None
            assert job_row[4] is None

        conn.close()

        # Test downgrade back to 0004
        command.downgrade(cfg, "0004")
        conn = psycopg.connect(test_settings.raw_database_url)
        with conn.cursor() as cur:
            cur.execute(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'notifications' AND table_name = 'notification_jobs';"
            )
            cols_0004 = {r[0] for r in cur.fetchall()}
            assert "locked_at" not in cols_0004
            assert "locked_by" not in cols_0004
        conn.close()

    finally:
        # Return test database to head (0005)
        command.upgrade(cfg, "head")


@pytest.mark.asyncio
async def test_notification_tables_constraints(db_session: AsyncSession) -> None:
    """Verify check constraints and foreign key restrict behavior on hardened tables."""
    # 1. Invalid status on inbox_events should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.inbox_events "
                "(event_id, event_type, event_version, producer, aggregate_type, "
                "aggregate_id, event_fingerprint, status) "
                "VALUES (gen_random_uuid(), 'test.v1', 1, 'test', 'agg', "
                "'1', 'fp1', 'INVALID_STATUS');"
            )
        )
        await db_session.commit()
    assert "ck_inbox_events_status" in str(exc_info.value)
    await db_session.rollback()

    # 2. PROCESSING status on inbox_events is valid under 0002/0003
    await db_session.execute(
        text(
            "INSERT INTO notifications.inbox_events "
            "(event_id, event_type, event_version, producer, aggregate_type, "
            "aggregate_id, event_fingerprint, status) "
            "VALUES ('33333333-3333-3333-3333-333333333333', 'test.v1', 1, 'test', 'agg', "
            "'1', 'fp1', 'PROCESSING');"
        )
    )
    await db_session.commit()

    # 3. Invalid status on notification_jobs should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_jobs "
                "(id, inbox_event_id, recipient_destination, template_code, status) "
                "VALUES (gen_random_uuid(), '33333333-3333-3333-3333-333333333333', "
                "'test@example.com', 'T1', 'INVALID_STATUS');"
            )
        )
        await db_session.commit()
    assert "ck_notification_jobs_status" in str(exc_info.value)
    await db_session.rollback()

    # 4. CANCELLED status on notification_jobs is valid under 0002/0003
    await db_session.execute(
        text(
            "INSERT INTO notifications.notification_jobs "
            "(id, inbox_event_id, recipient_destination, template_code, status) "
            "VALUES (gen_random_uuid(), '33333333-3333-3333-3333-333333333333', "
            "'test@example.com', 'T1', 'CANCELLED');"
        )
    )
    await db_session.commit()

    # 5. Negative attempts on notification_jobs should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_jobs "
                "(id, inbox_event_id, recipient_destination, template_code, attempts) "
                "VALUES (gen_random_uuid(), '33333333-3333-3333-3333-333333333333', "
                "'test@example.com', 'T2', -1);"
            )
        )
        await db_session.commit()
    assert "ck_notification_jobs_attempts_non_negative" in str(exc_info.value)
    await db_session.rollback()

    # 6. Non-positive max_attempts on notification_jobs should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_jobs "
                "(id, inbox_event_id, recipient_destination, template_code, max_attempts) "
                "VALUES (gen_random_uuid(), '33333333-3333-3333-3333-333333333333', "
                "'test@example.com', 'T3', 0);"
            )
        )
        await db_session.commit()
    assert "ck_notification_jobs_max_attempts_positive" in str(exc_info.value)
    await db_session.rollback()

    # 7. Valid delivery attempt insert
    job_uuid = "55555555-5555-5555-5555-555555555555"
    await db_session.execute(
        text(
            "INSERT INTO notifications.notification_jobs "
            "(id, inbox_event_id, recipient_destination, template_code, status) "
            f"VALUES ('{job_uuid}', '33333333-3333-3333-3333-333333333333', "
            "'attempt@example.com', 'T_ATTEMPT', 'DISPATCHING');"
        )
    )
    await db_session.execute(
        text(
            "INSERT INTO notifications.notification_delivery_attempts "
            "(id, job_id, attempt_number, status, response_code, duration_ms) "
            f"VALUES (gen_random_uuid(), '{job_uuid}', 1, 'SUCCESS', 250, 45);"
        )
    )
    await db_session.commit()

    # 8. Invalid status on notification_delivery_attempts should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_delivery_attempts "
                f"(id, job_id, attempt_number, status) "
                f"VALUES (gen_random_uuid(), '{job_uuid}', 2, 'INVALID');"
            )
        )
        await db_session.commit()
    assert "ck_delivery_attempts_status" in str(exc_info.value) or "status" in str(exc_info.value)
    await db_session.rollback()

    # 9. Non-positive attempt_number should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_delivery_attempts "
                f"(id, job_id, attempt_number, status) "
                f"VALUES (gen_random_uuid(), '{job_uuid}', 0, 'STARTED');"
            )
        )
        await db_session.commit()
    assert "attempt_num" in str(exc_info.value)
    await db_session.rollback()

    # 10. Negative duration_ms should violate check constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_delivery_attempts "
                f"(id, job_id, attempt_number, status, duration_ms) "
                f"VALUES (gen_random_uuid(), '{job_uuid}', 2, 'STARTED', -5);"
            )
        )
        await db_session.commit()
    assert "duration" in str(exc_info.value)
    await db_session.rollback()

    # 11. Duplicate (job_id, attempt_number) should violate unique constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_delivery_attempts "
                f"(id, job_id, attempt_number, status) "
                f"VALUES (gen_random_uuid(), '{job_uuid}', 1, 'STARTED');"
            )
        )
        await db_session.commit()
    assert "job_attempt" in str(exc_info.value) or "job_id" in str(exc_info.value)
    await db_session.rollback()

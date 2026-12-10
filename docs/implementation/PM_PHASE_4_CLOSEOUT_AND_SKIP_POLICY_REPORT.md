# MaintOps — Phase 4 Closeout & Skip Policy Implementation Report

**Project:** MaintOps — Generic CMMS Platform  
**Phase:** Phase 4 — Core Work Order Integration (Bounded Closeout & Correction)  
**Branch:** `feature/checklist-pm`  
**Base Commit (HEAD):** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Companion Report:** `docs/implementation/PM_PHASE_4_BACKEND_IMPLEMENTATION_REPORT.md`  
**Date:** 2026-12-09  
**Disposition:** **READY FOR OWNER ACCEPTANCE** (All 20 Phase 4 Definition-of-Done criteria verified)

---

## 1. Executive Summary and Final Disposition

This supplemental closeout report records completion of the two remaining Phase 4 verification and implementation items required prior to owner sign-off:

1. **Owner-Approved Option A Skip Policy (`OD-4.5A` — Preserve Scheduled Cadence):**
   - Implemented `POST /api/v1/pm/occurrences/{occurrence_id}/skip` across the PM Scheduler domain, service, and router layers.
   - Anchors every skipped checkpoint rule strictly to its existing scheduled recurrence grid in the schedule's persisted IANA timezone, advancing `next_due_at` to the earliest valid scheduled recurrence boundary strictly greater than `skipped_at` (never `skipped_at + interval`).
   - Leaves `last_completed_at` unchanged, transitions the occurrence to `SKIPPED` (`is_open = FALSE`), closes its included `OccurrenceCheckpointRule` memberships (`is_open = FALSE`), records one auditable `ScheduleSkippedCycle` row (`reason = 'PLANNER_SKIPPED'`, `skipped_cycle_count = 1`) per included rule, and preserves prior D9 missed-cycle accounting without double-counting.
   - Enforces `pm.occurrences.skip` RBAC and org/location/asset/assignee visibility scope (IDOR-safe `404`), schedule-first `SELECT ... FOR UPDATE` lock ordering, atomic rollback, and fail-closed Core live Work Order verification via `POST /internal/work-orders/pm-lookup` for `CANCELLED` occurrences carrying a `work_order_id`.
2. **Genuine Live RabbitMQ PM → Core → PM End-to-End Verification:**
   - Executed a live broker round-trip against the local RabbitMQ container (`local-rabbitmq-1`, `127.0.0.1:5672`) using an isolated disposable vhost (`cmms_test_e2e`, deleted immediately after verification) and isolated database `cmms_test`, running the real `PmDueEvaluatorWorker`, `PmOutboxPublisherWorker`, Core `CoreWorkOrderCommandConsumer`, Core `OutboxPublisherWorker`, and PM `PmCoreEventConsumer` as separate OS processes without touching vhost `/` or stopping any running Docker Compose containers.
   - Verified full convergence from DUE occurrence `PMO-000053` → `pm.work_order.create.requested.v1` → Core `WO-000001` (`work_type=PM`, `priority=MEDIUM`, `source_type=PM_OCCURRENCE`) → `work_order.pm_created.v1` → PM occurrence `GENERATED` linked to `WO-000001`.
   - Verified exact-duplicate `event_id` idempotent ACK (`0` DLQ), crash-before-ACK redelivery (still `1` Work Order), SHA-256 inbox fingerprint mismatch DLQ rejection, and malformed JSON DLQ rejection across both `core.work_order_commands.dlq` and `pm.core_events.dlq`.

**Final Disposition:** **COMPLETE AND VERIFIED.** No new database migrations were required. All Phase 4 closeout and final acceptance correction tests, full PM Scheduler regressions (`50 passed`), Core regressions (`46 passed`), Ruff (`0` errors), Mypy (`0` errors), Alembic/metadata parity (`0` diffs), and Docker Compose checks passed cleanly. **Phase 5 has NOT been started.**

---

## 2. Verified Starting Branch, HEAD, and Git State

| Check | Verified Result |
|---|---|
| Repository Root | `d:\Thanseer\generic-cmms-platform` |
| Active Branch | `feature/checklist-pm` |
| Git HEAD | `1218cedfce6600fa5d888f91a7520b0fa4167a8e` |
| Pre-closeout uncommitted entries (`git status --short`) | `107` (cumulative uncommitted Phases 1, 2, 2.1, 3, and 4 work — fully preserved) |
| Post-final-correction uncommitted entries (`git status --short`) | `110` (`+2` Skip test files + `+1` CoreDomainClient HTTP transport test file; `docs/implementation/` directory already untracked) |
| Git history / destructive commands | Zero commits, resets, cleans, checkouts, or stashes performed |
| Protected DBs (`generic_cmms`, `generic_cmms_v1`) | Untouched during all Phase 4 closeout tests and live E2E verification (`cmms_test` exclusively used) |
| Local Docker Compose stack & RabbitMQ vhost `/` | Preserved uninterrupted; disposable vhost `cmms_test_e2e` deleted and confirmed absent via `rabbitmqctl list_vhosts` |

---

## 3. Files Changed and Why

All Phase 4 closeout and final correction edits are strictly confined to `pm-scheduler`, Core lookup test coverage (`main-backend/tests/api/test_work_orders_phase4.py`), and this closeout report (zero Core production API/router/service changes, zero `web-frontend`, zero `notification-service`, and zero historical migration changes):

| File | Action | Purpose |
|---|---|---|
| `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py` | Modified | Added `resolve_rule_grid_anchor_utc(...)` and `compute_next_due_after_skip(...)` implementing approved Option A cadence-preserving grid arithmetic (reusing `_add_calendar_steps_unbounded` and `compute_missed_cycles`). |
| `pm-scheduler/app/modules/preventive_maintenance/domain/__init__.py` | Modified | Exported `resolve_rule_grid_anchor_utc` and `compute_next_due_after_skip`. |
| `pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py` | Modified | Added `PmReconciliationService.skip_occurrence(...)` implementing schedule-first locking, state/supersedence validation, exact D9 non-double-counting, `PLANNER_SKIPPED` logging, Option A `next_due_at` advancement, pending outbox supersession, `skip_audit` JSONB metadata, and `next_evaluation_due_at` recomputation. |
| `pm-scheduler/app/modules/preventive_maintenance/services/occurrence_query_service.py` | Modified | Added `PmOccurrenceQueryService.skip_occurrence(...)` enforcing `pm.occurrences.skip`, org/location/asset/assignee scope (IDOR-safe `404`), and fail-closed outside-DB-lock Core Work Order verification via `POST /internal/work-orders/pm-lookup` requiring `found is True`, exact `work_order_id == occ.work_order_id`, and `status == "CANCELLED"`. |
| `pm-scheduler/app/modules/preventive_maintenance/router.py` | Modified | Registered `POST /api/v1/pm/occurrences/{occurrence_id}/skip` returning `ScheduleOccurrenceDetailOut`. |
| `pm-scheduler/tests/unit/test_pm_phase4_skip_recurrence.py` | Created | Unit tests for Option A daily/weekly/monthly/yearly grids, month-end 29/30/31 anchoring, leap-year Feb 29 anchoring, DST spring-forward/fall-back, and future-boundary preservation. |
| `pm-scheduler/tests/unit/test_pm_phase4_core_lookup_client.py` | Created | HTTP transport unit tests (`httpx.MockTransport`) for `CoreDomainClient.lookup_pm_work_order(...)` verifying `POST /internal/work-orders/pm-lookup`, `X-Internal-Service-Key` header, absence of `X-User-Authorization`, JSON body, valid response parsing, and fail-closed `401`/4xx/5xx/network/malformed-response handling. |
| `pm-scheduler/tests/api/test_pm_phase4_skip_and_closeout.py` | Created | Integration tests covering eligible/invalid lifecycle states, fail-closed Core lookup validation (`found=False`, mismatched `work_order_id`, `IN_PROGRESS`/`COMPLETED`/`OPEN`, `ServiceUnavailableError` + full persisted-state invariance), duplicate/superseded skip `409`, D9 non-double-counting, multi-rule grids, atomic rollback, 4-way concurrent skip race, RBAC/IDOR/`ASSIGNED_ONLY` scope, and multi-asset distinct frequencies/timezones. |
| `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py` | Modified | Updated expected PM OpenAPI route inventory to include `/api/v1/pm/occurrences/{occurrence_id}/skip`. |
| `pm-scheduler/tests/api/test_pm_phase4_messaging_and_reconciliation.py` | Modified | Updated Phase 4 OpenAPI route set assertion to include `/api/v1/pm/occurrences/{occurrence_id}/skip`. |
| `main-backend/tests/api/test_work_orders_phase4.py` | Modified | Extended real Core FastAPI + `cmms_test` tests with `test_internal_pm_lookup_cancelled_cross_org_missing_and_auth` covering `POST /internal/work-orders/pm-lookup` for `CANCELLED` Work Orders, cross-organization isolation (`found=False`), missing occurrence linkage (`found=False`), and missing/invalid `X-Internal-Service-Key` (`401`). |
| `docs/implementation/PM_PHASE_4_CLOSEOUT_AND_SKIP_POLICY_REPORT.md` | Created / Updated | This supplemental closeout report and final acceptance correction addendum. |

---

## 4. Skip Endpoint Contract

- **Method & Path:** `POST /api/v1/pm/occurrences/{occurrence_id}/skip`
- **Authorization Header:** `Authorization: Bearer <access_token>` (validated synchronously via Core `POST /internal/pm/authorize` using `X-Internal-Service-Key` + `X-User-Authorization`, with `required_permission = "pm.occurrences.skip"`).
- **Request Body:** Optional `OccurrenceActionRequest` (`{"reason": "..."}` with `max_length = 1000`, `extra = "forbid"`). Empty body is accepted.
- **Success Response:** `HTTP 200 OK` returning `ScheduleOccurrenceDetailOut`:
  - `status`: `"SKIPPED"`
  - `is_open`: `false`
  - `checkpoint_rules[*].is_open`: `false`
  - `schedule_config_snapshot.skip_audit`: structured audit snapshot containing `skipped_at`, `skipped_by_user_id`, `reason`, `policy: "OPTION_A_PRESERVE_SCHEDULED_CADENCE"`, `previous_status`, `advanced_rule_count`, and per-rule `rules[]` (`schedule_checkpoint_rule_id`, `previous_due_at`, `next_due_at`, `additional_missed_cycles`, `last_completed_at`).
- **Error Responses:**
  - `401 Unauthorized` (`AUTHENTICATION_REQUIRED`): Missing or invalid bearer token.
  - `403 Forbidden` (`FORBIDDEN`): Caller lacks `pm.occurrences.skip`.
  - `404 Not Found` (`PM_OCCURRENCE_NOT_FOUND`): Occurrence does not exist, belongs to another organization, or falls outside the caller's permitted location/asset/assignee scope (IDOR-safe, no existence leak).
  - `409 Conflict` (`CONFLICT`): Occurrence status is not eligible (`GENERATION_REQUESTED`, `GENERATED`, `COMPLETED`, `SKIPPED`), occurrence is `DUE`/`GENERATION_FAILED` with an unexpected `work_order_id`, occurrence has already been superseded by a reissued replacement occurrence, occurrence has zero open checkpoint memberships, or fail-closed Core lookup (`POST /internal/work-orders/pm-lookup`) returns `found=False`, a mismatched `work_order_id`, or any status other than `CANCELLED`.
  - `422 Unprocessable Entity`: Invalid UUID path parameter or invalid request payload (`extra` fields or `reason > 1000` chars).
  - `503 Service Unavailable` (`SERVICE_UNAVAILABLE`): Core authorization or internal Work Order lookup fails/is unavailable (fails closed; Skip never proceeds).

---

## 5. Approved Option A Recurrence Algorithm

Implemented in `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py`:

1. **Grid Anchor Resolution (`resolve_rule_grid_anchor_utc`):**
   Determines the canonical wall-clock anchor in the schedule's persisted IANA timezone (`schedule.timezone`):
   - If `rule.last_completed_at` is present → use `rule.last_completed_at` (preserves post-completion rolling cadence established in Phase 3).
   - Else if `schedule.first_due_mode == "INTERVAL_AFTER_EFFECTIVE"` → use `schedule.effective_start_date` at `00:00` local wall-clock time in `schedule.timezone` (e.g., Jan 31 → Feb 28 → Mar 31, preserving the 31st day-of-month anchor).
   - Else if `rule.first_due_at` is present → use `rule.first_due_at`.
   - Else → fall back to `rule_due_at`.
2. **Next Scheduled Boundary Calculation (`compute_next_due_after_skip`):**
   - Computes the exact earliest scheduled boundary strictly greater than `skipped_at_utc` on the cadence grid `(anchor, interval_value, interval_unit, timezone_name)`:
     - **Case 1 (Occurrence skipped early / before its own due timestamp, or current `rule_due_at > skipped_at`):**
       Since the planner explicitly skipped the occurrence at `rule_due_at`, advances by 1 scheduled step beyond `rule_due_at` on the grid (i.e., `max(rule_due_at, skipped_at)` is strictly surpassed).
     - **Case 2 (Occurrence skipped on or after `rule_due_at`, possibly after multiple overdue cycles):**
       Uses O(1) calendar-step arithmetic (`_add_calendar_steps_unbounded` + `compute_missed_cycles`) to locate the exact step `k >= 1` such that `grid(k) > skipped_at_utc` and `grid(k - 1) <= skipped_at_utc`.
   - **Never** computes `skipped_at + interval` (Option B is explicitly absent).
   - **Future boundary preservation:** If a rule was due on Dec 10 and skipped at Dec 10 00:00:01 UTC (weekly interval anchored Dec 3), the next scheduled boundary is Dec 17 00:00:00 UTC — NOT pushed to Dec 24.
   - **Non-included rules:** Only rules present in `occurrence.checkpoint_rules` (`is_open = TRUE`) are updated. Other checkpoint rules on the same asset schedule and other asset schedules in the same batch remain untouched.
   - **`last_completed_at` invariance:** `rule.last_completed_at` is never modified by Skip.

---

## 6. Timezone, DST, Month-End, and Leap-Year Handling

All recurrence math runs through `ZoneInfo(schedule.timezone)` using the schedule's persisted IANA timezone snapshot:

- **Month-End 29 / 30 / 31 Anchoring:** Monthly rules anchored on `2026-01-31` produce `2026-02-28`, `2026-03-31`, `2026-04-30`, `2026-05-31` without permanently drifting to the 28th after February (verified in `test_option_a_month_end_29_30_31_and_leap_year_feb_29_anchoring`).
- **Leap-Year Feb 29 Anchoring:** Yearly rules anchored on `2024-02-29` produce `2025-02-28`, `2026-02-28`, `2027-02-28`, and return to `2028-02-29` on the next leap year (verified in `test_option_a_month_end_29_30_31_and_leap_year_feb_29_anchoring`).
- **DST Spring-Forward & Fall-Back (`America/New_York`):**
  - Local wall-clock time is preserved across spring-forward (`EST → EDT`) and fall-back (`EDT → EST`), with nonexistent gap times resolved deterministically via `_localize_wall_clock` and ambiguous fold times anchored to `fold=0` (verified in `test_option_a_dst_spring_forward_fall_back_and_future_boundary_preservation`).
- **Non-UTC Plant Timezones (`Asia/Kolkata`, `UTC`):** Multi-asset integration test verifies distinct schedules with `UTC` and `Asia/Kolkata` advance independently on their respective local midnight grids (`test_skip_multi_asset_distinct_frequencies_assigned_only_allow_and_late_d9`).

---

## 7. D9 Missed-Cycle Accounting Behavior

Implemented inside `PmReconciliationService.skip_occurrence(...)`:

- **Prior D9 History Preserved:** Existing `pm.schedule_skipped_cycles` rows (e.g., `WORKER_DOWNTIME` or `SCHEDULE_PAUSED` recorded when the evaluator originally ran) are never rewritten, deleted, or double-counted.
- **Exact Non-Double-Counting Boundary:** For each included rule, the service computes:
  - `already_counted_up_to = max(rule_due_at, rule.last_missed_at)` (or `rule_due_at` when `last_missed_at` is `NULL`).
  - If additional intermediate scheduled boundaries elapsed strictly after `already_counted_up_to` and at or before `skipped_at` (for example, the occurrence sat open for several more days before the planner clicked Skip), those intermediate cycles are recorded cleanly as `reason = 'OPEN_OCCURRENCE_ACTIVE'`.
  - The skipped occurrence cycle itself is always recorded once as `reason = 'PLANNER_SKIPPED'` with `skipped_cycle_count = 1`, `first_missed_due_at = rule_due_at`, `last_missed_due_at = rule_due_at`, and `rule.missed_cycles_count` incremented by `1 + additional_missed_cycles`.
- **Verified by Integration Tests:**
  - `test_skip_preserves_d9_missed_cycles_without_double_counting_and_multi_rule_grid`: 8 `WORKER_DOWNTIME` cycles (Dec 3..10) + 1 `PLANNER_SKIPPED` cycle (Dec 2) = `9` total (`0` double-counting); weekly sibling records `1` `PLANNER_SKIPPED`; untouched 30-day rule stays at `0`.
  - `test_skip_multi_asset_distinct_frequencies_assigned_only_allow_and_late_d9`: Occurrence evaluated on Dec 10 and skipped 4 days later on Dec 14 records exact late intermediate `OPEN_OCCURRENCE_ACTIVE` cycles (Dec 11..14 = 4) + 1 `PLANNER_SKIPPED` with zero overlap against prior Dec 3..10 `WORKER_DOWNTIME`.

---

## 8. Transaction and Lock-Order Behavior

- **Deadlock-Safe Lock Ordering:** Follows the established Phase 3/4 schedule-first lock hierarchy:
  1. Look up `pm_schedule_id` for the target occurrence (read-only).
  2. Outside any DB write lock: verify Core authorization (`POST /internal/pm/authorize`, `pm.occurrences.skip`) and, if the occurrence is `CANCELLED` with a `work_order_id`, call Core's canonical internal lookup (`POST /internal/work-orders/pm-lookup` with `X-Internal-Service-Key` and `{organization_id, pm_occurrence_id}`) to confirm fail-closed that `found is True`, `work_order_id == occ.work_order_id`, and `status == "CANCELLED"`.
  3. Inside a single database transaction: lock `pm.pm_schedules` (`SELECT ... FOR UPDATE`), then lock `pm.schedule_occurrences` (`SELECT ... FOR UPDATE`), then lock included `pm.schedule_checkpoint_rules` (`SELECT ... FOR UPDATE`).
- **Concurrency Safety:** Four concurrent `POST /skip` requests against the same `DUE` occurrence serialize on the schedule row lock — **exactly 1 returns `200 OK`** and **3 return `409 Conflict`** (`CONFLICT`), producing exactly 1 `PLANNER_SKIPPED` row (`test_skip_concurrency_atomic_rollback_and_rbac_idor_enforcement`).
- **Atomic Rollback:** Injecting a simulated database failure during `ScheduleSkippedCycle` insertion rolls back the entire transaction cleanly — the occurrence stays `DUE` / `is_open = TRUE`, memberships stay `is_open = TRUE`, `next_due_at` stays unchanged, and `0` `PLANNER_SKIPPED` rows persist (`test_skip_concurrency_atomic_rollback_and_rbac_idor_enforcement`).
- **Pending Outbox Supersession:** Any unsent `PENDING` outbox event for the skipped occurrence (`pm.occurrence.created.v1` or `pm.work_order.create.requested.v1`) is marked `SUPERSEDED` inside the same transaction so the outbox publisher never dispatches a Work Order creation command for an already-skipped occurrence.

---

## 9. Authorization, Visibility, and IDOR Coverage

- **Permission Enforcement:** `POST /api/v1/pm/occurrences/{occurrence_id}/skip` authorizes via Core `POST /internal/pm/authorize` (`X-Internal-Service-Key` + `X-User-Authorization`) with `required_permission = "pm.occurrences.skip"`.
  - Missing permission → `403 Forbidden`.
  - Unauthenticated → `401 Unauthorized`.
- **Visibility-Scope Isolation (No Privilege Escalation):** Confirmed in `main-backend/app/modules/checklists/internal_pm_router.py` (and tested by `test_phase4_pm_action_permissions_do_not_expand_visibility_scope` in Core + `test_skip_concurrency_atomic_rollback_and_rbac_idor_enforcement` and `test_skip_multi_asset_distinct_frequencies_assigned_only_allow_and_late_d9` in PM):
  - `pm.occurrences.skip` is an action permission and never elevates `ASSIGNED_ONLY` or `LOCATION_SCOPED` callers to `ORG_SCOPED`.
- **IDOR Protection:**
  - Cross-organization occurrence ID → `404 Not Found`.
  - Out-of-location occurrence ID for `LOCATION_SCOPED` caller → `404 Not Found`.
  - Unassigned occurrence ID for `ASSIGNED_ONLY` caller → `404 Not Found`.
  - Assigned occurrence ID for `ASSIGNED_ONLY` caller possessing `pm.occurrences.skip` → `200 OK`.

---

## 10. Migration Impact

**No new database migrations were required for Phase 4 Closeout.**

All required schema structures, constraints, and permission seeds were already cleanly introduced in accepted Phase 4 migrations:
- `pm-scheduler` migration `0005` (`head`) already permits:
  - `pm.schedule_occurrences.status = 'SKIPPED'`
  - `pm.schedule_skipped_cycles.reason = 'PLANNER_SKIPPED'` and `'OPEN_OCCURRENCE_ACTIVE'`
  - `pm.outbox_events.status = 'SUPERSEDED'`
- `main-backend` migration `0034` (`head`) already seeds `pm.occurrences.skip` (granted to `ADMIN` and `MANAGER`, `assignable_to_custom_roles = TRUE`).
- No historical migrations were edited, renumbered, or regenerated.

---

## 11. Live RabbitMQ End-to-End Execution Steps and Actual Results

### Execution Environment & Safety Isolation
- **Broker:** Local RabbitMQ container `local-rabbitmq-1` (`rabbitmq:4.4.1-management-alpine`, `127.0.0.1:5672`).
- **Broker Isolation:** Created disposable vhost `cmms_test_e2e` with `cmms_app` permissions; vhost `/` and all 12 running Docker Compose containers (including `notification-service-consumer`) remained untouched and uninterrupted. Disposable vhost `cmms_test_e2e` was deleted immediately in a `finally:` block and verified gone via `rabbitmqctl list_vhosts` (only `/` present).
- **Database Isolation:** Executed strictly against `POSTGRES_DB=cmms_test` (with an explicit `SELECT current_database() == 'cmms_test'` abort guard). Protected DBs `generic_cmms` and `generic_cmms_v1` were never connected to or modified.
- **Real OS Worker Processes Started Against `cmms_test_e2e` + `cmms_test`:**
  1. `main-backend`: `app.workers.work_order_consumer` (`CoreWorkOrderCommandConsumer`) — bound to `core.work_order_commands` (`consumers=1`).
  2. `main-backend`: `app.workers.outbox_publisher` (`OutboxPublisherWorker`) — polling `core.outbox_events`.
  3. `pm-scheduler`: `app.workers.core_event_consumer` (`PmCoreEventConsumer`) — bound to `pm.core_events` (`consumers=1`).
  4. `pm-scheduler`: `PmDueEvaluatorWorker` + `PmOutboxPublisherWorker` + `PmRabbitMQPublisher` executed against `cmms_test` and `cmms_test_e2e`.

### Observed Lifecycle Steps & Actual Results
1. **Step 1 (DUE Occurrence Creation):** Seeded active organization, technician, location, asset, published checklist version (`CHK-E2E-1` 1-DAY due Dec 2, `CHK-E2E-2` 30-DAY future Dec 31), active batch, and active PM schedule in `cmms_test`. `PmDueEvaluatorWorker.process_cycle()` created `PMO-000053` (`EVALUATED=1`, `checkpoint_count=1`, `skipped_records=0`).
2. **Step 2 (PM Outbox Publication):** `PmOutboxPublisherWorker.process_cycle()` superseded the Phase 3 legacy `pm.occurrence.created.v1` row (`SUPERSEDED`) and published `pm.work_order.create.requested.v1` to `cmms.events` with broker publisher confirms (`PUBLISHED=1`).
3. **Step 3 (RabbitMQ → Core Command Consumer):** `CoreWorkOrderCommandConsumer` received the live AMQP message from `core.work_order_commands`, validated envelope + payload, recorded `core.inbox_events` (`PROCESSED`), created **1** standard Work Order `WO-000001` (`work_type=PM`, `priority=MEDIUM`, `source_type=PM_OCCURRENCE`, `status=ASSIGNED`) with `core.work_order_origins` linking directly to `PMO-000053`, and staged `work_order.pm_created.v1` in `core.outbox_events`.
4. **Step 4 (Core Outbox Publication):** `OutboxPublisherWorker` claimed `work_order.pm_created.v1`, published it to `cmms.events` with publisher confirms, and marked it `PUBLISHED`.
5. **Step 5 (RabbitMQ → PM Core Event Consumer):** `PmCoreEventConsumer` consumed `work_order.pm_created.v1` from `pm.core_events`, recorded `pm.inbox_events` (`PROCESSED`), committed the DB update before ACK, linked `work_order_id = cfd05193-4eff-4422-b8ab-f93ae6706cf6`, and transitioned `PMO-000053` to `GENERATED`.
6. **Step 6 (Non-Included Rule Isolation):** Only `CHK-E2E-1` appeared in `pm.occurrence_checkpoint_rules` (`is_open = true`); unrelated 30-day rule `CHK-E2E-2` remained untouched (`next_due_at = 2026-12-31T00:00:00Z`, `last_completed_at = null`).

---

## 12. Persisted Database Evidence for the Complete PM → Core → PM Lifecycle

All identifiers below are real verbatim values persisted in `cmms_test` during the live RabbitMQ run (credentials/passwords redacted):

| Lifecycle Artifact | Persisted Value (`cmms_test`) |
|---|---|
| Organization ID | `adf68d1c-34ba-4fdc-9e76-f8709d115187` |
| Asset ID | `7771e335-7462-413c-a57b-91d2b20242e5` |
| PM Assignment Batch ID | `35576b51-513d-4701-8c11-6909392939e9` |
| PM Schedule ID | `a6f9a1e3-eebe-4364-8eec-d10868037633` |
| Included Rule ID (`CHK-E2E-1`, 1 DAY) | `9b6ba87e-8dbc-4a6e-9254-78e0b3d9841e` |
| Unrelated Rule ID (`CHK-E2E-2`, 30 DAY) | `70b4976b-7730-4c6c-9b1b-551bb7d5eb3f` |
| PM Occurrence ID / Code | `8509cb81-0cac-4b29-bb99-5fae293b13ad` / `PMO-000053` |
| PM Occurrence Idempotency Key | `pm:a6f9a1e3-eebe-4364-8eec-d10868037633:occ:a6f9a1e3-eebe-4364-8eec-d10868037633:20261202T000000Z:5a70ac8061026d518f35699a` |
| Correlation ID | `pm-eval-SMPM96-44b3f118:1bfabab75355` |
| PM Legacy Outbox Event (`pm.occurrence.created.v1`) | `676e3925-9969-44e1-8f30-6eb79277c9c5` (`status = SUPERSEDED`) |
| PM Command Outbox Event (`pm.work_order.create.requested.v1`) | `a3777f1d-97d5-4666-a0af-0d1760bd5c63` (`status = PUBLISHED`) |
| Core Inbox Event (initial command) | `a3777f1d-97d5-4666-a0af-0d1760bd5c63` (`PROCESSED`, SHA-256 prefix `1bbdc162ddfa2a0f`) |
| Core Work Order ID / Number | `cfd05193-4eff-4422-b8ab-f93ae6706cf6` / `WO-000001` |
| Core Work Order Classification | `work_type = PM`, `priority = MEDIUM`, `source_type = PM_OCCURRENCE`, `status = ASSIGNED` |
| Core Work Order Origin (`pm_occurrence_id`) | `8509cb81-0cac-4b29-bb99-5fae293b13ad` (matches PM Occurrence ID) |
| Core Outbox Event (`work_order.pm_created.v1`) | `6976c78f-4d12-423c-bf6e-ff42689c3ce9` (`status = PUBLISHED`) |
| PM Inbox Event (initial confirmation) | `6976c78f-4d12-423c-bf6e-ff42689c3ce9` (`PROCESSED`, SHA-256 prefix `f793144fa78cbcd9`) |
| Final PM Occurrence Status & Linked `work_order_id` | `GENERATED` / `cfd05193-4eff-4422-b8ab-f93ae6706cf6` |
| Persisted Occurrence Checkpoint Membership | `80e4c3a6-133a-4c21-a601-0157af4806ce` (`rule_id = 9b6ba87e-8dbc-4a6e-9254-78e0b3d9841e`, `is_open = true`) |
| Total Core Work Orders Created | `1` |

---

## 13. Idempotency and Duplicate-Delivery Results

Executed live over RabbitMQ (`cmms_test_e2e`) immediately after happy-path convergence:

| Scenario | Message Delivered | Verified Result |
|---|---|---|
| Exact duplicate PM command (`event_id = a3777f1d-97d5-4666-a0af-0d1760bd5c63`, identical `occurred_at` & SHA-256) | `pm.work_order.create.requested.v1` | Harmless idempotent ACK; `0` extra Core inbox rows, `0` DLQ messages, still `1` Work Order. |
| Exact duplicate Core event (`event_id = 6976c78f-4d12-423c-bf6e-ff42689c3ce9`, identical `occurred_at` & SHA-256) | `work_order.pm_created.v1` | Harmless idempotent ACK; `0` extra PM inbox rows, `0` DLQ messages, occurrence remains `GENERATED`. |
| Crash-before-ACK recovery redelivery (new `event_id = 2a791f6b-18ba-4f1a-aabb-9bc115c76d2d`, same `pm_occurrence_id`) | `pm.work_order.create.requested.v1` | Core returned existing `WO-000001` (`total_core_work_orders = 1`), re-emitted `8c5d70a7-7e0c-4dce-97cf-f83dfeb1cbf9`, PM processed idempotently while staying `GENERATED`. |
| Core inbox SHA-256 mismatch (reused `event_id` + tampered `pm_occurrence_code`) + malformed JSON `{broken-json` | `pm.work_order.create.requested.v1` | Both rejected with `requeue=False` → `core.work_order_commands.dlq` depth = `2`, main queue depth = `0`, `total_core_work_orders = 1`. |
| PM inbox SHA-256 mismatch (reused `event_id` + tampered `work_order_number`) + malformed JSON `{broken-pm-json` | `work_order.pm_created.v1` | Both rejected with `requeue=False` → `pm.core_events.dlq` depth = `2`, main queue depth = `0`. |

---

## 14. Full Regression Commands and Results

All tests executed exclusively against `POSTGRES_DB=cmms_test`:

| Suite | Command | Result |
|---|---|---|
| Focused CoreDomainClient HTTP Transport + Skip API Tests | `$env:POSTGRES_DB="cmms_test"; Set-Location pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m pytest tests/unit/test_pm_phase4_core_lookup_client.py tests/api/test_pm_phase4_skip_and_closeout.py -v` | **15 passed in 6.82s** |
| Focused Core Internal Lookup Tests | `$env:POSTGRES_DB="cmms_test"; Set-Location main-backend; .\.venv\Scripts\python.exe -m pytest tests/api/test_work_orders_phase4.py -k "lookup" -v` | **2 passed, 4 deselected in 5.58s** |
| Full PM Scheduler Suite (Phases 2, 2.1, 3, 4, Closeout & Final Correction) | `$env:POSTGRES_DB="cmms_test"; Set-Location pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m pytest -v` | **50 passed in 17.25s** |
| Core Regression Suite (Phase 4 Work Orders, Phase 2 PM Internal/RBAC, Phase 1 Checklists, OpenAPI Security, Inventory Stages I1–I4) | `$env:POSTGRES_DB="cmms_test"; Set-Location main-backend; .\.venv\Scripts\python.exe -m pytest tests/api/test_work_orders_phase4.py tests/api/test_pm_internal_and_permissions_phase2.py tests/api/test_checklists_phase1_api.py tests/api/test_openapi_security.py tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -v` | **46 passed in 60.94s** |
| Live RabbitMQ PM → Core → PM E2E Script *(unchanged messaging path; preserved from closeout run)* | `main-backend\.venv\Scripts\python.exe <scratch>\run_live_rabbitmq_e2e.py` | **Exit 0 — All live broker, DB, idempotency, redelivery & DLQ assertions passed** |

---

## 15. Ruff, Mypy, Alembic, Metadata-Parity, and Compose Results

| Verification Check | Exact Result |
|---|---|
| `pm-scheduler` Ruff (`ruff check app tests`) | `All checks passed!` (0 errors, 0 warnings) |
| `pm-scheduler` Mypy (`mypy app`) | `Success: no issues found in 76 source files` |
| `main-backend` Ruff (`app/modules/work_orders tests/api/test_work_orders_phase4.py`) | `All checks passed!` (0 errors, 0 warnings) |
| `main-backend` Mypy (`app/modules/work_orders`) | `Success: no issues found in 17 source files` |
| Core Alembic (`heads` / `current` on `cmms_test`) | `0034 (head)` / `0034 (head)` (linear) |
| Core SQLAlchemy `compare_metadata` (`core` schema on `cmms_test`) | `0 []` (zero schema drift) |
| PM Alembic (`heads` / `current` on `cmms_test`) | `0005 (head)` / `0005 (head)` (linear) |
| PM SQLAlchemy `compare_metadata` (`pm` schema on `cmms_test`) | `0 []` (zero schema drift) |
| Docker Compose validation *(unchanged Compose files; verified in closeout run)* | Exit `0` (all 12 services valid) |
| Local Docker Compose `ps` & RabbitMQ vhosts | All PM & Core containers healthy/running; `rabbitmqctl list_vhosts` confirms only `/` remains |

---

## 16. Remaining Limitations or Blockers

- **Windows Direct CLI Worker Launch (Non-Docker Development Note):** On Windows hosts outside Docker, Psycopg 3 async requires `asyncio.WindowsSelectorEventLoopPolicy()` prior to `asyncio.run(...)`. Inside Linux Docker containers (the deployment runtime) the default `epoll` event loop works natively without adjustment. The live E2E harness explicitly set `WindowsSelectorEventLoopPolicy()` when launching the unmodified worker modules directly on Windows.
- **Pre-Existing Local `notification-service` Container Health:** As observed in `docker compose ps` prior to this closeout, `local-notification-service-1` reports `unhealthy` (pre-existing, outside Phase 4 scope; `notification-service` was intentionally not modified per closeout scope rules).
- **No Phase 4 Blockers Remain:** All Phase 4 functional, concurrency, security, migration, and live messaging requirements are verified and complete.

---

## 17. Phase 4 Acceptance Checklist

- [x] Option A Skip endpoint is implemented (`POST /api/v1/pm/occurrences/{occurrence_id}/skip`).
- [x] Skip recurrence remains anchored to the existing scheduled grid.
- [x] The next due boundary is strictly later than the Skip timestamp.
- [x] `last_completed_at` is unchanged.
- [x] `PLANNER_SKIPPED` history is recorded exactly once per included rule.
- [x] D9 missed-cycle accounting is preserved without double-counting.
- [x] Only the occurrence's included checkpoint rules are advanced.
- [x] Skip lifecycle and transaction behavior are tested (including atomic rollback).
- [x] Authorization and resource-scope tests pass (`401`, `403`, IDOR `404`, `ASSIGNED_ONLY` allow without scope expansion).
- [x] Duplicate/concurrent Skip behavior is safe (4-way concurrent race: 1× `200`, 3× `409`).
- [x] A genuine live RabbitMQ PM → Core → PM end-to-end cycle is demonstrated.
- [x] Core creates exactly one Work Order for the PM occurrence (`WO-000001`).
- [x] PM consumes the Core event and reaches the correct persisted final state (`GENERATED` with linked `work_order_id`).
- [x] Relevant Core (`46 passed`) and PM (`50 passed`) regression suites pass.
- [x] Ruff and Mypy checks pass (`0` errors across both services).
- [x] Alembic and metadata checks are clean (`0034`/`0005`, `0` metadata diffs).
- [x] Docker Compose configuration remains valid (12 services, exit `0`).
- [x] Protected databases (`generic_cmms`, `generic_cmms_v1`) remain untouched during closeout verification.
- [x] Existing uncommitted repository work remains preserved (no commits/resets/cleans/stashes).
- [x] Supplemental closeout report is complete.

---

## 18. Final Acceptance Correction Addendum (Core Internal Lookup Contract & Fail-Closed Skip Validation)

Following read-only review of the initial closeout report, the following bounded corrections were verified and completed without adding routes, altering service boundaries, or creating database migrations:

1. **Documentation-Only Discrepancy Confirmed & Fixed:**
   - The earlier report inaccurately wrote `GET /api/v1/internal/pm/work-orders/by-occurrence/{occurrence_id}` and `POST /api/v1/internal/pm/authorize`.
   - Verified via live Core FastAPI route inspection (`create_app()`) and `pm-scheduler/app/integrations/core_domain/client.py` that production code in both services already uses the canonical internal routes:
     - `POST /internal/work-orders/pm-lookup` (`main-backend/app/modules/work_orders/internal_router.py`, `include_in_schema=False`, authenticated by `Depends(verify_internal_service_key)` reading `X-Internal-Service-Key`, JSON body `{"organization_id", "pm_occurrence_id"}`).
     - `POST /internal/pm/authorize` (`main-backend/app/modules/checklists/internal_pm_router.py`, `include_in_schema=False`, authenticated by `Depends(verify_internal_service_key)` + `X-User-Authorization`).
   - All `/api/v1/internal/...` and `GET .../by-occurrence/...` typos have been eliminated from this report.
2. **Fail-Closed Cancelled Work Order Skip Validation (`occurrence_query_service.py`):**
   - Tightened `PmOccurrenceQueryService.skip_occurrence(...)` for `occ.status == CANCELLED` and `occ.work_order_id is not None` (executed outside DB write locks prior to schedule-first `FOR UPDATE` locking) so Skip is permitted **only** when `lookup.found is True`, `lookup.work_order_id == occ.work_order_id`, and `lookup.status == "CANCELLED"`.
   - `found=False`, mismatched `work_order_id`, and any non-`CANCELLED` status (`IN_PROGRESS`, `COMPLETED`, `OPEN`, etc.) are rejected with `409 Conflict`; Core availability/auth failures (`ServiceUnavailableError`) propagate `503` fail-closed.
3. **New Automated Test Evidence (`POSTGRES_DB=cmms_test`):**
   - **HTTP Transport Contract (`pm-scheduler/tests/unit/test_pm_phase4_core_lookup_client.py`):** 10 test cases via `httpx.MockTransport` asserting `POST /internal/work-orders/pm-lookup`, `X-Internal-Service-Key` header, absence of `X-User-Authorization`, exact JSON body, valid `found=True`/`found=False` parsing, fail-closed `401`/`403`/`404`/`500`/`502`/`503`/network errors, and rejection of malformed JSON / non-dict / schema-invalid payloads.
   - **Real Core Endpoint (`main-backend/tests/api/test_work_orders_phase4.py::test_internal_pm_lookup_cancelled_cross_org_missing_and_auth`):** Verified against the real Core FastAPI app + `cmms_test` for `CANCELLED` Work Order lookup (`found=True`, exact `work_order_id`, `status="CANCELLED"`), cross-organization query (`found=False`, zero leakage), missing occurrence linkage (`found=False`), and missing/invalid `X-Internal-Service-Key` (`401`).
   - **PM Skip Fail-Closed Negative Cases (`pm-scheduler/tests/api/test_pm_phase4_skip_and_closeout.py::test_skip_cancelled_occurrence_fail_closed_core_lookup_validation`):** Verified `found=False` (`409`), mismatched `work_order_id` (`409`), `IN_PROGRESS` (`409`), `COMPLETED` (`409`), `OPEN` (`409`), and `ServiceUnavailableError` (`503`), proving after every rejection that `occ.status` stays `CANCELLED`, `OccurrenceCheckpointRule.is_open` stays `True`, `next_due_at` and `last_completed_at` stay unchanged, `0` `PLANNER_SKIPPED` records are written, and pending outbox rows remain `PENDING`—followed by `200 OK` only when Core confirms `found=True` + exact `work_order_id` + `status="CANCELLED"`.
4. **Migration & Repository Safety:** No new migrations required (Core `0034 (head)` / PM `0005 (head)`, `0` SQLAlchemy metadata diffs). All existing Phase 1–4 uncommitted work and Git history preserved (`1218cedfce6600fa5d888f91a7520b0fa4167a8e`, zero commits/resets/stashes).

---

## 19. Explicit Stop Point

**Phase 4 Closeout and Final Acceptance Correction are complete. Phase 5 (Checklist Execution backend and Technician Web frontend) has NOT been started, and no Phase 5 code, migrations, APIs, or frontend files have been created or modified. Stopping here for explicit owner review and acceptance.**

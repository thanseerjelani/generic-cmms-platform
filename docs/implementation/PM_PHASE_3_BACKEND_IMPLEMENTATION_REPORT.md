# MaintOps — PM Phase 3 Backend Implementation Report

**Project:** MaintOps — Generic CMMS Platform  
**Phase:** Phase 3 — Durable Time Based Evaluator and PM Occurrences (Backend Only)  
**Primary Service:** `pm-scheduler` (`pm` schema)  
**Secondary Service:** `main-backend` (`core` schema — minimal additive RBAC & internal location bridge only)  
**Infrastructure:** `deployments/docker-compose/local/docker-compose.yml` (`pm-scheduler-evaluator` worker service)  
**Date:** 2026-12-09  
**Status:** Complete & Verified — Stopped Prior to Phase 4 for Architectural Review

---

## 1. Phase and Scope Completed

Phase 3 delivers the complete backend foundation for durable Time Based Preventive Maintenance scheduling, occurrence generation, D9 pause/resume catch-up, persisted-only Calendar/Agenda queries, and transactional PM outbox staging, fully satisfying approved decision gates `DG-1` through `DG-7`:

- Deterministic, zero-I/O Time Based recurrence calculator (`DAY`, `WEEK`, `MONTH`, `YEAR`; local `00:00:00` anchor; `IMMEDIATE` exact UTC activation; leap-day/month-end clamping; DST spring-forward/fall-back rules; O(1) bounded missed-cycle calculation).
- Persisted `first_due_mode` (`INTERVAL_AFTER_EFFECTIVE` / `IMMEDIATE`), `location_id_snapshot`, and recurrence baseline fields (`first_due_at`, `next_due_at`, `last_completed_at`, `last_occurrence_at`, `next_evaluation_due_at`).
- Durable `pm.schedule_occurrences`, immutable `pm.occurrence_checkpoint_rules` (with partial unique open-occurrence guard), `pm.schedule_skipped_cycles`, and `pm.outbox_events` (`pm.occurrence.created.v1` using MaintOps `EventEnvelope`).
- Standalone durable background worker (`python -m app.workers.due_evaluator`) deployed as `pm-scheduler-evaluator` with `SELECT ... FOR UPDATE SKIP LOCKED` multi-worker concurrency protection and per-schedule `SAVEPOINT` fault isolation.
- Batch-level `POST /api/v1/pm/assignments/{batch_id}/resume` protected by `pm.assignments.resume` with approved D9 single-overdue catch-up.
- Core-authorized `GET /api/v1/pm/calendar`, `GET /api/v1/pm/occurrences`, `GET /api/v1/pm/occurrences/{occurrence_id}`, and `GET /api/v1/pm/diagnostics/evaluator`, plus Core `POST /internal/pm/resolve-asset-locations` for subtree filtering and legacy null `location_id_snapshot` backfill.
- Additive ADR recording `DG-1`–`DG-7`: `docs/architecture/preventive-maintenance/ADR_001_PHASE_3_RECURRENCE_AND_OCCURRENCE_DECISIONS.md`.

Frontend and Phase 4 Work Order/RabbitMQ integration remain strictly excluded and untouched.

---

## 2. Starting Branch, Commit and Working-Tree State

- **Active Git Branch:** `feature/checklist-pm`
- **HEAD Commit:** `1218ced`
- **Pre-existing Uncommitted Work Preserved:** All previously accepted Phase 1, Phase 1 Closeout, Phase 2, Phase 2 Closeout, and Phase 2.1 uncommitted modifications/untracked files were preserved intact without reset, clean, revert, or overwrite.
- **Starting Migration Heads (Pre-Phase 3):** Core `0032`, PM Scheduler `0003`.
- **Protected Databases:** All Phase 3 migrations and tests ran exclusively against isolated `cmms_test`. Neither `generic_cmms` nor `generic_cmms_v1` was written to or migrated during Phase 3.

---

## 3. Created / Modified / Deleted File Inventory (Phase 3 Only)

### Created Files (15)

1. `main-backend/migrations/versions/0033_pm_occurrence_and_resume_permissions.py`
2. `pm-scheduler/migrations/versions/0004_pm_recurrence_occurrences_and_outbox.py`
3. `pm-scheduler/app/modules/preventive_maintenance/domain/__init__.py`
4. `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py`
5. `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py`
6. `pm-scheduler/app/modules/preventive_maintenance/schemas/occurrence.py`
7. `pm-scheduler/app/modules/preventive_maintenance/repositories/occurrence_repository.py`
8. `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py`
9. `pm-scheduler/app/modules/preventive_maintenance/services/occurrence_query_service.py`
10. `pm-scheduler/app/workers/__init__.py`
11. `pm-scheduler/app/workers/due_evaluator.py`
12. `pm-scheduler/tests/unit/test_pm_phase3_recurrence_calculator.py`
13. `pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py`
14. `docs/architecture/preventive-maintenance/ADR_001_PHASE_3_RECURRENCE_AND_OCCURRENCE_DECISIONS.md`
15. `docs/implementation/PM_PHASE_3_BACKEND_IMPLEMENTATION_REPORT.md`

### Modified Files (19)

1. `deployments/docker-compose/local/docker-compose.yml`
2. `main-backend/app/modules/checklists/internal_pm_router.py`
3. `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py`
4. `pm-scheduler/app/core/config.py`
5. `pm-scheduler/app/integrations/core_domain/client.py`
6. `pm-scheduler/app/modules/preventive_maintenance/code_generator.py`
7. `pm-scheduler/app/modules/preventive_maintenance/dependencies.py`
8. `pm-scheduler/app/modules/preventive_maintenance/enums.py`
9. `pm-scheduler/app/modules/preventive_maintenance/exceptions.py`
10. `pm-scheduler/app/modules/preventive_maintenance/models/__init__.py`
11. `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py`
12. `pm-scheduler/app/modules/preventive_maintenance/repositories/__init__.py`
13. `pm-scheduler/app/modules/preventive_maintenance/router.py`
14. `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py`
15. `pm-scheduler/app/modules/preventive_maintenance/services/__init__.py`
16. `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`
17. `pm-scheduler/tests/conftest.py`
18. `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py`
19. `pm-scheduler/tests/api/test_pm_phase2_integration.py`

### Deleted Files (0)

None.

### Historical Migrations & Pre-Existing Modified Files Note

- Historical migrations `0001`–`0032` (Core) and `0001`–`0003` (PM Scheduler) remain completely unmodified.
- `infrastructure/nginx/conf.d/default.conf` shows `M` in repository-wide `git status -s` solely from accepted Phase 2 work and was **not** touched during Phase 3.

---

## 4. PM Migration `0004` and Core Migration `0033` Results

### Core Migration `0033_pm_occurrence_and_resume_permissions.py` (`down_revision = "0032"`)

- Seeds three additive `pm` module permissions in `core.permissions` (`assignable_to_custom_roles = TRUE`):
  - `pm.occurrences.view`
  - `pm.occurrences.view_scoped`
  - `pm.assignments.resume`
- Seeds explicit built-in role grants in `core.role_permissions`:
  - `ADMIN`: all 3 (total PM grants = 11)
  - `MANAGER`: all 3 (total PM grants = 11)
  - `SUPERVISOR`: `pm.occurrences.view`, `pm.occurrences.view_scoped` (total PM grants = 6)
  - `TECHNICIAN`: `pm.occurrences.view` (total PM grants = 3)
- Preserves all legacy `pm.schedules.*` permissions and prior migrations unchanged.
- `downgrade()` cleanly removes only the three Phase 3 permission rows and their role grants.

### PM Migration `0004_pm_recurrence_occurrences_and_outbox.py` (`down_revision = "0003"`)

- Creates sequence `pm.occurrence_code_seq` for backend-generated `PMO-000001` codes.
- Adds additive columns, constraints, and indexes to existing Phase 2/2.1 tables:
  - `pm.assignment_batches`: `first_due_mode VARCHAR(32) NOT NULL DEFAULT 'INTERVAL_AFTER_EFFECTIVE'` + CHECK constraint.
  - `pm.pm_schedules`: `first_due_mode`, `location_id_snapshot UUID NULL`, `next_evaluation_due_at TIMESTAMPTZ NULL`, `last_evaluated_at TIMESTAMPTZ NULL`, `last_completed_at TIMESTAMPTZ NULL`, `paused_at TIMESTAMPTZ NULL`, `resumed_at TIMESTAMPTZ NULL` + CHECK constraint + `ix_pm_schedules_due_scan` partial index `(next_evaluation_due_at) WHERE status = 'ACTIVE' AND next_evaluation_due_at IS NOT NULL` + `ix_pm_schedules_org_location`.
  - `pm.schedule_checkpoint_rules`: `first_due_at TIMESTAMPTZ NULL`, `next_due_at TIMESTAMPTZ NULL`, `last_completed_at TIMESTAMPTZ NULL`, `last_occurrence_at TIMESTAMPTZ NULL` + `ix_schedule_cp_rules_due_scan`.
- Safely backfills pre-existing `ACTIVE` schedules using the exact `DG-1`/`DG-2`/`DG-3` recurrence calculator, while leaving `DRAFT` schedules with `NULL` due timestamps and fabricating zero occurrences or outbox rows.
- Creates four new `pm`-schema tables with zero cross-service FKs:
  - `pm.schedule_occurrences`
  - `pm.occurrence_checkpoint_rules` (including partial unique index `uq_occ_cp_rules_single_open_per_rule` on `(schedule_checkpoint_rule_id) WHERE is_open = TRUE` and `ondelete="RESTRICT"`)
  - `pm.schedule_skipped_cycles`
  - `pm.outbox_events`
- `downgrade()` removes only Phase 3 tables, columns, indexes, constraints, and `pm.occurrence_code_seq` without touching Phase 2/2.1 data.

---

## 5. Current Alembic Heads

Verified on isolated `cmms_test` database:

- **`main-backend` (`public.alembic_version`):** `0033 (head)` (linear, single head)
- **`pm-scheduler` (`public.alembic_version_pm`):** `0004 (head)` (linear, single head)

---

## 6. Recurrence Calculator Implementation Details

Implemented as a pure, zero-I/O domain module at `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py`:

- `validate_iana_timezone(tz_name)`: validates strict IANA timezone keys via `zoneinfo.ZoneInfo` (backed by `tzdata` on Windows/Linux).
- `add_time_based_interval(base_utc, interval_value, interval_unit, tz_name)`:
  - Validates `interval_value` in `[1, 9999]` and `interval_unit` in `{DAY, WEEK, MONTH, YEAR}` (strictly `TIME_BASED` only).
  - Converts `base_utc` into the schedule's persisted local timezone, applies exact local calendar arithmetic with month-end/leap-day clamping (`DG-2`), resolves DST spring-forward nonexistent wall times by shifting forward by the exact DST gap and fall-back ambiguous wall times via `fold=0` (`DG-3`), and converts back to UTC.
- `compute_first_due_at(effective_start_date, activated_at_utc, first_due_mode, interval_value, interval_unit, tz_name)`: implements `DG-1`.
- `compute_next_due_from_completion(qualifying_completion_at_utc, interval_value, interval_unit, tz_name)`: rolling completion-based recurrence (`next_due_at = qualifying_completion_at + interval`).
- `compute_missed_cycles(initial_due_utc, as_of_utc, interval_value, interval_unit, tz_name)`: O(1) direct arithmetic lower-bound jump + bounded small local adjustment (zero O(N) per-day loops over multi-year outages), returning `(missed_count, first_missed_due_at, last_missed_due_at, effective_current_due_at)`.

---

## 7. First-Due and Timezone Behaviour

- `AssignmentBatchCreateRequest`, `AssignmentBatchUpdateRequest`, `AssignmentBatchResponse`, and `PmScheduleResponse` expose `first_due_mode` (default `INTERVAL_AFTER_EFFECTIVE`).
- On `activate_assignment_batch(...)`:
  - `INTERVAL_AFTER_EFFECTIVE`: anchors `effective_start_date` at local `00:00:00` in `schedule.timezone` + rule interval -> UTC.
  - `IMMEDIATE`: sets `first_due_at = activated_at` and `next_due_at = activated_at` (exact UTC activation instant); does **not** create an occurrence synchronously in the HTTP request so the background evaluator remains the single durable occurrence generator.
- `pm_schedules.timezone` and `pm_schedules.timezone_source` remain frozen snapshots from activation; subsequent Core location/organization timezone changes never mutate active schedule evaluation.

---

## 8. Occurrence and Membership Schema

Defined in `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py`:

| Table | Key Columns & Constraints |
|---|---|
| `pm.schedule_occurrences` | `id`, `occurrence_code` (`PMO-000001`, unique), `organization_id`, `assignment_batch_id`, `schedule_id` (`FK pm.pm_schedules.id`), `asset_id`, `checklist_template_version_id`, `assignee_type`, `assigned_user_id`, `assigned_team_id`, `due_at` (`MIN(rule_due_at)`), `evaluated_at`, `status` (`CREATED` / `WORK_ORDER_REQUESTED` / `WORK_ORDER_CREATED` / `COMPLETED` / `CANCELLED` / `FAILED`), `trigger_reason` (`SCHEDULED_DUE` / `IMMEDIATE_ACTIVATION` / `RESUME_CATCHUP` / `DOWNTIME_CATCHUP`), `work_order_id NULL`, `completed_at NULL`, `idempotency_key` (unique). |
| `pm.occurrence_checkpoint_rules` | `id`, `occurrence_id` (`FK pm.schedule_occurrences.id CASCADE`), `schedule_checkpoint_rule_id` (`FK pm.schedule_checkpoint_rules.id RESTRICT`), `is_open BOOLEAN NOT NULL DEFAULT TRUE`, `rule_due_at TIMESTAMPTZ`, immutable snapshots of checkpoint wording/code/group/response type/`is_required_snapshot`/Photo-Video-Document evidence policies/frequency/order. Partial unique index `uq_occ_cp_rules_single_open_per_rule` (`WHERE is_open = TRUE`) guarantees at most one open occurrence per checkpoint rule even under concurrent writers. |
| `pm.schedule_skipped_cycles` | `id`, `organization_id`, `assignment_batch_id`, `schedule_id`, `schedule_checkpoint_rule_id`, `reason` (`PAUSED_RECOVERY` / `DOWNTIME_CATCHUP`), `first_missed_due_at`, `last_missed_due_at`, `skipped_count >= 1`, `evaluated_at`, `catchup_occurrence_id NULL`. |
| `pm.outbox_events` | `id`, `event_id` (unique), `event_type`, `schema_version`, `organization_id`, `aggregate_type`, `aggregate_id`, `correlation_id`, `payload JSONB`, `status` (`PENDING` / `PUBLISHED` / `FAILED`), `retry_count`, `available_at`, `published_at NULL`, `last_error NULL`. |

---

## 9. Evaluation Grouping and Locking Implementation

Implemented in `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py` and `repositories/occurrence_repository.py`:

- **Multi-Worker Claiming:** `claim_due_schedules(now_utc, limit)` executes `SELECT ... FROM pm.pm_schedules WHERE status = 'ACTIVE' AND next_evaluation_due_at IS NOT NULL AND next_evaluation_due_at <= :now ORDER BY next_evaluation_due_at ASC, id ASC FOR UPDATE SKIP LOCKED LIMIT :limit`.
- **Per-Schedule Fault Isolation:** `evaluate_due_batch(...)` wraps each schedule inside `async with session.begin_nested():` (`SAVEPOINT`) so a failure on one schedule never rolls back other schedules in the batch.
- **Grouping & Guard (`DG-4` / `D9`):** Selects active rules with `next_due_at <= evaluated_at` that do **not** have an existing open `OccurrenceCheckpointRule` (`is_open = TRUE`). Groups all eligible due rules on that asset schedule into one `ScheduleOccurrence` with `due_at = MIN(rule.next_due_at)` and exact per-rule `rule_due_at`.
- **Single-Transaction Atomicity:** Occurrence creation, immutable checkpoint memberships, optional `ScheduleSkippedCycle` audit records, schedule `last_evaluated_at` / `next_evaluation_due_at` update, and `pm.outbox_events` staging commit together in one PostgreSQL transaction.
- **Internal Rolling Completion Domain Op:** `advance_rules_for_occurrence_completion(...)` advances `next_due_at = qualifying_completion_at + interval` strictly for the checkpoint rules belonging to the completed occurrence, closes only their `is_open` flags, and recalculates `pm_schedules.next_evaluation_due_at`. Not exposed over HTTP in Phase 3.

---

## 10. Worker Deployment Configuration

- **Worker Entrypoint:** `pm-scheduler/app/workers/due_evaluator.py` (`PmDueEvaluatorWorker`, runnable via `python -m app.workers.due_evaluator`).
- **Configuration (`pm-scheduler/app/core/config.py`):**
  - `PM_EVALUATOR_ENABLED` (default `true`)
  - `PM_EVALUATOR_POLL_INTERVAL_SECONDS` (default `30`, range `1–3600`)
  - `PM_EVALUATOR_BATCH_SIZE` (default `50`, range `1–500`)
- **Lifecycle:** Independently runnable outside the FastAPI process; handles `SIGINT`/`SIGTERM` gracefully; recovers seamlessly after stop/restart because all due state resides durably in PostgreSQL.
- **Docker Compose (`deployments/docker-compose/local/docker-compose.yml`):** Added `pm-scheduler-evaluator` service sharing the `pm-scheduler` image with `command: ["python", "-m", "app.workers.due_evaluator"]`, attached exclusively to the `default` network (NOT `cmms_messaging`, honoring `DG-6`). Validated via `docker compose config --services`.

---

## 11. Pause / Resume and Catch-Up Implementation

- **Endpoint:** `POST /api/v1/pm/assignments/{batch_id}/resume` (batch-level only; no schedule-level `/pause` or `/resume`, per `DG-5`).
- **Permission:** Enforced via Core `POST /internal/pm/authorize` requiring `pm.assignments.resume` (`ADMIN`, `MANAGER`, or custom role with explicit grant; `SUPERVISOR`/`TECHNICIAN` receive `403`).
- **Locking & Idempotency:** Locks the `AssignmentBatch` `FOR UPDATE` and all child `PmSchedule` rows ordered deterministically by `PmSchedule.id ASC FOR UPDATE`. Already-active batches return idempotently without duplicate catch-up occurrences.
- **D9 Catch-Up:** Transitions paused child schedules back to `ACTIVE`, records `resumed_at`, and invokes `evaluate_schedule_locked(..., trigger_reason=RESUME_CATCHUP, skip_reason=PAUSED_RECOVERY)` so overdue rules generate at most **one** catch-up occurrence per asset and record any skipped intermediate cycles in `pm.schedule_skipped_cycles`.

---

## 12. Outbox Staging Implementation

- On occurrence creation, `evaluation_service.py` stages one `pm.outbox_events` row (`event_type = "pm.occurrence.created.v1"`, `schema_version = "1.0"`, `status = "PENDING"`) inside the same PostgreSQL transaction as the occurrence and its memberships.
- Envelope conforms to MaintOps `EventEnvelope`:
  - `event_id`, `event_type`, `schema_version`, `occurred_at`, `producer = "pm-scheduler"`, `correlation_id`, `organization_id`, `aggregate_type = "pm_occurrence"`, `aggregate_id`, and rich `payload` (`occurrence_id`, `occurrence_code`, `assignment_batch_id`, `schedule_id`, `asset_id`, `checklist_template_version_id`, `assignee_type`, `assigned_user_id`, `assigned_team_id`, `due_at`, `evaluated_at`, `trigger_reason`, `checkpoint_count`, `checkpoints[]` including `is_required_snapshot` and Photo/Video/Document evidence policies).
- No RabbitMQ broker publishing, `aio-pika` calls, `pm.inbox_events`, or `pm.work_order.create.requested.v1` events exist in Phase 3.

---

## 13. Calendar / Agenda API and RBAC Evidence

### New Phase 3 API Endpoints (`pm-scheduler`)

1. `POST /api/v1/pm/assignments/{batch_id}/resume` — requires `pm.assignments.resume`.
2. `GET /api/v1/pm/calendar` — requires `pm.occurrences.view`; requires `start_date` and `end_date` (max 366-day span); supports filters `asset_id`, `location_id`, `assignment_batch_id`, `schedule_id`, `assignee_type`, `assigned_user_id`, `assigned_team_id`, `status`, `due_state`, `page`, `page_size`; returns persisted `OCCURRENCE` and non-overlapping `SCHEDULED_RULE_DUE` items only (`DG-7`).
3. `GET /api/v1/pm/occurrences` — requires `pm.occurrences.view`; paginated filtered occurrence listing.
4. `GET /api/v1/pm/occurrences/{occurrence_id}` — requires `pm.occurrences.view`; returns full occurrence detail with immutable checkpoint memberships and skipped-cycle summary; returns `404` on cross-organization or out-of-scope access (IDOR-safe).
5. `GET /api/v1/pm/diagnostics/evaluator` — requires `pm.assignments.view_scoped` or management permission; returns organization-scoped active/paused/due schedule counts, open occurrence count, pending outbox count, and skipped-cycle count.

### Core RBAC & Visibility Derivation (`main-backend/app/modules/checklists/internal_pm_router.py`)

- `_derive_pm_visibility_scope(...)` grants `SCOPED_ALL` when the caller has explicit `pm.assignments.view_scoped`, `pm.schedules.view_scoped`, `pm.occurrences.view_scoped`, or PM management permissions (`pm.assignments.create/update/activate/pause/resume/archive`), and `ASSIGNED_ONLY` otherwise.
- Verified matrix in integration tests:
  - `ADMIN` / `MANAGER`: `SCOPED_ALL` across organization; permitted to resume batches.
  - `SUPERVISOR`: `SCOPED_ALL` constrained to Core-resolved `scoped_location_ids`; denied `403` on batch resume.
  - `TECHNICIAN`: `ASSIGNED_ONLY` (sees only directly assigned or active-team-assigned occurrences/calendar items); denied `403` on batch resume and `404` on unassigned occurrence details.
  - Custom Role: strictly permission-driven (no hardcoded role-name checks).

---

## 14. Legacy Schedule / Location Snapshot Handling

- `pm.pm_schedules.location_id_snapshot` is populated automatically for all new assignments from Core's validated asset metadata.
- For pre-Phase-3 schedules where `location_id_snapshot IS NULL`:
  - Core exposes `POST /internal/pm/resolve-asset-locations` (service-token + caller JWT authenticated), returning organization-scoped asset-to-location mappings and recursive `core.locations` subtree IDs for `filter_location_id` (intersected with caller's `scoped_location_ids`).
  - `OccurrenceQueryService._ensure_legacy_location_snapshots(...)` lazily calls Core, persists non-null `location_id_snapshot` values to `pm.pm_schedules`, and applies location/scope filters accurately without blocking or corrupting legacy rows.
  - Verified end-to-end by `test_pause_resume_d9_catchup_calendar_rbac_and_legacy_location_backfill`.

---

## 15. Exact Commands and Test Pass / Fail / Skip Counts

All commands executed freshly against isolated `POSTGRES_DB=cmms_test` on 2026-12-09:

| Suite | Exact Command | Passed | Failed | Skipped | Duration |
|---|---|---:|---:|---:|---:|
| PM Scheduler Full Suite (Phase 2 + 2.1 + 3 Unit & Integration) | `cd pm-scheduler; $env:POSTGRES_DB="cmms_test"; ..\main-backend\.venv\Scripts\python.exe -m pytest tests -v` | **23** | **0** | **0** | 6.54s |
| Core PM Internal, Permissions (`0031`–`0033`) & Checklists Phase 1 | `cd main-backend; $env:POSTGRES_DB="cmms_test"; .venv\Scripts\pytest.exe tests/api/test_pm_internal_and_permissions_phase2.py tests/unit/test_checklists_phase1_catalogue_and_schemas.py tests/api/test_checklists_phase1_api.py -v` | **29** | **0** | **0** | 17.16s |
| Core Inventory Stage I-1..I-4 Regression | `cd main-backend; $env:POSTGRES_DB="cmms_test"; .venv\Scripts\pytest.exe tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -q` | **24** | **0** | **0** | 33.06s |
| **Total Verified Passing** | | **76** | **0** | **0** | |

### Note on Known Pre-Existing Unrelated Failures & Local Venv Pytest Version

- **Known Pre-Existing Core Department Tests:** As documented since Phase 1 Closeout, pre-existing `/api/v1/departments` tests fail for unrelated historical reasons outside PM/Checklists and were intentionally not modified or concealed.
- **Local `pm-scheduler\.venv` Pytest 9.2.0:** `pm-scheduler\.venv` currently has `pytest 9.2.0` + `pytest-asyncio 1.5.0` installed from an earlier environment setup, which triggers an upstream `AttributeError: 'NodeId' object has no attribute '_str_cache'` during pytest session startup before collecting tests. Running the PM test suite with `main-backend\.venv` (`pytest 8.4.2`, `pytest-asyncio 0.26.0`) executed all 23 tests cleanly (`23 passed, 0 failed`). Per Phase 3 dependency freeze rules, no packages were upgraded or reinstalled.

---

## 16. Migration Upgrade / Downgrade & Metadata Comparison Evidence

- **PM Scheduler `0003 -> 0004 -> 0003 -> 0004` + Legacy Active Schedule Backfill:** Verified inside `test_migration_0004_backfills_legacy_active_schedules_and_roundtrips` (passed):
  - Downgrades cleanly from `0004` to `0003`, inserts a legacy `ACTIVE` schedule and a legacy `DRAFT` schedule under `0003`, upgrades `0003 -> 0004`, verifies the legacy `ACTIVE` schedule receives valid `first_due_at`/`next_due_at`/`next_evaluation_due_at` while the `DRAFT` schedule remains `NULL` and zero occurrences/outbox rows are fabricated, preserves all Phase 2.1 evidence policies, and leaves `cmms_test` at `0004 (head)`.
- **PM Scheduler `alembic.autogenerate.compare_metadata`:**
  - Command: `compare_metadata(ctx, PmBase.metadata)` with `include_schemas=True`, `include_name`, and `include_object`.
  - Result: **`DIFF_COUNT: 0`** (zero drift, zero unexpected table drops, zero Core/Inventory/Notification leakage).
- **Core `0030 -> 0031 -> 0032 -> 0033` Round-Trip:** Verified inside `test_core_migrations_0031_0032_and_0033_roundtrip_preserve_legacy_pm_permissions` (passed), confirming `0033 -> 0032 -> 0033` cleanly removes/re-adds the 3 Phase 3 permissions and built-in grants (`ADMIN=11`, `MANAGER=11`, `SUPERVISOR=6`, `TECHNICIAN=3`) while preserving legacy `pm.schedules.*` permissions.

---

## 17. Ruff / Mypy / OpenAPI / Static Analysis Results

- **Core Ruff:** `ruff check app/modules/checklists migrations/versions/0033_pm_occurrence_and_resume_permissions.py tests/api/test_pm_internal_and_permissions_phase2.py` -> **`All checks passed!`**
- **Core Mypy:** `mypy --follow-imports=silent app/modules/checklists` -> **`Success: no issues found in 22 source files`**
- **PM Scheduler Ruff:** `ruff check app tests migrations` -> **`All checks passed!`**
- **PM Scheduler Mypy:** `mypy --follow-imports=silent app` -> **`Success: no issues found in 70 source files`**
- **PM Scheduler Worker Import Verification:** `WORKER_OK PmDueEvaluatorWorker`
- **Docker Compose Config Validation:** `docker compose -f deployments/docker-compose/local/docker-compose.yml config --services` exited `0`, confirming `pm-scheduler-evaluator` alongside existing services (`main-backend`, `rabbitmq`, `main-backend-outbox-publisher`, `notification-service`, `pm-scheduler`, `pm-scheduler-evaluator`, `api-gateway`, `mailpit`, `notification-service-consumer`).
- **PM Scheduler OpenAPI Surface (`15` exact routes):**
  - `/api/v1/pm/assignments`
  - `/api/v1/pm/assignments/{batch_id}`
  - `/api/v1/pm/assignments/{batch_id}/activate`
  - `/api/v1/pm/assignments/{batch_id}/archive`
  - `/api/v1/pm/assignments/{batch_id}/pause`
  - `/api/v1/pm/assignments/{batch_id}/resume`
  - `/api/v1/pm/assignments/{batch_id}/validate`
  - `/api/v1/pm/calendar`
  - `/api/v1/pm/diagnostics/evaluator`
  - `/api/v1/pm/occurrences`
  - `/api/v1/pm/occurrences/{occurrence_id}`
  - `/api/v1/pm/schedules`
  - `/api/v1/pm/schedules/{schedule_id}`
  - `/health/live`
  - `/health/ready`
  - Confirmed zero Work Order routes and zero schedule-level `/pause` or `/resume` routes.

---

## 18. Known Gaps and Risks

1. **Outbox Rows Remain `PENDING` Until Phase 4:** By approved `DG-6`, `pm.outbox_events` durably stages `pm.occurrence.created.v1` rows, but RabbitMQ publishing (`pm-scheduler-outbox-publisher`), `cmms_messaging` network attachment, and `pm.inbox_events` consumption belong to Phase 4.
2. **Occurrence Completion Trigger Deferred to Phase 4:** `PmEvaluationService.advance_rules_for_occurrence_completion(...)` is implemented and unit/integration tested internally, awaiting Phase 4 Core Work Order completion event integration (`VERIFIED` / `CLOSED`).
3. **Local `pm-scheduler\.venv` Pytest Pin:** Developer workstations using `pm-scheduler\.venv` with `pytest 9.2.0` + `pytest-asyncio 1.5.0` will hit the upstream `NodeId._str_cache` crash until `pytest<9` is pinned in a future maintenance task or run via the compatible `pytest 8.4.2` environment.
4. **Development Database (`generic_cmms_v1`) Not Migrated to `0033`/`0004` Yet:** Per strict database protection rules, only `cmms_test` was migrated during Phase 3. Applying `0033` and `0004` to `generic_cmms_v1` awaits explicit owner instruction after Phase 3 acceptance.

---

## 19. Confirmation That Phase 4 and All Frontend Work Remain Untouched

Verified via `git status -s -- web-frontend main-backend/app/modules/attachments main-backend/app/modules/documents main-backend/app/modules/work_orders notification-service`:

- **`web-frontend/`:** Zero files created, modified, or deleted.
- **`main-backend/app/modules/work_orders/`:** Untouched.
- **`main-backend/app/modules/attachments/` & `documents/`:** Untouched.
- **`notification-service/`:** Untouched.
- **RabbitMQ / `aio-pika` / `cmms_messaging` / `pm.inbox_events` / `pm.work_order.create.requested.v1`:** Not introduced.
- **Schedule-level `/pause` or `/resume` endpoints:** Not created.

**Implementation stopped cleanly at Phase 3 completion.** Ready for ChatGPT and owner architectural review prior to Phase 4 authorization.

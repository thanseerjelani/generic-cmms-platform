# MaintOps — PM Phase 3 Post-Implementation Audit and Correction Report

**Task Type:** Source-Code-Level Post-Implementation Audit & Targeted Corrections  
**Project:** MaintOps — Generic CMMS Platform  
**Branch / HEAD:** `feature/checklist-pm` / `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head (`cmms_test`):** `0033`  
**PM Scheduler Migration Head (`cmms_test`):** `0004`  
**Date:** 2026-12-09  
**Final Disposition:** **READY FOR PHASE 3 ACCEPTANCE** (with 2 forward-looking `OWNER DECISION REQUIRED` items explicitly documented for Phase 4 / Phase 6 before implementation of those phases)

---

## 1. Executive Summary and Final Disposition

A full source-code, PostgreSQL constraint, migration, API contract, concurrency, and regression audit of MaintOps PM Phase 3 was conducted directly against the live repository and isolated `cmms_test` PostgreSQL database.

### Summary of Audit Outcomes

- **Confirmed Defects Fixed (4 source corrections + report prose discrepancy corrections):**
  1. **Priority A-1 (Security / Visibility Escalation — FIXED):** `main-backend/app/modules/checklists/internal_pm_router.py` previously included action permission `"pm.assignments.resume"` inside `PM_MANAGEMENT_PERMISSIONS`, causing any user or custom role with `pm.assignments.resume` (without `pm.*.view_scoped` or other management permissions) to receive `visibility_scope = "ORG_SCOPED"`. Removed `"pm.assignments.resume"` from `PM_MANAGEMENT_PERMISSIONS` and updated `_derive_pm_visibility_scope(...)` so `"pm.assignments.resume"` derives `"ORG_SCOPED"` only when the caller holds explicit `PM_ASSIGNMENT_SCOPED_VIEW_PERMISSIONS`, remaining `"ASSIGNED_ONLY"` otherwise.
  2. **Priority A-2 (Batch Resume Resource Scope — FIXED):** `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py::resume_assignment_batch` previously checked only partial `accessible_asset_ids` overlap (`not any(...)`) and omitted `_is_caller_assigned(...)`. Added mandatory `_is_caller_assigned(...)` verification (IDOR-safe `404`) and strict full-batch location scope verification (`all(ba.asset_id in scoped_set)`, raising `403 AuthorizationError` if a batch contains out-of-scope child assets) before mutating any child schedule.
  3. **Audit C (Open-Occurrence Catch-Up Phase Alignment & Terminal Status Guard — FIXED):** `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py` previously recorded `rule.last_missed_at = eval_utc`, shifting the local calendar grid phase away from `rule.next_due_at` when an open occurrence later experienced pause/resume cycles, and `advance_rules_for_occurrence_completion` lacked a guard rejecting `CANCELLED` / `SKIPPED` occurrences. Added `compute_missed_cycle_details(...)` in `domain/recurrence.py` returning `(missed_count, first_missed_due_at, last_missed_due_at)`, anchored `rule.last_missed_at` to exact `last_missed_due_at`, cleared `last_missed_at = None` on qualifying completion, and rejected `CANCELLED`/`SKIPPED` completion calls with `RecurrenceCalculationError`.
  4. **Audit D (Evaluator Worker Tight-Loop Protection — FIXED):** `pm-scheduler/app/workers/due_evaluator.py::run` previously continued immediately without sleeping whenever `summary.claimed_schedules >= self.batch_size`, which would spin continuously if a full batch consisted of failing schedules. Restricted zero-sleep draining to `summary.failed_schedules == 0`.
- **Priority B Verification (`ON DELETE RESTRICT` ALREADY IN PLACE):** Inspection of `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py:257`, `pm-scheduler/migrations/versions/0004_pm_recurrence_occurrences_and_outbox.py:514`, and live `cmms_test` `pg_constraint` confirmed that `pm.occurrence_checkpoint_rules.occurrence_id -> pm.schedule_occurrences.id` is **already** `ON DELETE RESTRICT` (the prior Phase 3 prose report had misstated `CASCADE`). Added a direct PostgreSQL `IntegrityError` test proving parent deletion with existing memberships is blocked by the database engine. No unnecessary migration `0005` was created.
- **Outbox Prose Discrepancy Verified Against Code (`pm.outbox_events`):** Actual ORM & `0004` DDL already conform to `core.outbox_events` (`id`, `event_version`, `attempts`, `metadata`, `correlation_id`, `causation_id`, `idempotency_key`) and `EventEnvelope`. Added explicit column/payload and rollback-atomicity assertions.

**Disposition:** **READY FOR PHASE 3 ACCEPTANCE.** All confirmed Phase 3 defects are fixed and verified; Phase 4 and all frontend work remain untouched.

---

## 2. Verified Repository Branch, HEAD and Baseline State

Verified via Git prior to edits:

- **Branch:** `feature/checklist-pm`
- **HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Pre-Task Core Alembic Head (`cmms_test`):** `0033 (head)`
- **Pre-Task PM Scheduler Alembic Head (`cmms_test`):** `0004 (head)`
- **Baseline Preservation:** All pre-existing uncommitted files from Phases 1, 2, 2.1, and 3 were preserved without `git reset`, `git clean`, `git checkout --`, commits, or stashes. Protected databases `generic_cmms` and `generic_cmms_v1` were never touched.

---

## 3. Architecture and ADR Compliance Matrix

| Requirement / Gate | Reference | Verification Status | Evidence |
|---|---|---|---|
| **DG-1** Local midnight anchor vs `IMMEDIATE` exact UTC instant | ADR-001, Recurrence | **PASS** | `recurrence.py::compute_first_due_at`; `assignment_service.py:1425-1438` |
| **DG-2** Month-end & leap-day annual clamping (`2024-02-29 + 1y -> 2025-02-28`, `+4y -> 2028-02-29`) | ADR-001, `04` | **PASS** | `recurrence.py::_add_calendar_steps_unbounded`; `test_month_end_and_leap_year_clamping_dg2` |
| **DG-3** DST spring-forward gap shift & fall-back `fold=0`, persisted tz invariance | ADR-001 | **PASS** | `recurrence.py::_resolve_local_wall_to_utc`; `test_dst_spring_forward_fall_back_and_local_wall_clock_dg3` |
| **DG-4** Grouped `ScheduleOccurrence.due_at = MIN(rule.next_due_at)`, per-rule `rule_due_at` | ADR-001 | **PASS** | `evaluation_service.py:201,275,312`; `test_occurrence_grouping_immutability_completion_advancement_and_outbox` |
| **DG-5** Batch `/resume` only (`pm.assignments.resume`), no schedule `/pause`/`/resume`, no scope leak | ADR-001, Audit A | **PASS (Fixed)** | `internal_pm_router.py:56-105`; `assignment_service.py:1563-1580`; OpenAPI 15 paths |
| **DG-6** Atomic `pm.outbox_events` staging (`pm.occurrence.created.v1`), no RabbitMQ/`aio-pika` | ADR-001, Outbox Spec | **PASS** | `evaluation_service.py:344-385`; `models/occurrence.py:383-464`; `docker-compose.yml` (`default` net only) |
| **DG-7** Persisted-only `GET /calendar` (no speculative future projections, <=366d span) | ADR-001 | **PASS** | `occurrence_query_service.py:343-569`; `occurrence_repository.py:297-437` |
| **Priority B** Immutable `occurrence_checkpoint_rules` (`ON DELETE RESTRICT`, no silent cascade delete) | Audit B | **PASS** | `models/occurrence.py:257`; `0004:514`; `cmms_test` `pg_constraint` + `IntegrityError` test |

---

## 4. Priority A — Authorization and Resource Visibility Findings

### Findings Before Correction

1. `main-backend/app/modules/checklists/internal_pm_router.py:56-65` listed `"pm.assignments.resume"` inside `PM_MANAGEMENT_PERMISSIONS`. Because `_derive_pm_visibility_scope(...)` checked `PM_MANAGEMENT_PERMISSIONS` across `pm.assignments.view`, `pm.schedules.view`, `pm.occurrences.view`, and the default fallback branch, any user or custom role granted `pm.assignments.resume` without `pm.*.view_scoped` was escalated to `visibility_scope = "ORG_SCOPED"`.
2. `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py::resume_assignment_batch` enforced `pm.assignments.resume` via Core, checked organization ownership (`get_batch_by_id(org_id, ...)`), and checked partial location overlap (`not any(ba.asset_id in scoped_set ...)`), **but failed to check `_is_caller_assigned(...)`** for `ASSIGNED_ONLY` callers and allowed a location-restricted caller to resume an entire multi-asset batch containing assets outside `accessible_asset_ids`.

### Corrections Applied

1. **`main-backend/app/modules/checklists/internal_pm_router.py`:**
   - Removed `"pm.assignments.resume"` from `PM_MANAGEMENT_PERMISSIONS`.
   - Updated `_derive_pm_visibility_scope(...)` so both `"pm.assignments.view"` and `"pm.assignments.resume"` return `"ORG_SCOPED"` only when the caller holds `PM_ASSIGNMENT_SCOPED_VIEW_PERMISSIONS` (`PM_MANAGEMENT_PERMISSIONS | {"pm.assignments.view_scoped"}`), and return `"ASSIGNED_ONLY"` otherwise.
   - `pm.assignments.resume` action authorization remains intact via `if required_permission not in effective_perms` -> `403`.
2. **`pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`:**
   - Added `_is_caller_assigned(...)` check in `resume_assignment_batch` before inspecting batch state or mutating child schedules (raises IDOR-safe `404 AssignmentBatchNotFoundError` when unassigned under `ASSIGNED_ONLY`).
   - Replaced partial `not any(...)` check with both: zero-overlap `404 AssignmentBatchNotFoundError`, and partial out-of-scope rejection (`403 AuthorizationError` if any batch asset is outside `scoped_set`), preserving all-or-nothing batch location safety.

### Verified Behaviour Across Roles

- `ADMIN` & `MANAGER`: Authorized (`ORG_SCOPED` + global location scope) via explicit grants (`0033`).
- `SUPERVISOR` (default role without `pm.assignments.resume`): Rejected `403` on `/resume`; location-scoped `ORG_SCOPED` on `.view`.
- `TECHNICIAN` (default role without `pm.assignments.resume`): Rejected `403` on `/resume`; strictly `ASSIGNED_ONLY` on `.view`.
- Custom role with `["pm.assignments.view", "pm.occurrences.view", "pm.assignments.resume"]` (no `view_scoped`, no `create/activate/pause/archive`): `authorized=True` for `pm.assignments.resume`, `visibility_scope="ASSIGNED_ONLY"` on all three permissions; can resume own assigned batches (`200`) and receives `404` on unassigned batches.
- Custom role with `["pm.assignments.view", "pm.assignments.view_scoped", "pm.assignments.resume"]` + location scope `[plant_a]`: `visibility_scope="ORG_SCOPED"` restricted to `accessible_asset_ids=[asset_a]`; receives `404` on `[asset_b]` batch and `403` on mixed `[asset_a, asset_b]` batch without mutating any child schedule.

---

## 5. Priority B — Occurrence Membership and Deletion Safety Findings

- **Source & Database Inspection:**
  - `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py:256-267` defines `ON DELETE RESTRICT` on ALL three foreign keys of `pm.occurrence_checkpoint_rules` (`occurrence_id`, `pm_schedule_id`, `schedule_checkpoint_rule_id`), and `ON DELETE RESTRICT` on `pm.schedule_occurrences` (`assignment_batch_id`, `pm_schedule_id`) and `pm.schedule_skipped_cycles`.
  - `pm-scheduler/migrations/versions/0004_pm_recurrence_occurrences_and_outbox.py:512-528` created those exact `ON DELETE RESTRICT` foreign keys in PostgreSQL.
  - Direct PostgreSQL catalog inspection on `cmms_test` (`pg_constraint`) confirmed `FOREIGN KEY (occurrence_id) REFERENCES pm.schedule_occurrences(id) ON DELETE RESTRICT`.
  - Code search across `pm-scheduler/app/` confirmed zero `.delete()` or `DELETE` paths on `ScheduleOccurrence`, `OccurrenceCheckpointRule`, `ScheduleSkippedCycle`, or `ACTIVE`/`PAUSED`/`ARCHIVED` schedules/batches (deletes occur strictly when replacing DRAFT rules/deselected draft assets inside `update_assignment_batch`).
- **Discrepancy Identified:** Only the earlier prose summary in `docs/implementation/PM_PHASE_3_BACKEND_IMPLEMENTATION_REPORT.md` Section 8 erroneously wrote `CASCADE`.
- **Verification Added:** Extended `test_concurrent_workers_db_uniqueness_rollback_and_immediate_mode` to execute `DELETE FROM pm.schedule_occurrences` directly against PostgreSQL, asserting `sqlalchemy.exc.IntegrityError` is raised and `pm.occurrence_checkpoint_rules` remains intact (`count == 1`), plus added `CANCELLED` and `GENERATION_FAILED` retention assertions in `test_audit_worker_skip_locked_savepoint_isolation_and_cancelled_occurrence_retention`.

---

## 6. Recurrence and D9 Catch-Up Findings

- **Pure Calculator (`domain/recurrence.py`):** Verified compliant with all `DG-1`, `DG-2`, `DG-3` rules (`INTERVAL_AFTER_EFFECTIVE` local `00:00:00`, `IMMEDIATE` exact UTC instant, month-end clamping, leap-day clamping `2024-02-29 + 1y -> 2025-02-28` & `+ 4y -> 2028-02-29`, spring-forward exact DST gap shift, fall-back `fold=0`, `TIME_BASED` only, O(1) bounded quotient + at most 4 steps in `compute_missed_cycles`).
- **Confirmed Defect C-1 (Fixed):**
  - `evaluation_service.py` previously stored `rule.last_missed_at = eval_utc` (wall clock of evaluator/resume run rather than the exact `k`-th missed recurrence boundary). On a rule whose occurrence remained open across a subsequent pause/resume cycle, anchoring subsequent `compute_missed_cycles(ref_base=last_missed_at, ...)` to `eval_utc` (`12:00Z` instead of `00:00Z`) could miss a boundary crossing (`00:00Z`) occurring `< 24h` after `eval_utc`.
  - Added `compute_missed_cycle_details(due_at_utc, reference_utc, ...)` returning `(missed_count, first_missed_due_at, last_missed_due_at)` and updated `evaluation_service.py` to persist `rule.last_missed_at = last_missed_boundary` (resetting `last_missed_at = None` on qualifying completion advancement while keeping cumulative `missed_cycles_count` intact).
  - Note on `pm.schedule_skipped_cycles` columns: the table stores `missed_due_at` (the initial overdue cycle baseline `rule_due_utc`) and `skipped_cycle_count` (count of skipped cycles strictly after `missed_due_at` and `<= detected_at`), while `schedule_checkpoint_rules.last_missed_at` stores the last missed boundary timestamp.

---

## 7. Evaluator Concurrency and Transaction Findings

- **Locking & Isolation Verified:**
  - `PmOccurrenceRepository.claim_due_schedules` uses `SELECT ... FROM pm.pm_schedules WHERE status = 'ACTIVE' AND next_evaluation_due_at <= :evaluation_at ORDER BY next_evaluation_due_at ASC, id ASC LIMIT :batch_size FOR UPDATE SKIP LOCKED`.
  - `PmEvaluationService.evaluate_due_batch` executes all claimed schedules in one transaction with each schedule wrapped in `async with self.session.begin_nested():` (`SAVEPOINT`), ensuring a failing schedule rolls back only its own savepoint and commits healthy sibling schedules.
  - PostgreSQL partial unique index `uq_occ_cp_rules_single_open_per_rule` (`(pm_schedule_id, schedule_checkpoint_rule_id) WHERE is_open = TRUE`) plus `uq_schedule_occurrences_key` and `uq_schedule_occurrences_idempotency_key` enforce uniqueness at the database level.
- **Confirmed Defect D-1 (Fixed):**
  - `pm-scheduler/app/workers/due_evaluator.py:115` checked `if summary.claimed_schedules >= self.batch_size and not stop_event.is_set(): continue` without verifying `summary.failed_schedules == 0`, creating a potential zero-sleep hot spin loop if a full batch consisted of failing schedules. Added `and summary.failed_schedules == 0`.
- **Two-Session Lock Contention, Rollback Recovery & Savepoint Isolation Proven:** Added two dedicated integration tests against `cmms_test` (see Section 15).

---

## 8. Outbox and EventEnvelope Findings

- **Schema & Serializer Verification:**
  - `pm.outbox_events` mirrors `core.outbox_events` (`id` UUID PK serving as `event_id`, `event_type`, `event_version`, `aggregate_type`, `aggregate_id`, `organization_id`, `idempotency_key`, `payload` JSONB, `metadata` JSONB carrying `{"producer": "pm-scheduler", ...}`, `correlation_id`, `causation_id`, `status = 'PENDING'`, `attempts`, `available_at`, `locked_at`, `locked_by`, `created_at`, `published_at`, `last_error`).
  - Both occurrence creation and `pm.outbox_events` insertion run in the same PostgreSQL transaction (`evaluation_service.py:284-385`), guaranteeing atomic commit and atomic rollback.
  - **Strict Phase 3 Exclusion Confirmed:** Zero `aio-pika` usage, zero RabbitMQ queue/exchange bindings, zero `cmms_messaging` network attachment, zero `pm.inbox_events`, and zero `pm.work_order.create.requested.v1` events exist.

---

## 9. Calendar, Location Scope and Lifecycle Findings

- **Calendar (`DG-7`):** `GET /api/v1/pm/calendar` enforces required bounded range (`from_at`, `to_at`, max `366` days), returns strictly persisted `OCCURRENCE` and non-overlapping `SCHEDULED_RULE_DUE` items, excludes any rule with an active `OccurrenceCheckpointRule(is_open=True)`, fabricates zero speculative future cycles, and filters strictly by org, `visibility_scope`, `accessible_asset_ids`, and `matching_location_ids`.
- **Legacy Location Backfill & Scope:** `POST /internal/pm/resolve-asset-locations` in Core checks caller JWT + `required_permission`, filters `Asset` by `organization_id` and `scoped_location_ids`, queries recursive `core.locations` subtrees intersected with `scoped_location_ids` (safely handling the fact that `core.locations` is single-instance and has no `organization_id` column), and `PmOccurrenceRepository.backfill_location_snapshots` performs idempotent `UPDATE ... WHERE location_id_snapshot IS NULL`. On Core service failure, `ServiceUnavailableError` (`503`) propagates cleanly rather than returning unfiltered results.
- **Ambiguities Documented (Not Silently Changed):** Two forward-looking Phase 4 / Phase 6 design questions are flagged in Section 12 as `OWNER DECISION REQUIRED`.

---

## 10. Migration and Backfill Findings

- Inspected `main-backend/migrations/versions/0033_pm_occurrence_and_resume_permissions.py` and `pm-scheduler/migrations/versions/0004_pm_recurrence_occurrences_and_outbox.py` in full.
- Confirmed zero modifications to historical migrations (`0001`–`0032` Core, `0001`–`0003` PM).
- Confirmed `0004` backfills `first_due_at`, `next_due_at`, and `next_evaluation_due_at` ONLY for pre-existing `ACTIVE` schedules using local `00:00:00` + interval in each schedule's persisted timezone, leaves `DRAFT` schedules `NULL`, creates zero occurrences/outbox events, and preserves all Phase 2.1 evidence policies.
- Confirmed `alembic.autogenerate.compare_metadata` against `cmms_test` returns **`DIFF_COUNT: 0`**, and clean downgrade/upgrade round-trips pass on both Core (`0033 -> 0032 -> 0031 -> 0030 -> 0033`) and PM Scheduler (`0004 -> 0003 -> 0004`).

---

## 11. Confirmed Defects and Their Corrections

1. **Defect A-1 (`pm.assignments.resume` expanding `visibility_scope` to `ORG_SCOPED`):**
   - *Why incorrect:* Conflated resume action permission with org-wide read/management visibility.
   - *Files changed:* `main-backend/app/modules/checklists/internal_pm_router.py`.
   - *Regression tests:* `test_internal_pm_authorize_contract_security_and_scope` (Steps 10–11 in `test_pm_internal_and_permissions_phase2.py`).
   - *Result:* Passed (`29 passed` suite).
2. **Defect A-2 (`resume_assignment_batch` missing `_is_caller_assigned` & full-batch location check):**
   - *Why incorrect:* Allowed an `ASSIGNED_ONLY` resumer to resume another assignee's batch or a location-restricted resumer to mutate out-of-scope child schedules.
   - *Files changed:* `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`.
   - *Regression test:* `test_audit_resume_action_scope_isolation_for_custom_and_location_roles`.
   - *Result:* Passed (`27 passed` suite).
3. **Defect C-1 (`last_missed_at` set to `eval_utc` + no terminal status guard in `advance_rules_for_occurrence_completion`):**
   - *Why incorrect:* Drifted local calendar boundary grid after open-occurrence pause/resume catch-up and lacked defensive rejection for `CANCELLED`/`SKIPPED` statuses.
   - *Files changed:* `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py`, `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py`.
   - *Regression tests:* `test_missed_cycle_details_first_and_last_bounds_across_dst_and_leap_years`, `test_audit_worker_skip_locked_savepoint_isolation_and_cancelled_occurrence_retention`.
   - *Result:* Passed (`27 passed` suite).
4. **Defect D-1 (Evaluator worker full-batch failure zero-sleep spin risk):**
   - *Why incorrect:* `due_evaluator.py::run` continued without sleeping on full batch even when `failed_schedules > 0`.
   - *Files changed:* `pm-scheduler/app/workers/due_evaluator.py`.
   - *Verification:* Static inspection & worker cycle execution checks passed (`Ruff` + `Mypy` clean).

---

## 12. Issues Requiring Owner Decisions

No blocker affects Phase 3 acceptance. Two forward-looking design clarifications for **Phase 4** and **Phase 6** are logged explicitly as **`OWNER DECISION REQUIRED`**:

1. **OWNER DECISION REQUIRED #1 (Phase 4 Lifecycle): `OccurrenceCheckpointRule.is_open` Behaviour on `CANCELLED` / `SKIPPED` / `GENERATION_FAILED`:**
   - *Finding:* `ScheduleOccurrence.is_open` is constrained in PostgreSQL to `TRUE` for `DUE | GENERATION_REQUESTED | GENERATED | GENERATION_FAILED` and `FALSE` for `COMPLETED | CANCELLED | SKIPPED`. Currently `OccurrenceCheckpointRule.is_open` (which enforces `uq_occ_cp_rules_single_open_per_rule`) is only cleared by `advance_rules_for_occurrence_completion` (`COMPLETED`), because no Phase 3 API or consumer transitions occurrences to `CANCELLED`/`SKIPPED`.
   - *Practical Impact (Phase 4):* If a Phase 4 PM Work Order is cancelled/voided and `ScheduleOccurrence` becomes `CANCELLED` without clearing `OccurrenceCheckpointRule.is_open`, that checkpoint rule stays blocked permanently from future occurrences; conversely, clearing `is_open` immediately re-triggers on the next evaluator tick unless explicitly `SKIPPED` or held.
   - *Recommended Resolution (for Phase 4):* Keep `OccurrenceCheckpointRule.is_open = TRUE` on `GENERATION_FAILED` (retryable without duplicate occurrence spawn), and close `OccurrenceCheckpointRule.is_open = FALSE` on `CANCELLED` / `SKIPPED` alongside `ScheduleOccurrence.is_open = FALSE` without advancing `rule.next_due_at`.
   - *Affected Code (future Phase 4):* `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py`, Phase 4 Core event consumer.

2. **OWNER DECISION REQUIRED #2 (Phase 6 Calendar UI Alignment): Calendar Range Parameters (`from_at` / `to_at` UTC `datetime` vs `start_date` / `end_date` Local `date`):**
   - *Finding:* `GET /api/v1/pm/calendar` takes `from_at: datetime` and `to_at: datetime` (UTC-normalized; naive inputs treated as UTC) and matches stored UTC instants across schedules whose individual `due_at` values were computed in diverse persisted IANA timezones (`timezone_snapshot`). Early draft design notes referenced logical `start_date` / `end_date` filters.
   - *Practical Impact (Phase 6):* A planner UI querying local calendar boundaries (e.g., `2026-01-01..2026-01-31` in the planner's timezone) must convert local start/end boundaries to ISO-8601 offset timestamps (`2026-01-01T00:00:00+05:30` to `2026-01-31T23:59:59+05:30`), rather than relying on ambiguous naive dates or server-side timezone guessing across multi-site plants.
   - *Recommended Resolution:* Keep `from_at` / `to_at` timezone-aware `datetime` range in UTC (and optionally reject naive timestamps or document UTC default clearly in OpenAPI for Phase 6 frontend).
   - *Affected Code (if changed):* `pm-scheduler/app/modules/preventive_maintenance/router.py`, `occurrence_query_service.py`.

---

## 13. Exact Created, Modified and Deleted File Inventory

### A. Files Modified by This Post-Implementation Audit Task (7)

1. `main-backend/app/modules/checklists/internal_pm_router.py` *(Priority A-1 visibility decoupling)*
2. `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py` *(Priority A-1 custom role & location tests)*
3. `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py` *(Priority A-2 `_is_caller_assigned` & full-batch location check)*
4. `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py` *(Audit C `compute_missed_cycle_details`)*
5. `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py` *(Audit C grid-aligned `last_missed_at` & terminal status guard)*
6. `pm-scheduler/app/workers/due_evaluator.py` *(Audit D `failed_schedules == 0` full-batch backoff guard)*
7. `pm-scheduler/tests/unit/test_pm_phase3_recurrence_calculator.py` *(Audit C missed-cycle bounds tests)*
8. `pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py` *(Priority A-2, Priority B `ON DELETE RESTRICT`, Audit C/D/E concurrency, savepoint & outbox tests)*

*(Correction: 8 source/test files modified + 1 new audit report file created during this task; 0 files deleted.)*

### B. Newly Created Files by This Task (1)

1. `docs/implementation/PM_PHASE_3_POST_IMPLEMENTATION_AUDIT_AND_CORRECTION_REPORT.md`

### C. Pre-Existing Uncommitted Changes Preserved Intact (Not Created by This Task)

- **Pre-existing modified tracked files (unchanged by this task, outside the 4 source + 3 test files above):** `deployments/docker-compose/local/docker-compose.yml`, `infrastructure/nginx/conf.d/default.conf`, `main-backend/app/api/router.py`, `main-backend/app/database/all_models.py`, `main-backend/app/modules/checklists/*.__init__/dependencies/enums/exceptions/router.py`, `main-backend/tests/conftest.py`, `main-backend/tests/api/test_inventory_stage_i1..i4.py`, `pm-scheduler/app/api/router.py`, `pm-scheduler/app/core/*`, `pm-scheduler/app/database/base.py`, `session.py`, `pm-scheduler/app/main.py`, `pm-scheduler/app/modules/preventive_maintenance/*.__init__/code_generator/dependencies/enums/exceptions/router.py`, `pm-scheduler/migrations/env.py`, `pm-scheduler/pyproject.toml`, `pm-scheduler/tests/conftest.py`, `pm-scheduler/tests/api/test_pm_phase2_integration.py`.
- **Pre-existing untracked files from accepted Phases 1, 2, 2.1, and 3:** `docs/architecture/preventive-maintenance/*`, `docs/implementation/PM_PHASE_1_*` through `PM_PHASE_3_BACKEND_IMPLEMENTATION_REPORT.md`, `main-backend/migrations/versions/0030..0033`, `pm-scheduler/migrations/versions/0001..0004`, and Phase 1–3 modules/tests.

---

## 14. Exact Migration Revision Changes

- **None.** No new Alembic migrations were created, and historical migrations (`0001`–`0033` Core, `0001`–`0004` PM Scheduler) were left completely untouched.
- **Reason:** Live `cmms_test` inspection proved `pm.occurrence_checkpoint_rules.occurrence_id` already has `ON DELETE RESTRICT` from migration `0004`. Current heads remain Core `0033 (head)` and PM Scheduler `0004 (head)` with `compare_metadata` `DIFF_COUNT: 0`.

---

## 15. Exact Test Commands and Pass / Fail / Skip Results

All suites executed cleanly after the final code/test edits against isolated `POSTGRES_DB=cmms_test`:

| Suite | Exact Command | Passed | Failed | Skipped | Duration |
|---|---|---:|---:|---:|---:|
| PM Scheduler Full Suite (`unit` + `api`) | `cd pm-scheduler; $env:POSTGRES_DB="cmms_test"; ..\main-backend\.venv\Scripts\python.exe -m pytest tests -v` | **27** | **0** | **0** | 8.82s |
| Core PM Internal, Permissions (`0031`–`0033`) & Checklists Phase 1 | `cd main-backend; $env:POSTGRES_DB="cmms_test"; .venv\Scripts\pytest.exe tests/api/test_pm_internal_and_permissions_phase2.py tests/unit/test_checklists_phase1_catalogue_and_schemas.py tests/api/test_checklists_phase1_api.py -v` | **29** | **0** | **0** | 16.74s |
| Core Inventory Stage I-1..I-4 Regression | `cd main-backend; $env:POSTGRES_DB="cmms_test"; .venv\Scripts\pytest.exe tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -q` | **24** | **0** | **0** | 29.51s |
| **Total Verified** | | **80** | **0** | **0** | |

### Key Assertions Proven by Named Audit Tests

- `test_internal_pm_authorize_contract_security_and_scope` (Core): Proves a custom role with `pm.assignments.resume` + `.view` (without `view_scoped`/management perms) strictly receives `visibility_scope == "ASSIGNED_ONLY"`, whereas a custom role with explicit `view_scoped` + `resume` receives `"ORG_SCOPED"` restricted to `accessible_asset_ids`.
- `test_audit_resume_action_scope_isolation_for_custom_and_location_roles` (PM): Proves an `ASSIGNED_ONLY` custom role can resume only its assigned batch (`200`) and gets `404` on another assignee's batch, while a location-restricted `ORG_SCOPED` resumer gets `404` on out-of-scope batches and `403` without partial mutation on mixed-scope batches.
- `test_concurrent_workers_db_uniqueness_rollback_and_immediate_mode` (PM): Proves PostgreSQL `IntegrityError` on `DELETE FROM pm.schedule_occurrences` with existing `occurrence_checkpoint_rules` (`ON DELETE RESTRICT`), `IntegrityError` rollback leaves zero orphan `pm.schedule_occurrences` and zero orphan `pm.outbox_events`, and concurrent workers never duplicate `IMMEDIATE` occurrences.
- `test_audit_worker_skip_locked_savepoint_isolation_and_cancelled_occurrence_retention` (PM): Proves explicit two-session `FOR UPDATE SKIP LOCKED` lock contention skips the locked schedule, evaluates the unlocked sibling cleanly, recovers the rolled-back schedule on the next tick with zero loss/duplication, detects grid-aligned `OPEN_OCCURRENCE_ACTIVE` skipped cycles across pause/resume, retains memberships on `CANCELLED`/`GENERATION_FAILED` occurrences, and rejects `advance_rules_for_occurrence_completion` on `CANCELLED`.
- `test_audit_savepoint_isolates_failing_schedule_from_healthy_sibling` (PM): Proves per-schedule `SAVEPOINT` isolation commits healthy siblings even when one schedule raises during `evaluate_due_batch`, leaves zero orphan rows for the failing schedule, and recovers cleanly on the next tick.
- `test_missed_cycle_details_first_and_last_bounds_across_dst_and_leap_years` (PM Unit): Proves exact `(missed_count, first_missed_due_at, last_missed_due_at)` over `DAY`/`MONTH`/`YEAR`, month-end clamping, leap-day clamping (`DG-2`), and DST spring-forward (`DG-3`).

---

## 16. Ruff, Mypy, OpenAPI and Docker Compose Results

- **Core Ruff (`app/modules/checklists`, `0033`, `test_pm_internal_and_permissions_phase2.py`):** `All checks passed!` (`exit 0`)
- **Core Mypy (`--follow-imports=silent app/modules/checklists`):** `Success: no issues found in 22 source files` (`exit 0`)
- **PM Scheduler Ruff (`app`, `tests`, `migrations`):** `All checks passed!` (`exit 0`)
- **PM Scheduler Mypy (`--follow-imports=silent app`):** `Success: no issues found in 70 source files` (`exit 0`)
- **Alembic Heads & Current (`cmms_test`):** Core `0033 (head)`, PM Scheduler `0004 (head)`
- **PM `alembic.autogenerate.compare_metadata` (`cmms_test`):** `PM_COMPARE_METADATA_DIFFS: 0`
- **PM OpenAPI Surface:** `OPENAPI_PATHS_COUNT: 15` (no `/work-orders`, no schedule-level `/pause` or `/resume`)
- **Docker Compose Config:** `docker compose -f deployments/docker-compose/local/docker-compose.yml config --services` exited `0`, confirming `pm-scheduler-evaluator` present and isolated from `cmms_messaging`.

---

## 17. Remaining Risks and Limitations

1. **Outbox Rows Remain `PENDING` & Completion Advancement Is Internal Only:** Expected by Phase 3 boundary (`DG-6`); RabbitMQ publisher, `pm.inbox_events`, and Core Work Order event consumption begin only after Phase 4 authorization.
2. **`pm-scheduler\.venv` Local Pytest Package:** Developer environments still need compatible `pytest<9` (`8.4.2`, as in `main-backend\.venv`) until a planned dependency-maintenance change updates `pm-scheduler\.venv` (`pytest 9.2.0` + `pytest-asyncio 1.5.0` triggers upstream `NodeId._str_cache`). Untouched per strict dependency freeze.
3. **Production/Dev DBs (`generic_cmms`, `generic_cmms_v1`):** Untouched; applying `0033`/`0004` to `generic_cmms_v1` awaits owner approval.

---

## 18. Explicit Phase 3 Completion Recommendation

**Recommendation: APPROVE & ACCEPT PHASE 3.**  
All confirmed defects (`A-1`, `A-2`, `C-1`, `D-1`) have been fixed, database-enforced `ON DELETE RESTRICT` (`Priority B`) and schema metadata (`DIFF_COUNT: 0`) are verified, 80 targeted and regression tests pass after the final edit, and the two Phase 4 / Phase 6 `OWNER DECISION REQUIRED` items are clearly isolated for the next phase's specification gate.

---

## 19. Confirmation That Phase 4 and Frontend Work Remain Untouched

Verified via `git status -s -- web-frontend main-backend/app/modules/attachments main-backend/app/modules/documents main-backend/app/modules/work_orders notification-service`:

- **`web-frontend/`:** Zero files created, modified, or deleted.
- **`main-backend/app/modules/work_orders/`, `attachments/`, `documents/`, `notification-service/`:** Completely untouched.
- **RabbitMQ / `aio-pika` / `cmms_messaging` / `pm.inbox_events` / `pm.work_order.create.requested.v1` / schedule-level `/pause` or `/resume`:** Strictly absent.
- **Git History / Protected DBs:** Zero commits, resets, or writes to `generic_cmms` / `generic_cmms_v1`.

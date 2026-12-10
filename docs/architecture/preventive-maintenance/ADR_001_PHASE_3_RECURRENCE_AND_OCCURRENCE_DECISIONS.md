# ADR-001: PM Phase 3 — Recurrence Arithmetic, Occurrences, Resume Catch-Up, Calendar Semantics & Outbox Staging

**Status:** Approved & Implemented (Phase 3 Backend)  
**Date:** 2026-12-09  
**Applies To:** `pm-scheduler` (`pm` schema), `main-backend` (`core` RBAC & internal PM bridge), `deployments/docker-compose/local/docker-compose.yml`  
**Supersedes / Refines:** Operational edge-case gaps identified in `docs/implementation/PM_PHASE_3_READ_ONLY_READINESS_REPORT.md` (does not alter approved V1.2 architecture pack documents `00`–`08`)

---

## Context

Phase 3 introduces the durable Time Based due evaluator, persisted asset-level PM occurrences, immutable occurrence checkpoint memberships, skipped-cycle tracking, batch-level resume with D9 catch-up, persisted-only Calendar/Agenda APIs, and transactional PM outbox staging.

During the Phase 3 Read-Only Readiness Assessment, seven operational decision gates (`DG-1` through `DG-7`) were surfaced for explicit owner approval before implementation. All seven gates were approved as binding requirements and implemented in Phase 3 without rewriting historical architecture pack documents.

---

## Binding Decisions

### DG-1 — First-Due Local Time Anchor (`INTERVAL_AFTER_EFFECTIVE` vs `IMMEDIATE`)

- `pm.assignment_batches.effective_start_date` and `pm.pm_schedules.effective_start_date` remain calendar `DATE` columns with no `anchor_time_local` field in V1.
- `first_due_mode` (`VARCHAR(32)`, `NOT NULL`, default `'INTERVAL_AFTER_EFFECTIVE'`) is stored on both `pm.assignment_batches` and `pm.pm_schedules`.
- **`INTERVAL_AFTER_EFFECTIVE` (default):**
  - Anchor `effective_start_date` at local `00:00:00` in the asset schedule's persisted IANA timezone (`pm_schedules.timezone`).
  - Apply `(interval_value, interval_unit)` using local calendar arithmetic (`DAY`, `WEEK`, `MONTH`, `YEAR`), resolving DST edge cases per `DG-3` and leap/month-end clamping per `DG-2`.
  - Convert and persist the resulting instant in timezone-aware UTC (`TIMESTAMPTZ`).
- **`IMMEDIATE`:**
  - `first_due_at` and initial `next_due_at` are set to the exact UTC `activated_at` instant (not local midnight).
  - Batch activation does **not** synchronously create an occurrence inside the HTTP request; instead, the next durable evaluator cycle claims the schedule and generates the occurrence with `trigger_reason = IMMEDIATE_ACTIVATION`.

### DG-2 — Month-End & Leap-Day Annual Recurrence Clamping

- Calendar-day clamping applies to `MONTH` and `YEAR` arithmetic:
  - `2026-01-31 + 1 MONTH = 2026-02-28`
  - `2024-02-29 + 1 YEAR = 2025-02-28`
  - `2024-02-29 + 4 YEARS = 2028-02-29`
- Non-leap target years clamp February 29 to February 28 (never March 1).
- `DAY` and `WEEK` intervals increment local calendar dates (`timedelta(days=interval_value)` / `timedelta(weeks=interval_value)`) while preserving the local wall-clock time across DST transitions.

### DG-3 — Daylight-Saving Time (DST) Resolution Policy

- **Spring-forward nonexistent local wall time:** When a requested local wall-clock time falls inside a DST forward gap (detected via UTC round-trip mismatch), shift forward by the exact DST transition offset delta (e.g., `America/New_York` `2026-03-08 02:30` -> `03:30 EDT`).
- **Fall-back ambiguous local wall time:** When a local wall-clock time occurs twice during a backward transition, deterministically select `fold=0` (the first occurrence, before clocks fall back).
- **Timezone immutability:** Evaluation always uses the schedule's persisted `pm_schedules.timezone` snapshot; subsequent Core location/organization timezone edits do not silently rewrite active schedule recurrence.

### DG-4 — Grouped Occurrence Due Timestamp & Immutable Membership

- One evaluation pass per active asset schedule groups all due, active checkpoint rules that have no open occurrence (`next_due_at <= evaluation_time`) into a single asset-level `pm.schedule_occurrences` row (`PMO-000001`).
- `ScheduleOccurrence.due_at = MIN(rule.next_due_at)` across the grouped due rules — never overwritten with `evaluated_at`.
- Each `pm.occurrence_checkpoint_rules` row snapshots immutable checkpoint metadata (`template_checkpoint_id`, `template_group_id`, `checkpoint_code_snapshot`, `group_name_snapshot`, `checkpoint_title_snapshot`, `response_type_snapshot`, `is_required_snapshot`, `photo/video/document_evidence_policy`, `frequency_type`, `interval_value`, `interval_unit`, `display_order`) alongside its own exact `rule_due_at`.
- **Single-open-occurrence invariant:** Enforced both in application logic and at PostgreSQL level via partial unique index `uq_occ_cp_rules_single_open_per_rule` on `(schedule_checkpoint_rule_id) WHERE is_open = TRUE`, with `ON DELETE RESTRICT` on `schedule_checkpoint_rule_id`.

### DG-5 — Batch-Level Resume Permission & Approved D9 Catch-Up

- Implemented endpoint: `POST /api/v1/pm/assignments/{batch_id}/resume`.
- Protected by dedicated Core permission `pm.assignments.resume` (seeded in Core migration `0033`, granted explicitly to `ADMIN` and `MANAGER`, excluded from `SUPERVISOR` and `TECHNICIAN`).
- Schedule-level `/pause` and `/resume` endpoints remain explicitly deferred out of Phase 3.
- **D9 Catch-Up Policy:**
  - Locking order: lock batch `FOR UPDATE`, then lock child schedules deterministically ordered by `PmSchedule.id ASC FOR UPDATE`.
  - On resume (or evaluator wake-up after extended downtime), at most **one** current overdue catch-up occurrence is created per asset schedule for overdue rules without an open occurrence.
  - Missed intermediate cycles beyond the single retained overdue cycle are counted in O(1) bounded arithmetic (zero unbounded loops) and durably recorded in `pm.schedule_skipped_cycles` (`reason = PAUSED_RECOVERY` or `DOWNTIME_CATCHUP`) without creating historical backlog bursts, deleting prior occurrences, or mutating any Work Orders.

### DG-6 — Transactional Outbox Staging Boundary (No RabbitMQ Publishing in Phase 3)

- When an occurrence is created, `pm-scheduler` stages a `pm.occurrence.created.v1` event row in `pm.outbox_events` (`status = PENDING`) inside the **exact same PostgreSQL transaction** as `pm.schedule_occurrences`, `pm.occurrence_checkpoint_rules`, and `pm.schedule_skipped_cycles`.
- The payload conforms to the MaintOps `EventEnvelope` contract (`event_id`, `event_type`, `schema_version`, `occurred_at`, `producer = "pm-scheduler"`, `correlation_id`, `organization_id`, `aggregate_type = "pm_occurrence"`, `aggregate_id`, `payload`).
- RabbitMQ publishing, `aio-pika`, `pm-scheduler-outbox-publisher`, `cmms_messaging` network attachment, `pm.inbox_events`, and `pm.work_order.create.requested.v1` are explicitly deferred to Phase 4.

### DG-7 — Persisted-Only Calendar/Agenda Response Semantics & Legacy Location Backfill

- `GET /api/v1/pm/calendar` requires `start_date` and `end_date` (maximum span 366 days) and returns **only**:
  1. Persisted `pm.schedule_occurrences` rows (`item_type = "OCCURRENCE"`).
  2. Persisted active `pm.schedule_checkpoint_rules.next_due_at` entries (`item_type = "SCHEDULED_RULE_DUE"`) for active rules that do **not** already belong to an open occurrence.
- Zero speculative or projected future occurrences are fabricated on the fly.
- **Location Snapshot & Legacy Handling:**
  - New schedules persist `pm_schedules.location_id_snapshot` at assignment validation/creation time.
  - For pre-Phase-3 legacy schedules with `location_id_snapshot IS NULL`, `pm-scheduler` resolves asset locations via Core `POST /internal/pm/resolve-asset-locations` (using the caller's authorized context) and lazily persists non-null `location_id_snapshot` values before applying `location_id` subtree filtering and `SUPERVISOR` scope filtering.

---

## Rolling Completion Advancement Boundary (Phase 3 vs. Phase 4)

- **Phase 3 (`pm-scheduler` internal domain/service only):** Implements `PmEvaluationService.advance_rules_for_occurrence_completion(...)`, advancing `next_due_at = qualifying_completion_at + interval` **only** for the checkpoint rules included in that completed occurrence, setting `is_open = FALSE` on those membership rows, transitioning the occurrence to `COMPLETED`, and recomputing `pm_schedules.next_evaluation_due_at`. No public HTTP endpoint exposes completion advancement in Phase 3.
- **Phase 4 (`main-backend` + `pm-scheduler`):** Connects Core Work Order creation (`pm.work_order.create.requested.v1`), RabbitMQ outbox publisher, `pm.inbox_events`, and qualifying Core Work Order completion events (`VERIFIED` when verification is required, else `CLOSED`) to invoke `advance_rules_for_occurrence_completion(...)`.

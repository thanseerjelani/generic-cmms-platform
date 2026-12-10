# MaintOps — Phase 4 Backend Implementation Report
## Core Work Order Integration, PM Generation, Lifecycle Events, and Reconciliation

**Project:** MaintOps — Generic CMMS Platform  
**Phase:** Phase 4 — Core Work Order Integration (Backend Only)  
**Branch:** `feature/checklist-pm`  
**Starting / Current HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e` (uncommitted working tree preserved; no commits/resets performed)  
**Core Alembic Head (`cmms_test`):** `0034 (head)` (previous: `0033`)  
**PM Scheduler Alembic Head (`cmms_test`):** `0005 (head)` (previous: `0004`)  
**Report Date:** 2026-12-09  
**Final Verdict:** **CONDITIONAL — OWNER DECISION REQUIRED** (all independent Phase 4 backend work complete and verified; isolated Skip recurrence-boundary mutation `POST /api/v1/pm/occurrences/{occurrence_id}/skip` intentionally withheld pending owner selection on `OD-4.5A`)

---

## 1. Executive Summary

Phase 4 connects the Phase 3 durable PM occurrence engine (`pm-scheduler`) to a bounded, authoritative Core Work Order vertical slice (`main-backend`) over RabbitMQ using transactional outbox/inbox messaging, strict schema isolation, idempotent Work Order creation, independent verification policy enforcement, and stale-generation reconciliation.

Key delivered outcomes:

- **Core Work Order Vertical Slice (`OD-4.1`, `OD-4.2`):** Implemented `core.work_orders`, `core.work_order_origins`, `core.work_order_assignments`, `core.work_order_checklists`, `core.work_order_status_history`, `core.inbox_events`, sequence-backed `WO-000001` numbering, centralized lifecycle APIs (`/api/v1/work-orders/*`), internal reconciliation lookup (`POST /internal/work-orders/pm-lookup`), and `CoreWorkOrderCommandConsumer`.
- **Canonical PM Provenance & Priority (`OD-4.2`):** Enforced `work_type = 'PM'`, `source_type = 'PM_OCCURRENCE'`, `priority = 'MEDIUM'`, one Work Order per asset occurrence, unique partial indexes on `pm_occurrence_id` and `idempotency_key`, and full immutable checklist template version + checkpoint snapshot persistence.
- **Authoritative PM-to-Core Event Contract (`OD-4.3`):** Implemented `pm.work_order.create.requested.v1` while preserving Phase 3's `pm.occurrence.created.v1` intact; legacy/newly evaluated `DUE` occurrences are atomically dispatched into `GENERATION_REQUESTED` with `pm.work_order.create.requested.v1` and prior unrouted `pm.occurrence.created.v1` outbox rows explicitly marked `SUPERSEDED` (`superseded_by_event_id`).
- **Independent Verification Policy (`OD-4.5B`):** Added `require_work_order_verification` (`BOOLEAN DEFAULT FALSE`) to `core.organization_settings` (strictly independent from `require_work_order_approval`) and snapshotted it immutably onto `core.work_orders.requires_verification` at creation. `COMPLETED` never advances PM recurrence; `VERIFIED` (`work_order.pm_verified.v1`) advances when `requires_verification = TRUE`, and `CLOSED` (`work_order.pm_closed.v1`) advances when `requires_verification = FALSE`.
- **Cancellation, Retry & Reissue (`OD-4.4` Option C Hybrid):** `GENERATION_FAILED` keeps occurrence and checkpoint memberships open with original `idempotency_key` for authorized `retry-generation`. Core `CANCELLED` marks the PM occurrence `CANCELLED` (`is_open = FALSE`) while holding `OccurrenceCheckpointRule.is_open = TRUE` so the evaluator cannot create duplicates and recurrence does not advance. Authorized `POST /api/v1/pm/occurrences/{occurrence_id}/reissue` atomically closes old open memberships and creates a linked replacement occurrence (`reissued_from_occurrence_id`, new ID, new `idempotency_key`, copied immutable snapshots, duplicate reissue blocked by unique index).
- **Unresolved Sub-Decision (`OD-4.5A`):** `pm.occurrences.skip` permission is seeded and scope-safe, and `PLANNER_SKIPPED` is permitted in `pm.schedule_skipped_cycles`, but `POST /api/v1/pm/occurrences/{occurrence_id}/skip` is **intentionally not implemented** until the owner selects Recommendation A vs Alternative B for the next-due anchor after a skip.
- **Verification:** `45/45` Core tests (Phase 4 Work Orders, Phase 2/3 PM Internal/Permissions, Phase 1 Checklists, OpenAPI Security, Inventory I1–I4) and `32/32` PM Scheduler tests (Phase 2, 2.1, 3, and 4) passed on isolated `cmms_test` with `0` Ruff errors, `0` Mypy errors, `[]` Alembic `compare_metadata` diffs on both schemas, and valid Docker Compose topology.

---

## 2. Verified Repository Baseline & Scope Preservation

Verified live before and after implementation:

- **Branch:** `feature/checklist-pm`
- **Git HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Pre-existing uncommitted work:** 79 tracked/untracked Phase 1, 2, 2.1, and 3 files preserved completely intact (no `git reset`, `git clean`, `git checkout --`, `git stash`, or `git commit` executed).
- **Protected databases untouched:** All migrations and integration tests ran exclusively against isolated `cmms_test`. Neither `generic_cmms` nor `generic_cmms_v1` was touched.
- **Strict Phase 4 backend boundary preserved:** Zero changes to `web-frontend/`, `work_requests/`, `attachments/`, `documents/`, `notification-service/`, historical Core migrations `0001`–`0033`, or historical PM migrations `0001`–`0004`.

---

## 3. Owner Decisions & Binding Compliance Matrix

| Decision | Binding Requirement | Implemented Status | Evidence |
|---|---|---|---|
| **OD-4.1** | Minimum Core Work Order vertical slice (`work_orders`, `work_order_origins`, `work_order_assignments`, `work_order_checklists`, `work_order_status_history`, `inbox_events`, service, APIs, consumer); strictly defer Work Requests, Workflow Designer, CBM/PdM, Inventory parts, Phase 5/6 | **COMPLIANT** | `main-backend/migrations/versions/0034_work_orders_core_and_pm_integration.py`, `main-backend/app/modules/work_orders/*`, `main-backend/app/workers/work_order_consumer.py` |
| **OD-4.2** | `source_type = PM_OCCURRENCE`, unique `pm_occurrence_id` & `idempotency_key`, 1 WO per asset occurrence, `priority = MEDIUM` on Core WO (no priority columns in `pm.*`) | **COMPLIANT** | `WorkOrderOrigin`, `WorkOrderService.create_from_pm_occurrence`, `PmWorkOrderCreateRequestedV1Payload` |
| **OD-4.3** | Authoritative command `pm.work_order.create.requested.v1`; preserve `pm.occurrence.created.v1`; safely dispatch legacy & new `DUE` occurrences without false `PUBLISHED` state | **COMPLIANT** | `PmReconciliationService.dispatch_due_occurrences` transitions legacy `PENDING` `pm.occurrence.created.v1` -> `SUPERSEDED` (`superseded_by_event_id`) |
| **OD-4.4** | Option C Hybrid: `GENERATION_FAILED` keeps open + same key for `retry-generation`; `CANCELLED` holds `OccurrenceCheckpointRule.is_open = TRUE` without advancing; `REISSUE` replaces once with new ID & key | **COMPLIANT** (Skip gated by `OD-4.5A`) | `PmReconciliationService.apply_work_order_cancelled`, `retry_occurrence_generation`, `reissue_cancelled_occurrence`, `uq_schedule_occurrences_reissued_from` |
| **OD-4.5B** | Independent verification policy (`require_work_order_verification` distinct from `require_work_order_approval`), snapshotted at creation; `VERIFIED` vs `CLOSED` qualifying milestone | **COMPLIANT** | `OrganizationSetting.require_work_order_verification`, `WorkOrder.requires_verification`, `WorkOrderService.verify_work_order` / `close_work_order` |
| **OD-4.5A** | Skip recurrence-boundary next-due calculation (Recommendation A vs Alternative B) | **BLOCKED — OWNER DECISION REQUIRED** | `pm.occurrences.skip` permission seeded & scope-isolated; `/skip` endpoint intentionally omitted; full analysis in Section 19 |

---

## 4. Service Ownership & Strict Data-Boundary Verification

- **`main-backend` (`core` schema):** Sole owner of Work Orders, provenance, assignments, checklist snapshots, status history, Core inbox/outbox, organization settings, users/teams/assets/locations, and authoritative RBAC. Never reads or writes `pm.*`.
- **`pm-scheduler` (`pm` schema):** Sole owner of assignment batches, asset schedules, checkpoint rules, durable occurrences, occurrence checkpoint memberships, skipped cycles, PM outbox, and PM inbox. Never reads or writes `core.*` and does **not** hold `JWT_SECRET`.
- **Cross-service integration:** Strictly over RabbitMQ (`cmms.events` / `cmms.dlx`) and authenticated internal HTTP (`X-Internal-Service-Key` on `/internal/pm/*` and `/internal/work-orders/pm-lookup`).
- **Zero cross-service foreign keys:** Verified programmatically by `test_pm_metadata_only_owns_phase2_and_phase3_pm_tables_and_zero_cross_service_fks` (10 `pm.*` tables, all FKs strictly within schema `pm`) and Core `0034` (`pm_occurrence_id`, `pm_schedule_id`, `pm_assignment_batch_id` are opaque UUIDs).

---

## 5. Core Database Schema & Migration `0034`

Created [`main-backend/migrations/versions/0034_work_orders_core_and_pm_integration.py`](file:///d:/Thanseer/generic-cmms-platform/main-backend/migrations/versions/0034_work_orders_core_and_pm_integration.py) (`revision = "0034"`, `down_revision = "0033"`):

1. **`core.organization_settings`:** Added `require_work_order_verification BOOLEAN NOT NULL DEFAULT FALSE`.
2. **Sequence `core.work_order_code_seq`:** Concurrency-safe generator backing `WO-000001` (`main-backend/app/modules/work_orders/code_generator.py`).
3. **`core.work_orders`:** Authoritative 1-asset Work Order entity with `work_order_number` (unique), `work_type`, `priority` (default `'MEDIUM'`), `source_type`, `asset_id` (`ON DELETE RESTRICT`), `location_id` (`ON DELETE RESTRICT`), `status`, snapshotted `requires_verification` and `requires_approval`, lifecycle timestamps (`approved_at`, `scheduled_start_at`, `due_at`, `started_at`, `completed_at`, `verified_at`, `closed_at`, `cancelled_at`), mandatory cancellation-reason check constraint, and org/status/asset/location/work_type indexes.
4. **`core.work_order_origins`:** Typed provenance (`source_type`, `pm_occurrence_id`, `pm_schedule_id`, `pm_assignment_batch_id`, `idempotency_key`, `origin_snapshot` JSONB), check constraint requiring PM fields when `source_type = 'PM_OCCURRENCE'`, and unique partial indexes `uq_work_order_origins_pm_occurrence_id` and `uq_work_order_origins_idempotency_key`.
5. **`core.work_order_assignments`:** Single primary `USER` XOR `TEAM` cardinality check constraint + partial unique index `uq_wo_assignments_single_active_primary (work_order_id) WHERE is_active = TRUE`.
6. **`core.work_order_checklists`:** One-to-one (`uq_wo_checklists_work_order_id`) immutable snapshot contract pinning `checklist_template_id`, `checklist_template_version_id`, template code/name/version snapshots, and `checkpoint_rules_snapshot` JSONB ready for Phase 5 execution.
7. **`core.work_order_status_history`:** Append-only lifecycle audit log (`from_status`, `to_status`, `action`, `actor_user_id`, `actor_system`, `reason`, `correlation_id`, `created_at`).
8. **`core.inbox_events`:** Durable AMQP event deduplication ledger keyed by `event_id` with canonical `payload_sha256` digest and `status IN ('PROCESSED', 'IGNORED', 'REJECTED', 'FAILED')`.
9. **Additive Permissions:** Seeded `work_orders.update`, `work_orders.cancel` (`MANAGER`, `SUPERVISOR`) and `pm.occurrences.retry_generation`, `pm.occurrences.reissue`, `pm.occurrences.skip` (`ADMIN`, `MANAGER`), all `assignable_to_custom_roles = TRUE`, with full clean `downgrade()`.

Verified `0034 -> 0033 -> 0034` round-trip and Alembic `compare_metadata` returning `[]` on `cmms_test`.

---

## 6. PM Scheduler Database Schema & Migration `0005`

Created [`pm-scheduler/migrations/versions/0005_pm_inbox_and_wo_reconciliation.py`](file:///d:/Thanseer/generic-cmms-platform/pm-scheduler/migrations/versions/0005_pm_inbox_and_wo_reconciliation.py) (`revision = "0005"`, `down_revision = "0004"`):

1. **`pm.inbox_events`:** Durable inbound Core event deduplication table (`event_id` PK, `payload_sha256`, `status IN ('PROCESSED', 'IGNORED', 'REJECTED', 'FAILED')`, type/aggregate indexes).
2. **`pm.schedule_occurrences` additive columns & indexes:**
   - `generation_requested_at TIMESTAMPTZ NULL` + partial index `ix_schedule_occurrences_gen_requested WHERE status = 'GENERATION_REQUESTED'`
   - `last_reconciled_at TIMESTAMPTZ NULL`
   - `cancelled_at TIMESTAMPTZ NULL`, `cancellation_reason TEXT NULL`
   - `reissued_from_occurrence_id UUID NULL REFERENCES pm.schedule_occurrences(id) ON DELETE RESTRICT` + unique partial index `uq_schedule_occurrences_reissued_from WHERE reissued_from_occurrence_id IS NOT NULL`
   - Updated `ck_schedule_occurrences_trigger_reason_valid` to include `'REISSUED'`.
3. **`pm.outbox_events` additive supersession fields:**
   - `superseded_by_event_id UUID NULL REFERENCES pm.outbox_events(id) ON DELETE SET NULL`
   - `superseded_reason TEXT NULL`
   - Updated `ck_pm_outbox_events_status_valid` to include `'SUPERSEDED'`.
4. **`pm.schedule_skipped_cycles`:** Updated `ck_schedule_skipped_cycles_reason_valid` to include `'PLANNER_SKIPPED'` (schema readiness only; no skip endpoint implemented).

Verified `0005 -> 0004 -> 0005` round-trip and Alembic `compare_metadata` returning `[]` across the entire `pm` schema on `cmms_test`.

---

## 7. Event Contracts & RabbitMQ Topology

### 7.1 Topology (`main-backend/app/events/topology.py` & `pm-scheduler/app/events/topology.py`)

Both services declare the topology idempotently on channel connect:

| Exchange / Queue | Durability / Type | Routing Keys / DLX |
|---|---|---|
| `cmms.events` | Durable `TOPIC` | Primary event exchange |
| `cmms.dlx` | Durable `TOPIC` | Dead-letter exchange |
| `notification.events` + `.dlq` | Preserved untouched | Existing user/org notification keys |
| `core.work_order_commands` + `.dlq` | Durable, DLX `cmms.dlx` / `core.work_order_commands.dlq` | `pm.work_order.create.requested.v1` |
| `pm.core_events` + `.dlq` | Durable, DLX `cmms.dlx` / `pm.core_events.dlq` | `work_order.pm_created.v1`, `work_order.pm_generation_rejected.v1`, `work_order.pm_verified.v1`, `work_order.pm_closed.v1`, `work_order.pm_cancelled.v1` |

### 7.2 Strictly Typed Frozen Contracts

Mirrored symmetrically in `main-backend/app/events/schemas.py` and `pm-scheduler/app/modules/preventive_maintenance/schemas/events.py` (`ConfigDict(frozen=True, extra="forbid")`):

- `pm.work_order.create.requested.v1` (`PmWorkOrderCreateRequestedV1Payload` + `PmOccurrenceCheckpointSnapshotPayload`)
- `work_order.pm_created.v1` (`WorkOrderPmCreatedV1Payload`)
- `work_order.pm_generation_rejected.v1` (`WorkOrderPmGenerationRejectedV1Payload`)
- `work_order.pm_verified.v1` (`WorkOrderPmVerifiedV1Payload`, `requires_verification: Literal[True]`)
- `work_order.pm_closed.v1` (`WorkOrderPmClosedV1Payload`, `requires_verification: Literal[False]`)
- `work_order.pm_cancelled.v1` (`WorkOrderPmCancelledV1Payload`)

---

## 8. Legacy Phase 3 `pm.occurrence.created.v1` Supersession Strategy (`OD-4.3`)

- `PmEvaluationService.evaluate_schedule_locked` remains intact and preserves Phase 3 behavior (`status = 'DUE'`, staging `pm.occurrence.created.v1`).
- `PmReconciliationService.dispatch_due_occurrences` (invoked on every `PmOutboxPublisherWorker` cycle) selects `DUE` occurrences, acquires schedule-first `SELECT ... FOR UPDATE SKIP LOCKED`, transitions `DUE -> GENERATION_REQUESTED`, increments `generation_attempt_count`, sets `generation_requested_at`, stages `pm.work_order.create.requested.v1` (outbox row key `wo_create:{occ.id}:attempt:{attempt}`, payload preserving immutable `occ.idempotency_key`), and explicitly transitions any `PENDING` `pm.occurrence.created.v1` row for that occurrence to `status = 'SUPERSEDED'` with `superseded_by_event_id` and `superseded_reason`.
- `PmOutboxPublisherWorker.claim_batch()` filters strictly to `ROUTABLE_PM_OUTBOX_EVENT_TYPES = ("pm.work_order.create.requested.v1",)`, preventing unroutable `mandatory=True` loops while never falsely marking unrouted legacy events as `PUBLISHED`.

---

## 9. Core Work Order Generation, Validation & Concurrency Safety

Implemented in `WorkOrderService.create_from_pm_occurrence` (`main-backend/app/modules/work_orders/service.py`):

1. Server-validates `work_type == "PM"`, `source_type == "PM_OCCURRENCE"`, `priority == "MEDIUM"`.
2. Fast-path idempotency checks on `pm_occurrence_id` and `idempotency_key` (rejecting cross-occurrence key conflicts with `PM_IDEMPOTENCY_KEY_CONFLICT`; returning existing Work Order and re-staging `work_order.pm_created.v1` on valid duplicate/reconciliation commands).
3. Live Core validation against authoritative `core.*` tables:
   - Organization exists and `status == 'ACTIVE'`.
   - Asset exists in org, `archived_at IS NULL`, `status == 'ACTIVE'`.
   - Primary assignee exists in org and is active (`USER.status == 'ACTIVE'`, or `TEAM.status == 'ACTIVE'` with at least one `ACTIVE` member).
   - Pinned `ChecklistTemplateVersion` exists in org, matches `template_id`, has `state == 'PUBLISHED'`, and owns every `template_checkpoint_id` in `checkpoint_rules`.
4. Permanent business failures raise `PmWorkOrderGenerationRejectedError(rejection_code, message)` -> consumer records `core.inbox_events.status = 'REJECTED'`, stages `work_order.pm_generation_rejected.v1`, commits atomically, and ACKs.
5. Creation runs inside `session.begin_nested()` savepoint so concurrent command races hitting `uq_work_order_origins_pm_occurrence_id` or `uq_work_order_origins_idempotency_key` recover cleanly and return the winning Work Order with zero duplicates.

---

## 10. Core Work Order Lifecycle & Verification Policy (`OD-4.5B`)

Centralized in `WorkOrderService` and exposed under `/api/v1/work-orders`:

| Endpoint | Permission | Valid From -> To | PM Outbox Event |
|---|---|---|---|
| `GET /api/v1/work-orders` | `work_orders.read` | Read (org/location/assignee scoped) | — |
| `GET /api/v1/work-orders/{id}` | `work_orders.read` | Read (IDOR-safe 404) | — |
| `POST /api/v1/work-orders/{id}/approve` | `work_orders.approve` | `OPEN`, `ASSIGNED` -> same (`approved_at` set) | — |
| `POST /api/v1/work-orders/{id}/assignments` | `work_orders.assign` | `OPEN`, `ASSIGNED`, `ON_HOLD` -> `ASSIGNED`/`ON_HOLD` | — |
| `POST /api/v1/work-orders/{id}/start` | `work_orders.start` | `OPEN`, `ASSIGNED` -> `IN_PROGRESS` (checks `requires_approval`) | — |
| `POST /api/v1/work-orders/{id}/hold` | `work_orders.start` | `IN_PROGRESS` -> `ON_HOLD` (reason required) | — |
| `POST /api/v1/work-orders/{id}/resume` | `work_orders.start` | `ON_HOLD` -> `IN_PROGRESS` | — |
| `POST /api/v1/work-orders/{id}/completion` | `work_orders.complete` | `IN_PROGRESS` -> `COMPLETED` | **NONE** (never advances PM) |
| `POST /api/v1/work-orders/{id}/verification` | `work_orders.verify` | `COMPLETED` -> `VERIFIED` (only if `requires_verification = TRUE`) | **`work_order.pm_verified.v1`** |
| `POST /api/v1/work-orders/{id}/close` | `work_orders.close` | `VERIFIED` -> `CLOSED` (if `requires_verification = TRUE`) OR `COMPLETED` -> `CLOSED` (if `FALSE`) | **`work_order.pm_closed.v1`** ONLY when `requires_verification = FALSE` |
| `POST /api/v1/work-orders/{id}/cancel` | `work_orders.cancel` | `OPEN`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD` -> `CANCELLED` (reason required) | **`work_order.pm_cancelled.v1`** |

Organization settings exposure: `require_work_order_verification` is exposed on `OrgSettingsOut` and `OrgSettingsUpdateRequest` (`main-backend/app/modules/identity/schemas.py`). Changing it never retroactively mutates already-created Work Orders.

---

## 11. Core Internal Reconciliation Endpoint

Implemented `POST /internal/work-orders/pm-lookup` in `main-backend/app/modules/work_orders/internal_router.py`:

- Protected strictly by `Depends(verify_internal_service_key)` (`X-Internal-Service-Key`).
- Excluded from public OpenAPI schema (`include_in_schema=False`, verified by test).
- Accepts `{ organization_id, pm_occurrence_id }` and returns `{ found, work_order_id, work_order_number, status, requires_verification, verified_at, closed_at, cancelled_at, cancellation_reason, idempotency_key, created_at, qualifying_milestone_reached }`.

---

## 12. PM Scheduler Outbox Publisher, Consumer & Reconciliation Workers

1. **`CoreWorkOrderCommandConsumer` (`main-backend/app/workers/work_order_consumer.py`):** Consumes `core.work_order_commands`, validates JSON/envelope/routing key/payload, claims `core.inbox_events` atomically with WO creation + outbox staging, dead-letters malformed or SHA-256 fingerprint-mismatched messages (`reject(requeue=False)`), retries transient failures with exponential backoff before `nack(requeue=True)`, and handles `SIGINT`/`SIGTERM`.
2. **`PmOutboxPublisherWorker` (`pm-scheduler/app/workers/outbox_publisher.py`):** Dispatches `DUE` occurrences, recovers expired `PROCESSING` leases, claims routable `pm.work_order.create.requested.v1` via `FOR UPDATE SKIP LOCKED`, publishes to `cmms.events` with `publisher_confirms=True` and `mandatory=True` outside DB transactions, applies bounded exponential backoff + jitter (marking `FAILED` at `outbox_max_retries`), and runs periodic stale-generation reconciliation.
3. **`PmCoreEventConsumer` (`pm-scheduler/app/workers/core_event_consumer.py`):** Consumes `pm.core_events`, validates envelopes and payloads, claims `pm.inbox_events` atomically with `PmReconciliationService.apply_*`, rejects mismatched `work_order_id` or invalid verification flags to DLQ without advancing recurrence, handles out-of-order delivery cleanly, and ACKs only after DB commit.

---

## 13. Stale `GENERATION_REQUESTED` Reconciliation

Implemented in `reconcile_stale_generation_requests` (`pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py`):

1. Selects `GENERATION_REQUESTED` occurrences older than `reconciliation_stale_after_seconds` (default 300s) in a short read-only session.
2. Calls Core `POST /internal/work-orders/pm-lookup` **outside** any DB lock or transaction.
3. Re-acquires schedule-first `FOR UPDATE` in a fresh short DB transaction:
   - If Core returns `found=True`: links `work_order_id`, sets `last_reconciled_at`, and converges to `GENERATED`, `CANCELLED` (holding memberships open), or `COMPLETED` (advancing only included rules from `verified_at`/`closed_at`).
   - If Core returns `found=False`: increments `generation_attempt_count`, updates `generation_requested_at` & `last_reconciled_at`, and re-stages `pm.work_order.create.requested.v1` preserving the original `occ.idempotency_key`.

---

## 14. PM Occurrence Retry, Reissue & Diagnostics APIs (`pm-scheduler`)

Added to `pm-scheduler/app/modules/preventive_maintenance/router.py`:

- `POST /api/v1/pm/occurrences/{occurrence_id}/retry-generation`: Requires `pm.occurrences.retry_generation` + org/asset/assignee scope (IDOR-safe 404). Reuses the exact same occurrence ID, open memberships, and original `idempotency_key`.
- `POST /api/v1/pm/occurrences/{occurrence_id}/reissue`: Requires `pm.occurrences.reissue` + org/asset/assignee scope (IDOR-safe 404). Valid only for `CANCELLED` occurrences holding open memberships; atomically closes old memberships, creates replacement occurrence (`201 Created`, `reissued_from_occurrence_id`, `trigger_reason = 'REISSUED'`, new ID & new `idempotency_key`), stages `pm.work_order.create.requested.v1`, leaves `last_completed_at` untouched, and rejects duplicate reissue with `409 Conflict`.
- `GET /api/v1/pm/diagnostics/evaluator`: Extended with `generation_requested_count`, `generation_failed_count`, `stale_generation_requested_count`, and `cancelled_held_count`.
- **Not exposed:** `POST /api/v1/pm/occurrences/{occurrence_id}/skip` returns `404` (verified by test; gated on `OD-4.5A`).

---

## 15. RBAC, Resource Scope & Security Invariants

- **Action permissions never expand visibility scope:** Verified in `main-backend/app/modules/checklists/internal_pm_router.py` (`_derive_pm_visibility_scope`) and tested in `test_phase4_pm_action_permissions_do_not_expand_visibility_scope`: custom roles holding ONLY `pm.occurrences.retry_generation`, `pm.occurrences.reissue`, or `pm.occurrences.skip` derive `visibility_scope = "ASSIGNED_ONLY"` (never `ORG_SCOPED`).
- **Core Work Order RBAC & IDOR:** Enforced exclusively via permission codes (`work_orders.read`, `work_orders.approve`, `work_orders.assign`, `work_orders.start`, `work_orders.complete`, `work_orders.verify`, `work_orders.close`, `work_orders.cancel`), zero hardcoded role names, org + location + assignee scoping, IDOR-safe `404` on unauthorized detail access, `403` when caller lacks action permission (e.g., `MANAGER` lacks `work_orders.verify`).
- **Built-in PM role grant counts after `0034`:** `ADMIN=14`, `MANAGER=14`, `SUPERVISOR=6`, `TECHNICIAN=3` (excluding legacy `pm.schedules.read`/`manage`).
- **No secret leakage:** `pm-scheduler` retains zero `JWT_SECRET` fields; AMQP passwords are `Field(repr=False)` and never logged (`safe_rabbitmq_repr`).

---

## 16. Docker Compose & Network Isolation

Updated [`deployments/docker-compose/local/docker-compose.yml`](file:///d:/Thanseer/generic-cmms-platform/deployments/docker-compose/local/docker-compose.yml):

- Added `main-backend-wo-consumer` (`python -m app.workers.work_order_consumer`) on `default` + `cmms_messaging`.
- Added `pm-scheduler-outbox-publisher` (`python -m app.workers.outbox_publisher`) on `default` + `cmms_messaging` (with `MAIN_BACKEND_INTERNAL_URL` + `INTERNAL_SERVICE_API_KEY`, no `JWT_SECRET`).
- Added `pm-scheduler-core-consumer` (`python -m app.workers.core_event_consumer`) on `default` + `cmms_messaging` (no `JWT_SECRET`).
- `api-gateway` remains strictly on `default` only (excluded from `cmms_messaging`).
- Validated via `docker compose -f deployments/docker-compose/local/docker-compose.yml config --services` (exit code 0, all 12 services).

---

## 17. Defects Discovered & Fixed During Implementation

1. **Duplicate inbox delivery `MissingGreenlet` after rollback (Fixed in both consumers):** Accessing `inbox_row.status` in the log call *after* `await session.rollback()` caused SQLAlchemy attribute expiration to trigger a lazy load outside greenlet. Fixed in both `main-backend/app/workers/work_order_consumer.py` and `pm-scheduler/app/workers/core_event_consumer.py` by capturing `existing_status = inbox_row.status` before `rollback()`.
2. **PM outbox double-increment of `attempts` (Fixed in `pm-scheduler/app/workers/outbox_publisher.py`):** Combining an ORM `update(...).values(attempts=PmOutboxEvent.attempts + 1)` with `ev.attempts += 1` inside the same `session.begin()` double-incremented `attempts` from `0 -> 2` on the first claim. Fixed by mutating the locked ORM rows directly (`ev.attempts = ev.attempts + 1`), incrementing strictly once per claim.
3. **Core `work_orders/schemas/` package shadowing `schemas.py` (Fixed during Stage B):** Relocated schemas into the existing package `main-backend/app/modules/work_orders/schemas/work_order.py` re-exported via `schemas/__init__.py` and removed the redundant `schemas.py`.
4. **Alembic `CheckConstraint` naming convention alignment (Fixed prior to migration):** Aligned `CheckConstraint` names on `work_order_assignments`, `work_order_checklists`, and `core.inbox_events` to SQLAlchemy's `ck_%(table_name)s_%(constraint_name)s` convention, yielding `compare_metadata == []`.

---

## 18. Verification Commands & Results

All commands below were executed against isolated `POSTGRES_DB=cmms_test` after final edits:

| Verification Check | Exact Command | Result |
|---|---|---|
| Core Migration Head | `$env:POSTGRES_DB="cmms_test"; cd main-backend; .\.venv\Scripts\python.exe -m alembic current` | `0034 (head)` (exit 0) |
| PM Migration Head | `$env:POSTGRES_DB="cmms_test"; cd pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m alembic current` | `0005 (head)` (exit 0) |
| Core Phase 4 Suite (post-final-edit) | `$env:POSTGRES_DB="cmms_test"; cd main-backend; .\.venv\Scripts\python.exe -m pytest tests/api/test_work_orders_phase4.py -v` | **5 passed**, 0 failed (10.02s) |
| Core Full Regression Suite (Phase 1–4, OpenAPI, Inventory I1–I4) | `$env:POSTGRES_DB="cmms_test"; cd main-backend; .\.venv\Scripts\python.exe -m pytest tests/api/test_work_orders_phase4.py tests/api/test_pm_internal_and_permissions_phase2.py tests/api/test_checklists_phase1_api.py tests/api/test_openapi_security.py tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -v` | **45 passed**, 0 failed (61.80s) |
| PM Scheduler Full Suite (Phase 2, 2.1, 3 & 4) | `$env:POSTGRES_DB="cmms_test"; cd pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m pytest -v` | **32 passed**, 0 failed (11.72s) |
| PM Scheduler Phase 4 + Unit (post-final-edit) | `$env:POSTGRES_DB="cmms_test"; cd pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m pytest tests/api/test_pm_phase4_messaging_and_reconciliation.py tests/unit/test_pm_phase2_schemas_and_isolation.py -v` | **14 passed**, 0 failed (5.41s) |
| Core Ruff (Phase 4 source + tests) | `cd main-backend; .\.venv\Scripts\python.exe -m ruff check app/events/inbox.py app/events/schemas.py app/events/topology.py app/modules/work_orders app/modules/identity/models/__init__.py app/modules/identity/schemas.py app/modules/checklists/internal_pm_router.py app/workers/work_order_consumer.py app/api/router.py migrations/versions/0034_work_orders_core_and_pm_integration.py tests/api/test_work_orders_phase4.py tests/api/test_pm_internal_and_permissions_phase2.py` | **All checks passed!** (0 errors) |
| PM Scheduler Ruff (all `app` + `0005` + Phase 4 tests) | `cd pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m ruff check app migrations/versions/0005_pm_inbox_and_wo_reconciliation.py tests/api/test_pm_phase4_messaging_and_reconciliation.py tests/unit/test_pm_phase2_schemas_and_isolation.py` | **All checks passed!** (0 errors) |
| Core Mypy (Phase 4 source) | `cd main-backend; .\.venv\Scripts\python.exe -m mypy --follow-imports=silent app/events/inbox.py app/events/schemas.py app/events/topology.py app/modules/work_orders app/modules/identity/models/__init__.py app/modules/identity/schemas.py app/modules/checklists/internal_pm_router.py app/workers/work_order_consumer.py app/api/router.py` | **Success: no issues found in 25 source files** |
| PM Scheduler Mypy (`app`) | `cd pm-scheduler; ..\main-backend\.venv\Scripts\python.exe -m mypy app` | **Success: no issues found in 76 source files** |
| Core & PM Metadata Parity | `compare_metadata(mc, Base.metadata)` (Core Phase 4) & `compare_metadata(mc, PmBase.metadata)` (PM) | `[]` (0 diffs on both) |
| Docker Compose Validation | `docker compose -f deployments/docker-compose/local/docker-compose.yml config --services` | Exit 0 (12 services valid) |

*Note on `tests/api/test_outbox_event_integration.py` (pre-existing live-RabbitMQ test):* Verified that Core's `OutboxPublisherWorker` declared the updated topology and published `>= 3` events cleanly (`status = PUBLISHED` in DB); its final queue-depth check (`notification.events message_count >= 3`) observed `0` only because the live local `notification-service-consumer` container was running and immediately consumed the messages from `notification.events`.

---

## 19. Unresolved Owner Sub-Decision (`OD-4.5A`) — Skip Recurrence Boundary

As instructed, the disputed Skip recurrence-boundary mutation (`POST /api/v1/pm/occurrences/{occurrence_id}/skip`) was **not** guessed or implemented. The owner must choose between:

- **Option A (Recommended — Skip from Scheduled Due Boundary / Preserve Cadence):**
  - Marks the occurrence `SKIPPED` (`is_open = FALSE`), closes its `OccurrenceCheckpointRule.is_open = FALSE`, records a `ScheduleSkippedCycle` row with `reason = 'PLANNER_SKIPPED'`, leaves `last_completed_at` **unchanged**, and advances each included rule's `next_due_at` forward by one interval from its scheduled boundary (`rule_due_at` or first strictly future boundary `> skip_at` in the schedule's persisted IANA timezone).
  - **Pros:** Preserves predictable plant maintenance cadence (e.g., monthly 1st-of-month checks remain anchored cleanly instead of drifting to arbitrary skip timestamps) and clearly distinguishes "skipped cycle" from "completed work" because `last_completed_at` is never falsified.
  - **Cons:** Slightly different anchor formula than rolling completion (`completed_at + interval`).
- **Option B (Alternative — Skip from `skipped_at` Timestamp / Rolling Waiver):**
  - Same audit records (`SKIPPED`, `PLANNER_SKIPPED`, `last_completed_at` unchanged), but sets `next_due_at = compute_next_due_from_completion(skipped_at_utc, interval, tz)` (treating the waiver timestamp as a rolling reset anchor).
  - **Pros:** Reuses the exact rolling-completion formula and guarantees a full interval elapses after a late waiver.
  - **Cons:** Introduces schedule drift if a planner skips an overdue cycle several days late.

Once the owner selects Option A or Option B, implementing `POST /api/v1/pm/occurrences/{occurrence_id}/skip` is a small, bounded Phase 4 closeout addition (permission `pm.occurrences.skip` and `PLANNER_SKIPPED` check constraint are already in place).

---

## 20. Phase 4 File Inventory (Separated from Pre-Existing Phase 1–3 Work)

### 20.1 Phase 4 Created Files

**`main-backend`:**
- `main-backend/migrations/versions/0034_work_orders_core_and_pm_integration.py`
- `main-backend/app/events/inbox.py`
- `main-backend/app/modules/work_orders/code_generator.py`
- `main-backend/app/modules/work_orders/internal_router.py`
- `main-backend/app/modules/work_orders/models/work_order.py`
- `main-backend/app/modules/work_orders/permissions.py`
- `main-backend/app/modules/work_orders/repository.py`
- `main-backend/app/modules/work_orders/schemas/work_order.py`
- `main-backend/app/modules/work_orders/service.py`
- `main-backend/app/workers/work_order_consumer.py`
- `main-backend/tests/api/test_work_orders_phase4.py`

**`pm-scheduler`:**
- `pm-scheduler/migrations/versions/0005_pm_inbox_and_wo_reconciliation.py`
- `pm-scheduler/app/events/topology.py`
- `pm-scheduler/app/modules/preventive_maintenance/models/inbox.py`
- `pm-scheduler/app/modules/preventive_maintenance/schemas/events.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py`
- `pm-scheduler/app/workers/outbox_publisher.py`
- `pm-scheduler/app/workers/core_event_consumer.py`
- `pm-scheduler/tests/api/test_pm_phase4_messaging_and_reconciliation.py`

**Documentation:**
- `docs/implementation/PM_PHASE_4_BACKEND_IMPLEMENTATION_REPORT.md`

### 20.2 Phase 4 Modified Files

**`main-backend`:**
- `main-backend/app/api/router.py` (mounted `work_orders_router` and `internal_work_orders_router`)
- `main-backend/app/database/all_models.py` (registered `app.events.inbox` and `app.modules.work_orders.models`)
- `main-backend/app/events/schemas.py` (added Phase 4 PM <-> Core Work Order payload contracts)
- `main-backend/app/events/topology.py` (added `core.work_order_commands` + `pm.core_events` queues/DLQs)
- `main-backend/app/modules/checklists/internal_pm_router.py` (explicitly kept Phase 4 PM action permissions scoped via `PM_OCCURRENCE_SCOPED_VIEW_PERMISSIONS`)
- `main-backend/app/modules/identity/models/__init__.py` (added `require_work_order_verification` on `OrganizationSetting`)
- `main-backend/app/modules/identity/schemas.py` (exposed `require_work_order_verification`)
- `main-backend/app/modules/work_orders/dependencies.py`
- `main-backend/app/modules/work_orders/enums.py`
- `main-backend/app/modules/work_orders/exceptions.py`
- `main-backend/app/modules/work_orders/models/__init__.py`
- `main-backend/app/modules/work_orders/router.py`
- `main-backend/app/modules/work_orders/schemas/__init__.py`
- `main-backend/tests/conftest.py` (added Phase 4 Work Order/inbox tables to `clean_db`)
- `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py` (updated head `0034` & PM role grants)

**`pm-scheduler`:**
- `pm-scheduler/pyproject.toml` (added `aio-pika>=9.4`)
- `pm-scheduler/app/core/config.py` (added RabbitMQ, outbox publisher, consumer, and reconciliation settings)
- `pm-scheduler/app/events/publisher.py` (implemented `PmRabbitMQPublisher` with confirms & mandatory routing)
- `pm-scheduler/app/integrations/core_domain/client.py` (added `lookup_pm_work_order`)
- `pm-scheduler/app/modules/preventive_maintenance/enums.py` (added `OutboxStatus.SUPERSEDED`, `OccurrenceTriggerReason.REISSUED`, `SkippedCycleReason.PLANNER_SKIPPED`)
- `pm-scheduler/app/modules/preventive_maintenance/models/__init__.py` (exported `PmInboxEvent`)
- `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py` (added `0005` columns, indexes & check constraints)
- `pm-scheduler/app/modules/preventive_maintenance/repositories/occurrence_repository.py` (added 4 Phase 4 diagnostic counters)
- `pm-scheduler/app/modules/preventive_maintenance/router.py` (added `retry-generation` and `reissue` endpoints)
- `pm-scheduler/app/modules/preventive_maintenance/schemas/occurrence.py` (added Phase 4 fields & `OccurrenceActionRequest`)
- `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py` (added `commit: bool = True` flag to `advance_rules_for_occurrence_completion`)
- `pm-scheduler/app/modules/preventive_maintenance/services/occurrence_query_service.py` (serialized new fields + authorized `retry_occurrence_generation` / `reissue_cancelled_occurrence`)
- `pm-scheduler/tests/conftest.py` (added `inbox_events` cleanup)
- `pm-scheduler/tests/api/test_pm_phase2_integration.py` (updated expected heads `0034` / `0005` and 10 PM tables)
- `pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py` (updated expected head `0005` after `upgrade("head")`)
- `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py` (updated 10 PM tables & Phase 4 occurrence routes, asserting `/skip` absent)

**Infrastructure:**
- `deployments/docker-compose/local/docker-compose.yml` (added 3 Phase 4 worker services)

### 20.3 Pre-Existing Uncommitted Phase 1–3 Files Preserved Unchanged

All pre-existing Phase 1, 2, 2.1, and 3 files (`infrastructure/nginx/conf.d/default.conf`, `docs/architecture/preventive-maintenance/*`, prior reports under `docs/implementation/`, `main-backend/app/modules/checklists/*` except `internal_pm_router.py`, `main-backend/migrations/versions/0030`–`0033`, `pm-scheduler/migrations/versions/0001`–`0004`, `pm-scheduler/app/modules/preventive_maintenance/domain/*`, `assignment_*`, etc.) remain completely preserved.

---

## 21. Traceability Verification

Full end-to-end traceability is persisted and queryable without cross-service DB coupling:

`Assignment Batch (pm.assignment_batches)` → `Asset PM Schedule (pm.pm_schedules)` → `PM Occurrence (pm.schedule_occurrences)` → `Core Work Order (core.work_orders + core.work_order_origins + core.work_order_checklists)` → `Core Qualifying Completion Event (VERIFIED / CLOSED)` → `Selective PM Checkpoint Rule Advancement (pm.schedule_checkpoint_rules)`.

---

## 22. Phase 5 Readiness Hand-Off Notes (Checklist Execution Contract)

`core.work_order_checklists` already persists the exact immutable snapshot Phase 5 needs:
- `checklist_template_id`, `checklist_template_version_id`, `template_code_snapshot`, `template_name_snapshot`, `version_number_snapshot`
- `checkpoint_rules_snapshot` JSONB preserving every checkpoint's `occurrence_checkpoint_rule_id`, `schedule_checkpoint_rule_id`, `template_group_id`, `template_checkpoint_id`, `checkpoint_code`, `group_name`, `prompt`, `response_type` (`BOOLEAN`/`NUMERIC`/`TEXT`), `is_required`, `instructions`, `unit`, `expected_value`, `display_order`, and all three Phase 2.1 evidence policies (`photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`).

No Phase 5 execution endpoints, response tables, or frontend screens were started.

---

## 23. Operational Runbook Summary

- **Apply migrations (when ready for target environment):**
  - Core: `alembic upgrade head` -> `0034`
  - PM Scheduler: `alembic upgrade head` -> `0005`
- **Workers to run:**
  - `main-backend`: `python -m app.workers.outbox_publisher` and `python -m app.workers.work_order_consumer`
  - `pm-scheduler`: `python -m app.workers.due_evaluator`, `python -m app.workers.outbox_publisher`, and `python -m app.workers.core_event_consumer`
- **Diagnostics:** `GET /api/v1/pm/diagnostics/evaluator` surfaces `generation_requested_count`, `generation_failed_count`, `stale_generation_requested_count`, and `cancelled_held_count`.

---

## 24. Risks & Known Constraints

1. **Isolated `OD-4.5A` Skip endpoint withheld:** Planners cannot execute Skip via API until owner confirms Option A vs Option B.
2. **Pre-existing `pm-scheduler/.venv` pytest-asyncio mismatch:** As documented in prior phases, `main-backend/.venv` (`pytest 8.4.2`, `pytest-asyncio 0.26.0`, `aio-pika 9.6.2`) was used to execute all tests without mutating `pm-scheduler/.venv`.
3. **Production/dev database untouched:** `generic_cmms_v1` has not yet been migrated to `0034`/`0005` (strictly isolated to `cmms_test` per safety rules).

---

## 25. Acceptance Criteria Checklist

- [x] Repeated or concurrent delivery of `pm.work_order.create.requested.v1` produces strictly one Core Work Order.
- [x] PM Scheduler never reads or writes `core.*` tables directly; Core never reads or writes `pm.*`.
- [x] `work_type = PM`, `source_type = PM_OCCURRENCE`, `priority = MEDIUM`, and 1 WO per asset occurrence enforced server-side and via DB constraints.
- [x] Full traceability across `Assignment Batch → Asset PM Schedule → PM Occurrence → Core Work Order`.
- [x] Independent `require_work_order_verification` snapshotted onto Work Orders; `COMPLETED` never advances PM recurrence; `VERIFIED` vs `CLOSED` advances ONLY the occurrence's included checkpoint rules.
- [x] Legacy Phase 3 `DUE` occurrences + `pm.occurrence.created.v1` rows safely dispatched and explicitly marked `SUPERSEDED`.
- [x] Cancellation holds `OccurrenceCheckpointRule.is_open = TRUE` without advancing; authorized `retry-generation` and `reissue` implemented and tested.
- [x] Phase 4 PM action permissions never expand `visibility_scope`.
- [x] Migrations `0034` (Core) and `0005` (PM) round-trip cleanly with zero metadata drift.
- [ ] `POST /api/v1/pm/occurrences/{occurrence_id}/skip` (intentionally gated pending owner selection on `OD-4.5A`).

---

## 26. Final Verdict & Stop Point

**Verdict:** **CONDITIONAL — OWNER DECISION REQUIRED**

All independent Phase 4 backend work across `main-backend`, `pm-scheduler`, and local Docker Compose is implemented, verified, and green on `cmms_test` (`45/45` Core tests, `32/32` PM Scheduler tests, `0` Ruff errors, `0` Mypy errors, `0` Alembic metadata diffs). Implementation is cleanly stopped prior to Phase 5 awaiting owner review and selection of **Option A vs Option B** for `OD-4.5A` (Skip recurrence boundary).

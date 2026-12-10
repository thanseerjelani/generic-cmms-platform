# MaintOps — PM Phase 4 Read-Only Readiness Assessment
## Core Work Order Integration

**Project:** MaintOps — Generic CMMS Platform  
**Phase:** Phase 4 — Core Work Order Integration (Backend Only)  
**Assessment Mode:** Strictly Read-Only Audit & Planning  
**Primary Services:** `main-backend` (`core` schema) and `pm-scheduler` (`pm` schema)  
**Branch / HEAD:** `feature/checklist-pm` / `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Verified Migration Heads (`cmms_test`):** Core `0033 (head)`, PM Scheduler `0004 (head)`  
**Date:** 2026-12-09  
**Readiness Verdict:** **CONDITIONALLY READY — OWNER DECISIONS REQUIRED**

---

## 1. Executive Summary and Readiness Verdict

Phase 3 (Durable Time Based Evaluator, PM Occurrences, D9 Pause/Resume Catch-Up, Calendar/Agenda APIs, and `pm.outbox_events` staging) is complete, audited, and accepted. However, inspecting the live `main-backend` codebase reveals a critical foundational gap: **`main-backend/app/modules/work_orders/` and `work_requests/` are currently empty scaffold directories containing only `README.md`, `# TODO` stubs, and `.gitkeep` files**, with zero Work Order tables, models, migrations, services, or API routes implemented yet.

In addition, four concrete architectural/product decisions (`OD-4.1` through `OD-4.4`) require explicit owner sign-off before Phase 4 implementation begins:

1. **OD-4.1 (Core Work Order Vertical Slice):** Phase 4 must include the minimum foundational Core Work Order backend (`core.work_orders`, `core.work_order_origins`, `core.work_order_assignments`, `core.work_order_status_history`, `core.work_order_checklists`, `core.inbox_events`, lifecycle endpoints, and `requires_verification` policy flag) without pulling in Work Requests, the visual Node-Based Workflow Designer, CBM/PdM, or Phase 5 Checklist Execution response/evidence APIs.
2. **OD-4.2 (Source Provenance & Priority Reconciliation):** Reconciling `source_type = PM_OCCURRENCE` (`04_PM_TO_WORK_ORDER_AND_SCHEDULING_WORKFLOWS.md`) vs `source = PM_SCHEDULE` (`Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md`), plus defining PM Work Order `priority` (currently absent from `pm.assignment_batches` / `pm.pm_schedules`).
3. **OD-4.3 (PM-to-Core Command Contract vs Phase 3 `pm.occurrence.created.v1`):** Reconciling Phase 3's staged `pm.occurrence.created.v1` with the approved `pm.work_order.create.requested.v1` command and full checkpoint snapshot payload.
4. **OD-4.4 (Occurrence Cancellation & Skip Lifecycle):** Resolving how `uq_occ_cp_rules_single_open_per_rule` (`is_open = TRUE`) interacts with `GENERATION_FAILED`, Core Work Order `CANCELLED`, and planner `SKIPPED` transitions without causing infinite re-generation loops or blocking future occurrences.

**Verdict:** **CONDITIONALLY READY — OWNER DECISIONS REQUIRED.** Infrastructure patterns (`EventEnvelope`, `core.outbox_events`, `RabbitMQPublisher` with `mandatory=True` + confirms, `NotificationEventConsumer` inbox fingerprinting, `X-Internal-Service-Key`, and `pm-scheduler` Phase 3 models/evaluation) are mature and directly reusable once `OD-4.1`–`OD-4.4` are approved.

---

## 2. Verified Git Branch, HEAD and Working-Tree Inventory

- **Branch:** `feature/checklist-pm` (verified)
- **HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e` (verified)
- **Working-Tree Entries (`git status --short`):** 79 cumulative uncommitted entries from accepted Phases 1, 2, 2.1, and 3 (preserved intact; zero `git reset`, `git clean`, or checkout operations run).
- **Alembic Heads (`cmms_test`):**
  - `main-backend`: `0033 (head)` (`0001`–`0033`, linear)
  - `pm-scheduler`: `0004 (head)` (`0001`–`0004`, linear)
- **Files Created/Modified During This Assessment:** Strictly **1** new file (`docs/implementation/PM_PHASE_4_READINESS_ASSESSMENT.md`); zero source, test, migration, config, or database changes.

---

## 3. Phase 3 Accepted Baseline Confirmation

Verified directly in repository and `PM_PHASE_3_POST_IMPLEMENTATION_AUDIT_AND_CORRECTION_REPORT.md`:

- `pm-scheduler` owns 9 `pm.*` tables (`0001`–`0004`), including `pm.schedule_occurrences` (with dormant `work_order_id`, `generation_attempt_count`, `last_generation_error`, `correlation_id`, `completed_at`), `pm.occurrence_checkpoint_rules` (`ON DELETE RESTRICT` + partial unique `uq_occ_cp_rules_single_open_per_rule`), `pm.schedule_skipped_cycles`, and `pm.outbox_events`.
- `PmEvaluationService.advance_rules_for_occurrence_completion(...)` (`pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py:461-536`) is implemented and tested internally, awaiting Phase 4 Core completion event consumption.
- `pm-scheduler/pyproject.toml` has `fastapi`, `SQLAlchemy>=2.0`, `psycopg[binary]`, `alembic`, `httpx`, `structlog` — **no `aio-pika`** yet.
- `pm-scheduler` and `pm-scheduler-evaluator` in `deployments/docker-compose/local/docker-compose.yml:272-329` attach only to `default` (`cmms_app_network`), **not** `cmms_messaging`.

---

## 4. Mandatory Architecture Document Compliance

Reconciled against `00`–`06`, `08`, `ADR-001`, `Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md`, `CMMS_Work_Order_Workflows_Node_Based_Design_V1.1_Updated.md`, and `MaintOps_RabbitMQ_Transactional_Outbox_Specification.md`:

- **Document Precedence Applied:** User-approved decisions (`06` / `ADR-001`: backend-only Phase 4, 1 WO per asset occurrence, batch-level common config) > PM Architecture Reference Pack (`00`–`08`) > older Work Order V1.1 spec (`Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md`).
- **Two Spec Conflicts Surfaced (Not Silently Resolved):**
  1. `04` Section 5 (`source_type = PM_OCCURRENCE`, `source_id = occurrence_id`) vs Work Order V1.1 Section 2.1 (`source = PM_SCHEDULE`) & Section 10.6 (`core.work_order_origins.source_type` + `pm_occurrence_id`).
  2. `04` Section 6 (`VERIFIED` if verification required, else `CLOSED`) vs Work Order V1.1 Section 7 (`workflow_definitions` node graph) when no workflow-engine module exists yet.

---

## 5. Current Core Work Order Capability Inventory

Inspected `main-backend/app/modules/work_orders/`, `work_requests/`, `audit/`, `main-backend/app/api/router.py`, `main-backend/app/database/all_models.py`, and `main-backend/migrations/versions/0001`–`0033`:

| Capability | Classification | Evidence |
|---|---|---|
| `core.work_orders` model & table | **Missing** | `main-backend/app/database/all_models.py:1-16`; no WO migration in `0001`–`0033` |
| Work Order number generation (`WO-000001`) | **Missing** | Pattern exists in `checklists/code_generator.py:1-27` (`CHK-000001`) |
| `work_type` & `priority` fields | **Specification only** | `Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md:62,772-773` |
| Core Work Order lifecycle states | **Specification only** | `Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md:496-506` |
| User / Team assignment | **Missing** | No `work_order_assignments` table; Core `users` & `teams` exist |
| Asset & location association | **Missing** | `core.assets` (`0014`) & `core.locations` (`0009`) exist for FK targeting |
| Source provenance (`work_order_origins`) | **Specification only** | `work_orders/README.md:1-3`; WO V1.1 Section 10.6 |
| Status history & audit trail | **Missing** | `main-backend/app/modules/audit/` is placeholder `.gitkeep` |
| Workflow definition/runtime engine | **Specification only** | No `workflow_engine` directory; WO V1.1 Section 10.7 |
| Approval, completion, verification, closure | **Missing** | `work_orders/router.py:1` is `# TODO` |
| Work Order RBAC permissions | **Partially implemented** | `0002_seed_roles_permissions.py:59-66` seeds 8 permissions (`work_orders.read/create/assign/approve/start/complete/verify/close`); missing `update`/`cancel` |
| Organization / asset / location / team scope | **Implemented (Reusable)** | `internal_pm_router.py:258-449`, `LocationRepository.get_scoped_location_ids`, `AccessControlRepository` |
| Core events & transactional outbox | **Implemented (Reusable)** | `main-backend/app/events/schemas.py`, `outbox.py`, `models.py` (`core.outbox_events` in `0012`), `outbox_publisher.py` |
| Idempotent WO creation | **Missing** | Needs unique provenance + inbox deduplication |
| API schemas, routes & tests | **Missing** | `main-backend/app/api/router.py:81-95` does not mount `work_orders_router` |

---

## 6. Missing Core Work Order Foundation

Before PM integration can create and complete real Work Orders, Core requires:

1. `core.work_order_code_seq` + `core.work_orders` (org-scoped, 1 asset per WO, `location_id`, `work_type`, `priority`, `source_type`, `status`, `requires_verification`, `scheduled_start_at`, `due_at`, `completed_at`, `verified_at`, `closed_at`, `cancelled_at`, `cancellation_reason`).
2. `core.work_order_origins` (`work_order_id` PK/FK, `source_type`, `pm_occurrence_id`, `pm_schedule_id`, `pm_assignment_batch_id`, `idempotency_key`, `origin_snapshot` JSONB, unique partial constraint on `pm_occurrence_id`).
3. `core.work_order_assignments` (`work_order_id`, `assignee_type` `USER|TEAM`, `user_id`, `team_id`, `assigned_at`, `released_at`, cardinality CHECK).
4. `core.work_order_checklists` (stores pinned `checklist_template_id`, `checklist_template_version_id`, and immutable `checkpoint_rules_snapshot` JSONB copied from the PM occurrence so Phase 5 attaches `checklist_executions` cleanly).
5. `core.work_order_status_history` (append-only audit trail of transitions).
6. `core.inbox_events` (atomic consumer idempotency + payload fingerprint table mirroring `notification-service`).
7. Core Work Order service + lifecycle APIs (`/api/v1/work-orders` list/detail/start/hold/resume/complete/verify/close/cancel/assign + `work_orders.cancel` & `work_orders.update` permissions).

---

## 7. Recommended Phase 4 Backend Vertical-Slice Scope

Build **only** the bounded Core Work Order vertical slice + PM messaging/reconciliation bridge:

- **In Scope:**
  - `core.work_orders`, `core.work_order_origins`, `core.work_order_assignments`, `core.work_order_checklists`, `core.work_order_status_history`, `core.inbox_events`.
  - Core Work Order service enforcing centralized state transitions (`OPEN -> ASSIGNED -> IN_PROGRESS -> ON_HOLD -> COMPLETED -> VERIFIED -> CLOSED`, plus `CANCELLED`), permission + org/location/team scope checks, and `core.outbox_events` emission.
  - Core AMQP consumer worker (`main-backend/app/workers/work_order_consumer.py`) consuming `pm.work_order.create.requested.v1`.
  - PM AMQP outbox publisher (`pm-scheduler/app/workers/outbox_publisher.py`) + PM AMQP event consumer (`pm-scheduler/app/workers/core_event_consumer.py`) + `pm.inbox_events`.
  - Authorized manual retry & generation-failure diagnostics endpoints in `pm-scheduler`, plus reconciliation job/service (`GENERATION_REQUESTED` timeout recovery).
- **Strictly Excluded from Phase 4:**
  - `work_requests` module, visual `workflow_engine` designer, CBM/PdM/Inspection integrations, Inventory parts reservation/consumption, Phase 5 Checklist Execution response/evidence submission APIs, `notification-service` PM templates, and all `web-frontend/` work.

---

## 8. Work Order Model and Source/Provenance Reconciliation

- **Cardinality (Binding V1):** 1 `ScheduleOccurrence` = 1 `core.work_orders` row = 1 `core.assets` row.
- **Canonical Provenance Recommendation (`OD-4.2`):**
  - On `core.work_orders`: `work_type = 'PM'` (server-validated), `source_type = 'PM_OCCURRENCE'` (distinct from `MANUAL`, `WORK_REQUEST`, `CBM_ALERT`, `PDM_PREDICTION`, `INSPECTION`, `EMERGENCY`).
  - On `core.work_order_origins`: typed `source_type`, `pm_occurrence_id UUID NULL` (unique index `uq_wo_origins_pm_occurrence_id WHERE pm_occurrence_id IS NOT NULL`), `pm_schedule_id UUID NULL`, `pm_assignment_batch_id UUID NULL`, `idempotency_key VARCHAR(200)` (unique), and `origin_snapshot JSONB` (preserving `occurrence_code`, `schedule_code`, `batch_code`, `due_at`, `timezone_snapshot`, `trigger_reason`).
  - **Priority (`OD-4.2`):** `pm.assignment_batches` and `pm.pm_schedules` currently have no `priority` column (`models/assignment.py:51-173`). Either default PM-generated Work Orders to `'MEDIUM'` in Phase 4 or add optional `default_priority` (`LOW|MEDIUM|HIGH|CRITICAL`, default `'MEDIUM'`) on `assignment_batches` / `pm_schedules` in PM `0005`.

---

## 9. PM-to-Core Command Contract Proposal

### Relationship Between `pm.occurrence.created.v1` (Phase 3) and `pm.work_order.create.requested.v1` (Phase 4)

Inspecting `evaluation_service.py:345-384` and `schemas/occurrence.py:209-233`:
- Phase 3 currently stages `pm.occurrence.created.v1` (`status = 'PENDING'`) in `pm.outbox_events` with `PmOccurrenceCreatedV1Payload` (containing `occurrence_id`, `occurrence_code`, `idempotency_key`, `assignment_batch_id`, `pm_schedule_id`, `asset_id`, `checklist_template_version_id`, `due_at`, `schedule_checkpoint_rule_ids`, etc. — **omitting** `priority` and per-checkpoint snapshot details).
- Because `RabbitMQPublisher` uses `mandatory=True` (`main-backend/app/events/publisher.py:124-127`), any event published to `cmms.events` without a bound queue triggers `UnroutableMessageError`.
- **Recommended Approach (`OD-4.3`):**
  - Keep `pm.occurrence.created.v1` historical/domain-auditable (do **not** silently rewrite Phase 3's contract); in Phase 4, have `PmEvaluationService` (or an explicit dispatch step in the same transaction / dispatcher) transition `ScheduleOccurrence.status` from `DUE -> GENERATION_REQUESTED` (`generation_attempt_count += 1`) and stage **`pm.work_order.create.requested.v1`** in `pm.outbox_events` as the authoritative command consumed by Core's `core.work_order_commands` queue.
  - Mark any legacy pre-Phase-4 `pm.occurrence.created.v1` outbox rows as `PUBLISHED`/`IGNORED` or bind `pm.occurrence.created.v1` only when a consumer exists so `mandatory=True` never dead-loops.
  - **`pm.work_order.create.requested.v1` Payload (minimal, no PII):** `occurrence_id`, `occurrence_code`, `idempotency_key`, `organization_id`, `assignment_batch_id`, `pm_schedule_id`, `asset_id`, `location_id_snapshot`, `work_type="PM"`, `priority`, `assignee_type`, `assignee_user_id`, `assignee_team_id`, `due_at`, `timezone_snapshot`, `trigger_reason`, `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot`, and `checkpoints[]` (ordered `schedule_checkpoint_rule_id`, `template_group_id`, `template_checkpoint_id`, `checkpoint_code_snapshot`, `group_name_snapshot`, `prompt_snapshot`, `response_type_snapshot`, `is_required_snapshot`, `instructions_snapshot`, `unit_snapshot`, `expected_value_snapshot`, `display_order`, `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`, `rule_due_at`).

---

## 10. Core-to-PM Event Contract Proposal

All emitted by `main-backend` via `enqueue_outbox_event(...)` into `core.outbox_events` using `EventEnvelope` (`producer = "main-backend"`):

1. **`work_order.pm_created.v1`** (`aggregate_type="work_order"`, `aggregate_id=str(wo.id)`):
   - Payload: `work_order_id`, `work_order_number`, `pm_occurrence_id`, `pm_schedule_id`, `assignment_batch_id`, `organization_id`, `idempotency_key`, `status`, `requires_verification`, `created_at`.
2. **`work_order.pm_generation_rejected.v1`** (`aggregate_type="pm_occurrence"`, `aggregate_id=str(occurrence_id)`):
   - Payload: `pm_occurrence_id`, `pm_schedule_id`, `organization_id`, `idempotency_key`, `error_code`, `error_message`, `retryable`, `rejected_at`.
3. **`work_order.pm_verified.v1`** (emitted on `verify_work_order` when `requires_verification = True`):
   - Payload: `work_order_id`, `work_order_number`, `pm_occurrence_id`, `pm_schedule_id`, `organization_id`, `milestone="VERIFIED"`, `requires_verification=True`, `qualifying_completion_at`.
4. **`work_order.pm_closed.v1`** (emitted on `close_work_order`; PM Scheduler treats as qualifying **only** when `requires_verification = False`):
   - Payload: `work_order_id`, `work_order_number`, `pm_occurrence_id`, `pm_schedule_id`, `organization_id`, `milestone="CLOSED"`, `requires_verification` (bool), `qualifying_completion_at`.

---

## 11. Existing EventEnvelope and Messaging Reuse Analysis

- **`EventEnvelope` (`main-backend/app/events/schemas.py:16-30`):** Reused identically (`event_id`, `event_type`, `event_version=1`, `occurred_at`, `producer`, `aggregate_type`, `aggregate_id`, `organization_id`, `correlation_id`, `payload`).
- **`core.outbox_events` (`main-backend/app/events/models.py:26-107` & `outbox_publisher.py:38-346`):** Already production-ready (`FOR UPDATE SKIP LOCKED`, 30s lease recovery, exponential jittered backoff, `publisher_confirms=True`, `mandatory=True`).
- **`pm.outbox_events` (`pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py:383-464`):** Already shares the exact column contract (`status`, `attempts`, `available_at`, `locked_at`, `locked_by`, `idempotency_key`). PM Scheduler needs `aio-pika` added to `pm-scheduler/pyproject.toml` and a service-local `pm-scheduler/app/workers/outbox_publisher.py` mirroring `main-backend/app/workers/outbox_publisher.py` without importing `main-backend` DB code.
- **Inbox Pattern (`notification-service/app/modules/notifications/repository.py:28-165`):** Reuse full-envelope SHA-256 `compute_event_fingerprint(...)` + `INSERT ... ON CONFLICT (event_id) DO NOTHING` + `EventPayloadMismatchError` -> DLQ rejection (`reject(requeue=False)`) + manual `ack()` strictly after DB commit.

---

## 12. RabbitMQ Exchange, Queue, Routing and DLQ Topology

Extend `main-backend/app/events/topology.py` idempotently while preserving `notification.events` / `notification.events.dlq` untouched:

| Queue | Exchange | Binding Routing Keys | DLX / DLQ | Consumer |
|---|---|---|---|---|
| `core.work_order_commands` | `cmms.events` | `pm.work_order.create.requested.v1` | `cmms.dlx` -> `core.work_order_commands.dlq` | `main-backend-wo-consumer` |
| `pm.core_events` | `cmms.events` | `work_order.pm_created.v1`, `work_order.pm_generation_rejected.v1`, `work_order.pm_verified.v1`, `work_order.pm_closed.v1` | `cmms.dlx` -> `pm.core_events.dlq` | `pm-scheduler-core-consumer` |

In `deployments/docker-compose/local/docker-compose.yml`, attach `pm-scheduler-outbox-publisher`, `pm-scheduler-core-consumer`, and `main-backend-wo-consumer` to both `default` and `cmms_messaging` (keeping `api-gateway` excluded from `cmms_messaging`).

---

## 13. Core Consumer and PM Consumer Design

- **Core Command Consumer (`main-backend/app/workers/work_order_consumer.py`):**
  1. Validate `EventEnvelope` + routing key + `PmWorkOrderCreateRequestedV1Payload`.
  2. In one PostgreSQL transaction: insert `core.inbox_events` (`ON CONFLICT DO NOTHING` + fingerprint check); call `WorkOrderService.create_from_pm_occurrence(...)` performing **live Core validations** (active org, active non-archived asset in org, active assignee user or team with >=1 active member, valid published/pinned template version, `work_type="PM"`, idempotency check on `pm_occurrence_id`).
  3. On success or duplicate `pm_occurrence_id`: stage `work_order.pm_created.v1` in `core.outbox_events` and commit; manual `ack()`.
  4. On permanent business rejection (e.g. archived asset/inactive assignee): record `core.inbox_events` (`PROCESSED`), stage `work_order.pm_generation_rejected.v1` in `core.outbox_events`, commit, and manual `ack()`.
  5. On transient DB error: bounded retry, then leave unacked for requeue; on malformed/fingerprint mismatch: `reject(requeue=False)` to DLQ.

- **PM Core-Event Consumer (`pm-scheduler/app/workers/core_event_consumer.py`):**
  1. Validate `EventEnvelope` + payload + `pm.inbox_events` (`ON CONFLICT DO NOTHING` + fingerprint check).
  2. Lock parent `PmSchedule` `FOR UPDATE` (matching Phase 3 lock order) and load `ScheduleOccurrence`:
     - `work_order.pm_created.v1`: verify `organization_id`; transition `DUE|GENERATION_REQUESTED|GENERATION_FAILED -> GENERATED`, set `work_order_id`, clear `last_generation_error`. (Harmless no-op if already `GENERATED` with same `work_order_id`; ignore stale rejection if already `GENERATED`.)
     - `work_order.pm_generation_rejected.v1`: if not already `GENERATED`/`COMPLETED`, transition to `GENERATION_FAILED` (`is_open = TRUE`), record `last_generation_error`.
     - `work_order.pm_verified.v1`: verify `work_order_id` matches `occurrence.work_order_id`; call `advance_rules_for_occurrence_completion(occurrence_id, qualifying_completion_at_utc)`.
     - `work_order.pm_closed.v1`: verify `work_order_id` matches; advance **only** if `payload.requires_verification is False` (if `True` and already `COMPLETED` via `VERIFIED`, idempotent no-op).
  3. Commit `pm.inbox_events` + PM state updates atomically before manual `ack()`.

---

## 14. Completion Milestone and Recurrence Advancement Design

- Only `VERIFIED` (when `requires_verification = True`) or `CLOSED` (when `requires_verification = False`) triggers `PmEvaluationService.advance_rules_for_occurrence_completion(...)`.
- `OPEN`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`, `COMPLETED` (submitted for verification), and `CANCELLED` never advance recurrence.
- `advance_rules_for_occurrence_completion(...)` already locks `PmSchedule` `FOR UPDATE`, sets `is_open = FALSE` **only** on the occurrence's `OccurrenceCheckpointRule` rows, advances `next_due_at = qualifying_completion_at + interval` **only** for those included rules, sets `occurrence.status = 'COMPLETED'`, `is_open = FALSE`, `completed_at = qualifying_completion_at`, and recomputes `pm_schedules.next_evaluation_due_at`.

---

## 15. Occurrence Cancellation / Skip Lifecycle (`OWNER DECISION REQUIRED` — OD-4.4)

Constraint `uq_occ_cp_rules_single_open_per_rule` (`WHERE is_open = TRUE` on `pm.occurrence_checkpoint_rules`) blocks creating a second open occurrence while a checkpoint rule has `is_open = TRUE`.

| Option | Behaviour | DB / `is_open` / `next_due_at` Impact | Trade-Off & Recommendation |
|---|---|---|---|
| **Option A — Retain Same Occurrence as Outstanding Obligation** | `GENERATION_FAILED` and Core WO `CANCELLED` keep the outstanding obligation on the existing occurrence (until retried/reissued). | `GENERATION_FAILED`: `occ.is_open=TRUE`, `rule_mem.is_open=TRUE`. For WO `CANCELLED`: `occ.status=CANCELLED` (`occ.is_open=FALSE`), leaving `rule_mem.is_open=TRUE` blocks new occurrences until planner triggers Reissue/Skip, OR keeping `occ` open conflicts with Core cancellation. | **Recommended for `GENERATION_FAILED` ONLY** (allows safe retry with same `idempotency_key` without spawning duplicates). Incomplete alone for `CANCELLED` WOs. |
| **Option B — Explicit Planner Skip / Waive (`SKIPPED`)** | Authorized planner explicitly marks a `DUE`/`GENERATION_FAILED`/WO-`CANCELLED` occurrence as `SKIPPED` (with required reason). | `occ.status='SKIPPED'`, `occ.is_open=FALSE`, `rule_mem.is_open=FALSE`; inserts `pm.schedule_skipped_cycles` (`reason='PLANNER_SKIPPED'`); advances `rule.next_due_at` past the waived cycle **without** setting `last_completed_at` (no false completion). | Prevents immediate re-generation loop cleanly; preserves full auditability in Calendar/History. |
| **Option C — Hybrid (`OD-4.4` Recommended Default)** | Combine A + B cleanly: (1) `GENERATION_FAILED` stays `is_open=TRUE` (retryable); (2) Core WO `CANCELLED` sets `occ.status='CANCELLED'`, `occ.is_open=FALSE`, and **keeps `rule_mem.is_open=TRUE`** until an authorized planner chooses either **Reissue** (closes old `rule_mem.is_open=FALSE` and creates fresh occurrence / unlocks rule) or **Skip Cycle** (Option B). | Satisfies `ck_schedule_occurrences_is_open_consistent`, prevents automatic infinite re-generation when `next_due_at <= now()`, never advances recurrence on cancellation, and keeps explicit planner audit trail. | Cleanest, zero accidental re-generation or silent cycle loss. **Requires Owner Sign-Off (`OD-4.4`).** |

---

## 16. Phase 5 Checklist Execution Boundary

Phase 4 persists `core.work_order_checklists` on Core Work Order creation with:
- `work_order_id` (unique FK -> `core.work_orders`), `checklist_template_id`, `checklist_template_version_id`, `template_code_snapshot`, `template_name_snapshot`, `version_number_snapshot`, `checkpoint_rules_snapshot` (`JSONB` carrying the exact occurrence checkpoint subset, `response_type_snapshot`, `is_required_snapshot`, `photo/video/document_evidence_policy`, `display_order`).
- Phase 5 (`checklist_executions` & `checklist_execution_responses` + Technician Web) reads `core.work_order_checklists` directly without needing cross-service calls to `pm-scheduler` or modifying Phase 4 tables. Phase 4 implements **no** response submission or evidence upload endpoints.

---

## 17. Retry, Idempotency and Reconciliation Matrix

| # | Scenario | Source of Truth | Durable State | Retry / Recovery | Idempotency Boundary |
|---|---|---|---|---|---|
| 1 | PM outbox not yet published | `pm.outbox_events` | `PENDING` | `pm-scheduler-outbox-publisher` polls `SKIP LOCKED` | `outbox_events.id` |
| 2 | RabbitMQ unavailable | `pm.outbox_events` / `core.outbox_events` | `PENDING` | Outbox publisher reconnects & drains | Outbox row persists |
| 3 | Publisher confirm timeout | Outbox DB | `PROCESSING` (`locked_at`) | Lease recovery (`>30s` -> `PENDING`) | `message_id = outbox.id` |
| 4 | Core consumer unavailable | RabbitMQ queue | Durable `core.work_order_commands` | Broker retains unacked msgs | `core.inbox_events.event_id` |
| 5 | Invalid/stale asset/assignee/template | Core live DB | `GENERATION_FAILED` (PM) | `work_order.pm_generation_rejected.v1` -> planner fixes & manual retry | `occurrence.idempotency_key` |
| 6 | Core WO transaction failure | PostgreSQL rollback | `GENERATION_REQUESTED` / unacked | Consumer retries / NACK-requeue | Txn rollback leaves 0 WO rows |
| 7 | Core commits WO, confirmation lost | `core.work_orders` + `core.outbox_events` | `core`: WO created; `pm`: `GENERATION_REQUESTED` | Core outbox retry + PM reconciliation query via internal Core API | `uq_wo_origins_pm_occurrence_id` |
| 8 | Duplicate create command | `core.inbox_events` + `work_order_origins` | Existing WO | Core returns existing WO & re-emits `work_order.pm_created.v1` | `pm_occurrence_id` unique |
| 9 | Duplicate creation confirmation | `pm.inbox_events` + `schedule_occurrences` | `GENERATED` | Inbox deduplicates / transition guard no-ops | `inbox_events.event_id` |
| 10 | Duplicate completion event | `pm.inbox_events` + `schedule_occurrences` | `COMPLETED` | `advance_rules_for_occurrence_completion` idempotent guard | `inbox_events.event_id` + `occ.status` |
| 11 | PM completion consumer failure | `pm.inbox_events` | Unacked in `pm.core_events` | Bounded retry -> DLQ (`pm.core_events.dlq`) | `pm.inbox_events.event_id` |
| 12 | Out-of-order events (`closed` before `created`) | `pm.schedule_occurrences` | `GENERATION_REQUESTED` | Reject/nack-requeue if `work_order_id IS NULL` -> retry after `created` commits (or bounded DLQ) | `occurrence.work_order_id` check |
| 13 | Occurrence stuck in `GENERATION_REQUESTED` > threshold | `pm.schedule_occurrences` | `GENERATION_REQUESTED` | Periodic reconciliation calls Core `POST /internal/work-orders/pm-lookup` (no cross-DB write!) to sync `GENERATED` or re-stage command | `occurrence.idempotency_key` |
| 14 | Dead-lettered command | `core.work_order_commands.dlq` | `GENERATION_REQUESTED`/`FAILED` | Diagnostics + authorized manual retry | `occurrence.idempotency_key` |
| 15 | Manual retry by authorized operator | `pm.schedule_occurrences` | `GENERATION_FAILED`/`GENERATION_REQUESTED` | `POST /api/v1/pm/occurrences/{id}/retry-generation` (permission + scope + audit + same `idempotency_key`) | `uq_wo_origins_pm_occurrence_id` |

---

## 18. RBAC and Internal Service Authentication Matrix

- **Internal HTTP Bridge (`X-Internal-Service-Key`):** Existing `verify_internal_service_key` (`main-backend/app/core/internal_auth.py`) protects `POST /internal/work-orders/pm-lookup` (reconciliation) and `POST /internal/pm/authorize`. Never share `JWT_SECRET` with `pm-scheduler`.
- **RabbitMQ Worker Identity:** `pm-scheduler` and `main-backend` connect to RabbitMQ on isolated `cmms_messaging` network (`RABBITMQ_USER`/`PASSWORD`); Core never blindly trusts message payload master data and re-validates org/asset/assignee/template live in PostgreSQL.
- **User Permissions (`core.permissions`):**
  - Existing (`0002`): `work_orders.read`, `create`, `assign`, `approve`, `start`, `complete`, `verify`, `close`.
  - New (`0034`): `work_orders.update`, `work_orders.cancel`, `pm.occurrences.retry_generation` (`ADMIN`, `MANAGER`), `pm.occurrences.skip` (if Option B/C approved; `ADMIN`, `MANAGER`).
  - Diagnostics (`GET /api/v1/pm/diagnostics/evaluator` / generation-failures): `pm.occurrences.view_scoped`.
  - Resource scope enforced on all Core WO endpoints via `organization_id`, `LocationRepository.get_scoped_location_ids`, and assignee/team checks (no hardcoded role names).

---

## 19. Core and PM Database Ownership / Migration Plan

- **Core (`0034_work_orders_core_and_pm_integration.py`, `down_revision = "0033"`):**
  - Sequence `core.work_order_code_seq`.
  - Tables: `core.work_orders`, `core.work_order_origins`, `core.work_order_assignments`, `core.work_order_checklists`, `core.work_order_status_history`, `core.inbox_events`.
  - Seeds `work_orders.update`, `work_orders.cancel`, `pm.occurrences.retry_generation` (+ `pm.occurrences.skip` if approved).
- **PM Scheduler (`0005_pm_inbox_and_wo_reconciliation.py`, `down_revision = "0004"`):**
  - Table `pm.inbox_events` (`event_id` UUID PK, `event_type`, `event_version`, `producer`, `aggregate_type`, `aggregate_id`, `payload_sha256`, `organization_id`, `correlation_id`, `status`, `received_at`, `processed_at`, `error_message`).
  - Optional `default_priority` on `assignment_batches` / `pm_schedules` (if `OD-4.2` elects configurable priority), plus `generation_requested_at` / `last_reconciled_at` index on `pm.schedule_occurrences` for reconciliation scans.
- **Strict Boundary:** Zero cross-service FKs; all tests/migrations on `cmms_test` only.

---

## 20. Proposed File-by-File Implementation Map

- **`main-backend`:**
  - `migrations/versions/0034_work_orders_core_and_pm_integration.py`
  - `app/modules/work_orders/` (`models.py`, `enums.py`, `schemas.py`, `repository.py`, `service.py`, `router.py`, `internal_router.py`, `permissions.py`, `code_generator.py`, `exceptions.py`, `dependencies.py`)
  - `app/events/schemas.py` & `app/events/topology.py` (add WO/PM contracts & queues)
  - `app/modules/events/inbox_models.py` (or `app/events/inbox.py`)
  - `app/workers/work_order_consumer.py`
  - `app/api/router.py` & `app/database/all_models.py` (register `work_orders` & `inbox_events`)
- **`pm-scheduler`:**
  - `pyproject.toml` (add `aio-pika`) & `app/core/config.py` (RabbitMQ + outbox/consumer/reconciliation settings)
  - `migrations/versions/0005_pm_inbox_and_wo_reconciliation.py`
  - `app/modules/preventive_maintenance/models/inbox.py` (or in `occurrence.py`), `schemas/events.py`, `services/reconciliation_service.py`, `services/occurrence_query_service.py` (manual retry), `router.py`
  - `app/workers/outbox_publisher.py` & `app/workers/core_event_consumer.py`
- **`deployments/docker-compose/local/docker-compose.yml`:** Add `main-backend-wo-consumer`, `pm-scheduler-outbox-publisher`, `pm-scheduler-core-consumer` on `default` + `cmms_messaging`.

---

## 21. Proposed Test and Acceptance Matrix

All tests targeting `cmms_test`:

- **Core WO Creation & Provenance (`main-backend/tests/api/test_work_orders_phase4.py`):** 1 occurrence = 1 WO = 1 asset; `work_type=PM` server-validated; `core.work_order_origins` + `core.work_order_checklists` snapshots pinned; invalid/inactive asset/assignee/template rejected with `work_order.pm_generation_rejected.v1`; rollback leaves zero partial WO/origin/checklist rows.
- **Idempotency:** Concurrent & sequential duplicate `pm.work_order.create.requested.v1` produces 1 WO and re-emits `work_order.pm_created.v1`; duplicate `pm_created` / `pm_verified` / `pm_closed` events in PM Scheduler are harmless.
- **Completion Milestone:** `VERIFIED` advances only when `requires_verification=True`; `CLOSED` advances only when `requires_verification=False`; `OPEN`/`ASSIGNED`/`IN_PROGRESS`/`COMPLETED`/`CANCELLED` never advance recurrence; only included rules advance; authoritative `qualifying_completion_at` used.
- **Messaging & Reconciliation (`pm-scheduler/tests/api/test_pm_phase4_messaging_and_reconciliation.py`):** Outbox leasing + `mandatory=True` + confirms; inbox deduplication & fingerprint mismatch -> DLQ; manual ACK after commit; out-of-order `pm_closed` before `pm_created`; reconciliation of stuck `GENERATION_REQUESTED` via internal Core lookup; authorized manual retry (`403`/`404` IDOR-safe).
- **Migrations:** `0033 -> 0034` and `0004 -> 0005` upgrade/downgrade round-trips + `compare_metadata` `DIFF_COUNT: 0`.

---

## 22. Dependencies, Conflicts and Unresolved Owner Decisions

| ID | Decision Required | Recommended Default |
|---|---|---|
| **OD-4.1** | Core Work Order vertical slice in Phase 4 (given `work_orders/` is currently empty) | Implement minimal `core.work_orders` + `origins` + `assignments` + `checklists` + `status_history` + `requires_verification` flag; defer Work Requests, visual Workflow Designer, CBM/PdM, Parts, and Phase 5 Checklist Execution. |
| **OD-4.2** | Source provenance (`PM_OCCURRENCE` vs `PM_SCHEDULE`) & PM Work Order `priority` | Canonical `source_type = 'PM_OCCURRENCE'` + `pm_schedule_id` + `pm_assignment_batch_id` on `core.work_order_origins`; default priority `'MEDIUM'` (or optional batch-level `default_priority`). |
| **OD-4.3** | PM-to-Core trigger (`pm.work_order.create.requested.v1` vs `pm.occurrence.created.v1`) | Stage `pm.work_order.create.requested.v1` (with full checkpoint snapshots & `DUE -> GENERATION_REQUESTED` transition) for `core.work_order_commands`; avoid `mandatory=True` unroutable errors on `pm.occurrence.created.v1`. |
| **OD-4.4** | Occurrence Cancellation & Skip Lifecycle (`uq_occ_cp_rules_single_open_per_rule`) | Option C Hybrid: `GENERATION_FAILED` remains `is_open=TRUE` (retryable); WO `CANCELLED` sets `occ.status='CANCELLED'`, `occ.is_open=FALSE`, holds `rule_mem.is_open=TRUE` until planner explicitly chooses **Reissue** or **Skip Cycle** (`SKIPPED`, advances `next_due_at` without `last_completed_at`). |

---

## 23. Explicit Phase 4 Implementation Readiness Recommendation

**Recommendation:** Obtain explicit owner sign-off on **`OD-4.1` through `OD-4.4`** during ChatGPT architectural review, then authorize bounded Phase 4 backend implementation starting with Core migration `0034` + `work_orders` vertical slice, followed by PM migration `0005` and the RabbitMQ outbox/inbox workers.

---

## 24. Confirmation That No Source, Schema, Dependency or Database Changes Were Made

- **Zero** source, test, config, Docker Compose, or Alembic migration files were modified or created (other than this readiness report `docs/implementation/PM_PHASE_4_READINESS_ASSESSMENT.md`).
- **Zero** packages were installed or upgraded (`pyproject.toml` untouched).
- **Zero** mutating commands, migrations, or writes were executed against `cmms_test`, `generic_cmms`, or `generic_cmms_v1`.
- **Zero** Git commits, resets, or branch changes were performed.

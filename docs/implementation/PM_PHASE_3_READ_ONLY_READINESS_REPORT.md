# MaintOps — PM Phase 3 Read-Only Implementation Readiness Assessment

**Project:** MaintOps — Generic CMMS Platform  
**Phase:** Phase 3 — Durable Time Based Evaluator and PM Occurrences  
**Primary Service:** `pm-scheduler` (with minimal additive Core RBAC/internal-auth support in `main-backend`)  
**Repository:** `D:\Thanseer\generic-cmms-platform`  
**Assessment Mode:** Strictly READ-ONLY (No source code, tests, migrations, dependencies, Docker/Nginx configs, or database state modified)  
**Date:** 2026-12-09  
**Status:** Readiness Assessment Complete — Awaiting ChatGPT & Owner Review Gate Before Phase 3 Implementation Authorization

---

## 1. Verified Branch, Commit & Working-Tree State

Verified live via read-only Git inspection:

| Item | Verified State | Evidence |
|---|---|---|
| Active Git branch | `feature/checklist-pm` | `git rev-parse --abbrev-ref HEAD` |
| Git `HEAD` commit | `1218ced` | `git rev-parse --short HEAD` |
| Working-tree state | Contains accepted uncommitted Phase 1, Phase 1 closeout, Phase 2, Phase 2 closeout, and Phase 2.1 backend work (`35` modified tracked files + untracked Phase 1/2/2.1 modules, migrations, tests, and docs) | Reconciled with `docs/implementation/PM_PHASE_2_1_BACKEND_IMPLEMENTATION_REPORT.md` |
| Test database convention | Isolated `cmms_test` exclusively (`generic_cmms` and `generic_cmms_v1` protected by hard runtime assertions in `pm-scheduler/tests/conftest.py:55-75`) | Static inspection of `pm-scheduler/tests/conftest.py` |
| Excluded subsystems | `web-frontend/`, `main-backend/app/modules/attachments/`, `documents/`, `work_orders/`, `notification-service/` untouched | Verified read-only |

---

## 2. Current Core & PM Scheduler Migration Heads

| Service | Schema Owned | Alembic Version Table | Current Linear Head | Last Migration File | Expected Next Phase 3 Migration |
|---|---|---|---|---|---|
| `main-backend` | `core` (+ `inventory`) | `public.alembic_version` | **`0032`** | `main-backend/migrations/versions/0032_pm_scoped_view_permissions.py` | **`0033`** (`down_revision = "0032"`) — additive PM occurrence/resume permissions only |
| `pm-scheduler` | `pm` | `public.alembic_version_pm` | **`0003`** | `pm-scheduler/migrations/versions/0003_pm_checkpoint_evidence_policies.py` | **`0004`** (`down_revision = "0003"`) — recurrence baselines, occurrences, membership, skipped cycles, outbox |

**Important Reconciliation Note:** Older Phase 0 notes referenced `0002` as a future PM migration. In the live repository, `0002` (`0002_pm_batch_common_checkpoint_rules.py`) and `0003` (`0003_pm_checkpoint_evidence_policies.py`) are already implemented and applied on `cmms_test`. Historical migrations `0001`–`0032` (Core) and `0001`–`0003` (PM) are strictly immutable; Phase 3 must branch linearly from Core `0032` → `0033` and PM `0003` → `0004`.

---

## 3. Phase 2.1 Accepted Implementation Dependencies

Phase 3 builds directly on these **VERIFIED IMPLEMENTED** foundations:

1. **PM Schema (`pm`) Tables & Sequences (`pm-scheduler/app/modules/preventive_maintenance/models/assignment.py` & migrations `0001`–`0003`):**
   - `pm.assignment_batches` (`PMB-000001` via `pm.assignment_batch_code_seq`): 1 published template version, 1 primary `TECHNICIAN` or `TEAM`, `effective_start_date: DATE`, lifecycle `DRAFT | ACTIVE | PARTIALLY_ACTIVE | PAUSED | ARCHIVED`.
   - `pm.assignment_batch_checkpoint_rules`: authoritative batch-common checkpoint rules (7-field signature: `frequency_type = 'TIME_BASED'`, `interval_value` `1..9999`, `interval_unit` `DAY|WEEK|MONTH|YEAR`, `is_required_snapshot`, `photo/video/document_evidence_policy`).
   - `pm.assignment_batch_assets`: per-asset membership, `validation_status`, `activation_status`, `pm_schedule_id`.
   - `pm.pm_schedules` (`PMS-000001` via `pm.schedule_code_seq`): independent 1-per-asset schedule with `effective_start_date`, `timezone`, `timezone_source` (`ASSET_LOCATION | ANCESTOR_LOCATION | ORGANIZATION_FALLBACK`), `status` (`DRAFT | ACTIVE | PAUSED | ARCHIVED | REJECTED`), `activated_at`, `paused_at`, `archived_at`.
   - `pm.schedule_checkpoint_rules`: instantiated per-asset copies of the 7-field batch rules + `is_active`.
2. **Core Internal Auth, Scope & Timezone Cascade (`main-backend/app/modules/checklists/internal_pm_router.py`):**
   - `POST /internal/pm/authorize` (lines `101-125`, `223-410`): verifies Bearer JWT, active user, organization, live permission, team IDs, `visibility_scope` (`ORG_SCOPED | ASSIGNED_ONLY`), and `accessible_asset_ids`.
   - `POST /internal/pm/validate-assignment` (lines `602-709`): validates assets/location scope, resolves IANA timezone cascade (`ASSET_LOCATION` → `ANCESTOR_LOCATION` via `LocationRepository.get_ancestors_chain` → `ORGANIZATION_FALLBACK`), and ALREADY exports `location_id` on `PmAssetValidationOut` (`line 179`) / `CoreAssetValidation` (`pm-scheduler/app/integrations/core_domain/client.py:84`).
3. **Gateway & Security Isolation:**
   - Nginx (`infrastructure/nginx/conf.d/default.conf:88-112`) already proxies `/api/v1/pm/` to `pm_scheduler:8000` ahead of `/api/v1/`, so new `/api/v1/pm/calendar`, `/api/v1/pm/occurrences`, and `/resume` endpoints require zero Nginx changes.
   - `pm-scheduler` holds zero `JWT_SECRET` and zero cross-schema foreign keys (`pm-scheduler/app/core/config.py:6-10`).

---

## 4. Existing vs. Missing Phase 3 Functionality

Status classifications: `VERIFIED IMPLEMENTED`, `PARTIALLY IMPLEMENTED`, `DOCUMENTED ONLY`, `NOT IMPLEMENTED`, `CONFLICTING`, `UNVERIFIED`.

| Capability | Classification | Verified Repository Evidence / Gap |
|---|---|---|
| Asset-level independent `PmSchedule` & per-checkpoint `TIME_BASED` rules | **VERIFIED IMPLEMENTED** | `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py:256-510`; migrations `0001`–`0003` |
| Timezone cascade resolution & persisted `timezone` / `timezone_source` snapshot | **VERIFIED IMPLEMENTED** | `main-backend/app/modules/checklists/internal_pm_router.py:679-698`; `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py:331-337`; `assignment_service.py:150-158, 1386-1388` |
| `effective_start_date` (`DATE`) on batch & schedule | **VERIFIED IMPLEMENTED** | `models/assignment.py:111, 330`; `schemas/assignment.py:79` (note: no time-of-day field; see DG-1) |
| `first_due_mode` (`INTERVAL_AFTER_EFFECTIVE` vs `IMMEDIATE`) | **DOCUMENTED ONLY** | Documented in `02_PM_DOMAIN_ARCHITECTURE_AND_DECISIONS.md:138-140`, `03_SERVICE_BOUNDARIES_AND_LOGICAL_DATA_MODEL.md:184`; absent from `models/assignment.py` and `schemas/assignment.py` |
| Recurrence baseline fields (`first_due_at`, `last_completed_at`, `next_due_at`) on `ScheduleCheckpointRule` | **NOT IMPLEMENTED** | Absent from `models/assignment.py:377-510`; explicitly deferred during Phase 2 (`models/assignment.py:14`) |
| Pure deterministic Time Based recurrence calculator (`DAY`, `WEEK`, `MONTH`, `YEAR`, DST/leap-year) | **NOT IMPLEMENTED** | `pm-scheduler/app/scheduler/README.md:1-3` and `app/modules/trigger_evaluation/enums.py:1` are empty placeholders |
| Rolling completion-based recurrence advancement service (included rules only) | **NOT IMPLEMENTED** | Documented in `02:142-146` and `04:104-116`; no domain/service code yet |
| `pm.schedule_occurrences` & `pm.occurrence_checkpoint_rules` persistence | **NOT IMPLEMENTED** | Absent from `pm-scheduler/migrations/versions/` and `models/` |
| Durable due evaluator background worker (`FOR UPDATE SKIP LOCKED`, bounded batches) | **NOT IMPLEMENTED** | No `pm-scheduler/app/workers/` directory; `pm-scheduler/app/tasks/` contains only `.gitkeep` and `README.md` |
| Batch/Schedule `pause` lifecycle | **VERIFIED IMPLEMENTED** | `assignment_service.py:1426-1477`; `router.py:152-166` (pauses batch + active schedules; no occurrences exist yet to preserve) |
| Batch/Schedule `resume` lifecycle & D9 single-overdue catch-up + skipped-cycle tracking | **NOT IMPLEMENTED** | No `/resume` route in `router.py`; no `resumed_at` or skipped-cycle table in `models/assignment.py` |
| `pm.outbox_events` / `pm.inbox_events` in `pm` schema | **NOT IMPLEMENTED** | Only `core.outbox_events` (`main-backend/app/events/models.py:26-107`) and `notifications.inbox_events` (`notification-service/app/modules/notifications/models/__init__.py:28-80`) exist |
| `pm-scheduler` RabbitMQ client & Compose messaging network | **NOT IMPLEMENTED** | `pm-scheduler/pyproject.toml:15-25` has no `aio-pika`; `deployments/docker-compose/local/docker-compose.yml:272-301` connects `pm-scheduler` only to `default` (not `cmms_messaging`) |
| Calendar / Agenda & Occurrence query APIs (`/api/v1/pm/calendar`, `/api/v1/pm/occurrences`) | **NOT IMPLEMENTED** | `router.py:1-238` exposes only `/assignments*` and `/schedules*` |
| `pm.occurrences.view` & `pm.occurrences.view_scoped` permissions in Core | **DOCUMENTED ONLY** | Intentionally deferred in `0031_pm_assignment_permissions.py:18`; `_derive_pm_visibility_scope` (`internal_pm_router.py:73-95`) handles only `pm.assignments.view` and `pm.schedules.view` |
| Per-asset frequency/assignee overrides & `/assignment-batches` route prefix in `02`/`03`/`04`/`05` vs. accepted Phase 2/2.1 implementation | **CONFLICTING** | Resolved by Document Precedence Rule 1: user-approved Phase 2 closeout and Phase 2.1 enforce **batch-common checkpoint/frequency/evidence config** with **zero per-asset overrides** and route prefix `/api/v1/pm/assignments` |
| `location_id_snapshot` on `pm.pm_schedules` | **PARTIALLY IMPLEMENTED** | Core already returns `location_id` (`internal_pm_router.py:705`, `client.py:84`), but `pm.pm_schedules` does not yet persist `location_id_snapshot` for fast Calendar/Agenda location filtering |

---

## 5. Current Worker & RabbitMQ Infrastructure Findings

MaintOps already has a battle-tested, production-grade worker and RabbitMQ pattern that Phase 3 must mirror — **do not introduce Celery, APScheduler, or a parallel messaging stack**:

1. **Worker Runtime Pattern (`main-backend/app/workers/outbox_publisher.py:38-250`, `notification-service/app/workers/event_consumer.py:42-120`):**
   - Standalone async Python processes invoked via `python -m app.workers.<module>` in dedicated Docker Compose services (`main-backend-outbox-publisher`, `notification-service-consumer`, `notification-dispatcher`).
   - Continuous `asyncio` polling loop with graceful `SIGINT`/`SIGTERM` `shutdown_event`, unique `worker_id` (`{hostname}-{uuid4().hex[:8]}`), bounded `batch_size`, configurable `poll_interval_seconds`, and `structlog` / structured logging.
   - PostgreSQL concurrency safety via `SELECT ... FOR UPDATE SKIP LOCKED` inside short atomic claim/work transactions; zero DB locks held during external HTTP or AMQP I/O.
2. **RabbitMQ & Transactional Outbox Pattern (`main-backend/app/events/models.py`, `schemas.py`, `publisher.py`, `topology.py`, `docs/architecture/MaintOps_RabbitMQ_Transactional_Outbox_Specification.md`):**
   - Broker: `rabbitmq:4.4.1-management-alpine` on isolated `cmms_messaging` network (`172.29.0.0/16`), loopback-only host ports (`127.0.0.1:5672`, `127.0.0.1:15672`).
   - Client library: `aio-pika>=9.5.4,<10.0` (`main-backend/pyproject.toml:38`).
   - Exchanges: durable topic `cmms.events` (primary) and durable topic `cmms.dlx` (DLX).
   - Standard `EventEnvelope` (`main-backend/app/events/schemas.py:16-30`): `event_id`, `event_type`, `event_version`, `occurred_at`, `producer`, `aggregate_type`, `aggregate_id`, `organization_id`, `correlation_id`, `payload`.
   - **Critical Publisher Detail (`main-backend/app/events/publisher.py:124-139`):** MaintOps publishes with `publisher_confirms=True`, `DeliveryMode.PERSISTENT`, and `mandatory=True` (`on_return_raises=True`). Any event published to `cmms.events` whose routing key has **no bound queue** triggers `Basic.Return` → `UnroutableMessageError`! This directly informs Phase 3's outbox publishing boundary (see Section 14 and DG-6).
3. **Inbox Idempotency Pattern (`notification-service/app/modules/notifications/models/__init__.py:28-80`, `repository.py:28-64`):**
   - `InboxEvent` keyed by `event_id UUID PRIMARY KEY` + canonical SHA-256 full-envelope `event_fingerprint VARCHAR(64)` + status machine (`RECEIVED | PROCESSING | PROCESSED | IGNORED | FAILED | DEAD_LETTERED`), manual AMQP ACK only after DB commit.
4. **Docker Compose Findings (`deployments/docker-compose/local/docker-compose.yml:272-301`):**
   - `pm-scheduler` currently runs only the FastAPI API container (`uvicorn app.main:app`) on `default` (`cmms_app_network`).
   - Phase 3 will add a dedicated `pm-scheduler-evaluator` service (`command: ["python", "-m", "app.workers.due_evaluator"]`) sharing the `pm-scheduler` Dockerfile image and `default` network (zero RabbitMQ network exposure required for the pure PostgreSQL due evaluator!).

---

## 6. Exact Proposed Phase 3 File Map

### A. `pm-scheduler/` — New Files (CREATE)
| File Path | Purpose |
|---|---|
| `pm-scheduler/migrations/versions/0004_pm_recurrence_occurrences_and_outbox.py` | Additive `pm` schema migration (`down_revision = "0003"`) |
| `pm-scheduler/app/modules/preventive_maintenance/domain/__init__.py` | Domain package exports |
| `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py` | Pure, zero-I/O deterministic Time Based recurrence calculator (`DAY/WEEK/MONTH/YEAR`, IANA timezone, month-end/leap-year/DST, first-due, rolling completion, catch-up calculation) |
| `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py` | SQLAlchemy models: `ScheduleOccurrence`, `OccurrenceCheckpointRule`, `ScheduleSkippedCycle`, `PmOutboxEvent` |
| `pm-scheduler/app/modules/preventive_maintenance/schemas/occurrence.py` | Pydantic schemas for Occurrences, Calendar/Agenda, Resume, Evaluator Diagnostics, and Outbox Event Envelopes |
| `pm-scheduler/app/modules/preventive_maintenance/repositories/occurrence_repository.py` | Locking (`FOR UPDATE SKIP LOCKED`), occurrence/membership/skipped-cycle/outbox persistence, and scoped Calendar/Occurrence queries |
| `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py` | Atomic per-schedule due evaluation, grouping, open-occurrence guard, D9 catch-up, and completion-based recurrence advancement (`advance_rules_for_occurrence_completion`) |
| `pm-scheduler/app/modules/preventive_maintenance/services/occurrence_query_service.py` | Core-authorized, scope-filtered Calendar/Agenda, Occurrence list/detail, and Evaluator Diagnostics queries |
| `pm-scheduler/app/workers/__init__.py` | Workers package marker |
| `pm-scheduler/app/workers/due_evaluator.py` | Standalone durable async polling worker (`python -m app.workers.due_evaluator`) |
| `pm-scheduler/tests/unit/test_pm_phase3_recurrence_calculator.py` | Comprehensive deterministic recurrence, month-end, leap-year, DST, IANA timezone, first-due, and rolling-completion unit tests |
| `pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py` | End-to-end occurrence generation, grouping, `FOR UPDATE SKIP LOCKED` concurrency, pause/resume D9 catch-up, Calendar/Agenda API, RBAC/IDOR, and migration `0004` round-trip tests |

### B. `pm-scheduler/` — Existing Files (MODIFY)
| File Path | Targeted Modification |
|---|---|
| `pm-scheduler/app/core/config.py` | Add evaluator worker settings (`evaluator_poll_interval_seconds`, `evaluator_batch_size`, `evaluator_enabled`) |
| `pm-scheduler/app/modules/preventive_maintenance/enums.py` | Add `FirstDueMode`, `OccurrenceStatus`, `OccurrenceTriggerReason`, `SkippedCycleReason`, `OutboxStatus`, `CalendarDueState` |
| `pm-scheduler/app/modules/preventive_maintenance/exceptions.py` | Add `OccurrenceNotFoundError`, `InvalidTimezoneError`, `RecurrenceCalculationError` |
| `pm-scheduler/app/modules/preventive_maintenance/code_generator.py` | Add `format_occurrence_code` & `generate_occurrence_code` (`PMO-000001` via `pm.occurrence_code_seq`) |
| `pm-scheduler/app/modules/preventive_maintenance/models/__init__.py` | Export `ScheduleOccurrence`, `OccurrenceCheckpointRule`, `ScheduleSkippedCycle`, `PmOutboxEvent` |
| `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py` | Add `first_due_mode`, `resumed_at`, `resumed_by_user_id` on `AssignmentBatch`; `first_due_mode`, `location_id_snapshot`, `resumed_at`, `last_evaluated_at`, `next_evaluation_due_at`, `missed_cycles_total`, `config_version` on `PmSchedule`; `first_due_at`, `last_completed_at`, `next_due_at`, `missed_cycles_count`, `last_missed_at`, `last_catchup_at` on `ScheduleCheckpointRule` |
| `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py` | Add `first_due_mode` (default `INTERVAL_AFTER_EFFECTIVE`) to create/update/output schemas; expose `first_due_at`, `last_completed_at`, `next_due_at`, `missed_cycles_count`, `location_id_snapshot`, `resumed_at`, `next_evaluation_due_at` on schedule/rule outputs |
| `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py` | Persist `first_due_mode` & `location_id_snapshot`; compute initial `first_due_at` & `next_due_at` (+ `next_evaluation_due_at`) on batch activation (and generate immediate occurrence if `IMMEDIATE` per DG-1/DG-4); implement `resume_assignment_batch` with D9 single-overdue catch-up |
| `pm-scheduler/app/modules/preventive_maintenance/dependencies.py` | Wire `PmOccurrenceRepository`, `PmEvaluationService`, and `PmOccurrenceQueryService` |
| `pm-scheduler/app/modules/preventive_maintenance/router.py` | Add `POST /assignments/{batch_id}/resume`, `GET /calendar`, `GET /occurrences`, `GET /occurrences/{occurrence_id}`, and optional `GET /diagnostics/evaluator` |
| `pm-scheduler/tests/conftest.py` | Add `pm.outbox_events`, `pm.schedule_skipped_cycles`, `pm.occurrence_checkpoint_rules`, `pm.schedule_occurrences` (in FK-safe order) to `clean_pm_db` |
| `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py` | Update expected PM table count and OpenAPI route set to include Phase 3 routes (still asserting zero Work Order routes) |

### C. `main-backend/` & Deployment — Minimal Additive Changes
| Action | File Path | Purpose |
|---|---|---|
| **CREATE** | `main-backend/migrations/versions/0033_pm_occurrence_and_resume_permissions.py` | Additive Core RBAC migration (`down_revision = "0032"`) seeding `pm.occurrences.view`, `pm.occurrences.view_scoped`, and (per DG-5) `pm.assignments.resume` |
| **MODIFY** | `main-backend/app/modules/checklists/internal_pm_router.py` | Update `_derive_pm_visibility_scope` (`lines 56-95`) to map `pm.occurrences.view` → `pm.occurrences.view_scoped` \| `PM_MANAGEMENT_PERMISSIONS` (and add `pm.assignments.resume` to `PM_MANAGEMENT_PERMISSIONS` if approved in DG-5) |
| **MODIFY** | `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py` | Add assertions for `0033` permission grants and `pm.occurrences.view` scoped vs assigned-only visibility across all 4 built-in roles + custom role |
| **MODIFY** | `deployments/docker-compose/local/docker-compose.yml` | Add `pm-scheduler-evaluator` worker service (`command: ["python", "-m", "app.workers.due_evaluator"]`, `default` network) |

*(Zero files touched in `web-frontend/`, `work_orders/`, `attachments/`, `documents/`, `notification-service/`, or Nginx.)*

---

## 7. Exact Proposed Migration Design

### A. PM Scheduler Migration `0004_pm_recurrence_occurrences_and_outbox.py` (`down_revision = "0003"`)

1. **Sequence:** `CREATE SEQUENCE IF NOT EXISTS pm.occurrence_code_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;`
2. **Additive Columns on Existing Tables (Zero Data Loss, Backward-Compatible Defaults):**
   - `pm.assignment_batches`:
     - `first_due_mode VARCHAR(32) NOT NULL DEFAULT 'INTERVAL_AFTER_EFFECTIVE'` + `CHECK (first_due_mode IN ('INTERVAL_AFTER_EFFECTIVE', 'IMMEDIATE'))`
     - `resumed_at TIMESTAMPTZ NULL`, `resumed_by_user_id UUID NULL`
   - `pm.pm_schedules`:
     - `first_due_mode VARCHAR(32) NOT NULL DEFAULT 'INTERVAL_AFTER_EFFECTIVE'` + `CHECK (first_due_mode IN ('INTERVAL_AFTER_EFFECTIVE', 'IMMEDIATE'))`
     - `location_id_snapshot UUID NULL`
     - `resumed_at TIMESTAMPTZ NULL`, `last_evaluated_at TIMESTAMPTZ NULL`, `next_evaluation_due_at TIMESTAMPTZ NULL`
     - `missed_cycles_total INTEGER NOT NULL DEFAULT 0` + `CHECK (missed_cycles_total >= 0)`
     - `config_version INTEGER NOT NULL DEFAULT 1` + `CHECK (config_version >= 1)`
     - Indexes:
       - `ix_pm_schedules_eval_due` partial B-Tree on `(next_evaluation_due_at, id)` `WHERE status = 'ACTIVE' AND next_evaluation_due_at IS NOT NULL` (powers sub-millisecond `FOR UPDATE SKIP LOCKED` worker claims!)
       - `ix_pm_schedules_org_location` on `(organization_id, location_id_snapshot)`
   - `pm.schedule_checkpoint_rules`:
     - `first_due_at TIMESTAMPTZ NULL`, `last_completed_at TIMESTAMPTZ NULL`, `next_due_at TIMESTAMPTZ NULL`
     - `missed_cycles_count INTEGER NOT NULL DEFAULT 0` + `CHECK (missed_cycles_count >= 0)`
     - `last_missed_at TIMESTAMPTZ NULL`, `last_catchup_at TIMESTAMPTZ NULL`
     - Index: `ix_schedule_cp_rules_due` partial B-Tree on `(pm_schedule_id, next_due_at)` `WHERE is_active = TRUE AND next_due_at IS NOT NULL`
3. **New Table `pm.schedule_occurrences`:**
   - Primary & display identity: `id UUID PK`, `occurrence_code VARCHAR(32) UNIQUE NOT NULL`, `organization_id UUID NOT NULL`
   - Parent PM FKs: `assignment_batch_id UUID NOT NULL REFERENCES pm.assignment_batches(id)`, `pm_schedule_id UUID NOT NULL REFERENCES pm.pm_schedules(id)`
   - Opaque Core references & snapshots: `asset_id UUID NOT NULL`, `asset_code_snapshot VARCHAR(40)`, `asset_name_snapshot VARCHAR(180)`, `location_id_snapshot UUID NULL`, `checklist_template_id UUID NOT NULL`, `checklist_template_version_id UUID NOT NULL`, `checklist_template_code_snapshot VARCHAR(32) NOT NULL`, `checklist_template_name_snapshot VARCHAR(160) NOT NULL`, `checklist_version_number_snapshot INTEGER NOT NULL`, `assignee_type VARCHAR(20) NOT NULL`, `assignee_user_id UUID NULL`, `assignee_team_id UUID NULL`, `assignee_name_snapshot VARCHAR(160) NULL`
   - Scheduling & idempotency: `occurrence_key VARCHAR(160) UNIQUE NOT NULL`, `idempotency_key VARCHAR(200) UNIQUE NOT NULL`, `due_at TIMESTAMPTZ NOT NULL`, `evaluated_at TIMESTAMPTZ NOT NULL`, `timezone_snapshot VARCHAR(64) NOT NULL`, `trigger_reason VARCHAR(24) NOT NULL DEFAULT 'SCHEDULED'`, `status VARCHAR(32) NOT NULL DEFAULT 'DUE'`, `is_open BOOLEAN NOT NULL DEFAULT TRUE`, `schedule_config_snapshot JSONB NOT NULL`
   - Future Phase 4 fields (nullable/dormant in Phase 3): `work_order_id UUID NULL`, `generation_attempt_count INTEGER NOT NULL DEFAULT 0`, `last_generation_error TEXT NULL`, `correlation_id VARCHAR(100) NULL`, `completed_at TIMESTAMPTZ NULL`
   - Timestamps: `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - Constraints: `status IN ('DUE', 'GENERATION_REQUESTED', 'GENERATED', 'GENERATION_FAILED', 'COMPLETED', 'CANCELLED', 'SKIPPED')`, `trigger_reason IN ('SCHEDULED', 'IMMEDIATE_ACTIVATION', 'CATCH_UP_RESUME')`, `is_open = (status IN ('DUE', 'GENERATION_REQUESTED', 'GENERATED', 'GENERATION_FAILED'))`, assignee cardinality check.
   - Indexes: `(organization_id, due_at)`, `(pm_schedule_id, due_at)`, `(organization_id, status, due_at)`, `(organization_id, asset_id, due_at)`, `(organization_id, assignment_batch_id, due_at)`, `(organization_id, location_id_snapshot, due_at)`.
4. **New Table `pm.occurrence_checkpoint_rules`:**
   - `id UUID PK`, `organization_id UUID NOT NULL`, `occurrence_id UUID NOT NULL REFERENCES pm.schedule_occurrences(id) ON DELETE CASCADE`, `pm_schedule_id UUID NOT NULL REFERENCES pm.pm_schedules(id)`, `schedule_checkpoint_rule_id UUID NOT NULL REFERENCES pm.schedule_checkpoint_rules(id)`
   - Immutable checkpoint & 7-field rule snapshot: `template_group_id`, `template_checkpoint_id`, `checkpoint_code_snapshot`, `group_name_snapshot`, `prompt_snapshot`, `response_type_snapshot`, `is_required_snapshot`, `instructions_snapshot`, `unit_snapshot`, `expected_value_snapshot`, `display_order`, `frequency_type` (`CHECK = 'TIME_BASED'`), `interval_value` (`1..9999`), `interval_unit` (`DAY|WEEK|MONTH|YEAR`), `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`
   - Due & open-guard columns: `rule_due_at TIMESTAMPTZ NOT NULL`, `is_open BOOLEAN NOT NULL DEFAULT TRUE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - **Critical Uniqueness Constraints:**
     - `uq_occ_cp_rules_occ_rule UNIQUE (occurrence_id, schedule_checkpoint_rule_id)` — prevents duplicate membership inside one occurrence.
     - **`uq_occ_cp_rules_single_open_per_rule UNIQUE (pm_schedule_id, schedule_checkpoint_rule_id) WHERE is_open = TRUE`** — PostgreSQL-enforced partial unique index guaranteeing **D9 rule #1** (zero duplicate open occurrences for the same `(schedule_id, checkpoint_rule_id)`) even under concurrent workers or resume races!
5. **New Table `pm.schedule_skipped_cycles`:**
   - `id UUID PK`, `organization_id UUID NOT NULL`, `pm_schedule_id UUID NOT NULL REFERENCES pm.pm_schedules(id)`, `schedule_checkpoint_rule_id UUID NOT NULL REFERENCES pm.schedule_checkpoint_rules(id)`, `missed_due_at TIMESTAMPTZ NOT NULL`, `detected_at TIMESTAMPTZ NOT NULL`, `skipped_cycle_count INTEGER NOT NULL DEFAULT 1` (`CHECK >= 1`), `reason VARCHAR(32) NOT NULL` (`CHECK IN ('SCHEDULE_PAUSED', 'WORKER_DOWNTIME', 'OPEN_OCCURRENCE_ACTIVE')`), `catchup_occurrence_id UUID NULL REFERENCES pm.schedule_occurrences(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - Index: `(pm_schedule_id, detected_at DESC)`, `(schedule_checkpoint_rule_id, detected_at DESC)`.
6. **New Table `pm.outbox_events`:**
   - Mirrors `core.outbox_events` (`main-backend/app/events/models.py:26-107`) without any cross-schema FK: `id UUID PK`, `event_type VARCHAR(100) NOT NULL`, `event_version INTEGER NOT NULL DEFAULT 1`, `aggregate_type VARCHAR(100) NOT NULL`, `aggregate_id VARCHAR(100) NOT NULL`, `organization_id UUID NOT NULL`, `idempotency_key VARCHAR(200) UNIQUE NULL`, `payload JSONB NOT NULL`, `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`, `correlation_id VARCHAR(100) NULL`, `causation_id VARCHAR(100) NULL`, `status VARCHAR(20) NOT NULL DEFAULT 'PENDING'` (`CHECK IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED')`), `attempts INTEGER NOT NULL DEFAULT 0`, `available_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `locked_at TIMESTAMPTZ NULL`, `locked_by VARCHAR(100) NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `published_at TIMESTAMPTZ NULL`, `last_error TEXT NULL`.
   - Partial indexes: `idx_pm_outbox_pending (available_at, created_at) WHERE status = 'PENDING'`, `idx_pm_outbox_processing (locked_at) WHERE status = 'PROCESSING'`.
7. **Downgrade Safety:** `downgrade()` drops `pm.outbox_events`, `pm.schedule_skipped_cycles`, `pm.occurrence_checkpoint_rules`, `pm.schedule_occurrences`, `pm.occurrence_code_seq`, and only the newly added columns/indexes/constraints on `pm.schedule_checkpoint_rules`, `pm.pm_schedules`, and `pm.assignment_batches`, restoring `0003` cleanly.

### B. Core Migration `0033_pm_occurrence_and_resume_permissions.py` (`down_revision = "0032"`)
- Idempotently seeds `pm.occurrences.view` (granted to `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN`), `pm.occurrences.view_scoped` (granted to `ADMIN`, `MANAGER`, `SUPERVISOR`), and (if approved in DG-5) `pm.assignments.resume` (granted to `ADMIN`, `MANAGER`). Clean reversible `downgrade()` removing only `0033` codes.

---

## 8. Recurrence Calculator Design

Implemented as a pure, stateless Python module `pm-scheduler/app/modules/preventive_maintenance/domain/recurrence.py` using stdlib `datetime`, `timedelta`, `calendar.monthrange`, and `zoneinfo.ZoneInfo` (zero external dependencies; `tzdata` for Windows is already declared in `pm-scheduler/pyproject.toml:24`):

1. **Strict Validation:**
   - Rejects any `frequency_type != TIME_BASED`, `interval_value < 1` or `> 9999`, unsupported `interval_unit`, naive `datetime` (requires timezone-aware UTC or localized `datetime`), or invalid IANA timezone string (`InvalidTimezoneError`).
2. **Local Calendar Arithmetic (`add_time_based_interval(base_utc, interval_value, interval_unit, tz_name) -> datetime`):**
   - Convert `base_utc` to local wall clock: `local = base_utc.astimezone(ZoneInfo(tz_name))`.
   - **`DAY`:** Calendar date + `timedelta(days=interval_value)`, preserving local wall-clock `(hour, minute, second, microsecond)` — NOT fixed `86400 * N` seconds (so a 1-day interval across a 23h or 25h DST day lands at the same local wall-clock time!).
   - **`WEEK`:** Calendar date + `timedelta(days=7 * interval_value)`, preserving local wall-clock time.
   - **`MONTH`:** Add `interval_value` to `(year, month)`: `target_day = min(local.day, calendar.monthrange(target_year, target_month)[1])`, preserving local wall-clock time.
     - Example: `2025-01-31` + `1 MONTH` → `2025-02-28` (non-leap); `2024-01-31` + `1 MONTH` → `2024-02-29` (leap); `2026-03-31` + `1 MONTH` → `2026-04-30`.
   - **`YEAR`:** `target_year = local.year + interval_value`, `target_day = min(local.day, calendar.monthrange(target_year, local.month)[1])`, preserving local wall-clock time.
     - Example: `2024-02-29` + `1 YEAR` → `2025-02-28`; `2024-02-29` + `4 YEAR` → `2028-02-29` (see DG-2).
   - Resolve target local wall time through DST boundary policy (Section 9) and return timezone-aware UTC (`datetime(..., tzinfo=timezone.utc)`).
3. **First-Due Calculation (`compute_first_due_at(effective_start_date, activated_at_utc, first_due_mode, interval_value, interval_unit, tz_name)`):**
   - `INTERVAL_AFTER_EFFECTIVE` (default): anchor `effective_start_date` at local start-of-day (`00:00:00` in `tz_name`, see DG-1), apply `add_time_based_interval(...)`, return UTC instant.
   - `IMMEDIATE`: return `activated_at_utc` (due immediately upon activation).
4. **Rolling Completion-Based Recurrence (`compute_next_due_from_completion(qualifying_completion_at_utc, interval_value, interval_unit, tz_name)`):**
   - Computes `add_time_based_interval(qualifying_completion_at_utc, interval_value, interval_unit, tz_name)`.
   - Called ONLY for the checkpoint rules included in that occurrence (`pm.occurrence_checkpoint_rules`), leaving all other checkpoint rules on the schedule untouched.
5. **Catch-Up Skipped-Cycle Counter (`compute_missed_cycles(due_at_utc, reference_utc, interval_value, interval_unit, tz_name) -> int`):**
   - Deterministically steps calendar intervals forward from `due_at_utc` until `next_step > reference_utc` (bounded O(log) / fast loop) to record exact missed service cycles when recovering from pause or downtime without generating a backlog burst.

---

## 9. Timezone & DST Treatment

1. **Snapshot Stability:** Each asset's `PmSchedule` persists `timezone` (validated IANA string) and `timezone_source` at creation/activation from Core's cascade (`ASSET_LOCATION` → `ANCESTOR_LOCATION` → `ORGANIZATION_FALLBACK`). The evaluator ALWAYS reads `schedule.timezone` and NEVER dynamically re-resolves or mutates an active schedule's timezone when a Core location timezone is later edited.
2. **UTC Storage / Local Calculation:** All `TIMESTAMPTZ` columns (`first_due_at`, `last_completed_at`, `next_due_at`, `due_at`, `evaluated_at`) are stored in UTC; all `DAY`/`WEEK`/`MONTH`/`YEAR` calendar arithmetic executes in `ZoneInfo(schedule.timezone)`.
3. **DST Boundary Policies (Recommended Defaults — Marked as Decision Gate DG-3):**
   - **Spring-Forward Nonexistent Local Time** (e.g., `2026-03-08 02:30` in `America/New_York`, where clocks jump `02:00 → 03:00`): Detect via round-trip check (`candidate.astimezone(timezone.utc).astimezone(tz)` local wall time != requested local wall time). Shift forward by the DST gap (`+1h` → `03:30 EDT`, UTC `07:30Z`), matching RFC 5545 / standard industrial scheduler determinism.
   - **Fall-Back Ambiguous Local Time** (e.g., `2026-11-01 01:30` in `America/New_York`, occurring twice): Deterministically select `fold=0` (first occurrence, pre-transition EDT instant `05:30Z`), reproducible identically across Python restarts and operating systems.

---

## 10. Occurrence Schema & Immutable Membership Design

- **Parent (`pm.schedule_occurrences`):** One immutable event record representing a due cycle for **one asset's `PmSchedule`**. Carries `occurrence_code` (`PMO-000001`), unique `occurrence_key`, unique `idempotency_key`, `due_at`, `evaluated_at`, `timezone_snapshot`, `trigger_reason`, `status`, `is_open`, `schedule_config_snapshot` (JSONB snapshot of batch/schedule/assignee/template metadata), and nullable Phase 4 `work_order_id`.
- **Child Membership (`pm.occurrence_checkpoint_rules`):** One immutable row per due `ScheduleCheckpointRule` included in that occurrence, snapshotting:
  - `template_group_id`, `template_checkpoint_id`, `checkpoint_code_snapshot`, `group_name_snapshot`, `prompt_snapshot`, `response_type_snapshot`, `instructions_snapshot`, `unit_snapshot`, `expected_value_snapshot`, `display_order`
  - All 7 Phase 2.1 configuration fields: `frequency_type`, `interval_value`, `interval_unit`, `is_required_snapshot`, `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`
  - `rule_due_at` (the exact `next_due_at` of that rule when captured) and `is_open` (synchronized with parent occurrence open state).
- **Immutability Guarantee:** No update or append API exists for `pm.occurrence_checkpoint_rules` membership. Checkpoints becoming due in a later evaluation tick produce a new `ScheduleOccurrence`; already-created occurrences are never mutated.

---

## 11. Evaluation-Window & Grouping Proposal

To make grouping deterministic, concurrency-safe, and free of split-brain occurrences across replicas:

1. **Consistent Tick Clock:** Each evaluator cycle captures a single UTC instant `evaluation_at = clock.now_utc()` (default `datetime.now(timezone.utc)`; injectable in unit/integration tests for 100% deterministic testing).
2. **Schedule-First Claiming:** The worker selects up to `evaluator_batch_size` (default `50`) candidate `ACTIVE` schedules with `next_evaluation_due_at <= evaluation_at` ordered by `(next_evaluation_due_at ASC, id ASC)` using `SELECT ... FROM pm.pm_schedules ... FOR UPDATE SKIP LOCKED`.
3. **Atomic Per-Schedule Evaluation (`PmEvaluationService.evaluate_schedule_locked`):**
   - Locking the **`pm.pm_schedules` row** serializes every concurrent worker tick, pause, resume, or completion-advancement operation for that asset! Two workers can never evaluate the same asset concurrently or split its due checkpoint set.
   - Re-verify `schedule.status == 'ACTIVE'`.
   - Fetch all active `ScheduleCheckpointRule` rows for `schedule.id` with `next_due_at IS NOT NULL AND next_due_at <= evaluation_at`.
   - Filter out any rule that already has an open occurrence (`EXISTS` row in `pm.occurrence_checkpoint_rules` where `pm_schedule_id = schedule.id AND schedule_checkpoint_rule_id = rule.id AND is_open = TRUE`).
   - If zero eligible rules remain: update `schedule.last_evaluated_at = evaluation_at` and refresh `schedule.next_evaluation_due_at = MIN(next_due_at)` over active rules without open occurrences (or `NULL` if all active rules currently have open occurrences — preventing hot spin-polling!).
   - If ≥ 1 eligible rules are due:
     - Check whether any eligible rule is >1 interval overdue (e.g. after worker downtime); if so, record the skipped historical cycles in `pm.schedule_skipped_cycles` (`reason = 'WORKER_DOWNTIME'`) and increment `missed_cycles_count` / `missed_cycles_total` without creating multiple occurrences (D9).
     - Compute deterministic keys:
       - `rule_set_hash = sha256(",".join(f"{r.id}:{r.next_due_at.isoformat()}" for r in sorted_rules))[:24]`
       - `occurrence_key = f"occ:{schedule.id}:{min_due_at.strftime('%Y%m%dT%H%M%SZ')}:{rule_set_hash}"`
       - `idempotency_key = f"pm:{schedule.id}:{occurrence_key}"`
     - Create **one** `ScheduleOccurrence` (`due_at = min(r.next_due_at)` — see DG-4, `evaluated_at = evaluation_at`, `status = 'DUE'`, `is_open = TRUE`), all corresponding `OccurrenceCheckpointRule` rows (`is_open = TRUE`), and 1 `PmOutboxEvent` (`pm.occurrence.created.v1`, `idempotency_key = idempotency_key`) in the **same PostgreSQL transaction**.
     - Update `schedule.last_evaluated_at = evaluation_at` and recompute `schedule.next_evaluation_due_at` from remaining active rules that do not have an open occurrence.
4. **Later Due Rules:** Rules with `next_due_at > evaluation_at` are untouched and will be collected into a future occurrence on a subsequent tick.

---

## 12. Concurrency, Locking & Idempotency Design

Four layered protections guarantee zero duplicate occurrences under multi-worker concurrency, retries, and crash recovery:

1. **Row-Level Claiming (`FOR UPDATE SKIP LOCKED`):** Concurrent evaluator workers claim disjoint `pm.pm_schedules` rows and never contend or duplicate work for the same asset.
2. **Schedule-Row Serialization:** `activate`, `pause`, `resume`, `evaluate_schedule`, and `advance_rules_for_occurrence_completion` all lock the target `pm.pm_schedules` row (`FOR UPDATE`), eliminating race conditions between resume catch-up and background ticks.
3. **Database Uniqueness Safety Nets:**
   - `UNIQUE (occurrence_key)` and `UNIQUE (idempotency_key)` on `pm.schedule_occurrences`.
   - `UNIQUE (occurrence_id, schedule_checkpoint_rule_id)` on `pm.occurrence_checkpoint_rules`.
   - **Partial Unique Index `uq_occ_cp_rules_single_open_per_rule UNIQUE (pm_schedule_id, schedule_checkpoint_rule_id) WHERE is_open = TRUE`** — guarantees at the PostgreSQL engine level that a checkpoint rule can NEVER have two open occurrences simultaneously.
4. **Atomic Rollback & Zero External I/O Under Locks:** All occurrence, membership, skipped-cycle, and outbox rows commit in a single PostgreSQL transaction; the evaluator never calls Core HTTP endpoints or RabbitMQ inside a database transaction.

---

## 13. Pause / Resume & Catch-Up Implementation Design (D9)

- **Pause (`POST /api/v1/pm/assignments/{batch_id}/pause` — existing, preserved):**
  - Sets batch and `ACTIVE` child schedules to `PAUSED` (`paused_at = now_utc`).
  - Existing `pm.schedule_occurrences` are NEVER modified, cancelled, or deleted.
  - Evaluator skips `PAUSED` schedules automatically (`WHERE status = 'ACTIVE'`).
- **Resume (`POST /api/v1/pm/assignments/{batch_id}/resume` — new in Phase 3):**
  - Locks batch and child schedules `FOR UPDATE`.
  - **Idempotency:** If batch is already `ACTIVE` or `PARTIALLY_ACTIVE`, returns current batch state cleanly without creating duplicate catch-up occurrences. Rejects `DRAFT` or `ARCHIVED` with HTTP `409`.
  - Transitions `PAUSED` child schedules/links back to `ACTIVE` (preserving `REJECTED` assets), sets `resumed_at = now_utc`, and restores batch status to `ACTIVE` (or `PARTIALLY_ACTIVE` if rejected assets exist).
  - **D9 Catch-Up per Resumed Schedule:**
    - For each active rule with `next_due_at <= now_utc`:
      - If an open occurrence already exists for `(schedule_id, rule_id)`: record missed cycle count if additional intervals elapsed (`reason = 'OPEN_OCCURRENCE_ACTIVE'`), create **zero** new occurrence.
      - Otherwise: compute `missed = compute_missed_cycles(rule.next_due_at, now_utc, ...)` (if `missed >= 1`, record 1 summary row in `pm.schedule_skipped_cycles` with `skipped_cycle_count = missed`, `reason = 'SCHEDULE_PAUSED'`, and increment `rule.missed_cycles_count` + `schedule.missed_cycles_total`).
    - Collect all overdue rules without an open occurrence on that asset schedule into **at most one** grouped `ScheduleOccurrence` (`trigger_reason = 'CATCH_UP_RESUME'`, `due_at = min(rule.next_due_at)`, `evaluated_at = now_utc`), link `catchup_occurrence_id` on the skipped-cycle rows, refresh `schedule.next_evaluation_due_at`, and commit atomically.
    - Rules whose `next_due_at > now_utc` remain untouched on their original schedule.
  - Because `uq_occ_cp_rules_single_open_per_rule` is committed atomically with the catch-up occurrence, process crashes/restarts or repeated resume calls cannot duplicate catch-up occurrences or produce a backlog burst.
- **Archive (`POST /api/v1/pm/assignments/{batch_id}/archive` — existing, preserved):**
  - Preserves all historical schedules, occurrences, membership snapshots, and skipped-cycle records intact (zero hard deletes).

---

## 14. Outbox / Inbox Event Boundaries (Phase 3 vs. Phase 4)

| Messaging Artifact | Phase 3 Scope | Phase 4 Scope (Explicitly Excluded From Phase 3) |
|---|---|---|
| `pm.outbox_events` table & transactional staging | **IN SCOPE** — stages `pm.occurrence.created.v1` atomically with `ScheduleOccurrence` using MaintOps `EventEnvelope` (`producer = "pm-scheduler"`, `correlation_id`, `causation_id`, `idempotency_key`) | Reused to stage `pm.work_order.create.requested.v1` |
| `pm.work_order.create.requested.v1` command | **EXCLUDED** | Published by PM Scheduler to request Core PM Work Orders |
| RabbitMQ publishing (`aio-pika` + `pm-scheduler-outbox-publisher`) | **DECISION GATE (DG-6)** — Recommended: keep `pm.outbox_events` durable in PostgreSQL in Phase 3 without binding speculative queues (since `mandatory=True` rejects unbound routing keys); wire `aio-pika` + `cmms_messaging` + `pm-scheduler-outbox-publisher` in Phase 4 alongside the Core consumer | Full RabbitMQ publisher + consumer topology on `cmms.events` / `cmms.dlx` |
| `pm.inbox_events` & Core WO completion consumer (`work_order.pm_created.v1`, `pm_generation_rejected.v1`, `pm_verified.v1`, `pm_closed.v1`) | **EXCLUDED** (Phase 3 implements the pure recurrence-advancement service method `advance_rules_for_occurrence_completion` & unit/integration tests only) | Consumer worker (`app.workers.core_event_consumer`) + `pm.inbox_events` + reconciliation |
| `notification-service` / PM due notifications | **EXCLUDED** | Deferred beyond Phase 3 |

---

## 15. Calendar / Agenda API & Permissions

All endpoints live under `/api/v1/pm/` (already routed by Nginx to `pm-scheduler:8000`) and delegate authentication, permission checks, `visibility_scope`, and `accessible_asset_ids` to Core `POST /internal/pm/authorize`:

| Method | Endpoint | Required Permission | Purpose & Filters |
|---|---|---|---|
| `GET` | `/api/v1/pm/calendar` | `pm.occurrences.view` (scoped via `pm.occurrences.view_scoped`) | Calendar/Agenda feed over `[from_at, to_at]` (required bounded range, e.g. max 366 days). Filters: `asset_id`, `location_id`, `assignment_batch_id`, `pm_schedule_id`, `assignee_type`, `assignee_user_id`, `assignee_team_id`, `status`, `due_state` (`UPCOMING \| DUE \| OVERDUE \| COMPLETED`), `page`, `page_size`. Returns **only persisted** `pm.schedule_occurrences` and persisted active `ScheduleCheckpointRule.next_due_at` entries in range — zero client-side recurrence and zero fabricated future projections (see DG-7). |
| `GET` | `/api/v1/pm/occurrences` | `pm.occurrences.view` | Server-side paginated occurrence list. Filters: `from_due_at`, `to_due_at`, `asset_id`, `location_id`, `assignment_batch_id`, `pm_schedule_id`, `status`, `overdue_only`, `page`, `page_size`. |
| `GET` | `/api/v1/pm/occurrences/{occurrence_id}` | `pm.occurrences.view` | Single occurrence detail including immutable `checkpoint_rules` snapshot membership (with `is_required_snapshot` and all 3 evidence policies). Enforces org + assignee + location/asset scope; returns `404` on cross-org/unauthorized IDOR. |
| `POST` | `/api/v1/pm/assignments/{batch_id}/resume` | `pm.assignments.resume` (or `pm.assignments.pause`, see DG-5) | Resumes a `PAUSED` batch and applies D9 single-overdue catch-up atomically. |
| `GET` | `/api/v1/pm/diagnostics/evaluator` | `pm.schedules.view_scoped` (or `pm.occurrences.view_scoped`) | Lightweight persisted scheduler diagnostics: active/paused schedule counts, due/overdue open occurrence counts, skipped-cycle totals, pending outbox count, and last evaluation timestamp (no Phase 7 Prometheus stack). |

### Core RBAC Permission Grants (`0033_pm_occurrence_and_resume_permissions.py`)
- `pm.occurrences.view`: `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` (custom-role assignable).
- `pm.occurrences.view_scoped`: `ADMIN`, `MANAGER`, `SUPERVISOR` (keeps `TECHNICIAN` strictly `ASSIGNED_ONLY`).
- `pm.assignments.resume` (if approved in DG-5): `ADMIN`, `MANAGER`.
- `internal_pm_router.py::_derive_pm_visibility_scope` extended for `pm.occurrences.view` using `PM_OCCURRENCE_SCOPED_VIEW_PERMISSIONS = PM_MANAGEMENT_PERMISSIONS | {"pm.occurrences.view_scoped"}` (zero hardcoded role names).

---

## 16. Required Test Plan

Executed exclusively against isolated `cmms_test`:

1. **Recurrence Calculator Unit Tests (`pm-scheduler/tests/unit/test_pm_phase3_recurrence_calculator.py`):**
   - `DAY`, `WEEK`, `MONTH`, `YEAR` positive intervals (`1..9999`); invalid interval/unit/`USAGE_BASED`/`CONDITION_BASED`/naive datetime/invalid IANA timezone rejections.
   - Month-end clamping: `Jan 31 + 1 MONTH` → `Feb 28` (2025 non-leap) & `Feb 29` (2024 leap); `Mar 31 + 1 MONTH` → `Apr 30`; `May 31 + 1 MONTH` → `Jun 30`.
   - Leap-year annual cases: `2024-02-29 + 1 YEAR` → `2025-02-28`; `2024-02-29 + 4 YEAR` → `2028-02-29`.
   - DST transitions (`America/New_York`, `Europe/Berlin`) & non-DST IANA zones (`Asia/Kolkata`, `UTC`): local wall-clock preservation vs fixed-second drift, spring-forward nonexistent wall time resolution, fall-back ambiguous `fold=0` determinism, midnight date-boundary rollover across timezones.
   - First-due modes: `INTERVAL_AFTER_EFFECTIVE` vs `IMMEDIATE`.
   - Rolling completion-based recurrence (`next_due_at = qualifying_completion_at + interval`), including delayed qualifying completion (late completion shifts next due forward cleanly without retroactive drift).
   - Timezone snapshot invariance (calculator always honors persisted schedule timezone snapshot).
2. **Occurrence Service Tests (`pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py`):**
   - Single due checkpoint creates 1 occurrence with 1 membership row preserving all 7 rule fields (`is_required_snapshot` + 3 evidence policies + frequency).
   - Multiple checkpoints due on the same asset at `evaluation_at` group into 1 occurrence with exact due subset.
   - Later due checkpoints form a distinct later occurrence; earlier occurrence's membership is strictly immutable.
   - Open-occurrence guard prevents duplicating a due rule while an earlier occurrence remains open.
   - Repeated service ticks at the same or later `evaluation_at` are idempotent.
   - Multi-asset batch creates independent due states and independent occurrences per asset; completing one occurrence advances ONLY its included checkpoint rules on that asset.
3. **Database & Concurrency Tests (`test_pm_phase3_occurrences_and_calendar.py`):**
   - Two evaluator workers invoked concurrently (`asyncio.gather`) against the same eligible schedule produce exactly 1 occurrence (verified via `FOR UPDATE SKIP LOCKED` + partial unique index).
   - Direct DB insertion of duplicate `occurrence_key`, duplicate `idempotency_key`, duplicate `(occurrence_id, schedule_checkpoint_rule_id)`, or second `is_open = TRUE` row for the same `(pm_schedule_id, schedule_checkpoint_rule_id)` raises PostgreSQL `IntegrityError`.
   - Simulated mid-transaction failure rolls back cleanly leaving zero orphan occurrence or membership rows; subsequent retry succeeds cleanly without duplicates.
4. **Pause / Resume & Catch-Up Tests (`test_pm_phase3_occurrences_and_calendar.py`):**
   - Paused schedule produces zero new occurrences across evaluator ticks; existing occurrences remain intact.
   - Resuming an overdue schedule after multiple missed intervals creates **at most one** `CATCH_UP_RESUME` occurrence and records exact skipped cycles in `pm.schedule_skipped_cycles` + `missed_cycles_count`.
   - Repeated `POST /resume` calls return idempotently with zero duplicate catch-up occurrences.
   - Extended worker downtime (multiple missed cycles while `ACTIVE`) recovers with a single overdue occurrence + recorded `WORKER_DOWNTIME` skipped cycles (zero backlog burst).
   - Archiving preserves all occurrences, memberships, and skipped-cycle history.
5. **Calendar / Agenda API, RBAC & Migration Tests (`test_pm_phase3_occurrences_and_calendar.py` + `test_pm_internal_and_permissions_phase2.py`):**
   - `GET /api/v1/pm/calendar` and `GET /api/v1/pm/occurrences` date-range, asset, location, batch, schedule, status, and overdue filtering + pagination + zero fabricated future occurrences.
   - Role/permission matrix: `ADMIN`/`MANAGER` (`ORG_SCOPED`), `SUPERVISOR` (location-scoped assets only), `TECHNICIAN` (`ASSIGNED_ONLY` personal/team), custom role, unauthorized (`403`), cross-org IDOR (`404`), out-of-scope asset IDOR (`404`).
   - Migration `0004` upgrade/downgrade round-trip preserving existing `0003` schedules (backfilling `first_due_mode = 'INTERVAL_AFTER_EFFECTIVE'`) + `autogenerate.compare_metadata` zero `remove_table` diffs + Core `0033` upgrade/downgrade round-trip.

---

## 17. Compatibility & Rollback Considerations

- **Backward Compatibility with Phase 2 / 2.1 Callers:**
  - `first_due_mode` defaults to `'INTERVAL_AFTER_EFFECTIVE'` on both API requests (`AssignmentBatchCreateRequest` / `AssignmentBatchUpdateRequest`) and PostgreSQL `0004` columns, so existing Phase 2/2.1 clients continue functioning unchanged.
  - Existing `ACTIVE` Phase 2/2.1 schedules upgraded from `0003 → 0004` have `next_due_at IS NULL` initially; migration `0004` (or an idempotent post-upgrade backfill step inside `0004`) should cleanly initialize `first_due_at` and `next_due_at` for any pre-existing `ACTIVE` schedules (or leave `DRAFT` schedules `NULL` until activation).
- **Safe Rollback:**
  - PM `0004` `downgrade()` drops only the new Phase 3 tables, sequence, indexes, and additive columns, cleanly restoring `0003` without affecting `0001`–`0003` assignment/schedule/evidence data.
  - Core `0033` `downgrade()` revokes and removes only the Phase 3 permission codes, cleanly restoring `0032` without affecting legacy `pm.schedules.*` or Phase 1/2 permissions.
  - `pm-scheduler-evaluator` worker can be stopped independently without affecting HTTP API availability.

---

## 18. Unresolved Decisions Requiring Owner Approval

Please review and approve (or override) the following **7 concrete decision gates** before Phase 3 implementation begins:

| Gate | Question / Ambiguity | Recommended Default | Impact if Changed |
|---|---|---|---|
| **DG-1** | **Local time-of-day anchor for `effective_start_date` (`DATE`):** Phase 2 stores `effective_start_date` as a `DATE` with no time-of-day. What local wall time anchors `first_due_at = effective_start_date + interval`? | **`00:00:00` local start-of-day** in the schedule's persisted IANA timezone (`IMMEDIATE` uses exact `activated_at` UTC instant). Do not add a time-of-day UI/API picker in V1 unless needed. | Adding an optional `anchor_time_local: time` column on batch/schedule if plants need e.g. `08:00` shift-start due times. |
| **DG-2** | **Leap-day annual recurrence (`Feb 29 + 1 YEAR`):** Not explicitly spelled out in `04`. | **Clamp to `Feb 28`** in non-leap years (`2024-02-29 + 1 YEAR → 2025-02-28`) and preserve `Feb 29` when target year is a leap year (`+ 4 YEAR → 2028-02-29`), consistent with month-end clamping. | Alternative (`Mar 1`) would diverge from month-end clamping semantics. |
| **DG-3** | **DST boundary resolution (nonexistent spring-forward wall time & ambiguous fall-back wall time):** Not explicitly specified in `04`. | **Spring-forward gap → shift forward by gap duration** (e.g. `02:30` nonexistent → `03:30` DST); **fall-back overlap → `fold=0`** (first pre-transition occurrence). Deterministic across restarts. | Changing `fold` or gap shift changes UTC instant by 1 hour on 2 days/year in DST zones. |
| **DG-4** | **Grouped occurrence `due_at` when multiple due checkpoints have different `next_due_at` values:** e.g. CP1 was due at `T-2h` and CP2 at `T-10m` when evaluated at `T`. | Set parent `ScheduleOccurrence.due_at = min(rule.next_due_at)` (earliest overdue instant so overdue SLA is never understated), while each child `OccurrenceCheckpointRule` stores its exact `rule_due_at`. | Setting parent `due_at = evaluation_at` would hide how long the earliest checkpoint has been overdue. |
| **DG-5** | **Resume permission & schedule-level pause/resume scope:** Should `POST /assignments/{batch_id}/resume` require a dedicated `pm.assignments.resume` permission (granted to `ADMIN`, `MANAGER`) or reuse `pm.assignments.pause`? And should Phase 3 also add per-schedule `POST /schedules/{schedule_id}/pause` & `/resume` endpoints? | Add dedicated **`pm.assignments.resume`** (clear audit/RBAC separation) AND include **batch-level `POST /assignments/{batch_id}/resume`** plus **schedule-level `POST /schedules/{schedule_id}/pause` and `/resume`** (enabling single-machine maintenance hold without pausing an entire multi-asset batch). | Omitting schedule-level pause/resume restricts pausing to batch-wide operations until a later phase. |
| **DG-6** | **Phase 3 Outbox Publishing vs. Staging Boundary:** Because MaintOps RabbitMQ publishing uses `mandatory=True` (`Basic.Return` error if no queue is bound), should Phase 3 stage `pm.outbox_events` (`pm.occurrence.created.v1`) durably in PostgreSQL and defer `aio-pika` + RabbitMQ queue binding + `pm-scheduler-outbox-publisher` to Phase 4 when the Core consumer exists, OR bind a durable `pm.events` queue in Phase 3? | **Stage `pm.outbox_events` durably in PostgreSQL in Phase 3** (plus testable `OutboxEvent` persistence & payload contract), and wire `aio-pika` + `cmms_messaging` + `pm-scheduler-outbox-publisher` + `pm.inbox_events` in **Phase 4** alongside the Core Work Order consumer. | Wiring live RabbitMQ publishing in Phase 3 requires declaring an unconsumed buffer queue and adding `aio-pika` + `cmms_messaging` before any Phase 4 consumer exists. |
| **DG-7** | **Calendar API (`GET /api/v1/pm/calendar`) upcoming items scope:** For future dates inside `[from_at, to_at]` beyond the immediate next due date, confirm Calendar returns ONLY persisted `ScheduleOccurrence` rows and each active rule's current persisted `next_due_at` (no speculative projected future cycles). | **Confirm persisted-only:** return persisted occurrences + persisted active `ScheduleCheckpointRule.next_due_at` grouped by `(pm_schedule_id, due_at)` — zero fabricated future occurrences. | Speculative projections would contradict rolling completion-based recurrence (`next_due_at = completion + interval`). |

---

## 19. Explicit Read-Only Confirmation

**Strict Read-Only Guarantee Confirmed:**
- **Zero** backend or frontend source files were modified.
- **Zero** Alembic migrations were created, edited, upgraded, or downgraded.
- **Zero** test files, `pyproject.toml`, Docker Compose, or Nginx files were edited.
- **Zero** packages were installed or upgraded.
- **Zero** database writes, seeds, or mutating commands were executed against `cmms_test`, `generic_cmms`, or `generic_cmms_v1`.
- **Zero** Git branches or commits were created.
- The **only** file created during this assessment is this report: `docs/implementation/PM_PHASE_3_READ_ONLY_READINESS_REPORT.md`.

**Stopping here per the mandatory Phase 3 readiness stop condition.** Ready for ChatGPT architectural review, decision-gate sign-off (`DG-1`–`DG-7`), and explicit Phase 3 implementation authorization.

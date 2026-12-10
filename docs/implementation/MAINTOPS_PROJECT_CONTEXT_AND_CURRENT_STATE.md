# MaintOps — Project Context and Current State

## Technical Handover Document (Verified Read-Only Audit)

| Field | Value |
|---|---|
| **Project** | MaintOps — Generic CMMS Platform |
| **Repository** | `generic-cmms-platform` (opened workspace root) |
| **Audit date** | 2026-12-09 |
| **Audit mode** | Read-only discovery + single handover document |
| **Branch** | `feature/checklist-pm` |
| **HEAD SHA** | `1218cedfce6600fa5d888f91a7520b0fa4167a8e` |
| **Working-tree entries** | 79 (`git status --short` line count, verified 2026-12-09) |
| **Core Alembic head** | `0033` |
| **PM Scheduler Alembic head** | `0004` |
| **Notification Alembic head** | `0006` |
| **Phase 4 implementation** | **NOT STARTED** |

### Statement labels used in this document

| Label | Meaning |
|---|---|
| **Verified from source** | Confirmed by inspecting repository code, migrations, compose, or Git metadata |
| **Verified from documentation** | Confirmed by reading MaintOps docs/reports in `docs/` |
| **Owner-approved decision** | Binding decision from owner-approved conversation / ADR / architecture pack |
| **Inference / recommendation** | Reasonable engineering conclusion; not a binding product decision |
| **Unresolved** | Explicitly open; must not be silently invented |

---

## 1. Project Overview

MaintOps is an on-premises, modular Computerized Maintenance Management System (CMMS) for industrial manufacturing and facility operations. The monorepo delivers:

- Organization identity, users, teams, RBAC and location-scoped access
- Hierarchical locations and a full Asset Management suite
- Inventory / spare parts foundation
- Checklist catalogue and immutable template versions
- Preventive Maintenance (PM) assignment batches, asset-level schedules, durable Time Based evaluation and occurrences
- Notification delivery for identity lifecycle emails
- Planned Core Work Order lifecycle, checklist execution, planner/technician frontends, CBM and PdM

**Verified from documentation:** root `README.md`, `docs/architecture/Generic_Industrial_Maintenance_Platform_PRD_V1.1_Updated.md`, PM architecture pack `docs/architecture/preventive-maintenance/00_README_AND_DOCUMENT_PRECEDENCE.md`.

**Why it exists:** Provide a permission-driven, service-bounded industrial maintenance platform that separates Core business truth (identity, assets, checklists, work orders) from specialized engines (PM scheduling, notifications, later CBM/PdM), with RabbitMQ used only as transport.

---

## 2. Product Goals and Functional Scope

### In-scope for the PM Checklist V1 delivery (architecture pack)

- Machine-independent Checklist Templates with immutable published versions
- Seeded 9 standard groups and 119 checkpoint library rows (no frequency at catalogue/template level)
- Assignment Batch parent → one independent PM Schedule per asset
- Batch-common checkpoint configuration and Time Based frequency in V1
- One primary assignee mode (architecture: `USER`/`TEAM`; implementation: `TECHNICIAN`/`TEAM` — see §27)
- Durable Time Based recurrence, occurrences, D9 catch-up, Calendar/Agenda APIs
- Core Work Order integration (Phase 4), then checklist execution + Technician Web (Phase 5), planner UX (Phase 6)

**Owner-approved decision / Verified from documentation:** PM pack `00`–`08`, `06_PHASED_IMPLEMENTATION_PLAN_FOR_ANTIGRAVITY.md`, ADR-001.

### Explicitly deferred from this V1 PM delivery

- Usage Based and Condition Based PM frequency
- Inventory parts reservation/consumption on Work Orders
- Visual Node-Based Workflow Designer
- Work Requests module (as Phase 4 scope)
- CBM / PdM services
- Mobile field app maturity
- PM notification templates (notification-service currently has no PM event contracts)

---

## 3. Monorepo Directory Map

**Verified from source** (workspace root listing + `README.md` / `docs/architecture/repository-layout.txt` where present):

```text
generic-cmms-platform/
├── main-backend/                 # Core Domain FastAPI modular monolith
├── pm-scheduler/                 # PM Assignment + recurrence + occurrences engine
├── notification-service/         # Email inbox consumer + SMTP dispatcher
├── web-frontend/                 # React 18 + Vite primary web app
├── mobile-frontend/              # Expo scaffold (M14)
├── cbm-service/                  # Deferred scaffold
├── pdm-service/                  # Deferred scaffold
├── api-contracts/                # OpenAPI / event contract placeholders
├── infrastructure/               # nginx, monitoring, object-storage helpers
├── deployments/
│   └── docker-compose/
│       ├── local/docker-compose.yml
│       └── customer/             # Customer deployment configs
├── docs/
│   ├── architecture/             # PRD, module specs, PM pack, messaging
│   ├── implementation/           # Phase reports + this handover
│   ├── adr/                      # Service-boundary ADRs
│   ├── api/, design/
│   └── README.md
├── scripts/
├── .github/                      # ci-python.yml, ci-web.yml
├── .env.example
├── SETUP_GUIDE.md
├── MIGRATIONS_GUIDE.md
└── README.md
```

---

## 4. Technology Stack

| Layer | Technology | Evidence | Label |
|---|---|---|---|
| Core API | FastAPI, uvicorn, pydantic v2, SQLAlchemy 2 async, Alembic, psycopg3, Argon2, PyJWT, aio-pika, structlog | `main-backend/pyproject.toml` | Verified from source |
| PM Scheduler | FastAPI, SQLAlchemy 2 async, Alembic, httpx, structlog; **no aio-pika yet** | `pm-scheduler/pyproject.toml` | Verified from source |
| Notification | FastAPI, aio-pika, aiosmtplib, Alembic | `notification-service/pyproject.toml` | Verified from source |
| Web | React 18, TypeScript, Vite 5, TanStack Query, Zustand, Axios, Tailwind 3, Ant Design 6, Radix, Vitest | `web-frontend/package.json` | Verified from source |
| Mobile | Expo Router scaffold; empty dependencies | `mobile-frontend/package.json` | Verified from source |
| Data | PostgreSQL shared server; schemas `core`, `inventory`, `pm`, `notifications` | migrations + compose | Verified from source |
| Messaging | RabbitMQ topic exchange `cmms.events` + DLX `cmms.dlx` | `main-backend/app/events/topology.py` | Verified from source |
| Gateway | nginx reverse proxy / rate limit | `infrastructure/nginx/conf.d/default.conf` | Verified from source |

---

## 5. Service Architecture

```mermaid
flowchart LR
  Browser["web-frontend"] --> GW["nginx :8080"]
  GW -->|"/api/v1/pm/*"| PM["pm-scheduler"]
  GW -->|"/api/v1/*"| Core["main-backend"]
  PM -->|"X-Internal-Service-Key + X-User-Authorization"| Core
  Core -->|"outbox publisher"| RMQ["RabbitMQ cmms.events"]
  RMQ --> NS["notification-service consumer"]
  NS --> SMTP["Mailpit / SMTP"]
  Eval["pm-scheduler-evaluator"] --> PMdb[("schema pm")]
  Core --> Coredb[("schema core + inventory")]
  NS --> NSdb[("schema notifications")]
```

### Service ownership matrix

| Service | Owns | Must never own | Label |
|---|---|---|---|
| **main-backend (Core)** | Identity, JWT, RBAC, users/teams, locations, assets, documents, inventory, checklist catalogue/templates, eventual Work Order lifecycle + checklist execution, `core.outbox_events` | PM recurrence calculation, occurrence generation, PM calendar truth | Verified from source + docs |
| **pm-scheduler** | Assignment Batches, asset PM Schedules, checkpoint frequency rules, recurrence, occurrences, skipped cycles, PM Calendar read model, `pm.outbox_events` staging | Core WO tables, JWT issuance, direct Core DB writes | Verified from source + docs |
| **notification-service** | Inbox dedupe, notification jobs, delivery attempts, SMTP templates/history | PM/WO business truth | Verified from source |
| **RabbitMQ** | Transport | Business source of truth | Owner-approved / docs |
| **cbm-service / pdm-service** | Future specialized engines | Core tables | Deferred scaffold |

**Design principle confirmation:** Architecture pack and `docs/adr/ADR-001-service-boundaries.md` state Core owns Work Orders; PM requests WO creation via API/event contract. **Verified from source:** no Core WO tables exist yet; PM never writes Core WO tables.

**Deviation / stale docs:** Root `README.md` still describes `pm-scheduler` as “Scaffolded (M16–M18)”. Source shows Phases 2–3 implemented. Label: **Verified from source** vs **stale documentation**.

---

## 6. Backend Architecture

### 6.1 main-backend (Core)

| Concern | Location | Notes |
|---|---|---|
| Entry | `main-backend/app/main.py` | `create_app()`, lifespan engine init/close |
| Aggregate router | `main-backend/app/api/router.py` | Mounts health + domain routers |
| DB session | `main-backend/app/database/session.py` | Async SQLAlchemy + Psycopg3 |
| Model registry | `main-backend/app/database/all_models.py` | events, access_control, assets, attachments, checklists, documents, identity, inventory, locations — **not** work_orders |
| Auth | `app/core/security.py`, `security_schemes.py` | Argon2id + HS256 JWT (`sub` only in access token) |
| Internal S2S | `app/core/internal_auth.py` | `X-Internal-Service-Key` |
| RBAC | `app/modules/access_control/` | `require_permission`, effective permissions join |
| Outbox | `app/events/{schemas,models,outbox,publisher,topology}.py` | `EventEnvelope`, `core.outbox_events` |
| Outbox worker | `app/workers/outbox_publisher.py` | `FOR UPDATE SKIP LOCKED`, confirms, `mandatory=True` |

#### Mounted modules (Implemented)

| Module | Path prefix | Classification |
|---|---|---|
| identity | `/api/v1/setup`, `/auth`, `/organization*` | IMPLEMENTED AND VERIFIED |
| access_control | `/api/v1/roles`, `/permissions`, … | IMPLEMENTED AND VERIFIED |
| users | `/api/v1/users`, `/invitations` | IMPLEMENTED AND VERIFIED |
| teams | `/api/v1/teams` | IMPLEMENTED AND VERIFIED |
| shifts | `/api/v1/shifts` | IMPLEMENTED AND VERIFIED |
| locations | `/api/v1/locations*`, location-types, scopes | IMPLEMENTED AND VERIFIED |
| assets | `/api/v1/assets`, `/asset-categories` | IMPLEMENTED AND VERIFIED |
| documents | `/api/v1/documents*` | IMPLEMENTED AND VERIFIED |
| inventory | `/api/v1/inventory/*` | IMPLEMENTED AND VERIFIED |
| checklists | `/api/v1/checklist-*`, `/checkpoint-library` | IMPLEMENTED AND VERIFIED (Phase 1) |
| internal PM | `/internal/pm/*` | IMPLEMENTED AND VERIFIED (Phase 2+) |

#### Scaffold / missing modules

| Module | State | Classification |
|---|---|---|
| `work_orders/` | TODO stubs only; **not mounted**; empty models | MISSING |
| `work_requests/` | Scaffold | MISSING / DEFERRED |
| `vendors/`, `procedures/`, `comments/`, `inspections/` | Scaffold | DEFERRED |
| `audit/` module | Placeholder; identity has `AuditLog` | PARTIALLY IMPLEMENTED |
| `attachments/` router | Stub; `FileObject` used by other modules | PARTIALLY IMPLEMENTED |

### 6.2 pm-scheduler

| Concern | Location |
|---|---|
| Entry | `pm-scheduler/app/main.py` |
| Router | `/api/v1/pm` via `app/modules/preventive_maintenance/router.py` |
| Settings | `app/core/config.py` — **no `JWT_SECRET`** |
| Core client | `app/integrations/core_domain/client.py` |
| Recurrence | `app/modules/preventive_maintenance/domain/recurrence.py` |
| Evaluation | `services/evaluation_service.py` |
| Assignment | `services/assignment_service.py` |
| Occurrence queries | `services/occurrence_query_service.py` |
| Due worker | `app/workers/due_evaluator.py` → `PmDueEvaluatorWorker` |
| Stub modules | `occurrences/`, `trigger_evaluation/` — TODO, not mounted |

### 6.3 notification-service

| Concern | Location |
|---|---|
| Entry | `notification-service/app/main.py` — health only |
| Models | `InboxEvent`, `NotificationJob`, `NotificationDeliveryAttempt` (schema `notifications`) |
| Consumer | `app/workers/event_consumer.py` |
| Dispatcher | `app/workers/email_dispatcher.py` |
| Contracts | `user.invited`, `user.welcome`, `organization.setup_completed` v1/v2 |
| PM notifications | **NOT implemented** |

---

## 7. Frontend Architecture

### web-frontend

- **Framework:** React 18 + TypeScript + Vite 5
- **Routing:** `web-frontend/src/app/router.tsx` (react-router-dom v6)
- **Auth:** `ProtectedRoute.tsx` + `store/auth.store.ts` (in-memory access token; refresh cookie)
- **Data:** TanStack Query + Axios API client
- **UI:** Tailwind 3, Radix, Ant Design 6, Lucide, Motion/GSAP

| Feature area | Status | Classification |
|---|---|---|
| Auth, org setup, invitations | Active pages | IMPLEMENTED AND VERIFIED |
| Dashboard, profile, settings, roles | Active | IMPLEMENTED AND VERIFIED |
| Locations (+ 3D), assets, inventory, users, teams, documents | Active | IMPLEMENTED AND VERIFIED |
| Notifications page | Route exists; empty-state UI | PARTIALLY IMPLEMENTED |
| Checklists / PM / Work Orders | Feature folders stub + nav `planned` | MISSING / SPECIFICATION ONLY |

**Phase 4 constraint:** No frontend work is authorized in Phase 4 (**Owner-approved decision** / architecture plan).

### mobile-frontend

Expo Router scaffold with TODO screens and empty `dependencies`. Classification: **DEFERRED / scaffold**.

---

## 8. Database and Migration Architecture

### Schema ownership

| Schema | Owning service | Alembic version store | Head revision | Label |
|---|---|---|---|---|
| `core` | main-backend | `public.alembic_version` | `0033` | Verified from source |
| `inventory` | main-backend | same Core chain | via `0023`–`0028` | Verified from source |
| `pm` | pm-scheduler | `public.alembic_version_pm` | `0004` | Verified from source |
| `notifications` | notification-service | service Alembic env | `0006` | Verified from source |

### Core migration chain (linear)

`0001` identity → … → `0012` outbox → locations/assets/documents/inventory → `0029` remove departments → **`0030` checklists** → **`0031` PM assignment permissions** → **`0032` PM scoped view permissions** → **`0033` PM occurrence/resume permissions**.

### PM migration chain (linear)

| Rev | File | Purpose |
|---|---|---|
| `0001` | `0001_pm_assignment_batches_and_schedules.py` | batches, assets, schedules, schedule rules |
| `0002` | `0002_pm_batch_common_checkpoint_rules.py` | batch-common checkpoint rules |
| `0003` | `0003_pm_checkpoint_evidence_policies.py` | photo/video/document evidence policies |
| `0004` | `0004_pm_recurrence_occurrences_and_outbox.py` | recurrence cols, occurrences, memberships, skipped cycles, outbox |

### Foreign-key / ID boundaries

- **Verified from source:** PM models store Core entity IDs as opaque UUIDs (`organization_id`, `asset_id`, template version IDs, assignee user/team IDs). Zero cross-schema FKs to `core.*`.
- **Invariant:** Never introduce cross-service foreign keys or direct cross-service database writes.

---

## 9. Authentication and RBAC

### User JWT

- Access token carries `sub` (user id), issuer, times, `token_type=access` — **permissions are not embedded**.
- Each protected request loads live effective permission codes via `UserRole → Role → RolePermission → Permission`.
- Setup flow uses separate setup JWT (`scope: setup:org`).

**Verified from source:** `main-backend/app/core/security.py`, `access_control/dependencies.py`.

### Internal service authentication

- Shared key header `X-Internal-Service-Key` via `verify_internal_service_key`.
- PM Scheduler additionally forwards caller JWT as `X-User-Authorization` for Core to authorize + scope.
- **Invariant:** PM must not receive or hold `JWT_SECRET`.

### Action permission vs resource visibility

- Action permission (e.g. `pm.assignments.resume`) answers “may this user perform the operation?”
- Visibility scope answers “which rows may they see?” → `ORG_SCOPED` vs `ASSIGNED_ONLY`, plus `accessible_asset_ids`.
- Phase 3 post-audit **fixed** a bug where `pm.assignments.resume` incorrectly escalated visibility to `ORG_SCOPED` without scoped-view permissions (`internal_pm_router.py`).

**Do not confuse** these layers when implementing Phase 4 WO endpoints.

### Work Order permissions currently seeded

From Core `0002`: `work_orders.read|create|assign|approve|start|complete|verify|close`.  
**Missing for Phase 4 (planned):** `work_orders.update`, `work_orders.cancel`, plus PM `pm.occurrences.retry_generation` / `pm.occurrences.skip` (readiness assessment proposal).

---

## 10. Resource Scope and Multi-Tenancy

- Deployment model: on-premises single-customer installation scoped by `organization_id` (not SaaS multi-tenant tenancy).
- Location scopes: `UserLocationScope` + location subtree filtering.
- Assets inherit location for scope checks.
- PM list/detail: out-of-scope detail lookups return **404** (IDOR-safe), not 403.
- Resume of multi-asset batches requires full-batch location scope (post-audit correction).

**Verified from source:** locations repositories, `internal_pm_router.py`, PM assignment/occurrence services.

---

## 11. RabbitMQ and Event Architecture

### EventEnvelope

Shared conceptual contract (`event_id`, `event_type`, `event_version`, `occurred_at`, `producer`, aggregate fields, `organization_id`, `correlation_id`, `payload`).

**Core producer:** `"main-backend"` — `main-backend/app/events/schemas.py`.  
**PM producer:** `"pm-scheduler"` — staged in Phase 3 outbox rows.

### Transactional outbox / inbox

| Component | Owner | Status |
|---|---|---|
| `core.outbox_events` + publisher worker | Core | IMPLEMENTED AND VERIFIED |
| `pm.outbox_events` staging (`PENDING`) | PM | IMPLEMENTED AND VERIFIED (DG-6) |
| PM outbox RabbitMQ publisher | PM | MISSING (Phase 4) |
| Notification inbox + fingerprint | Notification | IMPLEMENTED AND VERIFIED |
| `core.inbox_events` | Core | MISSING (Phase 4) |
| `pm.inbox_events` | PM | MISSING (Phase 4) |

### Current topology (`main-backend/app/events/topology.py`)

- Exchange: `cmms.events` (topic, durable)
- DLX: `cmms.dlx`
- Queue: `notification.events` (+ `notification.events.dlq`)
- Bound keys: invite/welcome/org-setup v1/v2 only

### Phase 3 staged event

- `pm.occurrence.created.v1` written into `pm.outbox_events` in the same DB transaction as occurrence creation.
- **Not published** to RabbitMQ in Phase 3.

### Publisher safety note

Core `RabbitMQPublisher` uses `mandatory=True`. Publishing an unbound routing key fails as unroutable. Phase 4 must carefully introduce `pm.work_order.create.requested.v1` bindings and decide how to treat historical `pm.occurrence.created.v1` rows (**OD-4.3**).

### Consumer conventions (notification — reuse pattern)

- Manual ACK only after successful DB commit
- Inbox `ON CONFLICT (event_id) DO NOTHING` + payload fingerprint mismatch → reject to DLQ
- Bounded retries / DLQ for poison messages

---

## 12. Worker and Background Processing Architecture

| Worker | Invoke | Role | Classification |
|---|---|---|---|
| `main-backend-outbox-publisher` | `python -m app.workers.outbox_publisher` | Drain `core.outbox_events` → RabbitMQ | IMPLEMENTED AND VERIFIED |
| `notification-service-consumer` | `python -m app.workers.event_consumer` | Consume notification events → inbox/jobs | IMPLEMENTED AND VERIFIED |
| `notification-dispatcher` | `python -m app.workers.email_dispatcher` | SMTP dispatch (compose profile) | IMPLEMENTED AND VERIFIED |
| `pm-scheduler-evaluator` | `python -m app.workers.due_evaluator` | Claim due schedules, create occurrences, stage PM outbox | IMPLEMENTED AND VERIFIED |
| PM outbox publisher | — | Phase 4 | MISSING |
| PM core-event consumer | — | Phase 4 | MISSING |
| Core WO command consumer | — | Phase 4 | MISSING |

**Patterns to reuse:** `FOR UPDATE SKIP LOCKED`, lease recovery, savepoints per unit of work, structlog, graceful shutdown. PM evaluator wraps each claimed schedule in `begin_nested()` savepoints.

---

## 13. PM Domain Model

### Conceptual hierarchy

```text
AssignmentBatch (PMB-*)
  ├── AssignmentBatchAsset (1..N assets)
  ├── AssignmentBatchCheckpointRule (batch-common TIME_BASED rules + evidence)
  └── PmSchedule (PMS-*) per asset
        ├── ScheduleCheckpointRule (per-schedule frequency + next_due_at)
        ├── ScheduleOccurrence (PMO-*) — grouped due rules for one asset
        │     └── OccurrenceCheckpointRule (immutable membership snapshot)
        ├── ScheduleSkippedCycle (D9 missed-cycle audit)
        └── (via outbox) PmOutboxEvent
```

### Key model files

- `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py`
- `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py`
- `pm-scheduler/app/modules/preventive_maintenance/enums.py`

### Occurrence statuses

`DUE`, `GENERATION_REQUESTED`, `GENERATED`, `GENERATION_FAILED`, `COMPLETED`, `CANCELLED`, `SKIPPED`.

Open set: `DUE | GENERATION_REQUESTED | GENERATED | GENERATION_FAILED`.

### Dormant Phase 4 fields on occurrences

`work_order_id`, generation attempt/error/correlation fields exist but are not driven by a live Core WO pipeline yet.

### Single-open-occurrence constraint

Partial unique index `uq_occ_cp_rules_single_open_per_rule` on open membership rows; `ON DELETE RESTRICT` on occurrence membership FKs (**Verified from source** + Phase 3 post-audit).

---

## 14. Approved PM Business Rules

### Configuration (architecture pack + owner decisions)

| Rule | Status |
|---|---|
| Assignment Batch is the parent | Owner-approved / implemented |
| One child PM Schedule per asset | Owner-approved / implemented |
| Batch-common checkpoint configuration & frequency in V1 | Owner-approved / implemented |
| One primary assignee mode | Architecture: `USER`/`TEAM`; **code: `TECHNICIAN`/`TEAM`** |
| Templates do not store frequency | Owner-approved / implemented |
| Frequency belongs to assigned checkpoint rule | Owner-approved / implemented |
| Time Based only; DAY/WEEK/MONTH/YEAR | Owner-approved / implemented |
| Usage/Condition Based deferred | Owner-approved |

### ADR-001 Phase 3 decisions (binding; accepted)

| Gate | Summary |
|---|---|
| **DG-1** | First-due: `INTERVAL_AFTER_EFFECTIVE` (local midnight + interval) or `IMMEDIATE` (exact activation UTC) |
| **DG-2** | Month-end / leap-year clamping |
| **DG-3** | DST: spring-forward gap shift; fall-back `fold=0`; persisted timezone immutable |
| **DG-4** | Group due rules into one occurrence; `due_at = MIN(rule.next_due_at)`; immutable memberships |
| **DG-5** | Batch-level resume only; permission `pm.assignments.resume`; D9 single catch-up occurrence |
| **DG-6** | Stage `pm.occurrence.created.v1` in PM outbox; **no RabbitMQ publish in Phase 3** |
| **DG-7** | Calendar/Agenda is persisted-only; max 366-day range; no speculative future cycles |

**Rolling completion:** `PmEvaluationService.advance_rules_for_occurrence_completion(...)` exists for Phase 4 Core VERIFIED/CLOSED consumption; not a public HTTP API in Phase 3.

---

## 15. Accepted Phase 1–3 Implementation Status

| Phase | Scope | Migrations | Verdict | Primary evidence |
|---|---|---|---|---|
| **1** | Checklist catalogue + templates/versions | Core `0030` | Accepted | `PM_PHASE_1_IMPLEMENTATION_REPORT.md` + tests |
| **2** | Assignment Batches + asset schedules + Core internal PM bridge | PM `0001`–`0002`, Core `0031` | Accepted | `PM_PHASE_2_IMPLEMENTATION_REPORT.md` |
| **2.1** | Checkpoint consistency + evidence policies | PM `0003`, Core `0032` | Accepted | `PM_PHASE_2_1_BACKEND_IMPLEMENTATION_REPORT.md` |
| **3** | Evaluator, recurrence, occurrences, D9, calendar, outbox staging | PM `0004`, Core `0033` | **Accepted after post-implementation correction audit** | ADR-001 + `PM_PHASE_3_*` reports |

### Phase 3 post-audit corrections (do not regress)

1. Resume visibility escalation fix (`internal_pm_router.py`)
2. Resume resource-scope + assignee checks (`assignment_service.py`)
3. Missed-cycle phase anchoring (`recurrence.py` / `evaluation_service.py`)
4. Evaluator tight-loop protection when full batch fails (`due_evaluator.py`)

---

## 16. Phase 4 Owner Decisions

The following are treated as **Owner-approved decision** for Phase 4 implementation planning (onboarding brief / owner conversation authority).  

**Documentation conflict:** `docs/implementation/PM_PHASE_4_READINESS_ASSESSMENT.md` still labels OD-4.1–4.4 as “OWNER DECISIONS REQUIRED”. There is **no signed Phase 4 ADR in-repo**. **Recommendation:** record a Phase 4 ADR before coding so repository authority matches conversation authority.

### OD-4.1 — Core Work Order vertical slice

Implement minimum Core WO backend for PM integration:

- Tables: `core.work_orders`, `core.work_order_origins`, `core.work_order_assignments`, `core.work_order_checklists`, `core.work_order_status_history`, `core.inbox_events`
- Centralized Core WO lifecycle + required APIs, permissions, event consumers
- **Defer:** Workflow Designer, Work Requests, parts, CBM/PdM, Checklist Execution responses, **all frontend**

### OD-4.2 — Provenance and priority

- Canonical source: `PM_OCCURRENCE`
- Maintain `pm_occurrence_id`, `pm_schedule_id`, `pm_assignment_batch_id`, idempotency key, origin snapshot
- One PM occurrence → one Work Order → one asset
- PM WO priority defaults to `MEDIUM` (do not add unnecessary PM priority configuration)

### OD-4.3 — Event contract

- Authoritative generation command: `pm.work_order.create.requested.v1`
- Preserve Phase 3 `pm.occurrence.created.v1`
- Safely dispatch existing eligible outstanding occurrences
- Do not lose, duplicate, or misclassify historical events

### OD-4.4 — Cancellation and Skip (Hybrid Option C)

- `GENERATION_FAILED`: keep same open occurrence/memberships; retry with same idempotency identity
- Core WO cancellation: mark PM occurrence cancelled; close occurrence-level open state; **retain** held open checkpoint memberships
- Planner must explicitly **Reissue** or **Skip**
- Reissue: new occurrence ID + new idempotency key; preserve old occurrence/history
- Skip: planner-audited `PLANNER_SKIPPED`; never false completion

### Verification policy (approved direction)

- Separate Core `requires_verification` snapshot; default `false`
- Enabled only by explicit policy
- Do not equate approval and verification
- `VERIFIED` qualifies recurrence only when verification required
- `CLOSED` qualifies only when verification is not required

---

## 17. Phase 4 Remaining Work

**Classification:** SPECIFICATION / readiness planning only — **not implemented**.

| Workstream | Needed artifacts (from readiness assessment) |
|---|---|
| Core schema | Migration `0034` (tables + permission seeds) |
| Core domain | `app/modules/work_orders/` real models/services/router/internal lookup |
| Core consumer | `app/workers/work_order_consumer.py` on `core.work_order_commands` |
| Core events | `work_order.pm_created.v1`, `pm_generation_rejected.v1`, `pm_verified.v1`, `pm_closed.v1` |
| PM schema | Migration `0005` (`pm.inbox_events`, reconciliation indexes) |
| PM messaging | Add `aio-pika`; outbox publisher; core-event consumer |
| PM dispatch | Stage `pm.work_order.create.requested.v1`; handle legacy `occurrence.created` rows |
| Topology / compose | Bind new queues/DLQs; attach workers to `cmms_messaging` |
| APIs | Manual retry / skip / reissue / diagnostics (as approved) |
| Tests | `cmms_test` only — creation, idempotency, completion milestones, messaging, migrations |

**Still Unresolved (do not invent):**

1. Exact recurrence boundary after planner Skip
2. Source of organization-level explicit verification policy
3. Exact Reissue lineage model and permission implementation details

---

## 18. Phase 5–7 Roadmap

**Verified from documentation:** `06_PHASED_IMPLEMENTATION_PLAN_FOR_ANTIGRAVITY.md`.

| Phase | Goal | Notes |
|---|---|---|
| **5** | Checklist Execution backend + Technician Web frontend (concurrent after contracts) | Part of V1; not a later release deferral |
| **6** | Planner frontend: Checklist Builder, Assignment Wizard, Calendar/Agenda, Submission History | |
| **7** | Hardening, observability, rollout | |

**Invariant:** Never begin a later phase automatically. Each phase needs bounded audit/plan when required and ends with evidence + review.

---

## 19. Existing API and Worker Inventory

### Core public APIs (high level)

`/api/v1` — setup/auth/org, roles/permissions, users/invitations, teams, shifts, locations, assets, documents, inventory, checklists (catalogue + templates/versions).

### Core internal PM APIs

| Method | Path | Purpose |
|---|---|---|
| POST | `/internal/pm/authorize` | JWT + permission + visibility + location scope |
| POST | `/internal/pm/validate-assignment` | Template/assignee/asset/timezone validation |
| POST | `/internal/pm/resolve-asset-locations` | Asset → location map + subtree IDs |

### PM Scheduler APIs

| Method | Path |
|---|---|
| POST/GET/PUT | `/api/v1/pm/assignments`, `/assignments/{id}` |
| POST | `/assignments/{id}/validate\|activate\|pause\|resume\|archive` |
| GET | `/api/v1/pm/schedules`, `/schedules/{id}` |
| GET | `/api/v1/pm/calendar` |
| GET | `/api/v1/pm/occurrences`, `/occurrences/{id}` |
| GET | `/api/v1/pm/diagnostics/evaluator` |

OpenAPI tests lock Phase 2/3 scope (no WO routes).

### Workers

See §12.

---

## 20. Existing Test and Quality Tooling

| Area | Location / notes | Label |
|---|---|---|
| Core API/unit/integration | `main-backend/tests/` — checklists Phase 1, PM internal Phase 2, inventory stages, outbox, auth, assets, locations | Verified from source |
| PM unit/API | `pm-scheduler/tests/` — Phase 2 schemas/isolation/integration; Phase 3 recurrence + occurrences/calendar | Verified from source |
| Notification | `notification-service/tests/` — consumer, dispatcher, contracts, migrations | Verified from source |
| Web | Vitest | Verified from source |
| CI | `.github` `ci-python.yml`, `ci-web.yml` | Verified from documentation/layout |
| DB test rule | Use isolated **`cmms_test`**; never migrate protected `generic_cmms` / `generic_cmms_v1` without explicit authorization | Owner-approved / reports |

---

## 21. Deployment and Networking

**File:** `deployments/docker-compose/local/docker-compose.yml`

| Service | Role |
|---|---|
| `postgres` | Optional profile `container-postgres` (hybrid uses host Postgres by default) |
| `rabbitmq` | Broker + management UI |
| `mailpit` | Local SMTP capture |
| `main-backend` | Core API |
| `main-backend-outbox-publisher` | Core outbox worker |
| `notification-service` | Health/API process |
| `notification-service-consumer` | Event consumer |
| `notification-service-migrate` | Profile `migrate` |
| `notification-dispatcher` | Profile `dispatcher` |
| `pm-scheduler` | PM API (`127.0.0.1:8001:8000`) |
| `pm-scheduler-evaluator` | Due evaluator (currently **not** on `cmms_messaging`) |
| `api-gateway` | nginx on `127.0.0.1:8080` |

**Networks:** `cmms_app_network` (default), `cmms_messaging` (RabbitMQ + Core publisher + notification consumer).

**Nginx:** `/api/v1/pm/` → pm-scheduler; other `/api/v1/` → main-backend; notification-service not public.

Customer deployment configs live under `deployments/docker-compose/customer/`.

---

## 22. Environment Configuration (names only — no secret values)

Representative names from `.env.example` / compose / service settings:

- App: `APP_ENV`, `LOG_LEVEL`, `CMMS_PUBLIC_URL`, `CORE_API_BASE_URL`
- Postgres: `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DOCKER_HOST`
- JWT: `JWT_SECRET`, `JWT_ISSUER`, `JWT_ACCESS_TOKEN_MINUTES`, `JWT_REFRESH_TTL_DAYS`, `SETUP_TOKEN_TTL_MINUTES`
- Internal/crypto: `INTERNAL_SERVICE_API_KEY`, `INVITATION_HANDOFF_KEY`, `INVITATION_HANDOFF_KEY_ID`
- Notification: `NOTIFICATION_*` mirrors (Postgres, RabbitMQ, SMTP, keys, queue, prefetch)
- RabbitMQ: `RABBITMQ_HOST`, `RABBITMQ_PORT`, `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_VHOST`
- Gateway: `GATEWAY_HTTP_PORT`
- PM evaluator: `PM_EVALUATOR_*` (poll/batch settings via compose/settings)
- Web: `VITE_API_BASE_URL`
- Mobile: `EXPO_PUBLIC_API_BASE_URL`

**Never commit real `.env` secrets.**

---

## 23. Coding Conventions

- FastAPI modular layout: router → service → repository → model/schema
- Async SQLAlchemy 2.x; Alembic **additive** migrations only; no historical migration edits
- Structured logging via structlog; never log secrets/tokens
- Normalized API errors `{error, message, detail}`
- Backend-enforced `require_permission` + resource scope (no frontend-only authz)
- Code generators / sequences: `CHK-`, `PMB-`, `PMS-`, `PMO-` (WO numbering pending Phase 4)
- Python quality: ruff, mypy (service `pyproject.toml`)
- Prefer established worker/outbox/inbox patterns over new frameworks

---

## 24. Architecture Invariants and Anti-Patterns

1. No destructive Git commands; do not overwrite pre-existing uncommitted Phase 1–3 work
2. No historical migration edits; additive heads only
3. No cross-service foreign keys
4. No direct cross-service database writes
5. Core owns identity, authorization, and Core business data including eventual WO lifecycle
6. PM Scheduler does **not** own Work Order lifecycle and must not write Core WO tables
7. RabbitMQ is transport, not business source of truth
8. Use transactional outbox/inbox and idempotent consumers
9. Use database transactions for critical state changes
10. Use `FOR UPDATE SKIP LOCKED` where consistent with existing worker patterns
11. Reuse established worker, logging, and shutdown conventions
12. No speculative architecture or parallel frameworks
13. Backend-enforced authorization and resource scope
14. Use `cmms_test` for database tests
15. Never migrate protected development/customer databases without explicit authorization
16. Each development phase begins with a bounded audit when required and ends with evidence and review
17. Never begin a later phase automatically
18. Do not casually change accepted Phase 3 behaviour / ADR-001 without approval
19. Action permissions must not be confused with resource visibility
20. Do not invent unresolved Phase 4 product decisions (Skip boundary, verification policy source, Reissue lineage)

---

## 25. Git Branch and Working-Tree State at Audit Time

| Check | Verified value | Label |
|---|---|---|
| Branch | `feature/checklist-pm` | Verified from source (`git`) |
| HEAD | `1218cedfce6600fa5d888f91a7520b0fa4167a8e` | Verified from source |
| `git status --short` line count | **79** | Verified from source (2026-12-09) |
| Nature of dirty tree | Cumulative uncommitted Phases 1, 2, 2.1, 3 (+ docs) on top of HEAD | Verified from source + prior reports |

Representative dirty paths include Core checklist/PM internal modules and migrations `0030`–`0033`, PM scheduler domain/services/migrations `0001`–`0004`, compose/nginx wiring, and `docs/architecture/preventive-maintenance/` + `docs/implementation/` (untracked).

**Invariant:** Preserve this work; do not `reset`/`clean`/overwrite without explicit owner instruction.

---

## 26. Migration Heads

| Service | Head revision | File |
|---|---|---|
| main-backend | **`0033`** | `main-backend/migrations/versions/0033_pm_occurrence_and_resume_permissions.py` |
| pm-scheduler | **`0004`** | `pm-scheduler/migrations/versions/0004_pm_recurrence_occurrences_and_outbox.py` |
| notification-service | **`0006`** | `notification-service/migrations/versions/0006_job_dispatch_eligibility.py` |

All three chains are linear (single head each) as of this audit.

---

## 27. Known Risks and Outstanding Decisions

| Item | Detail | Label |
|---|---|---|
| Phase 4 OD doc gap | Onboarding brief treats OD-4.1–4.4 as approved; readiness report still says decisions required; no Phase 4 ADR in repo | Unresolved / doc conflict |
| Skip recurrence boundary | Exact next-due behaviour after planner Skip | Unresolved |
| Verification policy source | Where org-level explicit `requires_verification` policy lives | Unresolved |
| Reissue lineage/permissions | Exact model + permission codes | Unresolved |
| Assignee enum naming | Docs `USER` vs code `TECHNICIAN` | Discrepancy (verified) |
| Skipped-cycle reason names | ADR prose vs code enums (`SCHEDULE_PAUSED` / `WORKER_DOWNTIME` / `OPEN_OCCURRENCE_ACTIVE`) | Discrepancy (verified) |
| Stale root README | Lists pm-scheduler as scaffolded | Stale docs |
| Large uncommitted tree | 79 entries; commit strategy not yet decided | Risk |
| `mandatory=True` publish | Unbound Phase 3 event types unsafe to publish blindly | Risk |
| PM not on messaging network yet | Evaluator/outbox publisher networking for Phase 4 | Gap |

---

## 28. Recommended Next Development Action

1. **Keep this handover document** as the persistent agent/engineer context file.
2. **Optionally** write a Phase 4 ADR capturing OD-4.1–4.4 so repository authority matches owner conversation authority.
3. **Await explicit authorization** before any Phase 4 implementation.
4. When authorized, start Phase 4 with:
   - Core migration `0034` + Work Order vertical slice
   - Then PM `0005` + outbox publisher + consumers + topology/compose
   - Tests exclusively on `cmms_test`
   - **No frontend**
5. Stop after Phase 4 evidence/review; do not auto-start Phase 5.

---

## Appendix A — Capability Matrix (summary)

| Capability | Classification |
|---|---|
| Identity / Auth / RBAC / Users / Teams | IMPLEMENTED AND VERIFIED |
| Locations + scopes | IMPLEMENTED AND VERIFIED |
| Assets / Documents / Inventory | IMPLEMENTED AND VERIFIED |
| Checklist catalogue + templates (Phase 1) | IMPLEMENTED AND VERIFIED |
| PM batches + schedules (Phase 2 / 2.1) | IMPLEMENTED AND VERIFIED |
| PM evaluator + occurrences + calendar (Phase 3) | IMPLEMENTED AND VERIFIED (accepted) |
| PM outbox staging | IMPLEMENTED AND VERIFIED |
| PM RabbitMQ publish / Core WO / Phase 4 messaging | MISSING |
| Checklist execution | DEFERRED (Phase 5) |
| PM / Checklist / WO frontend | MISSING / planned stubs |
| Mobile | DEFERRED scaffold |
| PM notifications | MISSING |
| CBM / PdM / Workflow Designer / Work Requests | DEFERRED / SPECIFICATION ONLY |

---

## Appendix B — Audit confirmations

| Confirmation | Status |
|---|---|
| This document created as the single authorized write for the onboarding audit | Yes — `docs/implementation/MAINTOPS_PROJECT_CONTEXT_AND_CURRENT_STATE.md` |
| Source / test / migration / compose / database files modified for this audit | **No** (handover Markdown only) |
| Phase 4 implementation started | **No** |
| Protected databases migrated | **No** |

---

*End of MaintOps Project Context and Current State handover.*

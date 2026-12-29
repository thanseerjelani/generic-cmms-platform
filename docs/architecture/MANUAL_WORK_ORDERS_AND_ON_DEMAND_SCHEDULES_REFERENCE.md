# MaintOps — Manual Work Orders & On-Demand Schedules Reference Guide

> **Purpose:** Pre-implementation architectural study, industry benchmark, codebase readiness audit, and phased design blueprint for **Manual Work Order Creation** and **On-Demand Scheduling** in Generic CMMS (`MaintOps`).
> **Scope:** `main-backend`, `pm-scheduler`, `notification-service`, `web-frontend`, and `mobile-frontend`.
> **Status:** Reference & Design Proposal (for review before implementation).

---

## 1. Executive Summary & Industry Best Practices

Now that **Recurring Preventive Maintenance (PM)** (Assignments → Schedules → Occurrences → Work Orders → Execution → Submission History → Notifications) is operational, the next major milestone is closing the loop for **non-recurring, reactive, and ad-hoc maintenance**:

1. **Manual Work Orders (Corrective, Breakdown, Emergency, Inspection, Ad-Hoc)** — Creating and dispatching a standalone Work Order directly without a recurring PM schedule, with optional checklist attachment, priority/SLA, and direct User or Team (Internal/External) assignment.
2. **On-Demand Schedules ("Run Now" & Planned One-Time Maintenance)** — Triggering an existing PM schedule immediately off-cycle (without corrupting the recurring calendar grid) and/or scheduling a one-time maintenance job for a target date.

### Industry Benchmarks (ISO 55000, SMRP, Fiix, UpKeep, Limble, IBM Maximo)

| Principle | Industry Standard (ISO 55000 / SMRP / Leading CMMS) | How MaintOps Should Apply It |
| :--- | :--- | :--- |
| **Single Execution Engine** | All maintenance triggers (`PM`, `Manual/CM`, `Breakdown`, `Emergency`, `CBM`, `PdM`) flow through one unified Work Order lifecycle so metrics (MTTR, Backlog, Compliance) stay consistent. | Reuse `core.work_orders`, `WorkOrderService`, `WorkOrderExecutionService`, and existing status transitions (`OPEN → ASSIGNED → IN_PROGRESS → ON_HOLD → COMPLETED → VERIFIED → CLOSED`). |
| **Clear Work Type vs. Source Type** | Separate **why** the work is being done (`work_type`: `CORRECTIVE`, `BREAKDOWN`, `EMERGENCY`, `INSPECTION`, `PM`) from **how** it was created (`source_type`: `MANUAL`, `PM_OCCURRENCE`, `WORK_REQUEST`). | Already modeled on `core.work_orders`! Surface clear origin + type badges (`MANUAL · CORRECTIVE`, `MANUAL · BREAKDOWN`, `PM · ON-DEMAND`). |
| **Zero PM Bloat & Cadence Integrity** | Triggering an ad-hoc/on-demand PM run (e.g., pre-audit check or post-repair verification) must **not** accidentally break or shift the recurring calendar grid unless the planner explicitly chooses to "pull forward" the next cycle. | Introduce explicit **Cadence Policy** on On-Demand PM triggers: `KEEP_SCHEDULED_CADENCE` (default) vs. `ADVANCE_NEXT_CYCLE`. |
| **Mandatory Data Gates** | Prevent vague/empty work orders ("Fix pump") by enforcing mandatory Asset, Work Type, Priority, and clear Title/Problem Summary, while keeping creation fast (< 20 seconds for planners). | Enforce Zod + Pydantic required fields (`asset_id`, `title`, `work_type`, `priority`), auto-derive `location_id` from asset, and allow optional checklist & assignee. |
| **Controlled Governance & Auditability** | High-impact or reactive work orders can require Manager/Supervisor approval before execution and verification before closure, with full actor audit trails (ISO 55000). | Reuse `OrganizationSetting.require_work_order_approval` & `require_work_order_verification` with optional per-WO tightening and full `work_order_status_history` + `audit_logs`. |
| **Failure Codification (SMRP)** | Tracking Problem / Cause / Action codes on Corrective/Breakdown closure powers MTBF, MTTR, and First-Time Fix Rate analytics. | Keep V1 creation lightweight using existing `completion_notes`, and plan structured Failure/Cause/Action codes as a clean Phase 2 additive enhancement. |

---

## 2. Codebase Readiness & Gap Audit (Current State)

A full audit of the repository shows that **~65–70% of the underlying data model, enums, permissions, and execution engine are already built** for Manual Work Orders, while the creation endpoints, non-PM checklist snapshot builder, on-demand PM trigger logic, and frontend creation/assignment modals are the exact gaps to build.

| Layer | Already Built & Ready | Missing / Needs Work |
| :--- | :--- | :--- |
| **`main-backend` DB & Models** | `core.work_orders` & `core.work_order_origins` already support `source_type = 'MANUAL'`, all 7 `WorkType` values, all 4 `Priority` levels, nullable `checklist` (`WorkOrderChecklist`), `USER` + `INTERNAL`/`EXTERNAL` `TEAM` assignments, `requires_approval`, `requires_verification`, `scheduled_start_at`, `due_at`. | Optional Phase 2 columns (`estimated_duration_minutes`, failure/cause/action codes) if desired later. **No DB migration strictly required for V1 Manual WOs!** |
| **`main-backend` Services & API** | Full lifecycle endpoints (`GET`, `approve`, `assignments`, `start`, `hold`, `resume`, `complete`, `verify`, `close`, `cancel`, `execution/*`). `complete_work_order` and `compute_completeness` already support `checklist is None`. | Missing `POST /api/v1/work-orders` (`WorkOrderCreateRequest` + `create_manual_work_order`), `PATCH /api/v1/work-orders/{id}` (`work_orders.update`), and a non-PM checklist snapshot builder (current builder requires PM rule UUIDs). |
| **`main-backend` Permissions** | All 11 `work_orders.*` permissions (`create`, `read`, `update`, `assign`, `approve`, `start`, `complete`, `verify`, `close`, `cancel`, `execute_override`) are already seeded. | Review `OPERATOR_TECHNICIAN` having `work_orders.create` (migration `0002`) vs. Manager/Supervisor/Admin governance. Add `pm.schedules.trigger` permission for On-Demand PM. |
| **`pm-scheduler`** | `PmSchedule`, `ScheduleOccurrence`, `OccurrenceCheckpointRule`, `reissue`, `skip`, `retry-generation`, working-day shifting, and `uq_occ_cp_rules_open_per_rule_cycle` partial unique index. | Missing `ON_DEMAND` in `OccurrenceTriggerReason` enum & DB check constraint; missing `cadence_policy` column/handling in `advance_rules_for_occurrence_completion`; missing `POST /api/v1/pm/schedules/{id}/trigger-on-demand` endpoint; `PmWorkOrderCreateRequestedV2Payload` hardcodes `priority = "MEDIUM"`. |
| **`notification-service`** | `work_order.assigned/approved/started/held/resumed/completed/verified/closed/cancelled/overdue.v1` are all live in-app. | Missing `work_order.created.v1` (needed when a Manual WO is created unassigned in `OPEN` status). `work_order.assigned.v1` falls back to `"PM Work Order ..."` when `actor_user_id` is `None`; propagate `triggered_by_user_id` on on-demand PM runs. |
| **`web-frontend`** | `WorkOrdersPage` already has filters for all `WorkType`, `SourceType`, and `Priority`; `WorkOrderDetailPage` already renders checklist-less WOs cleanly; `WorkOrderActionBar` handles all lifecycle transitions. | Missing `+ Create Work Order` modal/button (on Work Orders & Asset Detail pages), `Assign / Reassign` modal (`POST /assignments` exists on backend but has no UI!), `Edit Work Order` modal, and `Run Now / Trigger On-Demand` modal on PM Assignments/Schedules. |
| **`mobile-frontend`** | Technician execution screen (`execute.tsx`) already handles WOs with or without checklists (`checklist ? Save Draft + Submit : Complete Work Order`). | Manual WOs assigned to a Technician already work on mobile for execution! Optional Phase 2: Quick Breakdown Report / Manual WO creation on mobile. |

---

## 3. Part A — Manual Work Orders Architecture

### 3.1 Supported Manual Work Order Types & Use Cases

| `work_type` | `source_type` | Typical Shop-Floor Scenario | Checklist? | Typical Priority |
| :--- | :--- | :--- | :--- | :--- |
| `CORRECTIVE` | `MANUAL` | Planned repair found during inspection or operator report (e.g., leaking hydraulic seal, noisy bearing). | Optional | `MEDIUM` / `HIGH` |
| `BREAKDOWN` | `MANUAL` | Machine stopped / failed during production; needs immediate corrective restoration. | Optional | `HIGH` / `CRITICAL` |
| `EMERGENCY` | `MANUAL` / `EMERGENCY` | Safety hazard, power failure, critical utility outage requiring immediate dispatch. | Optional | `CRITICAL` |
| `INSPECTION` | `MANUAL` / `INSPECTION` | Ad-hoc safety audit, calibration check, pre-startup inspection, or post-repair verification. | Usually attached | `LOW` / `MEDIUM` |
| `PM` | `MANUAL` | One-off preventive task not tied to a recurring PM schedule (e.g., seasonal overhaul, special lubrication). | Optional | `MEDIUM` |

### 3.2 Lifecycle & Status Flow

```mermaid
flowchart LR
    Create["POST /api/v1/work-orders"] --> HasAssignee{"Initial Assignee\nProvided?"}
    HasAssignee -- "No" --> OPEN["OPEN\n(Unassigned Backlog)"]
    HasAssignee -- "Yes (User / Internal Team / External Team)" --> ASSIGNED["ASSIGNED"]
    OPEN -- "POST /assignments" --> ASSIGNED
    ASSIGNED --> ApprovalCheck{"requires_approval\n& not approved?"}
    ApprovalCheck -- "Yes" --> Approve["POST /approve\n(Manager / Admin)"]
    Approve --> Start["POST /start"]
    ApprovalCheck -- "No" --> Start
    Start --> IN_PROGRESS["IN_PROGRESS"]
    IN_PROGRESS <-- "Hold / Resume" --> ON_HOLD["ON_HOLD"]
    IN_PROGRESS -- "Submit Checklist\nor Complete" --> COMPLETED["COMPLETED"]
    COMPLETED --> VerifyCheck{"requires_verification?"}
    VerifyCheck -- "Yes" --> VERIFIED["VERIFIED"] --> CLOSED["CLOSED"]
    VerifyCheck -- "No" --> CLOSED
```

### 3.3 Creation Contract (`POST /api/v1/work-orders`)

#### Request Payload (`WorkOrderCreateRequest`)
```json
{
  "title": "HMC-01 Hydraulic Power Pack — Oil Leak at Return Line",
  "description": "Noticeable oil seepage near manifold fitting during shift 1. Inspect O-ring, replace if worn, top up hydraulic oil.",
  "asset_id": "uuid",
  "work_type": "CORRECTIVE",
  "priority": "HIGH",
  "scheduled_start_at": "2026-12-24T09:00:00+05:30",
  "due_at": "2026-12-24T18:00:00+05:30",
  "assignee_type": "USER",
  "assignee_user_id": "uuid",
  "assignee_team_id": null,
  "checklist_template_id": "uuid-or-null",
  "selected_checkpoint_ids": ["uuid-optional-subset"],
  "requires_approval": null,
  "requires_verification": null
}
```

#### Server-Side Business Rules
1. **Asset & Location Resolution:**
   - Validate `asset_id` exists in `actor.organization_id` and is not `ARCHIVED`/`DECOMMISSIONED` (note: allow `BREAKDOWN` / `UNDER_MAINTENANCE` / `ACTIVE` assets because corrective/breakdown work orders are specifically created for broken or under-maintenance machines!).
   - Derive `location_id` automatically from `asset.location_id` (consistent with `create_from_pm_occurrence`).
2. **Work Order Number & Origin:**
   - Atomically generate `WO-XXXXXX` via existing sequence generator.
   - Set `source_type = "MANUAL"` (or `"EMERGENCY"` if `work_type == "EMERGENCY"`, `"INSPECTION"` if explicitly requested from allowed manual source set; server-controlled so callers cannot spoof `PM_OCCURRENCE`).
   - Create a matching `core.work_order_origins` row (`source_type = wo.source_type`, PM columns `NULL`).
3. **Initial Status & Assignment:**
   - If `assignee_type` is omitted/`None` → status is **`OPEN`** (appears in Manager/Supervisor backlog awaiting assignment).
   - If `assignee_type` is `USER` or `TEAM` → validate via existing `_validate_live_assignee()` (which already enforces active org users, active internal teams with ≥1 member, and active external teams with ≥1 external member!) → create active `core.work_order_assignments` row → status is **`ASSIGNED`**.
   - **Permission check on initial assignment:** If the creator supplies an assignee at creation time, either require `work_orders.assign` or allow when the creator has `work_orders.create` + `work_orders.assign` (Admin, Manager, Supervisor all have both).
4. **Approval & Verification Policies:**
   - Read `OrganizationSetting.require_work_order_approval` and `require_work_order_verification`.
   - Effective policy: `org_default` when request passes `null`; allow authorized callers (`Admin`/`Manager`) to tighten (`True`) or explicitly configure per-WO if permitted.
5. **Due Date Validation:**
   - If both `scheduled_start_at` and `due_at` are provided, enforce `due_at >= scheduled_start_at`.
   - If `due_at` is omitted on an `EMERGENCY` or `BREAKDOWN` WO, optionally default to end-of-day (`23:59` local) or leave `None` (no false overdue flag).
6. **Optional Checklist Attachment (Decoupled from PM):**
   - If `checklist_template_id` is provided:
     - Resolve the template's current **PUBLISHED** version (`ChecklistTemplateVersion`) in the organization.
     - Build a `WorkOrderChecklist` snapshot (`template_code_snapshot`, `template_name_snapshot`, `version_number_snapshot`, `checkpoint_rules_snapshot`) using all active checkpoints (or the chosen `selected_checkpoint_ids` subset).
     - Unlike PM snapshots, manual checklist rules do **not** require `occurrence_checkpoint_rule_id` or `schedule_checkpoint_rule_id` (store `null` or omit them; `WorkOrderExecutionService` already indexes checkpoints by `(checklist_template_version_id, template_checkpoint_id)` and `WorkOrderCheckpointResponse.occurrence_checkpoint_rule_id` is already nullable!).
   - If no checklist is attached (`checklist_template_id is None`):
     - `wo.checklist` remains `None`, and technicians complete the WO using completion notes + optional general remarks (already supported on both Web and Mobile!).

### 3.4 Updating & Reassigning Manual Work Orders

- **Edit (`PATCH /api/v1/work-orders/{work_order_id}`, permission `work_orders.update`):**
  - Allowed only in editable pre-completion states (`OPEN`, `ASSIGNED`, `ON_HOLD`; optionally `title`/`description`/`priority`/`due_at` in `IN_PROGRESS` for Admin/Manager).
  - Never allows changing `source_type` or mutating `asset_id` once `IN_PROGRESS` or once checkpoint responses exist.
  - Records an audit log entry (`WORK_ORDER_UPDATED`) with changed fields.
- **Assign / Reassign (`POST /api/v1/work-orders/{work_order_id}/assignments`, permission `work_orders.assign`):**
  - **Already implemented on `main-backend`!** We only need to expose `workOrdersApi.assign(...)` and an **Assign / Reassign Modal** in `WorkOrderDetailPage.tsx` (supporting `USER`, `INTERNAL` team, and `EXTERNAL` team).

### 3.5 Governance Check: Who Should Create Manual Work Orders?

Currently in DB migrations (`0002`, `0041`):
- `ADMIN`, `MANAGER`, `SUPERVISOR`, and `OPERATOR_TECHNICIAN` all have `work_orders.create`.
- **Industry Recommendation:**
  - **Admin / Manager / Supervisor:** Full permission to create Manual Work Orders, assign them, set priority, and attach checklists.
  - **Technician (`OPERATOR_TECHNICIAN`):** Decide before implementation whether Technicians should:
    - **Option 1 (Strict ISO/SMRP):** Only execute assigned Work Orders (and later submit *Work Requests* for Supervisor triage — revoke `work_orders.create` from Technician), **OR**
    - **Option 2 (Pragmatic Shop-Floor V1 until Work Requests exist):** Allow Technicians to create `BREAKDOWN` / `CORRECTIVE` manual WOs that default to `OPEN` (or self-assigned) with `requires_approval = True` so Supervisors still review them.

---

## 4. Part B — On-Demand Schedules Architecture

In CMMS software, **"On-Demand Schedule"** refers to two closely related shop-floor needs. Here is how they differ and how both fit cleanly into MaintOps without duplicating systems:

### 4.1 Capability 1: Trigger Existing PM Schedule On-Demand ("Run Now")

**Real-World Scenarios:**
- A machine underwent a major breakdown repair, and the Manager wants to run its **Weekly/Monthly PM checklist immediately** to certify readiness before handing it back to production.
- A customer/ISO quality audit is tomorrow, and the Supervisor wants to run a scheduled inspection **2 days early**.
- An unexpected heavy production shift just ended, and the Engineer wants an extra lubrication/safety PM round right now.

#### How It Works in `pm-scheduler` → `main-backend`

```mermaid
sequenceDiagram
    actor Planner as Manager / Supervisor
    participant UI as PM Assignments / Schedules UI
    participant PM as pm-scheduler API
    participant DB as PostgreSQL (pm schema)
    participant MQ as RabbitMQ + Outbox
    participant Core as main-backend (WO Consumer)
    participant Notif as notification-service

    Planner->>UI: Click "Run Now / Trigger On-Demand"<br/>(Select checkpoints, Priority, Due Date, Cadence Policy, Reason)
    UI->>PM: POST /api/v1/pm/schedules/{schedule_id}/trigger-on-demand
    PM->>DB: Lock PmSchedule (FOR UPDATE)<br/>Validate schedule ACTIVE & asset operational
    PM->>DB: Insert ScheduleOccurrence (trigger_reason='ON_DEMAND',<br/>cadence_policy='KEEP_SCHEDULED_CADENCE' | 'ADVANCE_NEXT_CYCLE',<br/>status='GENERATION_REQUESTED')
    PM->>DB: Stage pm.work_order.create.requested.v2 in pm.outbox_events<br/>(with priority, due_at, triggered_by_user_id)
    PM-->>UI: 201 Created (occurrence_id, occurrence_code)
    MQ->>Core: Deliver pm.work_order.create.requested.v2
    Core->>DB: Create WorkOrder (work_type='PM', source_type='PM_OCCURRENCE')
    Core->>MQ: Publish pm.work_order.created.v1 + work_order.assigned.v1
    MQ->>PM: Reconcile occurrence -> status='GENERATED', work_order_id=...
    MQ->>Notif: Deliver in-app notification to Assignee + Governance
```

#### Critical Engineering Details (Protecting the Recurring PM Grid)

1. **New Enum & Additive PM Migration:**
   - Add `OccurrenceTriggerReason.ON_DEMAND = "ON_DEMAND"` to `pm-scheduler/app/modules/preventive_maintenance/enums.py`.
   - Add an additive Alembic migration in `pm-scheduler/migrations/versions/` to:
     - Update the `trigger_reason_valid` check constraint on `pm.schedule_occurrences` to include `'ON_DEMAND'`.
     - Add `cadence_policy VARCHAR(32) NOT NULL DEFAULT 'KEEP_SCHEDULED_CADENCE'` (`'KEEP_SCHEDULED_CADENCE'` | `'ADVANCE_NEXT_CYCLE'`) and `triggered_by_user_id UUID NULL` + `trigger_notes TEXT NULL` to `pm.schedule_occurrences`.
2. **Coexistence with Open Overdue Scheduled Runs (Uniqueness Check):**
   - `uq_occ_cp_rules_open_per_rule_cycle` enforces uniqueness on `(pm_schedule_id, schedule_checkpoint_rule_id, rule_due_at) WHERE is_open = TRUE`.
   - Because an on-demand occurrence stamps `rule_due_at = triggered_at_utc` (exact trigger timestamp, distinct from `08:00:00` scheduled boundaries), it **safely coexists** with an open overdue scheduled occurrence without DB unique violations.
   - Still enforce an **idempotency / double-click guard** (e.g., optional `Idempotency-Key` header or reject duplicate `ON_DEMAND` triggers on the same schedule within 60 seconds).
3. **Cadence Policy Handling on Completion (`evaluation_service.py`):**
   - In `advance_rules_for_occurrence_completion()`:
     - If `occurrence.trigger_reason == "ON_DEMAND"` and `occurrence.cadence_policy == "KEEP_SCHEDULED_CADENCE"`:
       - Record `sched_rule.last_completed_at = completion_utc` (for audit history), mark occurrence `COMPLETED` / `is_open = False`, and **DO NOT modify `sched_rule.next_due_at`**! The recurring schedule fires on its normal scheduled day as planned.
     - If `occurrence.trigger_reason == "ON_DEMAND"` and `occurrence.cadence_policy == "ADVANCE_NEXT_CYCLE"`:
       - Advance `sched_rule.next_due_at` forward using `compute_next_due_after_skip(..., skipped_at_utc=max(completion_utc, sched_rule.next_due_at), working_days=working_days)` so the upcoming scheduled cycle is satisfied/pulled forward and the technician isn't asked to repeat the exact same check the very next day.
4. **Calendar & Submission History Interaction (`occurrence_query_service.py`):**
   - On-demand occurrences appear on the PM Calendar with a clear `ON-DEMAND` tag.
   - Important fix: in `occurrence_query_service.py` lines 534–537, an `ON_DEMAND` occurrence with `KEEP_SCHEDULED_CADENCE` should **not** suppress a separate projected `SCHEDULED_RULE_DUE` on the same day if the regular scheduled run is still expected! Only `SCHEDULED` / `ADVANCE_NEXT_CYCLE` occurrences should add to `covered_rule_dates`.
5. **Priority & Assignee Flexibility:**
   - Widen `PmWorkOrderCreateRequestedV2Payload.priority` (in both `pm-scheduler` and `main-backend`) from `Literal["MEDIUM"]` to `Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]` (default `"MEDIUM"` for full backward compatibility).
   - Allow optional `due_at` override (default: end of trigger day or `triggered_at_utc`), optional `priority` override, optional subset of `schedule_checkpoint_rule_ids`, and optional one-off `assignee` override (default: schedule's configured assignee).
6. **Batch-Level vs. Schedule-Level Trigger:**
   - Primary endpoint: `POST /api/v1/pm/schedules/{schedule_id}/trigger-on-demand` (triggers one asset's schedule).
   - Convenience endpoint (optional): `POST /api/v1/pm/assignments/{batch_id}/trigger-on-demand` (accepts optional `asset_ids` subset and loops over each active child `PmSchedule` in the batch).

---

### 4.2 Capability 2: One-Time / Future-Dated On-Demand Schedule

What if a Manager wants to schedule a **one-time maintenance job** for next Wednesday (e.g., *"Inspect Hydraulic Press HP-250T on Dec 30 with Safety Checklist — just once, do not repeat"*)?

There are **two architectural options**:

| Option | How It Works | Pros | Cons |
| :--- | :--- | :--- | :--- |
| **Option A (Recommended for V1): Manual Work Order with `scheduled_start_at` + `due_at`** | Create a Manual Work Order (`POST /api/v1/work-orders`) with `work_type = 'PM'` (or `'INSPECTION'`/`'CORRECTIVE'`), optional Checklist Template, `scheduled_start_at = 2026-12-30 08:00`, `due_at = 2026-12-30 23:59`, and Assignee. | • Zero scheduler schema churn<br>• Immediate WO number (`WO-XXXXXX`) for planning & spare parts reservation<br>• Works immediately in Work Orders, Detail, Execution, Mobile, and Notifications | • Appears in Technician's `All Assigned` / future queue immediately (can filter "Due Today" vs "Scheduled Later"). |
| **Option B (Phase 2 if auto-release on target morning is required): `ONE_TIME` PM Assignment** | Add `FrequencyType.ONE_TIME` to `pm-scheduler` (`effective_start_date` = target date; evaluator generates 1 occurrence at `08:00` on that day and auto-completes/archives the schedule). | • Stays hidden from Technician until 8:00 AM on the target day<br>• Shows natively on the PM Assignment Calendar | • Adds new `FrequencyType` DB constraints, UI mode in `AssignCheckpointsModal`, and lifecycle auto-archive state in `pm-scheduler`. |

**Recommendation:** Deliver **Option A** in V1 (Manual Work Order with `scheduled_start_at`, `due_at`, and optional Checklist) + **Trigger Existing PM Schedule On-Demand ("Run Now")**. Add **Option B (`ONE_TIME` deferred auto-release schedule)** only if planners specifically need future one-time jobs hidden from technicians until the morning of the target date.

---

## 5. Part C — Notifications & Events Alignment

To ensure seamless communication without duplicate noise:

| Trigger Action | Event Emitted | Recipients | In-App Message |
| :--- | :--- | :--- | :--- |
| Manual WO created **Unassigned (`OPEN`)** | **`work_order.created.v1`** *(new)* | Governance (`ADMIN`, `MANAGER`, `SUPERVISOR`) | `"{actor} created {WO#} ({asset}) — awaiting assignment."` |
| Manual WO created **With Assignee (`ASSIGNED`)** | `work_order.assigned.v1` *(existing)* | Assignee (User or Internal Team members) + Governance (excluding actor) | `"{actor} created and assigned {WO#} ({asset}) to {assignee}."` *(single notification — do NOT fire both `created` and `assigned`!)* |
| Manual WO **Assigned / Reassigned** later | `work_order.assigned.v1` *(existing)* | New Assignee + Governance (excluding actor) | `"{actor} assigned {WO#} ({asset}) to {assignee}."` |
| On-Demand PM Triggered (`ON_DEMAND`) | `work_order.assigned.v1` *(existing, with `actor_user_id = triggered_by_user_id`)* | Assignee + Governance (excluding actor) | `"{actor} triggered on-demand PM {WO#} ({asset}) assigned to {assignee}."` |
| Approval / Start / Hold / Complete / Verify / Close / Cancel | Existing `work_order.*.v1` events | Existing rules (unchanged) | Unchanged |

**Implementation changes needed in `notification-service` & `main-backend`:**
1. Register `work_order.created.v1` in `main-backend/app/events/topology.py` and `notification-service/app/events/schemas.py` + `mapper.py`.
2. Propagate `triggered_by_user_id` and `trigger_reason` in `PmWorkOrderCreateRequestedV2Payload` so `create_from_pm_occurrence` passes the real actor (not `None`) into `_enqueue_lifecycle_notification`.

---

## 6. Part D — UI / UX Design (Web & Mobile)

Following MaintOps's **Adaptive Telemetry** design system (`design-system.md`):

### 6.1 Web Frontend — Work Orders Module
1. **`+ Create Work Order` CTA** (visible when `hasPermission('work_orders.create')`):
   - Primary button in the top-right header of `WorkOrdersPage.tsx`.
   - Secondary quick-action button on `AssetDetailPage.tsx` (pre-fills `asset_id` and displays the asset code/location).
2. **`CreateWorkOrderModal.tsx`** (wrapping shared `Modal.tsx`, built with React Hook Form + Zod):
   - **Section 1 — Asset & Classification:** Searchable Asset selector (shows `asset_code`, name, location, status), Work Type segmented pills (`Corrective`, `Breakdown`, `Emergency`, `Inspection`, `PM`), Priority selector (`Low`, `Medium`, `High`, `Critical`).
   - **Section 2 — Job Details:** Title (with quick suggestion prefix from Asset), Description / Problem Symptoms.
   - **Section 3 — Schedule & Assignment:** Optional Scheduled Start & Due Date/Time, Assignee Type toggle (`Unassigned` | `Technician` | `Team` — showing both Internal & External teams).
   - **Section 4 — Optional Checklist (Progressive Disclosure):** Collapsible "Attach Checklist (Optional)" section to pick a published Checklist Template (and optionally toggle specific checkpoints).
   - **Section 5 — Governance Overrides (Admin/Manager only):** Checkboxes showing org defaults for `Requires Approval` and `Requires Verification`.
3. **`AssignWorkOrderModal.tsx`** & **`EditWorkOrderModal.tsx`** on `WorkOrderDetailPage.tsx`:
   - Adds the missing **Assign / Reassign** action (`work_orders.assign`) so `OPEN` manual WOs can be assigned in 2 clicks.
   - Adds **Edit** (`work_orders.update`) for pre-completion edits.
4. **Origin & Type Badges:**
   - Standardize visual badges across `WorkOrderCard`, `WorkOrderDetailPage`, and `WorkOrderExecutionPage`:
     - `MANUAL` (`CM` / `BREAKDOWN` / `EMERGENCY` / `INSPECTION`)
     - `PM` vs `PM · ON-DEMAND`

### 6.2 Web Frontend — PM Assignments & Schedules Module
1. **`TriggerOnDemandPmModal.tsx`** (accessible from `AssignmentBatchesDrawer.tsx` per machine/schedule AND from the PM Calendar detail panel when `hasPermission('pm.schedules.trigger')` or `pm.schedules.manage`):
   - Displays target Machine (`asset_code` + name), Checklist(s), and current next scheduled due date.
   - Lets planner select:
     - **Checkpoints to include** (default: all active rules on the schedule)
     - **Priority** (`Medium` default, or `Low`/`High`/`Critical`)
     - **Due Date** (default: today end-of-day)
     - **Cadence Policy** (radio cards with clear explanation):
       - *Keep Recurring Schedule (Recommended)* — "Run as an extra check now; next scheduled cycle remains unchanged."
       - *Pull Forward Next Cycle* — "Completing this run advances the next scheduled cycle so the job isn't repeated."
     - **Reason / Notes** (optional, stored in `trigger_notes` & WO description).
   - On submit: triggers `POST /api/v1/pm/schedules/{id}/trigger-on-demand`, invalidates PM & Work Orders queries, and displays a toast with a direct link to open the generated Work Order once created.
2. **Surface Existing Occurrence Recovery Actions (Bonus):**
   - Wire `retry-generation`, `reissue`, and `skip` into the calendar/occurrence detail view so planners have full control over PM occurrences in one place.

### 6.3 Mobile Frontend (`mobile-frontend`)
- **Zero breakage for V1:** `execute.tsx` already supports checklist-less Manual Work Orders (`Complete Work Order` button) and checklist-backed Manual Work Orders (`Save Draft` + `Submit & Complete`).
- **Small polish:** Show `MANUAL` / `BREAKDOWN` / `EMERGENCY` / `ON-DEMAND` origin badges cleanly on `WorkOrderQueueCard.tsx` and `execute.tsx` (matching web).
- **Phase 2 (Optional):** Add a quick **"Report Breakdown"** button for Technicians on mobile (once Work Requests or Technician-created approval-gated WOs are approved).

---

## 7. Key Decisions Needed Before Implementation

Please confirm your preference on these 6 design decisions before we write code:

1. **Technician `work_orders.create` Permission:**
   - Should **only Admin, Manager, and Supervisor** create Manual Work Orders (recommended per ISO/SMRP), or should **Technicians** also be allowed to create them directly?
2. **One-Time Future-Dated Maintenance:**
   - Is **Manual Work Order with `scheduled_start_at` + `due_at` + optional Checklist** sufficient for V1 (Recommended), or do you also want a deferred `ONE_TIME` PM schedule inside `pm-scheduler` that stays hidden until 8:00 AM on the target date?
3. **Manual Work Order Checklist Selection:**
   - Should planners attach an **entire published Checklist Template**, or also be able to **pick individual checkpoints** from a template (like `AssignCheckpointsModal`)?
4. **On-Demand PM Priority:**
   - Should On-Demand PM triggers allow selecting Priority (`LOW` / `MEDIUM` / `HIGH` / `CRITICAL`), or stay `MEDIUM` like regular PM?
5. **Failure / Root-Cause Codes (Problem, Cause, Action):**
   - Keep V1 closure with `completion_notes` (zero DB migration on `core.work_orders`), or add structured Failure/Cause/Action dropdown fields now?
6. **Inventory / Spare Parts on Manual Work Orders:**
   - Keep spare-part requests decoupled via the existing Inventory Stock Requests module for V1, or link spare parts directly during Manual WO creation?

---

## 8. Recommended Phased Implementation Plan

Once the decisions above are confirmed, we can implement cleanly in **5 focused, verified stages**:

| Stage | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Stage 1** | **Backend: Manual Work Order CRUD & Non-PM Checklists** (`main-backend`) | `WorkOrderCreateRequest`, `WorkOrderUpdateRequest`, non-PM checklist snapshot builder, `POST /api/v1/work-orders`, `PATCH /api/v1/work-orders/{id}`, unit + integration tests. |
| **Stage 2** | **Backend: On-Demand PM Triggering** (`pm-scheduler` + `main-backend`) | Additive PM migration (`ON_DEMAND` trigger reason + `cadence_policy` + `triggered_by_user_id`), `POST /api/v1/pm/schedules/{id}/trigger-on-demand`, `advance_rules_for_occurrence_completion` cadence logic, widen event `priority`, unit tests. |
| **Stage 3** | **Events & Notifications** (`main-backend` + `notification-service`) | Add `work_order.created.v1`, refine `work_order.assigned.v1` actor/on-demand wording, RabbitMQ topology & mapper tests. |
| **Stage 4** | **Web Frontend: Manual WOs, Assign/Edit & On-Demand PM UI** (`web-frontend`) | `CreateWorkOrderModal`, `AssignWorkOrderModal`, `EditWorkOrderModal`, Asset Detail quick-create, `TriggerOnDemandPmModal` on PM Assignments, TanStack Query hooks & Vitest tests. |
| **Stage 5** | **Mobile Polish & End-to-End Verification** (`mobile-frontend` + full stack) | Origin/type badge polish on mobile WO cards, full lint/typecheck/build/test pass, and live E2E verification across Docker services. |

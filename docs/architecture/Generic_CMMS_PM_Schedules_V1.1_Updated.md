# Generic Industrial Maintenance Platform — PM Schedules V1.1 Specification

**Status:** Design baseline for review; not an implementation or migration script  
**Owning service:** `pm-scheduler`  
**Primary schema:** `pm`  
**Integrations:** `main-backend` (Core Work Order engine, assets, procedures, checklist instances), `notification-service`, RabbitMQ  
**Version:** V1.1

## 1. Purpose

PM Schedules define recurring maintenance for an asset and determine when a preventive-maintenance occurrence should be planned and converted into a Work Order. A schedule carries the maintenance defaults needed by the shared Core Work Order execution engine.

The PM service owns recurrence configuration, due calculations, occurrence tracking, schedule history and generation requests. It does **not** implement a separate Work Order lifecycle. Every generated PM Work Order uses the same Core Work Order engine as manual, corrective, breakdown, CBM and PdM work.

This document is intentionally separate from the Checklist specification. PM selects the checklist/procedure requirements for a job; the Checklist capability owns template versions, effective asset-specific values, execution responses and sign-off.

## 2. V1 scope

### Included

- Calendar, meter/runtime, cycle and combined triggers.
- Combined triggers interpreted as **OR / whichever becomes due first** for V1.
- Last-service baseline and system-calculated next-due values.
- Draft, Active, Paused and Archived schedule states.
- Optional automatic Work Order generation, configurable lead time and generated-WO defaults.
- Procedure and checklist references with exact version/effective configuration captured for a generated WO.
- Required parts/materials, safety defaults, assignment defaults and planned duration.
- PM reminder/escalation rule configuration that feeds the existing Notification Service.
- Idempotent occurrence processing, audit records, retries and operational diagnostics.

### Out of scope for V1

- Separate PM task lists as the primary execution model. Use **Procedure + Checklist** instead.
- Independent PM-specific work execution or closure screens.
- Silent edits to already-generated Work Orders when a schedule changes.
- Automatically creating a backlog Work Order for every missed recurrence without a catch-up policy.
- Autonomous machine shutdown or safety action just because a schedule is due.
- Advanced condition-based triggers; CBM/PdM remain separate services and create Work Orders through Core.

## 3. Architecture and ownership
### Role responsibility boundary (V1.1)

- **Admin** owns organization/system configuration, the Workflow Designer and node definitions, role/permission configuration, security policy, and module entitlements. Admin does not manage routine PM schedules or generated Work Orders by default.
- **Manager** owns day-to-day PM operations: create/update/activate/pause schedules, maintain schedule-level defaults, review due/overdue work, and manage operational users/teams within permission and scope. Manager cannot alter organization settings or publish workflow definitions.
- **Supervisor** may manage schedules or act on PM work only where explicitly permitted; normally coordinates assignment, execution and review.
- **Operator/Technician** executes generated WOs and provides readings/evidence; does not manage schedule definitions by default.

The PM Scheduler must enforce permission checks through approved Core authorization/API contracts rather than checking role display names. The hierarchy does not imply automatic permission inheritance.


```mermaid
flowchart TD
    A[Manager / Authorized Supervisor manages PM Schedule] --> B[PM Scheduler API]
    B --> C[(pm schema)]
    C --> D[Occurrence evaluator]
    D --> E[Occurrence due]
    E --> F[Transactional outbox]
    F --> G[RabbitMQ]
    G --> H[Core Work Order command handler]
    H --> I[Core Work Order engine]
    I --> J[Work Order created with source occurrence]
    J --> K[RabbitMQ: WorkOrderCreated]
    K --> L[PM Scheduler marks occurrence generated]
    E --> M[PM reminder / overdue events]
    M --> G
    G --> N[Notification Service]
```

**Ownership rules**

- `pm-scheduler` owns schedule configuration, trigger configurations, occurrences, PM-specific materials and reminder rules.
- `main-backend` owns asset and location records, procedures, checklist configuration/instances, identity/access, audit integration and the authoritative Work Order engine.
- `notification-service` resolves delivery channels and user preferences; PM does not send email or push directly.
- RabbitMQ events carry IDs and the minimum required event data. Other services must not write directly to the `pm` schema.
- The initial deployment may keep all service schemas in one PostgreSQL database, but service-specific database roles and migrations remain separate.

## 4. Core concepts

1. **PM Schedule:** A recurring maintenance policy linked to one primary asset.
2. **Trigger:** One calendar, meter/runtime or cycle condition. A combined schedule contains two or more trigger rows.
3. **Service baseline:** Last completed service date and applicable meter/cycle values from which the next interval is calculated.
4. **PM occurrence:** One maintenance cycle created from a schedule. It records which trigger(s) caused it to become due and prevents duplicate WOs.
5. **Generated Work Order:** A Core Work Order linked to exactly one PM occurrence for traceability.
6. **Execution defaults:** Procedure, checklist, priority, team/technician, duration, materials and safety requirements copied/pinned at generation time.

A schedule belongs to one asset. To maintain several assets, create separate schedules per asset, even if they share the same template or procedure. This makes baselines and occurrence history unambiguous.

## 5. PM Schedule form and field rules

### 5.1 Basic information

| Field | Required | Rule |
|---|---:|---|
| Schedule code | System-generated | Unique, immutable display identifier, e.g. `PM-0042` |
| Schedule title | Yes | Human-readable recurring maintenance plan |
| Asset | Yes | Primary asset ID from Core; archived/inactive assets cannot be newly activated without an authorized exception |
| Location | Usually derived | Default from asset; optional override only if the business supports a work location different from the asset's location |
| Department | No | Organizational owner; permission-checked Core reference |
| Assigned team | No | Default team copied to generated WO |
| Assigned user | No | Default individual assignee copied to generated WO |
| Priority | Yes | Default WO priority; controlled catalogue such as Low, Medium, High, Critical |
| Status | Yes | `DRAFT`, `ACTIVE`, `PAUSED`, `ARCHIVED`; new records default to Draft unless product configuration chooses otherwise |
| Notes | No | Additional schedule-level instructions; not a replacement for a Procedure |

The UI may display the current status as a badge and put Activate/Pause/Archive actions on the details page. Status changes must be audited.

### 5.2 Trigger & frequency

The form exposes `Calendar`, `Runtime / Meter`, `Cycle`, and `Combined`. In storage, triggers are normalized into one or more trigger rows. A combined schedule requires at least two different trigger rows and uses OR semantics in V1.

**Calendar trigger**

- Interval value: positive integer.
- Unit: daily, weekly, monthly or yearly.
- Effective/start date: required.
- Optional anchor day/month semantics for monthly/yearly schedules must be consistent and documented (see Open Decisions).
- Next due date is calculated from the service baseline and interval. It is not a manually editable field.

**Runtime / meter trigger**

- Meter definition/type and unit.
- Positive interval value, e.g. 500 operating hours.
- Last-service reading/baseline.
- Current reading displayed from the approved asset-meter source; manual reading entry requires a dedicated permission and audit.
- Next due reading is calculated as baseline + interval.

**Cycle trigger**

- Cycle counter type/name and unit, if applicable.
- Positive integer interval.
- Last-service cycle baseline.
- Current cycle displayed from the approved asset/cycle counter source; authorized manual readings are audited.
- Next due cycle is calculated as baseline + interval.

For the combined example “every 30 days OR every 500 operating hours, whichever comes first,” the PM engine evaluates both trigger rows and opens one occurrence for the service cycle when the first trigger reaches its due threshold. It must not generate two WOs for that same maintenance cycle.

### 5.3 Service baseline

| Field | Input or derived | Rule |
|---|---|---|
| Last service date/time | Initial input/import; subsequently system-maintained | Seed during setup, then update from qualifying completed PM Work Order using actual completion timestamp |
| Last service reading | Initial input or service capture | Required for a meter-based trigger; baseline unit must match the meter definition |
| Current reading | Derived | From asset-meter source; show reading timestamp and stale status when available |
| Next due date | Derived | Computed for calendar trigger |
| Next due reading | Derived | Computed for meter trigger |
| Last service cycle | Initial input or service capture | Required for a cycle trigger |
| Next due cycle | Derived | Computed for cycle trigger |

Do not expose next-due fields as free-text inputs. If a baseline needs correction, use an explicit **Adjust Service Baseline** action with permission, reason, before/after values and audit trail.

A generated WO being created, started or merely completed does not by itself reset the baseline. A qualifying PM WO must reach the configured completed/verified/closed milestone. The V1 default should use **verified/closed** to avoid rescheduling from unreviewed work; final milestone needs confirmation with the Core lifecycle policy.

### 5.4 Execution content

- Procedure template and procedure version.
- Checklist selection: one or more checklists, as allowed by the Checklist specification.
- Estimated duration with unit (hours/minutes; normalized to minutes in storage if practical).
- Optional work instructions/notes that supplement, but do not replace, Procedure content.

At generation time, store the exact procedure version and resolve the exact checklist version/effective asset configuration used for the generated WO. Future template edits must not silently change an existing WO.

### 5.5 Work Order generation

| Setting | V1 rule |
|---|---|
| Auto-generate WO | Required boolean; default should be organization-configurable and visible to the schedule author |
| Generation lead time | Optional non-negative value with unit applicable to trigger type; e.g. 3 calendar days before a date-based due point |
| Planned due date/threshold | Calculated from the occurrence/trigger; copied to WO as planned due information |
| Generated WO title/description | Generated from schedule title plus asset and occurrence context; author may configure a title pattern later |
| Work type | Always `PM` for a generated PM WO |
| Source | `PM_SCHEDULE` with schedule ID and occurrence ID |
| Defaults inherited | Asset, resolved location, priority, assignment, procedure/version, checklist/version(s), estimated duration, materials, safety and due rule |

If Auto-generate is off, create/track the PM occurrence and remind the designated user to create or convert it according to V1 workflow. The exact manual-generation UX (Create WO action on occurrence vs due notification only) is a product decision; it must still use the Core WO engine.

### 5.6 Safety & compliance

- EHS risk level.
- Requires approval.
- Requires permit.
- Safety instructions/requirements.
- Optional link to a standard permit/safety template when that capability exists.

These are **defaults copied to the WO**. Schedule-level defaults do not grant approval, bypass required permits or automatically satisfy completion conditions. Core Work Order workflow remains authoritative for approval and safety gates.

### 5.7 Parts and materials

Each schedule may define expected parts/materials:

- Part/material ID from Inventory (external module reference by ID).
- Required quantity and unit.
- Required vs optional.
- Notes or substitution policy if supported.

The PM service does not reserve/decrement stock itself. Work Order/Inventory logic handles availability, reservation and consumption. Generation copies the expected material list into the WO plan; actual availability must be rechecked during reservation/execution.

### 5.8 Reminders and escalation

Schedule-level rules can configure events such as:

- Upcoming PM (N days/hours/reading units before due).
- Due today / due threshold reached.
- Overdue.
- Escalation after a configured elapsed period or overdue threshold.

Candidate recipients: assigned technician, assigned team, responsible supervisor or explicitly selected users. Recipients are resolved from assignment/scope at send time or from a documented snapshot policy. The Notification Service applies each recipient's channel preferences and pause rules. Schedule reminders do not override critical-event policy.

## 6. Schedule and occurrence lifecycle

### 6.1 Schedule lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> ACTIVE: Activate after validation
    ACTIVE --> PAUSED: Pause
    PAUSED --> ACTIVE: Resume
    DRAFT --> ARCHIVED: Archive draft
    ACTIVE --> ARCHIVED: Archive
    PAUSED --> ARCHIVED: Archive
```

- **Draft:** Editable; does not generate WOs.
- **Active:** Trigger evaluation and due occurrence processing enabled.
- **Paused:** No new WO-generation requests are issued. Existing WOs remain active; they are not automatically cancelled.
- **Archived:** No new occurrences are created. History remains read-only and retained. Reactivation of archived schedules is disabled in V1 unless explicitly allowed by organization policy; an authorized Manager may perform the action only when the relevant permission allows it. Admin owns organization/system policy, not routine schedule operations.

### 6.2 Occurrence lifecycle

```mermaid
stateDiagram-v2
    [*] --> PLANNED
    PLANNED --> DUE: Trigger/lead-time condition reached
    DUE --> GENERATION_REQUESTED: Auto-generation enabled
    DUE --> AWAITING_MANUAL_ACTION: Auto-generation disabled
    GENERATION_REQUESTED --> GENERATED: Core confirms WO created
    GENERATION_REQUESTED --> GENERATION_FAILED: Retry exhausted / terminal failure
    GENERATION_FAILED --> GENERATION_REQUESTED: Authorized retry
    AWAITING_MANUAL_ACTION --> GENERATED: User creates linked WO
```

Occurrence processing is idempotent. An occurrence retains its schedule version/configuration snapshot and the trigger reasons/values that caused it to become due. A linked WO is not regenerated if the same occurrence is evaluated again.

### 6.3 Combined-trigger rule

V1 combined triggers use **OR / whichever comes first**. The first trigger to reach its generation/due threshold produces one occurrence for the current service cycle. The occurrence records all currently due trigger reasons, and the Work Order records a link to the occurrence.

When the qualifying PM Work Order reaches the baseline-reset milestone, the PM service resets the service-cycle baseline from actual service time and valid actual reading/cycle capture. It calculates all next thresholds from that new baseline. Triggers that had not yet become due are reset too, because the service cycle was completed.

## 7. Due calculation and occurrence processing

### 7.1 Calendar logic

- Use the configured organization/site time zone (the authoritative timezone source remains to be confirmed).
- Daily/weekly intervals use calendar boundaries and the schedule anchor, not elapsed UTC milliseconds alone.
- Monthly/yearly date arithmetic must handle short months and leap years deterministically.
- Store instants in UTC; calculate and display date-based trigger times in the schedule's configured local time zone.
- Recalculate `next_due_at` whenever schedule configuration or service baseline changes.

### 7.2 Meter/cycle logic

- `next_due_value = last_service_value + interval_value`.
- If current reading is equal to or greater than the threshold, the trigger is due.
- Reject a reading that is below the previous accepted reading unless the meter supports reset/rollover and an authorized correction path records it.
- Track reading timestamp and source; stale/missing readings must be visible and must not be silently treated as zero.
- If the configured pre-due lead is value-based, generation threshold is `next_due_value - lead_value`.

### 7.3 Scheduler idempotency

- Use a stable service-cycle/occurrence key, not only the wall-clock cron time.
- Enforce a unique database constraint such as `(schedule_id, service_cycle_number)` for one occurrence per service cycle.
- Use an outbox record in the same DB transaction that marks an occurrence `GENERATION_REQUESTED`.
- The Core Work Order command must carry an idempotency key such as `pm:{schedule_id}:{service_cycle_number}`.
- Core returns the existing WO if a command is retried with the same idempotency key.
- Use publisher confirms, durable RabbitMQ queues, bounded retries and a dead-letter queue. Provide an operator-visible retry/reconciliation path.

### 7.4 Missed due dates and pause/resume

A paused schedule may become overdue while paused. Resume must recalculate due state instead of blindly replaying every scheduler tick. **Recommended V1 safe default:** create at most one overdue occurrence for the current service cycle and record missed intervals; do not create a burst of historical WOs. The exact catch-up rule (single overdue WO, skip, or user choice) must be confirmed before migration.

## 8. Generated Work Order contract

The PM service requests creation through the Core Work Order engine. It must not insert directly into Core WO tables.

| Core WO value | Source |
|---|---|
| Work type | `PM` |
| Source type / source ID | PM schedule + occurrence |
| Asset / location | Current schedule and asset snapshot; enforce asset scope |
| Title / description | Schedule title and occurrence context |
| Priority | Schedule default |
| Assignment | Team/user defaults, subject to current authorization and active status |
| Planned due | Calculated occurrence deadline/lead rule |
| Procedure/version | Schedule selection pinned to a version |
| Checklist(s) | Resolved from explicit schedule selection and/or allowed asset default; exact effective versions snapshotted |
| Planned materials | Schedule material list copied as expected requirements |
| Estimated duration | Schedule value |
| EHS/permit/approval | Schedule defaults copied as requirements |
| Occurrence idempotency key | Deterministic key for this service cycle |

**Do not silently update generated WOs** when the schedule is later edited. Provide a clear “future WOs only” notice. Correcting an already-generated WO follows normal Core Work Order edit/audit permissions.

## 9. Recommended data model (`pm` schema)

The following is a logical V1 model, not executable migration DDL. Use UUID primary keys and timestamptz values. Add standard `created_at`, `created_by`, `updated_at`, `updated_by`, and row-version fields where mutable.

### 9.1 `pm.pm_schedules`

- `id` UUID PK
- `schedule_code` unique generated business identifier
- `name`, `notes`
- `asset_id` required Core reference (no cross-service write)
- `location_id`, `department_id`, `default_team_id`, `default_user_id` optional Core references
- `priority` controlled enum/catalogue
- `status` (`DRAFT`, `ACTIVE`, `PAUSED`, `ARCHIVED`)
- `auto_generate_work_order` boolean
- `generation_lead_value`, `generation_lead_unit` nullable pair
- `estimated_duration_minutes` nullable positive integer
- `procedure_template_id`, `procedure_version_id` nullable Core references
- `default_ehs_risk_level`, `requires_approval`, `requires_permit`, `safety_instructions`
- `last_service_at` baseline timestamp (initial/manual seed then system-maintained)
- `config_version` integer, `activated_at`, `paused_at`, `archived_at`

### 9.2 `pm.schedule_trigger_configs`

- `id` UUID PK, `schedule_id` FK
- `trigger_type` (`CALENDAR`, `METER`, `CYCLE`)
- `interval_value` positive numeric/integer
- `calendar_unit` nullable (`DAY`, `WEEK`, `MONTH`, `YEAR`)
- `effective_start_date` nullable date
- `meter_definition_id` nullable external asset-meter reference; `meter_code`, `unit` snapshot as needed
- `last_service_value`, `last_observed_value`, `last_observed_at`, `next_due_value` nullable numeric
- `cycle_counter_id` nullable external reference; `cycle_name`, `cycle_unit` as needed
- `next_due_at` nullable timestamptz (derived/cache for calendar triggers)
- `is_enabled`, `created_at`, `updated_at`
- Check constraints enforce type-specific required/forbidden columns and positive intervals.

The UI's `Combined` option is represented as two or more enabled trigger rows. V1 does not need a separately persisted `COMBINED` trigger type.

### 9.3 `pm.schedule_occurrences`

- `id` UUID PK, `schedule_id` FK, `service_cycle_number` integer
- `occurrence_key` unique stable key; unique `(schedule_id, service_cycle_number)`
- `schedule_config_snapshot` JSONB (or normalized immutable version reference)
- `due_reasons` JSONB list of trigger IDs/type/threshold/observed value/timestamp
- `earliest_due_at`, `generated_due_at` nullable; `status`
- `work_order_id` nullable Core ID reference
- `idempotency_key` unique
- `generation_attempt_count`, `last_error_code`, `last_error_at`
- `created_at`, `updated_at`, `generated_at`

### 9.4 `pm.schedule_materials`

- `id` UUID PK, `schedule_id` FK
- `part_id` external Inventory reference, `quantity` positive numeric, `unit`
- `requirement` (`REQUIRED`, `OPTIONAL`), `notes`, `sort_order`

### 9.5 `pm.schedule_checklists`

- `id` UUID PK, `schedule_id` FK
- `checklist_template_id` / asset-checklist profile reference in Core
- `selection_mode` (explicit template, inherited asset default or custom asset checklist)
- `pinned_version_id` nullable where the chosen policy is “resolve latest published at generation”
- `sort_order`, `is_required`

At WO generation, resolved effective checklist version and asset overrides are copied into the Core checklist execution/attachment model. Schedule does not own checklist response data.

### 9.6 `pm.schedule_reminder_rules`

- `id` UUID PK, `schedule_id` FK
- `event_type` (`UPCOMING`, `DUE`, `OVERDUE`, `ESCALATION`)
- `lead_value`, `lead_unit` (date/time or meter/cycle threshold as applicable)
- `recipient_policy` JSONB (assigned user/team, supervisor, explicit users/permission-based recipients)
- `enabled`, `escalation_after_value` / unit if used, `created_at`, `updated_at`

### 9.7 `pm.outbox_events` and audit

Use a transactional outbox for events published by PM. Audit every schedule status change, baseline adjustment, material/trigger change, WO generation attempt, manual retry and archive. Do not depend solely on application log messages for durable business history.

## 10. ER diagram

```mermaid
erDiagram
    PM_SCHEDULES ||--|{ SCHEDULE_TRIGGER_CONFIGS : has
    PM_SCHEDULES ||--o{ SCHEDULE_OCCURRENCES : creates
    PM_SCHEDULES ||--o{ SCHEDULE_MATERIALS : plans
    PM_SCHEDULES ||--o{ SCHEDULE_CHECKLISTS : selects
    PM_SCHEDULES ||--o{ SCHEDULE_REMINDER_RULES : configures
    SCHEDULE_OCCURRENCES }o--o| CORE_WORK_ORDERS : generates
    PM_SCHEDULES }o--|| CORE_ASSETS : maintains
    PM_SCHEDULES }o--o| CORE_PROCEDURE_VERSIONS : uses
```

The ER diagram shows logical references; Core-owned tables are not written directly by `pm-scheduler`.

## 11. API outline

All endpoints require authentication, permission checks and organization/site/data-scope checks. Names are representative; standard pagination and error envelopes should be used consistently.

### Schedule management

- `GET /api/v1/pm-schedules` — search/filter by asset, status, due state, team and priority.
- `POST /api/v1/pm-schedules` — create Draft.
- `GET /api/v1/pm-schedules/{scheduleId}` — details, trigger configs, baselines and next due.
- `PATCH /api/v1/pm-schedules/{scheduleId}` — update editable fields with optimistic concurrency.
- `POST /api/v1/pm-schedules/{scheduleId}/activate`
- `POST /api/v1/pm-schedules/{scheduleId}/pause`
- `POST /api/v1/pm-schedules/{scheduleId}/resume`
- `POST /api/v1/pm-schedules/{scheduleId}/archive`
- `POST /api/v1/pm-schedules/{scheduleId}/adjust-baseline` — reason required, audited.
- `POST /api/v1/pm-schedules/{scheduleId}/generate-work-order` — authorized manual generation from a due/manual occurrence; uses idempotency.
- `GET /api/v1/pm-schedules/{scheduleId}/occurrences`
- `GET /api/v1/pm-occurrences/{occurrenceId}`
- `POST /api/v1/pm-occurrences/{occurrenceId}/retry-generation` — restricted operational action.
- `GET /api/v1/pm-schedules/{scheduleId}/history`

### Validation and preview

- `POST /api/v1/pm-schedules/validate` — validate draft form and trigger combinations.
- `POST /api/v1/pm-schedules/preview-next-due` — calculate expected calendar/meter/cycle thresholds without saving.
- `GET /api/v1/pm-schedules/{scheduleId}/generation-status` — last successful occurrence, errors, pending outbox state.

Use request idempotency keys for create/manual-generation actions where retry can duplicate business objects. Never trust client-calculated due values.

## 12. Event contracts

Publish versioned events using the agreed RabbitMQ exchange naming convention. Suggested events:

- `pm.schedule.activated.v1`
- `pm.schedule.paused.v1`
- `pm.schedule.updated.v1`
- `pm.occurrence.due.v1`
- `pm.work_order_generation.requested.v1`
- `pm.work_order_generation.failed.v1`
- `pm.work_order_generation.completed.v1`
- `pm.schedule.overdue.v1`
- `pm.schedule.baseline.updated.v1`

Consume asset meter/cycle reading events from the authoritative reading subsystem when that contract exists. Consume `core.work_order.created/verified/closed` or equivalent lifecycle event to attach the Work Order and reset the service baseline only at the agreed milestone.

Every event should include `event_id`, `event_type`, `occurred_at`, `correlation_id`, `causation_id`, `organization_id` where needed, and business IDs. Consumers must be idempotent. Event versions are additive/compatible; breaking changes get a new version.

## 13. Frontend structure

Suggested React + TypeScript + Vite structure:

```text
web-frontend/src/features/pm-schedules/
├── api/                 # schedule, trigger, occurrence clients
├── components/
│   ├── ScheduleStatusBadge.tsx
│   ├── TriggerTypeSelector.tsx
│   ├── CalendarTriggerFields.tsx
│   ├── MeterTriggerFields.tsx
│   ├── CycleTriggerFields.tsx
│   ├── CombinedTriggerSummary.tsx
│   ├── ServiceBaselinePanel.tsx
│   ├── ProcedureChecklistSelector.tsx
│   ├── PartsMaterialsEditor.tsx
│   ├── SafetyDefaultsForm.tsx
│   └── ReminderRulesEditor.tsx
├── hooks/
├── pages/
│   ├── PMScheduleListPage.tsx
│   ├── PMScheduleCreatePage.tsx
│   ├── PMScheduleDetailsPage.tsx
│   ├── PMOccurrenceDetailsPage.tsx
│   └── PMCalendarPage.tsx
├── schemas/             # Zod form schemas
├── types/
└── utils/               # display formatting only; server remains authoritative
```

Use TanStack Query for server state, React Hook Form + Zod for the multi-section form, Zustand only for transient UI state. The form should conditionally render trigger-specific fields and show a human-readable **Next Due** preview. Do not show “Maintenance Tasks” as the primary structure; use Procedure, Checklist and planned materials.

### Primary screens

1. PM Schedule list: search, asset, status, next due, trigger type, team and overdue filters.
2. Create/Edit Schedule: sections for Basic Information, Trigger & Frequency, Service Baseline, Execution Content, WO Generation, Safety & Compliance, Parts & Materials, Notifications.
3. Schedule detail: next-due summary, current meter/cycle values, trigger cards, defaults, occurrence history and generated WOs.
4. Occurrence detail: due reason, snapshot, generation result/error and linked WO.
5. Baseline adjustment modal: prior/new value, effective timestamp and reason.
6. Calendar/maintenance planner: due and overdue occurrences; calendar is a view of the same PM schedule/occurrence domain, not an independent scheduler.

## 14. Backend structure

Suggested `pm-scheduler` FastAPI layout:

```text
pm-scheduler/
├── app/
│   ├── api/v1/routes/
│   │   ├── schedules.py
│   │   ├── occurrences.py
│   │   ├── baselines.py
│   │   └── diagnostics.py
│   ├── domain/
│   │   ├── schedules.py
│   │   ├── triggers.py
│   │   ├── due_calculator.py
│   │   ├── occurrence_policy.py
│   │   └── generation_policy.py
│   ├── schemas/
│   ├── services/
│   │   ├── schedule_service.py
│   │   ├── occurrence_service.py
│   │   ├── work_order_generation.py
│   │   ├── baseline_service.py
│   │   ├── reminder_service.py
│   │   └── audit_service.py
│   ├── repositories/
│   ├── workers/
│   │   ├── due_evaluator.py
│   │   ├── event_consumer.py
│   │   └── outbox_publisher.py
│   ├── integrations/
│   │   ├── core_api.py
│   │   └── rabbitmq.py
│   ├── db/
│   └── main.py
├── alembic/             # service-specific migration tracking
├── tests/
└── pyproject.toml
```

Keep due-calculation functions deterministic and unit-testable. Use SQLAlchemy 2.x, Pydantic v2, Psycopg 3, Alembic, Pytest and HTTPX. Do not put scheduler logic into request handlers only; a durable background worker must evaluate due schedules even when no user has the screen open.

## 15. Permissions and security

Use the existing product permission catalogue, not hard-coded role-name checks. Candidate permissions:

- `pm_schedules.view`, `pm_schedules.create`, `pm_schedules.update`
- `pm_schedules.activate`, `pm_schedules.pause`, `pm_schedules.archive`
- `pm_schedules.adjust_baseline`
- `pm_schedules.generate_work_order`
- `pm_schedules.view_history`, `pm_schedules.retry_generation`

Apply asset/site/team scope checks on every endpoint and background action. Ensure background consumers resolve only valid IDs and do not rely on a user-provided recipient or WO ID. Audit baseline adjustments and manual retries. Protect schedule notes and maintenance instructions under the same authorization policy as the asset/WO.

## 16. Validation rules

- Schedule title and asset are required.
- Priority must be from the supported catalogue.
- Only an active/eligible asset can have an active schedule unless a documented exception is granted.
- Active schedules need at least one complete, enabled trigger.
- Combined trigger requires at least two triggers; V1 semantics are OR.
- Interval values must be greater than zero; units and values must match.
- Meter/cycle triggers require a valid meter/counter reference or an explicit V1-supported manual-reading configuration.
- Last service baseline and unit must be present for meter/cycle schedule activation.
- Next due values are server-calculated and read-only.
- Auto-generation lead value/unit must be compatible with the selected trigger type.
- Checklist/procedure selections must be accessible, published/eligible and valid for the target asset; pinned versions must exist.
- A material quantity must be positive; stock is not guaranteed by schedule validation.
- Paused/archived schedules cannot generate new automatic WOs.
- A duplicate occurrence/service cycle is rejected by database uniqueness, not merely by UI logic.
- Editing after activation must recalculate future due values in a transaction and preserve prior occurrence snapshots.

## 17. Acceptance criteria

1. A user with permission can create a Draft calendar PM schedule for a selected asset.
2. Runtime/meter and cycle triggers require their baseline, unit and interval.
3. Combined schedule becomes due when the first enabled trigger reaches its due/generation threshold and creates only one occurrence for that service cycle.
4. Next Due date/reading/cycle is calculated by the backend and shown read-only.
5. Changing a baseline requires an authorized action, reason and audit event.
6. Pausing prevents new automatic generation but does not cancel existing WOs.
7. Activating a valid schedule enables durable background evaluation.
8. A due occurrence with auto-generation enabled results in one Core Work Order, even if RabbitMQ delivery or the generation command is retried.
9. Generated WOs use Core's common lifecycle, work type `PM`, source occurrence and expected default fields.
10. Updating a schedule does not mutate previously generated WOs or completed execution history.
11. A generated WO captures actual procedure/checklist versions and material/safety/assignment defaults in a traceable snapshot.
12. Notification rules publish events and leave channel selection/delivery to Notification Service.
13. A stale/missing meter reading is visible and does not get treated as a valid zero reading.
14. Archived schedules and historical occurrences remain queryable according to permissions.
15. Automated tests cover recurrence boundaries, month-end/leap-year behavior, daylight-saving/time-zone transitions where applicable, combined trigger race conditions, retries and duplicate commands.

## 18. Test plan

- Unit tests: interval arithmetic, month-end behavior, leap years, lead-time conversions, baseline resets, combined OR trigger selection, threshold equality.
- Service tests: create/update/activate/pause/archive, concurrency/version conflict, permission checks and audit records.
- Integration tests: PostgreSQL uniqueness, outbox publishing, RabbitMQ retry/DLQ, Core Work Order idempotency, WorkOrderCreated event reconciliation.
- End-to-end: create schedule → due occurrence → generated WO → technician execution → verify/close → next baseline calculated.
- Resilience: crash between occurrence creation and event publish; crash after Core created WO but before PM received confirmation; duplicate/out-of-order lifecycle events; bad asset/meter reference; service unavailable.

## 19. Implementation sequence

1. Finalize asset meter/cycle reading source and Work Order baseline-reset milestone.
2. Build schema, schedule CRUD, trigger validation and preview-next-due.
3. Build deterministic due evaluator, occurrence table and audit/outbox.
4. Implement Core generation command contract and idempotency/reconciliation.
5. Add generated-WO defaults, procedure/checklist resolution and material copy contract.
6. Add Notification Service event integration and reminder rules.
7. Build UI form, list, detail, occurrence history and operations diagnostics.
8. Add scheduler integration/E2E tests, restore/retry runbook and pilot with calendar-only schedules before runtime/cycle.

## 20. Decisions to confirm before migrations

1. **Reading source:** Which component owns asset meter/cycle definitions and readings? Recommendation: one authoritative asset-meter capability in Core or a common measurement subsystem, with PM consuming readings/events.
2. **Baseline reset milestone:** Verified or Closed? Recommendation: use the Core milestone after required review/sign-off, likely Closed.
3. **Missed schedules:** On resume or long downtime, create one overdue occurrence, skip, or ask a supervisor? Recommendation: one occurrence per current service cycle, no backlog storm.
4. **Time zone:** Organization default, site/location timezone or schedule-specific timezone? Recommendation: use asset site's timezone when available, otherwise organization timezone.
5. **Lead time for meter/cycle:** Should pre-generation be supported in reading units in V1, or only calendar lead time? This document supports value-based leads conceptually; confirm before implementing.
6. **Manual-generation behavior when auto-generate is off:** occurrence action button, notification-only or both?
7. **Multiple active PM schedules per asset:** Recommended allowed only when they represent distinct maintenance plans; warn on same/overlapping intervals rather than silently blocking.
8. **Asset default checklist resolution:** Automatically preselect the class default, or require explicit selection in each PM schedule? Recommendation: preselect class default and show all inherited/custom checklist options.
9. **Archive reactivation:** Allow restoring Archived schedules or require creating a new schedule?
10. **Generation approval:** Is any approval required before the PM WO is created, or should approval gates run inside the Core Work Order workflow?

---

**Baseline rule:** PM Schedules calculate when maintenance is due and request WOs; Core owns work execution, Checklist owns checklist execution, Inventory owns stock reservation/consumption and Notification Service owns notification delivery.

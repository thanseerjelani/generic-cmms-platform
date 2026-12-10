# Service Boundaries and Logical Data Model

**Version:** 1.1  
**Status:** Proposed logical design; not executable DDL  
**Owners:** `main-backend` and `pm-scheduler`

## 1. Service ownership at a glance

| Capability | Owning service | Responsibilities | Explicitly does not own |
|---|---|---|---|
| Checklist definitions | `main-backend` | Standard group catalogue, checkpoint library, templates, versions, groups, checkpoint definitions, publish/retire | PM recurrence and due calculation |
| Checklist execution | `main-backend` | Work-linked execution instances, response validation/storage, evidence references, sign-off integration, history | PM recurrence state |
| Assets / locations / teams / users | `main-backend` (Core) | Authoritative asset and identity records; assignment and scope validation | PM-specific child schedule/occurrence state |
| Work Orders | `main-backend` (Core) | PM Work Order creation, workflow graph/tasks, status transitions, assignment, verification/closure, history | PM trigger calculation and scheduler retry state |
| PM scheduling | `pm-scheduler` | Assignment batches, one schedule per asset, assigned checkpoint rules, Time Based due calculator, occurrences, generation requests and diagnostics | Checklist template ownership, execution responses, Work Order lifecycle |
| Notifications | `notification-service` | Channel delivery, user preferences, retries and notification history | PM scheduling decisions and WO status ownership |
| Messaging | RabbitMQ | Durable command/event transport | Source of truth or business data store |

## 2. `main-backend` structure

Suggested feature/module layout, adjusted to the repository's actual conventions during Phase 0:

```text
main-backend/app/
  modules/
    checklists/
      api/                 # HTTP routes and DTOs
      domain/              # template/version/group/checkpoint rules
      services/            # authoring, publish, execution, history
      repositories/        # Core-owned persistence
      schemas/             # request/response contracts
      permissions/         # permission constants/dependencies
      events/              # checklist lifecycle events
    work_orders/
      ...                  # existing authoritative WO module; extend, do not fork
```

Core Checklist owns:

- The 9-group standard catalogue and source checkpoint library records.
- Checklist Templates and immutable Template Versions.
- Ordered group instances and ordered checkpoint definitions within a version.
- Response types/validation rules.
- A work-linked Checklist Execution snapshot and checkpoint responses.
- Evidence/document references via the existing file/document capability; do not duplicate file storage.
- Audit records and permission/scope enforcement.

Core Work Orders own:

- PM Work Order creation from a validated PM occurrence command.
- Asset association, source provenance, assignment and workflow instance.
- Work execution, verification/approval/closure and status history.
- The authoritative event indicating the PM occurrence has reached the agreed recurrence-reset milestone.

Core must expose documented API/command contracts. `pm-scheduler` must not insert, update or delete Core tables directly.

## 3. `pm-scheduler` structure

Suggested layout, adjusted to existing repository conventions:

```text
pm-scheduler/app/
  api/v1/routes/
    assignment_batches.py
    schedules.py
    calendar.py
    occurrences.py
    diagnostics.py
  domain/
    frequency.py
    time_based_due_calculator.py
    occurrence_policy.py
    recurrence_policy.py
  services/
    assignment_batch_service.py
    schedule_service.py
    due_evaluation_service.py
    occurrence_service.py
    work_order_generation_service.py
    reconciliation_service.py
  repositories/
  workers/
    due_evaluator.py
    outbox_publisher.py
    core_event_consumer.py
  integrations/
    core_commands.py
    rabbitmq.py
  schemas/
  db/
```

The due calculator must be deterministic and testable without a running scheduler. The background worker is responsible for recurring evaluation even when no user has the calendar open. A single deployment with one worker is not a reason to skip database locking, idempotency or safe multi-replica design.

## 4. Logical data model — Core (`main-backend`)

These are logical entities; exact table names, existing models and migration lineage must be reconciled in Phase 0.

### 4.1 Standard group catalogue

`core.checklist_group_catalog`

- `id` UUID PK
- `code` stable unique code
- `name` exact standard label
- `display_order` integer
- `is_system` boolean
- `is_active` boolean
- audit columns

Seed the nine verified groups. Avoid using the user-facing label as a mutable key.

### 4.2 Checkpoint library

`core.checkpoint_library_items`

- `id` UUID PK
- `group_catalog_id` FK
- `code` stable unique code
- `description` source checkpoint text
- `source_frequency_note` text, nullable
- `source_pages` text/JSON, nullable
- `source_document` identifier/title
- `validation_state` (e.g. `UNREVIEWED`, `REVIEWED`, `APPROVED_FOR_TEMPLATE`)
- `is_active` boolean
- audit columns

Do not store operational schedule intervals in this table.

### 4.3 Template and version

`core.checklist_templates`

- `id`, `code`, `name`, `description`, `lifecycle_state`
- `current_published_version_id` nullable
- created/updated audit metadata

`core.checklist_template_versions`

- `id`, `template_id`, `version_number`, `state`
- `content_hash`, `published_at`, `published_by`
- optional compatibility metadata (asset type/category constraints if existing domain supports it)
- unique (`template_id`, `version_number`)

`core.checklist_template_groups`

- `id`, `template_version_id`, `group_catalog_id`, `display_order`, optional group-specific title override
- unique group per version unless product explicitly permits repetition

`core.checklist_template_checkpoints`

- `id`, `template_group_id`, optional `source_library_item_id`
- `code`, `prompt`, `response_type` (`BOOLEAN`, `NUMERIC`, `TEXT`)
- `is_required`, `display_order`, `instructions`, `expected_value`/`unit` if applicable
- immutable once version is published

A checkpoint definition may be customized in a draft version, while retaining its source library reference.

### 4.4 Checklist execution

`core.checklist_executions`

- `id`, `work_order_id`, `asset_id`, `template_version_id`
- `execution_snapshot` or immutable version reference
- `status`, started/submitted/verified timestamps and actor IDs

`core.checklist_execution_responses`

- `id`, `execution_id`, `template_checkpoint_id`/snapshot key
- typed response columns or validated JSON representation
- `remarks`, response actor/time
- optional evidence/document references using the existing shared document capability

Enforce uniqueness so one checkpoint response cannot be duplicated for the same execution unless the approved workflow explicitly supports response revisions.

## 5. Logical data model — PM (`pm-scheduler`)

### 5.1 Assignment batch

`pm.assignment_batches`

- `id`, generated `batch_code`, `name`
- `checklist_template_version_id` (external Core ID)
- `effective_from`, optional `first_due_mode`
- `primary_assignee_type` (`USER` or `TEAM`)
- `primary_assignee_id` (external Core ID)
- `priority`, `status`, `created_by`, audit timestamps
- `config_version`

### 5.2 Batch asset membership and child schedule

`pm.assignment_batch_assets`

- `id`, `batch_id`, `asset_id` (external Core ID)
- `schedule_id` (PM-owned FK)
- optional per-asset assignee override
- optional per-asset priority / first due override
- `activation_state`, validation/error fields
- unique (`batch_id`, `asset_id`)

`pm.pm_schedules`

- `id`, generated `schedule_code`, `assignment_batch_id`, `asset_id` (Core reference)
- `template_version_id` (Core reference)
- `status` (`DRAFT`, `ACTIVE`, `PAUSED`, `ARCHIVED`)
- effective timezone snapshot
- auto-generation policy and WO default values supported by current PM V1.1
- last activated/paused/archive timestamps and `config_version`

A PM Schedule is one asset. Assignment Batch is the parent grouping only.

### 5.3 Assigned checkpoint rules

`pm.schedule_checkpoint_rules`

- `id`, `schedule_id`, `template_checkpoint_id` (Core external ID)
- `frequency_type` (`TIME_BASED` for active V1)
- `interval_value` positive integer
- `interval_unit` (`DAY`, `WEEK`, `MONTH`, `YEAR`)
- `effective_from`, `first_due_at`, `last_completed_at`, `next_due_at`
- `is_required`, `is_enabled`, `rule_version`
- source/config snapshot fields for audit and historical interpretation
- unique (`schedule_id`, `template_checkpoint_id`)

Do not add runtime, cycle or condition evaluator columns unless an approved later feature phase requires them.

### 5.4 Occurrences and checkpoint membership

`pm.schedule_occurrences`

- `id`, `schedule_id`, unique `occurrence_key`
- `due_at`, `created_at`, `status`
- `schedule_config_snapshot`, `template_version_id`
- `work_order_id` nullable Core ID reference
- `idempotency_key` unique
- generation attempt status/count and last error details

`pm.occurrence_checkpoint_rules`

- `occurrence_id`, `schedule_checkpoint_rule_id`
- due timestamp and immutable rule snapshot
- execution/checkpoint snapshot key
- unique (`occurrence_id`, `schedule_checkpoint_rule_id`)

The membership table is needed so recurrence advances only for checkpoints included in that occurrence.

### 5.5 Outbox/inbox and audit

- `pm.outbox_events`: PM commands/events to publish after commit.
- `pm.inbox_messages` or equivalent idempotent consumer ledger for Core lifecycle events.
- `pm.audit_log` or the platform's approved audit integration for schedule, assignment, baseline and generation changes.

Follow the existing project messaging/schema specification. Do not create duplicate event infrastructure if shared transactional outbox helpers already exist.

## 6. Cross-service references and database rules

- Core IDs are external references in `pm` tables, not foreign keys into Core-owned schemas unless the platform explicitly standardizes cross-schema FK use.
- Each service writes only its own schema using its own migration history/DB role.
- Core owns changes to `core.*`; PM Scheduler owns changes to `pm.*`.
- No cross-service direct table writes, even if all schemas happen to use one PostgreSQL instance.
- Validate referenced assets, users, teams and template versions through Core APIs/contracts or cached verified reference data with an explicit staleness policy.
- Keep service migrations isolated and do not renumber or edit already-applied migration history without the approved migration reconciliation process.

## 7. Persistence and reliability rules

- UUID primary keys; generated human-readable codes are display identifiers only.
- Timestamps are timezone-aware; persist UTC instants and a timezone identifier for local calendar recurrence.
- Use database uniqueness constraints for active assignment membership, occurrence idempotency and event consumption.
- Use row locking/optimistic concurrency for schedule activation and due processing.
- Persist occurrence and generation-attempt state; do not rely on in-memory scheduler jobs as the source of truth.
- Use a transactional outbox; consumers must be idempotent and tolerate duplicate/out-of-order messages.
- Include correlation IDs across batch → schedule → occurrence → Core Work Order → checklist execution.
- Preserve immutable snapshots so changes affect future occurrences only.

## 8. Phase 0 verification checklist

Antigravity must inspect the actual repository and report:

- Exact FastAPI app paths, modules and service process names.
- Existing PM tables/models and Alembic heads for both services.
- Whether PM Scheduler already has trigger, schedule and occurrence abstractions.
- Core checklist/procedure/execution capabilities currently implemented vs only specified.
- Core Work Order asset cardinality and source metadata fields.
- Work Order workflow terminal events and verification rules.
- RabbitMQ event catalogue, outbox/inbox helpers and retry/DLQ conventions.
- Identity/RBAC dependencies and resource scope validation pattern.
- Existing tests and deterministic scheduler test approach.
- Migration conflicts and safe deployment/rollback path.

Do not make modifications during this phase.

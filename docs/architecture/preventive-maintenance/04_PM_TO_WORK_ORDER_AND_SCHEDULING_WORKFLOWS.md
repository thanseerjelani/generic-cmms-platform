# PM Scheduling, Occurrence and Work Order Integration

**Version:** 1.1  
**Status:** Proposed V1 workflow contract

## 1. End-to-end lifecycle

```mermaid
flowchart TD
  A[Manager creates or selects published Checklist Template Version] --> B[Create Assignment Batch]
  B --> C[Select one or more Assets]
  C --> D[Set primary Technician OR Team]
  D --> E[Configure Time Based frequency per Checkpoint]
  E --> F[Validate and Activate Batch]
  F --> G[Create one PM Schedule per Asset]
  G --> H[PM Scheduler evaluates due checkpoint rules]
  H --> I[Create idempotent PM Occurrence per Asset]
  I --> J[Publish Create-PM-Work-Order command via outbox]
  J --> K[Core Work Order engine validates and creates standard PM Work Order]
  K --> L[Technician executes grouped Checklist in Core]
  L --> M[Core workflow verifies/closes Work Order]
  M --> N[Core publishes qualifying completion event]
  N --> O[PM Scheduler advances only included checkpoint rules]
```

## 2. Assignment batch creation

1. Caller must have permission to create PM assignments and scope to every selected asset.
2. Select a published Checklist Template Version; store exact version ID.
3. Select one or many active eligible assets.
4. Select a primary assignee: one technician/user OR one maintenance team. Validate user/team state and asset scope.
5. Select assignment effective date and first-due mode.
6. Configure Time Based intervals on each checkpoint. Provide bulk apply for convenience, then permit asset-specific overrides before activation.
7. Validate that every selected asset has at least one enabled assigned checkpoint rule and all required fields are complete.
8. Create one child PM Schedule per asset under the Assignment Batch.
9. Activation is all-or-visible-partial. Every child schedule must report its activation result. Do not hide a failed asset schedule behind a successful parent batch status.

## 3. Frequency and due evaluation

### 3.1 Active V1 trigger

Only `TIME_BASED` is allowed to activate. Intervals are positive integers and units are `DAY`, `WEEK`, `MONTH` or `YEAR`.

### 3.2 Due computation

- Use the schedule's resolved timezone.
- DAY/WEEK intervals use calendar arithmetic in local time; MONTH/YEAR intervals use calendar date arithmetic with a documented month-end policy.
- Do not calculate months/years as a fixed count of seconds.
- `next_due_at` is a server-calculated value. The UI can preview it but cannot be the source of truth.
- Recommended first due: effective date plus interval; immediate first due is an explicit option.
- Recommended recurrence: qualifying actual completion time plus interval (rolling completion-based cadence).

### 3.3 Due occurrence grouping

One PM Schedule corresponds to one asset. One occurrence is generated for that asset's due-processing cycle and contains the exact set of checkpoint rules that were due at the time the occurrence was created. If several checkpoint rules for the same asset are due in the same evaluation cycle, group them into the same occurrence/Work Order. Rules becoming due later form a later occurrence; do not mutate an already-generated Work Order to append new checkpoints silently.

The exact scheduler evaluation window and policy for due items arriving while an earlier PM Work Order is still open must be finalized in Phase 0/2. Recommended safe default: do not create duplicate open occurrences for the same schedule/checkpoint rule; surface the existing open occurrence and follow-up due items visibly for an authorized planner.

## 4. Work Order cardinality and multi-asset assignments

**V1 recommendation: one Core PM Work Order per asset occurrence.**

A batch targeting three machines expands as follows:

```text
Assignment Batch B-001
  ├── Asset A → PM Schedule A → Occurrence A1 → PM Work Order WO-A1
  ├── Asset B → PM Schedule B → Occurrence B1 → PM Work Order WO-B1
  └── Asset C → PM Schedule C → Occurrence C1 → PM Work Order WO-C1
```

The same team or technician can be the assignee on all three Work Orders. The batch UI groups them for planning and reporting, but each Work Order has one asset, one asset-specific checklist execution and its own lifecycle. This avoids falsely treating a multi-machine parent batch as a single execution record.

If the Core Work Order engine is confirmed to support multi-asset execution and per-asset sign-off, that may be considered in a future ADR; do not build it into V1.

## 5. Core Work Order generation contract

The PM Scheduler publishes a create command; it never writes Core Work Order tables.

Minimum command fields:

- `command_id` / idempotency key.
- `correlation_id` and schema version.
- `pm_schedule_id`, `assignment_batch_id`, `occurrence_id`.
- `asset_id`, resolved location/scope identifiers as approved by Core.
- `work_type = PM` (server-derived/validated).
- `source_type = PM_OCCURRENCE` and `source_id = occurrence_id`.
- pinned `checklist_template_version_id`.
- exact checkpoint membership/snapshot reference for the occurrence.
- assigned `user_id` OR `team_id`, priority and planned due date.
- schedule/assignment snapshot and traceability metadata.

Core must:

1. Authenticate the service identity / authorize the integration command.
2. Validate asset, assignee/team, permissions/policies and pinned Checklist version.
3. Validate source occurrence uniqueness/idempotency.
4. Create a standard PM Work Order using the existing Work Order workflow engine.
5. Associate the checklist execution snapshot with the Work Order.
6. Return/publish `WorkOrderCreated` with the exact Core WO ID and PM source IDs, or a typed failure event.

PM Scheduler then marks the occurrence `GENERATED` only after Core confirms. On duplicate command, Core returns the previously created Work Order rather than creating another.

## 6. Completion and recurrence reset

A Work Order being created, assigned, started or merely having responses submitted must not advance the PM baseline.

Recommended rule:

- If the configured workflow requires verification, advance on the approved `VERIFIED` event.
- If no verification step is configured, advance on `CLOSED`.
- Event must include actual qualifying completion timestamp and source Work Order ID.
- PM Scheduler consumes the event idempotently and advances only the checkpoint rules included in that occurrence.
- Rejected, cancelled, voided or reopened WOs do not advance recurrence unless an explicit business policy says otherwise.

Required/mandatory checkpoint response completion must be enforced before the Core workflow can reach the qualifying milestone. A failed/abnormal inspection result is not automatically a successful PM completion. Use Core Work Order workflow to route corrective action/defect handling according to the approved business process.

## 7. Pause, overdue and catch-up

- Pausing a batch/schedule stops new occurrence generation. Existing WOs remain in Core and continue their normal lifecycle.
- Resuming recalculates due state from persisted baselines; do not replay scheduler ticks.
- Recommended default: create at most one overdue occurrence for the current checkpoint service cycle and record skipped/missed intervals; do not generate a backlog burst.
- Do not cancel or modify existing Core Work Orders simply because a schedule is paused or archived.
- Archival retains historical schedule/occurrence/work-order links.

## 8. Events

Use the project's existing event naming and envelope standard. The following are logical event names, not approved wire schemas:

| Direction | Logical command/event | Owner | Purpose |
|---|---|---|---|
| PM → Core | `pm.work_order.create.requested.v1` | PM Scheduler | Request an idempotent PM Work Order |
| Core → PM | `work_order.pm_created.v1` | Core Work Orders | Confirm WO ID and PM source IDs |
| Core → PM | `work_order.pm_generation_rejected.v1` | Core Work Orders | Typed validation/creation failure |
| Core → PM | `work_order.pm_verified.v1` | Core Work Orders | Verified milestone for recurrence update |
| Core → PM | `work_order.pm_closed.v1` | Core Work Orders | Closed milestone when verification is not required |
| PM → Notification | PM due/overdue events | PM Scheduler | Ask Notification Service to notify eligible recipients |
| Core → Notification | normal WO lifecycle events | Core | Standard notifications through existing delivery path |

Every event/command must carry `event_id`, schema version, occurred timestamp, correlation ID, causation ID, organization scope and minimum necessary identifiers. Avoid PII in payloads when recipients can be resolved by IDs.

## 9. Retry and idempotency

- Persist occurrence before publishing generation request.
- Write the outbox event in the same PM transaction as `GENERATION_REQUESTED`.
- Use deterministic `idempotency_key = pm:{pm_schedule_id}:{occurrence_key}` or the platform-standard equivalent.
- Core has a unique idempotency boundary for PM source occurrence.
- Use durable queue, publisher confirms, bounded exponential retry and DLQ according to platform standards.
- Consumer inbox/idempotency ledger prevents duplicate completion-event processing.
- Add reconciliation job for `GENERATION_REQUESTED` occurrences whose confirmation timed out.
- Expose generation failure/retry diagnostics to authorized planners; manual retry must be permissioned and audited.

## 10. Workflow and test matrix

| Scenario | Expected behaviour |
|---|---|
| Same template assigned to three assets | Three child schedules; independent due state |
| Shared team assignment | Team copied to each child schedule/WO unless overridden |
| Shared technician assignment | User copied to each child schedule/WO unless overridden |
| Different interval per asset | Each child schedule calculates independently |
| Multiple checkpoints due for same asset in one run | One occurrence with exact due checkpoint set |
| Duplicate scheduler tick | No duplicate occurrence or Work Order |
| Core command retried | Existing WO returned; no duplicate WO |
| Core rejects invalid/archived asset | Occurrence remains failure/awaiting resolution, visible and retryable after correction |
| PM WO started but not verified/closed | No recurrence reset |
| PM WO verified/closed | Only occurrence checkpoint rules advance |
| WO rejected/cancelled/reopened | No automatic recurrence advance |
| Batch partially activates | Per-asset results visible; parent reports partial failure |
| Schedule paused | No new automatic occurrences; existing WOs remain active |
| Schedule resumed overdue | Apply approved catch-up policy without backlog burst |

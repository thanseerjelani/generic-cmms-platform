# Phased Implementation Plan for Antigravity

**Version:** 1.2  
**Status:** Proposed execution plan; start at Phase 0 only  
**Working mode:** Antigravity implements; ChatGPT reviews specifications, audits and reports before each bounded phase

## Delivery principles

- Keep phases small, testable and reviewable; do not implement the whole PM module in one broad prompt.
- Define the contracts and service boundaries before wiring dependent screens; implement each frontend workstream alongside its corresponding backend phase, not as a large afterthought.
- Do not begin coding until the Phase 0 audit confirms current repository state and migration safety.
- Each phase starts with a bounded plan and ends with implementation evidence, test output, migration status and a changed-file summary.
- No undocumented scope expansion. Usage Based/Condition Based and Inventory/WO parts integration are excluded from this V1 delivery.
- User/team responsibilities are permission-driven and scope-enforced; no frontend-only authorization.

## Phase 0 — Read-only architecture and repository reconciliation

**Goal:** Establish exactly what exists and reconcile this design with the current MaintOps branch/repo.

**Allowed:** Inspect files, models, routes, services, database metadata without writes, Alembic histories, tests, frontend routes/components, event schemas and current PM spec. Run read-only test discovery or static inspection if it cannot mutate state.

**Forbidden:** Code edits, migrations, seed execution, package installs, database writes, automatic formatting or cleanup.

**Audit checklist:**

1. Find actual `main-backend` and `pm-scheduler` entry points/modules.
2. Inventory all PM/Checklist schemas, models, routes, workers, jobs and tests; classify implemented vs partial vs specification-only.
3. Read current PM Schedules V1.1, Work Order workflow, identity/RBAC, messaging and roadmap references.
4. Check whether any PM/checklist tables or endpoints already exist and whether they support asset-level schedules, assignment-time checkpoint frequency and occurrence state.
5. Inspect Work Order asset cardinality, PM source metadata, workflow state graph and exact verified/closed event.
6. Inspect RabbitMQ topology, outbox/inbox, event envelope, DLQ/retry and service identities.
7. Inspect asset/team/user scope validation and role/permission dependencies.
8. Inspect Alembic heads and deployed migration constraints for each service; identify collisions and safe additive migration plan.
9. Report missing tests and test database conventions.
10. Propose the exact implementation file map and phase dependencies.

**Deliverable:** `PM_PHASE_0_READ_ONLY_AUDIT.md` with evidence paths/line references, conflict list, confirmed decisions, unresolved gates and recommended migration sequence. Wait for review/approval before Phase 1.

## Phase 1 — Core Checklist catalogue and template/version backend

**Goal:** Make grouped templates usable and safely versioned in Core.

Scope:
- Seed the nine exact group labels and 119 checkpoint library rows from `01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md`.
- Use stable codes/IDs; make seed idempotent and migration-backed.
- Implement template, draft version, group instance, checkpoint definition, validation and preview.
- Implement publish/retire lifecycle and immutable published versions.
- Preserve checkpoint text and source-page provenance only. Do not import source frequency notes.
- Checklist catalogue and templates must contain no frequency fields or defaults.
- Build the Checklist library and grouped template-builder UI alongside the backend contract once endpoint shapes are agreed.
- Use existing Core RBAC, audit, schemas, repository and API patterns.

Acceptance:
- Fresh DB migration/seed works repeatedly.
- All 9 groups/119 source entries reconcile exactly.
- Template versions remain immutable after publish.
- Permissions and organization/resource scope tests pass.
- No PM Scheduler tables or recurrence evaluator added in this phase.

## Phase 2 — PM Assignment Batch and asset-level schedules

**Goal:** Configure grouped checklist version for one or multiple assets.

Scope:
- Assignment Batch parent and asset membership.
- One child PM Schedule per asset.
- Primary assignee type USER or TEAM; validate through Core.
- Select published template version.
- Configure assigned checkpoint rules with Time Based intervals only.
- Bulk frequency apply plus per-asset/checkpoint overrides.
- Draft/activate/pause/archive lifecycle.
- Per-asset activation outcomes and diagnostics.

Acceptance:
- One asset and multiple assets work.
- Every target asset gets independent schedule and next due state.
- Different assets can use different frequencies for the same checkpoint.
- No frequency is present on the checklist catalogue or template definition.
- Unsupported Usage/Condition configurations are rejected server-side.
- Partial activation is visible and recoverable.

## Phase 3 — Durable Time Based evaluator and PM occurrences

**Goal:** Reliably identify due checkpoint rules and create asset-specific occurrences.

Scope:
- Deterministic day/week/month/year recurrence calculations.
- Timezone policy and month-end/leap-year semantics.
- First-due mode (interval-after-effective or due-immediately).
- Completion-based rolling recurrence.
- Occurrence and occurrence-checkpoint membership persistence.
- Due evaluator worker, row locking/concurrency, outbox/inbox/idempotency.
- Pause/resume and single-overdue catch-up policy as approved.
- Calendar/agenda query API.

Acceptance:
- Evaluator does not depend on a screen being open.
- Repeated/multiple workers cannot create duplicate occurrences.
- Only the checkpoint rules included in an occurrence are advanced after completion.
- Month-end, leap-year, timezone, delayed completion and pause/resume tests pass.

## Phase 4 — Core Work Order integration

**Goal:** Convert an occurrence into a standard Core PM Work Order without duplicating workflow.

Scope:
- Finalize and implement PM-to-Core command/event contract.
- Create one standard Work Order per asset occurrence.
- Set server-validated `work_type = PM`, source provenance and idempotency key.
- Pin checklist template version and occurrence checkpoint subset.
- Copy assignee/team, priority, due and schedule snapshots.
- Process created/rejected/verified/closed events idempotently.
- Add retries, DLQ/reconciliation and authorized manual retry diagnostics.

Acceptance:
- Duplicate command yields one WO.
- PM Scheduler never writes Core WO tables.
- Correct PM source traceability exists from batch → asset schedule → occurrence → WO.
- Recurrence advances only on approved completion milestone.

## Phase 5 — Checklist execution backend + Technician Web frontend (parallel delivery)

**Goal:** Deliver the full technician experience inside the existing Core Work Order frontend, in parallel with the execution backend. This is part of V1 and must not be deferred to a later release.

**Backend scope:**
- Attach a pinned grouped checklist execution snapshot to each PM Work Order.
- Support BOOLEAN, NUMERIC and TEXT responses according to the published template version.
- Enforce required checkpoint validation, remarks and supported evidence references.
- Preserve execution snapshot, actor, timestamps, version and source relationships.
- Route failed/abnormal observations through the approved corrective-action/WO workflow.
- Provide scoped APIs for assigned technician work lists and Work Order checklist execution, reusing existing Core Work Order endpoints where possible.

**Technician Web frontend scope (develop concurrently once API contracts are agreed):**
- Extend the current Technician/Work Order web experience; do not create a duplicate execution application.
- Deliver assigned-work list with PM identification, status, priority, asset and due date.
- Deliver Work Order detail with asset/location, assignment, PM batch/schedule/occurrence references, checklist name/version and relevant work instructions.
- Render grouped checkpoints with progress, instructions, required state, typed response controls, remarks and supported evidence.
- Provide validation, save/resume if supported by existing execution patterns, submit and blocked/abnormal paths.
- Responsive desktop/tablet/mobile layout and permission-aware navigation/actions.
- Technician must not edit the PM schedule or its checkpoint frequencies.

**Acceptance:**
- Technician can find assigned PM Work Orders and open the correct asset-specific checklist execution.
- Required checkpoint validation is enforced by backend and reflected clearly in UI.
- Execution is part of the standard Core Work Order lifecycle, not a duplicate PM lifecycle.
- A failed/abnormal checkpoint cannot silently count as a successful PM completion.
- UI works responsively and respects user/team/asset scope.
- Backend and frontend tests cover the happy path, partial progress, invalid response, access denied and submission retries.

## Phase 6 — Planner frontend, Submission History and end-to-end UX

**Goal:** Complete the PM management views and history around the now-integrated APIs and technician execution surface.

Scope:
- Complete the three PM sidebar sections: Checklist, Assignments (Calendar default), Submission History.
- Checklist library, builder, preview, publishing and version history.
- Assignment wizard and batch/asset schedule detail with assignment-time per-checkpoint frequency configuration.
- Calendar/agenda backed by PM Scheduler APIs.
- Submission History with filters and immutable grouped execution details.
- Deep links between assignment batch, asset, PM Work Order and execution.
- Validate complete manager/supervisor/technician user journeys with design consistency and accessible states.

Acceptance:
- Planner UI can create, publish, assign, schedule and review history without client-side recurrence calculation.
- Technician execution screens are already delivered under Phase 5 and are not postponed to a future phase.
- UI tests cover the complete manager-to-technician-to-history lifecycle.

## Phase 7 — Hardening, observability and rollout

**Goal:** Make the capability supportable in production.

Scope:
- End-to-end lifecycle tests; migration/fresh-install and upgrade tests.
- Permission matrix tests, tenant/location/team isolation tests.
- Queue retry/DLQ/reconciliation alerts.
- Scheduler health, lag, due-count and generation-failure metrics.
- Operational runbook for pause/resume, retry, failed generation and reconciliation.
- Data migration/seed idempotency review, backup/rollback and pilot plan.

Acceptance:
- No critical test failures; no unresolved migration-head conflicts.
- No duplicate PM WOs under retries/concurrency.
- Operators can diagnose stuck occurrences.
- Teammate review comments are recorded as approved changes or deferred items; do not silently overwrite the baseline.

## Mandatory end-of-phase report template

Antigravity must report:

1. Phase and scope completed.
2. Files created/modified/deleted.
3. Migrations and current Alembic heads per service.
4. API/event changes.
5. Tests run and exact pass/fail counts.
6. Static type/lint/build results where applicable.
7. Authorization/scope evidence.
8. Known gaps, deferred scope and risks.
9. Confirmation that excluded capabilities were not implemented.
10. Recommended next bounded phase and any user decisions needed.

## Prompt discipline for Antigravity

- Start each phase with a concise plan and exact file map.
- Do not infer missing business rules; list them as decisions.
- Do not modify existing migration history to make a conflict disappear.
- Reuse project conventions and shared utilities rather than creating parallel abstractions.
- Do not change unrelated modules or UI.
- Do not mark a feature complete based only on UI rendering; supply backend, DB, RBAC and test evidence.
- Run the relevant existing regression suites and explain any unavailable test dependency.
- Stop at the end of the authorized phase; do not advance automatically to the next phase.

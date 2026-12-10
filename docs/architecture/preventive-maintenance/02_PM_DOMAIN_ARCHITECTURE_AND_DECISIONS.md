# PM Domain Architecture and Design Decisions

**Version:** 1.1  
**Status:** Proposed baseline for MaintOps V1 implementation  
**Related:** `01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md`, `03_SERVICE_BOUNDARIES_AND_LOGICAL_DATA_MODEL.md`, `04_PM_TO_WORK_ORDER_AND_SCHEDULING_WORKFLOWS.md`

## 1. Goals

Deliver a CMF-inspired PM Checklist and PM Scheduling capability with:

- The same source-defined maintenance groups and checkpoints.
- Checkpoint-level frequency configuration, with Time Based as the only active frequency in the first release.
- Reusable checklist templates with safe versioning.
- Assignment to one or many machines/assets.
- Assignment to an individual technician or a maintenance team.
- Independent per-asset schedule baselines and due dates.
- Integration with the existing Core Work Order engine rather than a separate PM Work Order lifecycle.
- A more usable desktop frontend and secure backend enforcement.

## 2. Scope and non-goals

### In scope

Checklist group/checkpoint catalogue, template authoring, template versions, publication, assignment batches, per-asset PM schedules, checkpoint frequency rules, Time Based due evaluation, PM occurrences, PM Work Order generation requests, checklist execution through the Core execution capability, submission history, calendar/planner UI, audit and RBAC.

### Not in the first release

- Usage Based scheduling or runtime/hour meter evaluation.
- Condition Based/event-trigger scheduling.
- Multi-trigger OR/AND schedules.
- A separate PM-specific Work Order lifecycle or duplicated workflow engine.
- One Work Order spanning several assets.
- Direct writes from `pm-scheduler` to Core Work Order tables.
- Automatic Inventory reservation/consumption or Work Order material integration unless separately approved.
- Automatic conversion of source frequency notes to live schedules.

## 3. Domain terminology

| Term | Meaning |
|---|---|
| Standard Group Catalogue | System-maintained group labels, order and status, initially seeded from the uploaded source |
| Checkpoint Library | Reusable source checkpoint descriptions linked to a standard group, retaining source provenance |
| Checklist Template | Machine-independent reusable collection of selected groups and checkpoints |
| Template Version | Immutable published snapshot of group/checkpoint content and response schema |
| Assignment Batch | Parent request to deploy one template version to one or more assets with shared defaults |
| PM Schedule | One asset-specific recurring plan expanded from an Assignment Batch |
| Assigned Checkpoint Rule | Frequency and execution configuration for one checkpoint on one asset schedule |
| PM Occurrence | Immutable record that a defined set of checkpoint rules became due for one asset schedule |
| Checklist Execution | Work-specific runtime instance and checkpoint responses, owned by Core Checklist execution capability |
| PM Work Order | Standard Core Work Order created from a PM occurrence, one asset per Work Order in V1 |

## 4. Standard group and checkpoint catalogue

The uploaded categorized document verifies these 9 groups and 119 rows:

1. Cleaning & Housekeeping — 16 checkpoint rows
2. Lubrication & Greasing — 19
3. Oil, Coolant & Other Fluid Management — 16
4. Filtration & Strainers — 12
5. Mechanical Inspection, Wear & Replacement — 22
6. Alignment, Leveling, Geometry & Calibration — 8
7. Hydraulic & Pneumatic System Checks — 7
8. Electrical, Controls & Safety Devices — 12
9. Functional / General Condition Checks — 7

See the companion catalogue for every checkpoint, original frequency note and source page reference. These are source-derived library entries, not automatically active asset schedules.

### Catalogue behaviour

- Preserve the exact standard group labels and ordering.
- Give each standard group a stable code (e.g. `CLEANING_HOUSEKEEPING`) independent of its display label.
- Give each library checkpoint a stable identifier/code. Do not use its display text as a primary key.
- Keep source wording, source frequency note and source page references as provenance.
- Allow a template author to select a subset of groups and checkpoints.
- A group included in a template version contains the ordered selected checkpoints for that version.
- Do not enforce that every template contains all nine groups.
- Preserve duplicated-looking checkpoint rows in the source catalogue until an approved review decides whether they are duplicates or different maintenance contexts.

## 5. Checklist template model (Core / main-backend)

### 5.1 Recommended hierarchy

```text
Checklist Template
  └── Template Version (draft / published / retired snapshot)
       ├── Group Instance (ordered, references standard group)
       │    └── Checkpoint Definition (ordered, template-version-specific)
       └── Version metadata / compatibility
```

Use the system group catalogue as the source of standard group labels. A template version may include one or more groups. Each group instance can hold selected checkpoint definitions from the checkpoint library. Template checkpoint wording may be customized in a draft version, but the original library entry and source provenance must remain traceable.

### 5.2 Version lifecycle

- `DRAFT`: editable; no active assignment may pin a draft.
- `PUBLISHED`: immutable and assignable.
- `RETIRED`: not available for new assignments; retained for existing assignments and history.
- Publishing creates a version number and immutable content snapshot/hash.
- Editing a published template creates a new draft version; it must not mutate the published version.
- Existing Assignment Batches, PM Schedules, occurrences and completed executions remain pinned to their original template version.

### 5.3 Checkpoint response types

For CMF-core continuity, initial response types are:

- `BOOLEAN`: yes/no response.
- `NUMERIC`: numeric measurement stored with a defined value/unit contract where applicable.
- `TEXT`: text observation.

The source library does not define response types for each checkpoint. The template author or a later controlled classification task must select the response type; do not infer all types solely from checkpoint wording. Do not add dropdown, multi-select, signature or media response types to V1 unless separately approved.

Checkpoint fields should include stable ID/code, prompt, response type, required flag, display order, optional instruction/acceptance guidance and optional unit/expected value where appropriate. Define whether a BOOLEAN value means “completed/checked”, “condition acceptable”, or another meaning in the checkpoint's instruction; do not assume every Yes/No has identical pass/fail semantics.

## 6. Frequency model

### 6.1 Where frequency lives

Frequency does **not** live on the reusable template checkpoint. It belongs to the assigned checkpoint rule for a specific asset schedule:

`PM Schedule (asset) → Assigned Checkpoint Rule (checkpoint) → Time Based frequency`

This allows one reusable checkpoint to be weekly on Asset A and monthly on Asset B without editing the template.

### 6.2 V1 Time Based fields

- `frequency_type = TIME_BASED`.
- `interval_value`: positive integer.
- `interval_unit`: `DAY`, `WEEK`, `MONTH`, `YEAR`.
- `effective_from`: date/time when this rule becomes active.
- `first_due_at`: derived or explicitly selected initial due date (read-only after activation except through a permissioned baseline adjustment).
- `last_completed_at`: updated only from a qualifying completed PM Work Order event.
- `next_due_at`: server-calculated, not directly editable.
- `timezone`: resolve from the asset's site/location timezone, then organization timezone; persist the resolved timezone snapshot on schedule/rule for deterministic calculations.
- `is_required` / `is_enabled` as applicable.

Usage Based and Condition Based may be represented in a future-compatible domain enum only if it does not create misleading API paths or incomplete business logic. Prefer not to expose or persist unsupported active configurations in V1.

### 6.3 Initial and recurring due rules

Recommended default: `first_due_at = effective_from + interval`. Provide an explicit “Due immediately on activation” option for cases where the maintenance owner wants the first checklist to be due immediately. This choice must be visible in the assignment form and captured in the audit/snapshot.

After successful completion, use rolling completion-based recurrence: `next_due_at = qualifying_completion_at + interval`. Use calendar arithmetic for month/year intervals (not fixed seconds). A future policy may add fixed-calendar anchoring, but that is not the first release.

### 6.4 Completion advances only included rules

A generated occurrence records the exact assigned checkpoint rules included in that occurrence. When the linked Work Order reaches the qualifying completion milestone, advance only those included rules. Do not reset every checkpoint in the whole template or schedule, because frequencies differ per checkpoint.

### 6.5 Source frequency notes are not activation defaults

Source frequency notes may conflict or refer to different machine contexts. Keep them in the library for review, but require an authorized person to select an asset-specific interval before activating a PM Schedule. Do not convert operating-hour/condition notes into Time Based intervals.

## 7. Assignment and multi-asset model

### 7.1 Parent and child structure

```text
Assignment Batch (one selected published template version)
  ├── Shared assignment defaults (effective date, priority, assignee mode)
  ├── Asset Schedule A → Asset A → checkpoint rules → occurrences → PM WOs
  ├── Asset Schedule B → Asset B → checkpoint rules → occurrences → PM WOs
  └── Asset Schedule N → Asset N → checkpoint rules → occurrences → PM WOs
```

One asset = one child PM Schedule. A one-machine assignment is simply a batch with one child. The batch is a planning/management grouping, not the schedule clock and not the Work Order.

### 7.2 Assignee model

For V1, require one primary assignee mode at the batch level:

- `USER`: one active technician/user; or
- `TEAM`: one active maintenance team.

Support optional per-asset overrides before activation. For V1, do not silently assign both team and individual as co-equal owners. A later “team + responsible lead technician” model can be added deliberately if operations require it. Validate current membership, active state, asset scope and assignment permission at batch creation/activation and again when generating the WO.

### 7.3 Checkpoint frequency per asset

The assignment wizard applies frequency values to selected checkpoints and creates the assigned checkpoint rules for every target asset. Support a common-frequency bulk apply, then allow per-asset/per-checkpoint overrides before activation. After activation, changes must be audited and apply to future occurrences only; generated Work Orders and history remain unchanged.

### 7.4 Batch lifecycle

Recommended: `DRAFT`, `ACTIVE`, `PAUSED`, `ARCHIVED`. Child schedules retain their own lifecycle and generation diagnostics. A parent action must show partial success/failure if some child schedules cannot be activated. Do not pretend an all-asset operation succeeded when it partially failed.

## 8. Recommended decisions summary

| Topic | V1 recommendation | Reason |
|---|---|---|
| Standard groups | Use the 9 verified groups from the uploaded categorized document | No evidence for 11 in that file; preserve source |
| Checkpoint source data | Seed all 119 as a reusable library | Avoid retyping while allowing equipment-specific templates |
| Template scope | Machine-independent; asset scope begins at assignment | One definition can be reused safely |
| Frequency granularity | Per assigned checkpoint × asset schedule | Different checkpoints and assets have different intervals |
| Active frequency | Time Based only | Explicit V1 scope |
| First due | Interval after effective date by default; explicit immediate option | Clear, configurable first run |
| Recurrence baseline | Actual qualifying completion time | Avoid drift after late work |
| Multi-machine assignment | Parent batch + one schedule per asset | Independent due/history and failure isolation |
| Assignment | Primary technician OR team; optional asset override | Clear ownership |
| WO cardinality | One Core WO per asset occurrence | Compatible with asset-centric Core WOs |
| Checklist versions | Pin published version at batch activation | Reproducible execution/history |

## 9. Design questions to resolve in Phase 0/1

The following are implementation gates, not reasons to expand scope:

1. Confirm whether the current Core Work Order schema/API enforces one asset per WO. If yes, retain one WO per asset occurrence. If not, still use one per asset for V1 unless a deliberate product decision changes it.
2. Confirm the exact Core Work Order terminal event/milestone used to reset recurrence (recommended: `VERIFIED` when the workflow requires verification, otherwise `CLOSED`).
3. Confirm how incomplete/failed mandatory checkpoints affect the WO workflow. Recommended: required checkpoint responses must be completed before the configured verification/closure transition; a failed condition should create/route corrective action according to Work Order workflow, not silently count as successful PM completion.
4. Confirm whether the primary assignee is team or user only, as recommended; collect operational feedback before adding co-assignee semantics.
5. Confirm the organization/site timezone source.

Record any approved deviation in an ADR and update this pack before implementation of the affected phase.

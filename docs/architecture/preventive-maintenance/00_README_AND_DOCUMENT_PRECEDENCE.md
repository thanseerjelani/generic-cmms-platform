# MaintOps Preventive Maintenance — Architecture Reference Pack

**Pack version:** 1.2  
**Status:** Proposed architecture baseline for review and phased implementation  
**Prepared:** 8 December 2026  
**Primary services:** `main-backend`, `pm-scheduler`, `notification-service`  
**Messaging:** RabbitMQ with transactional outbox/inbox patterns

## Purpose

This folder is the implementation reference for the MaintOps Preventive Maintenance (PM) Checklist and PM Scheduling capability. It adapts the proven CMF MES Checklist/PM core ideas to the MaintOps platform, while improving versioning, authorization, scheduling reliability, multi-asset assignment, Work Order integration, history and user experience.

**This is a design pack, not an instruction to start coding without the Phase 0 repository audit.** Antigravity must use the pack together with the current MaintOps PRD, roadmap, PM Schedules V1.1, Work Order workflow specification, RBAC specification and the actual repository state.

## The group-count discrepancy — resolved against the uploaded source

The currently uploaded `Preventive_Maintenance_Checklists_Categorized.docx` contains **9 group headings and 119 checkpoint rows**. Sections 1 and 2 are document guidance, sections 3–11 are the nine groups, section 12 is a list of items requiring confirmation, and section 13 is the source note. The uploaded categorized document references a separate 46-page source file, which was not supplied in this upload. Therefore, the 9-group count is verified for the categorized document only; it is not a claim about the unseen 46-page source.

See `01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md`. Do not add, remove, rename, split or merge standard groups without confirming the actual source and recording an approved decision.

## Files in this pack

| File | Purpose |
|---|---|
| `00_README_AND_DOCUMENT_PRECEDENCE.md` | Entry point, source clarification, assumptions and document precedence |
| `01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md` | Exact nine groups and 119 source checkpoint rows |
| `02_PM_DOMAIN_ARCHITECTURE_AND_DECISIONS.md` | Domain model, template/version design, assignment batch and key decisions |
| `03_SERVICE_BOUNDARIES_AND_LOGICAL_DATA_MODEL.md` | What belongs in `main-backend`, `pm-scheduler` and supporting services |
| `04_PM_TO_WORK_ORDER_AND_SCHEDULING_WORKFLOWS.md` | Due calculation, occurrences, Work Order generation and lifecycle events |
| `05_FRONTEND_RBAC_API_AND_ACCEPTANCE.md` | Sidebar/UI, user roles, permission model, API outline and acceptance tests |
| `06_PHASED_IMPLEMENTATION_PLAN_FOR_ANTIGRAVITY.md` | Bounded phases, gates, deliverables and Antigravity working rules |
| `07_PHASE_0_READ_ONLY_AUDIT_PROMPT.md` | Read-only repository audit prompt for Antigravity |
| `08_TECHNICIAN_WEB_FRONTEND_DESIGN.md` | First-release Technician Web and grouped PM Work Order execution design |

## Recommended core architecture

- A Checklist Template is reusable and machine-independent.
- A Template Version contains ordered Groups and Checkpoints. Published versions are immutable.
- Standard Groups and the source checkpoint library are seeded from the catalogue; a template uses only the groups/checkpoints relevant to its maintenance purpose.
- The reusable checklist catalogue and template contain groups and checkpoint definitions only. No frequency is defined, inferred or stored at this level.
- Frequency is selected by the authorized planner at assignment time for each checkpoint on each asset schedule. The same checkpoint may have different frequencies on different assets.
- One parent Assignment Batch can target one or many assets. It expands into one independent PM Schedule per asset.
- The initial release supports **Time Based** frequency configuration at assignment time only. Usage Based and Condition Based are deferred. The source document’s frequency notes are reference-only and must not be imported as defaults or active configuration. The Technician Web execution experience is also in the first release and is developed alongside Phase 5 backend execution work.
- `pm-scheduler` owns PM schedules, checkpoint recurrence, occurrences and generation requests.
- `main-backend` owns Checklist templates/versions, Checklist execution/responses, authorization, audit integration and the authoritative Work Order lifecycle.
- One generated PM Work Order is created per asset occurrence. A batch groups the related schedules and Work Orders; it is not itself a multi-asset Work Order.
- Notification delivery remains in `notification-service`.

## Existing specifications that must be reconciled

The existing `Generic_CMMS_PM_Schedules_V1.1_Updated.md` describes broader schedule trigger capability. For this checklist delivery, reusable checklist definitions contain groups and checkpoints only; Time Based frequency is configured per selected checkpoint at assignment time. Usage Based and Condition Based are deferred for this release. Do not delete already-existing capabilities or migrations; Phase 0 must inspect the repository and propose a safe compatibility plan.

The existing PM Schedules V1.1 ownership boundary remains authoritative unless a deliberate architecture decision is approved: PM Scheduler calculates due work and requests Work Orders; Core Work Orders owns execution and lifecycle; Checklist owns checklist definitions and execution; Inventory owns stock; Notification Service delivers notifications.

## Non-negotiable safety rules

1. Phase 0 is read-only. No code edits, migrations, seeds, package installs or database mutations.
2. Do not copy CMF security weaknesses. Backend permission and resource-scope checks are mandatory.
3. No PM Scheduler direct writes into Core Work Order tables.
4. No schedule frequency defaults in the checklist builder. Assignment UI may collect Time Based frequency values, but the server remains authoritative for validation and recurrence.
5. No changes to an already-generated Work Order when a future schedule/template version changes.
6. Preserve immutable execution snapshots and source references.
7. Use migrations, idempotency keys, transactional outbox/inbox, audit records and tests.
8. Do not introduce Usage Based or Condition Based execution in this release.
9. Do not introduce unapproved Inventory or parts reservation/consumption integration as part of this checklist delivery.
10. Do not treat the 119 checkpoint library as a universal mandatory checklist for every asset.

## Start here

Read all files in this folder, then execute Phase 0 in `06_PHASED_IMPLEMENTATION_PLAN_FOR_ANTIGRAVITY.md`. Return the read-only findings for review before implementation.


---

# Read Me First — PM Architecture Document Precedence

## Authority and order

1. User-approved MaintOps requirements in the conversation and subsequent written decisions.
2. This PM architecture reference pack, once approved, for the new Checklist + PM implementation scope.
3. Existing MaintOps PRD, PM Schedules V1.1, Work Order workflow, RBAC, identity, messaging and roadmap specifications for capabilities outside the scope explicitly narrowed by this pack.
4. Actual repository implementation, as verified by the Phase 0 read-only audit. Existing code is evidence of current behaviour, not automatic approval of undocumented behaviour.
5. CMF MES documents as a reference for the core functional model, not as authority to copy its security flaws or current limitations.

## Scope supersession

The existing PM Schedules V1.1 specification describes calendar, meter/runtime, cycle and combined triggers. For the PM Checklist capability being delivered under this pack, **Time Based is the only active V1 checkpoint frequency**. Usage Based and Condition Based are deferred. Do not remove existing unrelated runtime/cycle support if the repo has already implemented it; Phase 0 must document compatibility and propose the narrowest safe approach.

## Catalogue count

The supplied categorized document verifies 9 groups and 119 checkpoint rows. The referenced original 46-page checklist document was not attached in the source set. If the owner later supplies that source and it confirms additional groups/checkpoints, reconcile through an approved catalogue update. Do not invent additional groups. Source frequency notes are intentionally excluded from the operational group/checkpoint catalogue.

## Change management

Every approved change after teammate review must update:
- the relevant architecture/decision document;
- the source group/checkpoint catalogue if its source data changes;
- API/event/data-model docs if contracts change;
- phase acceptance criteria and test cases;
- an ADR entry with owner, date, rationale and migration impact.

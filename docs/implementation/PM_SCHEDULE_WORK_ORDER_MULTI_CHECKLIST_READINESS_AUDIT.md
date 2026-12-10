# MaintOps — Schedule & Work Order Multi-Checklist Integration Readiness Audit

**Audit Type:** STRICTLY READ-ONLY SOURCE-CODE AUDIT & IMPLEMENTATION PLAN  
**Repository:** `D:\Thanseer\generic-cmms-platform`  
**Branch:** `feature/checklist-pm`  
**HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Alembic Head:** `0035` (`0035_checklist_activity_based_flat_model.py`)  
**PM Scheduler Alembic Head:** `0006` (`0006_pm_multi_checklist_sources_and_rule_provenance.py`)  

---

## 1. Executive Summary

The MaintOps Checklist and PM Assignment modules have been reworked to support **flat activity-based Checklists** (`Checklist → Published Version → Checkpoints`) and **multi-Checklist, multi-Asset Assignment Batches**. At the boundary between **Assignment** and **Schedule Activation**, `pm-scheduler` intentionally enforces the compatibility gate `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` because downstream **PM Occurrences**, **PM-to-Core Event Contracts**, and **Core Work Order Snapshots** still assume a single Checklist template/version per occurrence and Work Order.

This read-only audit establishes:
1. **Assignment-to-Schedule is already multi-Checklist ready** (`Verified in source code`, `Verified in existing database schema`): Migration `0006` added `pm.assignment_batch_checklist_sources` and per-rule source provenance columns on both `pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules`.
2. **Schedule Due Evaluation & Completion Advancement are already rule-granular** (`Verified in source code`): `PmEvaluationService.evaluate_schedule_locked` groups all due `ScheduleCheckpointRule` rows for one asset into a single `ScheduleOccurrence`, and `advance_rules_for_occurrence_completion` advances strictly the `schedule_checkpoint_rule_id`s present in `occurrence.checkpoint_rules`.
3. **Three downstream layers contain single-Checklist assumptions** (`Verified in source code`):
   - `pm.occurrence_checkpoint_rules` lacks per-checkpoint source Checklist columns, and `pm.schedule_occurrences` relies on scalar `checklist_template_*` header columns.
   - `PmWorkOrderCreateRequestedV1Payload` and `PmOccurrenceCheckpointSnapshotPayload` (strict `extra="forbid"`) carry a single header `checklist_template_id`/`checklist_template_version_id` and lack per-checkpoint source metadata.
   - Core `WorkOrderService.create_from_pm_command` validates only one `ChecklistTemplateVersion` (`payload.checklist_template_version_id`) and persists one scalar header in `core.work_order_checklists`.

---

## 2. Verified Git and Migration Baseline

| Item | Verified State | Evidence Label |
|---|---|---|
| Branch | `feature/checklist-pm` | `Verified in source code` |
| HEAD Commit | `1218cedfce6600fa5d888f91a7520b0fa4167a8e` | `Verified in source code` |
| Working Tree (`git status --short`) | `148` total entries (`54` tracked modified, `94` untracked) | `Verified in source code` |
| Core Migration Head | `0035` (`0035_checklist_activity_based_flat_model.py`) | `Verified in existing database schema` |
| PM Scheduler Migration Head | `0006` (`0006_pm_multi_checklist_sources_and_rule_provenance.py`) | `Verified in existing database schema` |
| Protected Databases | `generic_cmms` and `generic_cmms_v1` untouched; `cmms_test` designated test DB | `Verified in source code` |

---

## 3. Relevant Current Architecture

- **Core (`main-backend`, schema `core`):** Owns Checklist definitions/versions (`ChecklistTemplate`, `ChecklistTemplateVersion`, `ChecklistTemplateCheckpoint`), Assets, Users, Teams, Authoritative Work Orders (`WorkOrder`, `WorkOrderOrigin`, `WorkOrderAssignment`, `WorkOrderChecklist`, `WorkOrderStatusHistory`), and `core.inbox_events` / `core.outbox_events`.
- **PM Scheduler (`pm-scheduler`, schema `pm`):** Owns `AssignmentBatch`, `AssignmentBatchChecklistSource`, `AssignmentBatchAsset`, `AssignmentBatchCheckpointRule`, `PmSchedule`, `ScheduleCheckpointRule`, `ScheduleOccurrence`, `OccurrenceCheckpointRule`, `ScheduleSkippedCycle`, `pm.outbox_events`, and `pm.inbox_events`.
- **Service Boundary:** Zero cross-service database foreign keys; all cross-service reads use `POST /internal/pm/*` or `POST /internal/work-orders/pm-lookup` (`X-Internal-Service-Key`), and all async lifecycle orchestration uses RabbitMQ transactional outbox/inbox.

---

## 4. Current Assignment-to-Schedule Data Flow

`Verified in source code`:
1. `POST /internal/pm/validate-assignment` in `main-backend/app/modules/checklists/internal_pm_router.py` validates `checklist_template_version_ids` and returns `template_snapshots: list[PmTemplateVersionSnapshotOut]`.
2. `PmAssignmentService.create_assignment_batch` and `update_assignment_batch` in `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`:
   - Persist `pm.assignment_batch_checklist_sources` for all distinct published Checklist versions referenced by `checkpoint_rules`.
   - Store per-rule source provenance (`checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot`) on every `AssignmentBatchCheckpointRule` and propagate identical copies to every asset's `ScheduleCheckpointRule`.
   - Populate `pm.assignment_batches.checklist_template_*` and `pm.pm_schedules.checklist_template_*` with the first/primary source Checklist header for single-source compatibility.
3. **Compatibility Gate (`MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE`):**
   - `validate_assignment_batch` sets `multi_checklist_compatible = False`, `can_activate_all = False`, `can_partially_activate = False` when `len(_batch_source_version_ids(batch)) > 1`.
   - `activate_assignment_batch` raises `AssignmentActivationBlockedError` (`409 Conflict`) when `len(source_version_ids) > 1`, keeping multi-Checklist batches safely in `DRAFT` while allowing single-Checklist batches to activate normally.

---

## 5. Current Schedule-to-Occurrence Data Flow

`Verified in source code`:
- `PmEvaluationService.evaluate_schedule_locked` (`pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py`):
  - Acquires `FOR UPDATE SKIP LOCKED` at the `PmSchedule` level (`claim_due_schedules`).
  - Evaluates all active `ScheduleCheckpointRule`s where `next_due_at <= eval_utc` and not already in an open `OccurrenceCheckpointRule` (`uq_occ_cp_rules_single_open_per_rule`).
  - Creates **one** `ScheduleOccurrence` (`due_at = MIN(rule.next_due_at)`) per asset evaluation cycle and one `OccurrenceCheckpointRule` per due rule.
  - **Gap:** `OccurrenceCheckpointRule` copies `template_group_id`, `template_checkpoint_id`, `checkpoint_code_snapshot`, `group_name_snapshot`, `prompt_snapshot`, `response_type_snapshot`, `is_required_snapshot`, `instructions_snapshot`, `unit_snapshot`, `expected_value_snapshot`, `display_order`, `frequency_type`, `interval_value`, `interval_unit`, evidence policies, and `rule_due_at`, **but does NOT copy the 5 `checklist_template_*` source columns** added to `ScheduleCheckpointRule` in Migration `0006`.

---

## 6. Current Occurrence-to-Work Order Event Flow

`Verified in source code`:
1. `PmReconciliationService.dispatch_due_occurrences` (`pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py`) transitions `DUE` occurrences to `GENERATION_REQUESTED` and stages `pm.work_order.create.requested.v1` in `pm.outbox_events`.
2. `CoreWorkOrderCommandConsumer.process_raw_message` (`main-backend/app/workers/work_order_consumer.py`) validates `EventEnvelope` and `PmWorkOrderCreateRequestedV1Payload`, deduplicates via `core.inbox_events`, and invokes `WorkOrderService.create_from_pm_command`.
3. `WorkOrderService.create_from_pm_command` (`main-backend/app/modules/work_orders/service.py` lines 611–766):
   - Queries **one** `ChecklistTemplateVersion` matching `payload.checklist_template_version_id` and `payload.checklist_template_id`.
   - Validates all `payload.checkpoint_rules` against that single `version`.
   - Persists **one** `WorkOrder` (`work_type='PM'`, `source_type='PM_OCCURRENCE'`, `priority='MEDIUM'`), `WorkOrderOrigin`, `WorkOrderAssignment`, `WorkOrderChecklist`, and `WorkOrderStatusHistory`.
   - Emits `work_order.pm_created.v1` (or `work_order.pm_generation_rejected.v1` on permanent rejection).
4. Upon Work Order completion milestone (`VERIFIED` if `requires_verification=True`, else `CLOSED`), Core emits `work_order.pm_verified.v1` or `work_order.pm_closed.v1`; PM Scheduler calls `advance_rules_for_occurrence_completion` which advances **only** `occurrence.checkpoint_rules`.

---

## 7. Exact Single-Checklist Assumptions Found (Answers to Q1–Q3)

| Layer | File & Symbol | Single-Checklist Assumption | Evidence |
|---|---|---|---|
| **PM Occurrence Model** | `pm-scheduler/.../models/occurrence.py` `ScheduleOccurrence` (L137–141) | Non-null scalar `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot` | `Verified in source code` |
| **PM Occurrence Membership** | `pm-scheduler/.../models/occurrence.py` `OccurrenceCheckpointRule` (L294–315) | Missing per-rule `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot` | `Verified in source code` |
| **PM Occurrence Schemas** | `pm-scheduler/.../schemas/occurrence.py` `ScheduleOccurrenceSummaryOut`, `PmCalendarItemOut`, `OccurrenceCheckpointRuleOut` | Header has single `checklist_template_*`; `OccurrenceCheckpointRuleOut` & `CalendarCheckpointPreviewOut` lack per-checkpoint `checklist_template_*` fields | `Verified in source code` |
| **PM Event Contracts** | `pm-scheduler/.../schemas/events.py` & `main-backend/app/events/schemas.py` (`PmWorkOrderCreateRequestedV1Payload`, `PmOccurrenceCheckpointSnapshotPayload`) | Both have `extra="forbid"`; header carries only one `checklist_template_id`/`version_id`; per-checkpoint payload lacks source Checklist ID/version/code/name | `Verified in source code` |
| **Core Work Order Model** | `main-backend/.../work_orders/models/work_order.py` `WorkOrderChecklist` (L351–367) | Single-template FK columns (`checklist_template_id`, `checklist_template_version_id`) and scalar snapshots (`template_code_snapshot`, `template_name_snapshot`, `version_number_snapshot`) with `uq_wo_checklists_work_order_id` | `Verified in source code` |
| **Core Work Order Service** | `main-backend/.../work_orders/service.py` `create_from_pm_command` (L612–682, L743–753) | Loads single `ChecklistTemplateVersion`, checks all `template_checkpoint_id`s belong to that single version, builds `title` & `description` from one `version.template.name`, writes single header into `WorkOrderChecklist` | `Verified in source code` |
| **PM Reissue** | `pm-scheduler/.../services/reconciliation_service.py` `reissue_cancelled_occurrence` (L688–755) | Copies scalar header from `cancelled_occ` and lacks per-rule source Checklist copy on `OccurrenceCheckpointRule` | `Verified in source code` |

**Answer to Q3 (`checkpoint_rules_snapshot`):** Currently `checkpoint_rules_snapshot` is serialized from `PmOccurrenceCheckpointSnapshotPayload.model_dump(mode="json")`, which contains `template_group_id`, `template_checkpoint_id`, `checkpoint_code`, `group_name`, `prompt`, `response_type`, `is_required`, `instructions`, `unit`, `expected_value`, `display_order`, frequency, evidence policies, and `rule_due_at`. It does **not** yet contain `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code`, `checklist_template_name`, or `checklist_version_number` (`Verified in source code`).

---

## 8. Multi-Checklist Compatibility Gap Analysis (Answers to Q4–Q10)

- **Q4 & Q5 (Normalized Source Table vs Immutable JSON Snapshotting):**
  - `WorkOrderChecklist` (`1:1` with `WorkOrder`) should **remain 1:1** per Work Order (no separate Work Orders per Checklist).
  - Adding an immutable `checklist_sources_snapshot` JSONB array on `core.work_order_checklists` (and `pm.schedule_occurrences`) **plus** storing the 5 source Checklist fields on every entry inside `checkpoint_rules_snapshot` and `pm.occurrence_checkpoint_rules` preserves 100% immutability and zero join fragility for historical snapshots (`Inferred from architecture`).
  - Existing scalar columns (`checklist_template_id`, `checklist_template_version_id`, `template_code_snapshot`, `template_name_snapshot`, `version_number_snapshot`) should be retained (and populated with the primary/first Checklist source for single-source parity, plus `is_multi_checklist: bool` / `checklist_sources_snapshot` list) so existing queries, FKs, and historical single-Checklist records remain 100% intact without breaking migrations (`Inferred from architecture`).
- **Q8–Q10 (Safe Grouping & Execution):**
  - Yes: one `ScheduleOccurrence` can safely group due `ScheduleCheckpointRule`s across multiple source Checklists for one asset, and one `WorkOrder` (`WorkOrderChecklist`) can safely execute the combined checkpoint set when each checkpoint retains its exact `(checklist_template_id, checklist_template_version_id, template_checkpoint_id)` provenance (`Verified in source code` + `Inferred from architecture`).

---

## 9. Current Snapshot Structure vs Target Structure

### Current (`Phase 3/4`)
```text
WorkOrderChecklist (1:1 WorkOrder)
  ├── checklist_template_id (single FK)
  ├── checklist_template_version_id (single FK)
  └── checkpoint_rules_snapshot: [ { template_checkpoint_id, ... } ]  // no source version per cp
```

### Proposed Target (Additive, Backward-Compatible)
```text
WorkOrderChecklist (1:1 WorkOrder)
  ├── checklist_template_id / version_id (primary source header, backward compatible)
  ├── is_multi_checklist: bool
  ├── checklist_sources_snapshot: [
  │     { checklist_template_id, checklist_template_version_id, template_code, template_name, version_number, display_order }
  │   ]
  └── checkpoint_rules_snapshot: [
        { ..., checklist_template_id, checklist_template_version_id, checklist_template_code, checklist_template_name, checklist_version_number }
      ]
```
Equivalent additive columns on `pm.schedule_occurrences` (`is_multi_checklist`, `checklist_sources_snapshot`) and `pm.occurrence_checkpoint_rules` (`checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot`).

---

## 10. Recommended Event Contract Changes (Answers to Q7 & Q15)

`Verified in source code`: Both `PmWorkOrderCreateRequestedV1Payload` and `PmOccurrenceCheckpointSnapshotPayload` use `ConfigDict(frozen=True, extra="forbid")`.
- **Recommended Strategy (Backward-Compatible Additive Extension on `v1`, or coordinated `v1` update across both repos in the same deployment):**
  1. In `PmOccurrenceCheckpointSnapshotPayload`: add **optional-defaulted** fields (`checklist_template_id: UUID | None = None`, `checklist_template_version_id: UUID | None = None`, `checklist_template_code: str | None = None`, `checklist_template_name: str | None = None`, `checklist_version_number: int | None = None`) so legacy in-flight `v1` events deserialize cleanly while new events always populate all 5 fields!
  2. Add `PmChecklistSourceSnapshotPayload` (`checklist_template_id`, `checklist_template_version_id`, `checklist_template_code`, `checklist_template_name`, `checklist_version_number`, `display_order`) and add `checklist_sources: list[PmChecklistSourceSnapshotPayload] = Field(default_factory=list)` to `PmWorkOrderCreateRequestedV1Payload`.
  3. Core `create_from_pm_command` resolves all unique `(checklist_template_id, checklist_template_version_id)` pairs from `[payload.checklist_sources]` (falling back to `[payload.checklist_template_id, payload.checklist_template_version_id]` for legacy single-source events), validates every referenced `ChecklistTemplateVersion` is `PUBLISHED` & org-owned, and validates each checkpoint belongs to its declared `checklist_template_version_id`!

---

## 11. Database Migration Assessment (Answers to Q14)

- **PM Scheduler Migration `0007` (`down_revision = "0006"`):**
  - Add to `pm.occurrence_checkpoint_rules`: `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot` (nullable -> backfilled from `pm.schedule_occurrences` / `pm.schedule_checkpoint_rules` -> `NOT NULL`).
  - Add to `pm.schedule_occurrences`: `is_multi_checklist` (`Boolean`, default `FALSE`) and `checklist_sources_snapshot` (`JSONB`, default `'[]'::jsonb`), backfilled from existing scalar header columns.
- **Core Backend Migration `0036` (`down_revision = "0035"`):**
  - Add to `core.work_order_checklists`: `is_multi_checklist` (`Boolean`, default `FALSE`) and `checklist_sources_snapshot` (`JSONB`, default `'[]'::jsonb`), backfilled from existing scalar header columns.
- Zero existing migrations (`0001`–`0006` in PM, `0001`–`0035` in Core) are modified.

---

## 12. Backward Compatibility Requirements (Answer to Q6)

- Existing single-Checklist `ScheduleOccurrence`, `WorkOrder`, and `WorkOrderChecklist` rows remain 100% readable via backfilled `checklist_sources_snapshot` (`[single source]`) and unchanged scalar columns.
- Legacy `pm.work_order.create.requested.v1` messages without `checklist_sources` default `checklist_sources=[]` and fall back to `(payload.checklist_template_id, payload.checklist_template_version_id)`.
- `WorkOrderOrigin.pm_occurrence_id` uniqueness (`uq_wo_origins_pm_occurrence_id`) and `idempotency_key` remain completely unchanged (`Q12`).

---

## 13. Completion, Cancellation, Retry, Reissue and Skip Assessment (Answers to Q11 & Q13)

| Lifecycle Operation | Current Behavior | Required Multi-Checklist Adjustment | Evidence |
|---|---|---|---|
| **Completion (`VERIFIED` / `CLOSED`)** | `advance_rules_for_occurrence_completion` iterates strictly over `occurrence.checkpoint_rules` by `schedule_checkpoint_rule_id` | **No logic change needed** — already rule-ID scoped; never advances other rules or other assets | `Verified in source code` |
| **Cancellation** | `apply_work_order_cancelled` marks occurrence `CANCELLED`, retains `OccurrenceCheckpointRule` open holds (`is_open=True`) | **No logic change needed** | `Verified in source code` |
| **Retry (`GENERATION_FAILED`)** | `retry_occurrence_generation` rebuilds `pm.work_order.create.requested.v1` from `occ.checkpoint_rules` preserving `idempotency_key` | Automatically includes multi-source provenance once `_build_wo_create_command_payload` reads from `occ_rule` & `occ.checklist_sources_snapshot` | `Verified in source code` |
| **Reissue (`CANCELLED`)** | `reissue_cancelled_occurrence` copies `ScheduleOccurrence` & `OccurrenceCheckpointRule` rows with new `idempotency_key` | Must also copy `is_multi_checklist`, `checklist_sources_snapshot`, and the 5 per-rule `checklist_template_*` columns on `OccurrenceCheckpointRule` | `Verified in source code` |
| **Planner Skip (Option A)** | `skip_occurrence` closes `open_memberships` and advances each `sched_rule` on its own grid | **No logic change needed** — operates per `schedule_checkpoint_rule_id` | `Verified in source code` |

---

## 14. Security and Service Ownership Assessment

- `pm-scheduler` never reads/writes `core.*` tables directly; all Core validation runs inside `WorkOrderService.create_from_pm_command` (for async AMQP commands) and `POST /internal/pm/validate-assignment` (for sync HTTP calls).
- Organization isolation (`organization_id`), asset location scope, and assignee RBAC (`ORG_SCOPED` vs `ASSIGNED_ONLY`) remain enforced identically.

---

## 15. Existing Test Coverage and Regression Gaps

- **PM Scheduler Existing Tests:**
  - `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py`
  - `pm-scheduler/tests/api/test_pm_phase2_integration.py`
  - `pm-scheduler/tests/api/test_pm_assignment_rework_integration.py`
  - `pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py`
  - `pm-scheduler/tests/api/test_pm_phase4_messaging_and_reconciliation.py`
  - `pm-scheduler/tests/api/test_pm_phase4_skip_and_closeout.py`
- **Core Backend Existing Tests:**
  - `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py`
  - `main-backend/tests/api/test_work_orders_phase4.py`
- **Regression Gaps to Fill:** End-to-end multi-Checklist activation -> due evaluation grouping across 2+ Checklists -> `pm.work_order.create.requested.v1` -> Core single-WO creation with `checklist_sources_snapshot` -> `VERIFIED`/`CLOSED` completion advancing only included rules -> Reissue/Skip preserving multi-source provenance.

---

## 16. Recommended Staged Implementation Plan

- **Stage S1 — PM Occurrence Multi-Checklist Provenance (`pm-scheduler`):**
  - Migration `0007`, ORM & schema updates (`occurrence.py`, `schemas/occurrence.py`), `evaluation_service.py`, `occurrence_query_service.py` (calendar/detail/today serialization), `reconciliation_service.py` (`reissue_cancelled_occurrence`).
- **Stage S2 — Core Work Order Multi-Checklist Snapshot (`main-backend`):**
  - Migration `0036`, `work_orders/models/work_order.py`, `work_orders/schemas/work_order.py`, `work_orders/service.py` (`create_from_pm_command` validating all `checklist_sources` and per-checkpoint `checklist_template_version_id`).
- **Stage S3 — PM-to-Core Event Contract & Gate Removal (`pm-scheduler` + `main-backend`):**
  - Update `PmOccurrenceCheckpointSnapshotPayload` & `PmWorkOrderCreateRequestedV1Payload` in both services, update `_build_wo_create_command_payload`, and **remove the `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` activation block** in `assignment_service.py` (and remove the frontend `isMultiChecklist` button lock in `AssignCheckpointsModal.tsx` / `AssignmentBatchesDrawer.tsx` in the follow-up UI check!).
- **Stage S4 — Completion, Cancellation, Retry, Reissue & Skip Verification:**
  - Verify rule-level advancement, reissue copying, skip Option A, and duplicate delivery idempotency.
- **Stage S5 — Full Multi-Checklist & Multi-Asset End-to-End Verification:**
  - Multi-Checklist + multi-Asset batch activation -> evaluator -> RabbitMQ -> Core Work Orders -> completion recurrence advancement on `cmms_test`.

---

## 17. Exact Source Files Expected to Change

- **PM Scheduler (`pm-scheduler`):**
  - `migrations/versions/0007_pm_occurrence_multi_checklist_snapshots.py` (new)
  - `app/modules/preventive_maintenance/models/occurrence.py`
  - `app/modules/preventive_maintenance/schemas/occurrence.py`
  - `app/modules/preventive_maintenance/schemas/events.py`
  - `app/modules/preventive_maintenance/services/evaluation_service.py`
  - `app/modules/preventive_maintenance/services/reconciliation_service.py`
  - `app/modules/preventive_maintenance/services/occurrence_query_service.py`
  - `app/modules/preventive_maintenance/services/assignment_service.py` (lift `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` gate in S3)
- **Core Backend (`main-backend`):**
  - `migrations/versions/0036_wo_multi_checklist_sources_snapshot.py` (new)
  - `app/events/schemas.py`
  - `app/modules/work_orders/models/work_order.py`
  - `app/modules/work_orders/schemas/work_order.py`
  - `app/modules/work_orders/service.py`

---

## 18. Risks and Unresolved Architectural Questions

1. **Retired Source Checklist at Generation Time:** In Core `create_from_pm_command`, should a Work Order still be rejected if ANY of its multiple source Checklists was retired/archived between batch activation and occurrence generation? (Current single-source behavior rejects non-PUBLISHED versions; consistent multi-source behavior should validate every source version is `PUBLISHED` and active.)
2. **Work Order Title Formatting for Multi-Checklist:** Currently `title = f"PM: {asset.name} — {version.template.name}"[:200]`. For multi-Checklist occurrences (`len(sources) > 1`), recommend `f"PM: {asset.name} — {sources[0].template_name} (+{len(sources) - 1} more)"[:200]` (`Inferred from architecture`).

---

## 19. Final Readiness Recommendation

**READY FOR IMPLEMENTATION (Stages S1 → S5).**  
The existing Assignment Rework (`0006`), schedule-locked due evaluator, and rule-granular completion advancement provide a clean, safe foundation. Proceeding sequentially through S1 (`pm` occurrence provenance), S2 (`core` Work Order snapshot), S3 (event contract + lifting the compatibility gate), and S4–S5 (lifecycle & E2E verification on `cmms_test`) requires zero destructive schema changes and preserves 100% backward compatibility for single-Checklist occurrences and Work Orders.

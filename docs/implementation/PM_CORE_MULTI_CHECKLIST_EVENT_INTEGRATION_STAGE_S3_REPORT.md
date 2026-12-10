# MaintOps — Stage S3 Implementation Report
## PM-to-Core Multi-Checklist Event Contract, Work Order Generation and Assignment Activation

**Project:** MaintOps — Generic CMMS Platform  
**Branch:** `feature/checklist-pm`  
**Base Commit (`HEAD`):** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Scope:** `pm-scheduler` + `main-backend` event integration & Assignment activation gate unlock  
**PM Migration Head (`cmms_test`):** `0007 (head)` (no new PM migration required)  
**Core Migration Head (`cmms_test`):** `0036 (head)` (no new Core migration required)  
**Status:** Complete & Verified — Stopped before Stage S4 for Owner Review

---

## 1. Executive Summary

Stage S3 connects the Stage S1 PM Occurrence multi-Checklist provenance model with the Stage S2 Core Work Order multi-Checklist snapshot engine over RabbitMQ transactional outbox/inbox messaging, and safely lifts the `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` activation gate after full end-to-end verification on `cmms_test` and live RabbitMQ.

Key deliverables:
- Versioned V2 command contract `pm.work_order.create.requested.v2` defined identically in both `pm-scheduler` and `main-backend` using frozen Pydantic models (`extra="forbid"`) with strict provenance validation.
- `PmReconciliationService` updated to construct `PmWorkOrderCreateRequestedV2Payload` exclusively from immutable `ScheduleOccurrence.checklist_sources_snapshot` and `OccurrenceCheckpointRule` provenance (including only source Checklists represented by due checkpoints), across dispatch, retry, and reissue flows.
- `PmOutboxPublisherWorker` updated to route both `pm.work_order.create.requested.v2` and in-flight pending `pm.work_order.create.requested.v1` outbox records without mutating historical V1 payloads.
- `CoreWorkOrderCommandConsumer` and `WorkOrderService.create_from_pm_occurrence` updated to consume both `.v1` and `.v2` commands into the Stage S2 `validate_and_normalize_pm_checklist_bundle(...)` service, preserving one Work Order per asset occurrence, cross-version idempotency, and `work_order.pm_created.v1` / `work_order.pm_generation_rejected.v1` / lifecycle events.
- RabbitMQ topology in both services updated to bind `pm.work_order.create.requested.v2` alongside `pm.work_order.create.requested.v1` on the existing durable `core.work_order_commands` queue.
- Multi-Checklist activation gate lifted in `pm-scheduler` (`assignment_service.py`) and `web-frontend` (`AssignCheckpointsModal.tsx`) after live RabbitMQ E2E verification passed.

---

## 2. Verified Starting Git State

- **Branch:** `feature/checklist-pm`
- **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Working Tree:** 152 uncommitted entries preserved prior to Stage S3 (`git reset`, `git clean`, `git stash`, and commits were never executed).

---

## 3. Migration Heads

- **Core (`main-backend`, `POSTGRES_DB=cmms_test`):** `0036 (head)`
- **PM Scheduler (`pm-scheduler`, `POSTGRES_DB=cmms_test`):** `0007 (head)`
- **New Migrations in Stage S3:** None (S1 and S2 already provisioned all required columns).
- **Protected Databases:** `generic_cmms` and `generic_cmms_v1` were never written to.

---

## 4. V1 and V2 Event Contract Design

Defined identically in:
- `pm-scheduler/app/modules/preventive_maintenance/schemas/events.py`
- `main-backend/app/events/schemas.py`

### New V2 Models (Frozen, `extra="forbid"`)
1. `PmChecklistSourceSnapshotV2Payload`:
   - `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code`, `checklist_template_name`, `checklist_version_number`, `display_order`
2. `PmOccurrenceCheckpointSnapshotV2Payload`:
   - Preserves all V1 checkpoint fields (`occurrence_checkpoint_rule_id`, `schedule_checkpoint_rule_id`, `template_group_id`, `template_checkpoint_id`, `checkpoint_code`, `group_name`, `prompt`, `response_type`, `is_required`, `instructions`, `unit`, `expected_value`, `display_order`, `frequency_type`, `interval_value`, `interval_unit`, `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`, `rule_due_at`)
   - Adds per-checkpoint source provenance (`checklist_template_id`, `checklist_template_version_id`, `checklist_template_code`, `checklist_template_name`, `checklist_version_number`)
3. `PmWorkOrderCreateRequestedV2Payload`:
   - Preserves all V1 header/asset/assignee/timing fields, primary scalar Checklist summary fields, `is_multi_checklist: bool`, `checklist_sources: list[PmChecklistSourceSnapshotV2Payload]`, and `checkpoint_rules: list[PmOccurrenceCheckpointSnapshotV2Payload]`.
   - Enforces `@model_validator(mode="after")` invariants: no duplicate source version IDs, no duplicate `(checklist_template_version_id, template_checkpoint_id)` rules, every checkpoint's source matches a declared `checklist_sources` entry, every declared source has at least one due checkpoint, `is_multi_checklist == (len(checklist_sources) > 1)`, and primary scalar header fields match `checklist_sources[0]`.

### Unchanged Contracts
- `pm.work_order.create.requested.v1`
- `pm.occurrence.created.v1`
- `work_order.pm_created.v1`, `work_order.pm_generation_rejected.v1`, `work_order.pm_verified.v1`, `work_order.pm_closed.v1`, `work_order.pm_cancelled.v1`

---

## 5. PM V2 Payload Construction

**File:** `pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py`

- `WO_CREATE_COMMAND_EVENT_TYPE = "pm.work_order.create.requested.v2"` (`LEGACY_WO_CREATE_COMMAND_EVENT_TYPE = "pm.work_order.create.requested.v1"` preserved).
- `_build_wo_create_command_payload(...)` reads exclusively from `occ.checklist_sources_snapshot` and `occ.checkpoint_rules` (no mutable Checklist lookups, no assignment-batch source superset leakage):
  - Filters `checklist_sources` to **only** the `checklist_template_version_id`s represented by actual due checkpoint rules in the occurrence.
  - Preserves deterministic S1 ordering and re-indexes `display_order` sequentially (`1..N`).
  - Sets `is_multi_checklist = len(checklist_sources) > 1` and primary scalar fields from `checklist_sources[0]`.
- `_stage_wo_create_command_locked(...)` stages `event_type="pm.work_order.create.requested.v2"` with `event_version=2`, used uniformly by `dispatch_due_occurrences`, `retry_occurrence_generation`, and `reissue_cancelled_occurrence`.
- `PmOutboxPublisherWorker` (`pm-scheduler/app/workers/outbox_publisher.py`) routes `ROUTABLE_PM_OUTBOX_EVENT_TYPES = (WO_CREATE_COMMAND_EVENT_TYPE, LEGACY_WO_CREATE_COMMAND_EVENT_TYPE)` so pre-existing pending V1 outbox rows continue to be published unmodified.

---

## 6. Core V2 Consumer Implementation

**File:** `main-backend/app/workers/work_order_consumer.py`

- `SUPPORTED_EVENT_TYPES = ("pm.work_order.create.requested.v1", "pm.work_order.create.requested.v2")`.
- Validates `envelope.event_type in SUPPORTED_EVENT_TYPES` and `routing_key == envelope.event_type` (mismatches go to `DLQ`).
- Dispatches by `envelope.event_type` to validate either `PmWorkOrderCreateRequestedV1Payload` or `PmWorkOrderCreateRequestedV2Payload`, passing the typed payload to `WorkOrderService.create_from_pm_occurrence(...)`.
- Permanent `PmWorkOrderGenerationRejectedError` transitions `core.inbox_events` to `REJECTED`, stages `work_order.pm_generation_rejected.v1` in `core.outbox_events`, and ACKs cleanly.

---

## 7. Typed Normalization and Validation

**File:** `main-backend/app/modules/work_orders/service.py`

- Added `WorkOrderService._bundle_from_v2_pm_command(payload: PmWorkOrderCreateRequestedV2Payload) -> NormalizedPmChecklistInput`.
- Updated `create_from_pm_occurrence(...)` to accept `PmWorkOrderCreateRequestedV1Payload | PmWorkOrderCreateRequestedV2Payload` and normalize V2 payloads via `_bundle_from_v2_pm_command` into the Stage S2 `validate_and_normalize_pm_checklist_bundle(...)` pipeline.
- Persists exactly one `WorkOrder`, `WorkOrderOrigin`, `WorkOrderAssignment`, `WorkOrderChecklist` (with `is_multi_checklist`, `checklist_sources_snapshot`, and `checkpoint_rules_snapshot`), and `WorkOrderStatusHistory`.

---

## 8. RabbitMQ Topology / Routing Changes

Updated `CORE_WORK_ORDER_COMMAND_ROUTING_KEYS` in both:
- `main-backend/app/events/topology.py`
- `pm-scheduler/app/events/topology.py`

Added `"pm.work_order.create.requested.v2"` to the existing durable `core.work_order_commands` queue bindings on `cmms.events`, preserving `cmms.dlx` / `core.work_order_commands.dlq`, `pm.core_events`, and `notification.events`.

---

## 9. V1 Compatibility Strategy

- Core accepts both `pm.work_order.create.requested.v1` and `pm.work_order.create.requested.v2` on the same `core.work_order_commands` queue.
- PM Scheduler outbox publisher retains `pm.work_order.create.requested.v1` in `ROUTABLE_PM_OUTBOX_EVENT_TYPES` so existing pending V1 outbox rows are published without payload mutation.

---

## 10. Cross-Version Idempotency Behavior

- Core's `uq_work_order_origins_pm_occurrence_id`, `uq_work_order_origins_idempotency_key`, and `core.inbox_events` deduplication operate identically across V1 and V2.
- Verified in `test_work_orders_stage_s3_v2_consumer.py`:
  - Duplicate V2 `event_id` -> `ACK`, 1 Work Order.
  - New `event_id` + same `pm_occurrence_id` -> `ACK`, 1 Work Order.
  - V1 followed by V2 for same `pm_occurrence_id` -> `ACK`, 1 Work Order.
  - V2 followed by V1 for same `pm_occurrence_id` -> `ACK`, 1 Work Order.
  - Routing key / payload mismatches -> `DLQ`.

---

## 11. Assignment Activation Gate Removal

Removed after full V2 + live RabbitMQ E2E verification passed:
- `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`:
  - `_serialize_batch_summary`: `activation_compatibility_blocked=False`, `activation_compatibility_reason=None`.
  - `validate_assignment_batch`: removed `and not is_multi_checklist` from `can_activate_all` / `can_partially_activate`, returning `multi_checklist_compatible=True` and `compatibility_error=None`.
  - `activate_assignment_batch`: removed the `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` block while keeping all asset, assignee, checkpoint, frequency, evidence/compulsory, and partial-activation safeguards.

---

## 12. Minimal Frontend Gate Correction

**File:** `web-frontend/src/features/preventive-maintenance/components/dialogs/AssignCheckpointsModal.tsx`

- Removed the `isMultiChecklist` guard from `handleSubmit` and the `Assign` button, and removed the obsolete `Multi-Checklist selection active ... will save as Draft` warning banner.
- Preserved `AssignmentBatchesDrawer.tsx` without redesign (it dynamically reads backend `activation_compatibility_blocked` / `compatibility_error`).

---

## 13. Completion and Lifecycle Behavior

Verified in the live RabbitMQ E2E test:
- Closing a multi-Checklist PM Work Order (`requires_verification = False`) publishes `work_order.pm_created.v1` and `work_order.pm_closed.v1`.
- `PmCoreEventConsumer` marks the PM occurrence `COMPLETED`, links `work_order_id`, advances `last_completed_at` / `next_due_at` **only** for the checkpoint rules included in the occurrence (`CP-E1`, `CP-E2`), and leaves excluded future rules (`CP-E3`) and other assets (`Asset B`) untouched.

---

## 14. Real RabbitMQ E2E Test Results

- **Test:** `main-backend/tests/integration/test_pm_core_stage_s3_rabbitmq_e2e.py::test_stage_s3_live_rabbitmq_multi_checklist_e2e_cycle`
- **Environment:** Real RabbitMQ 4.4.1 (`local-rabbitmq-1` on `127.0.0.1:5672`) using disposable vhost `cmms_s3_e2e_test` (deleted in `finally`), real `cmms_test` PostgreSQL DB, real `PmOutboxPublisherWorker` + `PmRabbitMQPublisher`, real `CoreWorkOrderCommandConsumer`, real `RabbitMQPublisher`, and real `PmCoreEventConsumer`.
- **Result:** **1 passed in 5.05s** (and re-verified in full Core run below).

---

## 15. Other Test Commands and Exact Results

1. **PM Scheduler Suite** (run via `main-backend/.venv/Scripts/python.exe -m pytest` with `PYTHONPATH=pm-scheduler` due to `pytest 9.2.0` `NodeId._str_cache` `INTERNALERROR` in `pm-scheduler/.venv`):
   - Command: `python -m pytest tests\api\test_pm_assignment_rework_integration.py tests\api\test_pm_phase3_occurrences_and_calendar.py tests\api\test_pm_phase4_messaging_and_reconciliation.py tests\api\test_pm_stage_s1_occurrence_provenance.py tests\api\test_pm_stage_s3_v2_commands.py -q`
   - Result: **18 passed, 0 failed** (in 14.09s).
2. **Core Work Order + Live RabbitMQ E2E Suite:**
   - Command: `.venv\Scripts\pytest.exe tests\api\test_work_orders_stage_s3_v2_consumer.py tests\api\test_work_orders_stage_s2_multi_checklist.py tests\api\test_work_orders_phase4.py tests\integration\test_pm_core_stage_s3_rabbitmq_e2e.py -k "not test_core_migration_0034_roundtrip_and_metadata_parity" -q`
   - Result: **10 passed, 0 failed** (1 deselected: `test_core_migration_0034_roundtrip_and_metadata_parity`, superseded by `0036` roundtrip test).

---

## 16. Static Analysis

- **Core Ruff:** `All checks passed!`
- **Core Mypy:** `Success: no issues found in 20 source files`
- **PM Scheduler Ruff:** `All checks passed!`
- **PM Scheduler Mypy:** `Success: no issues found in 3 source files`
- **Frontend (`web-frontend`):**
  - `npm run lint`: **0 errors** (12 pre-existing warnings in unrelated files)
  - `npm run typecheck`: **0 errors**
  - `npm run build`: **0 errors** (`✓ built in 17.80s`)
- **Docker Compose:** `docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml config -q` exited 0.

---

## 17. Migration / Schema Parity

- `cmms_test` Core Alembic head: `0036 (head)`
- `cmms_test` PM Scheduler Alembic head: `0007 (head)`
- Metadata parity verified in S1 (`0007`) and S2 (`0036`); no schema changes in S3.

---

## 18. Deployment Compatibility and Rollout Order

1. Deploy **Core (`main-backend` + `wo-consumer`)** first with dual V1/V2 consumer and topology support (`pm.work_order.create.requested.v1` + `.v2`).
2. Verify Core continues consuming in-flight `.v1` messages cleanly.
3. Deploy **PM Scheduler (`pm-scheduler` + `outbox-publisher`)** producing `.v2` commands while retaining `.v1` in `ROUTABLE_PM_OUTBOX_EVENT_TYPES` for pending outbox rows.
4. Deploy **Frontend** with multi-Checklist activation unlocked (matching PM backend).
5. Retain `.v1` support in Core consumer until all pre-S3 `.v1` outbox/queue and retry records are drained.

---

## 19. Exact Files Created / Modified in Stage S3

### Modified
- `pm-scheduler/app/modules/preventive_maintenance/schemas/events.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`
- `pm-scheduler/app/workers/outbox_publisher.py`
- `pm-scheduler/app/events/topology.py`
- `pm-scheduler/tests/api/test_pm_phase4_messaging_and_reconciliation.py`
- `pm-scheduler/tests/api/test_pm_assignment_rework_integration.py`
- `main-backend/app/events/schemas.py`
- `main-backend/app/events/topology.py`
- `main-backend/app/modules/work_orders/service.py`
- `main-backend/app/workers/work_order_consumer.py`
- `web-frontend/src/features/preventive-maintenance/components/dialogs/AssignCheckpointsModal.tsx`

### Created
- `pm-scheduler/tests/api/test_pm_stage_s3_v2_commands.py`
- `main-backend/tests/api/test_work_orders_stage_s3_v2_consumer.py`
- `main-backend/tests/integration/test_pm_core_stage_s3_rabbitmq_e2e.py`
- `docs/implementation/PM_CORE_MULTI_CHECKLIST_EVENT_INTEGRATION_STAGE_S3_REPORT.md`

---

## 20. Known Limitations

- `pm-scheduler/.venv` has `pytest 9.2.0` which raises `AttributeError: 'NodeId' object has no attribute '_str_cache'` on collection; PM pytest suites were executed cleanly using `main-backend/.venv` (`pytest 8.4.2`) with `PYTHONPATH=pm-scheduler` without altering any dependency manifests.
- Running Docker Compose containers were not restarted or reconfigured during S3; live RabbitMQ verification used an isolated disposable vhost (`cmms_s3_e2e_test`).

---

## 21. Final Git Status and Diff Summary

- Branch: `feature/checklist-pm`, HEAD: `1218cedfce6600fa5d888f91a7520b0fa4167a8e`.
- No commits, resets, cleans, or stashes were executed.

---

## 22. Readiness for Stage S4

Stage S3 is complete and verified. **Stage S4** (Schedule and Work Order lifecycle corrections and broader regression verification) has **not** been started and awaits owner review and authorization.

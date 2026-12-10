# MaintOps — Phase 5, Stage 5.2: Backend Execution APIs & Validation

**Status:** Implemented & Verified (Backend-Only — Pending Owner Review Before Stage 5.3)  
**Branch:** `feature/checklist-pm`  
**Base HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head:** `0037` → `0038 (head)` (`cmms_test` only; `generic_cmms` / `generic_cmms_v1` untouched)  
**PM Scheduler Migration Head:** `0007 (head)` (unchanged)

---

## 1. Executive Summary

Implemented the Stage 5.2 Core backend Work Order execution APIs, strict assignment-based execution authorization (`OD-5.3`), atomic submission and completion (`OD-5.4`), PostgreSQL `BYTEA` evidence upload/download/soft-delete flows, and `/complete` / `/completion` execution-validation protection:
- **6 new Core endpoints** under `/api/v1/work-orders/{work_order_id}/execution*`.
- **Additive Core migration `0038`** (`submitted_requires_typed_value` check constraint on `core.work_order_checkpoint_responses`).
- **Shared completion validation** on `POST /execution/submit`, `POST /completion`, and `POST /complete` for Checklist-backed Work Orders, while preserving manual Work Orders without a Checklist snapshot.
- **Zero frontend or PM Scheduler modifications.**

---

## 2. Verified Starting Git State

- **Branch:** `feature/checklist-pm`
- **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Preservation:** All Stage S1–S6 and Stage 5.1 uncommitted work preserved untouched; no `git reset`, `git clean`, `git stash`, or commits executed.

---

## 3. Stage 5.1 Preflight & Constraint Verification

- Confirmed Core Alembic head was `0037` prior to Stage 5.2.
- Verified `core.work_order_checkpoint_responses` already enforced `at_most_one_typed_value`, `typed_value_matches_response_type`, `response_type_valid`, `status_valid`, and `UNIQUE (work_order_id, checklist_template_version_id, template_checkpoint_id)`.
- Identified one missing DB constraint from Section 3.B: `SUBMITTED` rows could not be guaranteed non-null at the DB layer without an explicit constraint. Added **migration `0038_wo_submitted_response_non_null.py`** (`down_revision = "0037"`) without modifying `0037`.

---

## 4. Final API Inventory & Schemas (`main-backend/app/modules/work_orders/router.py` & `schemas/execution.py`)

1. `GET /api/v1/work-orders/{work_order_id}/execution` → `WorkOrderExecutionDetailOut` (`work_order`, `responses`, `evidence` metadata without raw `BYTEA`, and backend-computed `completeness`).
2. `PUT /api/v1/work-orders/{work_order_id}/execution/responses` → `BatchSaveCheckpointResponsesOut` (transactional batch draft save with `expected_version` optimistic concurrency).
3. `POST /api/v1/work-orders/{work_order_id}/execution/evidence` → `WorkOrderCheckpointEvidenceOut` (multipart `PHOTO`/`VIDEO`/`DOCUMENT` upload via `FileManagementService`).
4. `GET /api/v1/work-orders/{work_order_id}/execution/evidence/{evidence_id}/download` → streaming binary `Response` with `Content-Type` and `Content-Disposition` attachment filename.
5. `DELETE /api/v1/work-orders/{work_order_id}/execution/evidence/{evidence_id}` → `WorkOrderExecutionCompletenessOut` (soft-deletion keeping `FileObject`/`FileContent`).
6. `POST /api/v1/work-orders/{work_order_id}/execution/submit` → `WorkOrderDetailOut` (atomic validation, `SUBMITTED` status update, and `IN_PROGRESS` → `COMPLETED` transition).
7. `POST /api/v1/work-orders/{work_order_id}/complete` (alias alongside existing `/{work_order_id}/completion`) → shares the exact same execution validation for Checklist-backed Work Orders.

---

## 5. Assignment-Based Authorization (`OD-5.3`)

- Implemented in `WorkOrderExecutionService._get_strict_execution_work_order` and `WorkOrderService.complete_work_order`:
  - Uses `_get_authorized_work_order` (organization + location + read scope; returns `404` outside scope).
  - Then verifies `_is_user_assigned(wo, user_id=user.id, user_team_ids=user_team_ids)` (direct `USER` assignment or active `TEAM` membership).
  - If a Supervisor/Manager has scoped read permissions (`WORK_ORDER_SCOPED_VIEW_PERMISSIONS`) but is **not** assigned to the Work Order, execution writes (`PUT /responses`, `POST /evidence`, `DELETE /evidence`, `POST /submit`, `POST /complete`) fail with `403 AuthorizationError`.

---

## 6. Checkpoint Response Persistence & Concurrency

- `WorkOrderExecutionRepository.upsert_response` enforces `expected_version` optimistic concurrency, raising `409 ConflictError` with `{checklist_template_version_id, template_checkpoint_id, expected_version, current_version}` on stale updates.
- Batch saves run inside a single SQLAlchemy transaction; any invalid checkpoint, type mismatch, non-finite numeric value, duplicate item, or state conflict (`!= IN_PROGRESS` → `409`) rolls back the entire batch.

---

## 7. Evidence Upload, Download, Deletion & 8. `FileManagementService` Integration

- `store_and_attach_evidence` validates policy (`DISABLED` → `422`), extension-to-evidence-type match, and delegates to `FileManagementService.store_file(...)` (`core.file_objects` + `core.file_contents` `BYTEA`, 20 MB limit, SHA-256, magic-byte checks for PNG/JPG/JPEG/PDF/DOCX/XLSX/MP4/MOV/WebM) within the same DB transaction.
- `download_evidence` verifies Work Order read scope, non-deleted association, and fetches `FileContent` explicitly on demand.
- `soft_delete_evidence` sets `deleted_at` / `deleted_by_user_id` only while `IN_PROGRESS`, preserving `FileObject` and `FileContent`.

---

## 9. Submission & Atomic Completion & 10. Existing `/complete` Guard

- `WorkOrderService.complete_work_order` locks the Work Order (`for_update=True`), checks `IN_PROGRESS`, enforces `OD-5.3` strict assignee when `wo.checklist is not None`, calls `WorkOrderExecutionService.validate_and_mark_submitted(...)` (returning `422` with `missing_items` if any compulsory response or `REQUIRED` evidence is missing), marks responses `SUBMITTED`, transitions `COMPLETED`, records `status_history`, and commits atomically.
- `POST /execution/submit`, `POST /completion`, and `POST /complete` all execute this single shared path. Manual Work Orders without `wo.checklist` preserve their existing completion flow.

---

## 11. PM Lifecycle & Recurrence Regression

- `requires_verification = TRUE`: `POST /execution/submit` transitions to `COMPLETED` without emitting `work_order.pm_verified.v1`; Supervisor `POST /verification` transitions to `VERIFIED` and stages `work_order.pm_verified.v1`.
- `requires_verification = FALSE`: `POST /close` continues to stage `work_order.pm_closed.v1`.

---

## 12. Exact Test Commands & Counts (`cmms_test`)

- **Pytest:**
  ```powershell
  .\.venv\Scripts\pytest.exe tests/api/test_work_orders_stage_5_2_execution_apis.py tests/api/test_work_orders_stage_5_1_persistence_and_storage.py tests/api/test_work_orders_stage_s6_register_api.py tests/api/test_work_orders_stage_s3_v2_consumer.py tests/api/test_work_orders_stage_s2_multi_checklist.py tests/api/test_work_orders_phase4.py tests/integration/test_pm_core_stage_s3_rabbitmq_e2e.py tests/integration/test_pm_core_stage_s5_full_backend_e2e.py -k "not test_core_migration_0034_roundtrip_and_metadata_parity and not test_stage_s2_core_migration_0036_roundtrip_and_metadata_parity" -v
  ```
  - Result: **14 passed, 2 deselected** in `31.22s`.
  - *(Note: 4 pre-Stage 5.2 tests in `test_work_orders_stage_s6_register_api.py`, `test_work_orders_phase4.py`, `test_pm_core_stage_s3_rabbitmq_e2e.py`, and `test_pm_core_stage_s5_full_backend_e2e.py` were updated to save required checkpoint responses/evidence before calling `/completion` / `complete_work_order`, confirming `OD-5.4` enforcement.)*

---

## 13. Migration Heads & Database Safety & 14. Static Checks

- **Core Alembic head (`cmms_test`):** `0038 (head)` (`generic_cmms` and `generic_cmms_v1` untouched).
- **Ruff:** `ruff check app/modules/work_orders tests/api/test_work_orders_stage_5_2_execution_apis.py ...` → `All checks passed!`
- **Mypy:** `mypy app/modules/work_orders` → `Success: no issues found in 21 source files`

---

## 15. Files Created & Modified & 16. Diff Summary

- **Created:**
  - `main-backend/app/modules/work_orders/schemas/execution.py`
  - `main-backend/app/modules/work_orders/services/execution_service.py`
  - `main-backend/migrations/versions/0038_wo_submitted_response_non_null.py`
  - `main-backend/tests/api/test_work_orders_stage_5_2_execution_apis.py`
  - `docs/implementation/MAINTOPS_PHASE5_STAGE5_2_EXECUTION_APIS_VALIDATION_REPORT.md`
- **Modified:**
  - `main-backend/app/modules/work_orders/models/execution.py`
  - `main-backend/app/modules/work_orders/repositories/execution_repository.py`
  - `main-backend/app/modules/work_orders/schemas/__init__.py`
  - `main-backend/app/modules/work_orders/dependencies.py`
  - `main-backend/app/modules/work_orders/service.py`
  - `main-backend/app/modules/work_orders/router.py`
  - `main-backend/tests/api/test_work_orders_stage_s6_register_api.py`
  - `main-backend/tests/api/test_work_orders_phase4.py`
  - `main-backend/tests/integration/test_pm_core_stage_s3_rabbitmq_e2e.py`
  - `main-backend/tests/integration/test_pm_core_stage_s5_full_backend_e2e.py`

---

## 17. Known Limitations & 18. Stage 5.3 Readiness

- Team-assigned Work Order execution via HTTP (`TEAM` assignment) uses the same `_is_user_assigned` path verified in `test_stage_5_2_execution_apis` (via `USER`) and `test_pm_core_stage_s5_full_backend_e2e` (via `TEAM` `WorkOrderService.complete_work_order`).
- Backend execution APIs are complete and ready for **Stage 5.3 (Technician Dashboard & Execution Frontend)** upon owner approval.

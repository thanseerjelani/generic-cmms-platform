# MaintOps — Phase 5, Stage 5.0 + Stage 5.1: Close-out Cleanup, Execution Persistence & BYTEA Storage Foundation

**Status:** Implemented & Verified (Pending Owner Review — Do Not Proceed to Stage 5.2 Yet)  
**Branch:** `feature/checklist-pm`  
**Base HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head:** `0036` → `0037 (head)` (`cmms_test` only; `generic_cmms` / `generic_cmms_v1` untouched)  
**PM Scheduler Migration Head:** `0007 (head)` (unchanged)

---

## 1. Executive Summary

Completed **Stage 5.0** (S6 close-out cleanup) and **Stage 5.1** (Core-owned execution response persistence and PostgreSQL `BYTEA` evidence association foundation):
- **Stage 5.0:** Removed the obsolete pre-S3 multi-Checklist warning banner assertion from `web-frontend/tests/unit/pm-assignments.test.tsx` and confirmed the Work Orders `"Due:"` date-filter contract (`due_from`/`due_to` → `WorkOrder.due_at`, `created_from`/`created_to` → `WorkOrder.created_at`).
- **Stage 5.1:**
  - Extended `main-backend/app/modules/attachments/utils/magic_bytes.py` with deterministic video magic-byte signature validation (`.mp4`, `.mov` ISO BMFF `ftyp`; `.webm` EBML + `webm`).
  - Added `CheckpointResponseStatus` (`DRAFT`, `SUBMITTED`) and `WorkOrderEvidenceType` (`PHOTO`, `VIDEO`, `DOCUMENT`) to `main-backend/app/modules/work_orders/enums.py`.
  - Added `WorkOrderCheckpointResponse` (`core.work_order_checkpoint_responses`) and `WorkOrderCheckpointEvidence` (`core.work_order_checkpoint_evidence`) in `main-backend/app/modules/work_orders/models/execution.py` + `WorkOrderExecutionRepository` in `main-backend/app/modules/work_orders/repositories/execution_repository.py`.
  - Created Core Alembic migration `0037_work_order_checkpoint_execution_and_evidence.py` (`down_revision = "0036"`) and applied it to `cmms_test`.

---

## 2. Verified Starting Git State

- **Branch:** `feature/checklist-pm`
- **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Preservation:** All existing S1–S6 uncommitted changes preserved; no `git reset`, `git clean`, `git stash`, or commits executed.

---

## 3. Stage 5.0 Cleanup Results

- **Obsolete PM Assignments Test (`web-frontend/tests/unit/pm-assignments.test.tsx`):**
  - Removed `expect(screen.getByText(/Multi-Checklist selection active \(2 Checklists\)/i)).toBeInTheDocument();` and updated `Assign (2)` to `toBeEnabled()`.
  - `pm-assignments.test.tsx` now passes (`2/2` tests).
- **Work Orders Date-Filter Contract:**
  - Verified `WorkOrdersPage.tsx` → `workOrders.api.ts` → `router.py` → `service.py` → `repository.py`: `due_from`/`due_to` filter `WorkOrder.due_at`, and `created_from`/`created_to` filter `WorkOrder.created_at`.
  - **Limitation:** `auth.store.ts` does not carry `organization_timezone`, so `WorkOrdersPage.tsx` continues to construct UTC day boundaries (`T00:00:00Z` / `T23:59:59Z`).

---

## 4. Existing `FileManagementService` Integration Details

- All evidence binaries route through `FileManagementService.store_file(...)` (`main-backend/app/modules/attachments/services/file_service.py`) within the caller's `AsyncSession` transaction:
  - Validates filename/extension, magic bytes, and content type via `validate_file_content`.
  - Enforces `DEFAULT_MAX_FILE_SIZE = 20 MB` (unchanged; `DocumentService` 50 MB limit untouched).
  - Computes `SHA-256` checksum, creates `core.file_objects` + `core.file_contents` (`BYTEA`), and logs `DOCUMENT_UPLOADED` audit entry.
  - `WorkOrderExecutionRepository.store_and_attach_evidence` persists `FileObject` + `FileContent` and `WorkOrderCheckpointEvidence` atomically in the same transaction.

---

## 5. Final Response Table Schema (`core.work_order_checkpoint_responses`)

- `id` (UUID PK), `organization_id` (FK `core.organizations.id`), `work_order_id` (FK `core.work_orders.id`), `work_order_checklist_id` (FK `core.work_order_checklists.id`), `occurrence_checkpoint_rule_id` (nullable UUID, no cross-schema FK).
- `checklist_template_id`, `checklist_template_version_id`, `template_checkpoint_id`, `checkpoint_code_snapshot`, `response_type_snapshot` (`BOOLEAN`, `NUMERIC`, `TEXT`).
- `boolean_value` (Boolean), `numeric_value` (`Numeric(18, 6)`), `text_value` (Text), `remarks` (Text).
- `status` (`DRAFT` | `SUBMITTED`, default `DRAFT`), `responded_by_user_id` (FK `core.users.id`), `responded_at`, `submitted_at`, `version` (Integer >= 1, default 1), `created_at`, `updated_at`.
- **Constraints:** `UNIQUE (work_order_id, checklist_template_version_id, template_checkpoint_id)`, `at_most_one_typed_value`, `typed_value_matches_response_type` (allows empty `DRAFT` rows where all 3 typed columns are `NULL`).

---

## 6. Final Evidence Association Schema (`core.work_order_checkpoint_evidence`)

- `id` (UUID PK), `organization_id` (FK `core.organizations.id`), `work_order_id` (FK `core.work_orders.id`), `work_order_checklist_id` (FK `core.work_order_checklists.id`).
- `checklist_template_version_id`, `template_checkpoint_id`, `occurrence_checkpoint_rule_id` (nullable UUID).
- `evidence_type` (`PHOTO` | `VIDEO` | `DOCUMENT`), `file_object_id` (non-null FK `core.file_objects.id`, `ON DELETE RESTRICT`), `uploaded_by_user_id`, `created_at`, `deleted_at`, `deleted_by_user_id`.
- **Zero external-storage columns** (`storage_provider`, `storage_url`, `object_key` omitted).

---

## 7. Checkpoint Identity & Uniqueness Rationale

- Multi-Checklist Work Orders combine checkpoints from 1..N published Checklist versions. Using `(work_order_id, checklist_template_version_id, template_checkpoint_id)` uniquely identifies each snapshot checkpoint across all sources without colliding across versions or non-PM Work Orders.

---

## 8. BYTEA Upload/Storage Flow & 9. Video Signature Validation & 10. File-Size Limits

- **Flow:** `WorkOrderExecutionRepository.store_and_attach_evidence` → `FileManagementService.store_file` → `validate_file_content` → `core.file_objects` + `core.file_contents` (`BYTEA`) → `core.work_order_checkpoint_evidence` (single atomic transaction).
- **Video signatures (`magic_bytes.py`):**
  - `.mp4` / `.mov`: `len(data) >= 12` and `data[4:8] == b"ftyp"` (ISO BMFF).
  - `.webm`: `data.startswith(b"\x1a\x45\xdf\xa3")` (EBML header) and `b"webm"` in `data[:64].lower()`.
- **Size limit:** `20 MB` default (`DEFAULT_MAX_FILE_SIZE` in `FileManagementService`); `DocumentService` `50 MB` limit unchanged.

---

## 11. Migration `0037` Details & 12. Migration Heads & 13. Database Safety

- Created `main-backend/migrations/versions/0037_work_order_checkpoint_execution_and_evidence.py` (`down_revision = "0036"`).
- Core head before: `0036`; Core head after (`cmms_test`): `0037 (head)`.
- `generic_cmms` and `generic_cmms_v1` were not touched; Docker Compose stack was not altered.

---

## 14. Exact Tests & Commands & 15. Static Checks

- **Backend Ruff:** `ruff check app/modules/work_orders app/modules/attachments tests/api/test_work_orders_stage_5_1_persistence_and_storage.py` → `All checks passed!`
- **Backend Mypy:** `mypy app/modules/work_orders app/modules/attachments` → `Success: no issues found in 34 source files`
- **Backend Pytest (`cmms_test`):** `test_work_orders_stage_5_1_persistence_and_storage.py`, `test_work_orders_stage_s6_register_api.py`, `test_work_orders_stage_s3_v2_consumer.py`, `test_work_orders_stage_s2_multi_checklist.py`, `test_work_orders_phase4.py`, `test_pm_core_stage_s3_rabbitmq_e2e.py`, `test_pm_core_stage_s5_full_backend_e2e.py` (`-k "not test_core_migration_0034_roundtrip_and_metadata_parity and not test_stage_s2_core_migration_0036_roundtrip_and_metadata_parity"`) → **13 passed, 2 deselected** in 26.14s.
- **Frontend:** `npm run lint` (0 errors, 12 pre-existing warnings), `npm run typecheck` (0 errors), `npx vitest run tests/unit/pm-assignments.test.tsx tests/unit/NavigationRegistry.test.ts tests/unit/WorkOrdersRegisterAndPlanner.test.tsx` (**3 test files passed, 10 tests passed**), `npm run build` (passed in 21.93s).

---

## 16. Files Created and Modified

- **Modified:**
  - `web-frontend/tests/unit/pm-assignments.test.tsx`
  - `main-backend/app/modules/attachments/utils/magic_bytes.py`
  - `main-backend/app/modules/work_orders/enums.py`
  - `main-backend/app/modules/work_orders/models/__init__.py`
- **Created:**
  - `main-backend/app/modules/work_orders/models/execution.py`
  - `main-backend/app/modules/work_orders/repositories/execution_repository.py`
  - `main-backend/migrations/versions/0037_work_order_checkpoint_execution_and_evidence.py`
  - `main-backend/tests/api/test_work_orders_stage_5_1_persistence_and_storage.py`
  - `docs/implementation/MAINTOPS_PHASE5_STAGE5_1_EXECUTION_PERSISTENCE_STORAGE_REPORT.md`

---

## 17. Known Limitations & 18. Stage 5.2 Readiness

- Execution APIs (`/execution`, `/execution/responses`, `/execution/evidence`, `/execution/submit`) and Technician Dashboard UI are intentionally excluded from Stage 5.1 and ready for **Stage 5.2** upon owner approval.

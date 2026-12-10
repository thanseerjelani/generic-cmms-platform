# MaintOps — Phase 5, Stage 5.4: Submission History & Execution Hardening Report

**Project:** MaintOps — Generic CMMS Platform  
**Phase / Stage:** Phase 5, Stage 5.4 — Submission History & Execution Hardening  
**Branch:** `feature/checklist-pm`  
**Base Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head:** `0038` (zero new migrations added in Stage 5.4)  
**PM Scheduler Migration Head:** `0007` (unchanged)  
**Storage Architecture:** PostgreSQL `BYTEA` (`core.file_objects` + `core.file_contents` via `FileManagementService`)

---

## 1. Executive Summary

Stage 5.4 delivers the dedicated read-only **Submission History** capability (`GET /api/v1/work-orders/submissions` and `/work-orders/submissions` UI), hardens Work Order assignment filtering with a server-side `assignee_type` filter, and verifies end-to-end execution, authorization, BYTEA evidence, and UI rendering via automated backend and frontend test suites.

The isolated `cmms_test` live browser walkthrough was prepared (`127.0.0.1:18000` backend + `127.0.0.1:3002` Vite dev proxy + seeded Direct Multi-Checklist WO `WO-000040`, Team WO `WO-000041`, and Unassigned WO `WO-000042`), but Chrome DevTools remote debugging (`chrome://inspect/#remote-debugging` / `DevToolsActivePort`) was not active on the host machine, so live browser execution was not completed and the temporary isolated servers/config were cleaned up.

---

## 2. Submission Data Model Audit

Existing Core persistence (`work_orders`, `work_order_checklists`, `work_order_checkpoint_responses`, `work_order_checkpoint_evidence`, `work_order_status_history`, `work_order_assignments`, `work_order_origins`) already persists:
- Completion/submission timestamp (`work_orders.completed_at` and `work_order_status_history` `COMPLETED` transition).
- Submitting actor (`work_order_status_history.actor_user_id` and `work_order_checkpoint_responses.responded_by_user_id`).
- Immutable multi-checklist snapshots (`work_order_checklists.checklist_sources_snapshot`, `checkpoint_rules_snapshot`).
- Active BYTEA evidence associations (`work_order_checkpoint_evidence` with `deleted_at IS NULL`).

No new submission table or Alembic migration (`0039`) was required.

---

## 3. Core Backend Changes

### 3.1 Dedicated Submission History Read API
- **Schemas (`main-backend/app/modules/work_orders/schemas/execution.py` & `__init__.py`):**
  - Added `WorkOrderSubmissionSummaryOut` (`work_order_id`, `work_order_number`, `title`, `asset_id`, `asset_code`, `asset_name`, `submitted_by_user_id`, `submitted_by_name`, `assignee_type`, `assignee_user_id`, `assignee_team_id`, `assignee_name`, `submitted_at`, `status`, `source_type`, `checklist_count`, `checkpoint_count`, `required_checkpoints`, `required_answered`, `evidence_count`).
  - Added `PaginatedWorkOrderSubmissionResponse`.
- **Service (`main-backend/app/modules/work_orders/services/execution_service.py`):**
  - Added `WorkOrderExecutionService.list_submission_history(...)` joining `WorkOrder` with `WorkOrderChecklist`, filtering `completed_at IS NOT NULL` and `status IN ('COMPLETED', 'VERIFIED', 'CLOSED')`.
  - Enforces organization isolation, `scoped_location_ids`, and Technician direct + active-team assignment scope via `WorkOrderService._resolve_user_scope`.
  - Supports server-side filters: `search`, `asset_id`, `submitted_by_user_id`, `assignee_team_id`, `assignee_type`, `status`, `checklist_template_id` (JSONB containment on `checklist_sources_snapshot` + primary `checklist_template_id`), `submitted_from`, `submitted_to`, `page`, `page_size`.
- **Router (`main-backend/app/modules/work_orders/router.py`):**
  - Registered `GET /api/v1/work-orders/submissions` before `GET /api/v1/work-orders/{work_order_id}`, gated by `require_permission(WORK_ORDERS_READ)`.

### 3.2 Hardening Fix — Server-Side `assignee_type` Filter
- **Repository (`main-backend/app/modules/work_orders/repository.py`):** Added `assignee_type: str | None = None` filter to `list_work_orders` using an active `WorkOrderAssignment` subquery.
- **Service (`main-backend/app/modules/work_orders/service.py`) & Router (`main-backend/app/modules/work_orders/router.py`):** Exposed `assignee_type: WorkOrderAssigneeType | None` on `GET /api/v1/work-orders`.

---

## 4. Frontend Changes

- **Types, API & Hooks:**
  - `web-frontend/src/features/work-orders/types/execution.types.ts`: Added `WorkOrderSubmissionSummary`, `WorkOrderSubmissionListParams`, `PaginatedWorkOrderSubmissionResponse`.
  - `web-frontend/src/features/work-orders/types/workOrder.types.ts`: Added `assignee_type?: 'USER' | 'TEAM'` to `WorkOrderListParams`.
  - `web-frontend/src/features/work-orders/api/workOrders.api.ts`: Added `listSubmissions` and `assignee_type` query parameter on `list`.
  - `web-frontend/src/features/work-orders/api/workOrders.keys.ts`: Added `submissions` and `submissionList` query keys.
  - `web-frontend/src/features/work-orders/hooks/useWorkOrderQueries.ts`: Added `useWorkOrderSubmissionsQuery`.
  - `web-frontend/src/features/dashboard/components/OperatorDashboardSection.tsx`: Replaced client-side `TEAM` filtering with server-side `assignee_type` parameter.
- **Submission History Page & Navigation:**
  - `web-frontend/src/features/work-orders/pages/SubmissionHistoryPage.tsx`: Implemented paginated Submission History register, server-side filters (search, status, assignment kind, asset, technician, team, checklist, submitted date range), and read-only Submission Detail modal (`useWorkOrderExecutionQuery` + authorized `workOrdersApi.downloadExecutionEvidence` blob download).
  - `web-frontend/src/features/work-orders/index.ts`, `web-frontend/src/app/router.tsx` (`/work-orders/submissions` registered before `:workOrderId`), `web-frontend/src/config/navigation.ts` (`Work Orders` -> `All Work Orders` + `Submission History`), `web-frontend/src/components/navigation/Breadcrumbs.tsx`, `web-frontend/src/lib/pageTitle.ts`.

---

## 5. Verification Results

### 5.1 Backend Static Analysis & Pytest (`cmms_test`)
- `ruff check app/modules/work_orders/ tests/api/test_work_orders_stage_5_4_submission_history.py`: **All checks passed!**
- `mypy app/modules/work_orders/`: **Success: no issues found in 21 source files.**
- `pytest tests/api/test_work_orders_stage_5_4_submission_history.py -v`: **1 passed**.
- `pytest` regression suite (`test_work_orders_stage_5_4_submission_history.py`, `test_work_orders_stage_5_2_execution_apis.py`, `test_work_orders_stage_5_1_persistence_and_storage.py`, `test_work_orders_stage_s6_register_api.py`, `test_work_orders_stage_s3_v2_consumer.py`, `test_work_orders_stage_s2_multi_checklist.py`, `test_work_orders_phase4.py`, `test_file_storage.py`, `test_asset_documents_api.py`, `-k "not roundtrip_and_metadata_parity"`): **22 passed, 2 deselected**.
  - *Note on deselected tests:* `test_stage_s2_core_migration_0036_roundtrip_and_metadata_parity` and `test_core_migration_0034_roundtrip_and_metadata_parity` are pre-existing migration tests that hardcode assertions against historical heads `0036` and `0035`, whereas Core head is now `0038`.

### 5.2 Frontend Lint, Typecheck, Vitest & Build
- `npm run lint`: **0 errors** (12 pre-existing warnings in unrelated files).
- `npm run typecheck` (`tsc --noEmit`): **0 errors**.
- `npx vitest run tests/unit/SubmissionHistoryPage.test.tsx tests/unit/TechnicianDashboardAndExecution.test.tsx tests/unit/WorkOrdersRegisterAndPlanner.test.tsx tests/unit/pm-assignments.test.tsx tests/unit/NavigationRegistry.test.ts`: **5 test files passed, 16 tests passed**.
- `npm run build` (`tsc -b && vite build`): **Built cleanly**.

### 5.3 Live Browser Walkthrough Status
- **Status:** Blocked / Not Executed.
- **Reason:** `chrome_devtools` MCP server could not connect to Chrome (`Could not find DevToolsActivePort for chrome at C:\Users\SMPM\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`).
- **Cleanup:** Temporary isolated `uvicorn` (`18000`) and `vite` (`3002`) processes were stopped and `web-frontend/vite.cmms-test.config.ts` was removed.

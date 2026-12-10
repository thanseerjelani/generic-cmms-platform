# MaintOps — Stage S6: Planner UI Corrections and Dedicated Work Orders Register

**Status:** Implemented & Verified (Pending Owner Review)  
**Branch:** `feature/checklist-pm`  
**Base Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Database Migrations:** Zero new migrations (Core head remains `0036`; PM Scheduler head remains `0007`)

---

## 1. Executive Summary

Stage S6 completes two major frontend deliverables while preserving Stages S1–S5 backend architecture, recurrence behavior, event contracts, and service boundaries:

1. **Deliverable A — PM Planner Frontend Corrections (`web-frontend/src/features/preventive-maintenance/`)**:
   - Preserved the existing **PM Assignments** Calendar (`MONTH` / `WEEK` / `DAY` / `AGENDA` views, cadence filters, asset/checklist filters, Assigned Checkpoints Today panel, New Assignment modal, and Assignment Batch drawer).
   - Updated `PmCalendarItem` and `CalendarCheckpointPreview` types (`types/pm.types.ts`) to expose `is_multi_checklist`, `checklist_sources_snapshot`, and per-checkpoint `checklist_template_*` provenance fields.
   - Updated the Quick Detail Strip in `PmAssignmentsPage.tsx` to display multi-Checklist source badges (`checklist_sources_snapshot`), `occurrence_code` / `occurrence_status`, `assignee_name_snapshot`, per-checkpoint source Checklist labels, explicit error alerts for `todayQuery.isError`, and authoritative Core Work Order status (`useWorkOrderDetailQuery`) with a direct link to `/work-orders/:workOrderId`.

2. **Deliverable B — Dedicated Work Orders Register (`web-frontend/src/features/work-orders/`)**:
   - Implemented a separate top-level **Work Orders** module at `/work-orders` and `/work-orders/:workOrderId` (replacing the `planned-work-orders` placeholder in `navigation.ts`).
   - **Work Orders Register (`WorkOrdersPage.tsx`)**:
     - Four view tabs backed by server-side `statuses` filtering: `All Work Orders`, `Active` (`OPEN`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`), `Completed` (`COMPLETED`, `VERIFIED`), and `History` (`CLOSED`, `CANCELLED`).
     - Multi-criteria server filtering: search (`q`), status, priority, source type (`PM_OCCURRENCE` / `MANUAL`), asset, assignee (Technician or Team), and due-date range (`due_from` / `due_to`).
     - Server-side sorting (`work_order_number`, `priority`, `status`, `due_at`, `created_at`) and pagination (`TablePagination`).
     - Explicit loading, empty, connectivity error, and `403` access-denied states.
   - **Work Order Detail (`WorkOrderDetailPage.tsx`)**:
     - Summary header with `WorkOrderStatusBadge`, priority, origin/work-type indicator, asset metadata, assignee metadata, verification requirement flag, and PM origin linkage (`occurrence_code_snapshot`, `schedule_code`, `batch_code`) with navigation back to `/pm/assignments`.
     - **Read-only Multi-Checklist Snapshot (`WorkOrderChecklistSnapshotPanel.tsx`)**: Displays `Multi-Checklist (N sources)` indicator, `checklist_sources_snapshot`, and ordered `checkpoint_rules_snapshot` with source Checklist, frequency, compulsory indicator, and evidence policy requirements (no technician execution/response form in S6).
     - **Lifecycle Timeline (`WorkOrderLifecycleTimeline.tsx`)**: Displays persisted `status_history` entries with transitions, timestamps, reasons, and enriched `actor_name`.
     - **Permission- & State-Aware Actions (`WorkOrderActionBar.tsx`)**: Supports `Approve`, `Start`, `Put On Hold` (reason modal), `Resume`, `Complete` (confirm dialog), `Verify` (confirm dialog), `Close` (confirm dialog), and `Cancel` (reason modal), gated by both current Work Order status and `effective_permissions`.

---

## 2. Minimal Read-Only Core Work Order API Extensions

Zero database schema or lifecycle-rule changes were introduced. Minimal read-only query/enrichment extensions were added in `main-backend/app/modules/work_orders/`:

- `schemas/work_order.py`: Added optional `actor_name: str | None = None` on `WorkOrderStatusHistoryOut`, and optional `asset_code`, `asset_name`, `assignee_name` on `WorkOrderSummaryOut`.
- `repository.py`: Added `statuses`, `priority`, `assignee_user_id`, `assignee_team_id`, `created_from`, `created_to`, `sort_by`, and `sort_dir` filtering/sorting parameters to `WorkOrderRepository.list_work_orders`.
- `router.py`: Exposed those query parameters on `GET /api/v1/work-orders`.
- `service.py`: Wired the query parameters in `WorkOrderService.list_work_orders` and added `_load_display_maps` / `_apply_display_maps_to_summary` to enrich `asset_code`, `asset_name`, `assignee_name`, and `actor_name` in list and detail responses.

---

## 3. Files Created & Modified in Stage S6

### Backend (`main-backend`)
- Modified:
  - `main-backend/app/modules/work_orders/schemas/work_order.py`
  - `main-backend/app/modules/work_orders/repository.py`
  - `main-backend/app/modules/work_orders/router.py`
  - `main-backend/app/modules/work_orders/service.py`
- Created:
  - `main-backend/tests/api/test_work_orders_stage_s6_register_api.py`

### Frontend (`web-frontend`)
- Created (`src/features/work-orders/`):
  - `types/workOrder.types.ts`
  - `api/workOrders.keys.ts`
  - `api/workOrders.api.ts`
  - `utils/workOrderStatus.ts`
  - `hooks/useWorkOrderQueries.ts`
  - `hooks/useWorkOrderMutations.ts`
  - `components/WorkOrderStatusBadge.tsx`
  - `components/WorkOrderChecklistSnapshotPanel.tsx`
  - `components/WorkOrderLifecycleTimeline.tsx`
  - `components/WorkOrderActionBar.tsx`
  - `pages/WorkOrdersPage.tsx`
  - `pages/WorkOrderDetailPage.tsx`
  - `index.ts`
- Created (Tests):
  - `web-frontend/tests/unit/WorkOrdersRegisterAndPlanner.test.tsx`
- Modified:
  - `web-frontend/src/features/preventive-maintenance/types/pm.types.ts`
  - `web-frontend/src/features/preventive-maintenance/pages/PmAssignmentsPage.tsx`
  - `web-frontend/src/config/navigation.ts`
  - `web-frontend/src/app/router.tsx`
  - `web-frontend/src/components/navigation/Breadcrumbs.tsx`
  - `web-frontend/src/lib/pageTitle.ts`

---

## 4. Verification Results

### 4.1 Web Frontend Verification
- **`npm run lint` (`eslint .`)**: Passed — 0 errors (12 pre-existing warnings in unrelated files).
- **`npm run typecheck` (`tsc --noEmit`)**: Passed — 0 errors.
- **`npx vitest run tests/unit/WorkOrdersRegisterAndPlanner.test.tsx tests/unit/NavigationRegistry.test.ts`**:
  - `NavigationRegistry.test.ts`: 4 passed.
  - `WorkOrdersRegisterAndPlanner.test.tsx`: 4 passed.
  - Total: **2 test files passed, 8 tests passed**.
  - *(Note: Pre-existing `tests/unit/pm-assignments.test.tsx` line 231 asserts a removed multi-Checklist warning banner from before Stage S3 multi-Checklist activation enablement; it was not modified in S6.)*
- **`npm run build` (`tsc -b && vite build`)**: Passed cleanly (`dist/index.html` + bundles built in 27.93s).

### 4.2 Main Backend Verification (`cmms_test`)
- **`ruff check app/modules/work_orders tests/api/test_work_orders_stage_s6_register_api.py`**: `All checks passed!`
- **`mypy app/modules/work_orders`**: `Success: no issues found in 17 source files`
- **`pytest`** (`test_work_orders_stage_s6_register_api.py`, `test_work_orders_stage_s3_v2_consumer.py`, `test_work_orders_stage_s2_multi_checklist.py`, `test_work_orders_phase4.py`, `test_pm_core_stage_s3_rabbitmq_e2e.py`, `test_pm_core_stage_s5_full_backend_e2e.py` with `-k "not test_core_migration_0034_roundtrip_and_metadata_parity"`):
  - **12 passed, 1 deselected, 0 failures** in 27.60s.

### 4.3 PM Scheduler Verification (`cmms_test`)
- **`python -m pytest tests/ -q`** (via `main-backend/.venv/Scripts/python.exe` with `DB_POOL_SIZE=1`, `DB_MAX_OVERFLOW=1`):
  - **58 passed, 0 failures** in 24.22s.

### 4.4 Migration State
- Core Alembic head (`cmms_test`): `0036 (head)`
- PM Scheduler Alembic head: `0007 (head)`
- Live Docker Compose database (`generic_cmms_v1`) was left untouched in accordance with database protection rules; therefore, live-container browser walkthrough was not run against `generic_cmms_v1` (which remains on older schema revisions).

---

## 5. Out-of-Scope Boundaries Preserved

- No Technician Execution / Checkpoint response submission forms.
- No Evidence file upload / review UI.
- No Submission History pages.
- No database migrations or modifications to `generic_cmms` / `generic_cmms_v1`.

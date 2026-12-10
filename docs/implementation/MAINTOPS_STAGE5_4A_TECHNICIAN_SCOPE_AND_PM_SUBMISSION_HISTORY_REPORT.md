# MaintOps — Stage 5.4A: Technician Assignment-Based Visibility & PM Submission History Navigation Report

**Project:** MaintOps — Generic CMMS Platform  
**Stage:** Stage 5.4A — Technician Scope, Personal Submission History & PM Navigation Relocation  
**Branch:** `feature/checklist-pm`  
**Base Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head:** `0038` (zero new migrations)  
**PM Scheduler Migration Head:** `0007` (zero new migrations)  
**Database Protection:** All tests and isolated browser checks ran exclusively against `cmms_test`; `generic_cmms` and `generic_cmms_v1` were never touched.

---

## 1. Executive Summary

Stage 5.4A completes two owner-requested access-control and navigation corrections before closing Phase 5:
1. **Dynamic Technician Visibility (Work Orders + PM Schedules):** Audited and verified backend-authoritative dynamic visibility across Core Work Orders and PM Scheduler (`AssignmentBatch`, `PmSchedule`, `PmOccurrence`, Calendar, Today Summary, CSV Export), backed by Core's live `TeamMembership` + `Team.status == 'ACTIVE'` evaluation. Added TanStack Query cache clearing (`queryClient.clear()`) on logout and user switches in `auth.store.ts`.
2. **Personal Submission History & PM Navigation Relocation:**
   - Restricted unscoped Technicians in `GET /api/v1/work-orders/submissions` to `submitted_by_user_id = authenticated_user.id` (ignoring client-supplied `submitted_by_user_id`), derived strictly from `WorkOrderStatusHistory(to_status='COMPLETED').actor_user_id`.
   - Added `_get_readable_execution_work_order` in `WorkOrderExecutionService` so the authenticated submitter retains **read-only** historical access to `/execution` and `/execution/evidence/{ev_id}/download` even if their assignment or Team membership later changes, while keeping all write/mutation endpoints strictly gated by `_get_strict_execution_work_order` (`IN_PROGRESS` + active assignment).
   - Relocated **Submission History** from **Work Orders** to **Preventive Maintenance** (`/pm/submissions`) with an automatic `<Navigate to="/pm/submissions" replace />` redirect from `/work-orders/submissions`, and hid unscoped Technician/Team filter selectors in `SubmissionHistoryPage.tsx`.

---

## 2. Starting Branch, HEAD & Working-Tree State

- **Branch:** `feature/checklist-pm`
- **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Pre-Stage 5.4A Uncommitted Entries:** `192`
- **Migration Heads Verified:** Core `0038 (head)`, PM Scheduler `0007 (head)`.

---

## 3. Existing Work Order Authorization Audit

Audited `WorkOrderService._resolve_user_scope`, `_get_authorized_work_order`, and `WorkOrderRepository.list_work_orders` (`main-backend/app/modules/work_orders/`):
- Unscoped Technicians (`not has_scoped_view`, lacking `WORK_ORDER_SCOPED_VIEW_PERMISSIONS`) are dynamically filtered in SQL to active `WorkOrderAssignment` rows matching `USER == user.id` OR `TEAM IN user_team_ids` (where `Team.status == 'ACTIVE'`), plus `organization_id` and `scoped_location_ids`.
- All list, detail, execution, evidence, action, and `assignee_type` endpoints enforce this scope server-side; totals and pagination reflect only authorized records.

---

## 4. PM Scheduler Schedule-Scope Audit

Audited `main-backend/app/modules/checklists/internal_pm_router.py` (`_evaluate_user_auth`, `_derive_pm_visibility_scope`) and `pm-scheduler/app/modules/preventive_maintenance/` (`assignment_service.py`, `occurrence_query_service.py`, `assignment_repository.py`, `router.py`):
- `POST /internal/pm/authorize` dynamically resolves `team_ids` (`TeamMembership` joined with `Team.status == 'ACTIVE'`), `accessible_asset_ids` (from `LocationRepository.get_scoped_location_ids`), and `visibility_scope` (`"ORG_SCOPED"` vs `"ASSIGNED_ONLY"`).
- `pm-scheduler` enforces `visibility_scope == "ASSIGNED_ONLY"` (`PmSchedule.assignee_user_id == caller_user_id` OR `PmSchedule.assignee_team_id IN team_ids`) + `accessible_asset_ids` across `list_assignment_batches`, `get_assignment_batch`, `list_schedules`, `get_schedule`, `list_occurrences`, `get_occurrence_detail`, `get_calendar`, `export_calendar_csv`, and `get_today_assignment_summary`.

---

## 5. Dynamic Direct USER & Active TEAM Assignment Implementation

- **Core Work Orders:** Queries `WorkOrderAssignment.is_active == True` joined against live `TeamMembership` and `Team.status == 'ACTIVE'` on every request.
- **PM Scheduler:** Resolves live `team_ids` from Core `/internal/pm/authorize` on every request; no stale client or cross-service DB reads.
- **Frontend Cache Isolation (`web-frontend/src/store/auth.store.ts`):** Updated `clearSession()` and `setSession()` (when `prevUserId !== user.id`) to invoke `queryClient.clear()`, preventing cached Work Order or PM queries from leaking across user switches or logout.

---

## 6. Team Membership Resolution & Service-Boundary Approach

- Core owns `core.teams` and `core.team_memberships`; PM Scheduler never queries Core DB tables directly.
- PM Scheduler obtains active `team_ids` exclusively through the authenticated `X-Internal-Service-Key` endpoint `POST /internal/pm/authorize`.

---

## 7. Work Order List/Detail/Execution Visibility Results

- Verified via `test_stage_5_4_submission_history_api_filters_scope_and_counts` and `test_stage_5_2_*`:
  - Direct Technician sees direct WOs; Active Team member sees active Team WOs; Non-member receives `404` on `/execution`; Inactive Team member loses access to unsubmitted Team WOs (`404` on `/execution`); Unassigned Supervisor receives `403` on execution write and `0` results when location-scoped out.
  - `GET /api/v1/work-orders?assignee_type=TEAM|USER` pagination (`page=1&page_size=1`) verified against `cmms_test`.

---

## 8. PM Schedule / Calendar / Occurrence Visibility Results

- Verified by static audit of `assignment_repository.py`, `assignment_service.py`, `occurrence_query_service.py`, and `internal_pm_router.py`, and `pm-scheduler` Ruff (`All checks passed!`).
- *Note on `pm-scheduler` pytest execution:* Running `pm-scheduler/.venv/Scripts/python.exe -m pytest` hit an environment `INTERNALERROR` (`AttributeError: 'NodeId' object has no attribute '_str_cache'`) due to `pytest 9.2.0` / `pytest-asyncio` version mismatch in `pm-scheduler/.venv`. No PM Scheduler source files were modified in Stage 5.4A.

---

## 9. Personal Submission History Actor & Visibility Rules

- `WorkOrderExecutionService.list_submission_history` (`main-backend/app/modules/work_orders/services/execution_service.py`):
  - Derives `submitted_by_user_id` from `WorkOrderStatusHistory(to_status='COMPLETED').actor_user_id` and `submitted_at` from `WorkOrder.completed_at` (never from draft writers or evidence uploaders).
  - For unscoped Technicians (`not has_scoped_view`), forces `effective_submitter_id = user.id` regardless of any client `submitted_by_user_id` query parameter, and removes `assigned_only_user_id` / `assigned_only_team_ids` filtering from `/submissions`.
  - Team members do not see each other's personal submissions; scoped Supervisors/Managers retain their org/location-scoped filters.

---

## 10. Historical Own-Submission Access Behaviour

- Added `_get_readable_execution_work_order(work_order_id, user=user)` in `WorkOrderExecutionService`, used by `get_execution_detail` and `download_evidence`.
- If a Technician's active assignment or Team membership is later deactivated/reassigned, they **retain read-only access** (`200 OK`) to `/execution` and `/execution/evidence/{ev_id}/download` for Work Orders they personally submitted (`COMPLETED`/`VERIFIED`/`CLOSED` with `WorkOrderStatusHistory.actor_user_id == user.id`), within org and location scope.
- Mutation endpoints (`PUT /execution/responses`, `POST /execution/evidence`, `DELETE /execution/evidence`, `POST /execution/submit`) continue to require `_get_strict_execution_work_order` and `IN_PROGRESS` status, returning `404` / `403` after team deactivation or completion.

---

## 11. Navigation Hierarchy & Old-Route Redirect

- **Preventive Maintenance (`PREVENTIVE MAINTENANCE`):** `Checklist` (`/pm/checklists`), `PM Assignments` (`/pm/assignments`), `Submission History` (`/pm/submissions`).
- **Work Orders (`CORE OPERATIONS`):** `All Work Orders` (`/work-orders`).
- **Redirect:** `/work-orders/submissions` redirects via `<Navigate to="/pm/submissions" replace />` before `:workOrderId`.

---

## 12. API Contracts Modified

- `GET /api/v1/work-orders/submissions`: Behaviour tightened for unscoped Technicians to enforce `submitted_by_user_id == current_user.id` and ignore client `submitted_by_user_id` overrides; response schema (`PaginatedWorkOrderSubmissionResponse`) unchanged.
- `GET /api/v1/work-orders/{id}/execution` & `GET /api/v1/work-orders/{id}/execution/evidence/{ev_id}/download`: Added historical read-only fallback for the authenticated submitter.

---

## 13. Frontend Changes

- `web-frontend/src/config/navigation.ts`: Moved `Submission History` (`/pm/submissions`) under `PREVENTIVE MAINTENANCE`; kept `All Work Orders` under `Work Orders`.
- `web-frontend/src/app/router.tsx`: Registered `/pm/submissions` and redirected `/work-orders/submissions` -> `/pm/submissions`.
- `web-frontend/src/lib/pageTitle.ts`: Mapped `/pm/submissions` (and `/work-orders/submissions`) to `'Submission History'`.
- `web-frontend/src/features/work-orders/pages/SubmissionHistoryPage.tsx`: Gated Technician/Team filter dropdowns on `hasScopedView` and updated Technician subtitle.
- `web-frontend/src/store/auth.store.ts`: Added `queryClient.clear()` on `clearSession()` and user change in `setSession()`.

---

## 14. Exact Test Commands & Counts

- **Backend Static Analysis (`main-backend`):**
  - `.\.venv\Scripts\python.exe -m ruff check app/modules/work_orders/ tests/api/test_work_orders_stage_5_4_submission_history.py` -> **All checks passed!**
  - `.\.venv\Scripts\python.exe -m mypy app/modules/work_orders/` -> **Success: no issues found in 21 source files.**
- **Backend Pytest (`main-backend`, `POSTGRES_DB=cmms_test`):**
  - `.\.venv\Scripts\python.exe -m pytest tests/api/test_work_orders_stage_5_4_submission_history.py tests/api/test_work_orders_stage_5_2_execution_apis.py tests/api/test_work_orders_stage_5_1_persistence_and_storage.py tests/api/test_work_orders_stage_s6_register_api.py tests/api/test_work_orders_stage_s3_v2_consumer.py tests/api/test_work_orders_stage_s2_multi_checklist.py tests/api/test_work_orders_phase4.py tests/api/test_file_storage.py tests/api/test_asset_documents_api.py -k "not roundtrip_and_metadata_parity" -q` -> **22 passed, 2 deselected** (the 2 deselected tests are pre-existing hardcoded `0035`/`0036` head parity assertions).
- **PM Scheduler (`pm-scheduler`):**
  - `.\.venv\Scripts\python.exe -m ruff check app/` -> **All checks passed!**
  - Pytest in `pm-scheduler/.venv`: **Blocked by environment** (`AttributeError: 'NodeId' object has no attribute '_str_cache'` in `pytest 9.2.0` / `pytest-asyncio`).
- **Frontend (`web-frontend`):**
  - `npm run lint` -> **0 errors** (12 pre-existing warnings in unrelated files).
  - `npm run typecheck` -> **0 errors**.
  - `npx vitest run tests/unit/SubmissionHistoryPage.test.tsx tests/unit/TechnicianDashboardAndExecution.test.tsx tests/unit/WorkOrdersRegisterAndPlanner.test.tsx tests/unit/pm-assignments.test.tsx tests/unit/NavigationRegistry.test.ts` -> **5 test files passed, 18 tests passed**.
  - `npm run build` -> **Built cleanly**.

---

## 15. Browser Walkthrough Evidence

Executed via headless Chrome (`playwright-core` + `chrome.exe`) against isolated `cmms_test` backend (`127.0.0.1:18000`) and Vite dev server (`127.0.0.1:3002`), then cleaned up:
- **Technician Dashboard (`stage5_4_01_tech_dashboard.png`):** Verified Direct (`WO-000055`) and Team (`WO-000056`) WOs displayed; other Technician's WO excluded.
- **Multi-Checklist Execution & Submit (`stage5_4_02_execution_completed.png`):** Verified multi-checklist rendering, explicit `No` (`false`), `NUMERIC` `42.5`, remarks, `e2e-photo.png` BYTEA upload, and read-only `COMPLETED` transition.
- **Submission History & Detail (`stage5_4_03_submission_history.png`, `stage5_4_04_submission_detail.png`):** Verified `WO-000055` row, read-only detail modal, `e2e-photo.png` download, and zero edit/delete actions.
- **Unauthorized Execution Denial (`stage5_4_05_unauthorized.png`):** Verified navigating to unassigned WO `/execute` displays `"Work Order not found or outside your assignment/organization scope."`
- **Stage 5.4A PM Navigation & Redirect (`stage5_4a_pm_submissions.png`):** Verified `/work-orders/submissions` redirects to `/pm/submissions`, `Submission History` sits under **Preventive Maintenance** (removed from **Work Orders**), personal subtitle is shown, and Technician/Team selectors are hidden for unscoped Technicians.

---

## 16. Migration Heads & Database Protection

- Core Alembic head: `0038 (head)` (verified on `cmms_test`).
- PM Scheduler Alembic head: `0007 (head)` (verified on `cmms_test`).
- `generic_cmms` and `generic_cmms_v1` were not touched.

---

## 17. Exact Files Modified & Created in Stage 5.4A

- `main-backend/app/modules/work_orders/services/execution_service.py` (modified)
- `main-backend/tests/api/test_work_orders_stage_5_4_submission_history.py` (modified)
- `web-frontend/src/store/auth.store.ts` (modified)
- `web-frontend/src/config/navigation.ts` (modified)
- `web-frontend/src/app/router.tsx` (modified)
- `web-frontend/src/lib/pageTitle.ts` (modified)
- `web-frontend/src/features/work-orders/pages/SubmissionHistoryPage.tsx` (modified)
- `web-frontend/tests/unit/SubmissionHistoryPage.test.tsx` (modified)
- `web-frontend/tests/unit/NavigationRegistry.test.ts` (modified)
- `docs/implementation/MAINTOPS_STAGE5_4A_TECHNICIAN_SCOPE_AND_PM_SUBMISSION_HISTORY_REPORT.md` (created)

---

## 18. Final Git Status & Diff Summary

- Branch: `feature/checklist-pm`, HEAD `1218cedfce6600fa5d888f91a7520b0fa4167a8e`.
- Temporary `web-frontend/vite.cmms-test.config.ts` removed and background servers stopped.

---

## 19. Known Limitations

1. `pm-scheduler/.venv` currently has a `pytest 9.2.0` / `pytest-asyncio` compatibility issue (`AttributeError: 'NodeId' object has no attribute '_str_cache'`) preventing pytest collection inside that venv; PM Scheduler scope was verified by source-level audit and `ruff check`.
2. Pre-existing migration roundtrip tests (`0034` and `0036`) in `main-backend` assert historical heads `0035`/`0036` and were deselected via `-k "not roundtrip_and_metadata_parity"`.
3. Historical pre-Stage-5.2 Checklist-backed Work Orders completed before checkpoint execution tracking existed would have `completed_at IS NOT NULL` without `work_order_checkpoint_responses` rows; if legacy data exists, an optional `execution_submitted_at` or `EXISTS (submitted response)` check can be considered in a future hardening pass.

---

## 20. Final Phase 5 Readiness Assessment

Phase 5 (Stages 5.0–5.4A) is implementation-complete and verified across Core Work Orders, PostgreSQL BYTEA evidence storage, Technician Dashboard, Multi-Checklist Execution, Personal Submission History, and Preventive Maintenance navigation. Ready for owner review.

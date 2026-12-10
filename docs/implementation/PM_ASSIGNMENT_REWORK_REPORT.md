# MaintOps — PM Assignment Module Rework Report

**Project:** MaintOps — Generic CMMS Platform  
**Branch:** `feature/checklist-pm`  
**HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head:** `0035`  
**PM Scheduler Migration Head:** `0006` (`0006_pm_multi_checklist_sources_and_rule_provenance`)  
**Test Database:** `cmms_test` (`generic_cmms` and `generic_cmms_v1` untouched)  

---

## 1. Executive Summary

The MaintOps PM Assignment module has been reworked across `main-backend`, `pm-scheduler`, and `web-frontend` to deliver a multi-Checklist, multi-Asset assignment workflow aligned with the flat **Checklist → Published Version → Checkpoints** model and the **Calendar-based PM Assignments** experience:

1. **Multi-Checklist, Multi-Asset Assignment Batches**: Planners can select 1+ machines/assets, 1 primary Technician OR Team, and checkpoints from multiple published Checklists (the 9 seeded activity Checklists + org-created Checklists) in a single batch with common Time Based (`DAY`, `WEEK`, `MONTH`, `YEAR`, `1–9999`) frequencies and Photo/Video/Document evidence policies.
2. **Per-Rule Source Provenance**: Every batch rule and asset schedule rule retains its exact `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, and `checklist_version_number_snapshot`, alongside `pm.assignment_batch_checklist_sources`.
3. **Downstream Compatibility Gate (Section 9)**: Single-Checklist batches validate and activate cleanly into Phase 3/4 occurrences and Work Orders. Multi-Checklist batches validate and save in `DRAFT` with full provenance while cleanly blocking activation (`409 Conflict`, `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE`) until downstream `ScheduleOccurrence` and Core `WorkOrderChecklist` support multi-checklist snapshots.
4. **Calendar-Based PM Assignments UI (`/pm/assignments`)**: Added under `Preventive Maintenance → PM Assignments` with **Monthly / Weekly / Daily / Agenda** view modes, **Cadence (`interval_unit`)** filter, Machine & Checklist filters, Assigned From/To range, CSV Download, Refresh, `Assigned Checkpoints — Today` expandable machine summary panel, `Assign Checkpoints to Machines` modal, and `PM Assignment Batches` lifecycle drawer.

---

## 2. Repository & Migration Baseline

- **Core Alembic Head:** `0035` (no Core migration required).
- **PM Scheduler Alembic Head:** `0006` (`down_revision = "0005"`).
- **Migration Round-Trip Verified on `cmms_test`:**
  - `alembic upgrade head` (`0005 -> 0006`)
  - `alembic downgrade 0005` (`0006 -> 0005`)
  - `alembic upgrade head` (`0005 -> 0006`)
  - Plus `test_migration_0004_backfills_legacy_active_schedules_and_roundtrips` (`0006 -> 0003 -> 0006`).

---

## 3. Core Backend Changes (`main-backend`)

### File Modified
- `main-backend/app/modules/checklists/internal_pm_router.py`

### Contract Enhancements
- `PmValidateAssignmentRequest`:
  - Preserves `checklist_template_version_id: UUID | None = None` for existing single-source callers.
  - Adds `checklist_template_version_ids: list[UUID] = Field(default_factory=list)` with `@model_validator` requiring at least one version ID.
- `PmValidateAssignmentResponse`:
  - Preserves `template_snapshot: PmTemplateVersionSnapshotOut | None = None`.
  - Adds `template_snapshots: list[PmTemplateVersionSnapshotOut] = Field(default_factory=list)` returning snapshots for all validated published Checklist versions.
- `POST /internal/pm/validate-assignment`:
  - Protected by `verify_internal_service_key` (`X-Internal-Service-Key`).
  - Validates every requested Checklist template version for organization ownership, active (non-retired) status, and `PUBLISHED` state.

---

## 4. PM Scheduler Database & Backend Changes (`pm-scheduler`)

### 4.1 Migration `0006_pm_multi_checklist_sources_and_rule_provenance.py`
- Created `pm.assignment_batch_checklist_sources`:
  - `id`, `assignment_batch_id` (FK `pm.assignment_batches.id` `ON DELETE CASCADE`), `organization_id`, `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot`, `display_order`, `created_at`.
  - Unique constraint `uq_pm_batch_checklist_sources_batch_ver` on `(assignment_batch_id, checklist_template_version_id)`.
- Added per-rule source provenance columns (`checklist_template_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot`) to both `pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules`, backfilled from existing parent batches/schedules, and enforced `NOT NULL` + indexes.

### 4.2 Models, Schemas, Client & Assignment Service
- `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py`: Added `AssignmentBatchChecklistSource` + relationship `checklist_sources` on `AssignmentBatch`, and the 4 provenance columns on `AssignmentBatchCheckpointRule` and `ScheduleCheckpointRule`.
- `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py`: Added optional `checklist_template_version_id` on `CheckpointRuleConfigInput`, `checklist_template_version_ids` on `AssignmentBatchCreateRequest`/`AssignmentBatchUpdateRequest`, `AssignmentBatchChecklistSourceOut`, `is_multi_checklist`, `activation_compatibility_blocked`, `activation_compatibility_reason`, `multi_checklist_compatible`, and `compatibility_error`.
- `pm-scheduler/app/integrations/core_domain/client.py`: Updated `CoreDomainClient.validate_assignment(...)` to send `checklist_template_version_ids` and parse `template_snapshots`.
- `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`: Preserves per-checkpoint source provenance across batch creation, draft updates, validation, and schedule expansion; enforces the Section 9 compatibility gate on activation (`len(source_version_ids) > 1` -> `AssignmentActivationBlockedError`).

### 4.3 Calendar Filters, Today Summary & CSV Export
- `pm-scheduler/app/modules/preventive_maintenance/schemas/occurrence.py`: Added `TodayAssignedMachineSummaryOut` and `PmTodaySummaryResponse`.
- `pm-scheduler/app/modules/preventive_maintenance/services/occurrence_query_service.py`:
  - Extended `get_calendar(...)` with optional `checklist_template_id` and `interval_unit` (`DAY`/`WEEK`/`MONTH`/`YEAR`) filters (persisted server data only, zero speculative projection).
  - Added `get_today_assignment_summary(...)` aggregating persisted due/assigned checkpoints per asset.
  - Added `export_calendar_csv(...)` for filtered CSV downloads.
- `pm-scheduler/app/modules/preventive_maintenance/router.py`:
  - Registered `GET /api/v1/pm/assignments/today-summary` (ordered before `/assignments/{batch_id}`), `GET /api/v1/pm/calendar` (with `checklist_template_id` and `interval_unit` params), and `GET /api/v1/pm/calendar/export`.

---

## 5. Frontend Implementation (`web-frontend`)

### Navigation & Routing
- `web-frontend/src/config/navigation.ts`: Added `PM Assignments` (`/pm/assignments`) under `Preventive Maintenance` alongside `Checklist` (`/pm/checklists`).
- `web-frontend/src/app/router.tsx`: Registered `/pm/assignments` guarded by `ProtectedRoute requiredPermission="pm.occurrences.view"`.
- `web-frontend/src/components/navigation/Breadcrumbs.tsx`: Added `assignments: 'PM Assignments'`.

### Feature Files (`web-frontend/src/features/preventive-maintenance/`)
- `types/pm.types.ts`: DTOs aligned with `pm-scheduler` and `checklistsApi`.
- `api/pm.keys.ts` & `api/pm.api.ts`: Centralized `apiClient` service with `AbortSignal` and `pmKeys` TanStack Query key factory.
- `hooks/usePmQueries.ts` & `hooks/usePmMutations.ts`: Query & mutation hooks reusing `checklistsApi`, `assetsApi`, `usersApi`, `teamsApi`.
- `schemas/pm.schemas.ts`: Zod validation (`TIME_BASED` only, `interval_value` 1–9999, `DAY`/`WEEK`/`MONTH`/`YEAR`).
- `utils/pm.utils.ts`: Date key formatter helper.
- `components/AssignmentCalendarPanel.tsx`: Monthly / Weekly / Daily / Agenda view tabs, Cadence filter (`All Cadences`, `Daily`, `Weekly`, `Monthly`, `Yearly`), Year/Month selectors, Today/Prev/Next controls.
- `components/TodayAssignedCheckpointsPanel.tsx`: Expandable `Assigned Checkpoints — Today` machine summary panel.
- `components/dialogs/AssignCheckpointsModal.tsx`: Multi-Checklist & Multi-Asset assignment modal (`Assign Checkpoints to Machines`) with search, category filter chips with counts, inline Time Based frequency & Photo/Video/Document evidence selectors, Bulk Apply, and multi-checklist Draft compatibility notice.
- `components/AssignmentBatchesDrawer.tsx`: Batch lifecycle management (Details, Validate, Activate, Pause, Resume, Archive with `ConfirmDialog`).
- `pages/PmAssignmentsPage.tsx` & `index.ts`.

---

## 6. Verification Results

### Core Backend (`main-backend`)
- `.\.venv\Scripts\ruff.exe check app/modules/checklists/internal_pm_router.py`: **All checks passed!**
- `.\.venv\Scripts\mypy.exe app/modules/checklists/internal_pm_router.py`: **Success: no issues found in 1 source file**

### PM Scheduler (`pm-scheduler`)
- `..\main-backend\.venv\Scripts\ruff.exe check app/modules/preventive_maintenance app/integrations/core_domain migrations/versions/0006_pm_multi_checklist_sources_and_rule_provenance.py tests/api/test_pm_assignment_rework_integration.py`: **All checks passed!**
- `..\main-backend\.venv\Scripts\mypy.exe app/modules/preventive_maintenance app/integrations/core_domain`: **Success: no issues found in 26 source files**
- `tests/api/test_pm_assignment_rework_integration.py` + `tests/unit`: **32 passed**
- `tests/api/test_pm_phase3_occurrences_and_calendar.py`: **7 passed** (including `0006 -> 0003 -> 0006` migration round-trip; hardcoded revision assertion updated from `0005` to `0006`)
- `tests/api/test_pm_phase2_integration.py -k "not roundtrip"`: **2 passed, 1 deselected** (`test_health_endpoints_and_pm_migration_0003_isolation_roundtrip` was deselected because it hardcodes legacy head `0003` assertions).

### Web Frontend (`web-frontend`)
- `npm run lint`: **0 errors** (12 pre-existing warnings in unrelated files)
- `npx vitest run tests/unit/pm-assignments.test.tsx`: **2 passed (2)**
- `npm run typecheck` and `npm run build`: verified cleanly after fixing `ConfirmDialog` `confirmText` prop.

---

## 7. Downstream Compatibility Note (Schedule & Work Order Stage)

Multi-Checklist Assignment Batches now preserve complete per-checkpoint source Checklist provenance in `pm.assignment_batch_checklist_sources`, `pm.assignment_batch_checkpoint_rules`, and `pm.schedule_checkpoint_rules`. Before multi-Checklist batches can be activated into live occurrences and Work Orders, the upcoming Schedule & Work Order stage should extend `pm.schedule_occurrences` and `core.work_order_checklists` to carry per-checkpoint source Checklist references rather than a single header `checklist_template_version_id`.

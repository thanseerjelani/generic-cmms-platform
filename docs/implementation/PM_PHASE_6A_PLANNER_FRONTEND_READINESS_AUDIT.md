# MaintOps — Phase 6A: Planner Frontend Readiness Audit

**Project:** MaintOps — Generic CMMS Platform  
**Approved Phase:** Phase 6A — Planner Frontend (Revised Delivery Sequence: Phase 4 ✅ → **Phase 6A NEXT** → Phase 5 → Phase 6B → Phase 7)  
**Branch:** `feature/checklist-pm`  
**Base Commit (HEAD):** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Date:** 2026-12-09  
**Task Type:** STRICTLY READ-ONLY AUDIT (Zero source, schema, or dependency files modified)

---

## 1. Executive Summary

The MaintOps backend for **Checklists** (Core Phase 1), **PM Assignments, Schedules, Recurrence, Calendar & Occurrences** (PM Scheduler Phases 2, 2.1, 3 & 4), and **PM-Generated Work Orders** (Core Phase 4 vertical slice) is **implemented, tested, and routed behind the Nginx API Gateway (`/api/v1/` and `/api/v1/pm/`)**.

In contrast, the **`web-frontend` UI for Checklists, Preventive Maintenance, and Work Orders is currently 0% implemented**—only empty placeholder feature folders (`src/features/checklists/`, `src/features/preventive-maintenance/`, `src/features/work-orders/`) and `"COMING SOON"` sidebar entries in `src/config/navigation.ts` exist.

### Key Readiness Conclusions
1. **Checklists (Stage A):** **READY.** All catalogue, template CRUD, draft group/checkpoint editing, reorder, preview, publish, retire, and version-comparison APIs are implemented and enforced in Core.
2. **Assignment Wizard & Schedules (Stage B & C):** **READY WITH OWNER-DECISION RECONCILIATION.**
   - **Critical Architectural Discrepancy:** Section 6 Step 5 of the Phase 6A prompt describes per-asset/per-checkpoint frequency overrides, whereas the accepted Phase 2 Closeout (`pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py`) **strictly enforces V1 batch-common checkpoint rules** and rejects per-asset overrides via `ConfigDict(extra="forbid")`. The UI must either follow the accepted V1 batch-common model (recommended) or await explicit owner approval to reopen Phase 2.
   - **Missing Optional Enhancements:** `POST /api/v1/pm/schedules/{id}/baseline-adjustments` (`BACKEND GAP`), per-schedule pause/resume (`BACKEND GAP` — batch-level only today), and pre-save `first_due_at` preview on `validate` (`CONTRACT GAP` — computed upon activation).
3. **Calendar & Agenda (Stage C):** **READY.** `GET /api/v1/pm/calendar` and `GET /api/v1/pm/occurrences` return persisted occurrences + persisted active rule `next_due_at` entries with rich snapshot metadata and server-side pagination/filtering (no client-side recurrence math needed). Minor filter note: `calendar` does not expose a `checklist_template_id` query parameter (`CONTRACT GAP` / client-side page filter or small additive query param).
4. **Separate Work Orders Page (Stage D):** **READY WITH ADAPTER / CONTRACT NOTES.** `GET /api/v1/work-orders` and `GET /api/v1/work-orders/{id}` plus all lifecycle actions (`approve`, `assignments`, `start`, `hold`, `resume`, `completion`, `verification`, `close`, `cancel`) exist. However, `WorkOrderSummaryOut` returns `asset_id`, `location_id`, and `active_assignment.{user_id, team_id}` **without** display names/codes (`asset_code`, `asset_name`, `location_name`, `assignee_name`) and `GET /api/v1/work-orders` lacks `sort_by`/`sort_dir` server parameters. Manual Work Order creation (`POST /api/v1/work-orders`) does **not** exist and remains explicitly deferred.

---

## 2. Verified Git State and Repository Baseline

| Check | Verified Value |
|---|---|
| Repository Root | `d:\Thanseer\generic-cmms-platform` |
| Active Branch | `feature/checklist-pm` |
| Git HEAD | `1218cedfce6600fa5d888f91a7520b0fa4167a8e` |
| Uncommitted Entries (`git status --short`) | `110` (cumulative Phases 1–4 backend work — preserved intact) |
| Core Alembic Head (`cmms_test`) | `0034 (head)` |
| PM Scheduler Alembic Head (`cmms_test`) | `0005 (head)` |
| Frontend Package Manager & Scripts | `npm` (`web-frontend/package.json`): `vite`, `tsc -b && vite build`, `tsc --noEmit` (verified exit `0`), `eslint .`, `vitest run` (`55` existing `.test.*` files) |
| Protected Databases (`generic_cmms`, `generic_cmms_v1`) | Untouched (no DB mutations executed) |

---

## 3. Existing Frontend Architecture

Verified across `web-frontend/package.json`, `web-frontend/vite.config.ts`, `web-frontend/tailwind.config.js`, `web-frontend/src/`:

- **Core Stack:** React `18.3.1`, TypeScript `5.5.4`, Vite `5.4.3`, React Router DOM `6.26.0` (`createBrowserRouter` in `src/app/router.tsx`), Tailwind CSS `3.4.11` + `postcss` + `autoprefixer`.
- **UI & Design System:**
  - `lucide-react` `0.446.0`, `@radix-ui/react-{label,separator,slot}`, `class-variance-authority`, `clsx`, `tailwind-merge`.
  - **CSS Token System (`src/styles/globals.css` & `tailwind.config.js`):** Dual-theme (`.dark` class on root) **Adaptive Telemetry / Industrial Volt** tokens (`bg-background`, `bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `text-success`, `text-warning`, `text-destructive`, `text-info`, `font-sans`, `font-mono`, `font-display`).
  - Note: `antd` `6.7.0` is present in `package.json` and used sparingly for `<Tooltip>` in `SidebarNavigation.tsx` / `NotificationsMenu.tsx`; feature pages follow Tailwind + `src/components/ui/` + `src/components/forms/` (per `.agents/rules/design-system.md` & `frontend-architecture.md`).
- **Gateway & API Client:**
  - `src/lib/axios/client.ts` creates `apiClient` with `baseURL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'`, `withCredentials: true`, in-memory `Authorization: Bearer` injection from `useAuthStore`, and silent `/auth/refresh` queue.
  - `vite.config.ts` proxies `/api` → `http://127.0.0.1:8080`.
  - `infrastructure/nginx/conf.d/default.conf` routes `location /api/v1/pm/` → `http://pm_scheduler` (longest-prefix match) and `location /api/v1/` → `http://main_backend`. **Result:** `apiClient` works seamlessly for both Core (`/checklist-templates`, `/work-orders`) and PM Scheduler (`/pm/assignments`, `/pm/calendar`, etc.) on the same origin!
- **Server State & Client State:**
  - `@tanstack/react-query` `5.56.0` (`src/app/query-client.ts`: `staleTime: 60s`, `retry: 1`, `refetchOnWindowFocus: false`). Reference pattern in `src/features/assets/` (`api/*.api.ts`, `api/*.keys.ts`, `hooks/`, `components/`, `pages/`, `schemas/`, `types/`).
  - `zustand` `4.5.5`: `auth.store.ts` (in-memory JWT + `effectivePermissions`), `ui.store.ts`, `toast.store.ts`, `confirm.store.ts`.
- **Forms & Validation:** `react-hook-form` `7.53.0`, `zod` `3.23.8`, `@hookform/resolvers` `3.9.0`.
- **Error Boundaries & Guards:** `RouteErrorBoundary`, `ProtectedRoute` (`requiredPermission`, `requiredRole`), `GlobalConfirmDialog`, `ToastHost`.

---

## 4. Existing Sidebar and Route Inventory

- **Router (`web-frontend/src/app/router.tsx`):**
  - Active authenticated routes: `/`, `/profile`, `/locations` (+ `/locations/3d`, `/locations/:locationId/3d`, `/locations/import`, `/locations/:locationId`), `/assets` (+ `/new`, `/import`, `/qr`, `/:assetId`, `/:assetId/edit`), `/inventory` (+ `/new`, `/import`, `/:materialId`, `/:materialId/edit`), `/notifications`, `/teams`, `/users` (+ `/import`, `/:userIdentifier`), `/documents`, `/settings` (+ `/roles`, `/roles/create`, `/roles/:roleId`, `/location-types`), `/access-denied`.
  - **Zero routes exist** for `/checklists`, `/pm`, or `/work-orders`.
- **Navigation Registry (`web-frontend/src/config/navigation.ts`):**
  - Active groups: `DASHBOARD`, `ASSETS`, `TEAMS`, `DOCUMENT`, `CONFIGURATION` (note `CONFIGURATION` contains Roles & Permissions, Location, Inventory).
  - `"COMING SOON"` planned items (lines 195–275) include `planned-checklists-inspections` (`M11`), `planned-work-orders` (`M13`), `planned-calendar` (`M16`), and `planned-preventive-maintenance` (`M16`).
  - **Sidebar Structure Required for Phase 6A:**
    - Promote **Preventive Maintenance** section with **Checklist** and **Assignments** (Calendar as default; Submission History remains planned/coming-soon until Phase 6B).
    - Promote **Work Orders** as a separate operational navigation entry (permission-gated by `work_orders.read`).
    - Remove/do not add `Missed Notifications` in Phase 6A (note: `notification-service` has internal delivery logs only and `NotificationsPage.tsx` / `NotificationsMenu.tsx` are currently empty stubs with no Core/PM missed-notification API).

---

## 5. Checklist Frontend / Backend Status

| Capability | Status | Evidence |
|---|---|---|
| Standard 9 Groups & 119 Checkpoints Catalogue | **READY** (Backend verified; 0 Frontend) | `GET /api/v1/checklist-groups`, `GET /api/v1/checkpoint-library` (`main-backend/app/modules/checklists/router.py:64-105`), strictly read-only global catalogue (no frequency fields). |
| Checklist Templates List & Detail | **READY** | `GET /api/v1/checklist-templates` (search, `is_active`, `version_state`, pagination), `GET /api/v1/checklist-templates/{template_id}` (`router.py:110-172`). |
| Create Template & New Draft from Published | **READY** | `POST /api/v1/checklist-templates` (`201`), `POST /api/v1/checklist-templates/{template_id}/draft-versions` (`router.py:136-154, 213-233`). |
| Draft Group & Checkpoint Authoring (incl. Reorder & Custom Checkpoints) | **READY** | Bulk `PUT /api/v1/checklist-template-versions/{version_id}` + granular `POST .../groups`, `PUT .../groups/reorder`, `DELETE .../groups/{id}`, `POST .../checkpoints`, `PUT .../checkpoints/reorder`, `PUT .../checkpoints/{id}`, `DELETE .../checkpoints/{id}` (`router.py:278-518`). Custom checkpoints use `source_library_item_id = null`. |
| Response Types (`BOOLEAN`, `NUMERIC`, `TEXT`), `is_required`, `instructions`, `unit`, `expected_value` | **READY** | `TemplateCheckpointAddRequest`, `TemplateCheckpointUpdateRequest`, `ChecklistTemplateCheckpointOut` (`schemas/template.py:142-196, 249-268`). Zero frequency fields permitted (`extra="forbid"`). |
| Preview, Publish, Retire, Version History & Diff | **READY** | `GET .../preview`, `POST .../publish`, `POST .../retire` (both template & version), `GET .../versions`, `GET .../versions/compare` (`router.py:174-357`). |
| Frontend Checklist UI | **NOT IMPLEMENTED** | `web-frontend/src/features/checklists/` contains only `.gitkeep` & `README.md`. |

---

## 6. Assignment Wizard Frontend / Backend Status

| Wizard Step | Status | Backend Evidence & Notes |
|---|---|---|
| Step 1 — Select Published Checklist Version | **READY** | `GET /api/v1/checklist-templates?version_state=PUBLISHED` + `GET /api/v1/checklist-template-versions/{version_id}` (prevents draft selection; Core `validate-assignment` re-verifies `PUBLISHED`). |
| Step 2 — Select Assets | **READY** | Core `GET /api/v1/assets` (`assetsApi.listAssets` in `web-frontend/src/lib/api/assets.api.ts`) + `GET /api/v1/locations`. |
| Step 3 — Assign Technician or Team | **READY** | Core `GET /api/v1/users` (`usersApi.listUsers`), `GET /api/v1/teams` (`teamsApi.listTeams`). Backend enforces `TECHNICIAN` xor `TEAM` (`AssignmentBatchCreateRequest` in `schemas/assignment.py:95-108`). No per-asset assignee overrides in V1. |
| Step 4 — General Schedule Settings | **READY** | `effective_start_date`, `first_due_mode` (`INTERVAL_AFTER_EFFECTIVE` / `IMMEDIATE_ON_ACTIVATION`), timezone resolved & snapshotted automatically from asset location cascade (`ASSET_LOCATION` → `ANCESTOR_LOCATION` → `ORGANIZATION_FALLBACK`). **Note:** `priority` is NOT configurable on PM batches in V1 (`OD-4.2`: PM Work Orders always use `MEDIUM`). |
| Step 5 — Configure Checkpoint Frequencies & Evidence Policies | **OWNER DECISION CONFLICT / READY FOR V1 BATCH-COMMON** | `CheckpointRuleConfigInput` supports `TIME_BASED` (`DAY`/`WEEK`/`MONTH`/`YEAR`, `1..9999`) + `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy` (`DISABLED`/`OPTIONAL`/`REQUIRED`). **CRITICAL:** Backend enforces **one common `checkpoint_rules` array per batch** (`schemas/assignment.py:1-10`); per-asset frequency overrides are explicitly rejected (`extra="forbid"`). |
| Step 6 — Preview | **READY WITH ADAPTER / CONTRACT NOTE** | Frontend can summarize template, assets, assignee, rules, and validation diagnostics from `POST /api/v1/pm/assignments` (DRAFT) + `POST /api/v1/pm/assignments/{id}/validate`. **Note:** `AssetValidationReportOut` returns `resolved_timezone`, `timezone_source`, and `blocking_reasons`, but **not** a pre-activation `first_due_at` preview (`first_due_at` / `next_due_at` are populated upon activation). |
| Step 7 — Validate & Activate | **READY** | `POST /api/v1/pm/assignments/{batch_id}/validate` and `POST /api/v1/pm/assignments/{batch_id}/activate` (`allow_partial_activation: boolean`). Returns `AssignmentBatchDetailOut` with per-asset `validation_status`, `activation_status`, `validation_error`, and `pm_schedule_id`. |

---

## 7. Asset Schedule and Checkpoint Frequency API Status

| Capability | Status | Evidence / Gap |
|---|---|---|
| List & Detail Assignment Batches | **READY** | `GET /api/v1/pm/assignments`, `GET /api/v1/pm/assignments/{batch_id}` (`AssignmentBatchDetailOut` includes `checkpoint_rules`, `batch_assets`, and child `schedules`). |
| Update Draft Batch | **READY** | `PUT /api/v1/pm/assignments/{batch_id}` (atomically propagates common `checkpoint_rules` & `asset_ids` across child schedules). |
| Batch Lifecycle (Pause / Resume / Archive) | **READY** | `POST /api/v1/pm/assignments/{batch_id}/pause`, `/resume` (with D9 catch-up), `/archive`. |
| List & Detail Asset Schedules | **READY** | `GET /api/v1/pm/schedules` (filters: `asset_id`, `assignment_batch_id`, `assignee_type`, `assignee_user_id`, `assignee_team_id`, `status`, `effective_from`, `effective_to`), `GET /api/v1/pm/schedules/{schedule_id}` (`PmScheduleDetailOut` includes `checkpoint_rules` with `first_due_at`, `last_completed_at`, `next_due_at`, `missed_cycles_count`). |
| Per-Schedule Pause / Resume / Archive | **BACKEND GAP** | Batch-level only in current router; no `/schedules/{id}/pause` endpoint. |
| Baseline Adjustment (`POST /api/v1/pm/schedules/{id}/baseline-adjustments`) | **BACKEND GAP** | Listed in `05_FRONTEND_RBAC_API_AND_ACCEPTANCE.md` §8, but **not implemented** in `pm-scheduler` router/services/permissions. |
| Occurrence Actions (Retry, Reissue, Skip) | **READY** | `POST /api/v1/pm/occurrences/{id}/retry-generation`, `/reissue`, `/skip` (Option A). |

---

## 8. Calendar / Agenda Frontend / Backend Status

- **Backend (`GET /api/v1/pm/calendar` & `GET /api/v1/pm/occurrences`):** **READY.**
  - `GET /api/v1/pm/calendar` requires `from_at`, `to_at` (`<= 366` days) and supports `asset_id`, `location_id`, `assignment_batch_id`, `pm_schedule_id`, `assignee_type`, `assignee_user_id`, `assignee_team_id`, `status`, `due_state` (`UPCOMING` / `DUE` / `OVERDUE` / `COMPLETED`), `page`, `page_size` (max `200`).
  - Returns `PmCalendarResponse` (`items: PmCalendarItemOut[]`, `total`, `page`, `page_size`, `total_pages`). Each item explicitly tags `item_type`: `"OCCURRENCE"` (persisted occurrence with `occurrence_id`, `occurrence_code`, `occurrence_status`, `work_order_id`) vs `"SCHEDULED_RULE_DUE"` (persisted active rule `next_due_at`), plus snapshots (`asset_code_snapshot`, `asset_name_snapshot`, `assignee_name_snapshot`, `checklist_template_name_snapshot`, `timezone_snapshot`, `checkpoints[]`).
  - **Minor Filter Gap (`CONTRACT GAP`):** `GET /api/v1/pm/calendar` does **not** accept `checklist_template_id` as a server query filter (though `checklist_template_id` is returned on every `PmCalendarItemOut`).
- **Frontend:** **NOT IMPLEMENTED.** No calendar library (e.g., FullCalendar) is installed in `package.json`; Month / Week / Agenda views should be built with clean Tailwind CSS Grid + `TablePagination` using `Date`/`Intl.DateTimeFormat` and server-provided ISO timestamps (no new unauthorized npm dependencies required).

---

## 9. Work Orders Page Readiness and Actual Endpoint Fields

- **Registered Endpoints (`main-backend/app/modules/work_orders/router.py`):**
  - `GET /api/v1/work-orders`: Filters: `status`, `work_type`, `source_type`, `asset_id`, `location_id`, `pm_occurrence_id`, `pm_schedule_id`, `due_from`, `due_to`, `search`, `page` (`>=1`), `page_size` (`1..200`).
  - `GET /api/v1/work-orders/{work_order_id}`: Returns `WorkOrderDetailOut` (includes `origin` with `origin_snapshot`, `checklist` with `checkpoint_rules_snapshot`, `assignments`, `status_history`).
  - Lifecycle actions (`POST /api/v1/work-orders/{id}/...`): `approve`, `assignments`, `start`, `hold`, `resume`, `completion`, `verification`, `close`, `cancel`.
- **Actual List Fields (`WorkOrderSummaryOut`) & Contract Notes:**
  - Includes: `id`, `work_order_number`, `organization_id`, `title`, `description`, `work_type`, `priority`, `source_type`, `asset_id`, `location_id`, `status`, `requires_verification`, `requires_approval`, `approved_at`, `scheduled_start_at`, `due_at`, `started_at`, `completed_at`, `verified_at`, `closed_at`, `cancelled_at`, `cancellation_reason`, `active_assignment`, `pm_occurrence_id`, `pm_schedule_id`, `pm_assignment_batch_id`, `created_at`, `updated_at`.
  - **Contract Gaps on `GET /api/v1/work-orders`:**
    1. `WorkOrderSummaryOut` returns `asset_id`, `location_id`, and `active_assignment.{user_id, team_id}` **without** resolved `asset_code`, `asset_name`, `location_name`, or `assignee_name` (whereas `WorkOrderDetailOut.origin.origin_snapshot` has snapshots). Frontend adapter can either resolve IDs via cached `assets`/`locations`/`users`/`teams` lookup maps (`READY WITH ADAPTER`) or Core can add lightweight summary snapshots in a future micro-change.
    2. `GET /api/v1/work-orders` has **no `sort_by`/`sort_dir`** query parameters (server orders deterministically; `sortTableItems` can sort the current page client-side) and `PaginatedWorkOrderListResponse` omits `total_pages` (trivially computed as `Math.ceil(total / page_size)` in UI).

---

## 10. Manual Work Order Creation Gap Confirmation

- **Confirmed `BACKEND GAP` (Deferred per Owner Decision):**
  - `main-backend/app/modules/work_orders/router.py` has **no** `POST /api/v1/work-orders` route.
  - `work_orders.create` is not wired to any HTTP creation endpoint; Work Orders in Phase 4 are created exclusively via `CoreWorkOrderCommandConsumer` from PM occurrences (`source_type = PM_OCCURRENCE`, `work_type = PM`, `priority = MEDIUM`).
  - **Phase 6A Rule:** Do **not** render a "Create Work Order" button, modal, or route.

---

## 11. API Endpoint and Response-Field Matrix

| Domain | Method & Path | Request / Query | Response Schema | Permission | Status |
|---|---|---|---|---|---|
| Checklist | `GET /api/v1/checklist-groups` | `search`, `include_inactive` | `ChecklistGroupCatalogListResponse` | `checklists.catalogue.view` | **READY** |
| Checklist | `GET /api/v1/checkpoint-library` | `group_id`, `group_code`, `search`, `validation_state`, `page`, `page_size` | `CheckpointLibraryListResponse` | `checklists.catalogue.view` | **READY** |
| Checklist | `GET /api/v1/checklist-templates` | `search`, `is_active`, `version_state`, `page`, `page_size` | `ChecklistTemplateListResponse` | `checklists.templates.view` | **READY** |
| Checklist | `POST /api/v1/checklist-templates` | `ChecklistTemplateCreateRequest` | `ChecklistTemplateDetailOut` | `checklists.templates.create` | **READY** |
| Checklist | `GET /api/v1/checklist-templates/{id}` | — | `ChecklistTemplateDetailOut` | `checklists.templates.view` | **READY** |
| Checklist | `POST /api/v1/checklist-templates/{id}/retire` | `RetireRequest?` | `ChecklistTemplateDetailOut` | `checklists.templates.retire` | **READY** |
| Checklist | `GET /api/v1/checklist-templates/{id}/versions` | — | `ChecklistTemplateVersionListResponse` | `checklists.templates.view` | **READY** |
| Checklist | `POST /api/v1/checklist-templates/{id}/draft-versions` | `CreateDraftFromPublishedRequest?` | `ChecklistTemplateVersionDetailOut` | `checklists.templates.create` | **READY** |
| Checklist | `GET /api/v1/checklist-templates/{id}/versions/compare` | `from_version_id`, `to_version_id` | `ChecklistTemplateVersionCompareResponse` | `checklists.templates.compare_versions` | **READY** |
| Checklist | `GET /api/v1/checklist-template-versions/{vid}` | — | `ChecklistTemplateVersionDetailOut` | `checklists.templates.view` | **READY** |
| Checklist | `PUT /api/v1/checklist-template-versions/{vid}` | `ChecklistTemplateVersionDraftUpdateRequest` | `ChecklistTemplateVersionDetailOut` | `checklists.templates.update_draft` | **READY** |
| Checklist | `GET /api/v1/checklist-template-versions/{vid}/preview` | — | `ChecklistTemplateVersionPreviewOut` | `checklists.templates.view` | **READY** |
| Checklist | `POST /api/v1/checklist-template-versions/{vid}/publish` | `PublishVersionRequest?` | `ChecklistTemplateVersionDetailOut` | `checklists.templates.publish` | **READY** |
| Checklist | `POST /api/v1/checklist-template-versions/{vid}/retire` | `RetireRequest?` | `ChecklistTemplateVersionDetailOut` | `checklists.templates.retire` | **READY** |
| Checklist | `POST/PUT/DELETE .../groups` & `.../checkpoints` | `TemplateGroup*` / `TemplateCheckpoint*` | `ChecklistTemplateVersionDetailOut` | `checklists.templates.update_draft` | **READY** |
| PM | `POST /api/v1/pm/assignments` | `AssignmentBatchCreateRequest` | `AssignmentBatchDetailOut` | `pm.assignments.create` | **READY** (batch-common rules) |
| PM | `GET /api/v1/pm/assignments` | `status`, `assignee_type`, `assignee_user_id`, `assignee_team_id`, `search`, `page`, `page_size` | `AssignmentBatchListResponse` | `pm.assignments.view` | **READY** |
| PM | `GET /api/v1/pm/assignments/{id}` | — | `AssignmentBatchDetailOut` | `pm.assignments.view` | **READY** |
| PM | `PUT /api/v1/pm/assignments/{id}` | `AssignmentBatchUpdateRequest` | `AssignmentBatchDetailOut` | `pm.assignments.create` | **READY** |
| PM | `POST /api/v1/pm/assignments/{id}/validate` | — | `AssignmentBatchValidationResponse` | `pm.assignments.create` | **READY** (no `first_due_at` preview) |
| PM | `POST /api/v1/pm/assignments/{id}/activate` | `ActivateAssignmentBatchRequest?` | `AssignmentBatchDetailOut` | `pm.assignments.activate` | **READY** |
| PM | `POST /api/v1/pm/assignments/{id}/pause` | — | `AssignmentBatchDetailOut` | `pm.assignments.pause` | **READY** |
| PM | `POST /api/v1/pm/assignments/{id}/resume` | — | `AssignmentBatchDetailOut` | `pm.assignments.resume` | **READY** |
| PM | `POST /api/v1/pm/assignments/{id}/archive` | — | `AssignmentBatchDetailOut` | `pm.assignments.archive` | **READY** |
| PM | `GET /api/v1/pm/schedules` | `asset_id`, `assignment_batch_id`, `assignee_*`, `status`, `effective_from`, `effective_to`, `page`, `page_size` | `PmScheduleListResponse` | `pm.schedules.view` | **READY** |
| PM | `GET /api/v1/pm/schedules/{id}` | — | `PmScheduleDetailOut` | `pm.schedules.view` | **READY** |
| PM | `POST /api/v1/pm/schedules/{id}/baseline-adjustments` | — | — | `pm.assignments.adjust_baseline` | **BACKEND GAP** |
| PM | `GET /api/v1/pm/calendar` | `from_at`, `to_at`, `asset_id`, `location_id`, `assignment_batch_id`, `pm_schedule_id`, `assignee_*`, `status`, `due_state`, `page`, `page_size` | `PmCalendarResponse` | `pm.occurrences.view` | **READY** (no `checklist_template_id` filter) |
| PM | `GET /api/v1/pm/occurrences` | `from_due_at`, `to_due_at`, `asset_id`, `location_id`, `assignment_batch_id`, `pm_schedule_id`, `assignee_*`, `status`, `overdue_only`, `page`, `page_size` | `ScheduleOccurrenceListResponse` | `pm.occurrences.view` | **READY** |
| PM | `GET /api/v1/pm/occurrences/{id}` | — | `ScheduleOccurrenceDetailOut` | `pm.occurrences.view` | **READY** |
| PM | `POST /api/v1/pm/occurrences/{id}/retry-generation` | `OccurrenceActionRequest?` | `ScheduleOccurrenceDetailOut` | `pm.occurrences.retry_generation` | **READY** |
| PM | `POST /api/v1/pm/occurrences/{id}/reissue` | `OccurrenceActionRequest?` | `ScheduleOccurrenceDetailOut` | `pm.occurrences.reissue` | **READY** |
| PM | `POST /api/v1/pm/occurrences/{id}/skip` | `OccurrenceActionRequest?` | `ScheduleOccurrenceDetailOut` | `pm.occurrences.skip` | **READY** |
| PM | `GET /api/v1/pm/diagnostics/evaluator` | — | `PmEvaluatorDiagnosticsOut` | `pm.occurrences.view_scoped` | **READY** |
| Work Orders | `GET /api/v1/work-orders` | `status`, `work_type`, `source_type`, `asset_id`, `location_id`, `pm_occurrence_id`, `pm_schedule_id`, `due_from`, `due_to`, `search`, `page`, `page_size` | `PaginatedWorkOrderListResponse` | `work_orders.read` | **READY WITH ADAPTER** (no names/sort/total_pages) |
| Work Orders | `GET /api/v1/work-orders/{id}` | — | `WorkOrderDetailOut` | `work_orders.read` | **READY** |
| Work Orders | `POST /api/v1/work-orders/{id}/approve|assignments|start|hold|resume|completion|verification|close|cancel` | `WorkOrder*Request` | `WorkOrderDetailOut` | `work_orders.<action>` | **READY** |
| Work Orders | `POST /api/v1/work-orders` | — | — | `work_orders.create` | **BACKEND GAP (Deferred)** |

---

## 12. RBAC and Resource-Scope Analysis

All authorization and visibility checks are enforced authoritatively on the backend using explicit permission codes (never role names):
- **Checklists (`main-backend/app/modules/checklists/permissions.py`):**
  - `checklists.catalogue.view`, `checklists.templates.view`, `checklists.templates.create`, `checklists.templates.update_draft`, `checklists.templates.publish`, `checklists.templates.retire`, `checklists.templates.compare_versions`. (`checklists.catalogue.manage` is reserved; global catalogue is read-only to org users).
- **PM Scheduler (Core migrations `0031`–`0034` + `internal_pm_router.py`):**
  - `pm.assignments.view` / `.view_scoped` / `.create` / `.activate` / `.pause` / `.resume` / `.archive`
  - `pm.schedules.view` / `.view_scoped` / `.manage`
  - `pm.occurrences.view` / `.view_scoped` / `.retry_generation` / `.reissue` / `.skip`
  - Action-only permissions (`resume`, `retry_generation`, `reissue`, `skip`) do **not** expand `ASSIGNED_ONLY` to `ORG_SCOPED`; location-scoped users only see assets within their permitted location tree.
- **Work Orders (`main-backend/app/modules/work_orders/permissions.py`):**
  - `work_orders.read`, `work_orders.assign`, `work_orders.approve`, `work_orders.start`, `work_orders.complete`, `work_orders.verify`, `work_orders.close`, `work_orders.cancel`, `work_orders.update`.
  - Users lacking `WORK_ORDER_SCOPED_VIEW_PERMISSIONS` see only Work Orders assigned to them or their teams (`ASSIGNED_ONLY`).
- **Frontend Role:** `ProtectedRoute` (`requiredPermission`), `useAuthStore().hasPermission(...)`, and `getVisibleNavigation(...)` hide/guard unauthorized routes and action buttons purely for UX, while backend enforces every mutation/query.

---

## 13. PROMETRIX / Adaptive Telemetry Component Reuse Inventory

| Reusable Component / Utility | Path | Phase 6A Reuse |
|---|---|---|
| `AppShell`, `SidebarNavigation`, `Breadcrumbs`, `BackButton` | `src/layouts/AppShell.tsx`, `src/components/navigation/*` | Shell & navigation for all Phase 6A pages |
| `Button`, `Modal`, `ConfirmDialog` | `src/components/ui/{Button,Modal,ConfirmDialog}.tsx` | All CTAs, modals, and publish/retire/pause/archive/skip/cancel confirmations |
| `TablePagination`, `SortableTableHeader`, `sortTableItems` | `src/components/ui/TablePagination.tsx` | Server-paginated tables (templates, batches, schedules, occurrences, work orders) |
| `PagePillTabs` | `src/components/ui/PillNav/PagePillTabs.tsx` | Assignments view switching (`Calendar` / `Agenda` / `Batches` / `Schedules`) |
| `TextField`, `TextareaField`, `SelectField`, `NumberField`, `FormField` | `src/components/forms/*` | Template metadata, checkpoint editor, wizard forms, action reason modals |
| `Alert`, `ToastHost`, `GlobalConfirmDialog` | `src/components/feedback/*` | Validation banners, error alerts, mutation toasts |
| `apiClient`, `queryClient` | `src/lib/axios/client.ts`, `src/app/query-client.ts` | Centralized HTTP + TanStack Query caching & invalidation |
| `assetsApi`, `locationsApi`, `usersApi`, `teamsApi` | `src/lib/api/{assets,locations,users,teams}.api.ts` | Wizard selectors & Work Order list name-resolution adapters |

---

## 14. Exact Proposed Page and Route Structure

| Sidebar Group / Entry | Route | Page Component | Guard Permission |
|---|---|---|---|
| **Preventive Maintenance → Checklist** | `/pm/checklists` | `ChecklistLibraryPage` | `checklists.templates.view` |
| *(nested)* | `/pm/checklists/new` | `ChecklistTemplateCreatePage` | `checklists.templates.create` |
| *(nested)* | `/pm/checklists/:templateId` | `ChecklistTemplateDetailPage` | `checklists.templates.view` |
| *(nested)* | `/pm/checklists/:templateId/versions/:versionId/edit` | `ChecklistDraftBuilderPage` | `checklists.templates.update_draft` |
| *(nested)* | `/pm/checklists/:templateId/versions/:versionId/preview` | `ChecklistVersionPreviewPage` | `checklists.templates.view` |
| *(nested)* | `/pm/checklists/:templateId/compare` | `ChecklistVersionComparePage` | `checklists.templates.compare_versions` |
| **Preventive Maintenance → Assignments** *(Calendar default)* | `/pm/assignments` | `PmAssignmentsCalendarPage` (Calendar Month/Week/Agenda + Batches & Schedules tabs) | `pm.occurrences.view` (or `pm.assignments.view` / `pm.schedules.view`) |
| *(nested)* | `/pm/assignments/new` | `PmAssignmentWizardPage` | `pm.assignments.create` |
| *(nested)* | `/pm/assignments/batches/:batchId` | `PmAssignmentBatchDetailPage` | `pm.assignments.view` |
| *(nested)* | `/pm/assignments/batches/:batchId/edit` | `PmAssignmentWizardPage` (Draft edit mode) | `pm.assignments.create` |
| *(nested)* | `/pm/schedules/:scheduleId` | `PmScheduleDetailPage` | `pm.schedules.view` |
| *(nested)* | `/pm/occurrences/:occurrenceId` | `PmOccurrenceDetailPage` | `pm.occurrences.view` |
| **Preventive Maintenance → Submission History** | *(COMING SOON badge — Phase 6B)* | — | — |
| **Work Orders** *(separate operational entry)* | `/work-orders` | `WorkOrderListPage` | `work_orders.read` |
| *(nested)* | `/work-orders/:workOrderId` | `WorkOrderDetailPage` | `work_orders.read` |

---

## 15. Exact Proposed Frontend File Map

Following `src/features/<feature>/` conventions (`frontend-architecture.md`):

- `web-frontend/src/features/checklists/`:
  - `api/checklists.api.ts`, `api/checklists.keys.ts`
  - `types/checklist.types.ts`, `schemas/checklist.schemas.ts`
  - `hooks/useChecklistsQueries.ts`, `hooks/useChecklistMutations.ts`
  - `components/TemplateStatusBadge.tsx`, `components/GroupNavigatorPanel.tsx`, `components/CheckpointLibraryPickerModal.tsx`, `components/CheckpointEditorRow.tsx`, `components/CustomCheckpointModal.tsx`, `components/ChecklistPreviewRenderer.tsx`, `components/VersionDiffViewer.tsx`
  - `pages/ChecklistLibraryPage.tsx`, `pages/ChecklistTemplateCreatePage.tsx`, `pages/ChecklistTemplateDetailPage.tsx`, `pages/ChecklistDraftBuilderPage.tsx`, `pages/ChecklistVersionPreviewPage.tsx`, `pages/ChecklistVersionComparePage.tsx`
  - `index.ts`
- `web-frontend/src/features/preventive-maintenance/`:
  - `api/pm.api.ts`, `api/pm.keys.ts`
  - `types/pm.types.ts`, `schemas/pm.schemas.ts`
  - `hooks/usePmQueries.ts`, `hooks/usePmMutations.ts`
  - `components/PmStatusBadges.tsx`, `components/CalendarMonthView.tsx`, `components/CalendarWeekView.tsx`, `components/CalendarAgendaView.tsx`, `components/CalendarFilterBar.tsx`, `components/wizard/WizardStepChecklist.tsx`, `components/wizard/WizardStepAssets.tsx`, `components/wizard/WizardStepAssignee.tsx`, `components/wizard/WizardStepScheduleConfig.tsx`, `components/wizard/WizardStepFrequencies.tsx`, `components/wizard/WizardStepPreview.tsx`, `components/wizard/WizardStepActivate.tsx`
  - `pages/PmAssignmentsCalendarPage.tsx`, `pages/PmAssignmentWizardPage.tsx`, `pages/PmAssignmentBatchDetailPage.tsx`, `pages/PmScheduleDetailPage.tsx`, `pages/PmOccurrenceDetailPage.tsx`
  - `index.ts`
- `web-frontend/src/features/work-orders/`:
  - `api/workOrders.api.ts`, `api/workOrders.keys.ts`
  - `types/workOrder.types.ts`, `schemas/workOrder.schemas.ts`
  - `hooks/useWorkOrderQueries.ts`, `hooks/useWorkOrderMutations.ts`
  - `components/WorkOrderStatusBadge.tsx`, `components/WorkOrderFilterBar.tsx`, `components/WorkOrderLifecycleActions.tsx`, `components/WorkOrderAssignModal.tsx`, `components/WorkOrderOriginCard.tsx`, `components/WorkOrderChecklistSnapshotCard.tsx`, `components/WorkOrderHistoryTimeline.tsx`
  - `pages/WorkOrderListPage.tsx`, `pages/WorkOrderDetailPage.tsx`
  - `index.ts`
- Shared wiring updates: `web-frontend/src/config/navigation.ts`, `web-frontend/src/app/router.tsx`.

---

## 16. Backend Contract Gaps Summary

| Item | Classification | Impact & Recommended Resolution |
|---|---|---|
| Per-asset checkpoint frequency overrides (Prompt §6 Step 5 vs Phase 2 Closeout) | **OWNER DECISION** | Backend strictly rejects per-asset overrides (`extra="forbid"`). Keep V1 batch-common wizard in Stage B unless owner explicitly authorizes a Phase 2 backend expansion. |
| `POST /api/v1/pm/schedules/{id}/baseline-adjustments` | **BACKEND GAP** | Omit baseline-adjustment UI in Phase 6A (or add backend endpoint later if required). |
| Per-schedule pause/resume/archive | **BACKEND GAP** | Only batch-level pause/resume/archive exists; expose actions on Batch Detail and link from Schedule Detail. |
| `first_due_at` preview during `POST /api/v1/pm/assignments/{id}/validate` | **CONTRACT GAP** | Validation returns `resolved_timezone` & `timezone_source` only; show server-resolved timezone + rule summary in Step 6 without client-side next-due math. |
| `checklist_template_id` query filter on `GET /api/v1/pm/calendar` | **CONTRACT GAP** | Not exposed as a query param; filter `items` on current page or add optional param later. |
| `WorkOrderSummaryOut` missing display names (`asset_name`, `location_name`, `assignee_name`) & server `sort_by`/`total_pages` | **CONTRACT GAP / READY WITH ADAPTER** | Resolve asset/location/user/team names via cached lookup queries in `WorkOrderListPage` and compute `total_pages` from `total / page_size`. |
| Manual Work Order creation (`POST /api/v1/work-orders`) | **BACKEND GAP (Deferred)** | Explicitly excluded from Phase 6A. |

---

## 17. Proposed UI Implementation Stages (Bounded)

1. **Stage A — Checklist Library & Template Pages:** Library list (search/filter/pagination), Template create, Template detail + version history, Draft two-panel builder (9-group & 119-checkpoint picker, custom checkpoint modal, reorder, `BOOLEAN`/`NUMERIC`/`TEXT`, `is_required`, instructions/unit/expected value), Technician-style Preview, Version Compare, Publish/Retire `ConfirmDialog`s.
2. **Stage B — Assignment Wizard & Schedule Configuration:** 7-step Wizard (`Checklist` → `Assets` → `Technician/Team` → `Schedule Config` → `Common Checkpoint Frequencies & Evidence Policies` → `Preview` → `Validate & Activate` with partial-activation support) + Draft edit mode.
3. **Stage C — Assignment Details, Schedule Details & Calendar/Agenda:** `PmAssignmentsCalendarPage` (Calendar Month/Week/Agenda default + Batches & Schedules views), `PmAssignmentBatchDetailPage` (pause/resume/archive), `PmScheduleDetailPage`, and `PmOccurrenceDetailPage` (retry-generation/reissue/skip + Work Order link).
4. **Stage D — Separate Work Orders Page:** `WorkOrderListPage` (filters, pagination, name-resolution adapter, **no Create button**) and `WorkOrderDetailPage` (PM origin traceability, pinned checklist snapshot, status history, permission-gated lifecycle actions).

---

## 18. Test Strategy

- **Unit & Component Tests (Vitest + React Testing Library + `userEvent`):**
  - Mocked API service layer (`vi.mock`) covering all 4 stages:
    - Checklist: 9-group/119-item picker, zero-frequency enforcement, draft immutability guard, publish/retire `ConfirmDialog`.
    - Assignment Wizard: published-only version guard, `TECHNICIAN` vs `TEAM` mutual exclusion, `TIME_BASED` `1..9999` validation, evidence policy defaults (`DISABLED`), partial activation error display.
    - Calendar/Agenda & Occurrences: `OCCURRENCE` vs `SCHEDULED_RULE_DUE` rendering, server-driven dates (zero client recurrence calculation), Skip/Retry/Reissue actions.
    - Work Orders: permission-gated lifecycle buttons, `ASSIGNED_ONLY` vs scoped visibility, absence of manual creation UI.
    - Navigation & RBAC: `NavigationRegistry` & `ProtectedRoute` checks for all new routes/permissions.
- **Static & Build Gates:** `npm run lint` (`0` errors, `0` warnings), `npm run typecheck` (`0` errors), `npm run build`, and `npm test`.

---

## 19. Risks and Unresolved Owner Decisions

1. **OD-6A.1 (CRITICAL): Step 5 Frequency Model — Batch-Common (Current V1 Backend) vs Per-Asset Overrides (Prompt §6):**
   - Requires explicit confirmation before Stage B: proceed with the existing V1 batch-common frequency + evidence policy configuration UI, or pause to implement per-asset overrides in `pm-scheduler`.
2. **OD-6A.2: Baseline Adjustment & Single-Schedule Pause/Resume:**
   - Confirm whether these remain deferred until a future backend enhancement, keeping Phase 6A strictly frontend-only using existing batch-level controls.
3. **OD-6A.3: Work Orders List Display Names:**
   - Confirm whether frontend cached lookup adapters (`assets`/`locations`/`users`/`teams`) are acceptable for Phase 6A or if Core should add summary name snapshots to `WorkOrderSummaryOut`.

---

## 20. Explicit Read-Only Confirmation

**This audit was strictly read-only.** No source files, tests, routes, API clients, backend services, dependencies, migrations, or database records were modified. Only this audit report (`docs/implementation/PM_PHASE_6A_PLANNER_FRONTEND_READINESS_AUDIT.md`) was created. **Stopping here for owner review and explicit approval before starting Stage A of Phase 6A.**

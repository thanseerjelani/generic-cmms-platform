# MaintOps — Phase 5A: Technician Dashboard & Work Order Execution Readiness Audit

**Audit Type:** Strictly READ-ONLY Architecture & Implementation Readiness Assessment  
**Branch:** `feature/checklist-pm`  
**Base HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Working Tree:** 172 modified/untracked entries (Stages S1–S6 + earlier Checklist/PM work preserved untouched)  
**Migration Heads:** Core `0036 (head)`, PM Scheduler `0007 (head)`  
**Database Writes Performed During Audit:** None  

---

## 1. Executive Summary

MaintOps has completed Stages S1–S6 across `pm-scheduler`, `main-backend`, and `web-frontend`:
- **PM Occurrence & Core Work Order snapshots** (`core.work_orders`, `core.work_order_origins`, `core.work_order_assignments`, `core.work_order_checklists`, `core.work_order_status_history`) are already in place and support **multi-Checklist** bundles (`is_multi_checklist`, `checklist_sources_snapshot`, `checkpoint_rules_snapshot`).
- **Core Work Order RBAC** already isolates `TECHNICIAN` visibility (`assigned_only_user_id` or active `TEAM` membership) from planner/supervisor scoped visibility (`WORK_ORDER_SCOPED_VIEW_PERMISSIONS`), and enforces `requires_approval` and `requires_verification` policies before advancing PM recurrence.
- **What is missing for Phase 5 (Technician Dashboard & Execution):**
  1. No Core persistence tables or APIs exist yet for **checkpoint execution responses** (`BOOLEAN`, `NUMERIC`, `TEXT` values, actor, timestamps, draft vs submitted state, remarks).
  2. `core.work_order_checklists.checkpoint_rules_snapshot` is immutable JSONB and must **not** be mutated to store execution answers; a dedicated relational table (e.g. `core.work_order_checkpoint_responses`) keyed by `(work_order_id, template_checkpoint_id, checklist_template_version_id)` or `occurrence_checkpoint_rule_id` is required.
  3. **No external object storage provider** (S3/MinIO/local volume) is configured in `main-backend` or `docker-compose.yml` today. Existing `FileManagementService` (`core.file_objects` + `core.file_contents`) stores binaries in PostgreSQL `BYTEA` and `magic_bytes.py` does **not** yet support video formats (`.mp4`, `.webm`, `.mov`). An owner decision on external storage (e.g. MinIO/S3 vs local volume) is required before implementing evidence upload.
  4. `OperatorDashboardSection.tsx` is still a static M13/M14/M16 placeholder; no technician execution screen exists yet.

---

## 2. Starting Git State

- **Active branch:** `feature/checklist-pm`
- **HEAD commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **`git status --short` count:** `172` entries (all Stage S1–S6 work preserved).
- **Alembic heads:** Core `0036 (head)`, PM Scheduler `0007 (head)`.

---

## 3. S6 Close-Out Findings

### 3.A Outdated Frontend Test (`web-frontend/tests/unit/pm-assignments.test.tsx`)
- **Verified issue:** Line 231 asserts:
  ```ts
  expect(screen.getByText(/Multi-Checklist selection active \(2 Checklists\)/i)).toBeInTheDocument();
  ```
- **Why it is obsolete:** In Stage S3, multi-Checklist Assignment Batch activation was enabled, and `AssignCheckpointsModal.tsx` removed the old pre-S3 warning banner that blocked multi-Checklist activation. Notice lines 232–233 in the same test still check `Assign (2)` disabled / `Save Draft (2)` enabled or vice versa.
- **Recommended test-only fix:** Remove the obsolete `Multi-Checklist selection active (2 Checklists)` banner assertion and verify the current S3-enabled multi-Checklist button/selection behavior directly, without restoring the removed UI banner.

### 3.B Work Order Date-Filter Contract
- **Traced end-to-end (Verified):**
  1. `web-frontend/src/features/work-orders/pages/WorkOrdersPage.tsx` (lines 114–115, 357–360): UI label is `"Due:"` (`aria-label="Due from"` / `"Due to"`), sending `due_from: "${dueFrom}T00:00:00Z"` and `due_to: "${dueTo}T23:59:59Z"`.
  2. `web-frontend/src/features/work-orders/api/workOrders.api.ts` (lines 28–29): forwards `due_from` and `due_to` query params.
  3. `main-backend/app/modules/work_orders/router.py` (lines 62–65), `service.py`, and `repository.py` (lines 179–186): expose **both** `due_from`/`due_to` (filtering `WorkOrder.due_at`) **and** `created_from`/`created_to` (filtering `WorkOrder.created_at`).
- **Conclusion:** There is **no** bug or mismatch in the date-filter contract — the user-facing `"Due:"` filter genuinely filters `WorkOrder.due_at` via `due_from`/`due_to`. *(Minor UX note: `${dueFrom}T00:00:00Z` assumes UTC day boundaries rather than the organization's local timezone.)*

### 3.C Isolated Browser Verification Readiness (`cmms_test`)
To run live browser walkthroughs against `cmms_test` without touching `generic_cmms` or `generic_cmms_v1`:
1. Start an isolated `main-backend` uvicorn instance on a non-conflicting port (e.g. `18000`) with `DATABASE_URL` / `ASYNC_DATABASE_URL` pointing to `cmms_test` and `RABBITMQ_VHOST=/cmms_test` (or a dedicated test vhost).
2. Start an isolated `pm-scheduler` uvicorn instance on e.g. `18001` pointing to `cmms_test`.
3. Point a temporary Vite dev proxy (or env override `VITE_API_BASE_URL` / temporary local proxy port) at `18000`/`18001` while leaving the Docker Compose stack (`8000`/`8001`/`8080`/`generic_cmms_v1`) untouched.
4. Seed disposable test users/assets/Work Orders in `cmms_test` and clean up after verification.

---

## 4. Existing Core Work Order & Permission Architecture

### 4.1 Models (`main-backend/app/modules/work_orders/models/work_order.py`)
Owned strictly by `main-backend` in schema `core`:
- `core.work_orders`: `id`, `work_order_number` (`WO-000001`), `organization_id`, `title`, `description`, `work_type` (`PM`, `CBM`, `PDM`, `CORRECTIVE`, `BREAKDOWN`, `EMERGENCY`, `INSPECTION`), `priority` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`), `source_type` (`MANUAL`, `WORK_REQUEST`, `PM_OCCURRENCE`, `CBM_ALARM`, `PDM_PREDICTION`, `INSPECTION`, `EMERGENCY`), `asset_id`, `location_id`, `status`, `requires_verification`, `requires_approval`, `approved_at`, `scheduled_start_at`, `due_at`, `started_at`, `completed_at`, `verified_at`, `closed_at`, `cancelled_at`, `cancellation_reason`, `completion_notes`, `verification_notes`, `closure_notes`.
- `core.work_order_origins`: links `work_order_id` to `pm_occurrence_id`, `pm_schedule_id`, `pm_assignment_batch_id`, `idempotency_key`.
- `core.work_order_assignments`: single active (`is_active = TRUE`) primary `USER` (`user_id`) or `TEAM` (`team_id`) assignment.
- `core.work_order_checklists`: immutable snapshot (`is_multi_checklist`, `checklist_sources_snapshot`, `checkpoint_rules_snapshot`, `timezone_snapshot`).
- `core.work_order_status_history`: append-only lifecycle audit log (`from_status`, `to_status`, `action`, `actor_user_id`, `actor_system`, `reason`, `correlation_id`, `created_at`).

### 4.2 Lifecycle States (`enums.py`)
`OPEN` → `ASSIGNED` → `IN_PROGRESS` ↔ `ON_HOLD` → `COMPLETED` → (`VERIFIED` if `requires_verification = TRUE`) → `CLOSED`; or `CANCELLED` (from non-terminal states).

### 4.3 Permissions (`permissions.py` & migrations `0002` / `0034`)
- `work_orders.read`, `work_orders.create`, `work_orders.update`, `work_orders.assign`, `work_orders.approve`, `work_orders.start`, `work_orders.complete`, `work_orders.verify`, `work_orders.close`, `work_orders.cancel`.
- `WORK_ORDER_SCOPED_VIEW_PERMISSIONS` = `{assign, approve, verify, close, cancel, update}`.
- Seeded roles:
  - `TECHNICIAN`: `work_orders.read`, `work_orders.start`, `work_orders.complete` (NO scoped-view permission → `ASSIGNED_ONLY` visibility).
  - `SUPERVISOR` / `MANAGER`: hold scoped-view + action permissions (`assign`, `approve`, `verify`, `close`, `cancel`, `update`).
  - `ADMIN`: does **not** have `work_orders.*` permissions by default unless explicitly granted via RBAC.

---

## 5. Technician & Team Assignment Visibility Rules (Verified)

In `WorkOrderService._resolve_user_scope`, `_get_authorized_work_order`, and `WorkOrderRepository.list_work_orders`:
1. **Direct Technician assignment:** When `has_scoped_view = False`, `assigned_only_user_id = user.id` matches active `WorkOrderAssignment` rows where `assignee_type = 'USER'` and `user_id = user.id`.
2. **Team membership visibility:** `_resolve_user_scope` queries `TeamMembership.team_id` joined to `Team` where `Team.organization_id == user.organization_id` and `Team.status == 'ACTIVE'`. `assigned_only_team_ids` grants read/start/complete access to any Work Order whose active assignment is `assignee_type = 'TEAM'` and `team_id IN user_team_ids`.
3. **Location & Organization boundaries:** All queries filter by `WorkOrder.organization_id == user.organization_id` and (if the user has restricted location scopes) `WorkOrder.location_id.in_(scoped_location_ids)`. Unauthorized access returns `404` (`WorkOrderNotFoundError`).
4. **Confirmed Authorization Gap for Phase 5:**
   - Currently, `start_work_order` and `complete_work_order` check `require_assigned_if_unscoped=True`, which means a `SUPERVISOR`/`MANAGER` (who has `has_scoped_view=True`) can start/complete an unassigned or someone else's Work Order if they also hold `work_orders.start`/`work_orders.complete`. We should decide whether Phase 5 response-saving / submission should allow any authorized `work_orders.complete` user with location access, or restrict checkpoint submission strictly to the assigned Technician / Team member (plus optional Supervisor override).

---

## 6. Checklist Snapshot & Checkpoint Identity Analysis (Verified)

Each `NormalizedCheckpointRuleInput` item stored in `core.work_order_checklists.checkpoint_rules_snapshot` (JSONB array) contains:
- **Identity & Provenance:**
  - `occurrence_checkpoint_rule_id` (UUID)
  - `schedule_checkpoint_rule_id` (UUID)
  - `checklist_template_id` (UUID)
  - `checklist_template_version_id` (UUID)
  - `checklist_template_code` (str)
  - `checklist_template_name` (str)
  - `checklist_version_number` (int)
  - `template_checkpoint_id` (UUID)
  - `checkpoint_code` (str)
- **Definition Snapshot:**
  - `prompt` (str), `instructions` (str | None)
  - `response_type`: `BOOLEAN`, `NUMERIC`, or `TEXT` (verified in `app/modules/checklists/enums.py` → `CheckpointResponseType`)
  - `is_required` (bool — mapped from `is_required_snapshot`)
  - `unit` (str | None), `expected_value` (str | None)
  - `display_order` (int)
- **Schedule & Evidence Policy Snapshot:**
  - `frequency_type` (`TIME_BASED`), `interval_value` (int), `interval_unit` (`DAY`/`WEEK`/`MONTH`/`YEAR`), `rule_due_at` (datetime)
  - `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`: each `Literal["DISABLED", "OPTIONAL", "REQUIRED"]`

**Unambiguous Checkpoint Key inside a Work Order:**
Because one Work Order can contain checkpoints from **multiple** published Checklist versions (`is_multi_checklist = True`), the authoritative unique key per checkpoint execution row inside a Work Order is:
`(work_order_id, occurrence_checkpoint_rule_id)` — or `(work_order_id, checklist_template_version_id, template_checkpoint_id)` for non-PM Work Orders where `occurrence_checkpoint_rule_id` might be synthetic/null. Using `checkpoint_key` / `(work_order_id, checklist_template_version_id, template_checkpoint_id)` works uniformly for both PM and future manual Work Orders, while also storing `occurrence_checkpoint_rule_id` (nullable UUID) for direct PM traceability.

---

## 7. Proposed Execution-Response Persistence Model

Do **not** mutate `core.work_order_checklists.checkpoint_rules_snapshot`. Add a dedicated Core-owned table `core.work_order_checkpoint_responses`:
- `id`: UUID PK
- `organization_id`: UUID FK → `core.organizations.id`
- `work_order_id`: UUID FK → `core.work_orders.id` (ON DELETE CASCADE)
- `work_order_checklist_id`: UUID FK → `core.work_order_checklists.id`
- `occurrence_checkpoint_rule_id`: UUID nullable (provenance reference, no cross-schema FK)
- `checklist_template_id`: UUID not null
- `checklist_template_version_id`: UUID not null
- `template_checkpoint_id`: UUID not null
- `checkpoint_code_snapshot`: String(64) not null
- `response_type_snapshot`: String(20) not null (`BOOLEAN`, `NUMERIC`, `TEXT`)
- `boolean_value`: Boolean nullable
- `numeric_value`: Numeric(18, 6) nullable (or Double Precision)
- `text_value`: Text nullable
- `remarks`: Text nullable
- `status`: String(20) not null (`DRAFT`, `SUBMITTED`)
- `responded_by_user_id`: UUID FK → `core.users.id` nullable
- `responded_at`: DateTime(tz) nullable
- `submitted_at`: DateTime(tz) nullable
- `version`: Integer not null default 1 (optimistic concurrency lock for concurrent draft saves)
- `created_at`, `updated_at`: DateTime(tz)

**Unique Constraint:**
`UNIQUE (work_order_id, checklist_template_version_id, template_checkpoint_id)` — prevents duplicate response rows for the same checkpoint in a Work Order and enables safe idempotent upsert (`PUT`).

---

## 8. Required Checkpoint & Submission Validation (Backend-Authoritative)

1. **Draft Save (`PUT /api/v1/work-orders/{id}/execution/responses`):**
   - Allowed only when `wo.status == 'IN_PROGRESS'`. Rejected with `409 Conflict` if `OPEN`/`ASSIGNED`/`ON_HOLD`/`COMPLETED`/`VERIFIED`/`CLOSED`/`CANCELLED`.
   - Validates every `(checklist_template_version_id, template_checkpoint_id)` exists in `wo.checklist.checkpoint_rules_snapshot`.
   - Type-validates values against `response_type`:
     - `BOOLEAN`: `boolean_value` is `bool` (`numeric_value` & `text_value` must be null).
     - `NUMERIC`: `numeric_value` is finite decimal/number (`boolean_value` & `text_value` must be null).
     - `TEXT`: non-empty trimmed `text_value` when provided (`boolean_value` & `numeric_value` must be null).
2. **Submission / Completion (`POST /api/v1/work-orders/{id}/execution/submit` or enhanced `complete`):**
   - Requires `wo.status == 'IN_PROGRESS'` (returns `409` on duplicate submission or terminal states).
   - **Compulsory check (`is_required == True`):** Every required checkpoint in `checkpoint_rules_snapshot` must have a valid, non-null typed response row.
   - **Evidence check:** For every checkpoint in `checkpoint_rules_snapshot`:
     - If `photo_evidence_policy == 'REQUIRED'`, at least 1 active `PHOTO` evidence attachment must exist for that checkpoint.
     - If `video_evidence_policy == 'REQUIRED'`, at least 1 active `VIDEO` evidence attachment must exist.
     - If `document_evidence_policy == 'REQUIRED'`, at least 1 active `DOCUMENT` evidence attachment must exist.
   - **Disabled evidence guard:** Uploads for any media type whose policy is `DISABLED` must be rejected with `422` / `400`.
   - On validation failure, return structured `422` listing exact missing/invalid checkpoints and missing evidence types; do **not** transition the Work Order to `COMPLETED`.

---

## 9. Evidence Storage & Upload Architecture

### 9.1 Verified Current Repository State
- `main-backend/app/modules/attachments/` (`FileObject`, `FileContent`, `FileManagementService`) stores file metadata in `core.file_objects` and raw bytes in `core.file_contents` (**PostgreSQL `BYTEA`**), with `DEFAULT_MAX_FILE_SIZE = 20 MB` and SHA-256 checksums.
- `main-backend/app/modules/attachments/utils/magic_bytes.py` currently permits **only** `.pdf`, `.png`, `.jpg`, `.jpeg`, `.docx`, `.xlsx`. **Video formats (`.mp4`, `.webm`, `.mov`) are NOT supported**, and **no S3/MinIO/filesystem object storage provider** exists in `main-backend` or `docker-compose.yml`.

### 9.2 Proposed Evidence Model (`core.work_order_checkpoint_evidence`)
- `id`: UUID PK
- `organization_id`: UUID FK → `core.organizations.id`
- `work_order_id`: UUID FK → `core.work_orders.id` (ON DELETE CASCADE)
- `checklist_template_version_id`: UUID not null
- `template_checkpoint_id`: UUID not null
- `evidence_type`: String(16) not null (`PHOTO`, `VIDEO`, `DOCUMENT`)
- `file_object_id`: UUID FK → `core.file_objects.id` nullable (if using `FileObject` metadata)
- `storage_provider`: String(32) not null (e.g. `S3_MINIO`, `LOCAL_FS`, or `POSTGRES_BYTEA`)
- `storage_url` / `object_key`: Text not null (external object key or URL reference)
- `file_name`, `content_type`, `file_size_bytes`, `checksum_sha256`
- `uploaded_by_user_id`: UUID FK → `core.users.id`
- `created_at`: DateTime(tz)

### 9.3 Storage Integration Options (Owner Decision Required)
- **Option 1 (Recommended — Matches accepted external storage direction):** Add a `minio` (S3-compatible) service to `deployments/docker-compose/local/docker-compose.yml` + a `StorageBackend` adapter in `main-backend` (`boto3` / presigned or streamed upload via `main-backend` to keep auth/magic-byte validation server-authoritative). PostgreSQL stores only the `storage_url`/`object_key` and metadata; binaries live in MinIO/S3. Supports large video files without bloating PostgreSQL.
- **Option 2 (Local Filesystem Volume):** Store binaries on a mounted Docker volume (`/var/lib/maintops/evidence/...`) behind `StorageBackend` if S3/MinIO cannot be added right now.
- **Option 3 (Temporary BYTEA for Photo/Document only):** Reuse `core.file_objects`/`core.file_contents` for Photo/Document only — **not viable for Video** without size caps and DB bloat.

Regardless of option, extend `magic_bytes.py` with video signature checks (`ftyp` MP4/MOV, EBML WebM) and strict per-type size limits (e.g., Photo 10 MB, Document 20 MB, Video 100 MB).

---

## 10. Proposed Lifecycle Integration

Reuse existing Core `WorkOrderStatus` and transition methods (`start_work_order`, `hold_work_order`, `resume_work_order`, `complete_work_order`, `verify_work_order`, `close_work_order`, `cancel_work_order`) with **zero new status enum values**:
1. Technician opens `ASSIGNED` (or `OPEN`) Work Order → clicks **Start Work** (`POST /start` → `IN_PROGRESS`, sets `started_at`).
2. While `IN_PROGRESS`: Technician saves partial checkpoint responses (`DRAFT`) and uploads evidence (`PHOTO`/`VIDEO`/`DOCUMENT`) at any time without completing the Work Order.
3. Technician clicks **Submit & Complete** (`POST /execution/submit` or `POST /complete` with checklist validation):
   - Backend validates all required checkpoints + required evidence policies.
   - Marks response rows `SUBMITTED` (`submitted_at = now()`) and delegates to `complete_work_order` (`IN_PROGRESS` → `COMPLETED`, sets `completed_at`, records `status_history`).
4. **PM Recurrence Preservation:**
   - If `requires_verification = TRUE`: `COMPLETED` does **not** emit a PM completion event; Supervisor/Manager must still call `POST /verify` (`VERIFIED` → emits `work_order.pm_verified.v1`).
   - If `requires_verification = FALSE`: Manager/Supervisor calls `POST /close` (`CLOSED` → emits `work_order.pm_closed.v1`).
   - `CANCELLED` continues to emit `work_order.pm_cancelled.v1` and never advances recurrence.
5. Once status is `COMPLETED`, `VERIFIED`, `CLOSED`, or `CANCELLED`, all response saves and evidence uploads/deletions are rejected (`409 Conflict` — immutable execution record).

---

## 11. Technician Dashboard & Execution Screen UX Structure

### A. Technician Dashboard (`OperatorDashboardSection.tsx` + `/my-work-orders` or Dashboard integration)
- Replace the 3 planned M13/M14/M16 placeholders in `OperatorDashboardSection.tsx` with live TanStack Query cards & queue driven by `GET /api/v1/work-orders` (which automatically scopes `TECHNICIAN` users to direct + team assignments):
  - Summary KPI strip: **Assigned / Ready to Start**, **In Progress**, **On Hold**, **Overdue**.
  - Filterable queue: Search, Status (`ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`, `COMPLETED`), Priority, Assignment Type (`Direct` vs `Team`), Due/Overdue highlight.
  - Primary action button per row/card: **Start** / **Continue Execution** / **View** → navigates to `/work-orders/:workOrderId/execute` (or dedicated execution tab/view on Work Order).

### B. Work Order Execution Screen (`/work-orders/:workOrderId/execute`)
- **Header:** WO Number, Status Badge, Asset Code & Name, Assigned Tech/Team, Due Date, Lifecycle buttons (`Start`, `Put On Hold`, `Resume`, `Submit & Complete`).
- **Progress Bar:** `X / Y Required Checkpoints Answered`, `Z Required Evidence Pending`.
- **Multi-Checklist Grouped Sections:** Group `checkpoint_rules_snapshot` by `(checklist_template_version_id, checklist_template_name, checklist_version_number)` ordered by `display_order` so multi-Checklist provenance is unmistakable.
- **Per-Checkpoint Controls:**
  - `BOOLEAN` → Yes / No segmented toggle (`min-h-[44px]` touch target on `< lg`).
  - `NUMERIC` → numeric input with `font-mono tabular-nums`, unit label, and expected value hint.
  - `TEXT` → textarea/text input.
  - `Compulsory` badge when `is_required == true`.
  - Remarks input (collapsible/inline).
  - Policy-driven Evidence uploaders (`Photo`, `Video`, `Document`) rendered when policy is `OPTIONAL` or `REQUIRED`, hidden/disabled when `DISABLED`.
- **State Behavior:**
  - `OPEN`/`ASSIGNED`: Read-only preview + prominent **Start Work Order** CTA (required before answering).
  - `IN_PROGRESS`: Interactive controls + **Save Draft** + **Submit & Complete** (blocks with inline validation summary if compulsory checkpoints or required evidence are missing).
  - `ON_HOLD`: Read-only with **Resume Work** CTA.
  - `COMPLETED`/`VERIFIED`/`CLOSED`/`CANCELLED`: Read-only execution summary showing submitted answers and attached evidence.

---

## 12. Required API Changes (`main-backend` Core only)

Reuse existing `GET /api/v1/work-orders`, `GET /api/v1/work-orders/{id}`, and lifecycle endpoints (`/start`, `/hold`, `/resume`, `/verify`, `/close`, `/cancel`). Add only:
1. `GET /api/v1/work-orders/{work_order_id}/execution` — returns Work Order detail + snapshot + saved `responses` + `evidence` + computed `completeness` summary (missing required checkpoints/evidence).
2. `PUT /api/v1/work-orders/{work_order_id}/execution/responses` — batch upsert draft responses while `IN_PROGRESS`.
3. `POST /api/v1/work-orders/{work_order_id}/execution/evidence` — multipart upload for `PHOTO` / `VIDEO` / `DOCUMENT` tied to `(checklist_template_version_id, template_checkpoint_id)`.
4. `GET /api/v1/work-orders/{work_order_id}/execution/evidence/{evidence_id}/download` — authorized binary/redirect download.
5. `DELETE /api/v1/work-orders/{work_order_id}/execution/evidence/{evidence_id}` — allowed only while `IN_PROGRESS`.
6. `POST /api/v1/work-orders/{work_order_id}/execution/submit` — validates completeness + evidence policies, marks responses `SUBMITTED`, and transitions `IN_PROGRESS` → `COMPLETED` atomically.

*(PM Scheduler requires zero changes and must not write to Core execution tables.)*

---

## 13. Suggested Migration Design (Not Applied)

New additive Core Alembic migration `0037_work_order_checkpoint_execution_and_evidence.py` (`down_revision = "0036"`):
- Create `core.work_order_checkpoint_responses` with FK to `core.work_orders`, `core.work_order_checklists`, `core.organizations`, `core.users`, and `UNIQUE (work_order_id, checklist_template_version_id, template_checkpoint_id)`.
- Create `core.work_order_checkpoint_evidence` with FK to `core.work_orders`, `core.organizations`, `core.users` (and optional `file_object_id`).
- Keep `0001`–`0036` completely immutable.

---

## 14. Test & Browser-Verification Plan

- **Backend (`cmms_test` + isolated test storage):**
  - Direct Technician vs Team-member visibility & IDOR (`404` on other org / unassigned / inactive team).
  - Multi-Checklist checkpoint response upsert, duplicate-key prevention, optimistic version conflict.
  - Type validation (`BOOLEAN`, `NUMERIC`, `TEXT`) and `is_required` enforcement on submit.
  - Evidence policy enforcement (`DISABLED` rejected, `OPTIONAL` accepted, `REQUIRED` blocks submit until uploaded) for Photo, Video, Document.
  - Lifecycle immutability (`COMPLETED`, `VERIFIED`, `CLOSED`, `CANCELLED` reject edits/uploads) + verification-required PM recurrence preservation.
- **Frontend (Vitest + RTL):**
  - `OperatorDashboardSection` Technician queue + filters + empty/error states.
  - `WorkOrderExecutionPage` grouped multi-Checklist rendering, `BOOLEAN`/`NUMERIC`/`TEXT` inputs, draft save, missing required validation banner, evidence policy upload controls, and read-only terminal states.
  - Fix obsolete banner assertion in `web-frontend/tests/unit/pm-assignments.test.tsx`.
- **Browser Walkthrough:** Against isolated `cmms_test` backend/PM ports (`18000`/`18001`).

---

## 15. Existing Implementation Reusable in Phase 5

- `WorkOrderService._resolve_user_scope` & `_get_authorized_work_order` (direct + team + location RBAC).
- `WorkOrderRepository.list_work_orders` (`assigned_only_user_id`, `assigned_only_team_ids`).
- `WorkOrderService.start_work_order`, `hold_work_order`, `resume_work_order`, `complete_work_order`.
- `workOrdersApi` (`list`, `getById`, `start`, `hold`, `resume`, `complete`, `verify`, `close`, `cancel`), `WorkOrderStatusBadge`, `WorkOrderLifecycleTimeline`.
- `FileManagementService` & `magic_bytes.py` (as validation/hash foundation).

---

## 16. Confirmed Gaps & Risks

1. **No external object storage or video support yet** in `main-backend` / `docker-compose.yml`.
2. **Supervisor/Manager execution boundary:** `start`/`complete` currently allow any `WORK_ORDER_SCOPED_VIEW_PERMISSIONS` holder with location scope to execute even if not assigned.
3. **S6 `pm-assignments.test.tsx` line 231** has an obsolete banner assertion.
4. **UTC day-boundary assumption** in `WorkOrdersPage.tsx` `due_from`/`due_to` date picker (`T00:00:00Z`).

---

## 17. Proposed Phased Implementation Sequence

1. **Stage 5.0 (Close-out cleanup):** Fix `pm-assignments.test.tsx` line 231.
2. **Stage 5.1 (Backend Persistence & Storage Foundation):** Migration `0037`, `StorageBackend` + video magic-byte support, `work_order_checkpoint_responses` & `work_order_checkpoint_evidence` models/repos.
3. **Stage 5.2 (Backend Execution APIs & Validation):** `/execution`, `/execution/responses`, `/execution/evidence`, `/execution/submit` + full `cmms_test` test suite.
4. **Stage 5.3 (Frontend Technician Dashboard & Execution UI):** `OperatorDashboardSection` live queue + `WorkOrderExecutionPage` + Vitest tests + isolated `cmms_test` browser walkthrough.

---

## 18. Owner Decisions Required Before Implementation

1. **OD-5.1 — Evidence Binary Storage Backend:** Approve adding **MinIO (S3-compatible)** to Docker Compose + `StorageBackend` abstraction (or specify **Local Filesystem** volume) so Photo/Video/Document binaries are stored externally with URL/object-key metadata in PostgreSQL.
2. **OD-5.2 — Video Size & Format Limits:** Confirm permitted video formats (e.g. `.mp4`, `.webm`, `.mov`) and max file size (e.g. `100 MB` video, `10 MB` photo, `20 MB` document).
3. **OD-5.3 — Supervisor/Manager Execution Override:** Should checkpoint response saving and submission be restricted **strictly** to the assigned Technician / Team members, or may Supervisors/Managers with `work_orders.complete` also submit on behalf of a team?
4. **OD-5.4 — Completion Flow:** Should `POST /execution/submit` atomically validate + submit + transition `IN_PROGRESS` → `COMPLETED` in one action, while `POST /complete` (for PM/checklist WOs) enforces the same execution validation?

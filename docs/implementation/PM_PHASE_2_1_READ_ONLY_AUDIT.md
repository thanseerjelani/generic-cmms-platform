# MaintOps — Phase 2.1 Read-Only Technical Audit
## Compulsory Checkpoints & Assignment-Level Evidence Requirements

- **Project:** MaintOps — Generic CMMS Platform
- **Repository Root:** `D:\Thanseer\generic-cmms-platform`
- **Audit Date:** 2026-12-09
- **Active Branch / Base Commit:** `feature/checklist-pm` at `1218ced` (`fix(locations): resolve LocationTreeNode JSX and typecheck errors`, plus uncommitted Phase 1, Phase 1 Closeout, Phase 2, and Phase 2 Closeout changes in `main-backend`, `pm-scheduler`, `infrastructure/nginx`, `deployments/docker-compose`, and `docs/implementation`)
- **Audit Mode:** **STRICTLY READ-ONLY** — Zero source, migration, test, configuration, architecture, or database changes made.
- **Target Deliverable Location:** `docs/implementation/PM_PHASE_2_1_READ_ONLY_AUDIT.md` (existing established implementation documentation directory alongside `PM_PHASE_1_IMPLEMENTATION_REPORT.md` and `PM_PHASE_2_IMPLEMENTATION_REPORT.md`)

---

## Classification Legend

| Label | Meaning |
|---|---|
| **VERIFIED IMPLEMENTED** | Confirmed directly in source code, migrations, schemas, and/or existing tests |
| **PARTIALLY IMPLEMENTED** | Backend/storage layers exist in part, but end-to-end validation, tests, or UI are incomplete |
| **DOCUMENTED ONLY** | Described in architecture specs/docs, with no implementation in code |
| **NOT IMPLEMENTED** | Absent from code, schemas, migrations, routes, and UI |
| **CONFLICTING** | Current implementation or constraint conflicts with an approved requirement or target capability |
| **UNVERIFIED** | Insufficient runtime evidence in this read-only pass (documented explicitly where applicable) |

---

## 1. Executive Summary

**Overall Phase 2.1 Readiness:** **READY FOR BOUNDED BACKEND + UI DESIGN APPROVAL, WITH KEY CONSTRAINTS TO RESOLVE**

Phase 1 (Checklist Catalogue, Templates & Immutable Versions) and Phase 2 (PM Scheduler Assignment Batches, Asset-Level Schedules & Batch-Common Time Based Rules) provide a clean, well-isolated backend foundation for Phase 2.1, **but Frontend Checklist/PM modules do not exist yet (empty scaffolds only)** and **no evidence policy fields exist anywhere in the codebase**.

### Key Findings at a Glance

1. **Feature A — Compulsory Checkpoints (`is_required`):**
   - **Backend Data Model & Propagation:** **VERIFIED IMPLEMENTED** across `core.checklist_template_checkpoints.is_required` (`NOT NULL DEFAULT TRUE`), Core Pydantic schemas, SHA-256 publish hashing, version diffing, draft-from-published cloning, Core `/internal/pm/validate-assignment` snapshots, and both PM tables (`pm.assignment_batch_checkpoint_rules.is_required_snapshot` and `pm.schedule_checkpoint_rules.is_required_snapshot`).
   - **Gaps (`PARTIALLY IMPLEMENTED`):**
     - `pm-scheduler` activation consistency check (`_evaluate_batch_against_core`) verifies `(frequency_type, interval_value, interval_unit)` parity between batch rules and child asset schedule rules, **but ignores `is_required_snapshot`**.
     - `add_checkpoint_to_draft_group` audit metadata omits `is_required`.
     - Existing tests define `is_required=False` inputs in fixtures/creates, **but do not assert end-to-end `is_required` preservation across publish, clone, diff, batch creation, schedule propagation, or draft updates**.
     - Frontend Checklist Builder UI (`web-frontend/src/features/checklists/`) is **NOT IMPLEMENTED** (no "Compulsory checkpoint" control exists).
     - Execution-time answer validation (`BOOLEAN false` / `NUMERIC 0` valid vs empty invalid) is intentionally deferred to **Phase 5** (`work_orders/` & execution engine do not exist yet).

2. **Feature B — Assignment-Level Evidence Configuration (Photo, Video, Document):**
   - **NOT IMPLEMENTED** across `main-backend`, `pm-scheduler`, and `web-frontend`. Zero evidence policy columns, enums, schemas, or UI controls exist today.
   - **Recommended Persistence Design:** Add an `EvidenceRequirementPolicy` enum (`DISABLED | OPTIONAL | REQUIRED`) in `pm-scheduler` and add **three explicit non-nullable `VARCHAR(16)` columns with `CHECK` constraints** (`photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`, default `'DISABLED'`) to **both** `pm.assignment_batch_checkpoint_rules` (authoritative batch-level source) and `pm.schedule_checkpoint_rules` (instantiated asset-level copy). This matches the exact normalized structure of `frequency_type`/`interval_value`/`interval_unit`/`is_required_snapshot` and preserves existing Phase 2 batch-common multi-asset semantics without per-asset overrides.

3. **Feature C — Shared File Storage (`core.file_objects`, `core.file_contents`, `FileManagementService`):**
   - **PARTIALLY IMPLEMENTED / CONFLICTING FOR VIDEO EVIDENCE:**
     - Shared PostgreSQL **BYTEA** storage (`core.file_objects` + `core.file_contents`) and `FileManagementService` exist in `main-backend/app/modules/attachments/` with SHA-256 hashing, `SELECT ... FOR UPDATE` locking, cross-module `is_file_referenced(...)` orphan cleanup, and magic-byte validation.
     - **Critical Gaps for Future Execution (Phase 5):**
       1. **Zero Video Support:** `magic_bytes.py` (`ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".docx", ".xlsx"}`) and `DocumentService` (`ALLOWED_EXTENSION_TO_TYPE`) support **zero video extensions/MIME types** (`.mp4`, `.mov`, `.webm`, etc.) and miss modern mobile photo formats (`.webp`, `.heic`).
       2. **20 MB / 25 MB BYTEA & Nginx Ceiling:** `FileManagementService` caps uploads at `20 MB` (`DEFAULT_MAX_FILE_SIZE`) and `infrastructure/nginx/nginx.conf` caps `client_max_body_size` at `25m`, with full-buffer `await file.read()` / `Response(content=data)` in memory (no HTTP `Range` streaming).
       3. **`app/modules/attachments/router.py` is unimplemented** (`# TODO: Define router for attachments.`); all existing attachment downloads authorize strictly via parent entity routers (`assets`, `locations`, `inventory`).
       4. **`DocumentService` bypasses magic-byte validation:** `/api/v1/documents` writes `FileObject`/`FileContent` directly with `50 MB` limit and extension-only checks rather than `FileManagementService`.

4. **Frontend Checklist Builder & Assignment Wizard:**
   - **NOT IMPLEMENTED:** Both `web-frontend/src/features/checklists/` and `web-frontend/src/features/preventive-maintenance/` contain only `.gitkeep`, `README.md`, and empty `index.ts` stubs. Neither module is registered in `web-frontend/src/app/router.tsx`, and `web-frontend/src/config/navigation.ts` lists them only as disabled `status: 'planned'` items (`M11`, `M16`).

---

## 2. Git and Repository Baseline

- **Branch:** `feature/checklist-pm`
- **Latest Commit (`HEAD`):** `1218ced` (`fix(locations): resolve LocationTreeNode JSX and typecheck errors`)
- **Uncommitted Working Tree State (Pre-existing from accepted Phase 1 + Phase 2):**
  - **Core (`main-backend`) Alembic Script Head (`alembic heads`):** `0032 (head)` (`0030_checklist_catalogue_and_templates.py` → `0031_pm_assignment_permissions.py` → `0032_pm_scoped_view_permissions.py`).
  - **PM Scheduler (`pm-scheduler`) Alembic Script Head (`alembic heads`):** `0002 (head)` (`0001_pm_assignment_batches_and_schedules.py` → `0002_pm_batch_common_checkpoint_rules.py`).
  - **Gateway & Compose:** `infrastructure/nginx/conf.d/default.conf` routes `/api/v1/pm/` to `pm-scheduler:8000` ahead of `/api/v1/` (`main-backend:8000`); `deployments/docker-compose/local/docker-compose.yml` wires both services without `JWT_SECRET` in `pm-scheduler`.
  - **Untouched / Empty Feature Scaffolds:**
    - `main-backend/app/modules/work_orders/` (scaffolds only)
    - `main-backend/app/integrations/object_storage/` (`.gitkeep` + `README.md` only)
    - `web-frontend/src/features/checklists/` (empty folder scaffold only)
    - `web-frontend/src/features/preventive-maintenance/` (empty folder scaffold only)

---

## 3. Current Phase 1 Implementation Findings (`main-backend/app/modules/checklists/`)

| Component / Capability | Status | Evidence & Notes |
|---|---|---|
| Global Catalogue (`core.checklist_group_catalog`, `core.checkpoint_library_items`) | **VERIFIED IMPLEMENTED** | 9 groups & 119 checkpoints seeded idempotently in `0030_checklist_catalogue_and_templates.py`; strictly read-only to org users (`router.py:64-105`); zero `is_required`, zero `frequency`, and zero `evidence_*` columns in `models/catalogue.py`. |
| Template Identity (`core.checklist_templates`) | **VERIFIED IMPLEMENTED** | `models/template.py:45-144`; org-scoped (`organization_id`), server-generated immutable `CHK-000001` (`code_generator.py`), `is_active`, `current_published_version_id`. |
| Version Lifecycle (`core.checklist_template_versions`) | **VERIFIED IMPLEMENTED** | `models/template.py:146-265`; `DRAFT` → `PUBLISHED` → `RETIRED`; partial unique index enforces at most 1 `DRAFT` per template; `CHECK` enforces `content_hash` + `published_at` when `PUBLISHED`; immutability enforced in `_require_mutable_draft_version` (`template_service.py:553-577`). |
| Version Groups & Checkpoints (`core.checklist_template_groups`, `core.checklist_template_checkpoints`) | **VERIFIED IMPLEMENTED** | `models/template.py:267-448`; response types restricted via DB `CHECK` and `CheckpointResponseType` enum to `BOOLEAN`, `NUMERIC`, `TEXT`; includes `is_required BOOLEAN NOT NULL DEFAULT TRUE`. |
| Template CRUD, Publish, Clone Draft, Retire & Diff APIs | **VERIFIED IMPLEMENTED** | `router.py:110-518` & `template_service.py`; write schemas (`schemas/template.py`) use `ConfigDict(extra="forbid")` rejecting frequency/scheduling/WO fields; SHA-256 `compute_version_content_hash` (`template_service.py:95-131`) includes `is_required`. |
| Checklist Permissions (`0030`) | **VERIFIED IMPLEMENTED** | `permissions.py` seeds 8 `checklists.*` codes (`catalogue.{view,manage}`, `templates.{view,create,update_draft,publish,retire,compare_versions}`). Execution permissions are intentionally absent. |
| Frontend Checklist Builder UI | **NOT IMPLEMENTED** | `web-frontend/src/features/checklists/` contains no React pages, hooks, or API clients. |

---

## 4. Current Phase 2 Implementation Findings (`pm-scheduler` + Core Internal API)

| Component / Capability | Status | Evidence & Notes |
|---|---|---|
| Core Internal PM Auth & Validation (`POST /internal/pm/authorize`, `POST /internal/pm/validate-assignment`) | **VERIFIED IMPLEMENTED** | `main-backend/app/modules/checklists/internal_pm_router.py:419-722`; protected by `X-Internal-Service-Key`; enforces live JWT, active user/org, exact permission, explicit scoped-view `visibility_scope` (`0032`: `pm.assignments.view_scoped`, `pm.schedules.view_scoped`, zero `users.read` proxy), active team IDs, location asset scope, published-only template snapshot (with `is_required`), active Technician/Team (with active member), and 3-tier IANA timezone cascade. |
| PM Schema Isolation (`pm` schema & `public.alembic_version_pm`) | **VERIFIED IMPLEMENTED** | `pm-scheduler/migrations/env.py` + `app/database/alembic_filters.py`; zero cross-service FKs to `core.*`; `PmBase.metadata` isolated to 5 `pm.*` tables. |
| Authoritative Batch-Level Common Rules (`pm.assignment_batch_checkpoint_rules`) | **VERIFIED IMPLEMENTED** | Added in `0002_pm_batch_common_checkpoint_rules.py` & `models/assignment.py:479-575`; `UNIQUE(assignment_batch_id, template_checkpoint_id)`; stores common `TIME_BASED` frequency rules once per batch (`DAY|WEEK|MONTH|YEAR`, `1..9999`), plus `is_required_snapshot`. Per-asset override `assets` payload rejected via `extra="forbid"` (`schemas/assignment.py:60-121`). |
| Multi-Asset Expansion & Independent Schedules (`pm.pm_schedules`, `pm.schedule_checkpoint_rules`) | **VERIFIED IMPLEMENTED** | `assignment_service.py:345-606`; N selected `asset_ids` create 1 `AssignmentBatch` + `K` `AssignmentBatchCheckpointRule` rows + N `AssignmentBatchAsset` links + N `PmSchedule` rows (each with own `PMS-*` code & asset timezone) + `N×K` `ScheduleCheckpointRule` copies. |
| Atomic Draft Sync, Validation, Activation & Lifecycle | **VERIFIED IMPLEMENTED** | `assignment_service.py:610-1280`; `PUT /assignments/{id}` atomically updates batch + child schedules with rollback on error; `POST /activate` checks `SELECT ... FOR UPDATE`, live Core revalidation, child rule consistency (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`), all-or-nothing / explicit partial activation, pause propagation, and non-destructive archive. |
| Frontend PM Assignments / Calendar / Wizard UI | **NOT IMPLEMENTED** | `web-frontend/src/features/preventive-maintenance/` contains no UI code. |

---

## 5. Compulsory Checkpoint (`is_required`) End-to-End Audit

Trace of all 17 checkpoints requested in Section 4.3:

| # | Layer / Workflow Stage | Status | Exact Code / Schema Evidence & Gap Analysis |
|---|---|---|---|
| 1 | **Database Model (Core)** | **VERIFIED IMPLEMENTED** | `ChecklistTemplateCheckpoint.is_required` (`main-backend/app/modules/checklists/models/template.py:400-405`, `Boolean, nullable=False, default=True, server_default=text("TRUE")`), also defaulted in `__init__` (`line 447`). |
| 2 | **Database Migration (Core)** | **VERIFIED IMPLEMENTED** | `0030_checklist_catalogue_and_templates.py:560-564` creates `core.checklist_template_checkpoints.is_required BOOLEAN NOT NULL DEFAULT TRUE`. Note: `core.checkpoint_library_items` has NO `is_required` (matches design: compulsory status is template-level, not catalogue-level). |
| 3 | **Pydantic Schemas (Core)** | **VERIFIED IMPLEMENTED** | `DraftCheckpointInput.is_required: bool = True` (`schemas/template.py:64`), `TemplateCheckpointAddRequest.is_required: bool = True` (`line 155`), `TemplateCheckpointUpdateRequest.is_required: bool | None = None` (`line 180`), `ChecklistTemplateCheckpointOut.is_required: bool` (`line 261`), `ChecklistVersionPreviewCheckpointOut.is_required: bool` (`line 374`). |
| 4 | **Template Creation API** | **VERIFIED IMPLEMENTED** | `POST /api/v1/checklist-templates` creates empty V1 DRAFT; checkpoints added in subsequent draft calls with `is_required`. |
| 5 | **Checklist Update APIs (Bulk & Granular)** | **PARTIALLY IMPLEMENTED** | `PUT /checklist-template-versions/{id}` (`template_service.py:916,945`), `POST .../checkpoints` (`line 1237`), and `PUT .../checkpoints/{cp_id}` (`lines 1300,1311-1312,1330`) all persist `is_required`. **Minor Gap:** `add_checkpoint_to_draft_group` audit log metadata (`lines 1257-1264`) omits `"is_required": new_cp.is_required`, whereas `update_checkpoint_in_draft_group` logs `"is_required"` in `before`/`after`. |
| 6 | **Template Retrieval & Preview APIs** | **VERIFIED IMPLEMENTED** | `_serialize_checkpoint` (`template_service.py:392`) and `preview_version` (`line 774`) return `is_required` on `GET /checklist-template-versions/{id}` and `/preview`; `build_version_comparison` (`line 288`) detects `is_required` diffs in `/versions/compare`. |
| 7 | **Template Version Cloning (`CreateDraftFromPublished`)** | **VERIFIED IMPLEMENTED** | `create_draft_from_published` (`template_service.py:1689`) explicitly copies `is_required=src_cp.is_required` to the new `DRAFT` version. |
| 8 | **Template Version Publishing & Immutability** | **VERIFIED IMPLEMENTED** | `compute_version_content_hash` (`template_service.py:118`) hashes `"is_required": cp.is_required`; `publish_version` sets `state='PUBLISHED'` and locks edits via `_require_mutable_draft_version` (`lines 553-577`). |
| 9 | **Published Version Export to PM (`Internal API`)** | **VERIFIED IMPLEMENTED** | `POST /internal/pm/validate-assignment` (`internal_pm_router.py:151,513`) exports `is_required=cp.is_required` inside `PmCheckpointSnapshotOut`; `pm-scheduler` deserializes it in `CoreCheckpointSnapshot.is_required` (`client.py:56`). |
| 10 | **Assignment Batch Creation** | **VERIFIED IMPLEMENTED** | `create_assignment_batch` (`assignment_service.py:479`) snapshots `is_required_snapshot=cp_snap.is_required` onto `pm.assignment_batch_checkpoint_rules` (no client override permitted). |
| 11 | **Batch Checkpoint Rule Persistence** | **VERIFIED IMPLEMENTED** | `pm.assignment_batch_checkpoint_rules.is_required_snapshot` (`0002:55-60`, `assignment.py:536-541`) + `_serialize_batch_checkpoint_rule` (`assignment_service.py:127`) exposes `is_required_snapshot` on `GET /api/v1/pm/assignments/{id}`. |
| 12 | **Batch Draft Updates** | **VERIFIED IMPLEMENTED** | `update_assignment_batch` deletes/recreates batch rules (`assignment_service.py:689-701`) and refreshes kept/added asset rules (`lines 756-770`) using fresh Core `cp_snap.is_required`. Note: Because assignment pins a specific `checklist_template_version_id` (immutable `PUBLISHED` version), editing a newer template draft/v2 never mutates an existing assignment's rules! |
| 13 | **Batch Activation & Consistency Guard** | **PARTIALLY IMPLEMENTED** | `activate_assignment_batch` (`assignment_service.py:1049-1097`) calls `_evaluate_batch_against_core` (`lines 858-928`), **which currently checks `(frequency_type, interval_value, interval_unit)` parity ONLY** and **does NOT compare `is_required_snapshot`** between `pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules`! |
| 14 | **Asset-Level PM Schedule Creation** | **VERIFIED IMPLEMENTED** | `_create_asset_schedule_and_link` (`assignment_service.py:576-582`) instantiates child `ScheduleCheckpointRule` copies per asset carrying `is_required_snapshot`. |
| 15 | **Asset-Level Checkpoint Rule Persistence** | **VERIFIED IMPLEMENTED** | `pm.schedule_checkpoint_rules.is_required_snapshot` (`0001:393-397`, `assignment.py:430-435`) + `_serialize_rule` (`assignment_service.py:151`) exposes `is_required_snapshot` on `GET /api/v1/pm/schedules/{id}` and list/detail endpoints. |
| 16 | **Schedule Synchronization** | **VERIFIED IMPLEMENTED** | `update_assignment_batch` replaces all kept assets' `ScheduleCheckpointRule` rows and populates newly added assets uniformly; failed updates roll back cleanly (`lines 822-826`). |
| 17 | **Execution Enforcement & Frontend UI & Tests** | **NOT IMPLEMENTED / PARTIALLY TESTED** | Frontend Checklist Builder toggle is missing (`web-frontend/src/features/checklists/` empty); Phase 5 execution validation (`BOOLEAN false` & `NUMERIC 0` valid, empty/null rejected when `is_required=True`) is intentionally deferred (`work_orders/` empty); tests lack explicit assertions verifying `is_required=False` preservation across publish, clone, diff, batch creation, and child schedule expansion. |

---

## 6. Evidence Configuration Audit (Feature B)

- **Overall Classification:** **NOT IMPLEMENTED**
- Audited all models, migrations, schemas, services, routers, and UI directories:
  - `main-backend/app/modules/checklists/` & `0030`–`0032`: Zero evidence columns/enums (correct — template catalogue and templates must NOT own assignment-level evidence policies).
  - `pm-scheduler/app/modules/preventive_maintenance/` & `0001`–`0002`: Zero evidence policy columns (`photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`) on `AssignmentBatchCheckpointRule` or `ScheduleCheckpointRule`, zero evidence enums in `enums.py`, zero fields in `CheckpointRuleConfigInput`, `AssignmentBatchCheckpointRuleOut`, or `ScheduleCheckpointRuleOut`.
  - `web-frontend/src/features/preventive-maintenance/`: Empty scaffold; no Assignment Wizard or evidence selector UI exists.

---

## 7. Database and Schema Ownership Analysis

### Current Owned Schemas and Tables

| Service | Schema & Version Table | Current Tables Verified |
|---|---|---|
| `main-backend` | `core` (`public.alembic_version`, head `0032`) | `checklist_group_catalog` (9 rows), `checkpoint_library_items` (119 rows), `checklist_templates`, `checklist_template_versions`, `checklist_template_groups`, `checklist_template_checkpoints` (`is_required`), `file_objects`, `file_contents`, `documents`, `document_assets`, `asset_attachments`, `location_attachments`, plus `inventory.material_documents` |
| `pm-scheduler` | `pm` (`public.alembic_version_pm`, head `0002`) | `assignment_batches`, `assignment_batch_checkpoint_rules` (`is_required_snapshot`), `assignment_batch_assets`, `pm_schedules`, `schedule_checkpoint_rules` (`is_required_snapshot`), plus sequences `pm.assignment_batch_code_seq`, `pm.schedule_code_seq` |

### Why Explicit Columns on Both PM Rule Tables Is the Cleanest Evidence Persistence Model

We evaluated three storage options against the actual codebase (`assignment.py`, `0001`, `0002`, `assignment_service.py`):

1. **Option 1 (Recommended): Three explicit non-nullable enum-constrained columns on BOTH `pm.assignment_batch_checkpoint_rules` AND `pm.schedule_checkpoint_rules`:**
   - `photo_evidence_policy VARCHAR(16) NOT NULL DEFAULT 'DISABLED' CHECK (photo_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED'))`
   - `video_evidence_policy VARCHAR(16) NOT NULL DEFAULT 'DISABLED' CHECK (video_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED'))`
   - `document_evidence_policy VARCHAR(16) NOT NULL DEFAULT 'DISABLED' CHECK (document_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED'))`
   - **Strengths:** Mirrors `frequency_type`/`interval_value`/`interval_unit`/`is_required_snapshot` directly on the exact same batch-level and asset-schedule-level rows; enforces valid policy values at PostgreSQL `CHECK` constraint level; avoids `JOIN` overhead on schedule/rule reads and Phase 3 due-evaluation queries; makes batch-to-schedule consistency verification a direct 1:1 tuple comparison; zero JSON schema drift.
   - **Tradeoff:** Adding a brand-new 4th evidence modality in V2+ would require another additive column migration. Since V1 fixes evidence modalities to Photo, Video, and Document, explicit columns are strongly superior.
2. **Option 2 (Rejected): JSONB column `evidence_policy JSONB`:**
   - Harder to enforce strict key/value domain invariants in PostgreSQL `CHECK` constraints, inconsistent with existing scalar columns (`frequency_type`, `interval_unit`, `is_required_snapshot`), and less ergonomic for Phase 3 immutable rule snapshotting.
3. **Option 3 (Rejected): Normalized child table `pm.*_evidence_policies (rule_id, evidence_type, requirement_mode)`:**
   - Introduces 3× row multiplication across both batch and schedule levels (two extra tables, extra `selectinload`, uniqueness constraints per modality, complex diff sync during `PUT /assignments/{id}`) for a fixed 3-attribute value object.

---

## 8. Migration Impact Assessment

Because applied migrations (`0030`, `0031`, `0032` in Core; `0001`, `0002` in PM) are strictly immutable, **Phase 2.1 requires ONLY additive PM migration `0003` (and zero Core schema changes for Features A & B)**:

| Item | Specification |
|---|---|
| **Owning Service / Schema** | `pm-scheduler` / PostgreSQL schema `pm` (`public.alembic_version_pm`) |
| **Proposed Migration File** | `pm-scheduler/migrations/versions/0003_pm_checkpoint_evidence_policies.py` (`down_revision = "0002"`) |
| **Target Tables** | 1. `pm.assignment_batch_checkpoint_rules`<br>2. `pm.schedule_checkpoint_rules` |
| **Columns Added to Each Table** | - `photo_evidence_policy VARCHAR(16) NOT NULL DEFAULT 'DISABLED'`<br>- `video_evidence_policy VARCHAR(16) NOT NULL DEFAULT 'DISABLED'`<br>- `document_evidence_policy VARCHAR(16) NOT NULL DEFAULT 'DISABLED'` |
| **Check Constraints** | `CHECK (<col> IN ('DISABLED', 'OPTIONAL', 'REQUIRED'))` on all 6 columns (`ck_assignment_batch_cp_rules_*` & `ck_schedule_checkpoint_rules_*`) |
| **Indexes** | None required for V1 (always accessed via existing `assignment_batch_id` / `pm_schedule_id` indexes). |
| **Backfill Behavior** | `server_default=sa.text("'DISABLED'")` safely backfills any existing Phase 2 draft/active rows with zero downtime and zero nullability violations; downgrade drops only the 6 constraints and 6 columns cleanly. |
| **Alembic Isolation** | Verified `pm-scheduler/migrations/env.py` uses `include_name`/`include_object` filtering strictly to `schema == "pm"`. Core tables cannot be touched. |
| **Core Migrations Needed?** | **None for Phase 2.1.** `core.checklist_template_checkpoints.is_required` (`0030`) and `core.permissions` (`0030`, `0031`, `0032`) already cover template authoring and PM assignment permissions (`pm.assignments.create`, `pm.assignments.view`, `pm.assignments.view_scoped`, etc.). Any attachment/video support changes to `core.file_objects` or `magic_bytes.py` belong to execution/upload enablement (Phase 5 or an explicit File Storage sub-task). |

> **Note:** Check `pm.schedule_checkpoint_rules` table definition (`0001` + `assignment.py`) and `pm.assignment_batch_checkpoint_rules` (`0002`): neither table requires new FKs or changes to `pm.assignment_batches` or `pm.pm_schedules`.

---

## 9. Backend API and Service Analysis

### Changes Required for Phase 2.1

1. **`main-backend` Checklists (`app/modules/checklists/`):**
   - Already supports `is_required` across creation, bulk/granular updates, publishing, cloning, comparing, previewing, and exporting in `/internal/pm/validate-assignment`.
   - **Recommended polish:** Include `"is_required": new_cp.is_required` in `add_checkpoint_to_draft_group` audit metadata (`template_service.py:1257-1264`).
2. **`pm-scheduler` Preventive Maintenance (`app/modules/preventive_maintenance/`):**
   - **`enums.py`:** Add `class EvidencePolicy(str, Enum): DISABLED = "DISABLED"; OPTIONAL = "OPTIONAL"; REQUIRED = "REQUIRED"`.
   - **`models/assignment.py`:** Add the 3 mapped columns + `CheckConstraint`s on both `AssignmentBatchCheckpointRule` and `ScheduleCheckpointRule`.
   - **`schemas/assignment.py`:**
     - Add `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy` (typed as `EvidencePolicy`, **either defaulted to `DISABLED` or explicitly required on `CheckpointRuleConfigInput` — see Unresolved Decision #1 below**) to:
       - `CheckpointRuleConfigInput` (batch create & update inputs, still `extra="forbid"`)
       - `AssignmentBatchCheckpointRuleOut`
       - `ScheduleCheckpointRuleOut`
       - `CheckpointRuleValidationOut` (optional readback during validation)
   - **`services/assignment_service.py`:**
     - Copy the 3 evidence policies in `_create_batch_checkpoint_rules` AND `_create_schedule_checkpoint_rules` uniformly from `rule_input` (never allowing per-asset overrides).
     - Serialize them in `_serialize_batch_checkpoint_rule` and `_serialize_rule`.
     - **Fix rule-consistency comparison in `_evaluate_batch_against_core` (`lines 858-928`):** Expand expected/actual comparison tuple from `(frequency_type, interval_value, interval_unit)` to `(frequency_type, interval_value, interval_unit, is_required_snapshot, photo_evidence_policy, video_evidence_policy, document_evidence_policy)` so ANY divergence across child schedules (including `is_required_snapshot` or any evidence policy) blocks activation with `409 PM_ASSIGNMENT_RULE_INCONSISTENCY`.

---

## 10. Frontend Checklist Builder Analysis (`web-frontend/`)

### Actual Current State
- **Directory `web-frontend/src/features/checklists/`:** **NOT IMPLEMENTED** — contains only empty folders (`api`, `components`, `hooks`, `pages`, `schemas`, `types`, `utils`) + `README.md` + `index.ts`.
- **Routing (`web-frontend/src/app/router.tsx`):** Zero `/checklists*` routes exist.
- **Navigation (`web-frontend/src/config/navigation.ts:195-204`):** Contains only planned placeholder `{ id: 'planned-checklists-inspections', title: 'Checklists & Inspections', status: 'planned', badge: 'M11', roles: ['MANAGER', 'SUPERVISOR', 'TECHNICIAN'] }`.

### Available Reusable Frontend Foundations (Verified Implemented)
- **HTTP Client:** `src/lib/axios/client.ts` (`apiClient` with `baseURL = '/api/v1'`, Bearer token injection, silent cookie refresh queue).
- **Caching:** TanStack Query v5 (`@tanstack/react-query`) using feature query-key factories (`<feature>.keys.ts`).
- **Forms & Validation:** `react-hook-form` + `zod` + `@hookform/resolvers/zod` + shared form inputs in `src/components/forms/`.
- **UI Primitives & Design System (Adaptive Telemetry):** `Button.tsx`, `Modal.tsx`, `ConfirmDialog.tsx`, `Alert.tsx`, `AppShell.tsx`, Tailwind v3 semantic tokens (`bg-card`, `border-border`, `text-destructive`, `bg-warning/10`, `font-mono tabular-nums`), `lucide-react` icons.
- **Auth & Permission Guards:** `ProtectedRoute` + `useAuthStore().hasPermission(...)` using exact permission codes (`checklists.templates.view`, `checklists.templates.create`, `checklists.templates.update_draft`, `checklists.templates.publish`, `checklists.templates.retire`, `checklists.templates.compare_versions`).

### Exact Design & Placement for "Compulsory checkpoint"
- When building `web-frontend/src/features/checklists/` (under `Preventive Maintenance -> Checklist` in `navigation.ts` per `05_FRONTEND_RBAC_API_AND_ACCEPTANCE.md`), each checkpoint card/row in the Draft Template Builder editor (`CheckpointEditorRow` / `AddCheckpointModal`) must render:
  - Response type selector (`BOOLEAN`, `NUMERIC`, `TEXT`) — explicit selection required, no auto-inference.
  - **`Compulsory checkpoint` checkbox / toggle** bound to `is_required: boolean` (default `true` matching `DraftCheckpointInput` and `TemplateCheckpointAddRequest`), accompanied by an explicit semantic badge (`Required` vs `Optional` — non-color-only badge with icon/text) in read-only Published/Preview/Diff views.
  - Strict disabled/read-only presentation whenever `version.state !== 'DRAFT'` or `!template.is_active` or caller lacks `checklists.templates.update_draft`.

---

## 11. Frontend Assignment Wizard Analysis (`web-frontend/`)

### Actual Current State
- **Directory `web-frontend/src/features/preventive-maintenance/`:** **NOT IMPLEMENTED** — contains only empty `.gitkeep` folders + `README.md` + `index.ts`.
- **Routing (`web-frontend/src/app/router.tsx`):** Zero `/preventive-maintenance*` or `/pm*` routes exist.
- **Navigation (`web-frontend/src/config/navigation.ts:268-275`):** Contains only planned placeholder `{ id: 'planned-preventive-maintenance', title: 'Preventive Maintenance', status: 'planned', badge: 'M16', roles: ['MANAGER'] }`. Notice this planned entry does not yet match the approved 3-child sidebar (`Preventive Maintenance -> Checklist | Assignments (Calendar default) | Submission History`) or `ADMIN`/`SUPERVISOR`/`TECHNICIAN` permission-based visibility.
- **Gateway Compatibility:** `apiClient` (`baseURL: '/api/v1'`) calling `/pm/assignments` resolves to `/api/v1/pm/assignments`, which `infrastructure/nginx/conf.d/default.conf:88-112` already proxies cleanly to `pm-scheduler:8000` on the same origin.

### Recommended UI Placement for Assignment-Level Evidence Configuration
In the future Assignment Wizard (`web-frontend/src/features/preventive-maintenance/`), keep **Template Properties**, **Asset/Assignee Selection**, **Frequency**, and **Evidence Policies** visually distinct while reinforcing the V1 batch-common rule:
- **Step 1 — Template & Assets:** Select Published Checklist Template Version (`GET /api/v1/checklist-templates`, `.../versions/{id}`), select multiple Assets (`asset_ids`), choose primary Technician OR Team, and set `effective_start_date`.
- **Step 2 — Common Checkpoint Rules (Frequency & Evidence):**
  - Top banner explicitly states: *"This checkpoint selection, frequency, and evidence configuration applies uniformly to all N selected assets in this batch. Create a separate batch for machines needing different rules."*
  - Table/list of checkpoints from the selected published template version showing read-only template attributes (`code`, `prompt`, `response_type`, and read-only badge `Compulsory` / `Optional` from `is_required` — clearly non-editable here because it belongs to the Checklist Template).
  - For each included checkpoint (`checkbox`):
    - **Time Based Frequency:** `interval_value` (1–9999) + `interval_unit` (`DAY | WEEK | MONTH | YEAR`), with optional "Bulk apply to selected checkpoints" helper that populates the batch-level rows identically.
    - **Evidence Requirements (3 compact segmented controls or dropdowns per row):**
      - **Photo:** `Disabled` | `Optional` | `Required`
      - **Video:** `Disabled` | `Optional` | `Required`
      - **Document:** `Disabled` | `Optional` | `Required`
      - Visual cue/icon + non-color label (`Disabled` muted, `Optional` info/neutral, `Required` warning/primary) matching Adaptive Telemetry density.
- **Step 3 — Validate & Activate:** Shows per-asset live validation outcomes (`POST /api/v1/pm/assignments/{id}/validate`), summary of common rules, and explicit all-or-nothing vs partial activation confirmation (`ConfirmDialog`).

---

## 12. Shared File-Storage Analysis (`main-backend/app/modules/attachments/` & `documents/`)

Detailed investigation of sections 6 & 6.1:

| Aspect | Verified Repository Reality | Evidence |
|---|---|---|
| **Storage Mechanism** | PostgreSQL **BYTEA** (`core.file_objects` metadata + `core.file_contents.binary_data` 1:1 `ON DELETE CASCADE`). Zero external S3/MinIO client (`app/integrations/object_storage/` is empty `.gitkeep`). | `attachments/models/file_object.py:19-78`, migration `0008_locations_and_file_storage.py` |
| **Shared Service** | `FileManagementService` (`store_file`, `lock_file` with `FOR UPDATE`, `get_file_metadata`, `get_file_content`, `is_file_referenced`, `delete_file`, audit logs `DOCUMENT_UPLOADED`/`DOCUMENT_DELETED`). | `attachments/services/file_service.py:22-138`, `repositories/file_repository.py:16-175` |
| **HTTP Attachment Router** | `app/modules/attachments/router.py` contains only `# TODO: Define router for attachments.` — **not mounted**. Upload/download/detach live inside domain routers (`assets`, `locations`, `inventory`, `documents`). | `attachments/router.py:1`, `assets/router.py:629-733`, `inventory/router.py:666-770` |
| **Validation & Limits (`FileManagementService`)** | `magic_bytes.py`: **20 MB max**, strict magic-byte & OpenXML ZIP structure validation, executable (`MZ`, `\x7fELF`, `#!`) & macro (`.docm`, `.xlsm`) rejection. **Allowed extensions:** `.pdf`, `.png`, `.jpg`, `.jpeg`, `.docx`, `.xlsx` ONLY. | `attachments/utils/magic_bytes.py:15-165` |
| **Document Management Parallel Path (`documents/`)** | `/api/v1/documents` + `/documents/bulk` (`DocumentService`) has `documents.{read,create,update,delete}` (`0020`). Uses extension-only whitelist (`.pdf`, `.csv`, `.docx`, `.json`, `.txt`, `.epub`, `.jpeg`, `.jpg`, `.png`, `.xlsx`, `.xls`) up to **50 MB**, **bypassing** `FileManagementService` magic-byte checks and `audit_logs`! `DocumentAsset` links documents to Assets. | `documents/service.py:28-58,147-206`, `documents/router.py:86-354`, `documents/models/document.py` |
| **Nginx Body Limit** | `client_max_body_size 25m;` globally in `http {}` (`nginx.conf:24`), duplicated in `/api/v1/` (`default.conf:138`, not set in `/api/v1/pm/` which inherits `25m`). Note: `documents/service.py` 50 MB limit cannot pass Nginx's 25 MB limit without raising `client_max_body_size`! | `infrastructure/nginx/nginx.conf:24`, `default.conf:138` |
| **Authorization & Ownership** | `core.file_objects` has **NO `organization_id` column** (`models/file_object.py:19-43`). Cross-org access is guarded via `uploaded_by_user_id -> User.organization_id` AND parent entity tables (`core.assets`, `core.documents`, `inventory.material_documents`) during module endpoint execution (`_assert_asset_in_scope`, `get_material_in_org`). | `assets/services/asset_service.py:1082-1139`, `inventory/repositories/relationship_repository.py:204-245` |
| **Shared Deletion Protection** | `FileRepository.is_file_referenced(...)` (`file_repository.py:86-155`) checks 4 tables (`core.asset_attachments`, `core.location_attachments`, `core.documents`, `inventory.material_documents`) before purging an unreferenced `FileObject`. | `file_repository.py:99-155` |
| **Frontend Upload Pattern** | Reusable patterns exist: `AssetDocumentsSection.tsx` (<=20 MB, single upload/attach-existing/inline-preview/detach) and `UploadDocumentModal.tsx` (drag-and-drop multi-file queue). | `web-frontend/src/features/assets/components/details/AssetDocumentsSection.tsx`, `features/documents/components/dialogs/UploadDocumentModal.tsx` |

### Verdict on Reusing Shared Storage for Future Phase 5 Evidence

Can `FileManagementService` + `core.file_objects` support Photo / Video / Document checkpoint evidence?
- **Photos (`.jpg`, `.jpeg`, `.png`):** **YES** (ready today via `FileManagementService`; consider adding `.webp` / `.heic` mobile camera formats in Phase 5 if needed).
- **Documents (`.pdf`, `.docx`, `.xlsx`, plus `.csv`/`.txt` if needed):** **YES** via `FileManagementService`.
- **Videos (e.g. `.mp4`, `.mov`, `.webm`):** **CONFLICTING / NOT READY TODAY.** Three blockers must be resolved before Phase 5 (not needed in Phase 2.1 metadata configuration, but essential to decide now):
  1. `magic_bytes.py` rejects all video extensions (`ALLOWED_EXTENSIONS` has none) and lacks ISO-BMFF (`ftyp` for `.mp4`/`.mov`) / EBML (`.webm`) magic-byte signatures.
  2. `20 MB` (`FileManagementService`) and `25 MB` (Nginx `client_max_body_size`) + `BYTEA` in-memory `await file.read()` / `Response(content=data)` with no HTTP `Range` support will fail or cause memory pressure for even short phone videos (10–30s 1080p clips easily reach 20–60 MB).
- **Future Execution Linking Contract (`Phase 5`):**
  - Reuse `core.file_objects` + `FileManagementService` (do NOT create a separate file-storage table).
  - Add Core join table `core.checklist_response_attachments` (`id`, `organization_id`, `response_id -> core.checklist_execution_responses.id CASCADE`, `file_object_id -> core.file_objects.id RESTRICT/CASCADE`, `evidence_type IN ('PHOTO','VIDEO','DOCUMENT')`, `caption`, `sort_order`, `created_at`) — supporting **multiple attachments per checkpoint response** categorized by evidence modality!
  - Register `core.checklist_response_attachments` inside `FileRepository.is_file_referenced(...)` so deleting an attachment never purges a `FileObject` still referenced elsewhere.
  - Enforce **attachment download/upload authorization exclusively through the parent Work Order / Checklist Execution route** (`GET/POST /api/v1/work-orders/{wo_id}/checklist-execution/responses/{resp_id}/evidence`) using Core's WO assignee, team membership, location scope, and org isolation — reusing the exact security pattern proven in `assets` and `inventory`.

---

## 13. Authorization and Security Analysis

| Requirement | Status | Evidence & Assessment |
|---|---|---|
| Template authoring & publish RBAC | **VERIFIED IMPLEMENTED** | `checklists/router.py` enforces `checklists.templates.{view,create,update_draft,publish,retire,compare_versions}` via `require_permission`; cross-org returns `404`. Global catalogue is read-only to all org users (`ADMIN` included). |
| PM Assignment & Schedule RBAC (including evidence rules) | **VERIFIED IMPLEMENTED** | `pm-scheduler` delegates every request's Bearer token via `X-Internal-Service-Key` to Core `/internal/pm/authorize` & `/validate-assignment`. `pm.assignments.create` required to create/update drafts; `pm.assignments.activate` required to validate/activate; `pm.assignments.pause` / `archive` for lifecycle; `pm.assignments.view` / `pm.schedules.view` for reads. |
| Scoped-View vs Assigned-Only Separation (`0032`) | **VERIFIED IMPLEMENTED** | `internal_pm_router.py:56-96` + `0032`: `ADMIN`, `MANAGER`, and `SUPERVISOR` have `pm.assignments.view_scoped` + `pm.schedules.view_scoped` → `ORG_SCOPED` bounded strictly by `accessible_asset_ids` (from `core.user_location_scopes`); `TECHNICIAN` has only `pm.*.view` → `ASSIGNED_ONLY` (own or active team schedules only). Zero hardcoded role names; custom roles supported (`assignable_to_custom_roles = TRUE`). |
| Frontend Security | **VERIFIED ARCHITECTURE PATTERN** | `ProtectedRoute` and `useAuthStore.hasPermission` exist for UX gating; backend remains sole authoritative enforcement boundary. **Minor Note:** `navigation.ts` planned M11/M16 stubs currently carry `roles: [...]` hints that should be replaced with `requiredPermissions` matching Core permission codes when UI is built in later phase / Phase 2.1 frontend. |
| File Attachment Scope Boundary | **VERIFIED PATTERN** | `core.file_objects` is never exposed directly via unguarded file-ID endpoints; parent-record permission + `organization_id` + location scope checks protect every upload/download/delete. |

---

## 14. Backward-Compatibility Assessment

1. **Existing Phase 1 Templates & Published Versions (`core.checklist_*`):**
   - `is_required` already exists (`DEFAULT TRUE`). No Core schema change is needed, so all existing templates and published versions (and their SHA-256 `content_hash`) remain **100% intact and immutable**.
2. **Existing Phase 2 Assignment Batches & Schedules (`pm.*`):**
   - Adding `photo_evidence_policy`, `video_evidence_policy`, and `document_evidence_policy` with `NOT NULL DEFAULT 'DISABLED'` on `pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules` ensures existing Phase 2 draft/active/paused/archived batches and schedules seamlessly evaluate as `DISABLED` across all three evidence modalities (matching pre-2.1 behavior where no evidence was configured).
   - Existing batch drafts remain editable; existing activated batches/schedules remain valid and consistent across parent batch rules and child asset rules.
   - **Important:** Existing assignments pinned to an older published checklist version retain their `is_required_snapshot` and evidence policy snapshots even if a new template version is later created/published.

---

## 15. Test Coverage Assessment

### Verified Existing Tests (Inspected — Not Re-Run in Read-Only Mode Beyond Prior Closeout Reference)

| Suite / File | Verified Coverage | Missing Phase 2.1 Test Coverage |
|---|---|---|
| `main-backend/tests/unit/test_checklists_phase1_catalogue_and_schemas.py` | Catalogue 9/119 parity, zero frequency columns, `extra="forbid"`, `response_type` enum, `content_hash`, diff helper, OpenAPI routes. | Schema tests toggling `is_required=False` default/explicit; `content_hash` changing when `is_required` toggles; diff comparison detecting `is_required` change. |
| `main-backend/tests/api/test_checklists_phase1_api.py` | Catalogue read-only, full template lifecycle, immutability, retirement with active draft, org isolation, RBAC matrix (`ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN`, custom role), migration `0030` round-trip. | Explicit assertions that `is_required=False` survives publish, `create_draft_from_published` deep copy, `/preview`, `/versions/compare` diff (`field='is_required'`), and `PATCH/PUT .../checkpoints/{id}` toggle (`True <-> False`). |
| `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py` | Internal key, JWT/inactive user, 4 built-in + 2 custom roles (`view_scoped` vs `users.read`), template/assignee/asset/location-scope validation, 3-tier timezone cascade, `0031`+`0032` round-trip. | Assert `PmCheckpointSnapshotOut.is_required` returns exact `True`/`False` values configured on published template checkpoints (`test_internal_pm_validate_assignment...` only tests 1 checkpoint with `is_required=True`). |
| `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py` | Settings security (no `JWT_SECRET`), PM-only Alembic isolation, 5 `pm.*` tables, `TIME_BASED` validation, Technician XOR Team, rejection of per-asset override (`assets: [...]`). | `EvidencePolicy` validation (`DISABLED`, `OPTIONAL`, `REQUIRED`), invalid evidence policy string (`422`), extra evidence keys rejected (`extra="forbid"`). |
| `pm-scheduler/tests/api/test_pm_phase2_integration.py` | `0002 -> 0001 -> base -> head`, common batch rules copied across 3 asset schedules (`9` child rows), draft sync & atomic rollback, rule-consistency guard (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`), concurrent/partial activation, pause, archive. | 1. Assert `is_required_snapshot` (`True` & `False`) propagates into `batch.checkpoint_rules` and all `N` child `schedule.checkpoint_rules`.<br>2. Assert all-DISABLED, OPTIONAL, REQUIRED, and mixed evidence policies persist on batch, expand identically to `N` asset schedules (and zero per-asset evidence overrides allowed), synchronize on `PUT` edits (and roll back on failure), reject invalid/missing policy values (`422`), and block `POST /activate` (`409`) if a child rule's `is_required_snapshot` or any evidence policy diverges from batch rules!<br>3. Migration `0003` round-trip (`0003 -> 0002 -> 0003`) preserving existing `0002` rows with default `DISABLED`. |
| `main-backend/tests/api/test_file_storage.py`, `test_magic_bytes.py`, `test_documents_module.py`, `test_asset_documents_api.py`, `test_inventory_stage_i4.py` | `FileManagementService` BYTEA store/read/delete/cascade/audit, magic-byte rejections, Asset/Material org & scope enforcement, cross-module `is_file_referenced` protection. | No tests yet for video MIME/magic-bytes or checklist response attachments (belongs to Phase 5 when execution/video support is added). |
| `web-frontend/` Checklist & PM tests | **NOT IMPLEMENTED** (no source files exist yet). | Component/form/RTL tests for Checklist Builder ("Compulsory checkpoint" checkbox, read-only published view) and Assignment Wizard (batch-common Photo/Video/Document selectors). |

---

## 16. Phase 3 Compatibility Assessment

When Phase 3 (`pm-scheduler`) evaluates due rules and generates **`pm.schedule_occurrences`** and **`pm.occurrence_checkpoint_rules`**, and Phase 4/5 transfers a pinned execution snapshot into Core (`core.checklist_executions` + `core.checklist_execution_items`):

- **How Phase 2.1 Fields Flow into Phase 3:**
  - `pm.schedule_checkpoint_rules` will carry:
    - `template_checkpoint_id`, `checkpoint_code_snapshot`, `prompt_snapshot`, `response_type_snapshot`, `instructions_snapshot`, `unit_snapshot`, `expected_value_snapshot`
    - **`is_required_snapshot`**
    - `frequency_type`, `interval_value`, `interval_unit`
    - **`photo_evidence_policy`**, **`video_evidence_policy`**, **`document_evidence_policy`**
  - When Phase 3 generates an occurrence in `pm.occurrence_checkpoint_rules`, it will copy **all** of these snapshot fields (including `is_required_snapshot` and all three `*_evidence_policy` values) from `pm.schedule_checkpoint_rules` onto `pm.occurrence_checkpoint_rules` (or the occurrence snapshot payload sent to Core Work Orders in Phase 4).
  - **Result:** Subsequent edits to a template (new draft/v2), draft batch updates, or future assignments can never retroactively rewrite the compulsory flag or Photo/Video/Document evidence policies of an already-generated PM occurrence or in-flight Work Order!

---

## 17. Architecture Gaps and Risks

1. **Scope Clarification Needed — Checklist/PM UI Status:** Neither Checklist Builder nor PM Assignment Wizard exists in `web-frontend/` (`features/checklists/` and `features/preventive-maintenance/` are empty scaffolds). Building Phase 2.1 UI requires either building the Checklist Builder + Assignment Wizard UI screens as part of Phase 2.1, OR explicitly scoping Phase 2.1 as **backend-first** (or Phase 2.1 backend + Checklist Builder + Assignment Wizard UI).
2. **Inconsistency Bug Found in Current Phase 2 Code (`_evaluate_batch_against_core`):** Consistency check compares `(frequency_type, interval_value, interval_unit)` only; it fails to detect drift in `is_required_snapshot` (and will need the 3 evidence policy fields added as well).
3. **File Storage & Video Evidence Gap (For Phase 5 Planning):** Current `FileManagementService` / `magic_bytes.py` supports `{.pdf, .png, .jpg, .jpeg, .docx, .xlsx}` up to 20 MB in PostgreSQL BYTEA, and Nginx allows 25 MB. Video uploads will be blocked in Phase 5 unless video formats/sizes/storage strategy are decided before Phase 5.
4. **`DocumentService` vs `FileManagementService` Split:** `DocumentService` (`/api/v1/documents`) currently bypasses magic-byte checks; future Checklist execution must use `FileManagementService` (as Assets, Locations, and Inventory already do), not `DocumentService`'s unvalidated upload path.

---

## 18. Recommended Implementation Design & Scope

### A. Backend Scope (`main-backend` & `pm-scheduler`)
1. **`pm-scheduler` Migration `0003`:** Add `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy` (`VARCHAR(16) NOT NULL DEFAULT 'DISABLED'`, `CHECK IN ('DISABLED','OPTIONAL','REQUIRED')`) to both `pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules`.
2. **`pm-scheduler` Domain & API:**
   - Add `EvidencePolicy` enum.
   - Update `AssignmentBatchCheckpointRule` & `ScheduleCheckpointRule` ORM models, `CheckpointRuleConfigInput`, `AssignmentBatchCheckpointRuleOut`, `ScheduleCheckpointRuleOut`, and `CheckpointRuleValidationOut`.
   - Propagate evidence policies in `create_assignment_batch` and `update_assignment_batch` uniformly to all asset schedules.
   - Harden `_evaluate_batch_against_core` signature comparison to include `is_required_snapshot` + all three evidence policies.
3. **`main-backend` Minor Enhancements & Tests:**
   - Add `"is_required": new_cp.is_required` to `add_checkpoint_to_draft_group` audit metadata.
   - Add thorough unit/API tests in both `main-backend` and `pm-scheduler` covering `is_required` (`True`/`False`) propagation & consistency and all evidence policy combinations + `0003` round-trip.

### B. Frontend Scope (`web-frontend/`, subject to Decision #2 below)
- If Phase 2.1 includes the initial Planner UI, implement under `src/features/checklists/` and `src/features/preventive-maintenance/` + `router.tsx` + `navigation.ts` (`Preventive Maintenance -> Checklist` and `Assignments`), strictly adhering to Adaptive Telemetry design system, TanStack Query, React Hook Form + Zod, `ProtectedRoute` + `hasPermission`:
  - **Checklist Builder:** Group/checkpoint composition + `Compulsory checkpoint` checkbox (`is_required`), explicit response type selector (`BOOLEAN|NUMERIC|TEXT`), publish/clone-draft/retire/compare/preview.
  - **Assignment Wizard & Batch/Schedule Views:** Batch creation/edit/validate/activate/pause/archive with common checkpoint selection, Time Based interval configuration, and per-checkpoint `Photo` / `Video` / `Document` selectors (`Disabled | Optional | Required`), clearly labeled as batch-wide across selected assets. (Calendar/occurrences views remain deferred to Phase 3/6.)

---

## 19. Explicit Unresolved Decisions Requiring Owner & Architect Approval

| # | Decision | Options | Recommended Default |
|---|---|---|---|
| **D1** | **Required vs Defaulted Evidence Fields in `CheckpointRuleConfigInput` API** | (A) Require explicit `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy` from API callers, OR (B) Default each to `"DISABLED"` when omitted. | **Option (B) Default to `"DISABLED"` in schema + explicit UI controls.** Preserves backwards compatibility for API callers configuring frequency-only rules while allowing full explicit `"DISABLED" | "OPTIONAL" | "REQUIRED"` payloads (and rejects any invalid values with HTTP `422`). |
| **D2** | **Frontend Delivery Boundary in Phase 2.1 vs Phase 6** | (A) Implement **Phase 2.1 Backend only** now and keep UI in Phase 6 after Phase 3–4, OR (B) Build **Checklist Builder + Assignment Wizard UI** (`web-frontend/src/features/checklists/` & `preventive-maintenance/`, list/detail/wizard without Calendar/Occurrences) inside Phase 2.1 right after Phase 2.1 backend. | **Confirm with Owner/ChatGPT:** Notice `06_PHASED_IMPLEMENTATION_PLAN_FOR_ANTIGRAVITY.md` originally sequenced frontend in Phase 5–6, whereas Sections 7, 10 & 11 of this Phase 2.1 audit highlight Checklist Builder and Assignment Wizard UI requirements. Because both frontend feature folders are currently empty scaffolds, clarify whether Phase 2.1 authorization covers **(a) Backend-only**, or **(b) Backend + Checklist Builder & Assignment Wizard UI**. |
| **D3** | **Video Storage Limits & Strategy (Before Phase 5 Execution)** | (A) Short-clip V1 caps inside PostgreSQL `BYTEA` (e.g., `.mp4`/`.mov`/`.webm`, magic-byte validated, `<=20–25 MB` max or raised Nginx `client_max_body_size`), OR (B) External Object Storage (`S3`/`MinIO` in `app/integrations/object_storage/`) for video before Phase 5. | **Defer implementation to Phase 5**, but approve direction early: short-clip bounded `.mp4`/`.webm` in `FileManagementService` (with magic-byte validation + HTTP streaming) vs S3/MinIO object storage if larger maintenance videos are expected. |
| **D4** | **Should `REQUIRED` Evidence Apply Independently of Response Value?** | When a checkpoint has `photo_evidence_policy = REQUIRED` and `is_required = False`, or `is_required = True` and `BOOLEAN = false`: does `REQUIRED` evidence ALWAYS require at least 1 valid attachment of that modality whenever submitted? | **Yes (Recommended for Phase 5 spec):** Evidence policy (`DISABLED|OPTIONAL|REQUIRED`) enforces attachment presence independently of `is_required` (response presence), and both must be satisfied to submit. Confirm before Phase 5. |

---

## 20. Explicit Implementation Readiness Assessment & Read-Only Statement

- **Backend Readiness for Phase 2.1:** **HIGH (Ready immediately once D1 is confirmed).** Additive PM migration `0003` (`down_revision = "0002"`) is small, zero-downtime, backward-compatible, and preserves Core/PM schema isolation.
- **Frontend Readiness for Phase 2.1:** **DESIGN INFRASTRUCTURE READY (`app` shell, `apiClient`, Nginx `/api/v1/pm/`, TanStack Query, `Modal`/`ConfirmDialog`/`Button`, `ProtectedRoute`); FEATURE CODE NOT STARTED (0 files in `features/checklists/` and `features/preventive-maintenance/`).** Needs explicit scope decision **D2** before frontend coding starts.
- **Strict Read-Only Verification:** No backend source files, frontend source files, database migrations, dependency manifests, configuration/env files, architecture documents, existing tests, Git branches, commits, or databases (`cmms_test`, `generic_cmms`, `generic_cmms_v1`) were modified during this audit. Only the requested audit deliverable [PM_PHASE_2_1_READ_ONLY_AUDIT.md](file:///d:/Thanseer/generic-cmms-platform/docs/implementation/PM_PHASE_2_1_READ_ONLY_AUDIT.md) was written in the established `docs/implementation/` directory.

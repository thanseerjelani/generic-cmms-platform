# MaintOps M9 – Location Management & Centralized File Storage
## Comprehensive Architectural Audit & Implementation Roadmap (V1.2)

**Document Status:** Approved Engineering Plan & Reference Architecture  
**Target Milestone:** M9 – Location Management (Precursor to M10 Asset Management)  
**Service Owner:** `main-backend` (Core Domain) / `web-frontend`  
**Database Schema:** PostgreSQL 17(`core` schema)  
**Deployment Model:** Single-tenant, on-premises per customer organisation (No `organization_id` in Location models)  

---

## 1. Executive Summary & Architectural Scope

MaintOps has successfully implemented Milestones M0 through M8 (Foundation, Authentication, Organization Setup, User Administration, Multi-Role RBAC, Team/Department/Shift Management, and Audit Logging). 

**Milestone 9 (M9) – Location Management** introduces the physical and operational hierarchy of the customer's facilities. Locations serve as the foundational master data upon which M10 (Assets), M11 (Checklists & Inspections), M12 (Work Requests), M13 (Work Orders), and M16 (Preventive Maintenance) directly depend.

### Key Scope Clarifications & Directives
1. **Focus on Core Locations**: Vendor management is deferred (per project direction). No `vendors` module or vendor junction tables will be implemented in M9.
2. **Mandatory Centralized File Storage Service**: PostgreSQL-native binary storage using `BYTEA` for documents and drawings. No external S3, MinIO, or local filesystem dependencies. Binary content is decoupled into `core.file_contents`, metadata resides in `core.file_objects`, and module relationships live in `core.location_attachments`.
3. **Decoupled RBAC**: 15 new permission codes governing location operations, subtree actions, and document access. Permissions are evaluated live against the database on each request; no token-bloat.
4. **Single-Tenant On-Premises Hierarchy**: No `organization_id` columns in any Location tables.

---

## 2. Existing Repository Audit (M0–M8 Baseline)

### 2.1 Backend Architecture (`main-backend`)
- **FastAPI Modular Monolith**: Distinct domain packages under `app/modules/<feature>/` with explicit separation of concern: `router.py`, `service.py`, `repository.py`, `schemas/`, `models/`, and `dependencies.py`.
- **Database Engine**: SQLAlchemy 2.0 Async (`create_async_engine`, `AsyncSession`) with `psycopg3` (`postgresql+psycopg://`).
- **Alembic Migrations**: Strictly sequential, additive migrations (`0001`–`0007`) in `migrations/versions/`. Existing applied migrations are immutable.
- **Error Handling Envelope**: Uniform error payload `{"error": "<CODE>", "message": "<TEXT>"}` via `AppError` subclasses (`NotFoundError`, `ConflictError`, `ValidationError`, `AuthorizationError`).
- **Existing Integration Points**:
  - `core.departments`: Active operational departments entity ready for `location.department_id` foreign key.
  - `core.teams`: Active operational maintenance teams ready for `core.location_team_assignments`.
  - `core.audit_logs`: Authoritative immutable audit trail ready for structured location lifecycle events.
  - `core.organization_settings`: Existing columns `mandatory_site_for_assets` and `only_allow_leaf_locations` already provisioned in migration `0001`.

### 2.2 Frontend Architecture (`web-frontend`)
- **React 18 + TypeScript + Vite**: Single-page application following a feature-first modular structure (`src/features/<feature>/`).
- **Design System**: Tailwind CSS v3 enforcing the **Adaptive Telemetry** design language (`design-system.md`). Strict semantic token usage (`bg-card`, `text-foreground`, `border-border`, `text-primary`, `font-mono tabular-nums`).
- **State & Caching**: TanStack Query (`@tanstack/react-query`) with hierarchical query key factories. Zustand is strictly limited to ephemeral client-side auth state (`auth.store.ts`).
- **Navigation Registry**: `src/config/navigation.ts` centralizes all sidebar routes. Locations currently exists as a placeholder item in the `'COMING SOON'` group with badge `'M9'`.

---

## 3. Specification-to-Repository Gap Analysis

| Specification Requirement | Existing Implementation | Status | Required Action for M9 |
|---|---|:---:|---|
| **Location Types Catalogue** | None | **NOT IMPLEMENTED** | Create `core.location_types` table; seed 7 default types (`Site`, `Plant`, `Area`, `Building`, `Floor`, `Zone`, `Room`). |
| **Type Transition Matrix** | None | **NOT IMPLEMENTED** | Create `core.location_type_transitions` table; seed allowed parent-child combinations (allowed-rows-only convention). |
| **Site-Level Flag & Resolution** | None | **NOT IMPLEMENTED** | Add `is_site_level` to `LocationType`. Implement recursive ancestor-or-self resolver with root fallback. |
| **Recursive Location Hierarchy** | None | **NOT IMPLEMENTED** | Create `core.locations` table with recursive self-FK `parent_location_id`, optimistic `version`, and status checks. |
| **Sequential Code Generator** | None for locations (`user_code_seq` exists) | **NOT IMPLEMENTED** | Create `core.location_code_seq` sequence; implement `AUTO` (`LOC-000001`) vs `MANUAL` code policy. |
| **Hierarchy Cycle & Move Safety** | None | **NOT IMPLEMENTED** | Implement recursive CTE in `LocationRepository` to verify proposed parent is neither self nor descendant, check active status, and validate type matrix. |
| **Lifecycle: Deactivate / Reactivate / Archive** | User/Team lifecycle patterns exist | **NOT IMPLEMENTED** | Enforce business rules: deactivate blocked if active children exist; reactivate blocked if parent inactive; archive blocked if children unarchived. |
| **Subtree Bulk Deactivate / Archive** | None | **NOT IMPLEMENTED** | Implement dry-run evaluation returning all blockers, followed by atomic leaf-first execution in a single transaction. |
| **Responsible Department Link** | `core.departments` exists | **PARTIALLY IMPLEMENTED** | Add nullable FK `department_id` to `core.locations` referencing `core.departments.id`. |
| **Teams in Charge (Primary/Supporting)** | `core.teams` exists | **PARTIALLY IMPLEMENTED** | Create junction table `core.location_team_assignments` with partial unique index for single `PRIMARY` team. |
| **Vendor Link** | `vendors` module is unbuilt | **EXCLUDED FROM M9** | Deferred per project instructions. Vendor assignments will not be implemented in M9. |
| **Centralized Binary Storage (BYTEA)** | None (org logos use text S3 keys) | **NOT IMPLEMENTED** | Implement centralized `FileManagementService` with `core.file_objects` and `core.file_contents` (`BYTEA`). |
| **File Security & Signature Validation** | None | **NOT IMPLEMENTED** | Validate 20 MB size limit, MIME/extension whitelist, and magic byte file signatures (PDF, PNG, JPG, DOCX, XLSX). |
| **Bulk Import (CSV / XLSX)** | None | **NOT IMPLEMENTED** | Build import engine with mandatory dry-run reporting row-level errors and atomic commit with topological parent-first sorting. |
| **Subtree Access Scope** | Global RBAC exists | **NOT IMPLEMENTED** | Create `core.user_location_scopes` association table and FastAPI dependency restricting access to authorized subtrees. |
| **Frontend Location Navigation & Tree** | Planned placeholder in navigation | **PARTIALLY IMPLEMENTED** | Promote route to active; implement interactive lazy-loading hierarchy tree with search and node expansion. |
| **Frontend Location Picker** | None | **NOT IMPLEMENTED** | Create reusable modal/popover `LocationPicker` enforcing leaf-only policy when enabled. |
| **Frontend Location Cockpit** | None | **NOT IMPLEMENTED** | Build `LocationListPage`, `CreateLocationPage`, `LocationDetailsPage`, and `LocationImportWizard`. |
| **Location Type Matrix Editor** | None | **NOT IMPLEMENTED** | Build admin settings view `/settings/location-types` for matrix toggles and type management. |

---

## 4. Mandatory PostgreSQL BYTEA File Storage Architecture

### 4.1 Storage Design Principles
- **No External Object Stores**: No AWS S3, MinIO, or local disk dependencies. Supports completely air-gapped industrial deployments.
- **Relational Binary Separation**: Metadata and binary chunks are strictly decoupled across two tables. Binary `BYTEA` data is **never loaded** during normal list, tree, or detail queries.
- **Centralized Service Architecture**: Implemented as a reusable `FileManagementService` under `app/modules/attachments/`. All future modules (Assets, Work Orders, Procedures) will consume this identical service.

### 4.2 Storage Schema (`core` Schema)

```mermaid
erDiagram
    FILE_OBJECTS ||--|| FILE_CONTENTS : binary_payload
    FILE_OBJECTS ||--o{ LOCATION_ATTACHMENTS : attached_to
    LOCATIONS ||--o{ LOCATION_ATTACHMENTS : holds_documents

    FILE_OBJECTS {
        uuid id PK
        string file_name "Original filename"
        string content_type "Verified MIME type"
        bigint file_size_bytes "Max 20MB"
        string checksum_sha256 "SHA-256 hash"
        uuid uploaded_by_user_id FK "References core.users.id"
        timestamptz created_at
    }

    FILE_CONTENTS {
        uuid file_object_id PK,FK "References core.file_objects.id ON DELETE CASCADE"
        bytea binary_data "Raw binary content"
    }

    LOCATION_ATTACHMENTS {
        uuid id PK
        uuid location_id FK "References core.locations.id ON DELETE CASCADE"
        uuid file_object_id FK "References core.file_objects.id ON DELETE CASCADE"
        string category "MAP, DRAWING, SAFETY, GENERAL"
        text caption
        int sort_order
        timestamptz created_at
    }
```

### 4.3 File Management Service Capabilities
1. **Multipart Uploads**: Handles standard HTTP multipart form uploads.
2. **Validation Pipeline**:
   - **Size Limit**: Maximum 20 MB per file (configurable via installation settings).
   - **Extension & MIME Match**: PDF, PNG, JPG/JPEG, DOCX, XLSX. Rejects macro-enabled formats (`.docm`, `.xlsm`).
   - **Magic Byte Verification**: Verifies true file signatures (e.g., `b"%PDF"`, `b"\x89PNG\r\n\x1a\n"`, `b"\xff\xd8\xff"`, `b"PK\x03\x04"`). Rejects spoofed extensions.
3. **Integrity & Identification**: Computes SHA-256 checksum on stream ingest; assigns immutable UUID.
4. **Authorized Streaming**: Content endpoint streams binary chunks (`Response(content=..., media_type=...)`) with authorization checks separate from metadata access.
5. **Auditing & Lifecycle**: Logs `DOCUMENT_UPLOADED` and `DOCUMENT_DELETED` events; orphaned file contents cascade-delete automatically.

### 4.4 Operational & Database Growth Implications (PostgreSQL BYTEA)
- **TOAST Mechanism**: PostgreSQL automatically moves binary fields exceeding 2 KB into out-of-line TOAST tables with built-in compression. Normal queries on `core.locations` or `core.file_objects` experience zero performance penalty because TOAST data is only fetched when `file_contents.binary_data` is explicitly selected.
- **Database Growth Sizing**: At an average of 3 MB per drawing/document across 5,000 locations, binary storage will occupy $\approx 15\text{–}25\text{ GB}$.
- **Backup & Restore Strategy**:
  - `pg_dump` will include all binary documents automatically, creating unified, consistent backups.
  - Recommendation for on-prem IT: Utilize directory-format parallel dumps (`pg_dump -Fd -j 4`) and maintain separate archive retention schedules.

---

## 5. Location Hierarchy & Business Logic Rules

### 5.1 Type Hierarchy & Default Matrix
- **Root Types**: `Site` and `Plant` can both act as root nodes.
  - A small single-plant facility creates a standalone `Plant` root.
  - A multi-site enterprise creates multiple `Site` roots.
  - A large campus creates a `Site` root containing multiple `Plant` nodes.
- **Level Skipping**: Allowed per the transition matrix (e.g. `Plant → Area → Room` without a `Building`).
- **Zone**: Logical subdivision (safety zone, cleanroom, production cell) permitted under `Area` or `Building` only.

```mermaid
flowchart TD
    Site[Site - Root] --> Plant[Plant]
    Site --> Area[Area]
    Site --> Building[Building]
    PlantRoot[Plant - Standalone Root] --> Area
    PlantRoot --> Building
    Plant --> Area
    Plant --> Building
    Area --> Building
    Area --> Floor[Floor]
    Area --> Zone[Zone]
    Area --> Room[Room]
    Building --> Floor
    Building --> Zone
    Building --> Room
    Floor --> Room
    Zone --> Room
```

*Disabled by default (admin-enableable via matrix editor)*: `Area → Area`, `Site → Zone`, `Plant → Zone`, `Floor → Zone`, `Zone → Zone`.

### 5.2 Site Resolution Algorithm
The resolved site of any location is the **nearest ancestor-or-self whose type has `is_site_level = TRUE`**. If no ancestor or self has this flag, it **falls back to the root location of the tree**.
- Seed flags: `Site = TRUE`, `Plant = FALSE`.
- Once any location of a given type exists, changing that type's `is_site_level` flag is permanently rejected to preserve historical and policy consistency.

### 5.3 Sequential Code Policy
- Controlled by `location.code_mode`:
  - `AUTO` (default): Sequential number fetched from PostgreSQL sequence `core.location_code_seq`, formatted with prefix `LOC-` and 6 digits (`LOC-000001`, `LOC-000002`).
  - `MANUAL`: User provides a unique, case-insensitive code.
- Codes are immutable after creation unless explicitly updated by an Admin holding `locations.change_code`.

### 5.4 Lifecycle State Machine & Safety Rules

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : Create Location
    ACTIVE --> INACTIVE : Deactivate (No active children)
    INACTIVE --> ACTIVE : Reactivate (Parent must be ACTIVE)
    INACTIVE --> ARCHIVED : Archive (All children ARCHIVED)
    ARCHIVED --> [*] : Historical Retention Only
```

1. **Deactivation**: Blocked if any child location is currently `ACTIVE`. Blocked if open Work Orders or active PM schedules reference this location.
2. **Reactivation**: Blocked if the location's parent is not `ACTIVE`.
3. **Archiving**: Blocked unless all child locations are already `ARCHIVED` or moved elsewhere.
4. **Move / Reparenting**: New parent must be `ACTIVE`. Proposed parent cannot be the node itself or any of its descendants (preventing cycles). Type pair must exist in `location_type_transitions`.
5. **Historical Records**: Historical Work Order snapshots and maintenance logs are never rewritten. Inactive/archived locations remain visible in historical reports but are excluded from selection pickers.

### 5.5 Subtree Bulk Operations (Deactivate / Archive)
1. **Mandatory Dry-Run**: Evaluates all descendants and returns a complete inventory of blocking dependencies (active children, open work orders) grouped by node.
2. **All-or-Nothing Apply**: On explicit user confirmation, if zero blockers exist, applies state changes **leaf-first** in a single database transaction.

### 5.6 Subtree Security Scoping
- Evaluated via `core.user_location_scopes(user_id, location_id)`.
- Users without records hold global installation access.
- Users with scope records are restricted strictly to those locations and all recursive descendants. Non-matching subtrees are filtered from lists/trees and return `403 Forbidden` on mutation attempts.

---

## 6. Implementation Phases (Step-by-Step)

```mermaid
flowchart LR
    P1[Phase 1: DB Foundation, Type Matrix & File Infrastructure] --> P2[Phase 2: Core Location Engine & Tree Hierarchy]
    P2 --> P3[Phase 3: Lifecycle, Subtree Bulk Operations & Security Scopes]
    P3 --> P4[Phase 4: Bulk Import Engine & Template Services]
    P4 --> P5[Phase 5: Frontend Experience & UI Navigation]
```

### Phase 1: Database Foundation, Type Matrix & Centralized File Storage Service
- **Objective**: Establish all core persistent tables, transition matrices, permissions catalogue, and the centralized PostgreSQL `BYTEA` file storage infrastructure.
- **Backend Scope**:
  - Pydantic schemas for Location Types, Transitions, and Attachments.
  - Centralized `FileManagementService` under `app/modules/attachments/`:
    - Multipart file upload handler.
    - Magic bytes signature validator (PDF, PNG, JPG, DOCX, XLSX).
    - SHA-256 calculation and UUID naming.
    - Streaming download handler.
  - Endpoints:
    - `GET /api/v1/location-types`
    - `POST /api/v1/location-types`
    - `PATCH /api/v1/location-types/{id}`
    - `PUT /api/v1/location-types/transitions`
- **Database Scope**:
  - Additive Migration `0008_locations_and_file_storage.py`:
    - `core.location_types` (seeded with 7 types).
    - `core.location_type_transitions` (seeded with allowed matrix).
    - `core.location_code_seq` (START 1).
    - `core.file_objects` (metadata, checksum).
    - `core.file_contents` (`BYTEA` payload).
    - 15 new permissions seeded in `core.permissions` and granted to `ADMIN` and `MANAGER`.
- **Files to Create**:
  - `main-backend/migrations/versions/0008_locations_and_file_storage.py`
  - `main-backend/app/modules/locations/models/location_type.py`
  - `main-backend/app/modules/locations/schemas/location_type.py`
  - `main-backend/app/modules/locations/repositories/location_type_repository.py`
  - `main-backend/app/modules/locations/services/location_type_service.py`
  - `main-backend/app/modules/attachments/models/file_object.py`
  - `main-backend/app/modules/attachments/schemas/file_object.py`
  - `main-backend/app/modules/attachments/repositories/file_repository.py`
  - `main-backend/app/modules/attachments/services/file_service.py`
  - `main-backend/app/modules/attachments/utils/magic_bytes.py`
  - `main-backend/tests/unit/test_magic_bytes.py`
  - `main-backend/tests/api/test_location_types.py`
  - `main-backend/tests/api/test_file_storage.py`
- **Files to Modify**:
  - `main-backend/app/api/router.py` (mount `locations_router`)
  - `main-backend/app/modules/locations/router.py`
- **Completion Criteria**: Migration 0008 applies cleanly; file upload/stream verified with magic bytes; types queryable via API.

---

### Phase 2: Core Location Hierarchy, Code Generator & Recursive Tree
- **Objective**: Implement the recursive `core.locations` model, sequential code generation, recursive CTE tree traversal, safe parent moves with cycle detection, and site resolution.
- **Backend Scope**:
  - Model `Location` with self-FK, optimistic concurrency `version`, and indexes.
  - Location repository with recursive CTEs for ancestors, descendants, and tree branches.
  - Code generator supporting `AUTO` (`LOC-000001`) and `MANUAL` modes.
  - Site resolution engine (nearest `is_site_level` ancestor, root fallback).
  - Model `LocationTeamAssignment` and `LocationAttachment`.
  - Endpoints:
    - `GET /api/v1/locations` (filtered, paginated)
    - `POST /api/v1/locations` (create with parent matrix verification)
    - `GET /api/v1/locations/{id}` (detail with breadcrumbs and resolved site)
    - `PATCH /api/v1/locations/{id}` (optimistic update with version check)
    - `PATCH /api/v1/locations/{id}/parent` (safe move with cycle and type checks)
    - `GET /api/v1/locations/tree` (lazy tree roots or branch)
    - `GET /api/v1/locations/{id}/children`
    - `GET /api/v1/locations/{id}/descendants`
    - `POST /api/v1/locations/{id}/teams`
    - `DELETE /api/v1/locations/{id}/teams/{team_id}`
    - `GET /api/v1/locations/{id}/documents`
    - `POST /api/v1/locations/{id}/documents`
    - `GET /api/v1/locations/{id}/documents/{attachment_id}/content`
    - `DELETE /api/v1/locations/{id}/documents/{attachment_id}`
- **Database Scope**:
  - Additive Migration `0009_locations_core_tables.py`:
    - `core.locations` table, indexes, check constraint `parent_location_id <> id`.
    - `core.location_team_assignments` with partial unique index for single `PRIMARY` team.
    - `core.location_attachments` linking locations to `core.file_objects`.
- **Files to Create**:
  - `main-backend/migrations/versions/0009_locations_core_tables.py`
  - `main-backend/app/modules/locations/models/location.py`
  - `main-backend/app/modules/locations/models/assignments.py`
  - `main-backend/app/modules/locations/models/attachment.py`
  - `main-backend/app/modules/locations/schemas/location.py`
  - `main-backend/app/modules/locations/schemas/attachment.py`
  - `main-backend/app/modules/locations/repositories/location_repository.py`
  - `main-backend/app/modules/locations/services/location_service.py`
  - `main-backend/tests/unit/test_location_hierarchy.py`
  - `main-backend/tests/api/test_locations_crud.py`
- **Files to Modify**:
  - `main-backend/app/modules/locations/router.py`
- **Completion Criteria**: Full location CRUD functional; cycle moves blocked; site resolution verified; attachments link cleanly to PostgreSQL BYTEA storage.

---

### Phase 3: Lifecycle Management, Subtree Bulk Operations & Subtree Security
- **Objective**: Implement strict deactivation/reactivation/archiving rules, bulk subtree dry-runs and transactions, and user subtree access scoping.
- **Backend Scope**:
  - Deactivation guard: blocked if active children exist.
  - Reactivation guard: blocked if parent inactive.
  - Archive guard: blocked if children unarchived.
  - Subtree bulk actions (`deactivate-subtree`, `archive-subtree`):
    - Mandatory dry-run returning all blocking dependencies grouped by node.
    - Atomic leaf-first execution on confirmation.
  - Subtree security dependency (`require_location_scope`) restricting queries and mutations to authorized subtrees.
  - Endpoints:
    - `POST /api/v1/locations/{id}/deactivate`
    - `POST /api/v1/locations/{id}/reactivate`
    - `POST /api/v1/locations/{id}/archive`
    - `POST /api/v1/locations/{id}/deactivate-subtree`
    - `POST /api/v1/locations/{id}/archive-subtree`
    - `GET /api/v1/locations/{id}/summary`
- **Database Scope**:
  - Additive Migration `0010_user_location_scopes.py`:
    - `core.user_location_scopes` (`user_id`, `location_id`, Composite PK).
- **Files to Create**:
  - `main-backend/migrations/versions/0010_user_location_scopes.py`
  - `main-backend/app/modules/locations/models/scopes.py`
  - `main-backend/app/modules/locations/schemas/lifecycle.py`
  - `main-backend/app/modules/locations/services/lifecycle_service.py`
  - `main-backend/app/modules/locations/services/subtree_service.py`
  - `main-backend/app/modules/locations/dependencies.py`
  - `main-backend/tests/api/test_location_lifecycle.py`
  - `main-backend/tests/api/test_location_subtree_actions.py`
  - `main-backend/tests/api/test_location_scopes.py`
- **Files to Modify**:
  - `main-backend/app/modules/locations/router.py`
  - `main-backend/app/modules/locations/repositories/location_repository.py`
- **Completion Criteria**: Lifecycle rules verified; subtree dry-run accurately reports blockers; leaf-first transaction verified; user scoping enforced at API layer.

---

### Phase 4: Bulk Import Engine & Template Services
- **Objective**: Implement high-throughput CSV/XLSX bulk import with dry-run validation, error reporting, and atomic topological commit.
- **Backend Scope**:
  - Import service supporting CSV and XLSX formats.
  - Mandatory dry-run validation (checks parent references in DB or earlier in file, type matrix, circular references, code uniqueness).
  - Topological sorting algorithm (parent rows ordered before child rows).
  - All-or-nothing transactional commit.
  - Template generation endpoint (`GET /api/v1/locations/import/template`).
  - Endpoints:
    - `GET /api/v1/locations/import/template`
    - `POST /api/v1/locations/import/validate`
    - `POST /api/v1/locations/import/commit`
- **Files to Create**:
  - `main-backend/app/modules/locations/schemas/import_schema.py`
  - `main-backend/app/modules/locations/services/import_service.py`
  - `main-backend/tests/api/test_location_import.py`
- **Files to Modify**:
  - `main-backend/app/modules/locations/router.py`
- **Completion Criteria**: 1,000-row file validates in dry-run; circular references in import file detected; atomic commit verified.

---

### Phase 5: Complete Frontend Experience & Navigation Activation
- **Objective**: Deliver the complete React frontend for Location Management, integrating the tree, picker, cockpit, import wizard, and matrix editor.
- **Frontend Scope**:
  - API Client: `locations.api.ts` and query key factory `locations.keys.ts`.
  - Feature Components:
    - `LocationTree.tsx` & `LocationTreeNode.tsx` (collapsible, search, keyboard accessible).
    - `LocationPicker.tsx` (reusable modal selector with leaf-only policy enforcement and breadcrumb preview).
    - `LocationBreadcrumbs.tsx`.
    - `LocationForm.tsx` (dynamic parent filtering based on selected type).
    - `LocationDocumentPanel.tsx` (drag-and-drop upload with size/type verification, preview/download).
    - `LocationSubtreeActionDialog.tsx` (dry-run review and confirmation).
    - `LocationImportWizard.tsx` (file upload, error report grid, commit button).
    - `LocationTypeMatrixEditor.tsx` (interactive matrix toggles).
  - Pages:
    - `LocationListPage.tsx` (`/locations` - dual pane: tree + list)
    - `CreateLocationPage.tsx` (`/locations/create`)
    - `LocationDetailsPage.tsx` (`/locations/:locationId`)
    - `LocationImportPage.tsx` (`/locations/import`)
    - `LocationTypeSettingsPage.tsx` (`/settings/location-types`)
  - Navigation & Routing:
    - Update `src/config/navigation.ts`: promote `Locations & Sites` to active under `RESOURCES` (Manager) and `OPERATIONS` / `FACILITIES`, guarded by `locations.read`.
    - Add routes to `src/app/router.tsx`.
- **Files to Create**:
  - `web-frontend/src/features/locations/types/location.types.ts`
  - `web-frontend/src/features/locations/schemas/location.schema.ts`
  - `web-frontend/src/features/locations/api/locations.keys.ts`
  - `web-frontend/src/features/locations/api/locations.api.ts`
  - `web-frontend/src/features/locations/hooks/useLocations.ts`
  - `web-frontend/src/features/locations/hooks/useLocationTree.ts`
  - `web-frontend/src/features/locations/hooks/useCreateLocation.ts`
  - `web-frontend/src/features/locations/hooks/useMoveLocation.ts`
  - `web-frontend/src/features/locations/hooks/useSubtreeAction.ts`
  - `web-frontend/src/features/locations/hooks/useLocationImport.ts`
  - `web-frontend/src/features/locations/components/LocationForm.tsx`
  - `web-frontend/src/features/locations/components/LocationTree.tsx`
  - `web-frontend/src/features/locations/components/LocationTreeNode.tsx`
  - `web-frontend/src/features/locations/components/LocationPicker.tsx`
  - `web-frontend/src/features/locations/components/LocationBreadcrumbs.tsx`
  - `web-frontend/src/features/locations/components/LocationTypeSelect.tsx`
  - `web-frontend/src/features/locations/components/LocationTeamAssignment.tsx`
  - `web-frontend/src/features/locations/components/LocationDocumentPanel.tsx`
  - `web-frontend/src/features/locations/components/LocationImportWizard.tsx`
  - `web-frontend/src/features/locations/components/LocationSubtreeActionDialog.tsx`
  - `web-frontend/src/features/locations/components/LocationTypeMatrixEditor.tsx`
  - `web-frontend/src/features/locations/pages/LocationListPage.tsx`
  - `web-frontend/src/features/locations/pages/CreateLocationPage.tsx`
  - `web-frontend/src/features/locations/pages/LocationDetailsPage.tsx`
  - `web-frontend/src/features/locations/pages/LocationImportPage.tsx`
  - `web-frontend/src/features/locations/pages/LocationTypeSettingsPage.tsx`
  - `web-frontend/tests/unit/LocationTree.test.tsx`
  - `web-frontend/tests/unit/LocationPicker.test.tsx`
  - `web-frontend/tests/unit/LocationForm.test.tsx`
- **Files to Modify**:
  - `web-frontend/src/app/router.tsx`
  - `web-frontend/src/config/navigation.ts`
- **Completion Criteria**: Component tests pass; `npm run lint` (0 errors), `npm run typecheck` (0 errors), and `npm run build` succeed.

---

## 7. Security & Permissions Reference (15 Granular Codes)

| Permission Code | Description | Assignable to Custom Roles? | Granted to System Roles |
|---|---|:---:|---|
| `locations.read` | View location hierarchy, details, and picker lists | ✅ Yes | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `locations.create` | Create new root or child locations | ✅ Yes | `ADMIN`, `MANAGER` |
| `locations.update` | Edit location names, descriptions, and metadata | ✅ Yes | `ADMIN`, `MANAGER` |
| `locations.move` | Change parent location in hierarchy | ✅ Yes | `ADMIN`, `MANAGER` |
| `locations.deactivate` | Deactivate a single terminal location | ✅ Yes | `ADMIN`, `MANAGER` |
| `locations.deactivate_subtree` | Bulk deactivate a subtree with dry-run | ❌ No | `ADMIN`, `MANAGER` |
| `locations.reactivate` | Reactivate an inactive location | ✅ Yes | `ADMIN`, `MANAGER` |
| `locations.archive` | Archive a location whose children are archived | ❌ No | `ADMIN` |
| `locations.archive_subtree` | Bulk archive a subtree with dry-run | ❌ No | `ADMIN` |
| `locations.import` | Execute CSV/XLSX bulk import | ❌ No | `ADMIN`, `MANAGER` |
| `locations.change_code` | Edit an existing location code | ❌ No | `ADMIN` |
| `locations.manage_responsibility` | Assign departments and teams | ✅ Yes | `ADMIN`, `MANAGER` |
| `locations.documents.read` | View and stream location document attachments | ✅ Yes | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `locations.documents.upload` | Upload documents and drawings to a location | ✅ Yes | `ADMIN`, `MANAGER` |
| `location_types.manage` | Edit location types and transition matrix | ❌ No | `ADMIN` |

---

## 8. Final Execution Checklist

When implementation begins, execute in this exact sequence:

1. **Step 1**: Write & execute Migration `0008` (`location_types`, `transitions`, sequence, permissions, `file_objects`, `file_contents`).
2. **Step 2**: Implement centralized `FileManagementService` with magic bytes validation and test coverage.
3. **Step 3**: Implement Location Type & Transition Matrix Service + APIs + tests.
4. **Step 4**: Write & execute Migration `0009` (`locations`, hierarchy constraints, team assignments, attachments).
5. **Step 5**: Implement Location Core Service + Recursive CTE Repository + CRUD/Tree/Move APIs + tests.
6. **Step 6**: Write & execute Migration `0010` (`user_location_scopes`).
7. **Step 7**: Implement Lifecycle & Subtree Bulk Operations (Dry-Run & Leaf-First Transactions) + Scoping dependencies + tests.
8. **Step 8**: Implement Bulk Import Engine (CSV/XLSX Dry-Run, Topological Sort & Atomic Commit) + tests.
9. **Step 9**: Build Frontend Location Types & API integration hooks.
10. **Step 10**: Build Frontend Core Components (`LocationTree`, `LocationPicker`, `LocationForm`, `LocationDocumentPanel`, `LocationSubtreeActionDialog`).
11. **Step 11**: Build Frontend Pages (`LocationListPage`, `CreateLocationPage`, `LocationDetailsPage`, `LocationImportPage`, `LocationTypeSettingsPage`).
12. **Step 12**: Activate routes in `router.tsx` and promote navigation item in `navigation.ts`.
13. **Step 13**: Full regression verification: backend pytest suite, frontend unit tests, ESLint, TypeScript check, and Vite production build.

---

M9 Repository Audit and Implementation Plan Completed – Awaiting Approval Before Implementation.


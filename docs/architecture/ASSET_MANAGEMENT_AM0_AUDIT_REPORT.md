# MaintOps — Stage AM-0: Asset Management Architecture & Requirements Audit Report

**Document ID:** `DOC-ARCH-2026-11-AM0-AUDIT-01`  
**Repository:** `D:\Thanseer\generic-cmms-platform`  
**Active Branch:** `feature/asset-management`  
**Active Commit:** `91c20178f9372269569e2e240d1bd66708361bbd`  
**Execution Mode:** STRICTLY READ-ONLY AUDIT & ARCHITECTURAL BASELINE  
**Audit Date:** November 25, 2026  
**Scope:** Asset Management Domain Architecture, Data Modeling, Hierarchy, Location Integration, Document Storage, API Design, Frontend Experience, RBAC, Industry Standards, and Phased Roadmap.

---

## 1. Executive Summary

This architecture and requirements audit marks the formal launch of **Asset Management (M10)** for the MaintOps CMMS platform under Stage AM-0.

Following the successful completion and live integration of the API Gateway (Nginx), Transactional Outbox (RabbitMQ 4.4.1), and independent Notification Service (FastAPI, Mailpit), the platform baseline is fully stable, authenticated, and event-ready.

### Key Audit Findings:
1. **Existing Asset Codebase State**:
   - Both backend (`main-backend/app/modules/assets/`) and frontend (`web-frontend/src/features/assets/`) exist as **scaffolding skeletons only**.
   - No SQLAlchemy models, database tables, Pydantic schemas, API routers, frontend routes, or test cases currently exist for assets.
   - Initial RBAC seeds (`0002_seed_roles_permissions.py`) already define three basic permission codes: `assets.read`, `assets.create`, and `assets.update`, assigned across `MANAGER`, `SUPERVISOR`, and `TECHNICIAN`.
2. **Reusable Foundation Modules**:
   - **Location Management (`core.locations`)**: Production-ready recursive location hierarchy with explicit type transitions (`SITE`, `PLANT`, `AREA`, `BUILDING`, `FLOOR`, `ZONE`, `ROOM`), timezone inheritance, and an extensible lifecycle dependency checker (`LocationDependencyChecker`).
   - **Document Storage (`core.file_objects`)**: Centralized `FileManagementService` supporting PostgreSQL BYTEA binary storage, SHA-256 integrity checksums, and mime-type magic-byte validation.
   - **Identity & Organization (`core.organizations`)**: Established single-instance on-premises deployment conventions where `organization_id` scopes operational entities (`users`, `teams`, `departments`, `shifts`, `outbox_events`).
3. **Core Architectural Distinctions Enforced**:
   - **Asset Level**: An intrinsic asset attribute (`Unassigned`, `Component`, `Equipment`, `Station`, `Line`, `Area`, `Plant`) that **does not** dictate hierarchy, parent eligibility, child eligibility, or physical location.
   - **Asset Hierarchy**: A self-referencing parent-child structure (`parent_asset_id`) with cycle prevention, independent of Asset Level.
   - **Physical Location**: An association (`location_id`) linking the asset to the recursive Location Management hierarchy.
4. **Maintenance Date Autonomy**:
   - `Last Maintenance Date` and `Next Maintenance Date` are maintained manually as global asset fields. They are **not** derived or synchronized automatically from Work Orders or PM schedules.

---

## 2. Git Branch and Working Tree Status

| Parameter | Value | Verification Command | Status |
|:---|:---|:---|:---|
| **Branch** | `feature/asset-management` | `git branch --show-current` | Verified |
| **Commit** | `91c20178f9372269569e2e240d1bd66708361bbd` | `git rev-parse HEAD` | Verified |
| **Working Tree** | Clean (0 uncommitted changes) | `git status --short` | Clean |
| **Active DB** | PostgreSQL 16 (`generic_cmms_v1`) | Native Windows on port 5432 | Running |
| **Main Backend Rev** | `0012_core_outbox_events.py` | Alembic `core` schema | Up to date |
| **Notification Rev** | `0006_job_dispatch_eligibility.py` | Alembic `notifications` schema | Up to date |

---

## 3. Existing Asset Management Implementation Inventory

A thorough filesystem and code inspection was conducted across `main-backend`, `web-frontend`, `pm-scheduler`, and database schemas:

| File / Component Path | Status | Verification Details |
|:---|:---|:---|
| `main-backend/app/modules/assets/enums.py` | **Scaffold Only** | Contains `# TODO: Define enums for assets.` |
| `main-backend/app/modules/assets/router.py` | **Scaffold Only** | Contains `# TODO: Define router for assets.` (Not mounted in `app/api/router.py`) |
| `main-backend/app/modules/assets/dependencies.py` | **Scaffold Only** | Contains `# TODO: Define dependencies for assets.` |
| `main-backend/app/modules/assets/events.py` | **Scaffold Only** | Contains `# TODO: Define events for assets.` |
| `main-backend/app/modules/assets/exceptions.py` | **Scaffold Only** | Contains `# TODO: Define exceptions for assets.` |
| `main-backend/app/modules/assets/models/` | **Empty Scaffold** | Contains only `.gitkeep` and empty `__init__.py` |
| `main-backend/app/modules/assets/repositories/` | **Empty Scaffold** | Contains only `.gitkeep` and empty `__init__.py` |
| `main-backend/app/modules/assets/schemas/` | **Empty Scaffold** | Contains only `.gitkeep` and empty `__init__.py` |
| `main-backend/app/modules/assets/services/` | **Empty Scaffold** | Contains only `.gitkeep` and empty `__init__.py` |
| `main-backend/tests/unit/test_assets*` | **Non-existent** | Zero test files exist for assets |
| `main-backend/tests/integration/test_assets*`| **Non-existent** | Zero integration tests exist for assets |
| `web-frontend/src/features/assets/index.ts` | **Placeholder Only** | Exports empty object `export {};` |
| `web-frontend/src/features/assets/pages/` | **Empty Scaffold** | Contains only `.gitkeep` |
| `web-frontend/src/features/assets/components/`| **Empty Scaffold** | Contains only `.gitkeep` |
| `web-frontend/src/features/assets/hooks/` | **Empty Scaffold** | Contains only `.gitkeep` |
| `web-frontend/src/features/assets/api/` | **Empty Scaffold** | Contains only `.gitkeep` |
| `web-frontend/src/app/router.tsx` | **Not Configured** | Zero routes registered for `/assets` |
| `web-frontend/src/config/navigation.ts` | **Configured Label** | Navigation item declared for M10: `title: 'Assets / Asset Master'` |
| PostgreSQL `generic_cmms_v1` tables | **Non-existent** | No `assets` or `asset_categories` tables exist in `core` schema |

*Conclusion*: Asset Management has zero working business code or database schema in place.

---

## 4. Existing Related Models and Relationships

The following core entities already exist in `core` schema and will interface with Asset Management:

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ DEPARTMENTS : owns
    ORGANIZATIONS ||--o{ ORGANIZATION_SETTINGS : configures
    DEPARTMENTS ||--o{ LOCATIONS : assigns
    LOCATIONS ||--o{ LOCATIONS : "parent_location_id (recursive)"
    LOCATIONS ||--o{ LOCATION_TEAM_ASSIGNMENTS : assigns
    LOCATIONS ||--o{ LOCATION_ATTACHMENTS : contains
    FILE_OBJECTS ||--|| FILE_CONTENTS : stores
    LOCATION_ATTACHMENTS }o--|| FILE_OBJECTS : references
    USERS ||--o{ USER_LOCATION_SCOPES : scopes
```

### 1. `core.organizations` & `core.organization_settings`
- Located at: [main-backend/app/modules/identity/models/__init__.py](file:///d:/Thanseer/generic-cmms-platform/main-backend/app/modules/identity/models/__init__.py#L252-L300)
- `OrganizationSetting` contains two configuration flags specifically designed for Asset Management:
  - `mandatory_site_for_assets: bool` (default: `False`)
  - `only_allow_leaf_locations: bool` (default: `False`)
- *Design Impact*: When `mandatory_site_for_assets` is enabled, asset creation/update must validate that the selected `location_id` resolves to a location whose ancestry includes a `SITE` (or `PLANT`). When `only_allow_leaf_locations` is enabled, an asset can only be attached to a location that has no child locations.

### 2. `core.departments`
- Located at: [main-backend/app/modules/identity/models/__init__.py](file:///d:/Thanseer/generic-cmms-platform/main-backend/app/modules/identity/models/__init__.py#L480)
- Foreign key: `department_id -> core.departments.id (ON DELETE SET NULL)`.
- Allows assigning operational department ownership to assets.

### 3. `core.users` & `core.teams`
- Standard auditing fields across existing models:
  - `created_by_user_id: Mapped[UUID | None] -> core.users.id (ON DELETE SET NULL)`
  - `updated_by_user_id: Mapped[UUID | None] -> core.users.id (ON DELETE SET NULL)`
- User location boundary enforcement via `core.user_location_scopes` (Migration `0010_user_location_scopes.py`).

---

## 5. Existing Location Management Integration Findings

Location Management is fully operational in `main-backend` (Migration `0008`–`0011`) and `web-frontend`:

1. **Recursive Model (`core.locations`)**:
   - Primary key: `id UUID`
   - Self-referencing: `parent_location_id UUID -> core.locations.id`
   - Uniqueness: `uq_locations_location_code_lower` (case-insensitive `lower(location_code)`)
   - Type mapping: `location_type_id UUID -> core.location_types.id`
2. **Location Types & Transitions (`core.location_types`)**:
   - Standard industrial types: `SITE`, `PLANT`, `AREA`, `BUILDING`, `FLOOR`, `ZONE`, `ROOM`.
   - `is_site_level: bool` marks whether a location type qualifies as an organizational Site.
   - `LocationTypeTransition` enforces strict parent-to-child location hierarchies (e.g. `SITE -> PLANT -> AREA -> ROOM`).
3. **Subtree Ancestry & Cycle Detection**:
   - Location service implements recursive CTE ancestry resolution and prevents circular references in `location_service.py`.
4. **Lifecycle Dependency Checker (`LocationDependencyChecker`)**:
   - Located at: [main-backend/app/modules/locations/protocols/dependency_checker.py](file:///d:/Thanseer/generic-cmms-platform/main-backend/app/modules/locations/protocols/dependency_checker.py#L24-L38)
   - Exposes runtime protocol:
     ```python
     async def check_deactivation_blockers(self, location_id: UUID, session: AsyncSession) -> list[DependencyBlocker]: ...
     async def check_archive_blockers(self, location_id: UUID, session: AsyncSession) -> list[DependencyBlocker]: ...
     ```
   - *Requirement for Asset Module*: The Asset Management service will register an `AssetLocationDependencyChecker` with `LocationDependencyRegistry` to block deactivating or archiving a location that currently has active assets installed.

---

## 6. Existing Document-Management Capabilities

The document storage architecture is established and ready for immediate reuse:

1. **Centralized Binary Storage (`core.file_objects` & `core.file_contents`)**:
   - Located at: [main-backend/app/modules/attachments/models/file_object.py](file:///d:/Thanseer/generic-cmms-platform/main-backend/app/modules/attachments/models/file_object.py#L18-L72)
   - Split-table design: `core.file_objects` stores metadata (`file_name`, `content_type`, `file_size_bytes`, `checksum_sha256`, `uploaded_by_user_id`), while `core.file_contents` stores raw `binary_data BYTEA`.
2. **`FileManagementService` Capabilities**:
   - Located at: [main-backend/app/modules/attachments/services/file_service.py](file:///d:/Thanseer/generic-cmms-platform/main-backend/app/modules/attachments/services/file_service.py#L22-L100)
   - Enforces 20 MB size limit (`DEFAULT_MAX_FILE_SIZE`).
   - Validates file content using magic-byte inspection (`magic_bytes.py`).
   - Computes SHA-256 hash.
   - Emits structured audit log (`DOCUMENT_UPLOADED`).
3. **Attachment Association Pattern**:
   - Established by `core.location_attachments`:
     ```sql
     CREATE TABLE core.location_attachments (
         id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
         location_id UUID NOT NULL REFERENCES core.locations(id) ON DELETE CASCADE,
         file_object_id UUID NOT NULL REFERENCES core.file_objects(id) ON DELETE CASCADE,
         category VARCHAR(50) NOT NULL DEFAULT 'DOCUMENT',
         caption TEXT,
         sort_order INT NOT NULL DEFAULT 0,
         created_at TIMESTAMPTZ NOT NULL DEFAULT now()
     );
     ```
   - *Design Recommendation*: Replicate this exact association model as `core.asset_attachments`, referencing `core.assets.id` and `core.file_objects.id`. No separate binary storage or document engine is required.

---

## 7. Agreed Functional Requirements

| # | Requirement | Product Decision / Scope |
|:---|:---|:---|
| **7.1** | **Asset Levels** | Exactly 7 values: `Unassigned`, `Component`, `Equipment`, `Station`, `Line`, `Area`, `Plant`. Asset Level is an intrinsic attribute and does NOT govern parent/child hierarchy. |
| **7.2** | **Asset Hierarchy** | Optional `parent_asset_id`. Any asset level can be parent/child of any other level. Hierarchy depth is unrestricted. Cycles and self-parenting are strictly prohibited. |
| **7.3** | **Asset Statuses** | Exactly 4 values: `ACTIVE`, `INACTIVE`, `UNDER_MAINTENANCE`, `DECOMMISSIONED`. Dedicated `asset_status_history` table records every transition with user, timestamp, and optional reason. |
| **7.4** | **Asset Identification** | Three distinct identifiers: 1) Internal `id UUID`, 2) System-generated `asset_code VARCHAR(40)` (e.g. `ASSET-000001`), 3) Optional customer-entered `customer_asset_tag VARCHAR(100)`. |
| **7.5** | **Asset Categories** | Customer-configurable master data via `core.asset_categories` (`id`, `name`, `description`). Protected against deletion when referenced by assets. |
| **7.6** | **Single-Page Form** | Single-page UI with cards: Basic Information, Equipment Details, Dates & Timeline, Maintenance Information, Performance Metrics, Documents. No multi-step wizard. |
| **7.7** | **Technical Specs** | Simple multiline text field under Basic Information. No complex JSON key-value schema engine in V1. |
| **7.8** | **Maintenance Dates** | `last_maintenance_date` and `next_maintenance_date` are manually managed global fields. Zero auto-sync or dependency on Work Orders or PM schedules. |
| **7.9** | **Document Uploads** | Directly attached via existing `FileManagementService` and `core.file_objects`. |
| **7.10**| **Location Separation**| Physical `location_id` is distinct from asset hierarchy. An asset has one physical location and one asset parent. |

---

## 8. Asset Level and Hierarchy Design

### 8.1 Asset Level Enumeration
The 7 agreed asset levels will be implemented as a typed Python enum and database constraint:

```python
class AssetLevel(str, Enum):
    UNASSIGNED = "UNASSIGNED"
    COMPONENT = "COMPONENT"
    EQUIPMENT = "EQUIPMENT"
    STATION = "STATION"
    LINE = "LINE"
    AREA = "AREA"
    PLANT = "PLANT"
```

### 8.2 Disconnected Nature of Asset Level and Hierarchy
In industrial plants, asset classification frequently differs from mechanical containment:
- An **Equipment** asset (e.g. `PUMP-01`) may be a child of another **Equipment** asset (e.g. `COOLING-SKID-01`).
- A **Component** (e.g. `BEARING-01`) can have sub-components (e.g. `SEAL-KIT-01`).
- An **Area**-level asset (e.g. `CLEAN-ROOM-HVAC`) can be structured under a **Plant** asset or exist as a standalone entity.

Asset Level is stored as a string column on `core.assets`. The application service will never restrict `parent_asset_id` based on `asset_level`.

### 8.3 Cycle Prevention Algorithm
When setting or updating `parent_asset_id`:
1. **Self-Parent Check**: `CHECK (parent_asset_id != id)` enforced at database level.
2. **Descendant Cycle Check**: Before updating `parent_asset_id = proposed_parent_id`:
   - If `proposed_parent_id` is `None`, allow.
   - Run a recursive CTE starting at `proposed_parent_id` walking up its ancestry:
     ```sql
     WITH RECURSIVE ancestry AS (
         SELECT id, parent_asset_id FROM core.assets WHERE id = :proposed_parent_id
         UNION ALL
         SELECT a.id, a.parent_asset_id FROM core.assets a
         INNER JOIN ancestry ON a.id = ancestry.parent_asset_id
     )
     SELECT 1 FROM ancestry WHERE id = :current_asset_id LIMIT 1;
     ```
   - If `:current_asset_id` is found in the ancestry of `:proposed_parent_id`, reject with `422 Unprocessable Entity` (`CIRCULAR_ASSET_HIERARCHY`).

---

## 9. Asset Category Design

Asset Categories allow customers to classify equipment (e.g. *HVAC, Rotating Equipment, Electrical, Hydraulics, Facilities*).

### 9.1 Data Model: `core.asset_categories`
```sql
CREATE TABLE core.asset_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES core.organizations(id) ONDELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    archived_at TIMESTAMPTZ,
    CONSTRAINT uq_asset_categories_org_code_lower UNIQUE (organization_id, lower(code)),
    CONSTRAINT uq_asset_categories_org_name_lower UNIQUE (organization_id, lower(name))
);
```

### 9.2 Deletion & Archival Protection
- The foreign key from `core.assets` to `core.asset_categories` uses **`ON DELETE RESTRICT`**.
- Attempting to delete a category that has linked assets returns `409 Conflict` (`CATEGORY_IN_USE`).
- Categories support soft-archival (`is_active = FALSE`, `archived_at = now()`), which hides them from active dropdown selectors while preserving historical associations on existing assets.

---

## 10. Asset Identification and Numbering Design

Every asset has three tiers of identification:

| Tier | Identifier | Format | Generator | Mutability | Uniqueness |
|:---|:---|:---|:---|:---|:---|
| **1** | Internal UUID | `UUIDv4` (e.g. `9c7afb98-...`) | Application / DB default | Immutable | Globally Unique Primary Key |
| **2** | Asset Code | `ASSET-000001` | PostgreSQL Sequence | Immutable | Unique within Organization/Installation |
| **3** | Customer Asset Tag | E.g. `CNC-PUMP-05` | Manual user input | Mutable | Unique within Organization (Nullable) |

### 10.1 Concurrency-Safe Asset Code Generation
To guarantee safe sequential numbering without race conditions or table locks under high concurrency:
1. Create a dedicated sequence in PostgreSQL:
   ```sql
   CREATE SEQUENCE core.asset_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
   ```
2. Compute the default value using an expression or generator function:
   ```sql
   'ASSET-' || LPAD(nextval('core.asset_code_seq')::text, 6, '0')
   ```
3. Enforce case-insensitive uniqueness:
   ```sql
   CREATE UNIQUE INDEX uq_assets_asset_code_lower ON core.assets (lower(asset_code));
   ```
4. Even if an asset is soft-archived or hard-deleted, sequence numbers are never recycled.

### 10.2 Customer Asset Tag
- Optional string (up to 100 characters).
- Normalized to uppercase or case-insensitive index:
  ```sql
  CREATE UNIQUE INDEX uq_assets_customer_tag_lower ON core.assets (organization_id, lower(customer_asset_tag))
  WHERE customer_asset_tag IS NOT NULL AND archived_at IS NULL;
  ```

---

## 11. Asset Status and History Design

### 11.1 Allowed Statuses
```python
class AssetStatus(str, Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    UNDER_MAINTENANCE = "UNDER_MAINTENANCE"
    DECOMMISSIONED = "DECOMMISSIONED"
```

Database check constraint:
```sql
CONSTRAINT ck_assets_status CHECK (status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED'))
```

### 11.2 Status History Persistence (`core.asset_status_history`)
Every change to `asset_status` writes an immutable audit record:

```sql
CREATE TABLE core.asset_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID NOT NULL REFERENCES core.assets(id) ON DELETE CASCADE,
    previous_status VARCHAR(30) NOT NULL,
    new_status VARCHAR(30) NOT NULL,
    reason TEXT,
    changed_by_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_asset_status_history_transition CHECK (previous_status != new_status)
);

CREATE INDEX ix_asset_status_history_asset_id ON core.asset_status_history (asset_id, changed_at DESC);
```

---

## 12. Proposed Asset Database Model with Field Types

### Proposed Table: `core.assets`

```sql
CREATE TABLE core.assets (
    -- 1. Identity & Scope
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE RESTRICT,
    asset_code VARCHAR(40) NOT NULL,
    customer_asset_tag VARCHAR(100),
    name VARCHAR(180) NOT NULL,
    description TEXT,
    
    -- 2. Classification & Hierarchy
    category_id UUID NOT NULL REFERENCES core.asset_categories(id) ON DELETE RESTRICT,
    asset_level VARCHAR(30) NOT NULL DEFAULT 'UNASSIGNED',
    status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    parent_asset_id UUID REFERENCES core.assets(id) ON DELETE RESTRICT,
    
    -- 3. Location & Department Links
    location_id UUID REFERENCES core.locations(id) ON DELETE RESTRICT,
    department_id UUID REFERENCES core.departments(id) ON DELETE SET NULL,
    
    -- 4. Equipment Details
    manufacturer VARCHAR(120),
    model VARCHAR(120),
    serial_number VARCHAR(120),
    year_of_manufacture SMALLINT,
    criticality_rating VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    
    -- 5. Dates and Timeline (Manual Fields)
    installation_date DATE,
    commissioning_date DATE,
    last_maintenance_date DATE,
    next_maintenance_date DATE,
    
    -- 6. Maintenance Classification
    maintenance_type VARCHAR(50) DEFAULT 'PREVENTIVE_AND_CORRECTIVE',
    
    -- 7. Performance Metrics (All Optional)
    planned_production_time_hours NUMERIC(10, 2),
    ideal_cycle_time_seconds NUMERIC(10, 3),
    design_capacity NUMERIC(12, 2),
    capacity_unit VARCHAR(40),
    
    -- 8. Technical Specifications (Simple Multiline)
    technical_specifications TEXT,
    
    -- 9. Concurrency & Auditing
    version INT NOT NULL DEFAULT 1,
    created_by_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
    updated_by_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    archived_at TIMESTAMPTZ,
    
    -- Table Constraints
    CONSTRAINT ck_assets_parent_not_self CHECK (parent_asset_id != id),
    CONSTRAINT ck_assets_status CHECK (status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED')),
    CONSTRAINT ck_assets_level CHECK (asset_level IN ('UNASSIGNED', 'COMPONENT', 'EQUIPMENT', 'STATION', 'LINE', 'AREA', 'PLANT')),
    CONSTRAINT ck_assets_criticality CHECK (criticality_rating IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT ck_assets_year CHECK (year_of_manufacture IS NULL OR (year_of_manufacture >= 1900 AND year_of_manufacture <= 2100))
);

-- Indexes
CREATE UNIQUE INDEX uq_assets_code_lower ON core.assets (lower(asset_code));
CREATE INDEX ix_assets_org_status ON core.assets (organization_id, status);
CREATE INDEX ix_assets_category_id ON core.assets (category_id);
CREATE INDEX ix_assets_parent_asset_id ON core.assets (parent_asset_id);
CREATE INDEX ix_assets_location_id ON core.assets (location_id);
CREATE INDEX ix_assets_department_id ON core.assets (department_id);
CREATE INDEX ix_assets_criticality ON core.assets (criticality_rating);
CREATE INDEX ix_assets_serial_number ON core.assets (lower(serial_number)) WHERE serial_number IS NOT NULL;
```

---

## 13. Required versus Optional Field Recommendations

| Field Name | Proposed Requirement | Technical & Business Justification |
|:---|:---|:---|
| **`name`** | **Required** | Essential for user identification in UI lists, searches, work order cards, and breadcrumbs. |
| **`category_id`** | **Required** | Essential for maintenance categorization, inventory matching, and reporting taxonomy. |
| **`asset_level`** | **Required** (defaults to `UNASSIGNED`) | Mandatory attribute, defaulting cleanly to `UNASSIGNED` so technicians are never blocked. |
| **`status`** | **Required** (defaults to `ACTIVE`) | Operational lifecycle state must be deterministic. |
| **`criticality_rating`** | **Required** (defaults to `MEDIUM`) | Prioritizes work order dispatch and PM scheduling algorithms. |
| **`asset_code`** | **System Generated** | Concurrency-safe sequence. Never user-supplied. |
| **`customer_asset_tag`** | Optional | Many organizations use vendor serials or have no custom internal tag system. |
| **`parent_asset_id`** | Optional | Standalone assets are valid and common. |
| **`location_id`** | Conditional | Optional by default, but enforced when `OrganizationSetting.mandatory_site_for_assets` is `True`. |
| **`department_id`** | Optional | Operational departments are not assigned for all general facility assets. |
| **`manufacturer`** | Optional | Facility structures or unbranded assemblies may lack an OEM name. |
| **`model`** | Optional | Not applicable to custom shop-built fixtures or plant infrastructure. |
| **`serial_number`** | Optional | Many sub-assemblies and piping components carry no serial number. |
| **`year_of_manufacture`** | Optional | Often unknown for legacy or transferred machinery. |
| **`installation_date`** | Optional | Historical installation records may be lost. |
| **`commissioning_date`** | Optional | Often distinct from installation date or unrecorded. |
| **`last_maintenance_date`**| Optional | Manually entered; blank on new installations. |
| **`next_maintenance_date`**| Optional | Manually entered; blank until planned by supervisor. |
| **`maintenance_type`** | Optional | Defaults to general maintenance; not all assets require specific classification. |
| **`technical_specifications`** | Optional | Multiline text field for unstructured notes, power ratings, or dimensions. |
| **Performance fields** | Optional | Production metrics (cycle time, design capacity) are only relevant for production machinery. |

---

## 14. Work Order and PM Integration Recommendations

### 14.1 Work Order Integration (Future M11)
- Work orders will store `asset_id UUID REFERENCES core.assets(id) ON DELETE RESTRICT`.
- Deleting or archiving an asset must be validated against open work orders.
- In the asset detail view, a **Work Orders** tab will query:
  `GET /api/v1/work-orders?asset_id={id}&status=OPEN,IN_PROGRESS`
- Asset records must **never** store `open_work_order_count` as a database column; this count will be computed via query aggregation or derived DTO.

### 14.2 Preventive Maintenance Integration (Future M12)
- PM schedules will reference `asset_id`.
- The PM scheduler daemon will generate work orders linked to that `asset_id`.
- In the asset detail view, a **PM Schedules** tab will display active schedules and occurrences.

### 14.3 Maintenance Dates Autonomy
- Re-confirming the mandatory requirement: **`last_maintenance_date` and `next_maintenance_date` are purely manual**.
- When a Work Order is completed or a PM occurrence fires, these fields will **not** automatically update. This avoids unexpected overwrites of manual engineering estimates.

---

## 15. API Requirements Proposal

All APIs will be prefixed under `/api/v1/assets` and `/api/v1/asset-categories`.

### 15.1 Asset Category Endpoints

| HTTP Method | Endpoint | Purpose | Permission | Request Body | Response Body |
|:---|:---|:---|:---|:---|:---|
| `POST` | `/api/v1/asset-categories` | Create new category | `assets.categories.manage` | `AssetCategoryCreateRequest` | `AssetCategoryResponse` (201) |
| `GET` | `/api/v1/asset-categories` | List active categories | `assets.read` | Query: `search, is_active` | `list[AssetCategoryResponse]` |
| `GET` | `/api/v1/asset-categories/{id}` | Get category detail | `assets.read` | — | `AssetCategoryResponse` |
| `PATCH`| `/api/v1/asset-categories/{id}` | Update category | `assets.categories.manage` | `AssetCategoryUpdateRequest` | `AssetCategoryResponse` |
| `DELETE`|`/api/v1/asset-categories/{id}`| Delete/Archive category | `assets.categories.manage` | — | HTTP 204 No Content |

### 15.2 Asset Endpoints

| HTTP Method | Endpoint | Purpose | Permission | Validation Rules |
|:---|:---|:---|:---|:---|
| `POST` | `/api/v1/assets` | Register new asset | `assets.create` | Validates category, location policy, non-self parent, unique tags |
| `GET` | `/api/v1/assets` | Paginated search & filter | `assets.read` | Filter by `status`, `category_id`, `location_id`, `asset_level`, `criticality` |
| `GET` | `/api/v1/assets/{id}` | Full asset details | `assets.read` | Returns asset + category summary + parent/children summaries + location |
| `PATCH`| `/api/v1/assets/{id}` | Update core metadata | `assets.update` | Version lock check; validates uniqueness |
| `POST` | `/api/v1/assets/{id}/status` | Change lifecycle status | `assets.status.change` | Writes `asset_status_history` record; rejects identical status |
| `POST` | `/api/v1/assets/{id}/parent` | Assign/move parent asset | `assets.parent.manage` | Executes recursive CTE cycle check; rejects circular ancestry |
| `DELETE`|`/api/v1/assets/{id}/parent` | Remove parent (make root) | `assets.parent.manage` | Sets `parent_asset_id = NULL` |
| `POST` | `/api/v1/assets/{id}/relocate`| Relocate to new location | `assets.location.change`| Checks `only_allow_leaf_locations` and site validity |
| `GET` | `/api/v1/assets/{id}/hierarchy`| Get full asset subtree | `assets.read` | Returns recursive nested child tree |
| `GET` | `/api/v1/assets/{id}/status-history`| View status audit log | `assets.read` | Ordered by `changed_at DESC` |
| `POST` | `/api/v1/assets/{id}/attachments`| Upload/attach document | `assets.documents.manage`| Invokes `FileManagementService`; creates `core.asset_attachments` |
| `DELETE`|`/api/v1/assets/{id}/attachments/{aid}`| Detach document | `assets.documents.manage`| Deletes association; cleans unreferenced `file_objects` |
| `DELETE`|`/api/v1/assets/{id}` | Soft-archive asset | `assets.delete` | Sets `status = 'DECOMMISSIONED'`, `archived_at = now()` |

---

## 16. Frontend Requirements Proposal

The frontend will reside under `web-frontend/src/features/assets/` following the Adaptive Telemetry design system:

```text
web-frontend/src/features/assets/
├── api/
│   ├── assets.api.ts
│   ├── assetCategories.api.ts
│   └── assets.keys.ts
├── components/
│   ├── cards/
│   │   ├── AssetBasicInfoCard.tsx
│   │   ├── AssetEquipmentDetailsCard.tsx
│   │   ├── AssetTimelineCard.tsx
│   │   ├── AssetMaintenanceInfoCard.tsx
│   │   ├── AssetPerformanceMetricsCard.tsx
│   │   └── AssetDocumentsCard.tsx
│   ├── dialogs/
│   │   ├── ChangeAssetStatusModal.tsx
│   │   ├── MoveAssetParentModal.tsx
│   │   ├── RelocateAssetLocationModal.tsx
│   │   └── CreateAssetCategoryModal.tsx
│   ├── hierarchy/
│   │   ├── AssetHierarchyTree.tsx
│   │   └── AssetBreadcrumbAncestry.tsx
│   └── tables/
│       ├── AssetListTable.tsx
│       └── AssetStatusHistoryTable.tsx
├── hooks/
│   ├── useAssetsData.ts
│   ├── useAssetActions.ts
│   └── useAssetCategories.ts
├── pages/
│   ├── AssetListPage.tsx
│   ├── CreateAssetPage.tsx
│   ├── AssetDetailsPage.tsx
│   ├── EditAssetPage.tsx
│   └── AssetCategoriesPage.tsx
├── schemas/
│   └── asset.schemas.ts
└── types/
    └── asset.types.ts
```

### 16.1 Create Asset Page Design (Single-Page Form)
- Single orchestrator page (`CreateAssetPage.tsx`) containing 6 logical cards:
  1. **Basic Information Card**: Asset Name (required), Customer Asset Tag (optional), Category (select), Asset Level (select 7 options), Parent Asset (picker), Location (picker), Department (select), Description, Technical Specifications (multiline text).
  2. **Equipment Details Card**: Manufacturer, Model, Serial Number, Year of Manufacture, Criticality Rating (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
  3. **Dates & Timeline Card**: Installation Date, Commissioning Date, Last Maintenance Date, Next Maintenance Date.
  4. **Maintenance Information Card**: Maintenance Type classification.
  5. **Performance Metrics Card** *(Collapsible)*: Planned Production Time (hrs), Ideal Cycle Time (sec), Design Capacity, Unit.
  6. **Asset Documents Card**: Dropzone area uploading directly via `FileManagementService`.
- Form state controlled via React Hook Form + Zod schema (`asset.schemas.ts`).
- Floating bottom action bar with `Cancel` and `Save Asset` (`Button` with `isLoading`).

---

## 17. RBAC and Tenant-Isolation Design

### 17.1 RBAC Permission Taxonomy
The existing permissions in `core.permissions` (`assets.read`, `assets.create`, `assets.update`) will be expanded:

| Permission Code | Module | Resource | Action | Default Role Grants |
|:---|:---|:---|:---|:---|
| `assets.read` | `assets` | `assets` | `read` | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `assets.create` | `assets` | `assets` | `create` | `ADMIN`, `MANAGER` |
| `assets.update` | `assets` | `assets` | `update` | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `assets.status.change` | `assets` | `assets` | `status_change`| `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `assets.parent.manage` | `assets` | `assets` | `parent_manage`| `ADMIN`, `MANAGER` |
| `assets.location.change` | `assets` | `assets` | `relocate` | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `assets.delete` | `assets` | `assets` | `delete` | `ADMIN`, `MANAGER` |
| `assets.categories.manage` | `assets` | `categories` | `manage` | `ADMIN`, `MANAGER` |
| `assets.documents.manage` | `assets` | `documents` | `manage` | `ADMIN`, `MANAGER`, `SUPERVISOR` |

### 17.2 On-Premises Tenant Scoping
- Generic CMMS is deployed as an on-premises single-tenant instance per organization.
- `organization_id` foreign key ensures all assets belong to the customer's organizational entity:
  - Parent-child relationships are strictly scoped within `organization_id`.
  - Categories are scoped to `organization_id`.
  - Customer Asset Tag uniqueness is indexed per `organization_id`.

---

## 18. Industry References and Standards Alignment

| Standard | Scope & Principles | Influence on MaintOps Design |
|:---|:---|:---|
| **ISO 55000 / ISO 55001** *(Asset Management Systems)* | Emphasizes lifecycle management, risk-based asset criticality, alignment of asset records with organizational objectives, and clear accountability. | Direct mapping to MaintOps `criticality_rating`, lifecycle status history tracking, and separation between operational maintenance records and asset asset master. |
| **ISO 14224** *(Petroleum, petrochemical and natural gas industries — Reliability and maintenance data)* | Comprehensive standard for taxonomy, equipment boundaries, hierarchy levels, and failure recording. Defines distinction between Equipment, Unit, Component, and Subunit. | Directly informed the decision to decouple Asset Level from Parent-Child hierarchy, allowing multi-level component trees without rigid schema constraints. |
| **ISO 41001** *(Facility Management)* | Focuses on physical facilities, space management, and operational environments. | Validated the clean architectural separation between Physical Location (rooms, floors, buildings) and Equipment Hierarchy (skids, motors, pumps). |
| **IEC 81346** *(Industrial systems, installations and equipment — Structuring principles and reference designations)* | Governs reference designation systems (RDS) using aspect-based structuring (Functional, Product, and Location aspects). | Confirmed the 3-tier identifier architecture: Internal ID (UUID), System Designation (`ASSET-000001`), and Customer Functional Designation (`Customer Asset Tag`). |

*Note: MaintOps incorporates best practices from these standards without claiming formal compliance certification.*

---

## 19. Phased Implementation Roadmap

```mermaid
flowchart TD
    AM0["AM-0: Architecture & Audit (Complete)"] --> AM1["AM-1: Database Foundation & Master Models"]
    AM1 --> AM2["AM-2: Categories & Hierarchy Cycle Engine"]
    AM2 --> AM3["AM-3: Asset CRUD APIs & RBAC"]
    AM3 --> AM4["AM-4: Single-Page Frontend & Tree UI"]
    AM4 --> AM5["AM-5: Status History & Location Relocation"]
    AM5 --> AM6["AM-6: Work Orders & PM Integration Points"]
    AM6 --> AM7["AM-7: Documents & Performance Analytics"]
```

---

## 20. Acceptance Criteria for Proposed Phases

### Phase AM-1: Database Foundation & Master Models
- **Scope**: Migration `0013` creating `core.asset_code_seq`, `core.asset_categories`, `core.assets`, constraints, and indexes.
- **Criteria**:
  - `alembic upgrade head` applies cleanly on native PostgreSQL `generic_cmms_v1`.
  - Sequential `ASSET-XXXXXX` generated without collisions under concurrency test.
  - Foreign keys to `core.organizations`, `core.locations`, `core.departments` verified.

### Phase AM-2: Categories & Hierarchy Engine
- **Scope**: Category repository/service and recursive CTE cycle prevention engine.
- **Criteria**:
  - Category CRUD with `RESTRICT` deletion check passing.
  - Self-parenting rejected with 422.
  - Multi-level circular ancestry (A -> B -> C -> A) rejected with 422.
  - Subtree retrieval query retrieves full nested hierarchy in < 15ms.

### Phase AM-3: Asset CRUD APIs & RBAC
- **Scope**: FastAPI router `/api/v1/assets`, Pydantic request/response schemas, RBAC dependencies.
- **Criteria**:
  - Full CRUD operations verified with pytest.
  - Mandatory site validation enforced when `mandatory_site_for_assets` is `True`.
  - Permission checks enforced: `TECHNICIAN` cannot delete or create assets.

### Phase AM-4: Asset Management Frontend
- **Scope**: React pages (`AssetListPage`, `CreateAssetPage`, `AssetDetailsPage`), Zod forms, TanStack Query hooks.
- **Criteria**:
  - Single-page form with 6 cards submits cleanly.
  - Hierarchy tree displays expandable parents and children.
  - `npm run lint` has 0 errors, `npm run typecheck` passes with 0 errors.

### Phase AM-5: Status History & Relocation
- **Scope**: `core.asset_status_history` table, status transition endpoints, physical relocation dialog.
- **Criteria**:
  - Status change creates immutable audit row.
  - Asset location relocation verifies leaf-node policy when enabled.
  - Location dependency checker blocks location deletion when assets are attached.

### Phase AM-6: Work Orders & PM Integration
- **Scope**: Contract stubs and tabs linking Work Orders and PM schedules to assets.
- **Criteria**:
  - Asset details displays related Work Orders list.
  - Manual maintenance dates remain completely uncoupled from work order completion.

### Phase AM-7: Documents & Performance Metrics
- **Scope**: `core.asset_attachments` linking `core.file_objects`, document preview UI, performance metrics display.
- **Criteria**:
  - Documents upload up to 20MB with SHA-256 validation.
  - Detach document cleans orphaned files.
  - Performance metrics display optional cycle time and capacity readouts.

---

## 21. Risks, Dependencies and Open Decisions

### 21.1 Identified Risks & Mitigations
1. **Asset Code Concurrency Collisions**:
   - *Risk*: Multiple technicians creating assets simultaneously might generate duplicate codes.
   - *Mitigation*: Use PostgreSQL native sequence `core.asset_code_seq` combined with `LPAD`.
2. **Deep Hierarchy Traversal Latency**:
   - *Risk*: Deeply nested asset trees could cause slow database reads.
   - *Mitigation*: Index `parent_asset_id`; use optimized recursive CTE queries bounded to 20 levels.
3. **Location Deletion Orphanage**:
   - *Risk*: A location is deleted while assets are still installed there.
   - *Mitigation*: Register `AssetLocationDependencyChecker` with `LocationDependencyRegistry` returning blockers on active assets.

### 21.2 Open Decisions for Product Review
1. **Customer Asset Tag Uniqueness Scope**:
   - Should `customer_asset_tag` be strictly unique across the entire organization, or unique only within a given Site/Plant?
   - *Recommendation*: Unique across the entire organization (case-insensitive).
2. **Manufacturer and Model Master Table vs. Free Text**:
   - Should Manufacturer and Model be free-text strings initially, or should a managed Master Manufacturer table be introduced?
   - *Recommendation*: Free-text strings in V1 to avoid blocking technicians, with normalization in later releases.
3. **Criticality Rating Taxonomy**:
   - Should the criticality ratings be fixed as `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`, or configurable per customer?
   - *Recommendation*: Fixed enum (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) with distinct semantic color badges in the UI.

---

## 22. Final Architecture Recommendation

1. **Proceed with Phased Implementation (AM-1 through AM-7)**:
   The platform infrastructure (API Gateway, RabbitMQ outbox, Notification Service, PostgreSQL, and Vite Frontend) is in an ideal, robust state to support Asset Management.
2. **Preserve Architectural Boundaries**:
   - Keep Asset Level as an independent attribute.
   - Keep Asset Hierarchy separate from Location Hierarchy.
   - Keep Last/Next Maintenance Dates manual and uncoupled from Work Orders.
   - Reuse existing `FileManagementService` for asset documents.
3. **Awaiting Product Approval**:
   No implementation has been performed during AM-0. All source code, database tables, and configurations remain untouched. Stage AM-1 will begin once this audit report is reviewed and approved.

---
*Report compiled and certified under Stage AM-0 (Read-Only).*

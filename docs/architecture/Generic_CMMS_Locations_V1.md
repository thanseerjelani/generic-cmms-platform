# Generic CMMS — Location Management Specification (V1)

**Status:** Proposed V1 design baseline based on the supplied Oxmaint/MaintainX field inventory and CMMS decisions  
**Service owner:** `main-backend` / Core Domain  
**PostgreSQL schema:** `core`  
**Model:** One recursive Location hierarchy; no duplicate `sites` entity in V1  
**Storage:** File metadata and binary content stored in PostgreSQL per the current platform decision

---

## 1. Purpose and scope

Location represents the physical and operational structure of the customer facility. It provides a hierarchy used to organize assets and support Work Requests, Work Orders, PM, inspections, teams, reporting, and access scope.

Location is a first-class master-data entity, not just a text field inside Asset or Work Order.

### V1 responsibilities

- Create, view, update, deactivate, and archive locations.
- Build a recursive parent-child hierarchy.
- Store name, code, type, status, description and address.
- Link locations to responsible department(s), teams, and default/related vendors.
- Provide QR/barcode identification and documents.
- Support tree navigation, breadcrumbs, descendants, assets at a location, and context-specific selectors.
- Enforce organization policies such as mandatory site for assets and selectable leaf locations.

### V1 principles

- One recursive `core.locations` table represents all hierarchy levels.
- Do not create a separate `sites` table that duplicates top-level Location records.
- `parent_location_id` references another row in `core.locations`.
- Asset hierarchy and Location hierarchy are separate; assets reference their current location.
- Do not hard-delete locations that are referenced by assets or historical records.

---

## 2. Location V1 field baseline

### 2.1 Basic Information

| Field | Required | Notes |
|---|---|---|
| Location Name | Yes | Required, trimmed and length-limited |
| Location Code | Yes | Human-readable unique code; unique within the organization/installation |
| Location Type | Yes | Controlled hierarchy type such as Site, Plant, Area, Building, Floor, Room, Zone |
| Status | Yes | `ACTIVE`, `INACTIVE`, `ARCHIVED` |
| Description | No | Extra operational context |

### 2.2 Hierarchy

| Field | Required | Notes |
|---|---|---|
| Parent Location | Required for child nodes; absent for root | Recursive reference to `core.locations` |
| Root-level Location | Required for facility root records | Root eligibility depends on the approved type hierarchy |

The application must validate the allowed parent-child type combinations and prevent cycles. A parent must be active for normal creation unless an explicit import/migration policy permits otherwise.

### 2.3 Physical Information

| Field | Required | Notes |
|---|---|---|
| Address | No | Useful at Site/Plant level; internal rooms/areas may not need one |
| Location Notes | No | May be kept in Description unless a separate field has a clear use case |

### 2.4 Responsibility

| Field | Required | Notes |
|---|---|---|
| Primary Department | No | Optional owner/responsibility context |
| Teams in Charge | No | Many-to-many relationship; more than one team may support a location |
| Default Vendor | No | Optional default service provider; additional vendor links may be supported |

### 2.5 Digital Identification

| Field | Required | Notes |
|---|---|---|
| QR Code | Auto / optional | Generated from a stable location identifier or URL; do not store a duplicate QR image blob |
| Barcode | Optional / generated | Unique if provided; confirm whether it duplicates Location Code or is separate |

### 2.6 Documents

- Site/location maps
- Drawings and floor plans
- Safety/access instructions
- Other location-related attachments

Use shared PostgreSQL-backed file storage. Store attachment metadata and a link to the binary object separately from the location row.

---

## 3. Location type hierarchy — decision needing confirmation

The supplied baseline contains **two conflicting examples**:

- One example shows `Plant → Building → Floor → Area`.
- The final stated hierarchy is `Plant → Area → Building → Floor → Room`, with Plants at root level only.

The type catalogue also includes `Site` and `Zone`, which are not fully placed in the final chain. Because parent-child rules affect data validation and future asset Site resolution, do not silently hard-code one interpretation.

### Provisional rule from the final stated baseline

The following chain is shown as the latest stated direction but must be confirmed before migration constraints are finalized:

```mermaid
flowchart TD
    A[Plant - Root Only] --> B[Area]
    B --> C[Building]
    C --> D[Floor]
    D --> E[Room]
    B -. optional/configurable .-> F[Zone]
```

`Site` needs an explicit decision: either it is a separate permitted root type alongside Plant, a label alias for the root, or an ancestor of Plant. Do not create a separate `sites` table until this is decided.

### Recommended implementation approach

Use a configurable `location_type` catalogue and a controlled parent-child compatibility matrix. Seed the approved V1 hierarchy through migration/seed data. The service validates type compatibility when creating or moving a location. This keeps the storage model recursive while allowing the type chain to be adjusted by a planned configuration/migration rather than requiring a different table for every hierarchy level.

Do not make arbitrary parent-child type combinations legal just because the database uses a self-referencing foreign key.

---

## 4. Create Location form — V1

```text
CREATE LOCATION

1. BASIC INFORMATION
   Location Name *
   Location Code * [generated or entered according to code policy]
   Location Type *
   Status *
   Description

2. HIERARCHY
   Parent Location [none for approved root types]

3. PHYSICAL INFORMATION
   Address

4. RESPONSIBILITY
   Primary Department
   Teams in Charge
   Default Vendor

5. IDENTIFICATION
   QR Code [generated/displayed]
   Barcode

6. DOCUMENTS
   Maps, drawings, safety instructions, other files

[Cancel] [Create Location]
```

A draft action is not included by default. Add it only if the product defines draft location semantics.

### Context-sensitive form behavior

- If the selected type is a root type, Parent Location is disabled/empty.
- If the selected type is not a root type, require a parent of an allowed type.
- Do not offer inactive/archived locations as new parents by default.
- If the organization enables `Mandatory Site in Asset`, asset forms must select a location that resolves to a valid Site/Plant ancestor under the approved hierarchy.
- If `Only allow selecting the leaf location` is enabled, location pickers used for asset/work-order selection should permit only terminal locations. Tree navigation can still show non-leaf parent nodes for expansion.

---

## 5. Location detail page

```text
LOCATION DETAIL
├── Overview
├── Child Locations
├── Assets
├── Work Requests
├── Work Orders
├── PM Schedules                         [PM enabled]
├── Inspections
├── Teams in Charge
├── Vendors
├── Documents
└── History / Audit
```

Cross-service panels should use the owning service's API. For example, PM schedule summaries come from PM, not direct queries against another service's private tables. Hide unavailable module panels based on entitlement and permissions.

---

## 6. Key workflows

### 6.1 Create a Location

```mermaid
flowchart TD
    A[Authorized User Opens Locations] --> B[Create Location Form]
    B --> C[Load Type Catalogue and Allowed Parent Types]
    C --> D[Enter Name, Code, Type, Parent and Optional Details]
    D --> E[Frontend Validation]
    E --> F{Valid?}
    F -- No --> G[Show Errors]
    G --> D
    F -- Yes --> H[Submit to Core API]
    H --> I[Backend Checks Permission and Hierarchy Policy]
    I --> J{Valid?}
    J -- No --> K[Return Validation Error]
    K --> D
    J -- Yes --> L[Create Location]
    L --> M[Generate/Validate Location Code]
    M --> N[Save Responsibility and Attachment Links]
    N --> O[Audit Creation]
    O --> P[Open Location Detail]
```

### 6.2 Browse hierarchy and select a location

```mermaid
flowchart TD
    A[Open Location Tree / Picker] --> B[Load Root Locations]
    B --> C[Expand Parent to Load Children]
    C --> D{Leaf-only Selection Enabled?}
    D -- No --> E[Allow Selectable Nodes per Policy]
    D -- Yes --> F{Has Active Children?}
    F -- Yes --> G[Expand Only; Do Not Select]
    F -- No --> H[Allow Selection]
    E --> I[Return Selected Location ID]
    H --> I
```

### 6.3 Move a location or change its parent

Moving a node changes the ancestry of that node and all descendants. Validate the proposed parent before saving.

```mermaid
flowchart TD
    A[Edit Location Parent] --> B[Load Current Node and Descendants]
    B --> C[Validate User Permission]
    C --> D[Validate New Parent Type]
    D --> E[Check New Parent Is Not Self or Descendant]
    E --> F[Validate Root/Site Policy]
    F --> G{All Valid?}
    G -- No --> H[Reject and Explain]
    G -- Yes --> I[Update Parent Transactionally]
    I --> J[Record Old and New Parent in Audit]
    J --> K[Refresh Breadcrumbs and Derived Site Context]
```

Do not cascade-update historical Work Order location snapshots. A Work Order should preserve the location context that was recorded for the maintenance event if historical reporting requires it.

### 6.4 Deactivate or archive a location

```mermaid
flowchart TD
    A[Request Deactivation or Archive] --> B[Check Permissions]
    B --> C[Check Active Children and Referenced Assets]
    C --> D[Check Open Work Orders / Active PM References]
    D --> E{Blocking Dependencies?}
    E -- Yes --> F[Show Required Resolution or Restrict Operation]
    E -- No --> G[Set Inactive/Archived Status]
    G --> H[Record Audit Event]
```

The product must define whether a location with children can be archived, whether descendants must also be archived, and whether inactive locations can continue to appear in historical records. Never hard-delete referenced location records.

### 6.5 Location relationships

```mermaid
flowchart TD
    A[Location] --> B[Parent / Child Locations]
    A --> C[Assets Currently Located Here]
    A --> D[Work Requests and Work Orders]
    A --> E[PM Schedules]
    A --> F[Inspections]
    A --> G[Responsible Department]
    A --> H[Teams in Charge]
    A --> I[Default / Related Vendors]
    A --> J[Documents]
```

These are logical relationships. Where Work Orders or PM schedules are owned by separate services, those links should be exposed through APIs and stable IDs rather than cross-service direct writes.

---

## 7. Proposed database model — `core` schema

### 7.1 `core.location_types` (recommended controlled catalogue)

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `code` | VARCHAR(40) | Unique, required |
| `name` | VARCHAR(100) | Required |
| `description` | TEXT | Nullable |
| `is_root_type` | BOOLEAN | Identifies approved root types |
| `is_active` | BOOLEAN | Default true |
| `sort_order` | INTEGER | Optional |

### 7.2 `core.location_type_transitions` (recommended hierarchy rules)

| Column | Type | Rules |
|---|---|---|
| `parent_type_id` | UUID | FK to location_types |
| `child_type_id` | UUID | FK to location_types |
| `is_allowed` | BOOLEAN | Defaults through explicit seeded rows or allowed rows only |

Primary key: (`parent_type_id`, `child_type_id`). If using only allowed rows, `is_allowed` is unnecessary; choose one convention. This table supports strict configured transitions such as Plant → Area, once confirmed.

### 7.3 `core.locations`

| Column | Type | Rules / purpose |
|---|---|---|
| `id` | UUID | PK |
| `location_code` | VARCHAR(40) | Required; unique according to installation/org code policy |
| `name` | VARCHAR(160) | Required |
| `location_type_id` | UUID | FK to `location_types`, required |
| `parent_location_id` | UUID | Self-FK, nullable for root only |
| `status` | VARCHAR(20) | `ACTIVE`, `INACTIVE`, `ARCHIVED` |
| `description` | TEXT | Nullable |
| `address` | TEXT | Nullable; mainly useful for site/plant-level nodes |
| `department_id` | UUID | Optional FK to Core department |
| `barcode_value` | VARCHAR(160) | Nullable; unique when supplied if business rules require |
| `created_by_user_id` | UUID | Audit actor reference |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |
| `archived_at` | TIMESTAMPTZ | Nullable |

Use a self-FK for hierarchy and service-level checks for cycles and type compatibility. A plain self-FK prevents dangling parent IDs but does not prevent a hierarchy cycle.

### 7.4 `core.location_team_assignments`

| Column | Type | Rules |
|---|---|---|
| `location_id` | UUID | FK to locations |
| `team_id` | UUID | FK to Core teams |
| `responsibility_type` | VARCHAR(30) | e.g. `PRIMARY`, `SUPPORTING` |
| `created_at` | TIMESTAMPTZ | Required |

Composite primary key: (`location_id`, `team_id`). If `PRIMARY` must be unique per location, add a partial unique index or equivalent service validation.

### 7.5 `core.location_vendor_assignments`

| Column | Type | Rules |
|---|---|---|
| `location_id` | UUID | FK to locations |
| `vendor_id` | UUID | FK to Core vendor record |
| `relationship_type` | VARCHAR(40) | e.g. default service provider, site supplier |
| `is_default` | BOOLEAN | Optional; one default vendor according to agreed policy |
| `created_at` | TIMESTAMPTZ | Required |

If only one default vendor is needed, a `default_vendor_id` column on `locations` is simpler. Choose one representation to avoid storing the same relationship twice. The many-to-many assignment table is preferable if the UI must list multiple relevant vendors per location.

### 7.6 Location attachments

Use the common PostgreSQL-backed file model:

- `core.file_objects` — file name, content type, size, checksum, uploader and metadata.
- `core.file_contents` — binary `BYTEA` payload or equivalent shared storage representation.
- `core.location_attachments` — `location_id`, `file_object_id`, category, caption and sort order.

Keep blobs out of the `locations` row. Apply file size/type restrictions and permission checks on all content endpoints.

### 7.7 Indexes and integrity

Recommended indexes:

- Unique index on `location_code` under the agreed uniqueness scope.
- Index on `parent_location_id` for tree traversal.
- Index on `location_type_id` and `status` for filtered pickers.
- Index on assigned teams/vendors join keys.
- Optional path/closure-table optimization only if profiling later proves recursive queries are a bottleneck.

A V1 adjacency-list model (`parent_location_id`) is sufficient for most installations. Recursive CTEs can retrieve descendants. Do not introduce `ltree` or a closure table until there is a measured need.

---

## 8. Location ER diagram

```mermaid
erDiagram
    LOCATION_TYPES ||--o{ LOCATIONS : classifies
    LOCATIONS o|--o{ LOCATIONS : parent_child
    LOCATION_TYPES ||--o{ LOCATION_TYPE_TRANSITIONS : parent_type
    LOCATION_TYPES ||--o{ LOCATION_TYPE_TRANSITIONS : child_type
    DEPARTMENTS o|--o{ LOCATIONS : responsible_department
    LOCATIONS ||--o{ LOCATION_TEAM_ASSIGNMENTS : assigned_teams
    TEAMS ||--o{ LOCATION_TEAM_ASSIGNMENTS : supports
    LOCATIONS ||--o{ LOCATION_VENDOR_ASSIGNMENTS : vendor_links
    VENDORS ||--o{ LOCATION_VENDOR_ASSIGNMENTS : serves
    LOCATIONS ||--o{ LOCATION_ATTACHMENTS : has_documents
    FILE_OBJECTS ||--o{ LOCATION_ATTACHMENTS : attached_file

    LOCATION_TYPES {
        uuid id PK
        string code UK
        string name
        boolean is_root_type
        boolean is_active
    }
    LOCATION_TYPE_TRANSITIONS {
        uuid parent_type_id PK,FK
        uuid child_type_id PK,FK
    }
    LOCATIONS {
        uuid id PK
        string location_code UK
        string name
        uuid location_type_id FK
        uuid parent_location_id FK
        string status
        uuid department_id FK
    }
    LOCATION_TEAM_ASSIGNMENTS {
        uuid location_id PK,FK
        uuid team_id PK,FK
        string responsibility_type
    }
    LOCATION_VENDOR_ASSIGNMENTS {
        uuid location_id PK,FK
        uuid vendor_id PK,FK
        string relationship_type
        boolean is_default
    }
    LOCATION_ATTACHMENTS {
        uuid id PK
        uuid location_id FK
        uuid file_object_id FK
        string category
    }
```

The diagram is logical; the `DEPARTMENTS`, `TEAMS`, `VENDORS`, and `FILE_OBJECTS` tables are defined by their own Core specifications.

---

## 9. API outline

All endpoints use `/api/v1` and require authentication/authorization except the explicitly public/bootstrap routes defined elsewhere.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/locations` | List/search locations with filters and pagination |
| `POST` | `/api/v1/locations` | Create location |
| `GET` | `/api/v1/locations/{location_id}` | Location details |
| `PATCH` | `/api/v1/locations/{location_id}` | Update master fields |
| `PATCH` | `/api/v1/locations/{location_id}/parent` | Move location with cycle/type checks |
| `POST` | `/api/v1/locations/{location_id}/deactivate` | Deactivate under dependency rules |
| `POST` | `/api/v1/locations/{location_id}/archive` | Archive under dependency rules |
| `GET` | `/api/v1/locations/tree` | Return paginated/lazy-load tree roots or specified subtree |
| `GET` | `/api/v1/locations/{location_id}/children` | Child locations |
| `GET` | `/api/v1/locations/{location_id}/descendants` | Descendants when needed |
| `GET` | `/api/v1/locations/{location_id}/summary` | Authorized asset/WO/PM summaries from owning services |
| `GET` | `/api/v1/location-types` | Active types and allowed transitions for forms |
| `POST` | `/api/v1/locations/{location_id}/teams` | Assign responsible team |
| `POST` | `/api/v1/locations/{location_id}/vendors` | Link vendor |
| `GET` | `/api/v1/locations/{location_id}/documents` | List document metadata |
| `POST` | `/api/v1/locations/{location_id}/documents` | Upload a document to PostgreSQL-backed storage |
| `GET` | `/api/v1/locations/{location_id}/documents/{attachment_id}/content` | Stream authorized file content |

Use pagination or lazy loading for large trees. Avoid returning all descendants and all linked assets in a single response for large facilities.

---

## 10. Frontend structure

```text
web-frontend/src/features/locations/
├── api/
│   ├── locations.api.ts
│   └── locations.keys.ts
├── components/
│   ├── LocationForm.tsx
│   ├── LocationTree.tsx
│   ├── LocationTreeNode.tsx
│   ├── LocationPicker.tsx
│   ├── LocationBreadcrumbs.tsx
│   ├── LocationTypeSelect.tsx
│   ├── LocationTeamAssignment.tsx
│   └── LocationDocumentPanel.tsx
├── hooks/
│   ├── useLocations.ts
│   ├── useLocationTree.ts
│   ├── useCreateLocation.ts
│   └── useMoveLocation.ts
├── pages/
│   ├── LocationListPage.tsx
│   ├── CreateLocationPage.tsx
│   └── LocationDetailsPage.tsx
├── schemas/
│   └── location.schema.ts
├── types/
│   └── location.types.ts
└── utils/
    └── location.utils.ts
```

Use React Hook Form + Zod for form validation, Axios for requests, and TanStack Query for server state. Use shared tree/picker components where appropriate, but keep Location-specific rules in the Location feature.

### Permission examples

- `locations.read`
- `locations.create`
- `locations.update`
- `locations.move`
- `locations.deactivate`
- `locations.archive`
- `locations.manage_responsibility`
- `locations.documents.read`
- `locations.documents.upload`

These are proposed catalogue entries. The backend must enforce them and apply any site/department scope policy.

---

## 11. Validation, integrity, and acceptance criteria

### Validation rules

- Name, Code, Type and Status are required.
- Root locations must use an approved root type; child locations must have an allowed parent type.
- The new parent cannot be the location itself or any descendant.
- The backend re-checks the full proposed parent chain to prevent cycles and invalid transitions.
- Duplicate codes are rejected according to the chosen code uniqueness policy.
- Inactive or archived locations are not offered for normal new assignments.
- Location changes do not rewrite historical work-record snapshots.
- A location with active dependencies cannot be hard-deleted; deactivate/archive operations follow documented resolution rules.
- User permissions and any site/department scope are enforced at the API.
- File content access is authorized separately from location metadata access.

### Acceptance criteria

1. An authorized user can create a root location and valid child locations.
2. The API rejects invalid parent-child type combinations.
3. The API rejects self-parenting and all hierarchy cycles, including indirect cycles.
4. Tree and picker APIs return stable IDs, breadcrumbs, types and active status.
5. Leaf-only selection policy is respected by the frontend and backend where required.
6. Asset forms can resolve Site/Plant context consistently from the selected location ancestry.
7. Teams and vendors can be linked without duplicating their master records.
8. Location moves are transactional, audited and preserve historical Work Order context.
9. Deactivation/archive respects children and operational references.
10. Lists/tree traversal are indexed and tested with realistically sized hierarchies.
11. RBAC is enforced even if an API is called directly.
12. Documents are stored and retrieved via the shared PostgreSQL-backed file API without loading blob bytes in tree/list results.

---

## 12. Decisions to confirm before final migrations

1. **Canonical hierarchy order:** the supplied examples conflict on whether Area is above or below Building.
2. **Root type policy:** determine whether Site is a separate root, Plant is the root, or Site → Plant is the intended chain. The supplied baseline says Plants are root-level only but also lists Site as a type.
3. Whether the hierarchy allows skipping levels (e.g. Plant → Area without a Building) or mandates each immediate parent type.
4. Whether Zone is a peer of Area, a child of Area, or an independent location type.
5. Location Code generation policy: automatic sequential code vs user-provided code; define uniqueness scope.
6. Whether a location can have one primary department and multiple teams, and how default vendor assignment behaves.
7. Whether archiving a parent forces archiving descendants or requires them to be moved first.
8. Exact location tree performance requirements and whether simple recursive queries suffice.

These choices should be documented as a small decision record before enforcing database/application hierarchy rules.

---

## 13. Recommended implementation order

1. Resolve canonical location types and parent-child transition matrix.
2. Seed location types/allowed transitions.
3. Implement `locations` model, migration, constraints, and indexes.
4. Build create/edit/list/detail APIs with RBAC.
5. Implement recursive tree and cycle-safe move logic.
6. Build Location Tree, Location Picker, breadcrumbs, and form UI.
7. Add department/team/vendor assignments.
8. Add PostgreSQL-backed documents.
9. Integrate assets and Work Orders using stable Location IDs.
10. Test hierarchy rules, policy settings, large trees, history preservation, permissions and file handling.

**Design principle:** Keep one recursive Location model for the facility hierarchy, enforce the approved type transitions in the backend, and let Assets, Work Orders, inspections and PM reference locations rather than duplicating location names or Site records throughout the system.

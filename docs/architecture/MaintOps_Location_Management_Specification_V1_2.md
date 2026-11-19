# Generic CMMS — Location Management Specification (V1.2)

**Status:** V1.2 design baseline. Hierarchy, lifecycle and configuration defaults resolved (see Section 12).
**Service owner:** `main-backend` / Core Domain
**PostgreSQL schema:** `core`
**Deployment model:** Single-tenant, on-premises. Each customer runs its own frontend, backend services and database. There is no `organization_id` anywhere in this model.
**Model:** One recursive Location hierarchy; no duplicate `sites` entity
**Storage:** File metadata and binary content stored in PostgreSQL behind a storage interface

### Change log

**V1.2 → V1.2.1 (Plant-First Architecture Enhancement - Milestones L1–L4)**

| Area | Change |
|---|---|
| Architecture | **Plant-First Default Model**: Single-plant factory is the primary installation baseline. Controlled by `location.multi_site_enabled` in canonical `core.organization_settings.settings_json` (defaults to `false`, missing resolves to `false`). |
| Catalogue | **6-Type Default Operational Catalogue**: In default mode, exactly six operational types (`PLANT`, `AREA`, `BUILDING`, `FLOOR`, `ZONE`, `ROOM`) are returned. `SITE` remains registered in the database but is omitted from operational catalogue and selectors. |
| Hierarchy | **5-Tier Canonical Chain**: Default transition chain is `PLANT → AREA → BUILDING → FLOOR → ZONE → ROOM`. `FLOOR → ZONE` is active by default. Seven legacy shortcuts removed from default by Migration 0011 (admin-enableable). |
| Root Plants | **Multiple Root Plants Supported**: Installations natively support multiple independent root Plants (e.g. Plant A, Plant B, Plant C) without requiring a Site ancestor. |
| Multi-Site | **Dormant SITE Transitions**: Three transitions (`SITE → PLANT`, `SITE → AREA`, `SITE → BUILDING`) are preserved in database. Multi-site activation is controlled exclusively by MaintOps operator. |
| Concurrency | **Advisory Transaction Locking**: Coordinated shared/exclusive PostgreSQL transaction locks (`HIERARCHY_CONFIG_LOCK_KEY`) prevent races between configuration updates and location mutations. |
| Safety & Migration | **Migration 0011**: Conditional upgrade with 5-point safety check; deliberate non-destructive downgrade no-op preserving customer transition matrices. Existing-customer conversion explicitly deferred. |

**V1.1 → V1.2**

| Area | Change |
|---|---|
| Hierarchy | `Site → Plant` is now in the default matrix. A Site can contain several Plants; a Plant can also be a standalone root. |
| Zone | `Zone` is allowed under Area or Building only. `Floor → Zone` and `Plant → Zone` removed from the default (admin can re-enable). |
| Site resolution | Nearest ancestor-or-self whose type has `is_site_level`, **falling back to the root location** if none is flagged. Seeded: Site `true`, Plant `false`. |
| Deactivation | Blocked while active children exist. Setting `location.allow_deactivate_with_active_children` removed. A location cannot be reactivated while its parent is inactive. |
| Bulk lifecycle | New **deactivate subtree** and **archive subtree** actions with dry-run, leaf-first order, single transaction. |
| Defaults | `LOC-` prefix, `AUTO` codes from a PostgreSQL sequence, 20 MB files, allowed types PDF/PNG/JPG/JPEG/DOCX/XLSX, content validation, Area → Area disabled. |

**V1 → V1.1:** single-tenant wording, resolved hierarchy conflict, `is_site_level` flag, schema additions (`timezone`, `version`, `updated_by_user_id`, `sort_order`), archive-children-first, bulk import, subtree access scope, on-prem migration rules.

---

## 1. Purpose and scope

Location represents the physical and operational structure of the customer facility. It provides a hierarchy used to organize assets and support Work Requests, Work Orders, PM, inspections, teams, reporting, and access scope.

Location is a first-class master-data entity, not just a text field inside Asset or Work Order.

### V1 responsibilities

- Create, view, update, deactivate, reactivate, and archive locations.
- Build a recursive parent-child hierarchy.
- Store name, code, type, status, description, address and time zone.
- Link locations to a responsible department, teams, and vendors.
- Provide QR/barcode identification and documents.
- Support tree navigation, breadcrumbs, descendants, assets at a location, and context-specific selectors.
- Enforce installation policies such as mandatory site for assets and selectable leaf locations.
- Bulk import locations from CSV/Excel with a dry-run validation step.
- Bulk deactivate or archive a subtree safely.
- Support subtree-based access scope for users.

### V1 principles

- One recursive `core.locations` table represents all hierarchy levels.
- Do not create a separate `sites` table that duplicates top-level Location records.
- `parent_location_id` references another row in `core.locations`.
- Asset hierarchy and Location hierarchy are separate; assets reference their current location.
- Do not hard-delete locations that are referenced by assets or historical records.
- No multi-tenant constructs. One database serves one customer installation.

---

## 2. Location V1 field baseline

### 2.1 Basic Information

| Field | Required | Notes |
|---|---|---|
| Location Name | Yes | Trimmed, length-limited |
| Location Code | Yes | Unique across the installation, case-insensitive. Generated or entered per code policy (Section 4.1) |
| Location Type | Yes | Controlled type from `location_types` |
| Status | Yes | `ACTIVE`, `INACTIVE`, `ARCHIVED` |
| Description | No | Extra operational context |

### 2.2 Hierarchy

| Field | Required | Notes |
|---|---|---|
| Parent Location | Required for non-root types; empty for root types | Recursive reference to `core.locations` |

Root eligibility is determined by `location_types.is_root_type`. The service validates allowed parent-child type combinations and prevents cycles. A parent must be `ACTIVE` for normal creation and moves. Import/migration may use an explicit policy exception.

### 2.3 Physical Information

| Field | Required | Notes |
|---|---|---|
| Address | No | Plain text. Useful at Site/Plant level. No external map service in V1 (supports air-gapped installs) |
| Time Zone | No | IANA zone name (e.g. `Asia/Kolkata`). Descendants inherit the nearest ancestor's value. Defaults from an installation-level setting |
| Location Notes | No | Kept in Description unless a separate field has a clear use case |

### 2.4 Responsibility

| Field | Required | Notes |
|---|---|---|
| Primary Department | No | One department for owner/responsibility context |
| Teams in Charge | No | Many-to-many; at most one `PRIMARY` team, any number of `SUPPORTING` teams |
| Vendors | No | Many-to-many; at most one default vendor per location |

### 2.5 Digital Identification

| Field | Required | Notes |
|---|---|---|
| QR Code | Auto | Generated on demand from the stable location ID/URL. Do not store a QR image blob |
| Barcode | Optional | Separate nullable field, unique when supplied. Not required to equal Location Code |

### 2.6 Documents

- Site/location maps
- Drawings and floor plans
- Safety/access instructions
- Other location-related attachments

Use shared PostgreSQL-backed file storage behind a storage interface. Store attachment metadata and the link to the binary object separately from the location row. Limits and allowed types are in Section 7.6.

---

## 3. Location type hierarchy

### 3.1 Decisions

- **Plant-First Default Model:** MaintOps is primarily deployed as an on-premises solution for single-facility factory operations.
  - When multi-site is disabled (`location.multi_site_enabled = false`, default), `PLANT` is the primary operational root type.
  - `SITE` is omitted from the operational type catalogue, type selectors, and import wizards.
- **Multiple Independent Root Plants:** A single customer installation can contain multiple independent root Plants (e.g. HAL Tumkur: Plant A, Plant B, Plant C). No single-root-plant restriction or uniqueness constraint exists.
- **Root types:**
  - Single-factory mode: `PLANT` is the root type (`is_root_type = true`).
  - Multi-site mode: `SITE` is the root type (`is_root_type = true`).
- **Canonical 5-tier chain:** The approved default hierarchy is:
  `PLANT → AREA → BUILDING → FLOOR → ZONE → ROOM`
- **Zone:** Sits canonically under `FLOOR` (`FLOOR → ZONE` active by default per Migration 0011) and contains `ROOM` (`ZONE → ROOM`).
- **No arbitrary combinations:** A self-referencing foreign key does not make every pairing legal. The backend validates against the authoritative transitions matrix on create, move, and bulk import.
- **Per-customer configuration:** The matrix ships with safe defaults and remains configurable by authorized administrators via the transition matrix editor.

### 3.2 Default Plant-first transition matrix (L2 / Migration 0011)

In default mode (`location.multi_site_enabled = false`), the operational catalogue consists of 6 types and 5 active canonical transitions:

| Parent type | Allowed child types | Status in Default Mode |
|---|---|---|
| Plant | Area | Active (Canonical L2 chain) |
| Area | Building | Active (Canonical L2 chain) |
| Building | Floor | Active (Canonical L2 chain) |
| Floor | Zone | Active (Canonical L2 chain; enabled in Migration 0011) |
| Zone | Room | Active (Canonical L2 chain) |
| Site | Plant, Area, Building | Dormant in DB; active only when multi-site is enabled |
| Room | none | Terminal leaf type |

Disabled by default in Migration 0011 (administrators can re-enable shortcuts through the matrix editor if operationally required):
- `Plant → Building`
- `Area → Floor`, `Area → Room`, `Area → Zone`, `Area → Area`
- `Building → Room`, `Building → Zone`
- `Floor → Room`
- `Site → Zone`, `Plant → Zone`, `Zone → Zone`

```mermaid
flowchart TD
    P1["Plant A (Root)"] --> A1["Area"]
    P2["Plant B (Root)"] --> A2["Area"]
    P3["Plant C (Root)"] --> A3["Area"]
    A1 --> B["Building"]
    B --> F["Floor"]
    F --> Z["Zone"]
    Z --> R["Room"]
```

### 3.3 Site resolution and `is_site_level`

`is_site_level` marks types that represent the customer's site boundary for asset policy ("Mandatory Site in Asset") and reporting.

**Seed values:** `Site = true`, `Plant = false`.

**Resolution rule:** the site of a location is the nearest ancestor-or-self whose type has `is_site_level = true`. **If no ancestor or self is flagged, the root location of its tree is the site.**

Consequences:

| Layout | Resolved site |
|---|---|
| Site → Plant → Area | The Site |
| Standalone Plant → Area | The Plant (root fallback) |
| Mixed installation with both layouts | Each tree resolves correctly with no extra configuration |

An administrator may mark Plant as site-level if a Plant under a Site should itself count as the site boundary. Because this changes the resolved site for existing data, **changing `is_site_level` on a type is rejected once any location of that type exists.** Decide it at installation time. If a `site_location_id` cache is introduced later, any flag change would also require a full recompute.

### 3.4 Implementation approach

Use a configurable `location_types` catalogue and an allowed-rows-only `location_type_transitions` table. Seed both through migration. The service validates type compatibility on create and move. Storage stays recursive; changing the chain is a configuration change, not a schema change.

### 3.5 Multi-Site Configuration Mode and Concurrency Locking

#### 3.5.1 Multi-site configuration flag
- Stored exclusively in `core.organization_settings.settings_json` under key `location.multi_site_enabled`.
- Resolves strictly to `false` when missing or when not explicitly boolean `true`.
- Default for all fresh customer installations is `false`.
- The MaintOps operator controls activation directly in the customer database; there is no customer-facing toggle or separate settings table.

#### 3.5.2 Transition safety rules
- **Enabling multi-site:** Blocked with `409 Conflict` if any non-archived root Plant locations exist. A controlled conversion to assign Site parents is required before multi-site can be enabled. Existing-customer conversion is deferred.
- **Disabling multi-site:** Blocked with `409 Conflict` if any non-archived Site locations exist.

#### 3.5.3 Hierarchy configuration advisory locking
To prevent race conditions between configuration mode changes, transition matrix edits, and concurrent location operations, MaintOps enforces PostgreSQL transaction-level advisory locks using a deterministic key (`HIERARCHY_CONFIG_LOCK_KEY` = SHA-256("core.locations.hierarchy_configuration")[:8]):
- **Shared Lock (`pg_advisory_xact_lock_shared`):** Acquired during `create_location`, `move_location`, and `commit_import`. Allows concurrent location mutations while blocking during configuration or matrix updates.
- **Exclusive Lock (`pg_advisory_xact_lock`):** Acquired during `update_organization_settings` (when `location.multi_site_enabled` changes) and `replace_transition_matrix`. Blocks all concurrent hierarchy mutations until transaction commit or rollback.

---

## 4. Create Location form

```text
CREATE LOCATION

1. BASIC INFORMATION
   Location Name *
   Location Code * [auto-generated or entered per code policy]
   Location Type *
   Status *
   Description

2. HIERARCHY
   Parent Location [disabled for root types]

3. PHYSICAL INFORMATION
   Address
   Time Zone

4. RESPONSIBILITY
   Primary Department
   Teams in Charge
   Vendors / Default Vendor

5. IDENTIFICATION
   QR Code [generated/displayed after save]
   Barcode

6. DOCUMENTS
   Maps, drawings, safety instructions, other files

[Cancel] [Create Location]
```

A draft action is not included. Add it only if the product defines draft location semantics.

### 4.1 Location code policy

Installation-level setting `location.code_mode`:

- `AUTO` (default): the system generates a sequential code from a PostgreSQL sequence, using the configured prefix. Example: `LOC-000001`, `LOC-000002`.
- `MANUAL`: the user enters the code.

Rules:

- The default prefix is `LOC-`. It is independent of location type.
- Codes are unique across the installation, case-insensitive.
- Sequence values can have gaps after rolled-back or failed inserts. The system does not promise gapless numbering.
- Codes are stable after creation. A change is allowed only with the `locations.change_code` permission and is audited.
- Manual entry remains available through configuration.

### 4.2 Context-sensitive form behavior

- If the selected type is a root type, Parent Location is disabled and empty.
- If the selected type is not a root type, require a parent whose type is allowed by the matrix.
- The parent picker filters to allowed parent types for the selected type.
- Do not offer inactive/archived locations as new parents.
- If `Mandatory Site in Asset` is enabled, asset forms must select a location that resolves to a site per Section 3.3.
- If `Only allow selecting the leaf location` is enabled, pickers used for asset and work-order selection permit only terminal locations. Tree navigation still shows non-leaf nodes for expansion. The backend enforces this too.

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

Cross-service panels use the owning service's API. For example, PM schedule summaries come from PM, not direct queries against another service's private tables. Hide unavailable module panels based on entitlement and permissions.

---

## 6. Key workflows

### 6.1 Create a Location

```mermaid
flowchart TD
    A[Authorized User Opens Locations] --> B[Create Location Form]
    B --> C[Load Type Catalogue and Allowed Parent Types]
    C --> D[Enter Name, Type, Parent and Optional Details]
    D --> E[Frontend Validation]
    E --> F{Valid?}
    F -- No --> G[Show Errors]
    G --> D
    F -- Yes --> H[Submit to Core API]
    H --> I[Backend Checks Permission, Scope and Hierarchy Policy]
    I --> J{Valid?}
    J -- No --> K[Return Validation Error]
    K --> D
    J -- Yes --> L[Generate or Validate Location Code]
    L --> M[Create Location]
    M --> N[Save Responsibility and Attachment Links]
    N --> O[Audit Creation]
    O --> P[Open Location Detail]
```

### 6.2 Browse hierarchy and select a location

```mermaid
flowchart TD
    A[Open Location Tree / Picker] --> B[Load Root Locations within User Scope]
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
    B --> C[Validate User Permission and Scope on Old and New Parent]
    C --> D[Validate New Parent Type via Matrix]
    D --> E[Check New Parent Is Not Self or Descendant]
    E --> F[Check New Parent Is Active]
    F --> G[Validate Root and Site Policy]
    G --> H{All Valid?}
    H -- No --> I[Reject and Explain]
    H -- Yes --> J[Update Parent Transactionally with Version Check]
    J --> K[Record Old and New Parent in Audit]
    K --> L[Refresh Breadcrumbs and Derived Site Context]
```

Do not cascade-update historical Work Order location snapshots. A Work Order preserves the location context recorded for the maintenance event.

### 6.4 Deactivate, reactivate or archive a location

```mermaid
flowchart TD
    A[Request Deactivation or Archive] --> B[Check Permissions and Scope]
    B --> C[Check Children]
    C --> D[Check Referenced Assets]
    D --> E[Check Open Work Orders and Active PM References]
    E --> F{Blocking Dependencies?}
    F -- Yes --> G[Return Blocking List; Operation Rejected]
    F -- No --> H[Set Inactive or Archived Status]
    H --> I[Record Audit Event]
```

**Rules**

| Operation | Rule |
|---|---|
| Deactivate | Blocked if any child is `ACTIVE` |
| Deactivate | Blocked if open Work Orders or active PM references exist |
| Reactivate | Blocked while the parent is not `ACTIVE` |
| Archive | All children must already be `ARCHIVED` or moved elsewhere |
| Move | New parent must be `ACTIVE` |
| Historical records | Original location references and snapshots are preserved |

Rationale: an inactive parent with an active child lets an operator select an operational location under an out-of-service parent, which produces inconsistent work and reports.

Inactive and archived locations remain visible in historical records and reports but are excluded from pickers for new assignments. Never hard-delete referenced location records.

### 6.5 Deactivate or archive a subtree

Taking a large Plant out of service one node at a time is impractical, so the product provides a subtree action. It does not relax the rules above: a parent never becomes inactive while a child is active.

```mermaid
flowchart TD
    A[Request Deactivate or Archive Subtree] --> B[Check Permission and Scope on Root of Subtree]
    B --> C[Dry-run: Evaluate Every Descendant]
    C --> D{Any Blocking Dependencies?}
    D -- Yes --> E[Return Full Blocking List Grouped by Location]
    D -- No --> F[User Confirms]
    F --> G[Apply Leaf-first in One Transaction]
    G --> H[Audit One Batch Event plus Per-location Entries]
```

Rules:

- The dry-run is always performed and returns every blocker (open Work Orders, active PM references, referenced assets where policy requires) grouped by location.
- If anything blocks, nothing changes. There is no partial apply.
- On confirmation, descendants are changed leaf-first, then the root of the subtree, inside a single transaction.
- Subtree deactivation and subtree archive are separate actions with separate permissions.
- Subtree actions require scope over the entire subtree.

### 6.6 Location relationships

```mermaid
flowchart TD
    A[Location] --> B[Parent / Child Locations]
    A --> C[Assets Currently Located Here]
    A --> D[Work Requests and Work Orders]
    A --> E[PM Schedules]
    A --> F[Inspections]
    A --> G[Responsible Department]
    A --> H[Teams in Charge]
    A --> I[Vendors]
    A --> J[Documents]
```

These are logical relationships. Where Work Orders or PM schedules are owned by separate services, links are exposed through APIs and stable IDs, never cross-service direct writes.

### 6.7 Bulk import

Each customer onboards from scratch, usually from Excel, so import is a V1 requirement.

```mermaid
flowchart TD
    A[Upload CSV or XLSX] --> B[Parse and Map Columns]
    B --> C[Dry-run Validation]
    C --> D[Check Types, Parents, Codes, Cycles, Duplicates]
    D --> E{Errors?}
    E -- Yes --> F[Downloadable Error Report by Row]
    F --> A
    E -- No --> G[User Confirms Commit]
    G --> H[Create in Parent-before-Child Order, One Transaction]
    H --> I[Audit Import Batch]
```

Rules:

- Template columns: `location_code` (optional in `AUTO` mode), `name`, `type_code`, `parent_code`, `status`, `description`, `address`, `timezone`, `department`, `barcode_value`.
- Parents are referenced by `parent_code`, either an existing location or an earlier row in the same file. The importer orders rows topologically.
- Dry-run is mandatory before commit and creates no records.
- The commit is all-or-nothing per file, with a configurable row limit.
- Import follows the same type matrix and code rules as manual creation. Any exception policy (for example inactive parents) must be explicit.
- Teams and vendors may be linked by name or code if they already exist. Import does not create them.

### 6.8 Subtree access scope

A user (or role assignment) may be restricted to one or more location subtrees. Access to a location implies access to all descendants.

- Lists, tree, pickers, summaries and detail endpoints filter by the user's allowed subtrees.
- Create and move operations require scope on the target parent. Moving requires scope on both old and new parents.
- Scope is enforced in the backend, not only in the UI.
- Unscoped users (administrators or global roles) see the full tree.

---

## 7. Database model — `core` schema

No table in this model carries a tenant or organization column.

### 7.1 `core.location_types`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `code` | VARCHAR(40) | Unique, required |
| `name` | VARCHAR(100) | Required; display label, customer-editable |
| `description` | TEXT | Nullable |
| `is_root_type` | BOOLEAN | Approved root types |
| `is_site_level` | BOOLEAN | Site-boundary flag for site resolution (Section 3.3). Immutable once locations of the type exist |
| `is_active` | BOOLEAN | Default true |
| `sort_order` | INTEGER | Optional |

Seed: Site (`is_root_type` true, `is_site_level` true), Plant (`is_root_type` true, `is_site_level` false), Area, Building, Floor, Zone, Room (all false).

### 7.2 `core.location_type_transitions`

| Column | Type | Rules |
|---|---|---|
| `parent_type_id` | UUID | FK to `location_types` |
| `child_type_id` | UUID | FK to `location_types` |

Primary key: (`parent_type_id`, `child_type_id`). **Allowed-rows-only convention:** a pair is legal only if a row exists. There is no `is_allowed` column. Removing a row is blocked when any existing location uses that parent-child type pair.

### 7.3 `core.locations`

| Column | Type | Rules / purpose |
|---|---|---|
| `id` | UUID | PK |
| `location_code` | VARCHAR(40) | Required; unique across the installation (case-insensitive) |
| `name` | VARCHAR(160) | Required |
| `location_type_id` | UUID | FK to `location_types`, required |
| `parent_location_id` | UUID | Self-FK, nullable for root only |
| `status` | VARCHAR(20) | `ACTIVE`, `INACTIVE`, `ARCHIVED` (CHECK constraint) |
| `description` | TEXT | Nullable |
| `address` | TEXT | Nullable |
| `timezone` | VARCHAR(64) | Nullable IANA name; inherited from nearest ancestor if null |
| `department_id` | UUID | Optional FK to Core department |
| `barcode_value` | VARCHAR(160) | Nullable; unique when supplied |
| `sort_order` | INTEGER | Order among siblings; default 0 |
| `version` | INTEGER | Optimistic concurrency; incremented on every update |
| `created_by_user_id` | UUID | Audit actor |
| `updated_by_user_id` | UUID | Audit actor |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |
| `archived_at` | TIMESTAMPTZ | Nullable |

A plain self-FK prevents dangling parent IDs but not cycles. Cycle, type-compatibility and status checks are service-level and run inside the same transaction as the write. Add a CHECK that `parent_location_id <> id`.

Location codes in `AUTO` mode are generated from a dedicated PostgreSQL sequence.

### 7.4 `core.location_team_assignments`

| Column | Type | Rules |
|---|---|---|
| `location_id` | UUID | FK to locations |
| `team_id` | UUID | FK to Core teams |
| `responsibility_type` | VARCHAR(30) | `PRIMARY` or `SUPPORTING` |
| `created_at` | TIMESTAMPTZ | Required |

Composite PK: (`location_id`, `team_id`). Partial unique index on (`location_id`) `WHERE responsibility_type = 'PRIMARY'` allows at most one primary team per location.

### 7.5 `core.location_vendor_assignments`

| Column | Type | Rules |
|---|---|---|
| `location_id` | UUID | FK to locations |
| `vendor_id` | UUID | FK to Core vendor record |
| `relationship_type` | VARCHAR(40) | e.g. service provider, site supplier |
| `is_default` | BOOLEAN | Default false |
| `created_at` | TIMESTAMPTZ | Required |

Composite PK: (`location_id`, `vendor_id`). Partial unique index on (`location_id`) `WHERE is_default` allows at most one default vendor per location. There is no `default_vendor_id` column on `locations`; the relationship is stored once.

### 7.6 Location attachments

Use the common PostgreSQL-backed file model:

- `core.file_objects`: file name, content type, size, checksum, uploader and metadata.
- `core.file_contents`: binary `BYTEA` payload.
- `core.location_attachments`: `id`, `location_id`, `file_object_id`, `category`, `caption`, `sort_order`.

Rules:

- Keep blobs out of the `locations` row and out of list/tree queries.
- Access all binary content through a **storage interface** so a future move to object storage needs no API change.
- **Maximum size:** 20 MB per file by default, configurable by an installation administrator.
- **Allowed types by default:** PDF, PNG, JPG/JPEG, DOCX, XLSX. Macro-enabled formats (`.docm`, `.xlsm`) are not allowed.
- **Validate the actual file content** (signature/magic bytes), not only the extension or the browser-supplied MIME type.
- Authorize content endpoints separately from location metadata.
- Optional later: a pluggable antivirus scan hook on upload for security-conscious customers. Not required for V1.
- Document the database backup growth implication for customer IT teams. Many drawings and plans will grow backup size and duration.

### 7.7 Installation settings used by Location

Stored in the shared installation settings mechanism, not per organization:

| Key | Default | Purpose |
|---|---|---|
| `location.multi_site_enabled` | `false` | Enables multi-site hierarchy mode (SITE type active, Sites contain Plants). Controlled strictly by MaintOps operator; missing resolves to `false` |
| `location.code_mode` | `AUTO` | `AUTO` or `MANUAL` code entry |
| `location.code_prefix` | `LOC-` | Prefix for generated codes |
| `location.mandatory_site_in_asset` | `false` | Assets must resolve to a site per Section 3.3 |
| `location.leaf_only_selection` | `false` | Pickers for assets/work orders allow only leaves |
| `location.default_timezone` | deployment value | Fallback time zone |
| `location.import_max_rows` | `5000` | Per-file import limit |
| `files.max_size_mb` | `20` | Per-file document size limit |
| `files.allowed_types` | `pdf,png,jpg,jpeg,docx,xlsx` | Allowed document types |

`location.allow_deactivate_with_active_children` is intentionally **not** a setting. The rule in Section 6.4 is fixed.

### 7.8 Indexes and integrity

- Unique index on `lower(location_code)`.
- Index on `parent_location_id` for tree traversal.
- Index on (`location_type_id`, `status`) for filtered pickers.
- Partial unique indexes for primary team, default vendor, and `barcode_value WHERE barcode_value IS NOT NULL`.
- Indexes on assignment join keys.
- Optional later optimization: a cached `site_location_id` column on `locations` if site resolution becomes hot. Consider this before `ltree` or a closure table. Do not add either until profiling shows a measured need.

An adjacency-list model with recursive CTEs is sufficient for most installations.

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
        boolean is_site_level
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
        string timezone
        uuid department_id FK
        int sort_order
        int version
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

`DEPARTMENTS`, `TEAMS`, `VENDORS` and `FILE_OBJECTS` are defined by their own Core specifications.

---

## 9. API outline

All endpoints use `/api/v1` and require authentication and authorization except explicitly public/bootstrap routes defined elsewhere. All list/tree/detail endpoints apply subtree access scope.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/locations` | List/search with filters and pagination |
| `POST` | `/api/v1/locations` | Create location |
| `GET` | `/api/v1/locations/{location_id}` | Location details, including resolved site |
| `PATCH` | `/api/v1/locations/{location_id}` | Update master fields (requires `version`) |
| `PATCH` | `/api/v1/locations/{location_id}/parent` | Move with cycle/type/scope checks |
| `POST` | `/api/v1/locations/{location_id}/deactivate` | Deactivate a single location under the rules in 6.4 |
| `POST` | `/api/v1/locations/{location_id}/reactivate` | Reactivate; rejected while parent is inactive |
| `POST` | `/api/v1/locations/{location_id}/archive` | Archive a single location under the rules in 6.4 |
| `POST` | `/api/v1/locations/{location_id}/deactivate-subtree` | Subtree deactivation; `dry_run=true` returns blockers |
| `POST` | `/api/v1/locations/{location_id}/archive-subtree` | Subtree archive; `dry_run=true` returns blockers |
| `GET` | `/api/v1/locations/tree` | Lazy-load tree roots or a subtree |
| `GET` | `/api/v1/locations/{location_id}/children` | Child locations |
| `GET` | `/api/v1/locations/{location_id}/descendants` | Descendants, paginated |
| `GET` | `/api/v1/locations/{location_id}/summary` | Asset/WO/PM summaries from owning services |
| `GET` | `/api/v1/location-types` | Active types and allowed transitions for forms |
| `POST` | `/api/v1/location-types` | Create type (admin) |
| `PATCH` | `/api/v1/location-types/{type_id}` | Edit type label/flags (admin); `is_site_level` rejected once locations of the type exist |
| `PUT` | `/api/v1/location-types/transitions` | Adjust transition matrix; rejected if it would orphan existing data |
| `POST` | `/api/v1/locations/{location_id}/teams` | Assign responsible team |
| `DELETE` | `/api/v1/locations/{location_id}/teams/{team_id}` | Remove team assignment |
| `POST` | `/api/v1/locations/{location_id}/vendors` | Link vendor |
| `DELETE` | `/api/v1/locations/{location_id}/vendors/{vendor_id}` | Remove vendor link |
| `GET` | `/api/v1/locations/{location_id}/documents` | List document metadata |
| `POST` | `/api/v1/locations/{location_id}/documents` | Upload a document (size, type and content validation) |
| `GET` | `/api/v1/locations/{location_id}/documents/{attachment_id}/content` | Stream authorized file content |
| `GET` | `/api/v1/locations/import/template` | Download import template |
| `POST` | `/api/v1/locations/import/validate` | Dry-run validation, returns row-level report |
| `POST` | `/api/v1/locations/import/commit` | Commit a validated import batch |

Use pagination or lazy loading for large trees. Never return all descendants and all linked assets in a single response for large facilities.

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
│   ├── LocationVendorAssignment.tsx
│   ├── LocationDocumentPanel.tsx
│   ├── LocationImportWizard.tsx
│   ├── LocationSubtreeActionDialog.tsx
│   └── LocationTypeMatrixEditor.tsx
├── hooks/
│   ├── useLocations.ts
│   ├── useLocationTree.ts
│   ├── useCreateLocation.ts
│   ├── useMoveLocation.ts
│   ├── useSubtreeAction.ts
│   └── useLocationImport.ts
├── pages/
│   ├── LocationListPage.tsx
│   ├── CreateLocationPage.tsx
│   ├── LocationDetailsPage.tsx
│   ├── LocationImportPage.tsx
│   └── LocationTypeSettingsPage.tsx
├── schemas/
│   └── location.schema.ts
├── types/
│   └── location.types.ts
└── utils/
    └── location.utils.ts
```

Use React Hook Form + Zod for form validation, Axios for requests, and TanStack Query for server state. Use shared tree/picker components where appropriate, but keep Location-specific rules in the Location feature. Handle `409` version conflicts from concurrent edits with a clear reload prompt. The matrix editor shows the disabled-by-default transitions (Section 3.2) as one-click toggles.

### Permission catalogue (proposed)

- `locations.read`
- `locations.create`
- `locations.update`
- `locations.move`
- `locations.deactivate`
- `locations.deactivate_subtree`
- `locations.reactivate`
- `locations.archive`
- `locations.archive_subtree`
- `locations.import`
- `locations.change_code`
- `locations.manage_responsibility`
- `locations.documents.read`
- `locations.documents.upload`
- `location_types.manage`

The backend enforces these and applies subtree scope.

---

## 11. Validation, integrity, and acceptance criteria

### Validation rules

- Name, Code, Type and Status are required (Code may be system-generated in `AUTO` mode).
- Root locations use a type with `is_root_type = true`; child locations require a parent whose type has a transition row to the child type.
- The new parent cannot be the location itself or any descendant. The backend re-checks the full proposed parent chain.
- Duplicate codes (case-insensitive) and duplicate barcodes are rejected.
- Inactive or archived locations are not offered for new assignments or as new parents.
- Deactivation is rejected while any child is `ACTIVE`; reactivation is rejected while the parent is not `ACTIVE`.
- Archive is rejected while any child is not `ARCHIVED`.
- Updates and moves carry `version`; stale versions are rejected.
- Location changes do not rewrite historical work-record snapshots.
- A location with dependencies cannot be hard-deleted.
- Type-matrix edits that would invalidate existing parent-child rows are rejected.
- `is_site_level` cannot be changed once locations of that type exist.
- Uploaded files are validated for size, allowed type and actual content.
- User permissions and subtree scope are enforced at the API.
- File content access is authorized separately from location metadata access.

### Acceptance criteria

1. An authorized user can create root locations (Site or Plant) and valid child locations, including Plant under Site.
2. The API rejects invalid parent-child type combinations and accepts valid level-skipping combinations.
3. Disabled-by-default combinations (Area → Area, Site → Zone, Plant → Zone, Floor → Zone, Zone → Zone) are rejected until an admin enables them.
4. The API rejects self-parenting and all hierarchy cycles, including indirect cycles.
5. Tree and picker APIs return stable IDs, breadcrumbs, types and active status, within user scope.
6. Leaf-only selection policy is enforced by both frontend and backend.
7. Site resolution returns the nearest flagged ancestor-or-self, and the root when none is flagged. A standalone Plant resolves to itself; a Plant under a Site resolves to the Site.
8. Teams and vendors link without duplicating master records; at most one primary team and one default vendor per location.
9. Moves are transactional, version-checked, audited, and preserve historical Work Order context.
10. Deactivating a location with an active child is rejected and lists the blockers.
11. Reactivating a location whose parent is inactive is rejected.
12. Archive is rejected while any child is not archived; the response lists blockers.
13. Subtree deactivate/archive performs a dry-run, applies leaf-first in one transaction, and changes nothing if any blocker exists.
14. Bulk import dry-run reports row-level errors without creating data; commit creates parents before children atomically.
15. A matrix edit that would orphan existing locations is rejected.
16. Uploads over the size limit, with a disallowed type, or whose content does not match the declared type are rejected.
17. Lists and tree traversal are indexed and tested with realistically sized hierarchies.
18. RBAC and subtree scope are enforced even when APIs are called directly.
19. Documents are stored and retrieved via the shared file API without loading blob bytes in tree/list results.
20. Migrations apply cleanly to a database that already contains realistic data.

---

## 12. Decision record

### Resolved

| # | Decision | Outcome |
|---|---|---|
| 1 | Tenancy | Single-tenant, on-prem per customer. No `organization_id`. |
| 2 | Code uniqueness | Unique across the installation, case-insensitive. |
| 3 | Canonical hierarchy | Matrix in Section 3.2. The conflicting V1 examples are withdrawn. |
| 4 | Root types | `Site` and `Plant` can each be a root. |
| 5 | Site → Plant | Included in the default matrix. A Site may contain several Plants. |
| 6 | Level skipping | Allowed; governed by the transitions matrix. |
| 7 | Zone | Under Area or Building only; may contain Rooms. Floor → Zone, Plant → Zone, Site → Zone and Zone → Zone disabled by default and admin-enableable. |
| 8 | Area nesting | `Area → Area` disabled by default; admin-enableable through the matrix. |
| 9 | Site resolution | Nearest ancestor-or-self with `is_site_level`, falling back to the root. Seed: Site `true`, Plant `false`. |
| 10 | Changing `is_site_level` | Rejected once locations of that type exist. Decide at installation time. |
| 11 | Deactivation | Blocked while active children, open Work Orders or active PM references exist. No setting to override. |
| 12 | Reactivation | Blocked while the parent is not active. |
| 13 | Archive | Children must be archived or moved first; no silent cascade. |
| 14 | Subtree actions | Deactivate and archive subtree with dry-run, leaf-first, single transaction, all-or-nothing. |
| 15 | Type matrix management | Seeded by migration, admin-editable, blocked if it would orphan data. |
| 16 | Code policy | `AUTO` by default, `LOC-` prefix, sequential from a PostgreSQL sequence, no gapless guarantee, manual mode via configuration. |
| 17 | Documents | 20 MB per file (configurable); PDF, PNG, JPG/JPEG, DOCX, XLSX; content validation; macro formats excluded. |
| 18 | Default vendor | Junction table with partial unique index; no `default_vendor_id` column. |
| 19 | Primary department / teams | One department; many teams with at most one `PRIMARY`. |
| 20 | Import | CSV/Excel with mandatory dry-run in V1. |
| 21 | Access scope | Subtree-based, enforced in the backend. |
| 22 | Concurrency | Optimistic via `version` column. |
| 23 | Plant-First Model | Default installation model is single-factory with `location.multi_site_enabled = false`. Operational catalogue has 6 types (`PLANT`, `AREA`, `BUILDING`, `FLOOR`, `ZONE`, `ROOM`); `SITE` is omitted from operational catalogue and UI selectors. |
| 24 | Multiple Root Plants | Installations natively support multiple independent root Plants (e.g. Plant A, Plant B, Plant C) without requiring a Site ancestor. |
| 25 | Default 5-Tier Chain | Canonical hierarchy `PLANT → AREA → BUILDING → FLOOR → ZONE → ROOM`. `FLOOR → ZONE` is active by default. Seven legacy shortcuts removed from default by Migration 0011 (admin-re-enableable via matrix editor). |
| 26 | Dormant Site Transitions | Three Site transitions (`SITE → PLANT`, `SITE → AREA`, `SITE → BUILDING`) are preserved in database for future multi-site mode activation. |
| 27 | Advisory Transaction Locking | Deterministic PostgreSQL transaction-level advisory locks (`HIERARCHY_CONFIG_LOCK_KEY`). Shared locks for normal mutations; exclusive locks for multi-site setting changes and transition matrix replacements. |
| 28 | Existing-Customer Conversion | Explicitly deferred. Enabling multi-site when root Plants exist is rejected with 409 Conflict until a dedicated conversion workflow is designed. |

### Still open

1. Whether customers need CAD formats (DWG, DXF) as allowed document types, or whether PDF exports are enough.
2. Expected maximum number of locations per installation, to size indexing and decide whether a `site_location_id` cache is worthwhile.
3. Whether an antivirus scan hook is a V1 requirement for any target customer, or deferred.

---

## 13. On-prem delivery rules

Because customers control when and how they upgrade:

- All schema changes and seed data ship as **forward-only, versioned migrations**. No manual SQL scripts.
- Migrations are idempotent where practical and tested against databases containing realistic data, not only empty ones.
- Seeded types and transitions are inserted by migration; later default changes ship as new migrations that never overwrite customer edits.
- No runtime dependency on external services (map tiles, CDNs, public APIs). The product must work on an isolated network.
- Document the impact of PostgreSQL-stored files on database size and backup time.
- Installation settings in Section 7.7 are set at install time and editable by an administrator without redeploying. `is_site_level` should be reviewed at install time because it is locked once data exists.

---

## 14. Recommended implementation order

1. Record the decisions from Section 12 and close the three open items.
2. Write migrations: `location_types`, `location_type_transitions`, seed default matrix and site-level flags.
3. Write migrations: `locations`, code sequence, assignments, attachments, constraints and indexes.
4. Implement create/edit/list/detail APIs with RBAC, code policy and optimistic concurrency.
5. Implement recursive tree, cycle-safe move logic, type validation and site resolution.
6. Implement deactivate, reactivate and archive rules, then the subtree actions with dry-run.
7. Add subtree access scope.
8. Build Location Tree, Picker, breadcrumbs and form UI.
9. Add department, team and vendor assignments.
10. Add PostgreSQL-backed documents behind the storage interface with size, type and content validation.
11. Build bulk import with dry-run and error report.
12. Add type-matrix admin UI.
13. Integrate assets and Work Orders using stable Location IDs and site resolution.
14. Test hierarchy rules, lifecycle rules, policy settings, large trees, history preservation, permissions, scope, file handling and upgrade migrations.

**Design principle:** Keep one recursive Location model for the facility hierarchy, enforce the configured type transitions in the backend, and let Assets, Work Orders, inspections and PM reference locations by stable ID rather than duplicating location names or Site records throughout the system.

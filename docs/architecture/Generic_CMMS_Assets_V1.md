# MaintOps — Asset Management Specification (V1.1)

**Document status:** Product requirements baseline for phased implementation  
**Version:** 1.1  
**Updated:** 26 November 2026  
**Service owner:** `main-backend` / Core Domain  
**Database schema:** `core`  
**Frontend:** `web-frontend` (React + TypeScript)  
**Implementation status:** Specification only — no AM implementation is authorized by this document alone

> **Purpose of this revision:** Replace conflicting assumptions in the earlier draft with the decisions confirmed during the Asset Management requirements discussion. This is the working V1 baseline for architecture refinement and phased implementation.

---

## 1. Scope and product intent

The Asset Management module is the authoritative register for assets managed by a customer installation. It provides a stable identity, optional classification, asset level, operational status, optional physical location, flexible asset-to-asset hierarchy, equipment details, dates, technical notes, optional performance metrics and document associations.

V1 focuses on:

- Registering and maintaining assets.
- Automatically generating the backend-owned Asset Code.
- Managing customer-defined Asset Categories.
- Maintaining the four agreed Asset Levels and four operational statuses.
- Supporting flexible parent-child relationships independent of Asset Level.
- Displaying and finding assets through the Asset Master page.
- Reusing existing Location Management and document storage capabilities where relevant.

Work Orders, Preventive Maintenance, inventory, CBM/PdM and advanced asset analytics remain separate capabilities. The two maintenance date fields in this specification are manual asset information and are not derived from those modules.

### 1.1 V1 boundaries

The following are not part of the confirmed V1 Asset master scope unless separately approved:

- Customer Asset Tag / customer Asset Number.
- A Site-specific asset identifier, Site-based numbering or Site-based uniqueness rule.
- A separate Site master or a new Site relationship owned by Asset Management.
- Category codes, subcategories, category templates or a complex taxonomy engine.
- Dynamic/JSON technical-specification attributes.
- Production Asset, Bottleneck, Critical Path and IoT-enabled flags.
- SAP references, QR/barcode identifiers, financial/ownership fields, vendor/team assignments and Asset BOM.
- Sensor telemetry, health-score calculation, OEE calculation, PdM/CBM engines or automatic maintenance-date calculation.
- Bulk upload and export workflows until their file format, validation, permissions and expected behavior are approved.

Items visible in reference screenshots but not listed as confirmed V1 requirements are identified as deferred rather than silently added to the data model.

---

## 2. Core domain rules

### 2.1 Asset Level is an attribute, not a hierarchy rule

Every asset has one Asset Level value. Asset Level describes that asset only. It does not determine whether the asset can be a parent or child, and it is not linked to Location Level.

The V1 Asset Level options are exactly:

1. `Unassigned`
2. `Component`
3. `Equipment`
4. `Station`
5. `Line`
6. `Area`
7. `Plant`

If no value is explicitly selected, the default is `Unassigned`.

No parent/child compatibility matrix is to be applied. Examples that must be allowed include Equipment → Equipment, Component → Component, Plant as a child of Equipment, and Station as a child of Component.

### 2.2 Asset hierarchy is independent

The asset hierarchy represents a parent-child relationship between Asset records:

- Each asset has zero or one direct parent.
- Each asset may have zero or many direct children.
- A parent is optional; standalone assets are valid.
- Any Asset Level may be parent or child of any other Asset Level.
- The hierarchy may contain multiple levels; do not impose a fixed Plant → Area → Line → Station → Equipment → Component sequence.
- An asset cannot be its own parent.
- Circular relationships must be prevented, including cycles created through concurrent updates.
- Changing Asset Level must not change the parent-child relationship.

V1 should use a self-referencing `parent_asset_id` relationship if it matches the existing SQLAlchemy and PostgreSQL conventions. Use recursive queries for ancestry and descendants. Do not impose an arbitrary 20-level business limit; use query/resource safeguards without making a shallower hierarchy rule part of product behavior.

### 2.3 Physical location is separate

An asset may optionally reference an existing physical Location through the existing Location Management module. Physical Location and Asset hierarchy are independent:

- `parent_asset_id` identifies the asset parent.
- `location_id` identifies where the asset is physically located.
- Neither relationship is inferred from the other.
- Assets without a physical Location are valid unless an existing organization policy explicitly requires one and the product owner approves retaining that policy for Asset Management.

Do not map Asset Level to Location Type. Do not create a duplicate Site or Location model. V1 has no separate Site field, Site-specific identifier, or Site-based numbering rule. If a Site label is later needed for display, derive it from existing Location Management data rather than creating competing asset master data.

### 2.4 Operational status and archival are different

The four operational Asset Status values are exactly:

- `Active`
- `Inactive`
- `Under Maintenance`
- `Decommissioned`

Default status on creation: `Active`.

Archival is a separate record-management state, not a fifth Asset Status. An asset may retain its operational status while its record is archived. Use the existing project archival convention (for example, `archived_at`) rather than adding `Archived` to the operational status enum.

The Asset Master page has a current/unarchived listing and a separate Archived listing. The current/unarchived listing may contain assets with any of the four operational statuses. UI labels must not imply that every unarchived record has operational status `Active`.

Record operational status changes in an auditable history. Archiving must not silently overwrite the operational status.

---

## 3. Asset identification

### 3.1 V1 identifiers

V1 uses only:

| Identifier | V1 behavior |
|---|---|
| Internal Asset ID | UUID generated according to existing database/application conventions |
| Asset Code | Generated by the backend when the asset is created |

**Asset Code format:** `ASSET-000001`, `ASSET-000002`, and so on.

The customer does not type or edit the Asset Code. It is returned by the create API and displayed as read-only information in the Asset list, Grid cards and Asset details after creation.

### 3.2 Asset Code generation rules

- Generate the code on the backend/database side; never trust a client-supplied code.
- Use a concurrency-safe PostgreSQL sequence or an equivalent existing platform mechanism.
- Codes are unique across the customer installation, not scoped by Site or Location.
- Codes are immutable after creation.
- A code is never reused after archival or deletion.
- `000001` is a minimum six-digit numeric width, not a maximum. After `ASSET-999999`, continue with `ASSET-1000000`; do not use a formatting function that truncates larger values.
- Enforce uniqueness with a database constraint/index and handle conflicts safely.

### 3.3 Deferred identifier

Customer Asset Tag / customer Asset Number is **not included in V1**. Do not add `customer_asset_tag`, a customer-entered asset number, Site-based uniqueness, barcode, or separate external tag fields to the first migration or form. This can be reconsidered in a later version.

---

## 4. Asset Categories

### 4.1 Category behavior

Asset Category is optional.

- The category dropdown includes `Unassigned` as its first/default option.
- If the user does not select a category, store `category_id = NULL`.
- `Unassigned` is a UI representation of a null category, not a real category row.
- The dropdown then lists the customer's active categories.
- A category is customer-configurable; customers can add and edit categories as needed.
- No global hardcoded category taxonomy is required.

### 4.2 Category fields

V1 category fields are limited to:

| Field | Required | Notes |
|---|---:|---|
| Category Name | Yes | Trimmed; customer-scoped uniqueness should be enforced case-insensitively |
| Description | No | Plain text |

Do not add Category Code, category number, subcategory, color, icon, default criticality or category-specific specification templates in V1. Codes visible in the reference screenshot are not part of the confirmed requirements.

### 4.3 Category manager modal — not a separate management page

Category creation and editing must be available from the same Create Asset / Edit Asset experience through a modal opened from the Asset Category field (for example, the small manage/edit icon beside the field).

The modal should follow the supplied screenshots:

- Title: **Manage Asset Categories**.
- Category Name input (required).
- Description input (optional).
- A scrollable list of existing categories.
- Each list row shows the category name and description.
- Each row has an Edit action and a Delete/Archive action.
- Selecting Edit loads that category into the form and changes the primary action to **Update Category**.
- When creating a new category, the primary action is **Add Category**.
- Provide Close and close-icon actions.
- Keep the modal usable when the category list is long.

Do not create a dedicated Asset Categories route/page for V1. Category management remains a modal flow associated with Asset creation/editing. The modal and its actions must be permission-aware.

### 4.4 Category deletion and archival

- A category with no referencing assets may be deleted if that is consistent with project conventions.
- A category referenced by one or more assets must not be hard-deleted.
- In-use categories should be archived/deactivated; existing assets retain the category relationship.
- Archived categories are not offered for new asset assignments.
- Existing assets that already reference an archived category must still display that category in historical/detail contexts.

The backend must enforce category ownership and references; frontend hiding alone is not sufficient.

### 4.5 Sample category names in the screenshots

The screenshots show examples such as:

- Compressors & Pneumatics
- Conveyor Systems
- Production Machinery
- Quality Control Equipment
- Utilities & Support Systems

These are illustrative customer category examples, not a required global taxonomy. Whether to provide them as optional initial setup data can be decided in the customer provisioning/setup flow; do not hardcode them into the frontend.

---

## 5. Asset registration and edit experience

### 5.1 Page behavior

Create Asset and Edit Asset are single-page forms, not multi-step wizards. Use separate, visually clear cards/sections in one scrollable page. Keep the user-entered information on the form when opening and closing the category manager modal.

The Create Asset page should follow the supplied OxMaint reference layout while using MaintOps components, design tokens, accessibility patterns and responsive behavior.

### 5.2 Basic Information

| Field | Required | Default / behavior |
|---|---:|---|
| Asset Name | Yes | Required, trimmed; maximum length follows agreed API/schema convention |
| Asset Category | No | Default `Unassigned`; nullable `category_id`; category manager modal available from this field |
| Asset Level | No | Default `Unassigned`; exactly the seven values in Section 2.1 |
| Asset Status | No | Default `Active`; exactly the four values in Section 2.4 |
| Location | No | Optional picker backed by existing Location Management |
| Parent Asset | No | Optional selector of another asset; any Asset Level may be selected |
| Department | No | Optional reference to existing Department, if supported by current architecture |
| Description | No | Multiline text |
| Technical Specifications | No | Simple multiline text field under Basic Information |

**Not included in V1 Basic Information:** Asset Tag/Number entered by customer; separate Site field; category code; dynamic specification attributes.

The Asset Code is generated by the backend and should not be editable in the form. It may be displayed after the asset has been created.

### 5.3 Equipment Details

All fields are optional:

- Manufacturer
- Model
- Serial Number
- Year of Manufacture
- Criticality Rating

Criticality Rating uses these fixed V1 options:

1. Low
2. Medium
3. High
4. Critical

Criticality is not customer-configurable in V1. It may remain blank when the user does not know the rating; do not assign a silent default. Manufacturer, Model and Serial Number are free-text fields in V1. Do not enforce global serial-number uniqueness in this release.

### 5.4 Dates and Timeline

All fields are optional date values:

- Installation Date
- Commissioning Date
- Last Maintenance Date
- Next Maintenance Date

**Last Maintenance Date and Next Maintenance Date are manually maintained global asset fields.** They are not derived, overwritten or automatically synchronized from Work Orders, PM schedules, maintenance history or scheduler events. They are editable in Create/Edit Asset and may be edited later by an authorized user.

### 5.5 Maintenance Information

- Maintenance Type — optional dropdown.
- Inspect whether a suitable existing classification is already implemented.
- Reuse it if appropriate; do not create duplicate maintenance master data.
- Do not invent a fixed V1 option list until an existing source of truth or product-approved list is identified.
- This field does not trigger or synchronize Work Orders or PM schedules.

### 5.6 Performance Metrics

All performance fields are optional and must not block asset creation:

| Field | Display unit / behavior |
|---|---|
| Planned Production Time | Hours |
| Ideal Cycle Time | Minutes |
| Design Capacity | Numeric value |
| Capacity Unit | Free-text unit label, e.g. units/hour or kg/day |

Use suitable non-negative decimal types and validate that a unit is provided when its associated numeric value is supplied. V1 stores these values only; it does not calculate OEE, throughput, utilization or performance analytics.

### 5.7 Asset Documents

The form should have an Asset Documents card with the two actions shown in the reference:

1. **Upload from Device** — upload a file from the user's device.
2. **Choose from Existing Docs** — attach an existing document from the shared document repository where supported.

Reuse the existing `FileManagementService`, `core.file_objects` / `core.file_contents` storage and the project's established attachment patterns. Do not create a second binary storage implementation or store file bytes in the Asset row.

Use the existing upload validation and limits (the AM-0 audit reported a 20 MB service limit); do not display the screenshot's 50 MB wording unless the shared service limit is formally changed and tested. Detaching a document from one asset must not delete a shared file still referenced elsewhere. File download and preview must use existing authorization checks.

---

## 6. Asset Master page — V1 frontend specification

The Asset Master page is the main landing page for the Asset feature. Use the supplied screenshots as the primary layout and interaction reference. The page must support responsive behavior and reuse the existing MaintOps frontend design system.

### 6.1 Page header and actions

The page header contains:

- Page title: **Asset Master**.
- Supporting text: **Manage and monitor your enterprise assets** (or an equivalent MaintOps-approved label).
- Refresh action.
- Physical Location quick filter/scope where useful; it is a Location filter, not a Site field.
- Add Asset action, opening the single-page Create Asset experience.

The reference also shows Export and Bulk Upload actions. Their workflows, file templates, validation, permissions and API behavior have not been specified. Keep these as deferred actions; do not implement non-functional buttons or invent import/export semantics in V1. They can be added after a separate product decision.

### 6.2 Summary cards

Display a row/grid of summary cards below the page header, matching the screenshot's compact cards with an icon, count and label. The card layout must wrap responsively.

Provide a **Summary Cards** selector/popover that lets the user choose which available cards are visible and shows the number currently visible (the reference shows “5 visible”). The visible card set should be configurable rather than hardcoded into the layout.

V1 card metrics must be calculated only from V1 Asset fields:

- Total Assets
- Asset count by each agreed operational status: Active, Inactive, Under Maintenance, Decommissioned
- Archived Assets (separate record-management count)

The exact default visible cards/order can be finalized during the frontend phase. Counts must have clear semantics and must not double-count archived records in operational-status cards.

The reference selector also shows Production, Critical Path, Bottlenecks, IoT Enabled and 10+ Years Old. These depend on fields not confirmed for V1 and are deferred. Do not add such flags or fake counters solely to reproduce those sample labels.

### 6.3 Search and filters

Provide a prominent search bar with search by:

- Asset Name
- Backend-generated Asset Code
- Description

Provide a Filters action that opens an organized filter panel, following the supplied screenshot. Confirmed V1 filters:

- Asset Category, including `Unassigned`
- Asset Level
- Asset Status
- Criticality Rating
- Manufacturer
- Physical Location

The reference screenshot also shows Production Asset, Bottleneck, Critical Path, IoT Sensors and Date filters. The first four depend on deferred flags. A Date filter needs a product decision about which date field/range it represents. Keep these out of the V1 filter implementation until approved.

Filters must combine predictably, support clearing/resetting, and be enforced by backend query parameters rather than only filtering a single loaded frontend page.

### 6.4 View selector

Provide the five view choices shown in the reference:

1. **List** — standard tabular/list presentation.
2. **Grid** — asset cards.
3. **Category** — group assets by Asset Category; assets with no category appear under an explicit **Unassigned** group.
4. **Level** — group assets by the Asset Level attribute.
5. **Location** — group assets by the existing physical Location hierarchy; assets without a Location appear in an **Assets Without Location** group.

Important semantics:

- List and Grid are presentation modes.
- Category, Level and Location are grouping modes.
- The Level view groups by the Asset Level attribute. It is **not** the parent-child Asset Hierarchy and must not imply that Plant contains Area or that Area contains Line.
- The Location view reflects Location Management only; it does not alter Asset Level or parent-child relationships.
- The actual parent-child Asset Hierarchy is accessible from Asset details and parent/child controls, not inferred from the Level grouping view.

### 6.5 Current and archived records

Provide separate tabs/segments for the current/unarchived asset list and the Archived asset list, following the screenshot. The current list can include any of the four operational statuses. The Archived list is based on the separate archival field, not the operational Asset Status.

Support selecting one or multiple assets and an **Archive Selected** action with confirmation and backend permission/dependency validation. Do not hard-delete assets from the list. The archive operation must preserve status and historical relationships.

### 6.6 List view

The List view should show a concise asset row/card with relevant V1 fields, including:

- Asset Name
- Asset Code
- Description, where present
- Asset Level
- Asset Category, including Unassigned
- Operational Status
- Criticality Rating, where present
- Physical Location, where present
- Created date
- Row-level actions controlled by permissions

Avoid showing badges for Production, Critical Path, Bottleneck or IoT unless those fields are separately approved and implemented.

### 6.7 Grid view

The Grid view should display a responsive set of cards. Each card should show the same essential identity and classification information as List view: name, Asset Code, status, level, category, criticality (if present), description and available Location. Row/card actions must respect permissions.

### 6.8 Category view

Group assets under their customer category. Include a distinct **Unassigned (Assets without category)** group. Show group counts and expandable/collapsible sections. Provide Expand All and Collapse All controls as shown in the reference.

### 6.9 Level view

Group assets by the seven Asset Level values, including Unassigned. Show expandable/collapsible groups and asset counts. This is classification grouping only, not a tree view based on `parent_asset_id`.

### 6.10 Location view

Group assets according to the existing recursive Location Management hierarchy. Show assets that have no physical location in a separate **Assets Without Location** section. This view must not create or mutate Location records.

### 6.11 Pagination and responsive behavior

The reference uses a page-size selector with 50 per page. Use 50 as the initial page-size default, with a project-consistent set of selectable sizes if supported. Pagination and filters must work with backend pagination. Preserve the selected view and filter context when practical during refresh and navigation.

---

## 7. Proposed V1 data model

The exact model must follow existing SQLAlchemy, Alembic, UUID, audit and soft-archive conventions confirmed in AM-0. The outline below is a logical proposal, not an instruction to copy field names without reviewing the codebase.

### 7.1 `core.assets`

| Field | Suggested type | Required / behavior |
|---|---|---|
| `id` | UUID | Primary key |
| `organization_id` | UUID | Required; follow existing tenant scope |
| `asset_code` | VARCHAR(40) | Required; backend-generated; unique per customer installation |
| `name` | VARCHAR(180) | Required |
| `description` | TEXT | Nullable |
| `category_id` | UUID | Nullable FK to `core.asset_categories`; NULL means Unassigned |
| `asset_level` | VARCHAR / project enum | Required; default `UNASSIGNED`; only seven approved values |
| `status` | VARCHAR / project enum | Required; default `ACTIVE`; only four approved values |
| `parent_asset_id` | UUID | Nullable self-FK; one optional direct parent |
| `location_id` | UUID | Nullable FK to existing `core.locations` |
| `department_id` | UUID | Nullable FK to existing Department if supported |
| `manufacturer` | VARCHAR(120) | Nullable free text |
| `model` | VARCHAR(120) | Nullable free text |
| `serial_number` | VARCHAR(120) | Nullable free text; no V1 uniqueness constraint |
| `year_of_manufacture` | SMALLINT | Nullable; reasonable year check |
| `criticality_rating` | VARCHAR / project enum | Nullable; LOW, MEDIUM, HIGH, CRITICAL |
| `installation_date` | DATE | Nullable |
| `commissioning_date` | DATE | Nullable |
| `last_maintenance_date` | DATE | Nullable; manual only |
| `next_maintenance_date` | DATE | Nullable; manual only |
| `maintenance_type` | VARCHAR / existing reference | Nullable; inspect existing source of truth |
| `planned_production_time_hours` | NUMERIC | Nullable; non-negative |
| `ideal_cycle_time_minutes` | NUMERIC | Nullable; non-negative |
| `design_capacity` | NUMERIC | Nullable; non-negative |
| `capacity_unit` | VARCHAR(40) | Nullable; required when capacity is supplied |
| `technical_specifications` | TEXT | Nullable multiline text |
| `created_by_user_id` | UUID | Follow common audit convention |
| `updated_by_user_id` | UUID | Follow common audit convention |
| `created_at` | TIMESTAMPTZ | Required |
| `updated_at` | TIMESTAMPTZ | Required |
| `archived_at` | TIMESTAMPTZ | Nullable; separate from status |

Do not include `customer_asset_tag`, `site_id`, `asset_class_id`, `asset_level_id` lookup FK, `technical_specifications` JSONB, financial fields, production/bottleneck/critical-path flags, IoT fields, SAP fields, QR/barcode fields or BOM/team/vendor relations in the V1 Asset row.

### 7.2 `core.asset_categories`

| Field | Suggested type | Required / behavior |
|---|---|---|
| `id` | UUID | Primary key |
| `organization_id` | UUID | Required; follow tenant conventions |
| `name` | VARCHAR(120) | Required; case-insensitive unique within organization |
| `description` | TEXT | Nullable |
| `is_active` or `archived_at` | Existing convention | Exclude archived categories from new assignments |
| `created_at` | TIMESTAMPTZ | Required |
| `updated_at` | TIMESTAMPTZ | Required |

No category code column is required in V1. Use an appropriate FK rule from `assets.category_id`; protect in-use categories from hard deletion.

### 7.3 `core.asset_status_history`

Evaluate a history table or the existing audit-event mechanism. It should capture:

- Asset ID.
- Previous status.
- New status.
- Changed by user.
- Change timestamp.
- Optional reason.

The authoritative current status remains on `core.assets`. History records should be immutable to normal application users. Initial creation history handling should follow the existing audit convention.

### 7.4 `core.asset_attachments`

Use an association table from asset to existing `core.file_objects`. Store association metadata only, such as asset ID, file object ID, attachment category, caption, sort order and created timestamp. Do not duplicate file metadata or binary content.

### 7.5 Constraints, indexes and tenant integrity

Evaluate and implement through reviewed migrations:

- Unique case-insensitive Asset Code.
- Category name unique case-insensitively within organization.
- Asset `category_id` nullable.
- Valid check/enum constraints for Asset Level, Status and Criticality.
- `parent_asset_id != id` check.
- Tenant consistency for parent asset, category and any other tenant-owned references. Evaluate composite foreign keys where supported by existing conventions, plus service-level validation.
- Indexes for organization, status, category, parent, location, criticality, asset code and searchable fields based on actual query plans.
- Concurrency-safe cycle prevention for parent changes. A recursive CTE alone may not protect against two simultaneous opposing hierarchy updates; serialize hierarchy writes at the correct scope or use an equivalent safe strategy.
- No arbitrary 20-level product limit.

---

## 8. API surface proposal

Follow existing `/api/v1` routing, error, pagination, dependency and response conventions. Exact paths are subject to repository conventions.

### 8.1 Assets

| Method | Proposed endpoint | Purpose |
|---|---|---|
| POST | `/api/v1/assets` | Create; backend generates Asset Code |
| GET | `/api/v1/assets` | Search/list with pagination and filters |
| GET | `/api/v1/assets/{asset_id}` | Asset details |
| PATCH | `/api/v1/assets/{asset_id}` | Update editable master fields |
| POST | `/api/v1/assets/{asset_id}/status` | Change one of four statuses and record history |
| PUT | `/api/v1/assets/{asset_id}/parent` | Assign/change optional parent |
| DELETE | `/api/v1/assets/{asset_id}/parent` | Remove parent, making asset a root |
| GET | `/api/v1/assets/{asset_id}/hierarchy` | Retrieve parent/descendant hierarchy when required |
| POST | `/api/v1/assets/{asset_id}/archive` | Archive without changing operational status |
| GET | `/api/v1/assets/summary` | Return summary counts for the current customer/filter scope |

### 8.2 Categories

| Method | Proposed endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/asset-categories` | List active categories for dropdown/modal |
| POST | `/api/v1/asset-categories` | Create category |
| PATCH | `/api/v1/asset-categories/{category_id}` | Edit category |
| DELETE | `/api/v1/asset-categories/{category_id}` | Delete only when safe; otherwise return a conflict and require archival |
| POST | `/api/v1/asset-categories/{category_id}/archive` | Archive an in-use category |

### 8.3 Documents

Expose only the asset-specific association/list operations needed to reuse the shared File Management service. Upload, choose-existing, content streaming and detach behavior must follow the existing service contracts. Do not create another file-upload engine.

### 8.4 List queries

The list API should support the V1 search/filter fields: search term, category (including an explicit Unassigned filter), level, operational status, criticality, manufacturer, physical location, archived/current scope, page and page size. Summary counts must be consistent with the same authorization and filter scope.

---

## 9. RBAC, authorization and audit

Inspect the existing RBAC catalogue and grants before implementing. The AM-0 audit reported existing `assets.read`, `assets.create` and `assets.update` permissions; verify the current canonical definitions and role assignments rather than assuming proposed role grants.

Evaluate the minimum permission set:

- `assets.read`
- `assets.create`
- `assets.update`
- `assets.status.change`
- `assets.relationships.manage`
- `assets.archive`
- `assets.categories.manage`
- `assets.documents.read`
- `assets.documents.manage`

Do not invent roles or assign permissions to roles in this specification. Confirm grants from the actual RBAC model and make every protected backend endpoint enforce its permission. Frontend controls may be hidden/disabled based on permissions but are not a security boundary.

Audit important actions: asset creation/update, status change, parent change, physical relocation, archive/restore, category create/update/archive/delete and document attach/detach. Follow existing actor/timestamp/audit conventions.

---

## 10. Reuse and integration boundaries

### 10.1 Location Management

Reuse the existing location picker and `core.locations` relationship. Do not duplicate location types, site entities, location hierarchy or location history. Asset Level and parent-child hierarchy remain independent.

If Asset Location dependency checks are required to prevent deactivating/archiving a location while active assets remain there, integrate through the existing LocationDependencyRegistry pattern identified in AM-0. Validate the exact intended blocker behavior before implementation.

### 10.2 Document Management

Reuse the FileManagementService and existing file storage. The asset-specific table stores only the relationship between an asset and a file object. Shared files must not be deleted while referenced by another entity.

### 10.3 Work Orders and Preventive Maintenance

V1 stores its manually maintained Last Maintenance Date and Next Maintenance Date independently. No event, completed Work Order, PM occurrence or scheduler process may overwrite these fields.

Future detail-page links to Work Orders and PM records may be added through their owning modules. Asset Management must not duplicate maintenance histories or create direct cross-service writes.

---

## 11. Validation and lifecycle behavior

- Asset Name is required and trimmed.
- Asset Code is backend-generated, immutable and unique.
- Asset Category is optional; null is displayed as Unassigned.
- Asset Level defaults to Unassigned and accepts only the seven agreed values.
- Asset Status defaults to Active and accepts only the four agreed values.
- Criticality is optional and accepts only Low, Medium, High or Critical.
- Parent Asset is optional; reject self-parenting, cycles and cross-organization references.
- Location and Department are optional and must reference valid records when provided.
- Dates are optional; validate date types and any clearly invalid chronology without inventing unsupported business rules.
- Performance numbers are optional and non-negative; enforce unit/value pairing where applicable.
- Category names are required; category deletion is protected when referenced.
- Archive is not an operational status change.
- Do not hard-delete an asset that has dependent historical records. Archive and retain references according to project archival conventions.

---

## 12. Phased implementation roadmap

No phase should begin until the current specification and AM-0 findings have been reviewed together. Each Antigravity implementation prompt should be bounded to one phase, name the files/modules allowed to change, include migration/test constraints and stop after its completion report.

### AM-1 — Database foundation and Asset master model

- Finalize SQLAlchemy models for Asset and Asset Category.
- Add the backend-generated Asset Code mechanism.
- Add enums/check constraints, nullable category and optional parent/location references.
- Add common audit/archive fields and indexes.
- Create reviewed Alembic migration(s).

**Acceptance:** migration applies safely on the isolated development/test databases; sequence is concurrency-safe and never reuses codes; category is nullable; defaults and allowed values are enforced; tenant references cannot cross organization boundaries; no existing data is damaged.

### AM-2 — Category manager and hierarchy service

- Category list/create/edit/delete/archive behavior.
- Parent assignment/removal and subtree/ancestry reads.
- Cycle/self-parent prevention, including concurrent-write protection.
- Reuse existing Location model without coupling the two hierarchies.

**Acceptance:** category modal API operations work; Unassigned maps to null; in-use categories cannot be hard-deleted; arbitrary Asset Level combinations work; standalone assets work; cycle, cross-tenant and self-parent attempts are rejected.

### AM-3 — Asset APIs, search, summary and RBAC

- Create/read/update/list APIs.
- Backend Asset Code generation.
- Search and confirmed filters.
- Summary counts.
- Status changes and audit history.
- Archive/list archived records.
- Permission enforcement.

**Acceptance:** API tests cover validation, authorization, tenant scope, filters, pagination, summary count definitions, status history, archive behavior and concurrent code generation.

### AM-4 — Asset Master frontend and single-page forms

- Asset Master page layout.
- Summary cards and Summary Cards selector.
- Search and V1 filter panel.
- List and Grid views.
- Category, Level and Location grouping views.
- Current/unarchived and Archived tabs.
- Single-page Create/Edit Asset form with the six screenshot-based cards/sections.
- Category manager modal opened from the Asset Category field; no dedicated category management page.
- Parent Asset picker and optional Location picker.

**Acceptance:** frontend matches the reference layout/behaviors; Asset Level grouping does not act like parent-child hierarchy; category Unassigned and assets without Location display correctly; form defaults and optional fields behave as specified; actions are permission-aware; responsive layouts and loading/empty/error states are tested.

### AM-5 — Status history, archive and hierarchy UX hardening

- Status-history presentation.
- Parent/children presentation on Asset details.
- Archive selected flow and dependency checks.
- Restore behavior only if approved as part of archive policy.

**Acceptance:** operational status remains separate from archive state; history is retained; parent/child views match stored relationships; archive operations preserve maintenance/document references.

### AM-6 — Asset document integration

- Upload from device through shared FileManagementService.
- Choose/attach existing documents where supported.
- Asset document list/preview/download/detach.

**Acceptance:** existing file limits and validation are enforced; authorization is enforced on upload and download; association reuse works; detaching never deletes a file still referenced elsewhere.

### AM-7 — Deferred integrations and reporting (separate approval required)

Possible later scope: Work Order/PM links, performance reporting, bulk upload/export, Production/Bottleneck/Critical Path/IoT fields, QR/barcode, financial/vendor/team/BOM relationships and CBM/PdM. These are not automatically approved by this V1 specification and require their own requirements and acceptance criteria before implementation.

---

## 13. Open decisions to resolve during phase planning

The confirmed product decisions above must not be reopened without a concrete technical reason. The following details still need review before the relevant implementation phase:

1. Exact archive/restore policy and dependency blockers.
2. Whether organization policy `mandatory_site_for_assets` should continue to require a physical Location for this Asset form. V1 itself has no Site field.
3. Exact Maintenance Type options, based on existing project master data.
4. Exact Department picker behavior and whether all relevant asset classes can be assigned to departments.
5. Default summary cards and their display order.
6. Whether the reference's Export and Bulk Upload actions should be added in a later version.
7. Whether a Date filter is required and which date field it filters.
8. Whether category examples should be provisioned as optional customer starter data.
9. Whether archived assets can be restored and which permissions govern restoration.
10. The exact UI behavior for viewing a category that has been archived but is still assigned to an existing asset.

Do not block AM-1 on unrelated future features. Resolve each item before the phase that depends on it.

---

## 14. Reference screenshots

The screenshots below are supplied product references. They are intended to guide layout, information grouping and interactions. They are not authority to add unapproved fields (for example, Category Code, Production Asset, Critical Path, IoT, customer Asset Tag or Site-based numbering). Use the V1 rules in this specification where a screenshot contains a field or behavior that conflicts with the confirmed decisions.

### 14.1 Category manager modal

**Add category**

![Category manager — add category](reference_images/01-category-manager-add.png)

**Edit category**

![Category manager — edit category](reference_images/02-category-manager-edit.png)

### 14.2 Single-page Create Asset form

**Basic Information** — includes the Asset Category manage icon, level/status selectors, optional Location and Parent Asset, Department, Description. V1 adds Technical Specifications as a multiline field under this section. V1 does not include a separate Site field.

![Create Asset — Basic Information](reference_images/03-create-asset-basic-information.png)

**Equipment Details**

![Create Asset — Equipment Details](reference_images/04-create-asset-equipment-details.png)

**Dates and Timeline**

![Create Asset — Dates and Timeline](reference_images/05-create-asset-dates-timeline.png)

**Maintenance Information and Performance Metrics**

![Create Asset — Maintenance Information and Performance Metrics](reference_images/06-create-asset-maintenance-performance.png)

**Asset Documents**

![Create Asset — Asset Documents](reference_images/07-create-asset-documents.png)

### 14.3 Asset Master page

**Main Asset Master page** — header actions, summary cards, search, filters entry point, view selector, current/archived tabs, selection and archive action, paginated list.

![Asset Master — dashboard and list](reference_images/08-asset-master-overview-list.png)

**Expanded filter panel**

![Asset Master — filters](reference_images/09-asset-master-filter-panel.png)

**Summary card selector**

![Asset Master — summary card selector](reference_images/10-summary-card-selector.png)

**View selector**

![Asset Master — view selector](reference_images/11-asset-master-view-selector.png)

**Grid view**

![Asset Master — Grid view](reference_images/12-asset-master-grid-view.png)

**Category grouping view**

![Asset Master — Category view](reference_images/13-asset-master-category-view.png)

**Level grouping view**

![Asset Master — Level view](reference_images/14-asset-master-level-view.png)

**Location grouping view**

![Asset Master — Location view](reference_images/15-asset-master-location-view.png)

---

## 15. Change log

### V1.1 — 26 November 2026

- Made Asset Category optional; default display is Unassigned and database value is `NULL`.
- Reduced category fields to Name and Description; removed Category Code from V1.
- Replaced customer-entered Asset Tag/Number with backend-generated Asset Code `ASSET-000001`; customer tag is deferred.
- Confirmed the seven Asset Level values and clarified their independence from asset parent/child relationships and physical Location.
- Confirmed one optional parent and multiple children, with no Asset Level compatibility sequence.
- Confirmed the four operational statuses and separated archival from operational status.
- Confirmed four fixed Criticality options: Low, Medium, High and Critical.
- Confirmed Last Maintenance Date and Next Maintenance Date are optional, manual fields with no Work Order/PM synchronization.
- Kept Technical Specifications as a multiline text field under Basic Information.
- Kept Performance Metrics optional; retained screenshot units of hours and minutes.
- Specified a single-page Create/Edit Asset form and an in-form category manager modal rather than a standalone category management page.
- Added the Asset Master dashboard, summary cards, filter panel, List/Grid/Category/Level/Location views, current/archived tabs and grouped views from the supplied screenshots.
- Marked unapproved screenshot fields/actions (Production, Bottleneck, Critical Path, IoT, Date filter, Export, Bulk Upload, etc.) as deferred.
- Added all supplied category, form and Asset Master screenshots to this specification package.

---

**End of V1.1 Asset Management Specification.**

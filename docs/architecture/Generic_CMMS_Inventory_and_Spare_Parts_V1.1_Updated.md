# Generic CMMS — Inventory & Spare Parts V1 Specification

> **V1.1 role update:** Built-in roles are Admin → Manager → Supervisor → Operator/Technician. Admin owns organization/system configuration; Manager owns day-to-day operations. Permissions do not inherit automatically. V1 uses local email/password only; Google signup/OAuth is out of scope.

**Status:** Proposed V1 baseline for design review  
**Module name:** Inventory & Spare Parts  
**Primary entity:** Part  
**Implementation status:** Specification only; no migrations or runtime implementation implied  
**Costing:** Explicitly out of scope for V1

---

## 1. Purpose and scope

Inventory & Spare Parts manages the parts and materials used to maintain assets. V1 combines part master data and initial stock entry in one user-friendly creation flow, while preserving the underlying separation between a **Part**, a **Stock Balance**, and an **Inventory Transaction**.

The design must support:

- A searchable part catalogue.
- Initial stock entry during part creation.
- Stock balances and availability by storage location.
- A transaction history for all stock changes.
- Reservations, release of reservations, and consumption against Work Orders.
- Reorder and low-stock indicators.
- Compatible assets, responsible teams, and vendor relationships.
- Technical information, QR/barcodes, and documents.
- A path to multiple storage locations per part without redesigning the core data model.

### Explicitly excluded from V1

**No cost-related functionality will be implemented.** Do not include unit cost, average cost, last purchase cost, inventory valuation, cost rollups, costing methods, or cost fields in forms, APIs, database tables, reports, or acceptance criteria. Costing can be considered as a separate future enhancement.

Also out of scope unless added in a later specification: full purchasing/procurement workflows, supplier quotations, purchase orders, accounting integration, lot/batch traceability, serial-number-level stock, expiry management, warehouse wave picking, and multi-organization SaaS tenancy.

---

## 2. Architectural placement

V1 Inventory is a domain module within `main-backend` (the Core Domain + Identity backend), not a separate microservice. Keep its data logically organized under the `inventory` PostgreSQL schema while preserving the agreed monorepo and service boundaries.

- **Web frontend:** `web-frontend/src/modules/inventory/`
- **Mobile frontend:** `mobile-frontend/src/features/inventory/` for supported stock lookup and Work Order part actions.
- **Backend:** `main-backend/app/modules/inventory/`
- **Database schema:** `inventory`
- **Work Order relationship:** Core Work Orders remain authoritative; inventory references them by ID and uses Core APIs/domain services for authorization and lifecycle integration.
- **Notifications:** publish domain events; the existing `notification-service` determines recipients and channel delivery.
- **Asynchronous events:** RabbitMQ using the existing durable event approach, transactional outbox, idempotent consumers and retry/dead-letter handling.

V1 should not create a separate `inventory-service`. The module can be extracted later if scale or deployment isolation justifies it.

---

## 3. Core concepts

### 3.1 Part

The catalogue record describing what an item is: name, type, category, unit of measure, identification, classification and technical details. It is not itself a quantity.

### 3.2 Stock balance

The on-hand and reserved quantities of a part at a particular storage location. The UI may show a convenient combined total, but the logical model must allow more than one location per part.

### 3.3 Inventory transaction

An auditable record of a receipt, issue, return, transfer, adjustment, reservation, reservation release or consumption. Normal stock changes must go through transaction services rather than arbitrary edits to a quantity field.

### 3.4 Reservation

A quantity held for a purpose—usually a Work Order—without yet being consumed. A reservation reduces available stock but does not reduce on-hand stock.

### 3.5 Inventory type: Internal / External

The part form includes the selected inventory type:

- **Internal:** stock managed as part of the organization’s own inventory.
- **External:** externally sourced or managed stock, according to the organization’s inventory process.

### Role responsibility boundary (V1.1)

Built-in roles are Admin → Manager → Supervisor → Operator/Technician. The hierarchy does not automatically inherit permissions. Admin controls organization/system settings, workflow/node configuration, role/permission configuration, security policy and module entitlements. Manager manages operational inventory and other maintenance records; Supervisor coordinates/reviews within scope; Operator/Technician interacts with parts as allowed by the Work Order and explicit permissions. Manager cannot change organization configuration or permission grants.

The exact operational meaning of **External** remains a configuration decision. Until confirmed, V1 must store the value and display it consistently but must not infer that external items are physically on-hand, reservable, or consumable. Apply stock transactions only according to the final confirmed policy.

---

## 4. Part information and fields

### 4.1 Create Spare Part form

The Create Part experience also captures the initial stock balance and creates the matching opening transaction. This is one form and one backend transaction, not separate part and stock creation screens for routine users.

| Section | Field | Required | V1 behavior |
|---|---|---:|---|
| Part Information | Part Name | Yes | User-entered display name. |
| Part Information | Part Number | No | Optional internal/company identifier; enforce uniqueness when supplied within the organization. |
| Part Information | Part Type | Yes | Controlled list described below. |
| Part Information | Category | Yes | Select from organization-managed categories. |
| Part Information | Description | No | Plain-text or sanitized rich-text description according to frontend standard. |
| Part Information | Unit of Measure | Yes | Select from supported UOM list (for example PCS, L, KG, M). |
| Part Information | QR Code / Barcode | No | Optional scanned or entered identifier; uniqueness enforced if the organization requires it. |
| Part Information | Inventory Type | Yes | `INTERNAL` or `EXTERNAL`. |
| Stock & Inventory | Storage Location | Yes for stock-managed internal parts | Select an enabled storage location. External item behavior needs confirmation. |
| Stock & Inventory | Units in Stock | Yes for stock-managed internal parts | Non-negative opening quantity, validated against UOM precision. |
| Stock & Inventory | Minimum Stock | No | Optional low-stock threshold. |
| Stock & Inventory | Maximum Stock | No | Optional upper target; if supplied, must be greater than or equal to minimum stock. |
| Stock & Inventory | Reorder Point | No | Optional replenishment alert threshold. |
| Stock & Inventory | Safety Stock | No | Optional buffer quantity. |
| Stock & Inventory | Reserved Stock | Auto | Derived from active reservations; never manually editable. |
| Stock & Inventory | Available Stock | Auto | On-hand minus active reservations; never manually editable. |
| Maintenance Relationships | Compatible Assets | No | Many-to-many asset links. |
| Maintenance Relationships | Teams in Charge | No | Many-to-many team links; does not grant permissions. |
| Maintenance Relationships | Vendors | No | Many-to-many vendor links. |
| Classification | Critical Part | Yes/default false | Flag for operational prioritization. |
| Classification | Repairable | Yes/default false | Indicates whether the item can be repaired/refurbished; does not implement a repairable-item workflow in V1. |
| Classification | Hazardous | Yes/default false | Flag that can be surfaced in operational UI and handling instructions. |
| Classification | Status | Yes | `ACTIVE` or `INACTIVE`. New parts default to `ACTIVE` unless the user saves a draft. |
| Technical Information | Technical Specifications | No | Lightweight structured attributes or a JSON object, with input and size limits. |
| Technical Information | Manufacturer Part Number | No | Optional manufacturer identifier. |
| Technical Information | Files / Documents | No | References to the shared PostgreSQL-backed file metadata/content model. |

**Do not include any cost fields.**

### 4.2 Part type options

Use one controlled V1 list based on the user’s final form:

- Spare Part
- Consumable
- Raw Material
- Tool
- Chemical
- Lubricant
- Other

The earlier shorter list is superseded by this longer list for the draft specification. Store stable machine values and provide user-friendly labels.

### 4.3 Category and unit of measure

- Categories are configurable catalogue values, for example Bearings, Filters, Belts, Electrical, Lubricants and Hydraulic Components.
- UOM uses a controlled catalogue with a stable code, label and supported decimal precision.
- A part has one base UOM in V1. Do not allow issue/receipt transactions in an incompatible unit without an explicit conversion feature; UOM conversions are out of scope for the first release.
- Do not hard-delete a category or UOM that is referenced by parts or historical transactions. Deactivate it instead.

---

## 5. Stock calculation rules

For each part and storage location:

```text
Available Stock = On-hand Stock - Active Reserved Stock
```

- **On-hand stock** changes through approved stock-moving transactions.
- **Reserved stock** is derived from active reservations and cannot be directly typed into a part form.
- **Available stock** is derived and cannot be directly edited.
- Prevent reservations that would make available stock negative, unless an explicitly authorized and auditable override policy is approved later. V1 default: do not allow negative availability.
- A transfer reduces on-hand stock at the source and increases it at the destination as one atomic operation.
- A reservation does not change on-hand stock.
- Consumption reduces on-hand stock and reduces/releases the associated reservation quantity in one atomic operation.
- A return increases on-hand stock only after the return is accepted/recorded.
- An adjustment must include a reason and actor and be permission-controlled.

### Worked example

1. Opening on-hand = 20.
2. Work Order reserves 5: on-hand = 20, reserved = 5, available = 15.
3. Technician consumes 3 from that reservation: on-hand = 17, reserved = 2, available = 15.
4. Technician consumes the remaining 2: on-hand = 15, reserved = 0, available = 15.

The part detail page can show totals across locations, but the stock tab must make the per-location balance clear.

---

## 6. Inventory transactions

### 6.1 V1 transaction types

| Transaction | Purpose | On-hand effect | Reservation effect |
|---|---|---:|---:|
| Receipt | Add received or opening quantity | Increase | None |
| Issue | Issue stock for a permitted operational purpose | Decrease | None unless explicitly linked to fulfilment logic |
| Return | Return previously issued/consumed stock where eligible | Increase | Reconcile with original issue/reservation as applicable |
| Transfer | Move stock between storage locations | Source decrease, destination increase | Reservation remains location-bound; transfer of reserved stock is blocked by default |
| Adjustment | Correct a counted discrepancy with a reason | Increase or decrease | Does not silently rewrite reservations; must preserve non-negative available stock |
| Reservation | Hold quantity for a Work Order or other supported reference | None | Increase active reserved quantity |
| Reservation Release | Release unused/expired/cancelled reservation | None | Decrease active reserved quantity |
| Consumption | Record usage, normally against a Work Order | Decrease | Decrease the linked active reservation when consumed from a reservation |

Each transaction must have a unique identifier, type, part, quantity, UOM, relevant source/destination locations, reference type/ID when applicable, reason where required, actor, timestamp, idempotency key where applicable, and audit metadata.

### 6.2 Opening stock

When a part is created with an initial quantity greater than zero, the backend must create the Part, initial Stock Balance, and an opening `RECEIPT` transaction atomically. If the part or opening transaction fails validation, nothing is committed. A zero opening balance may create a balance record without a receipt transaction, or a zero-value opening transaction only if implementation standards require it; prefer no zero-quantity ledger event.

After creation, users must not edit an arbitrary “Units in Stock” field. They must use Receive, Issue, Return, Transfer or Adjustment actions, each of which creates a transaction.

### 6.3 Ledger integrity and concurrency

- Stock movement must run in a database transaction with row-level locking or an equivalent concurrency-safe strategy for affected balances.
- Validate quantity precision against the part UOM.
- Quantity must be greater than zero for movement transactions; adjustment direction is represented explicitly or with a signed delta under a single consistent convention.
- Prevent duplicate application of retried requests using idempotency keys and transaction references.
- Do not delete posted transactions. Corrections use a compensating transaction and preserve the original record.
- Record the actor, time and reason for manual adjustments and reversals.
- The balance is a current-state projection; transaction history is the auditable record. Reconciliation jobs or admin diagnostics should be able to detect ledger/balance mismatch.

---

## 7. Work Order integration

Inventory integrates with the common Core Work Order engine. PM, CBM, PdM, corrective, breakdown and emergency work all use the same Work Order part relationship and reservation/consumption services.

### 7.1 Work Order part requirements

A Work Order can reference one or more parts with:

- Part ID and displayed part identity.
- Required quantity and UOM.
- Optional/required designation.
- Storage location preference when relevant.
- Reserved quantity, consumed quantity, and outstanding quantity as derived values.
- State such as requested, reserved, partially reserved, issued, partially consumed, consumed, or released, implemented consistently with the Work Order flow.

The Work Order screen should distinguish **required**, **reserved**, **available**, and **consumed** quantities. Do not mark a part fully consumed merely because it was reserved or issued.

### 7.2 Suggested workflow

```mermaid
flowchart TD
    A[Work Order has required parts] --> B[Check stock availability]
    B --> C{Sufficient available stock?}
    C -- Yes --> D[Reserve quantity]
    C -- Partially --> E[Reserve available quantity if policy allows]
    C -- No --> F[Show insufficient-stock state]
    D --> G[Technician executes work]
    E --> G
    F --> H[Supervisor decides: proceed, source parts, or revise plan]
    G --> I[Record actual consumption]
    I --> J[Reduce on-hand and reservation atomically]
    J --> K[Release unused reservation on completion/cancellation]
    K --> L[Work Order and Inventory history updated]
```

V1 should support partial reservations only if the Work Order UI clearly surfaces the shortage. The system must not silently imply all required parts are reserved when only some are available.

### 7.3 Cancellation and closure

- Cancelling a Work Order releases its unused active reservations.
- Closing/completing a Work Order must reconcile its reservations according to the final Work Order policy: consumed quantity is posted, and unused reserved quantity is released.
- Reopening a closed Work Order must not silently recreate reservations or reverse consumption.
- Consumption/return records retain a link to the Work Order after it is closed.
- Inventory must not invent or independently change the authoritative Work Order lifecycle.

### 7.4 Other module connections

- **Assets:** compatible-assets list and asset bill of materials can reuse the part catalogue; Work Order execution history records actual part use.
- **Teams:** team relationships are routing/reference information, not permission grants.
- **Vendors:** V1 stores part-vendor associations; procurement workflow is separate.
- **PM Schedules:** schedules may define expected parts and quantities, which are copied into generated Work Orders. Future Work Orders should not silently change if the schedule is edited later.
- **Notifications:** inventory events feed the existing Notification Service for low stock, reorder point, stockout and reservation failures, based on configured rules.
- **Documents:** parts use the shared PostgreSQL-backed file storage model with metadata, file-size limits, protected download endpoints and audit logs.

---

## 8. Low-stock and replenishment indicators

V1 supports stock indicators, not purchase order automation.

Suggested derived status logic, evaluated per storage location and optionally rolled up at part level:

1. **Out of Stock:** on-hand quantity is zero.
2. **Low Stock:** reorder point is configured and available/on-hand stock is at or below the configured threshold according to the final policy.
3. **Below Minimum:** minimum stock is configured and the selected stock metric is below it.
4. **Healthy:** none of the applicable conditions is true.
5. **Over Maximum:** maximum stock is configured and on-hand exceeds it.

The system should not conflate **Reorder Point**, **Minimum Stock**, and **Safety Stock**; each has a distinct user-defined meaning. The exact precedence and choice of on-hand vs available quantity for alert evaluation should be configurable or confirmed before implementation. The safest draft default is to use **available stock** for maintenance operational availability and display on-hand separately.

Reorder point reached can generate a notification; V1 does not automatically create a Purchase Order. Avoid repeatedly notifying for every read or request. Use threshold-crossing, deduplication and cooldown rules for notifications.

---

## 9. Part detail page and UI structure

### 9.1 Inventory sidebar placement

Proposed navigation entry:

```text
INVENTORY
  Inventory & Spare Parts
```

Keep part catalogue and stock control under this module. Do not add a separate normal-user Stock creation screen in V1.

### 9.2 Part list

Recommended columns:

- Part Name / Part Number
- Part Type
- Category
- Inventory Type
- Storage Location or location count
- On-hand
- Reserved
- Available
- Reorder Point
- Stock Status
- Status (Active/Inactive)

Useful filters: name/part number, category, part type, inventory type, stock location, stock status, critical part, hazardous, repairable, active/inactive, and compatible asset.

### 9.3 Create/Edit Part screen

Sections:

1. **Part Information** — Part Name, Part Number, Part Type, Category, Description, Unit of Measure, QR/Barcode, Inventory Type.
2. **Stock & Inventory** — Storage Location, Units in Stock (opening balance only at creation), Minimum Stock, Maximum Stock, Reorder Point, Safety Stock; Reserved and Available are read-only derived fields.
3. **Maintenance Relationships** — Compatible Assets, Teams in Charge, Vendors.
4. **Classification** — Critical Part, Repairable, Hazardous, Status.
5. **Technical Information** — Technical Specifications, Manufacturer Part Number, Files/Documents.

Actions: **Cancel**, **Save Draft**, **Create Part**. Drafts should not create usable stock balances or allow reservations until activated; a draft with an entered opening quantity must not post stock until final creation. On edit, do not show an editable on-hand field; use transaction actions instead.

### 9.4 Part detail tabs

- Overview
- Stock
- Transactions
- Compatible Assets
- Vendors
- Work Order Usage
- Purchase History (transaction/reference history only for V1; no costs or purchase-order workflow implied)
- Documents
- History

The **Overview** should show on-hand, reserved, available, reorder point and stock status. For multiple locations, display each location and a clearly labeled total. “Purchase History” must not imply V1 has cost data; it can show receipts and supplier references where available. Consider renaming it to **Receipts & Supplier History** for V1 clarity.

### 9.5 Stock actions

The Stock tab provides permission-controlled actions such as Receive, Issue, Return, Transfer and Adjust. Reservation and consumption actions should generally be initiated from the linked Work Order to preserve operational context, with inventory-side views for authorized inventory staff.

---

## 10. Proposed logical data model

Names are indicative; finalize exact names and constraints during schema review before creating Alembic migrations.

### 10.1 `inventory.parts`

- `id` UUID primary key
- `part_code` unique, system-generated human-readable code
- `name` required
- `part_number` nullable, unique when supplied per organization
- `part_type` required enum/code
- `category_id` required FK to part category
- `description` nullable
- `uom_id` required FK to unit of measure
- `barcode_value` nullable, uniqueness policy to be confirmed
- `inventory_type` required (`INTERNAL`, `EXTERNAL`)
- `manufacturer_part_number` nullable
- `technical_specifications` nullable JSONB or normalized attributes
- `is_critical` boolean default false
- `is_repairable` boolean default false
- `is_hazardous` boolean default false
- `status` (`DRAFT`, `ACTIVE`, `INACTIVE`) — although user-facing baseline names Active/Inactive, Draft is needed only if Save Draft is supported
- `created_at`, `created_by`, `updated_at`, `updated_by`
- `archived_at` only if a later archive state is adopted

No cost columns.

### 10.2 `inventory.part_categories`

`id`, `code`, `name`, optional description, active flag, created/updated audit fields. Enforce uniqueness of category code/name as appropriate. Never hard-delete referenced categories.

### 10.3 `inventory.units_of_measure`

`id`, `code` (for example PCS), `name`, `decimal_precision`, active flag and audit fields. Seed baseline UOMs; authorize catalogue changes.

### 10.4 `inventory.storage_locations`

`id`, `code`, `name`, optional `parent_storage_location_id`, status, optional reference to the shared `core.locations` location, and audit fields. This is the inventory-specific store/bin concept; the shared Core location remains the source for plant/area/building/site hierarchy. Avoid duplicating address or asset-location data. Define storage hierarchy rules before migration.

### 10.5 `inventory.stock_balances`

- `id` UUID
- `part_id` FK
- `storage_location_id` FK
- `on_hand_quantity` numeric with UOM-appropriate precision, default 0
- `version` or update token for concurrency where needed
- timestamps/audit fields
- Unique `(part_id, storage_location_id)`

Do not persist `available_quantity` or `reserved_quantity` as uncontrolled user inputs. They may be calculated in queries/views or maintained as carefully reconciled projections; the reservation records remain authoritative for reserved quantity.

### 10.6 `inventory.stock_policies`

Depending on implementation, threshold values can live directly on `parts` for a single global policy or on a per-part/per-location table to support future multi-location thresholds. **Recommended:** store stock thresholds in `inventory.stock_policies` with `(part_id, storage_location_id nullable)` and fields `minimum_quantity`, `maximum_quantity`, `reorder_point`, `safety_stock`. Define the priority between part-wide defaults and location-specific overrides. Avoid scattering copies of the same threshold across the UI and balance table.

### 10.7 `inventory.inventory_transactions`

- `id` UUID
- `transaction_number` unique human-readable ID
- `transaction_type`
- `part_id`, `quantity`, `uom_id`
- `source_storage_location_id` nullable
- `destination_storage_location_id` nullable
- `reference_type` and `reference_id` nullable (e.g. Work Order, reservation, return reference)
- `reason_code` / `reason_text` as required by transaction type
- `idempotency_key` nullable with scoped uniqueness
- `occurred_at`, `created_at`, `created_by`
- `reverses_transaction_id` nullable for compensating transactions
- optional metadata JSONB for non-authoritative contextual details

No cost or valuation fields.

### 10.8 `inventory.stock_reservations`

- `id` UUID
- `part_id`, `storage_location_id`
- `work_order_id` referencing the Core Work Order ID (cross-schema ID/API boundary as appropriate)
- `requested_quantity`, `reserved_quantity`, `consumed_quantity`, `released_quantity`
- status (`ACTIVE`, `PARTIALLY_CONSUMED`, `RELEASED`, `CANCELLED`)
- `created_at`, `created_by`, `updated_at`
- unique/idempotency reference for retry-safe reservation creation

Ensure quantities reconcile; consumed and released amounts must never exceed reserved quantity. For partially fulfilled requests, separate the requested quantity from the quantity actually reserved.

### 10.9 Relationship tables

- `inventory.part_asset_compatibility(part_id, asset_id, compatibility_note nullable, created_at, created_by)`
- `inventory.part_team_assignments(part_id, team_id, created_at, created_by)`
- `inventory.part_vendors(part_id, vendor_id, vendor_part_number nullable, lead_time_days nullable only if confirmed useful for V1, preferred flag optional)`
- `inventory.part_documents(part_id, file_id, document_type nullable, created_at, created_by)` or the shared generic record-file relationship table if one already exists.
- Optional `inventory.work_order_parts(work_order_id, part_id, required_quantity, uom_id, required_flag, location preference, state)` if this relationship does not already exist in the Core Work Order model. Do not create a duplicate parallel part requirement model without reviewing the Work Order specification.

### 10.10 ER diagram

```mermaid
erDiagram
    PART_CATEGORIES ||--o{ PARTS : categorizes
    UNITS_OF_MEASURE ||--o{ PARTS : measures
    PARTS ||--o{ STOCK_BALANCES : has
    STORAGE_LOCATIONS ||--o{ STOCK_BALANCES : stores
    PARTS ||--o{ STOCK_POLICIES : configures
    STORAGE_LOCATIONS o|--o{ STOCK_POLICIES : scopes
    PARTS ||--o{ INVENTORY_TRANSACTIONS : records
    PARTS ||--o{ STOCK_RESERVATIONS : reserves
    STORAGE_LOCATIONS ||--o{ STOCK_RESERVATIONS : holds
    PARTS ||--o{ PART_ASSET_COMPATIBILITY : compatible_with
    PARTS ||--o{ PART_TEAM_ASSIGNMENTS : assigned_to
    PARTS ||--o{ PART_VENDORS : sourced_from
    PARTS ||--o{ PART_DOCUMENTS : documents
```

This ER diagram is a logical model; exact FK enforcement across Core module tables and final cardinalities must align with the existing database ownership conventions.

---

## 11. API design outline

Use the existing REST API conventions and return consistent error codes/problem details. Exact paths may be adjusted to the current router naming standard.

### Parts and catalogue

- `GET /api/v1/inventory/parts` — paginated/searchable/filterable catalogue.
- `POST /api/v1/inventory/parts` — create part plus initial stock transaction atomically.
- `GET /api/v1/inventory/parts/{part_id}` — details including summary balances.
- `PATCH /api/v1/inventory/parts/{part_id}` — update descriptive/classification fields only; no direct stock quantity mutation.
- `POST /api/v1/inventory/parts/{part_id}/activate`
- `POST /api/v1/inventory/parts/{part_id}/deactivate`
- `GET /api/v1/inventory/parts/{part_id}/stock`
- `GET /api/v1/inventory/parts/{part_id}/transactions`
- `GET /api/v1/inventory/parts/{part_id}/work-order-usage`

### Inventory movements

- `POST /api/v1/inventory/receipts`
- `POST /api/v1/inventory/issues`
- `POST /api/v1/inventory/returns`
- `POST /api/v1/inventory/transfers`
- `POST /api/v1/inventory/adjustments`
- `POST /api/v1/inventory/reservations`
- `POST /api/v1/inventory/reservations/{reservation_id}/release`
- `POST /api/v1/inventory/consumptions`

Reservation/consumption endpoints may be nested under Work Orders if that aligns better with existing Core conventions, but they must call the same inventory domain service and ledger transaction logic.

### Related master data and links

- `GET/POST/PATCH /api/v1/inventory/categories`
- `GET /api/v1/inventory/uom`
- `GET/POST/PATCH /api/v1/inventory/storage-locations`
- `GET/PUT /api/v1/inventory/parts/{part_id}/compatible-assets`
- `GET/PUT /api/v1/inventory/parts/{part_id}/teams`
- `GET/PUT /api/v1/inventory/parts/{part_id}/vendors`
- `POST/DELETE /api/v1/inventory/parts/{part_id}/documents/{file_id}`

### Work Order read/integration

- `GET /api/v1/work-orders/{work_order_id}/parts`
- `POST /api/v1/work-orders/{work_order_id}/parts` — add required part, subject to permission and WO lifecycle.
- `PATCH /api/v1/work-orders/{work_order_id}/parts/{work_order_part_id}` — update required quantity/optional status under permitted lifecycle conditions.
- Work Order reservation, issue, consumption and release actions must validate both inventory permissions and Work Order access/scope.

### API invariants

- Validate permission and resource scope on every endpoint.
- Accept an idempotency key for transaction-creating operations where clients or RabbitMQ consumers may retry.
- Do not accept client-submitted reserved or available quantities as authoritative data.
- Reject negative quantities where not semantically allowed.
- Do not permit stock transaction creation against inactive parts or inactive storage locations except for controlled corrections/returns under a defined policy.
- Use optimistic version checks or database locking for concurrent updates.

---

## 12. Permissions and audit

Use the existing RBAC model and permission catalogue. Suggested permission keys:

- `inventory.parts.view`
- `inventory.parts.create`
- `inventory.parts.update`
- `inventory.parts.activate`
- `inventory.parts.deactivate`
- `inventory.categories.manage`
- `inventory.storage_locations.manage`
- `inventory.stock.view`
- `inventory.stock.receive`
- `inventory.stock.issue`
- `inventory.stock.return`
- `inventory.stock.transfer`
- `inventory.stock.adjust`
- `inventory.stock.reserve`
- `inventory.stock.consume`
- `inventory.transactions.view`
- `inventory.parts.manage_relationships`

These are proposed keys; add them to the product-controlled permission catalogue rather than hard-coding role names in business logic.

- Manager owns day-to-day inventory operations and maintenance-domain master data, including part records, categories/storage locations where enabled, compatible-asset/vendor relationships, and stock workflows. These actions remain individually permission- and scope-checked.
- Supervisor and designated inventory staff may operate stock based on assigned permissions and data scope.
- Operator/Technician may view stock and request/reserve/consume parts only as allowed by the Work Order workflow and granted permissions.
- Admin owns organization/system configuration, workflow/node definitions, RBAC permission grants, security policy, and module entitlements; Admin does not perform routine inventory operations by default.
- Manager may not edit role/permission grants or organization-wide configuration and cannot assign Admin or Manager roles to users.
- Team association does not itself grant access.
- Manual adjustments require explicit permission and a reason.
- Audit part creation/edits, status changes, stock movements, reservations, releases, consumptions, relationship changes and document actions.

---

## 13. RabbitMQ event catalogue and notifications

Publish events using the existing transactional outbox. Suggested event names:

- `inventory.part.created`
- `inventory.part.updated`
- `inventory.stock.received`
- `inventory.stock.issued`
- `inventory.stock.returned`
- `inventory.stock.transferred`
- `inventory.stock.adjusted`
- `inventory.stock.reserved`
- `inventory.stock.reservation_released`
- `inventory.stock.consumed`
- `inventory.stock.low`
- `inventory.stock.reorder_point_reached`
- `inventory.stockout`
- `inventory.stock.reservation_failed`

Each event envelope should include event ID, event type, schema version, timestamp, organization ID if required by the installation model, actor/service, aggregate ID, correlation ID and a minimal payload. Do not include unnecessary personal or sensitive data.

The Notification Service can generate alerts for low stock, reorder point reached, stockout, reservation success/failure and insufficient stock, based on configuration. Avoid repeated alert floods by deduplicating threshold events and applying re-notification/cooldown rules. Core inventory operations must not depend on email or push delivery succeeding.

---

## 14. Validation and error behavior

- Part name, category, type and UOM are required.
- Part number uniqueness applies when a value is supplied; trim whitespace and normalize consistently.
- Initial stock quantity must be non-negative and match the UOM’s precision.
- If initial quantity is greater than zero, storage location is required and enabled for stock.
- For a stock-managed internal part, require one storage location on initial stock entry.
- Validate maximum stock is not less than minimum stock when both exist.
- Validate threshold values and quantities as non-negative.
- Do not allow a user to type Reserved Stock or Available Stock.
- Do not permit stock below zero in V1 by default.
- Do not allow transfer source and destination to be the same location.
- Do not allow inactive storage locations to accept new receipts or transfers.
- Do not allow deactivation of a part with active reservations without a controlled resolution (release, fulfil or exception flow).
- For hazardous items, display the flag clearly wherever the part is selected; broader safety handling workflows can be added later.
- If the inventory type is External, enforce only the operations allowed by the policy finalized for External inventory.
- Uploads must be size-limited, type-validated, protected by authorization and stored through the shared file service.

---

## 15. Security, reliability and operations

- Use parameterized ORM operations and server-side validation.
- Enforce RBAC and resource scope for every read/write, including stock locations and linked Work Orders.
- Use idempotency for retryable commands; consumers must be idempotent.
- Use database transactions for part + opening balance + opening transaction, transfer, reservation/consumption and any multi-row stock movement.
- Use PostgreSQL constraints as a second line of defense; do not rely only on frontend validation.
- Track correlation IDs across Work Order, Inventory and Notification events.
- Log operational failures without logging secrets or unnecessary content.
- Provide liveness/readiness health checks with the existing backend.
- Test database backup and restore for both current balances and transaction history.
- Keep stock history append-only; corrections are compensating transactions.
- Do not introduce a second message broker or Redis requirement just for Inventory.

---

## 16. Backend and frontend folder structure

### Backend — proposed

```text
main-backend/
└── app/
    └── modules/
        └── inventory/
            ├── api/
            │   ├── parts.py
            │   ├── stock.py
            │   ├── transactions.py
            │   ├── reservations.py
            │   ├── categories.py
            │   ├── storage_locations.py
            │   └── relationships.py
            ├── schemas/
            ├── models/
            ├── repositories/
            ├── services/
            │   ├── part_service.py
            │   ├── stock_service.py
            │   ├── reservation_service.py
            │   ├── transaction_service.py
            │   └── availability_service.py
            ├── events/
            ├── policies/
            ├── permissions.py
            └── tests/
```

### Web frontend — proposed

```text
web-frontend/src/modules/inventory/
├── pages/
│   ├── PartsListPage.tsx
│   ├── CreatePartPage.tsx
│   ├── PartDetailsPage.tsx
│   ├── StockTransactionsPage.tsx
│   └── StorageLocationsPage.tsx
├── components/
│   ├── PartForm/
│   ├── PartStockSummary/
│   ├── StockBalanceTable/
│   ├── InventoryTransactionForm/
│   ├── ReservationPanel/
│   ├── PartRelationshipPicker/
│   └── PartDocumentList/
├── hooks/
├── api/
├── schemas/
├── types/
└── routes.tsx
```

Use the established stack: React + TypeScript + Vite, React Router, Tailwind CSS v3, shadcn/ui, TanStack Query, Zustand only for UI state, Axios, React Hook Form and Zod.

### Mobile — proposed V1 scope

- Part/stock lookup within granted scope.
- View stock by location and availability.
- View part documents where permitted.
- Show parts required on a Work Order.
- Record consumption, returns or reservation actions only when authorized and connectivity/sync rules are defined.
- QR/barcode scanning may navigate to a part; it must not bypass authorization.

Offline stock mutation must not be enabled until idempotent sync, concurrency conflicts and negative-availability behavior are explicitly specified. Offline read/cache can be considered earlier.

---

## 17. Testing strategy

### Unit tests

- Available stock calculation.
- Quantity and UOM precision validation.
- Threshold/stock-status calculation.
- Transaction type invariants.
- Reservation, partial consumption and release arithmetic.
- External inventory policy enforcement.

### Integration tests

- Create part with initial stock atomically creates a balance and opening receipt.
- Failed create rolls back part, balance and transaction.
- Receipt, issue, return, adjustment and transfer update balances and history correctly.
- Concurrent reservations cannot oversubscribe available stock.
- Consumption reduces on-hand and active reservation in one transaction.
- Work Order cancellation releases unused reservations exactly once.
- Duplicate request/idempotency key does not double-post stock.
- Inactive parts/locations follow the documented movement policy.
- Events are delivered through the outbox and consumers tolerate retries.
- Access is denied for users outside permitted resource scope.

### UI tests

- Create/Edit Part form validation.
- Reserved and Available are read-only.
- On-hand quantity is not directly editable after creation.
- Per-location balance and total are labeled clearly.
- Low-stock and hazardous/critical flags are accessible and visible.
- Part-to-Work-Order navigation preserves context and authorization.

---

## 18. Acceptance criteria

V1 is ready for release when:

1. Authorized users can create a part and its initial stock in one form.
2. Part, opening balance and opening receipt are committed atomically.
3. There are no cost-related fields or costing calculations anywhere in V1 Inventory.
4. Users can list, search, filter, view, edit, activate and deactivate parts according to permissions.
5. Each part uses a controlled type, category and UOM.
6. The data model supports multiple storage locations per part.
7. Reserved stock and available stock are calculated and not user-editable.
8. Stock changes are recorded as durable inventory transactions.
9. Receipts, issues, returns, transfers and adjustments obey transaction invariants and are auditable.
10. Work Orders can specify required parts and link reservations and consumption to the correct Work Order.
11. Reservation/consumption is concurrency-safe and retry-safe.
12. Low-stock, reorder-point, stockout and reservation-failure events can be sent to the Notification Service.
13. Compatible assets, teams, vendors, technical specifications and documents can be linked to a part.
14. RBAC/resource-scope checks are enforced server-side.
15. Tests cover rollback, concurrency, duplicate requests and quantity reconciliation.

---

## 19. Implementation sequence (after design approval)

1. Confirm open decisions and existing Core Work Order integration points.
2. Finalize logical schema, indexes, constraints and migration ownership.
3. Implement category/UOM/storage-location reference data.
4. Implement part create/edit/list/detail, opening balance and opening transaction.
5. Implement stock ledger operations and stock balance projections.
6. Implement Work Order required-parts, reservation, consumption and cancellation-release integration.
7. Implement low-stock calculations and outbox events.
8. Implement web catalogue, detail tabs and stock actions.
9. Implement supported mobile lookup/WO part actions.
10. Add tests, metrics/diagnostics, audit views and backup/restore verification.

---

## 20. Decisions to confirm before migrations

1. **External inventory:** Does External mean vendor-managed/off-site stock, a non-stock catalogue item, or externally supplied stock still physically held by the organization? This determines whether opening quantities, reservations and consumption are allowed.
2. **Storage locations:** Use a dedicated inventory store/bin hierarchy linked to the shared Core location hierarchy, or use typed shared locations directly? This specification proposes a dedicated inventory storage-location entity referencing Core locations to avoid conflating plant/site locations with bin-level stock.
3. **Threshold scope:** Are minimum/maximum/reorder/safety quantities global per part, or can they differ by storage location? Recommended structure supports part-wide defaults and location-specific overrides.
4. **Part number and barcode uniqueness:** Organization-wide, installation-wide, or only unique when the same field is populated? For an independent on-prem installation, installation-wide uniqueness is the simple default.
5. **Partial reservations:** May a Work Order reserve what is available and continue with a shortage state, or must a reservation be all-or-nothing? Recommended V1: allow partial only when explicitly surfaced and permitted by the Work Order policy.
6. **Issue vs consumption:** Does V1 need a separate “Issue” step before actual consumption, or should technicians consume directly against a Work Order? The transaction model supports both; UI/workflow must choose a coherent path.
7. **Purchase/receipt references:** V1 may capture an optional supplier and reference number on receipt, without building a Purchase Order module. Confirm whether these fields are needed now.
8. **Stock status calculation:** Confirm whether Low Stock uses on-hand or available stock. Recommended: show both; use available stock for an operational availability alert and expose the threshold basis in settings.
9. **Negative stock:** Confirm no negative stock is permitted, including emergency work. Recommended default: block it in V1 and require explicit future exception design if needed.
10. **Initial quantity zero:** Confirm whether creating a part with zero stock should still require a storage location. Recommended: location required only when creating a positive opening stock balance.

These decisions should be resolved before migrations. Until then, this specification records the recommended defaults but does not pretend the open items are finalized.

---

## Final V1 baseline summary

- **Module:** Inventory & Spare Parts.
- **Primary entity:** Part.
- **User experience:** Create Part + Initial Stock in one form.
- **Data model:** Separate part master, stock balance, stock policy, transaction ledger and reservation records.
- **Stock changes:** Transactions only; no arbitrary post-creation stock edits.
- **Availability:** `Available = On-hand − Active Reserved`.
- **Work Orders:** Common Core Work Order engine owns maintenance lifecycle; Inventory owns stock movements, reservations and consumption records.
- **Relationships:** Compatible assets, teams, vendors and documents.
- **Channels:** Inventory emits events; existing Notification Service handles user notifications.
- **Costing:** Entirely excluded from V1.
- **Deployment:** Inventory module in `main-backend`; no new microservice for V1.

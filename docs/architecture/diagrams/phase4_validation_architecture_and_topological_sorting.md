# MaintOps M9 — Phase 4 Validation Architecture & Topological Sorting

This document provides the architectural reference and flow diagram for **Phase 4: Bulk Import Engine & Template Services** (Milestone 9: Location Management).

## Architecture Diagram

![Phase 4 Validation Architecture and Topological Sorting](phase4_validation_architecture_and_topological_sorting.png)

> **Vector Asset**: [phase4_validation_architecture_and_topological_sorting.svg](file:///d:/Thanseer/generic-cmms-platform/docs/architecture/diagrams/phase4_validation_architecture_and_topological_sorting.svg)  
> **Raster Asset**: [phase4_validation_architecture_and_topological_sorting.png](file:///d:/Thanseer/generic-cmms-platform/docs/architecture/diagrams/phase4_validation_architecture_and_topological_sorting.png)  
> **Interactive Preview**: [phase4_validation_architecture_and_topological_sorting.html](file:///d:/Thanseer/generic-cmms-platform/docs/architecture/diagrams/phase4_validation_architecture_and_topological_sorting.html)

---

## Mermaid Source Specification

```mermaid
flowchart TD
    classDef blueCard fill:#0f172a,stroke:#0284c7,stroke-width:1.5px,color:#f8fafc;
    classDef emeraldCard fill:#022c22,stroke:#10b981,stroke-width:1.5px,color:#f8fafc;
    classDef amberCard fill:#451a03,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef roseCard fill:#4c0519,stroke:#f43f5e,stroke-width:1.5px,color:#f8fafc;
    classDef diamond fill:#1e293b,stroke:#38bdf8,stroke-width:1.5px,color:#f8fafc;
    classDef slateCard fill:#090d16,stroke:#334155,stroke-width:1.5px,color:#94a3b8;

    A["<b>1. Upload Location File (CSV / XLSX)</b><br/>POST /api/v1/locations/import/validate"]:::blueCard
    B["<b>2. Parse Raw Rows & Normalize Headers</b><br/>Validates 10 canonical columns; lowercases & strips whitespace"]:::slateCard
    C{"Rows > location.import_max_rows?<br/><i>Default: 5,000 Rows</i>"}:::diamond
    C_ERR["<b>Reject Request: HTTP 422</b><br/>File exceeds maximum permitted row limit"]:::roseCard

    D["<b>3. Phase 1: In-Memory Row Syntax Validation</b><br/>Validates required name, status enums, barcode syntax, IANA timezone<br/>In-file duplicate code & barcode checks"]:::blueCard
    E["<b>4. Phase 2: Hierarchy Graph & Parent Categorization</b><br/>Maps parent_code to: (A) In-File Earlier, (B) In-File Later, or (C) Existing DB<br/>Builds graphlib.TopologicalSorter: ts.add(child_code, parent_code)"]:::blueCard
    F{"Cycle Detected?<br/>graphlib.CycleError caught?"}:::diamond
    F_ERR["<b>Flag CIRCULAR_REFERENCE</b><br/>Extracts exact loop path: A → B → C → A"]:::roseCard

    G["<b>5. Deterministic Parent-Before-Child Topological Order</b><br/>Calculated via ts.static_order() — Guarantees parents exist before children"]:::emeraldCard
    H["<b>6. Phase 3: Batch Database Lookups & Type Matrix</b><br/>Batch queries existing codes, parent status (ACTIVE), active departments<br/>Enforces LocationType.is_root_type & LocationTypeTransition matrix"]:::blueCard
    I["<b>7. Phase 4: Stage 3F Location Scope Boundary Verification</b><br/>Restricted users prohibited from creating roots (parent_code == None)<br/>Enforces is_location_in_user_scope on referenced parent hierarchy"]:::amberCard

    J{"Any Errors Found?<br/>total_invalid_rows > 0?"}:::diamond
    K_SUCCESS["<b>can_commit = true</b><br/>Generate Signed validation_token<br/>HMAC-SHA256(file_hash + user_id)"]:::emeraldCard
    K_FAIL["<b>can_commit = false</b><br/>Return Structured Row-Level Errors<br/>Client-Downloadable CSV Error Sheet"]:::roseCard

    L["<b>COMMIT STEP: POST /api/v1/locations/import/commit</b><br/>(validation_token + File Re-verification)<br/>Executes atomic single-transaction commit in Topological Order.<br/>Zero partial state on error: Automatic PostgreSQL transactional rollback"]:::blueCard

    A --> B
    B --> C
    C -- YES --> C_ERR
    C -- NO --> D
    D --> E
    E --> F
    F -- YES --> F_ERR
    F -- NO --> G
    G --> H
    H --> I
    I --> J
    J -- NO --> K_SUCCESS
    J -- YES --> K_FAIL
    K_SUCCESS -.-> L
```

---

## Detailed Pipeline Phases

### 1. Ingestion & Pre-flight Limiting
- **Endpoint**: `POST /api/v1/locations/import/validate`
- **File Types**: UTF-8 encoded `.csv` or standard `.xlsx` (OpenPyXL streaming / `read_only=True`).
- **Enforced Limit**: Checked against `installation_settings.location.import_max_rows` (default: 5,000 rows). Exceeding this fails fast with `HTTP 422 Unprocessable Entity` before memory allocation.

### 2. In-Memory Syntax & Type Validation (Phase 1)
- Validates canonical headers: `name`, `code`, `parent_code`, `location_type_code`, `status`, `department_code`, `barcode`, `timezone`, `criticality`, `description`.
- Checks syntax constraints:
  - `name`: Mandatory, 1–255 characters.
  - `status`: Valid `ACTIVE` or `INACTIVE` enum (defaults to `ACTIVE`).
  - `barcode`: Alphanumeric syntax, 3–100 characters.
  - `timezone`: Validated via Python standard library `zoneinfo.ZoneInfo(tz)`.
- Enforces in-file deduplication for `code` and `barcode` using row indices for collision reporting.

### 3. Hierarchy Graph & Cycle Detection (Phase 2)
- Parses parent-child relationships within the file and against existing database records.
- Constructs a directed acyclic graph (DAG) using Python standard library `graphlib.TopologicalSorter`:
  - For each row with an in-file `parent_code`, calls `ts.add(child_code, parent_code)`.
- **Cycle Detection**:
  - Traps `graphlib.CycleError`.
  - Reconstructs and highlights the exact circular chain (e.g. `LocA → LocB → LocC → LocA`) and flags each participating row with `CIRCULAR_REFERENCE`.
- **Topological Sorting**:
  - Computes `ts.static_order()` to guarantee that parent nodes are evaluated and persisted strictly before child nodes, enabling forward references within the import file.

### 4. Batched Database Lookups & Type Matrix (Phase 3)
- Executes efficient batch queries to minimize round-trips:
  - Fetches existing location codes, types, and statuses.
  - Verifies that external referenced parents exist and are in `ACTIVE` status.
  - Validates `department_code` existence in active departments.
- Enforces Location Type Matrix rules:
  - Root locations (`parent_code` is empty) must have `LocationType.is_root_type == True`.
  - Child locations must have a valid parent-to-child transition defined in `LocationTypeTransition`.

### 5. Stage 3F User Location Scope Boundary Verification (Phase 4)
- Integrates with Stage 3F's `is_location_in_user_scope`:
  - **Restricted Users**: Prohibited from creating root locations (`parent_code == None`).
  - For child locations, verifies that the user's explicit or inherited scope covers the referenced parent location.
  - Unauthorized creations receive clear `OUT_OF_SCOPE` row errors.

### 6. Dry-Run Reporting & Two-Phase Atomic Commit
- **Validation Response**:
  - Returns `total_rows`, `total_valid_rows`, `total_invalid_rows`, and row-indexed errors with column, code, and human-readable message.
  - When errors exist, `can_commit = false` and an error sheet download endpoint is provided.
  - When all rows are valid, `can_commit = true` and a cryptographically signed `validation_token` (HMAC-SHA256 binding `file_hash`, `user_id`, and expiration) is issued.
- **Commit Step**:
  - `POST /api/v1/locations/import/commit` accepts `validation_token` and re-verifies file checksum.
  - Executes creation in single PostgreSQL transaction following deterministic topological order.
  - Emits per-node `LOCATION_CREATED` audit records and batch summary log.
  - Any unhandled database exception triggers automatic rollback, ensuring zero partial state.


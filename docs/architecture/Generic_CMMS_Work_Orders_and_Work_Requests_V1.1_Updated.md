# Generic CMMS — Work Orders & Work Requests Specification (V1)

> **V1.1 role update:** Built-in roles are Admin → Manager → Supervisor → Operator/Technician. Admin owns organization/system configuration; Manager owns day-to-day operations. Permissions do not inherit automatically. V1 uses local email/password only; Google signup/OAuth is out of scope.

**Status:** Proposed V1 design baseline  
**Deployment model:** Independent on-premises deployment per customer  
**Owning service:** `main-backend` / Core Domain Service  
**Database:** PostgreSQL, `core` schema  
**File storage:** PostgreSQL binary content (`BYTEA`) behind a controlled file API  
**Workflow model:** One Core Work Order execution engine; versioned, configurable workflow definitions; one runtime workflow instance per Work Order where workflow routing applies

---

## 1. Purpose and scope

This document defines the V1 functional and technical baseline for **Work Requests** and **Work Orders**. It covers form fields, user flows, creation paths, lifecycle rules, workflow integration, database entities, API boundaries, and acceptance criteria.

The design follows these product principles:

1. A Work Request is a lightweight report of a maintenance need; it is not a Work Order.
2. A Work Order is the controlled maintenance execution record.
3. Work Orders can be created manually or initiated by a Work Request, PM occurrence, CBM alarm, PdM prediction, inspection finding, or emergency/breakdown process.
4. All creation paths converge on the same Core Work Order creation and execution engine.
5. Work Order type describes the kind of maintenance; source describes where the Work Order originated.
6. Procedure steps describe how work should be performed. Checklists capture checks, measurements, pass/fail results, and evidence. There is no separate generic Work Order Task List in this baseline.
7. Organization-configurable workflow routing can change approvers, assignment order, branches, and rework paths without allowing the workflow designer to bypass Core lifecycle, authorization, safety, checklist, or inventory rules.
8. Running Work Orders pin the published workflow version chosen at creation. Publishing a new workflow version does not silently change existing Work Orders.
9. Work Request and Work Order source records remain traceable after conversion; conversion does not delete the original request.
10. Related attachments and evidence are managed through a file metadata/content model in PostgreSQL, with file size limits and database backup/restore requirements.

## 2. Terminology and design decisions
### Built-in role boundary (V1.1)

The built-in responsibility hierarchy is **Admin → Manager → Supervisor → Operator/Technician**. It does not automatically inherit permissions; every protected action requires an explicit permission and applicable resource scope.

- **Admin:** organization/system configuration, Workflow Designer and node configuration, access-control/role-permission configuration, security policy, and module entitlements. Admin does not perform routine operational Work Order management by default.
- **Manager:** day-to-day operational management, including operational user/team administration and maintenance records across enabled modules. Manager can provision permitted lower-level users but cannot change organization settings, workflow definitions/nodes, role-permission grants, security policies, or module entitlements.
- **Supervisor:** Work Request triage, assignment, team coordination, review and verification within granted scope.
- **Operator/Technician:** submits Work Requests and executes assigned Work Orders, procedures and checklists.

Only Admin configures and publishes workflow definitions. A Manager or authorized Supervisor can create or operate Work Orders according to their permissions and scope.


### 2.1 Work Type vs Source

Do **not** create two fields that mean the same thing. Use:

- **Work Type:** the kind of maintenance activity.
- **Source:** the origin that caused or initiated the Work Order.

Examples:

| Work Type | Source | Meaning |
|---|---|---|
| Corrective | Inspection | An inspection finding requires corrective work. |
| Condition-Based | CBM Alert | A condition alarm initiated maintenance. |
| Preventive | PM Schedule | A due PM occurrence generated the Work Order. |
| Breakdown | Emergency | Work is required because equipment has failed. |

Recommended canonical codes (labels can differ in the UI):

- Work type: `PM`, `CBM`, `PDM`, `CORRECTIVE`, `BREAKDOWN`, `EMERGENCY`, `INSPECTION`.
- Source: `MANUAL`, `WORK_REQUEST`, `PM_SCHEDULE`, `CBM_ALERT`, `PDM_PREDICTION`, `INSPECTION`, `EMERGENCY`.

Use stable codes in the backend/database; don't depend on display labels for logic.

### 2.2 Work Request vs Work Order

| Work Request | Work Order |
|---|---|
| Reports an issue or requested maintenance. | Defines and tracks controlled maintenance execution. |
| Designed to be quick for an operator/technician. | More comprehensive because planning, safety, parts, execution and review are involved. |
| Asset and location may be unknown at submission. | Asset is required in the V1 baseline. Resolve/confirm it during triage or creation. |
| Requester details are derived from the logged-in user. | Creator, requester and assignee may be different people. |
| Has request review and conversion/rejection handling. | Has its own execution lifecycle and workflow instance. |

### 2.3 Shared workflow model

Use separate concepts:

- **Work Order lifecycle status:** a stable set controlled by Core.
- **Workflow stage:** a configurable node such as Manager Approval, Supervisor Assignment, or Supervisor Verification.
- **Workflow definition/version:** a reusable published routing configuration.
- **Workflow instance:** the runtime execution associated with one Work Order.

A Work Order may be `OPEN` while its workflow stage is `Manager Approval`.

---

# Part A — Work Requests

## 3. Work Request creation form — V1

### 3.1 Request details

| Field | Required | Notes |
|---|---|---|
| Title / What needs to be done? | Yes | Short description. |
| Description | Yes | Detailed explanation of the issue/request. |
| Category | Optional | Example: Mechanical, Electrical, Instrumentation. |
| Sub-category | Optional | More specific classification; should be constrained by category if configured. |
| Priority | Yes | Low / Medium / High / Critical. |
| Images / Photos | Optional | Camera or gallery upload. |
| Attachments / Files | Optional | Additional supporting files. |

### 3.2 Asset and location

| Field | Required | Notes |
|---|---|---|
| Asset | Optional | The requester may know the affected asset but doesn't have to. |
| Location | Optional | Allows reporting a place even if the exact asset is unknown. |

Both fields remain optional for Work Request creation. During triage/conversion, the reviewer resolves them as needed. If a Work Order is created, its required asset must be selected or confirmed.

### 3.3 Impact and urgency

| Field | Required | Notes |
|---|---|---|
| Urgency Reason | Optional | Why immediate attention is needed. |
| Impact Description | Optional | Operational impact. |
| Safety Hazard | Optional | Yes/No; show details when applicable. |
| Safety Hazard Details | Conditional | Details of the reported hazard. |
| Production Impact | Optional | Yes/No. |
| Production Impact Level | Conditional | Low / Medium / High / Critical when production impact is Yes. |
| Downtime Estimate | Optional | Estimated hours; must be non-negative. |

These fields capture the requester's observation and perceived impact. They should not be treated as a verified technical diagnosis.

### 3.4 Requester information

| Field | Required | Notes |
|---|---|---|
| Requester | Automatic | Derived from the authenticated user. |
| Requester Email | Automatic | Snapshot from the user profile at submission. |
| Phone Number | Automatic / Optional | Derived from the user profile when available. |

The requester must not manually type their name/email to impersonate another user. Snapshot fields preserve the submission context if profile information later changes.

### 3.5 Assignment

Do **not** show Assigned To, Assigned Team, Assigned Department, or Assignment Notes on the basic requester submission form. These belong to Supervisor triage/planning, unless a future organization policy explicitly enables a restricted requester suggestion field.

### 3.6 Work Request form layout

```text
CREATE WORK REQUEST

1. REQUEST DETAILS
   Title / What needs to be done? *
   Description *
   Category
   Sub-category
   Priority *

2. ASSET & LOCATION
   Asset
   Location

3. IMPACT & URGENCY
   Urgency Reason
   Impact Description
   Safety Hazard (Yes/No)
   Safety Hazard Details (conditional)
   Production Impact (Yes/No)
   Production Impact Level (conditional)
   Downtime Estimate (hours)

4. PHOTOS & FILES
   Add Photos
   Attach Files

5. REQUESTER (read-only, automatically populated)
   Requester
   Email
   Phone

   [Cancel] [Submit Request]
```

## 4. Work Request lifecycle and workflow

Suggested V1 request states:

- `SUBMITTED`
- `UNDER_REVIEW`
- `NEEDS_INFORMATION`
- `ACCEPTED`
- `REJECTED`
- `CONVERTED`
- `CANCELLED`

These are Work Request states, separate from the Work Order lifecycle. If the team decides to reduce V1 states, keep the transitions explicit and audited.

### 4.1 Submit a Work Request

```mermaid
flowchart TD
    A[Operator / Technician opens Create Work Request] --> B[Enter title, description and priority]
    B --> C[Optionally select asset and location]
    C --> D[Enter impact / urgency and attach evidence]
    D --> E[Frontend validation]
    E --> F{Valid?}
    F -- No --> G[Show field errors]
    G --> B
    F -- Yes --> H[FastAPI validates identity, fields and file limits]
    H --> I{Backend valid?}
    I -- No --> J[Return structured validation errors]
    J --> B
    I -- Yes --> K[Create Work Request and attachment links]
    K --> L[Generate Work Request number]
    L --> M[Set status SUBMITTED]
    M --> N[Record audit event / publish event]
    N --> O[Show confirmation and request detail]
```

### 4.2 Supervisor reviews and converts a request

```mermaid
flowchart TD
    A[Work Request: SUBMITTED] --> B[Supervisor opens request queue]
    B --> C[Review description, priority, impact and evidence]
    C --> D{Decision}
    D -- Need information --> E[Set NEEDS_INFORMATION and notify requester]
    E --> B
    D -- Reject --> F[Record reason and set REJECTED]
    D -- Accept / convert --> G[Confirm asset, location, priority and work type]
    G --> H[Choose procedure, checklist, assignment and schedule defaults]
    H --> I{Required Work Order data valid?}
    I -- No --> J[Show missing planning fields]
    J --> G
    I -- Yes --> K[Create Work Order through Core service]
    K --> L[Create source link from Work Order to Work Request]
    L --> M[Set request status CONVERTED]
    M --> N[Start selected Work Order workflow]
```

The Work Request remains preserved as the source record. Store the Work Order linkage explicitly; don't replace the request with the Work Order record.

### 4.3 Work Request detail after submission

Example display:

```text
WORK REQUEST: WR-000123
Status: Submitted
Priority: High
Requester: [authenticated user]
Asset: Pump-02 (if provided)
Location: Pump Area 2 (if provided)
Production Impact: High
Safety Hazard: No

Description: Abnormal vibration and noise near the pump.

Actions (based on permissions and status):
[Review] [Request Information] [Reject] [Convert to Work Order]
```

Actions must be permission- and state-aware. For example, the requester should not see Supervisor-only conversion actions unless an explicit permission grants them.

---

# Part B — Work Orders

## 5. Create Work Order form — V1

### 5.1 Basic information

| Field | Required | Notes |
|---|---|---|
| Work Order Number | Automatic | Generated by the system; never client-supplied. |
| Title | Yes | Short description of the work. |
| Work Type | Yes | PM / CBM / PdM / Corrective / Breakdown / Emergency / Inspection. |
| Priority | Yes | Low / Medium / High / Critical. |
| Source | Automatic / selected by authorized flow | Manual / Work Request / PM Schedule / CBM Alert / PdM Prediction / Inspection / Emergency. |
| Asset | Yes | Main asset being serviced. |
| Location | Auto / optional | Derived from the selected asset where applicable; allow correction only where policy permits. |
| Description | Optional | Detailed work description. |
| Problem / Finding Description | Conditional | Mainly corrective, breakdown, inspection, and request-driven work. |

The server should derive source for automated paths and request conversion, rather than trusting arbitrary source values from the client. A manual creator may select an allowed manual source/type combination according to policy.

### 5.2 Trigger context

Show only the trigger context applicable to the Work Order origin. These fields should mostly be read-only references or snapshots imported from the originating record; users should not be able to rewrite historical sensor/prediction/inspection values while creating the Work Order.

| Source | Context to retain |
|---|---|
| PM | PM Schedule, PM Occurrence, Trigger Type (Calendar / Runtime / Cycle), Due Date/Reading/Cycle as relevant. |
| CBM | Alarm/Condition Event, Parameter, Current Reading, Threshold, Hysteresis, Severity. |
| PdM | Prediction/Recommendation, Predicted Failure Mode, Failure Probability, RUL, Confidence, Model Reference. |
| Inspection | Inspection, Inspection Finding, failed/out-of-range item. |
| Work Request | Work Request Number and Requester. |
| Manual / Emergency | Origin classification and any emergency/breakdown reference when applicable. |

Store source links and important origin snapshots to preserve auditability if source data later changes. Avoid duplicating the entire source entity into the Work Order.

### 5.3 Assignment

| Field | Required | Notes |
|---|---|---|
| Assigned To | Optional | Individual technician/operator. |
| Assigned Team | Optional | Maintenance team. |
| Assigned Department | Optional | Example: Mechanical, Electrical, Utilities. |
| Assigned Vendor | Optional | For outsourced work. |

Assignment may include an individual, team, department, and/or vendor, subject to organization policy. Represent assignments as records instead of hard-coding one assignee column for every possible assignment combination.

### 5.4 Scheduling

| Field | Required | Notes |
|---|---|---|
| Scheduled Start | Optional | Planned execution start timestamp. |
| Scheduled End / Due Date | Optional | Target end/due timestamp. Use a single canonical due field in storage unless the business distinguishes end time from due date. |
| Estimated Duration | Optional | Store a normalized numeric value such as minutes. |
| Shutdown Plan | Optional | Only when maintenance requires equipment/production shutdown. |

For PM-generated Work Orders, populate these fields from the occurrence/schedule policy where configured. Store timestamps consistently; display them in the organization's configured IANA timezone.

### 5.5 Procedure, checklist and safety

**Procedure**

- Selected procedure template/version.
- Ability to view the selected procedure.
- Exact execution version/snapshot retained when the Work Order is created or its execution content is finalized.

**Checklist**

- Selected checklist template/version.
- Ability to view the selected checklist.
- Exact version/snapshot retained for execution.

**Safety**

- Safety instructions/requirements.
- Permit requirement, where applicable.
- EHS risk and permit state, when required by policy.

There is no separate generic Work Order Task List in this V1 design. Procedure steps represent the method of work; checklists collect the required checks, readings, pass/fail results, and evidence.

### 5.6 Parts and materials

| Field | Notes |
|---|---|
| Required Parts | Part(s) required for the Work Order. |
| Quantity | Planned quantity per part. Must be positive. |
| Reserved Quantity | System-derived from active reservations, not manually editable. |
| Availability | Derived: Available / Insufficient according to stock and reservations. |
| Alternative Part | Optional approved substitute. |
| Material / Consumable | Optional associated materials. |

Parts may be entered manually or suggested from an asset BOM or PM configuration. Reservation and consumption must use the Inventory module's transaction model. Do not store editable copies of derived `reserved` or `available` quantities on the Work Order.

### 5.7 Attachments and evidence

Before execution/creation:

- Reference documents, drawings, manuals, existing photos, and other attachments.

During execution:

- Before/after photos, readings/measurements, additional attachments, and evidence.

Files should be linked to the Work Order through association records and stored in the PostgreSQL-backed file subsystem. A file reference should not require storing raw bytes directly in every Work Order row.

### 5.8 Approval and compliance

Advanced/conditional fields:

- Requires Approval (derived from applicable workflow/policy, with a creation-time snapshot if needed).
- Approval Status (workflow/runtime value; don't use as a substitute for workflow tasks).
- EHS Risk Level.
- Requires Permit and Permit Status.
- HSE/Safety Incident reference when an incident module/record exists.

Not every Work Order requires every field. Core should enforce mandatory safety and closure requirements regardless of workflow configuration.

### 5.9 Cost estimate

At creation:

- Estimated Labor Cost.
- Estimated Material Cost.
- Estimated Additional Cost.
- Estimated Total Cost.

The total should be calculated by the backend from the component estimates, not trusted from the browser. Actual labor/material/additional costs are derived from execution and inventory/cost records, not entered as actual costs on the create form.

### 5.10 Relationships / advanced details

- Parent Work Order.
- Linked Work Orders.
- Related Work Request.
- Related Inspection / Finding.
- Related PM Schedule / Occurrence.
- Related CBM Alarm.
- Related PdM Prediction.

Use typed source references for the Work Order origin and a separate related-record relationship model for additional links. Not every field will be populated for every Work Order.

### 5.11 Fields not entered during creation

These are generated or captured later:

**System-generated**

- Status.
- Created date and created by.
- Requested by.
- Activity timeline.

**Execution**

- Actual start and end.
- Time entries and labor hours.
- Readings, photos, and technician remarks.
- Parts actually consumed.

**Review / closure**

- Supervisor review and verification.
- Approval actions.
- Root cause and corrective action.
- Closure date and closure remarks.

### 5.12 Final Create Work Order form layout

```text
CREATE WORK ORDER

1. BASIC INFORMATION
   Title *
   Work Type *
   Priority *
   Source (derived or controlled)
   Asset *
   Location
   Description
   Problem / Finding Description (conditional)

2. TRIGGER CONTEXT (dynamic/read-only as appropriate)
   PM / CBM / PdM / Inspection / Work Request details

3. ASSIGNMENT
   Assigned To
   Assigned Team
   Department
   Vendor

4. SCHEDULING
   Scheduled Start
   Due Date / Scheduled End
   Estimated Duration
   Shutdown Plan

5. PROCEDURE & CHECKLIST
   Procedure + Version
   Checklist + Version
   Safety Requirements
   Permit Requirement

6. PARTS & MATERIALS
   Required Parts
   Quantity
   Reservation / Availability (derived)

7. ATTACHMENTS
   Documents, Photos, Reference Files

8. APPROVAL & COMPLIANCE
   Approval requirement/status (conditional)
   EHS Risk
   Permit
   Safety / Compliance

9. COST ESTIMATE
   Labor Estimate
   Material Estimate
   Additional Estimate
   Estimated Total (calculated)

10. ADVANCED / RELATIONSHIPS
    Parent / Linked WO
    Related Request / Inspection / Schedule / Alarm / Prediction

    [Cancel] [Save Draft] [Create Work Order]
```

`Save Draft` is available only if draft creation is implemented as an explicit supported lifecycle state and policy. Do not show it as a functional action until that behavior is designed and tested.

---

## 6. Work Order lifecycle and shared execution engine

Suggested stable Core lifecycle statuses:

- `DRAFT` (only if drafts are supported)
- `OPEN`
- `ASSIGNED`
- `IN_PROGRESS`
- `ON_HOLD`
- `COMPLETED`
- `VERIFIED`
- `CLOSED`
- `CANCELLED`

Allowed transitions should be implemented centrally in the Core Work Order service. The workflow engine invokes supported operations such as `approve_work_order`, `assign_work_order`, `start_work_order`, `submit_completion`, `verify_work_order`, and `close_work_order`; a node cannot assign an arbitrary status value.

### 6.1 Shared execution flow

```mermaid
flowchart TD
    A[Manual or Automated Source] --> B[Core validates and creates Work Order]
    B --> C[Resolve matching workflow definition/version]
    C --> D[Create workflow instance and pin version]
    D --> E{Approval required?}
    E -- Yes --> F[Approval task]
    F --> G{Approved?}
    G -- No --> H[Return for changes or cancel]
    H --> F
    G -- Yes --> I[Assignment task]
    E -- No --> I
    I --> J[Assign user/team/vendor]
    J --> K[Work Order assigned]
    K --> L[Start work]
    L --> M[Execute procedure and checklist]
    M --> N[Submit completion, readings, evidence, time and parts]
    N --> O{Verification required?}
    O -- Yes --> P[Verification task]
    P --> Q{Verified?}
    Q -- No --> L
    Q -- Yes --> R[Core validates closure prerequisites]
    O -- No --> R
    R --> S{All prerequisites pass?}
    S -- No --> T[Return validation errors / keep open]
    T --> P
    S -- Yes --> U[Close Work Order]
```

### 6.2 Manual Work Order created directly

```mermaid
flowchart TD
    A[Manager or authorized Supervisor selects Create Work Order] --> B[Enter basic details]
    B --> C[Choose procedure/checklist and safety needs]
    C --> D[Set assignment and scheduling defaults]
    D --> E[Frontend validation]
    E --> F{Valid?}
    F -- No --> G[Show field errors]
    G --> B
    F -- Yes --> H[FastAPI validates permissions and business rules]
    H --> I{Backend valid?}
    I -- No --> J[Return structured errors]
    J --> B
    I -- Yes --> K[Create Work Order]
    K --> L[Record MANUAL origin]
    L --> M[Snapshot execution templates and applicable policy]
    M --> N[Start selected workflow instance]
```

The creator is not automatically the assignee. The server assigns Work Order number, initial lifecycle state, creator, timestamps, origin record, and workflow version.

### 6.3 Work Request conversion

The conversion flow is described in Section 4.2. The Work Request remains the source record. Core inherits relevant fields and attachments, then validates that required Work Order fields (especially asset, work type, and any workflow-required planning fields) are resolved before creation.

### 6.4 Automated PM creation

```mermaid
flowchart TD
    A[PM Schedule] --> B[Evaluate calendar/runtime/cycle trigger]
    B --> C{Occurrence due?}
    C -- No --> D[Wait for next evaluation]
    D --> B
    C -- Yes --> E[Create or identify PM occurrence]
    E --> F[Check idempotency / existing linked WO]
    F --> G{WO already exists for occurrence?}
    G -- Yes --> H[Return existing link; do not duplicate]
    G -- No --> I[Build request from PM policy]
    I --> J[Core validates and creates Work Order]
    J --> K[Link PM occurrence to Work Order]
    K --> L[Resolve workflow version and start instance]
```

PM owns due calculation and occurrences. Core owns the actual Work Order. The integration must be idempotent so retries cannot create duplicate Work Orders for the same occurrence.

### 6.5 Automated CBM creation

```mermaid
flowchart TD
    A[Sensor reading] --> B[Store reading]
    B --> C[Evaluate condition rule]
    C --> D{Threshold/rule met?}
    D -- No --> E[Continue monitoring]
    D -- Yes --> F[Apply debounce, hysteresis and deduplication]
    F --> G[Create or update alarm]
    G --> H{Generation policy}
    H -- Review first --> I[Supervisor reviews alarm]
    I --> J{Create WO?}
    J -- No --> K[Track alarm without WO]
    J -- Yes --> L[Request Core WO creation]
    H -- Auto create --> L
    L --> M[Link alarm to Work Order]
    M --> N[Resolve workflow version and start instance]
```

CBM must avoid creating repeated Work Orders for the same active alarm/condition unless the configured policy explicitly allows it.

### 6.6 Automated PdM creation

```mermaid
flowchart TD
    A[Asset data and history] --> B[Run prediction]
    B --> C[Persist prediction]
    C --> D[Evaluate risk/confidence/RUL policy]
    D --> E{Policy threshold met?}
    E -- No --> F[Continue monitoring]
    E -- Yes --> G{Review first or auto-create?}
    G -- Review first --> H[Authorized Manager/Supervisor reviews]
    H --> I{Approved?}
    I -- No --> J[Record decision/feedback]
    I -- Yes --> K[Request Core WO creation]
    G -- Auto create --> K
    K --> L[Link prediction to Work Order]
    L --> M[Resolve workflow version and start instance]
```

### 6.7 Failed inspection / breakdown / emergency

A failed inspection may create a Work Request or directly request a Work Order according to inspection policy. Emergency/breakdown flows can create a high-priority Work Order promptly, use an emergency workflow, notify the right people, and apply required post-work root-cause/safety capture. Emergency routing must not silently bypass mandatory safety/closure rules; any approval bypass must be explicit, audited policy.

---

## 7. Organization-configurable node-based workflow

The workflow designer configures routing; it does not replace the Work Order engine.

### 7.1 Example workflows

Default:

```mermaid
flowchart TD
    A[WO Created] --> B[Supervisor Reviews]
    B --> C[Assign Operator]
    C --> D[Operator Executes]
    D --> E[Supervisor Verifies]
    E --> F[Core checks closure requirements]
    F --> G[Close WO]
```

Customized workflow using the built-in Manager role:

```mermaid
flowchart TD
    A[WO Created] --> B[Manager Approval]
    B --> C{Approved?}
    C -- No --> D[Return for correction]
    D --> B
    C -- Yes --> E[Supervisor Plans and Assigns]
    E --> F[Operator Executes]
    F --> G[Supervisor Verifies]
    G --> H{Verified?}
    H -- No --> F
    H -- Yes --> I[Core checks closure requirements]
    I --> J[Close WO]
```

### 7.2 Supported node types for V1

| Node type | Purpose |
|---|---|
| `START` | Entry point for a workflow. |
| `APPROVAL` | Authorized decision such as approve/reject/request changes. |
| `ASSIGNMENT` | Route task to a user, role, team, department or vendor, as supported. |
| `CONDITION` | Branch based on allow-listed fields and operators. |
| `EXECUTION` | Invoke a supported Core work execution operation. |
| `VERIFICATION` | Review execution records/evidence. |
| `NOTIFICATION` | Send a notification/escalation request. |
| `END` | Finish an allowed route. |

For V1, support sequential steps, conditional branches, and explicit rework loops. Defer arbitrary scripts and complex parallel approval semantics. Never let an administrator upload SQL/Python or arbitrary executable code to control workflows.

### 7.3 Workflow selection and version pinning

```mermaid
flowchart TD
    A[Work Order creation request] --> B[Identify type and source]
    B --> C[Load organization workflow policy]
    C --> D{Specific matching workflow?}
    D -- Yes --> E[Choose applicable published version]
    D -- No --> F[Use active default workflow]
    E --> G[Validate published definition]
    F --> G
    G --> H[Create runtime workflow instance]
    H --> I[Pin selected version to Work Order]
    I --> J[Execute start node]
```

Suggested selection precedence is emergency/breakdown-specific workflow, then source-specific workflow (PM/CBM/PdM/inspection), then the general default workflow. Exact precedence must be deterministic and validated when a workflow version is published. Ambiguous equally specific matches must be rejected.

A published workflow version is immutable. New Work Orders use the new version when it matches. Existing Work Orders continue on their pinned version unless an explicit audited migration is performed.

---

# Part C — Data Model and ERD

## 8. Database design principles

- Use PostgreSQL `UUID` primary keys for relationships.
- Use human-readable, unique codes for display, such as `WO-000123` and `WR-000123`; use database sequences or collision-safe generation. Codes are identifiers, not secrets.
- Keep Work Order tables and Work Request tables in the `core` schema because both are owned by Core Domain.
- Do not add `tenant_id`; each customer installation has its own application database.
- Use typed source relationships to preserve provenance rather than only a free-text `source_reference`.
- Keep cross-service references to PM/CBM/PdM objects as external IDs and integration metadata; do not create cross-service writes or foreign keys to another service's owned tables.
- Keep versioned procedure/checklist execution snapshots attached to the Work Order.
- Store file metadata and binary content in separate PostgreSQL records; use link tables for Work Requests and Work Orders.
- Let inventory transactions/reservations be authoritative for reserved and consumed quantity.
- Record lifecycle transitions and sensitive actions in audit/history tables.

## 9. Core Work Request schema

### 9.1 `core.work_requests`

| Column | Suggested type | Rules / purpose |
|---|---|---|
| `id` | UUID PK | Internal identifier. |
| `request_number` | VARCHAR(32) UNIQUE | Generated human-readable code. |
| `title` | VARCHAR(200) | Required. |
| `description` | TEXT | Required. |
| `category_code` | VARCHAR(80) NULL | Optional controlled classification. |
| `subcategory_code` | VARCHAR(80) NULL | Optional; validate against category if configured. |
| `priority` | VARCHAR/enum | Required: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. |
| `status` | VARCHAR/enum | Request lifecycle state. |
| `asset_id` | UUID FK NULL | Optional at submission; FK to `core.assets` when provided. |
| `location_id` | UUID FK NULL | Optional at submission; FK to `core.locations` when provided. |
| `urgency_reason` | TEXT NULL | Optional. |
| `impact_description` | TEXT NULL | Optional. |
| `safety_hazard` | BOOLEAN NULL | Optional at submission; don't infer unknown as No. |
| `safety_hazard_details` | TEXT NULL | Conditional. |
| `production_impact` | BOOLEAN NULL | Optional at submission. |
| `production_impact_level` | VARCHAR/enum NULL | Conditional: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. |
| `downtime_estimate_hours` | NUMERIC(10,2) NULL | Must be >= 0. |
| `requester_user_id` | UUID FK | Authenticated requester. |
| `requester_name_snapshot` | VARCHAR(150) | Snapshot for submission history. |
| `requester_email_snapshot` | VARCHAR(320) | Snapshot for submission history. |
| `requester_phone_snapshot` | VARCHAR(32) NULL | Snapshot when available. |
| `reviewed_by_user_id` | UUID FK NULL | Actor who reviewed/triaged. |
| `reviewed_at` | TIMESTAMPTZ NULL | Review timestamp. |
| `rejection_reason` | TEXT NULL | Required when rejected. |
| `converted_work_order_id` | UUID FK NULL | Populated after successful conversion. |
| `submitted_at` | TIMESTAMPTZ | Submission timestamp. |
| `created_at` | TIMESTAMPTZ | Record creation. |
| `updated_at` | TIMESTAMPTZ | Last change. |

`converted_work_order_id` may be unique if a request is allowed to create at most one initial Work Order in V1. If one request may be split into multiple Work Orders later, replace this single link with a separate request-to-work-order relation table. This should be decided before migration based on the product rule.

### 9.2 `core.work_request_status_history`

Suggested fields: `id`, `work_request_id`, `from_status`, `to_status`, `changed_by_user_id`, `reason`, `created_at`. The history is append-only and records state transitions.

## 10. Core Work Order schema

### 10.1 `core.work_orders`

| Column | Suggested type | Rules / purpose |
|---|---|---|
| `id` | UUID PK | Internal identifier. |
| `work_order_number` | VARCHAR(32) UNIQUE | Generated human-readable code. |
| `title` | VARCHAR(200) | Required. |
| `work_type` | VARCHAR/enum | Required; canonical type code. |
| `priority` | VARCHAR/enum | Required; `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. |
| `source` | VARCHAR/enum | Derived/validated initiation source. |
| `status` | VARCHAR/enum | Core-owned lifecycle status. |
| `asset_id` | UUID FK | Required; FK to `core.assets`. |
| `location_id` | UUID FK NULL | Location associated with work; default from asset when applicable. |
| `description` | TEXT NULL | Optional. |
| `problem_description` | TEXT NULL | Conditional for corrective/breakdown/inspection/request-driven work. |
| `scheduled_start_at` | TIMESTAMPTZ NULL | Planned start. |
| `due_at` | TIMESTAMPTZ NULL | Planned completion target. |
| `estimated_duration_minutes` | INTEGER NULL | Non-negative; normalized duration. |
| `shutdown_required` | BOOLEAN NOT NULL DEFAULT FALSE | Whether work requires shutdown. |
| `shutdown_plan` | TEXT/JSONB NULL | Details only when applicable. |
| `safety_instructions` | TEXT NULL | Safety requirements. |
| `ehs_risk_level` | VARCHAR/enum NULL | Risk classification if required. |
| `requires_permit` | BOOLEAN NOT NULL DEFAULT FALSE | Permit requirement snapshot/policy value. |
| `permit_status` | VARCHAR/enum NULL | Required only when permit policy applies. |
| `hse_incident_reference` | VARCHAR(100) NULL | Reference when an incident record is available. |
| `estimated_labor_cost` | NUMERIC(14,2) NULL | Non-negative, currency context from organization. |
| `estimated_material_cost` | NUMERIC(14,2) NULL | Non-negative. |
| `estimated_additional_cost` | NUMERIC(14,2) NULL | Non-negative. |
| `created_by_user_id` | UUID FK | Authenticated creator/system actor. |
| `requested_by_user_id` | UUID FK NULL | Requester, where different from creator. |
| `completed_at` | TIMESTAMPTZ NULL | Set by lifecycle operation. |
| `verified_at` | TIMESTAMPTZ NULL | Set by verification operation. |
| `closed_at` | TIMESTAMPTZ NULL | Set by closure operation. |
| `cancelled_at` | TIMESTAMPTZ NULL | Set by cancellation operation. |
| `cancellation_reason` | TEXT NULL | Required when cancelled. |
| `created_at` | TIMESTAMPTZ | Created timestamp. |
| `updated_at` | TIMESTAMPTZ | Last update. |

`estimated_total_cost` should be calculated by Core from the component estimates (or represented as a database generated column if the chosen database migration design supports the desired semantics). Do not trust a client-supplied total. Actual costs should be calculated from labor time entries, inventory consumption and additional cost records.

Don't store `created_by`, `requested_by`, status history, activity timeline, actual labor, or actual consumed quantities as free-form creation-form inputs. Some are derived columns; detailed history belongs in related records.

### 10.2 `core.work_order_assignments`

Represent each assignee as a separate row to support individual/team/department/vendor assignment combinations.

| Column | Suggested type | Purpose |
|---|---|---|
| `id` | UUID PK | Assignment identifier. |
| `work_order_id` | UUID FK | Work Order. |
| `assignee_type` | VARCHAR/enum | `USER`, `TEAM`, `DEPARTMENT`, or `VENDOR`. |
| `user_id` | UUID FK NULL | Set when type is `USER`. |
| `team_id` | UUID FK NULL | Set when type is `TEAM`. |
| `department_id` | UUID FK NULL | Set when type is `DEPARTMENT`. |
| `vendor_id` | UUID FK NULL | Set when type is `VENDOR`. |
| `assignment_kind` | VARCHAR/enum | Optional `PRIMARY` / `SUPPORTING`. |
| `assigned_by_user_id` | UUID FK NULL | User or system actor making assignment. |
| `assigned_at` | TIMESTAMPTZ | Assignment timestamp. |
| `accepted_at` | TIMESTAMPTZ NULL | Optional acceptance time. |
| `released_at` | TIMESTAMPTZ NULL | When assignment is no longer active. |

Add a check constraint requiring exactly the foreign-key column matching `assignee_type` to be non-null. Add indexes for active assignments by Work Order and assignee. Enforce assignment policy in Core; do not assume every team member automatically owns every Work Order.

### 10.3 Procedure and checklist selection/snapshots

Recommended association tables:

- `core.work_order_procedures`: `id`, `work_order_id`, `procedure_template_version_id` (or external template ID if owned elsewhere), snapshot JSONB or immutable snapshot reference, selected by, selected at.
- `core.work_order_checklists`: `id`, `work_order_id`, `checklist_template_version_id`, snapshot JSONB or immutable snapshot reference, selected by, selected at.

The execution record must preserve the exact procedure/checklist version used. Do not silently update an in-progress Work Order when a template changes.

### 10.4 Parts and reservations

- `core.work_order_parts`: planned part requirement per Work Order, part ID, planned quantity, unit of measure, approved substitute/alternative if allowed, notes, status.
- `core.part_reservations` (Inventory-owned according to the Inventory design): active reservations for a Work Order and Part.
- `core.inventory_transactions` (Inventory-owned): actual issue, return, consumption, adjustment and other stock events.

Reserved and available amounts should be derived from the current reservation and stock records. Actual consumption is recorded through the inventory transaction workflow, not by directly editing an `actual_quantity` on the Work Order form.

### 10.5 Execution, history and links

Suggested Core tables:

- `core.work_order_time_entries`: Work Order, user, start/end or duration, work date, notes, recorded by.
- `core.work_order_status_history`: Work Order, prior status, new status, actor, reason, timestamp.
- `core.work_order_relationships`: `work_order_id`, `related_work_order_id`, `relationship_type` (parent/child/related/follow-up), created by and timestamp.
- `core.work_order_comments`: Work Order, author, body, created at; supports record-scoped discussion, not general-purpose chat.
- `core.work_order_cost_entries`: additional actual/estimated cost entries where the costing requirements justify detail records.
- Execution readings/evidence should be attached to the relevant checklist execution, inspection/finding, or Work Order execution record as appropriate rather than being a loose untyped blob.

### 10.6 Work Order source provenance

Use a dedicated source bridge such as `core.work_order_origins` so the Work Order has a typed, auditable source relationship.

| Column | Purpose |
|---|---|
| `work_order_id` | PK/FK to Work Order; one primary origin record in V1. |
| `source_type` | Manual, Work Request, PM occurrence, CBM alarm, PdM prediction, inspection finding, emergency. |
| `work_request_id` | Nullable FK to Core Work Request. |
| `pm_occurrence_id` | Nullable external/source ID; PM-owned. |
| `cbm_alarm_id` | Nullable external/source ID; CBM-owned. |
| `pdm_prediction_id` | Nullable external/source ID; PdM-owned. |
| `inspection_finding_id` | Nullable Core FK or external ID according to ownership. |
| `origin_snapshot` | JSONB snapshot of key source values needed for historical traceability. |
| `created_at` | Timestamp. |

Exactly one matching source reference should be populated for source types that require a linked source. Manual/emergency flows may have no source entity, but the source type must still be recorded. Cross-service source IDs must be validated through service APIs/events, not by cross-service table writes.

### 10.7 Approval, workflow and verification records

Workflow records should live with Core Work Order workflow execution:

- `core.workflow_definitions`
- `core.workflow_versions`
- `core.workflow_nodes`
- `core.workflow_transitions`
- `core.workflow_instances`
- `core.workflow_tasks`
- `core.workflow_task_actions`

A task stores the pending action and assigned actor/role/team reference according to the workflow model. Task actions record approvals, rejects, requests for changes, verification decisions, reassignment and timestamps. `approval_status` on the Work Order, if retained as a summary field, is not the authoritative history; workflow tasks/actions are authoritative.

### 10.8 Attachments with PostgreSQL file storage

Recommended generic file entity:

- `core.file_objects`: `id`, `original_filename`, `content_type`, `size_bytes`, `sha256_checksum`, `content BYTEA`, `uploaded_by_user_id`, `created_at`, metadata. If file sizes can be large, consider a separate content table or PostgreSQL large-object strategy only after measured testing; the current baseline uses `BYTEA`.
- `core.work_request_attachments`: `work_request_id`, `file_id`, `attachment_kind`, caption, uploaded_at.
- `core.work_order_attachments`: `work_order_id`, `file_id`, `attachment_kind`, phase (`REFERENCE`, `BEFORE`, `DURING`, `AFTER`, `OTHER`), caption, uploaded_at.

Enforce file size limits at the API/proxy and application layers, allow-list required content types, inspect file signatures where appropriate, calculate checksums server-side, and use authenticated download endpoints. Never expose raw filesystem paths or allow the client to choose a storage key. PostgreSQL backups must include this binary content, and backup/restore tests must verify attachment integrity.

---

## 11. ER diagrams

### 11.1 Work Request and Work Order relationship

```mermaid
erDiagram
    USERS ||--o{ WORK_REQUESTS : submits
    ASSETS o|--o{ WORK_REQUESTS : reported_for
    LOCATIONS o|--o{ WORK_REQUESTS : reported_at
    WORK_REQUESTS ||--o{ WORK_REQUEST_ATTACHMENTS : has
    FILE_OBJECTS ||--o{ WORK_REQUEST_ATTACHMENTS : referenced_by
    WORK_REQUESTS o|--o| WORK_ORDERS : converts_to
    WORK_ORDERS ||--|| WORK_ORDER_ORIGINS : has_origin
    WORK_ORDERS ||--o{ WORK_ORDER_ASSIGNMENTS : assigned_to
    WORK_ORDERS ||--o{ WORK_ORDER_PROCEDURES : specifies
    WORK_ORDERS ||--o{ WORK_ORDER_CHECKLISTS : specifies
    WORK_ORDERS ||--o{ WORK_ORDER_PARTS : plans
    WORK_ORDERS ||--o{ WORK_ORDER_ATTACHMENTS : has
    FILE_OBJECTS ||--o{ WORK_ORDER_ATTACHMENTS : referenced_by
    WORK_ORDERS ||--o{ WORK_ORDER_STATUS_HISTORY : records
    WORK_ORDERS ||--o{ WORK_ORDER_TIME_ENTRIES : tracks
    WORK_ORDERS ||--o{ WORKFLOW_INSTANCES : follows
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_INSTANCES : version_used
```

The cardinality for Work Request → Work Order assumes one initial Work Order per request in V1. If future requirements permit splitting one request across multiple Work Orders, use a many-to-many or one-to-many link and update the conversion flow.

### 11.2 Work Order origin and workflow model

```mermaid
erDiagram
    WORK_ORDERS ||--|| WORK_ORDER_ORIGINS : origin
    WORKFLOW_DEFINITIONS ||--o{ WORKFLOW_VERSIONS : versions
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_NODES : defines
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_TRANSITIONS : connects
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_INSTANCES : instantiated_as
    WORKFLOW_INSTANCES ||--o{ WORKFLOW_TASKS : creates
    WORKFLOW_NODES ||--o{ WORKFLOW_TASKS : activates
    WORKFLOW_TASKS ||--o{ WORKFLOW_TASK_ACTIONS : records
    USERS ||--o{ WORKFLOW_TASK_ACTIONS : performs
```

### 11.3 Assignment and parts model

```mermaid
erDiagram
    WORK_ORDERS ||--o{ WORK_ORDER_ASSIGNMENTS : has
    USERS o|--o{ WORK_ORDER_ASSIGNMENTS : assigned_user
    TEAMS o|--o{ WORK_ORDER_ASSIGNMENTS : assigned_team
    DEPARTMENTS o|--o{ WORK_ORDER_ASSIGNMENTS : assigned_department
    VENDORS o|--o{ WORK_ORDER_ASSIGNMENTS : assigned_vendor
    WORK_ORDERS ||--o{ WORK_ORDER_PARTS : plans
    PARTS ||--o{ WORK_ORDER_PARTS : requested_part
    WORK_ORDERS ||--o{ WORK_ORDER_TIME_ENTRIES : records
    USERS ||--o{ WORK_ORDER_TIME_ENTRIES : logs
```

The diagram is conceptual. Apply foreign keys only to tables owned by the same Core schema/service. Inventory and PM/CBM/PdM source ownership must follow their finalized service/database boundary.

---

## 12. API design outline

Use the versioned `/api/v1` API. Endpoint naming below is a proposed contract outline, not a final generated OpenAPI spec.

### Work Requests

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/v1/work-requests` | Submit a Work Request. |
| `GET` | `/api/v1/work-requests` | List/filter requests within permission scope. |
| `GET` | `/api/v1/work-requests/{request_id}` | Retrieve a request and linked Work Order, if any. |
| `PATCH` | `/api/v1/work-requests/{request_id}` | Update allowed fields while state policy permits. |
| `POST` | `/api/v1/work-requests/{request_id}/review` | Start or record review. |
| `POST` | `/api/v1/work-requests/{request_id}/request-information` | Request more information. |
| `POST` | `/api/v1/work-requests/{request_id}/reject` | Reject with reason. |
| `POST` | `/api/v1/work-requests/{request_id}/convert-to-work-order` | Validate and create a linked Work Order. |
| `POST` | `/api/v1/work-requests/{request_id}/attachments` | Upload/link an attachment. |

### Work Orders

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/v1/work-orders` | Create a manual Work Order. |
| `GET` | `/api/v1/work-orders` | List/filter within permission and scope. |
| `GET` | `/api/v1/work-orders/{work_order_id}` | Retrieve details and related context. |
| `PATCH` | `/api/v1/work-orders/{work_order_id}` | Update fields allowed in the current state. |
| `POST` | `/api/v1/work-orders/{work_order_id}/assignments` | Add/reassign a user/team/department/vendor. |
| `POST` | `/api/v1/work-orders/{work_order_id}/start` | Start execution. |
| `POST` | `/api/v1/work-orders/{work_order_id}/hold` | Place on hold with reason. |
| `POST` | `/api/v1/work-orders/{work_order_id}/resume` | Resume work. |
| `POST` | `/api/v1/work-orders/{work_order_id}/completion` | Submit execution completion. |
| `POST` | `/api/v1/work-orders/{work_order_id}/verification` | Verify or return work. |
| `POST` | `/api/v1/work-orders/{work_order_id}/close` | Close after Core validates prerequisites. |
| `POST` | `/api/v1/work-orders/{work_order_id}/cancel` | Cancel with required reason. |
| `POST` | `/api/v1/work-orders/{work_order_id}/time-entries` | Record work time. |
| `POST` | `/api/v1/work-orders/{work_order_id}/attachments` | Upload/link evidence or reference file. |
| `GET` | `/api/v1/work-orders/{work_order_id}/history` | Retrieve status/activity history. |
| `GET` | `/api/v1/work-orders/{work_order_id}/related-records` | Retrieve linked requests, alarms, occurrences, findings, etc. |

### Internal service integration

PM/CBM/PdM should use a service-authenticated internal API or a documented event/command contract to request Work Order creation. Every automated request should carry a stable source reference/idempotency key. Do not let external services write directly to Core's Work Order tables.

---

## 13. Authorization and visibility

All operations must respect the locked RBAC design.

Suggested permission examples:

- `work_requests.create`
- `work_requests.read`
- `work_requests.review`
- `work_requests.reject`
- `work_requests.convert`
- `work_orders.read`
- `work_orders.create`
- `work_orders.update`
- `work_orders.assign`
- `work_orders.start`
- `work_orders.complete`
- `work_orders.verify`
- `work_orders.close`
- `work_orders.cancel`
- `work_orders.manage_safety`
- `work_orders.manage_costs`

These names should be reconciled with the canonical permissions catalogue before database seed data is finalized.

Authorization evaluation:

1. Authenticate caller and validate active account/session.
2. Check relevant module availability/entitlement.
3. Check permission for the action.
4. Check scope (assigned user/team, site/location, department, etc.).
5. Validate the current state and business transition.
6. Commit the operation and append history/audit as required.

The frontend hides actions that the user cannot perform, but all security decisions are enforced by the backend.

---

## 14. Validation, consistency and reliability rules

### Work Request

- Title and description cannot be blank after trimming whitespace.
- Priority must be a valid supported value.
- If production impact is Yes and impact level is required by policy, enforce it.
- Downtime estimate, when supplied, must be non-negative.
- Asset and location are optional at request submission.
- Requester identity is taken from the authenticated user, never trusted from a client-supplied user ID.
- Rejection requires a reason.
- Conversion requires permission, a valid request state, required Work Order planning fields, and idempotent conversion protection.

### Work Order

- Title, work type, priority and asset are required.
- Source must be valid for the creation path and consistent with the typed origin.
- Automated-origin IDs are verified through the appropriate integration contract.
- Scheduled end/due time must not precede scheduled start if both are present.
- Estimated duration and cost values must be non-negative.
- Required procedure/checklist/safety fields are enforced by the applicable workflow and Core policy.
- Actual costs are derived from actual execution/inventory/cost records.
- Cancellation requires a reason.
- Closing requires all configured and mandatory Core closure prerequisites.
- A Work Order cannot be assigned to an ineligible/inactive user/team/vendor.
- Work Order source context and executed procedure/checklist versions remain traceable.

### Concurrency and duplicate prevention

- Work Request conversion must be idempotent; repeated requests must return the existing linked Work Order or a defined conflict response rather than creating duplicates.
- PM occurrence processing uses a unique source/idempotency key so a retry cannot create duplicate Work Orders.
- CBM alarm processing deduplicates repeated threshold events according to configured alarm policy.
- PdM auto-generation deduplicates prediction/source policy as defined.
- Use database transactions around Work Order creation, origin link creation, workflow instance creation, and audit/outbox records when they share the Core database.
- If RabbitMQ events are emitted, use a transactional outbox so a committed Work Order does not lose its associated event if publishing fails. Consumers must be idempotent.

---

## 15. Backend module structure

Recommended Core service layout:

```text
main-backend/
└── app/
    ├── api/
    │   ├── dependencies.py
    │   └── router.py
    ├── modules/
    │   ├── work_requests/
    │   │   ├── models.py
    │   │   ├── schemas.py
    │   │   ├── repository.py
    │   │   ├── service.py
    │   │   ├── router.py
    │   │   ├── permissions.py
    │   │   ├── transitions.py
    │   │   └── exceptions.py
    │   ├── work_orders/
    │   │   ├── models.py
    │   │   ├── schemas.py
    │   │   ├── repository.py
    │   │   ├── service.py
    │   │   ├── router.py
    │   │   ├── permissions.py
    │   │   ├── lifecycle.py
    │   │   ├── assignments.py
    │   │   ├── origins.py
    │   │   ├── execution.py
    │   │   └── exceptions.py
    │   ├── workflow_engine/
    │   │   ├── models.py
    │   │   ├── schemas.py
    │   │   ├── definition_service.py
    │   │   ├── runtime_service.py
    │   │   ├── resolver.py
    │   │   ├── validators.py
    │   │   └── exceptions.py
    │   └── attachments/
    │       ├── models.py
    │       ├── schemas.py
    │       ├── storage_service.py
    │       ├── validation.py
    │       └── router.py
    ├── events/
    │   ├── publisher.py
    │   └── outbox.py
    └── tasks/
```

The exact code layout may be adjusted to match the monorepo scaffold, but the business boundaries and responsibilities should remain clear.

---

## 16. Frontend feature structure

```text
web-frontend/src/features/
├── work-requests/
│   ├── api/
│   ├── components/
│   ├── hooks/
│   ├── pages/
│   ├── schemas/
│   ├── types/
│   └── utils/
├── work-orders/
│   ├── api/
│   ├── components/
│   │   ├── WorkOrderForm/
│   │   ├── WorkOrderStatusBadge/
│   │   ├── WorkOrderTimeline/
│   │   ├── WorkOrderAssignments/
│   │   ├── WorkOrderProcedurePanel/
│   │   ├── WorkOrderChecklistPanel/
│   │   ├── WorkOrderPartsPanel/
│   │   └── WorkOrderEvidencePanel/
│   ├── hooks/
│   ├── pages/
│   ├── schemas/
│   ├── types/
│   └── utils/
└── workflow-settings/
    ├── api/
    ├── components/
    ├── hooks/
    ├── pages/
    └── types/
```

The Work Order creation screen should be split into meaningful sections and show trigger-specific context conditionally. Feature components stay inside the feature; reusable generic controls such as date pickers, dialogs, file upload primitives, tables and status primitives belong in shared UI components.

Use React Hook Form + Zod for form validation, Axios for HTTP transport, TanStack Query for server data/cache and Zustand for client/UI state. Do not duplicate fetched Work Order data in Zustand.

---

## 17. Notifications and events

Publish domain events for appropriate state changes. The Notification Service consumes events over RabbitMQ and creates/delivers notifications; RabbitMQ is not the notification database.

Example events:

- `work_request.submitted`
- `work_request.needs_information`
- `work_request.rejected`
- `work_request.converted`
- `work_order.created`
- `work_order.assigned`
- `work_order.started`
- `work_order.completed`
- `work_order.verification_failed`
- `work_order.verified`
- `work_order.closed`
- `work_order.overdue`

Event messages should contain stable record IDs, event IDs, event type, schema version, occurred-at timestamp and only the minimum necessary payload. Consumers must not assume exactly-once delivery. Use outbox publication, acknowledgements, retries, dead-letter handling and idempotent consumers.

---

## 18. Acceptance criteria

### Work Requests

1. An authorized Operator/Technician can submit a request with title, description and priority.
2. Asset and location can be omitted at submission.
3. Requester details are populated from authenticated identity.
4. Invalid fields and invalid/oversized files are rejected with useful errors.
5. An authorized Supervisor can review, request information, reject with reason, or convert a request.
6. Conversion validates required Work Order fields and creates one linked Work Order idempotently.
7. The original request and its history remain available after conversion.
8. Role/scope restrictions are enforced by the backend.

### Work Orders

1. Authorized users can create a manual Work Order with required fields.
2. System-generated Work Order number, source provenance and timestamps cannot be supplied or overwritten by the client.
3. PM/CBM/PdM/inspection integrations create Work Orders through Core's supported API/contract.
4. Every created Work Order resolves and pins a valid published workflow version when workflow routing is applicable.
5. Every Work Order retains its origin and relevant trigger context.
6. Procedure/checklist versions used in execution remain traceable.
7. Assignment supports permitted individual/team/department/vendor combinations.
8. Work Order lifecycle transitions are validated by Core.
9. Completion, verification and closure are distinct operations where the workflow requires them.
10. Closure cannot bypass mandatory checklist, safety, permit or other Core prerequisites.
11. Parts reservations and consumption use the Inventory transaction model.
12. Actual labor and costs are derived from execution/cost records.
13. Retrying an automated trigger does not create duplicate Work Orders.
14. Existing Work Orders remain on their pinned workflow version when a new version is published.
15. Attachments can be uploaded/downloaded only through authorized endpoints; binary content and metadata survive tested backup/restore.
16. Significant state changes and sensitive decisions are recorded in history/audit.

---

## 19. Recommended implementation sequence

1. Finalize enumerations, Work Request/Work Order state diagrams and permission codes.
2. Implement Core models, Alembic migrations, repositories and service-layer validation.
3. Implement Work Request creation, list/detail, status history and attachment linkage.
4. Implement triage, request-information, rejection and idempotent conversion.
5. Implement direct manual Work Order creation and origin provenance.
6. Implement assignments, scheduling fields, template-version snapshots and relationship links.
7. Implement Core Work Order lifecycle transitions, execution records, time entries, evidence, review and closure validation.
8. Implement default versioned workflow definitions and runtime instances; begin with the fixed supported lifecycle before exposing the visual workflow designer.
9. Integrate PM occurrence generation and test duplicate prevention.
10. Add CBM/PdM/inspection origins when those modules become available, using the same Core creation contract.
11. Integrate RabbitMQ events via transactional outbox and Notification consumers.
12. Add end-to-end, authorization, concurrency, attachment, migration, and recovery tests.

## 20. Decisions requiring confirmation before migration

These items are intentionally surfaced instead of silently assumed:

1. **One request to one Work Order or multiple?** The proposed schema assumes one initial Work Order per Work Request in V1. Confirm whether request splitting is a required feature.
2. **Draft state:** The form includes a Save Draft button, but it should only ship if `DRAFT` is an explicit supported state with defined edit and activation rules.
3. **Assigned entities:** Confirm whether department assignment is operationally required as a direct assignment or can be inferred from teams/users. The proposed model can represent it.
4. **Due date vs scheduled end:** Confirm whether these are one field or two separate business concepts. Use one canonical storage field if they mean the same thing.
5. **Procedure/checklist ownership:** This document assumes template definitions are managed in Core and execution versions are referenced/snapshotted by Work Orders. Confirm against the finalized Checklist module specification.
6. **Attachment limits:** Set per-file size, total request size, supported extensions/content types, and retention requirements before implementation. PostgreSQL `BYTEA` storage should be load-tested with realistic file sizes and backup/restore volume.
7. **Emergency approval policy:** Define which approval steps can be bypassed for emergency work, and which safety and closure checks remain mandatory.
8. **Source-specific snapshot fields:** Finalize exactly which trigger context is copied into `origin_snapshot` for PM, CBM, PdM and inspections.

---

## 21. Final baseline summary

- **Work Request:** A small, requester-friendly issue submission with optional asset/location and automatically derived requester identity.
- **Triage:** Supervisor review resolves missing context, validates priority and planning, and converts the request without deleting it.
- **Work Order:** A controlled maintenance record with required asset, work type/source, priority, planning, assignment, procedure/checklist version, parts, safety, attachments and estimates.
- **Creation paths:** Manual, Work Request conversion, PM occurrence, CBM alarm, PdM prediction, inspection finding and emergency/breakdown all converge on Core Work Order creation.
- **Workflow:** A reusable versioned definition is selected for each new Work Order; each Work Order receives its own runtime instance and pins the selected version.
- **Execution:** Core owns lifecycle transitions, permissions, execution records, verification and closure invariants.
- **Integrations:** PM/CBM/PdM request Work Order creation via supported APIs/contracts; they do not write directly to Core tables.
- **Files:** Metadata and binary content are stored in PostgreSQL through dedicated records and association tables, with bounded upload sizes and backup/restore verification.

**Architecture boundary to preserve:** The workflow controls routing; Core controls the Work Order lifecycle and maintenance execution integrity.

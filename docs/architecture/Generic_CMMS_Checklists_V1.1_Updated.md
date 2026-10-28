# Generic Industrial Maintenance Platform — Checklists V1.1 Specification

**Status:** Design baseline for review; not an implementation or migration script  
**Owning capability:** Core domain module in `main-backend`  
**Primary schema:** `core`  
**Integrations:** Assets, Work Orders, Work Requests, Inspections, PM Scheduler, Procedures, Inventory where applicable, Notification Service, PostgreSQL-backed file storage  
**Version:** V1.1

## 1. Purpose and guiding principles

The Checklist capability standardizes maintenance checks across equipment classes while allowing authorized users to tailor the effective requirements for individual assets. It also records exactly which checklist version, effective limits, responses, readings, evidence and sign-off applied to a particular Work Order or Inspection.

V1 uses four connected concepts:

1. **Master Checklist Templates** — controlled, versioned templates associated with an asset class.
2. **Reusable Checklist Item Library** — reusable versioned item definitions selected into multiple templates.
3. **Effective Asset Checklist** — an inherited master with permitted asset-specific overrides, and/or a custom asset-specific checklist assembled from items from one or more masters.
4. **Checklist Execution Instance** — a frozen, record-linked execution plan with captured answers, measurements, evidence, exceptions and sign-off.

The hierarchy shown in the supplied design reference is retained:

```mermaid
flowchart TD
    A[1. Master Checklist Templates] --> B[2. Reusable Checklist Item Library]
    B --> C[3A. Inherited / Effective Checklist]
    B --> D[3B. Custom Asset Checklist]
    C --> E[4. Checklist Execution Instance]
    D --> E
```

**Important separation:** A Procedure provides step-by-step work instructions. A Checklist records required checks, questions, measurements, evidence and sign-off. Checklist is a common Core capability used by PM, reactive work, CBM, PdM and Inspections—not a separate checklist implementation inside each module.

For V1, checklist templates and asset-level checklist assignments are maintenance-domain operations managed by Manager-authorized users. Organization-wide configuration (including workflow/node design, access-control policy, and module entitlements) remains Admin-owned. Role hierarchy does not imply permission inheritance.

## 2. V1 scope

### Included

- Master templates by asset class, with one designated default master per asset class.
- Sections and ordered checklist items.
- Reusable, versioned checklist item definitions and an item library picker.
- Asset inheritance and permitted asset-specific overrides, including numeric limits.
- Custom asset-specific checklists that can combine items from multiple source templates.
- Draft, review/approval, publish, archive and version-history workflows.
- Pass/Fail, Numeric, Weighted and None scoring modes.
- Checkbox, Yes/No, Pass/Fail, Numeric, Text, Dropdown, Date, Photo, Signature and builder-only Section Header item types.
- Work Order and Inspection execution instances, validation, readings, comments, photos/evidence and sign-off.
- Configured failure actions: flag for review, block applicable submission/transition, escalate or request a corrective WO through Core.
- Auditing, notifications via events, reports and immutable execution history.

### Not included in V1

- A separate Checklist microservice. Checklist is a module in `main-backend`.
- Free-form checklist editing during an active execution instance.
- Silently propagating changes from a master/item library to asset overrides or existing execution instances.
- A universal task list that duplicates Procedure steps. Checklist items are structured checks/measurements, not a replacement for Procedures.
- Automatically cancelling a WO whenever a checklist fails.
- Arbitrary custom scripts embedded in checklist items.

## 3. Ownership and integration architecture

```mermaid
flowchart TD
    A[Manager / Authorized Supervisor] --> B[Core Checklist APIs]
    B --> C[(core checklist definitions and versions)]
    D[Asset Registry] --> E[Resolve effective asset checklist]
    C --> E
    E --> F[WO / Inspection attaches selected checklist]
    F --> G[Create execution instance + frozen item snapshots]
    G --> H[Technician records responses and evidence]
    H --> I[Validation / Score / Failure policy]
    I --> J[Submit and review/sign-off]
    J --> K[Immutable history and analytics]
    I --> L[Core WO / corrective action workflow]
    I --> M[RabbitMQ domain events]
    M --> N[Notification Service]
```

**Ownership rules**

- `main-backend` owns the authoritative checklist templates, versions, reusable items, asset checklist profiles, execution instances and sign-off state.
- The Assets domain supplies asset class and asset identity. Checklist does not create a duplicate asset or location registry.
- PM stores/selects checklist references and asks Core to resolve the effective version when a WO is generated. It does not own checklist responses.
- Work Order and Inspection own their lifecycle. Checklist validation results can block a configured transition, but cannot independently close/cancel a WO.
- File content remains in the existing PostgreSQL-backed file store. Checklist records store authorized file IDs and metadata references, not duplicate binary blobs.
- Notifications are produced by domain events and delivered by `notification-service`; Checklist must not send email or push directly.

## 4. Master Checklist Templates

### 4.1 Purpose

A Master Checklist Template is the standard collection of checks for an asset class, e.g. CNC Machine, Generator, Pump, Compressor, Electric Motor, Conveyor, Hydraulic System, Gearbox, Boiler or HVAC Equipment. These are examples; templates are configurable rather than hard-coded to the initial list.

A master belongs to an asset class, not to one individual asset. A template may optionally specify an applicable asset level or applicability constraints.

### 4.2 Master fields

| Field | Required | V1 rule |
|---|---:|---|
| Checklist code | System-generated | Unique stable identifier |
| Checklist name | Yes | Human-readable name |
| Description | No | Scope or usage notes |
| Template type | Yes | `MASTER` for asset-class template |
| Asset class | Yes for master | Core asset-class reference |
| Applicable asset level | Optional | Restricts eligible asset level where supported |
| Scoring method | Yes | `PASS_FAIL`, `NUMERIC`, `WEIGHTED`, `NONE` |
| Passing score | Conditional | Required only for scoring configurations that need a threshold |
| Current published version | Derived | Set only after a version is approved/published |
| Status | Yes | `DRAFT`, `PENDING_APPROVAL`, `PUBLISHED`, `ARCHIVED` at logical/version levels as appropriate |
| Sections/items | One or more for publish | Ordered content belonging to a specific version |
| Created by/date | System-generated | Audited metadata |
| Revision history | System-managed | Historical versions retained |

### 4.3 Default master per asset class

V1 has **one designated default master template per asset class**. Other templates can exist for special use, but must not silently replace the default designation. The uniqueness rule is enforced by the backend/database, not just the UI.

A default master may be replaced by an authorized user through an explicit action with audit history. Existing execution instances and existing Work Orders remain pinned to the versions already resolved. New assignments use the new default according to the effective checklist resolution rules.

### 4.4 Master lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PENDING_APPROVAL: Submit version
    PENDING_APPROVAL --> DRAFT: Sent back for changes
    PENDING_APPROVAL --> PUBLISHED: Approved and published
    PUBLISHED --> DRAFT: Create next draft version
    PUBLISHED --> ARCHIVED: Archive template
    ARCHIVED --> PUBLISHED: Restore, if policy permits
```

- Editing a published template never mutates the published version; it creates a new draft version.
- The version submitted for approval is immutable while under review, except for a controlled send-back transition.
- Publication requires approval according to the checklist baseline. The approval is performed through Core workflow/permissions; no separate global Approver role is required.
- Archiving prevents new assignments where appropriate. It does not delete templates, past versions, executions, readings or evidence.
- At most one published version is marked current for a template.

## 5. Reusable Checklist Item Library

### 5.1 Purpose

A user should be able to reuse an established check instead of retyping it into each checklist. The picker should allow browsing published templates, sections and individual items, searching by name/code/type/asset class, previewing the definition and adding one or more selected items.

### 5.2 Library item fields

| Field | Required | Notes |
|---|---:|---|
| Item code | System-generated or unique controlled code | Stable identity across item versions |
| Name/prompt | Yes | Main instruction shown to technician |
| Item type | Yes | Supported V1 type |
| Instructions/help text | No | Additional explanation |
| Default configuration | Type-specific | Unit, bounds, options, date rules, etc. |
| Required / optional | Yes | Default requirement; a template may override only where policy permits |
| Critical / non-critical | Yes | Critical changes require elevated permission/policy |
| Photo required | No | Evidence requirement |
| Comment required | No | Explanation requirement |
| Weight | Conditional | Required for weighted scoring items that contribute to score |
| Failure action(s) | Conditional | Workflow-mediated action policy |
| Version/status | System-managed | Edits create a new version; deprecated items remain traceable |

### 5.3 Supported item types

| Type | Example response/configuration |
|---|---|
| Checkbox | Confirm guard is fitted; boolean confirmation |
| Yes / No | Is the equipment leaking?; boolean with displayed labels |
| Pass / Fail | Inspect belt condition; result `PASS` or `FAIL` |
| Numeric | Vibration in mm/s; numeric value, unit, min/max/target/tolerance |
| Text | Observed condition; text response and optional length limit |
| Dropdown | Condition rating; defined option IDs/labels and scoring map where needed |
| Date | Calibration date; valid date response and optional date constraints |
| Photo | Capture equipment condition; one or more file IDs/evidence records |
| Signature | Sign-off; authenticated user and timestamp, plus any configured signature acknowledgement |
| Section Header | Builder-only organization/display element; it does not accept a response |

### 5.4 Reuse and source references

When an item is added from a master/template:

1. The new template version stores the source item identity and source item version.
2. It also stores the source template version/item reference when imported from a particular template.
3. The new template captures a configuration snapshot as selected, including any source-template-level configuration overrides.
4. Editing the imported item in the destination changes only the destination template version/configuration.
5. A source item or master update does not silently change existing consumer templates.
6. An explicit “Review source update” flow may show differences and let an authorized user import selected changes into a new destination draft version.
7. Selecting the same or a likely incompatible item more than once shows a warning; duplicate use may be allowed after confirmation.

Recommended logical storage: stable item identity plus immutable item versions. Template items reference the selected item version and store local overrides/snapshots. This avoids confusing a new version of the item with historical use of an earlier version.

## 6. Sections, ordering and item configuration

Each template version contains one or more ordered sections; each section contains zero or more ordered answerable items. A Section Header item in a design surface is rendered as a section/group presentation, not as a field that blocks completion.

### 6.1 Common item-level settings

- Prompt/name and instructions.
- Required vs optional.
- Critical vs non-critical.
- Unit and acceptable range where applicable.
- Minimum, maximum, target and tolerance where applicable.
- Photo required and comment required.
- Weight for weighted scoring.
- Failure actions and whether they block submission or a configured WO transition.
- Display order and optional conditional visibility (advanced conditional logic is deferred unless simple dependencies are explicitly included in build scope).

### 6.2 Numeric item configuration

A numeric item may define:

- Unit of measure.
- Default minimum and maximum.
- Optional target value and tolerance.
- Number precision/decimal places.
- Whether out-of-range readings are allowed to be submitted with a failure result or blocked until a correction is made.
- Asset-specific overrides to minimum/maximum/target/tolerance, when permitted.

For the baseline example, the master item “Check spindle vibration” may have `0 mm/s` minimum and `7.5 mm/s` maximum. A particular asset may use a stricter limit, e.g. `6.0 mm/s`, without modifying the master. The technician sees the resolved effective limit and the source label, not an ambiguous mixture of inherited and overridden values.

Default range evaluation is inclusive (`min <= reading <= max`) unless item configuration explicitly defines otherwise. Unit conversion is not performed implicitly. Overrides must use a compatible unit; unit changes require explicit confirmation and permission.

## 7. Asset inheritance and effective checklist

### 7.1 Inherited Master Checklist

The asset class determines the designated default master. An asset inherits that master unless an authorized assignment/configuration says otherwise.

```mermaid
flowchart TD
    A[Asset Class] --> B[Designated Default Master]
    B --> C[Published Master Version]
    C --> D[Asset Checklist Profile]
    D --> E[Apply permitted asset-specific overrides]
    E --> F[Effective Checklist]
    F --> G[Checklist Execution Instance]
```

The effective checklist clearly identifies inherited values and asset-specific overrides. Supported override examples include numeric limits, target/tolerance and, where policy permits, instructions, required status, item inclusion and order. Changing whether a safety-critical item is required, critical or blocking is restricted by permissions/policy.

### 7.2 Default version resolution

- The designated master points to a logical template; the current published version may advance over time.
- For assets without an override profile, future execution instances may resolve to the latest published version.
- If an asset has a versioned override profile based on an older master version, a new master publication must not silently rebase those overrides. Show “Update available / Review rebase.” An authorized user reviews compatibility, creates a new asset profile revision and approves it before it becomes effective.
- Every execution instance freezes the resolved published version plus effective asset override snapshot at instance creation.

This preserves the baseline behavior that new published masters can apply to future work while avoiding unsafe silent changes to asset-specific engineering limits.

### 7.3 Custom asset-specific checklist

An authorized user can create a distinct custom checklist linked to one asset. It is not a new master template and does not change the class master. The builder can assemble items from one or more published masters, reorder them, arrange sections, retain source references and apply permitted local configuration overrides.

A custom asset checklist:

- Has its own identifier and version history.
- Is associated with one asset.
- Can coexist with the inherited master checklist.
- Can be selected alongside inherited and other eligible checklists for a WO or Inspection.
- Does not update automatically when its source templates change.
- Is assigned/published through permission-controlled actions.

### 7.4 Checklist selection on WO or Inspection

The record designer may allow one or several checklists. The asset class default should be visibly preselected as the standard suggestion, not silently hidden or silently discarded. The authorized user can add eligible custom checklists. The backend validates the selected checklists against asset, record type, template status and permissions.

PM Schedules can select checklist templates/profiles. When a PM WO is generated, Core resolves and pins the actual effective version(s), so changing the PM schedule later affects future WOs only.

## 8. Checklist versions and change management

| Situation | Expected behavior |
|---|---|
| Edit a draft template | Update draft version; not published use |
| Edit a published master | Create a new draft version |
| Submit a master | Freeze version for approval |
| Publish master | Existing history stays intact; future instances resolve according to default/version rules |
| Change a library item | Create a new item version; earlier references remain unchanged |
| Import an item into a custom checklist | Copy/snapshot selected config and source references |
| Source template changes later | No silent change; explicit review/import required |
| Asset override changes | Create an asset profile revision and audit the diff |
| Execution starts | Freeze exact item configuration/effective limits |
| Execution is verified/signed off | Keep responses/evidence immutable |
| A completed record needs correction | Use an auditable amendment/correction mechanism; do not overwrite signed results |

## 9. Checklist execution instance

### 9.1 Purpose and creation

A Checklist Execution Instance is the concrete checklist attached to a Work Order or Inspection. It records exactly what was required at execution time and captures answers, readings, comments, evidence, failures and sign-offs.

When a checklist is attached to a WO/Inspection, create an instance with status `NOT_STARTED` and materialize its ordered execution-item snapshots. This prevents later template edits from changing a queued job's requirements. If product delivery chooses to create instances on first start instead, the selected version and effective override snapshot must still be pinned when attached; creation timing should be finalized before migrations.

### 9.2 Execution fields

**Instance-level data**

- Instance ID and display code.
- Target type and target record ID (`WORK_ORDER` or `INSPECTION` in V1).
- Asset ID.
- Source template ID/version and effective asset profile version, where applicable.
- Status and scoring method/threshold snapshot.
- Started/submitted/verified timestamps and user IDs.
- Total items, required items complete, failed/flagged items, calculated score and result.
- Review outcome, reviewer and notes.

**Per execution item**

- Frozen prompt, type, instructions, required/critical flags, unit, effective limits, scoring weight and configured failure actions.
- Source item/template-version references for traceability.
- Display order/section.
- Response value and validation result.
- Technician comment and file/evidence IDs.
- Responded by/at; last amended by/at where draft corrections are permitted.

### 9.3 Execution lifecycle

```mermaid
stateDiagram-v2
    [*] --> NOT_STARTED
    NOT_STARTED --> IN_PROGRESS: Start
    IN_PROGRESS --> SUBMITTED: Required validation passes
    SUBMITTED --> VERIFIED: Review/sign-off accepted
    SUBMITTED --> SENT_BACK: Review requests correction
    SENT_BACK --> IN_PROGRESS: Authorized correction
    NOT_STARTED --> CANCELLED: Parent record cancelled
    IN_PROGRESS --> CANCELLED: Parent record cancelled with audit
    VERIFIED --> [*]
```

`VERIFIED` is immutable for normal users. An exceptional correction uses a separate authorized amendment record with before/after data and reason. A sent-back instance can be corrected, but previous submission/review actions remain in the audit history.

A checklist result does not independently close or cancel the parent WO. The parent Core workflow determines whether checklist submission/verification is a gate for WO transition.

## 10. Scoring and failure behavior

### 10.1 Scoring modes

- **Pass/Fail:** Result determined by scored pass/fail responses and configured critical-failure rules.
- **Numeric:** Numeric readings are evaluated against their effective item ranges/targets. Out-of-range readings mark the item failed/flagged according to policy.
- **Weighted:** Applicable item weights determine the score. A recommended formula is `100 × sum(weights for passed scored items) / sum(weights for applicable scored items)`. Items excluded from scoring must be explicit; prevent a zero denominator.
- **None:** Record answers, readings and evidence without calculating an overall score.

Where a passing threshold applies, calculate it using the execution's frozen scoring configuration. Any critical-failure override must be explicit in the template policy; do not infer it solely from a numeric score.

### 10.2 Required completion rules

- Required items must be answered before submission.
- Required photos, comments, dates, signatures and numeric values must be supplied when configured.
- Numeric readings must be valid numbers and use the configured unit.
- Out-of-range values cannot be silently coerced into passing values. The configured policy may allow submission with a failure, require a comment/photo, block submission or send to review.
- A configured critical failure can flag for review, block a configured transition, escalate or request a corrective Work Order.
- Corrective WO creation is performed through the Core WO engine and must use an idempotency key tied to the execution instance/item failure. The Checklist module must not directly insert a WO.
- A failed score does not automatically cancel a WO. Follow configured review and corrective-action workflow.

### 10.3 Failure-action examples

| Action | V1 behavior |
|---|---|
| Flag for review | Mark result/item and publish a domain event for reviewer queue/notification |
| Block execution/submission | Prevent checklist submit or a configured parent transition until policy conditions are met |
| Escalate | Publish an event with severity/context; Notification Service handles delivery |
| Create corrective WO | Request Core to create a linked corrective WO; preserve source instance/item/failure IDs |

## 11. Recommended logical data model (`core` schema)

The entities below are a logical model for design review, not executable SQL. Use UUID keys, foreign keys within Core, JSONB for typed item configuration snapshots with application-level type validation, and standard audit fields. Any references to other modules must follow the existing service ownership rules.

### 11.1 `core.checklist_templates`

Represents the stable identity of a checklist.

- `id`, `checklist_code` (unique), `name`, `description`
- `template_type`: `MASTER` or `ASSET_CUSTOM`
- `asset_class_id` required for `MASTER`; null for custom
- `asset_id` required for `ASSET_CUSTOM`; null for master
- `status`: `ACTIVE` / `ARCHIVED` (version-level publication status lives on versions)
- `created_by`, `created_at`, `updated_by`, `updated_at`

Enforce type constraints: a master must have an asset class and no target asset; a custom asset checklist must have a target asset. A logical template should not be confused with any particular version.

### 11.2 `core.checklist_template_versions`

- `id`, `template_id` FK, `version_number`, `status` (`DRAFT`, `PENDING_APPROVAL`, `PUBLISHED`, `SUPERSEDED`, `ARCHIVED`)
- `scoring_method`, `passing_score`, scoring policy JSONB
- `change_summary`, `created_by`, `created_at`, `submitted_by/at`, `approved_by/at`, `published_at`
- Unique `(template_id, version_number)`
- Published version content immutable; one current published version per logical template.

### 11.3 `core.checklist_sections`

- `id`, `template_version_id` FK, `title`, `instructions`, `sort_order`
- `created_at` (content lifecycle follows owning draft version)

### 11.4 `core.checklist_item_definitions` and `core.checklist_item_versions`

`checklist_item_definitions` is the stable reusable item identity (`id`, `item_code`, ownership/scope, status). `checklist_item_versions` contains immutable revisions:

- `id`, `item_definition_id`, `version_number`, `item_type`, `prompt`, `instructions`
- `default_config` JSONB, `is_required`, `is_critical`, `photo_required`, `comment_required`, `weight`, `failure_actions` JSONB
- `status`, `created_by`, `created_at`, `change_summary`

The item picker should be able to browse items used in published masters and items explicitly maintained in the reusable library. Organization-owned library entries belong to the current on-premises customer organization; do not use a `tenant_id` column.

### 11.5 `core.checklist_template_version_items`

- `id`, `section_id` FK, `item_definition_id` FK, `item_version_id` FK
- `sort_order`, `local_config_overrides` JSONB
- `source_template_version_id` nullable, `source_template_version_item_id` nullable
- `config_snapshot` JSONB representing selected effective template-level configuration
- `is_enabled` where template editing permits a source item to be excluded

A version item is a use of a library item in one template version. Its source IDs preserve import provenance; local changes never mutate the library item version.

### 11.6 `core.asset_class_default_checklists`

- `asset_class_id` PK or unique key to enforce one designated default
- `template_id` FK to a master template
- `effective_from`, `changed_by`, `changed_at`, `change_reason`

Validate the referenced template is a published, compatible master. History of designation changes must be retained in an audit/event history even if a current pointer is stored.

### 11.7 `core.asset_checklist_profile_versions` and `core.asset_checklist_profile_items`

Versioned effective overlay for one asset:

- Profile version: `id`, `asset_id`, `base_template_id`, `base_template_version_id`, `version_number`, `status`, approval/audit fields, `change_summary`.
- Profile item: `id`, `profile_version_id`, source template-version-item/item-version reference, `is_included`, `sort_order`, `config_overrides` JSONB, optional local item snapshot for asset-only items.

The profile represents permitted additions/removals/order changes and per-asset overrides. Rebase to a newer master creates a new profile version after explicit review. It never rewrites completed execution instances.

### 11.8 `core.checklist_execution_instances`

- `id`, generated `instance_code`
- `target_type` (`WORK_ORDER`, `INSPECTION`), `target_record_id`
- `asset_id`, `template_id`, `template_version_id`, `asset_profile_version_id` nullable
- `status`, frozen `scoring_method`/`passing_score`/scoring-policy snapshot
- `started_at/by`, `submitted_at/by`, `verified_at/by`, `review_notes`
- `score_value`, `result` (`PASS`, `FAIL`, `INCOMPLETE`, `NOT_SCORED`) where applicable
- `created_at`, `created_by`, `updated_at`, `updated_by`

V1 may use a typed parent-reference model rather than polymorphic `target_type/target_record_id` if Core has stable Work Order and Inspection tables. Whichever model is selected, enforce that one instance is attached to a valid supported record and prevent cross-record data access.

### 11.9 `core.checklist_execution_items`

A frozen row per item in an instance:

- `id`, `instance_id` FK, `source_version_item_id` nullable, `source_item_version_id` nullable
- `section_title_snapshot`, `sort_order`, `item_type`, `prompt_snapshot`, `instructions_snapshot`
- `effective_config_snapshot` JSONB, `is_required`, `is_critical`, `photo_required`, `comment_required`, `weight_snapshot`, `failure_actions_snapshot`
- `response_value` JSONB or normalized response field, `numeric_value` nullable for querying, `result` (`PASS`, `FAIL`, `FLAGGED`, `N/A`, `UNANSWERED`), `comment`
- `responded_by`, `responded_at`, `last_amended_by`, `last_amended_at`

The effective config snapshot must contain actual resolved limits/units shown to the technician, not just references to a mutable master or profile.

### 11.10 `core.checklist_execution_evidence` and `core.checklist_signoffs`

- Evidence: execution item ID, protected `file_id`, evidence type, file name/content type/size snapshot, captured/attached by and timestamp, optional caption.
- Sign-off: instance ID, sign-off type (`SUBMIT`, `VERIFY`, `AMENDMENT`), user ID, timestamp, acknowledgement text/version if configured, outcome and notes.

Use the existing PostgreSQL-backed file model; never put unrestricted binary content or public file URLs into API responses. Access to a file is checked against the linked WO/Inspection and the user's scope.

### 11.11 Audit and corrective-action link

Maintain audit events for template edit/publish/archive, default designation change, profile override/rebase, execution submit/review/verification, amendments, and failure actions. Corrective WOs store a source reference to the checklist instance/item failure in the Core WO relation model and use idempotent create requests.

## 12. ER diagram

```mermaid
erDiagram
    CHECKLIST_TEMPLATES ||--o{ CHECKLIST_TEMPLATE_VERSIONS : versions
    CHECKLIST_TEMPLATE_VERSIONS ||--|{ CHECKLIST_SECTIONS : contains
    CHECKLIST_SECTIONS ||--o{ CHECKLIST_TEMPLATE_VERSION_ITEMS : orders
    CHECKLIST_ITEM_DEFINITIONS ||--|{ CHECKLIST_ITEM_VERSIONS : revisions
    CHECKLIST_ITEM_VERSIONS ||--o{ CHECKLIST_TEMPLATE_VERSION_ITEMS : reused_in
    ASSET_CLASS_DEFAULT_CHECKLISTS }o--|| CHECKLIST_TEMPLATES : designates
    ASSET_CHECKLIST_PROFILE_VERSIONS }o--|| CHECKLIST_TEMPLATE_VERSIONS : based_on
    ASSET_CHECKLIST_PROFILE_VERSIONS ||--o{ ASSET_CHECKLIST_PROFILE_ITEMS : overrides
    CHECKLIST_TEMPLATE_VERSIONS ||--o{ CHECKLIST_EXECUTION_INSTANCES : instantiated_from
    CHECKLIST_EXECUTION_INSTANCES ||--|{ CHECKLIST_EXECUTION_ITEMS : snapshots
    CHECKLIST_EXECUTION_ITEMS ||--o{ CHECKLIST_EXECUTION_EVIDENCE : evidence
    CHECKLIST_EXECUTION_INSTANCES ||--o{ CHECKLIST_SIGNOFFS : signoffs
```

## 13. API outline

Routes are representative; use the product's standard API versioning, pagination, error envelope, request IDs and optimistic-concurrency conventions.

### Master/template library

- `GET /api/v1/checklist-templates` — search/filter by type, asset class, status and version.
- `POST /api/v1/checklist-templates` — create a master template draft.
- `GET /api/v1/checklist-templates/{templateId}` — details and current published version.
- `PATCH /api/v1/checklist-templates/{templateId}` — change logical metadata only.
- `POST /api/v1/checklist-templates/{templateId}/versions` — create next draft version from selected published version.
- `GET /api/v1/checklist-templates/{templateId}/versions`
- `GET /api/v1/checklist-templates/{templateId}/versions/{versionId}`
- `POST /api/v1/checklist-versions/{versionId}/submit-for-approval`
- `POST /api/v1/checklist-versions/{versionId}/approve`
- `POST /api/v1/checklist-versions/{versionId}/send-back`
- `POST /api/v1/checklist-versions/{versionId}/publish`
- `POST /api/v1/checklist-templates/{templateId}/archive`

### Reusable item library and builder

- `GET /api/v1/checklist-item-library` — search items and published template-item uses.
- `POST /api/v1/checklist-item-definitions` — create library item draft.
- `POST /api/v1/checklist-item-definitions/{itemId}/versions` — create a new item version.
- `POST /api/v1/checklist-versions/{versionId}/sections` — add section to draft.
- `PATCH /api/v1/checklist-sections/{sectionId}` — update draft section.
- `POST /api/v1/checklist-sections/{sectionId}/items` — add/create item use.
- `POST /api/v1/checklist-versions/{versionId}/import-items` — import selected items with source refs and snapshots.
- `PATCH /api/v1/checklist-version-items/{versionItemId}` — update local draft config/order only.
- `POST /api/v1/checklist-versions/{versionId}/validate` — validate content before approval.

### Asset effective profile

- `GET /api/v1/assets/{assetId}/checklists` — inherited master, current effective profile, custom checklists and update availability.
- `POST /api/v1/assets/{assetId}/checklist-profile-versions` — create draft override/rebase.
- `PATCH /api/v1/assets/{assetId}/checklist-profile-versions/{profileVersionId}` — modify permitted overrides.
- `POST /api/v1/assets/{assetId}/checklist-profile-versions/{profileVersionId}/validate`
- `POST /api/v1/assets/{assetId}/checklist-profile-versions/{profileVersionId}/publish`
- `POST /api/v1/assets/{assetId}/checklists/custom` — create custom asset checklist.
- `POST /api/v1/assets/{assetId}/checklists/{templateId}/set-default` — only if an explicit per-asset selection is introduced; must not replace class-level default silently.

### Execution

- `POST /api/v1/checklist-execution-instances` — create/attach instance to WO or Inspection after permission and version resolution.
- `GET /api/v1/checklist-execution-instances/{instanceId}` — effective configuration, progress, responses and evidence metadata.
- `POST /api/v1/checklist-execution-instances/{instanceId}/start`
- `PATCH /api/v1/checklist-execution-instances/{instanceId}/items/{executionItemId}/response`
- `POST /api/v1/checklist-execution-items/{executionItemId}/evidence` — link authorized file IDs.
- `POST /api/v1/checklist-execution-instances/{instanceId}/validate`
- `POST /api/v1/checklist-execution-instances/{instanceId}/submit`
- `POST /api/v1/checklist-execution-instances/{instanceId}/verify`
- `POST /api/v1/checklist-execution-instances/{instanceId}/send-back`
- `POST /api/v1/checklist-execution-instances/{instanceId}/amendments` — restricted correction request.
- `GET /api/v1/checklist-execution-instances/{instanceId}/history`

**Security note:** Never allow the client to supply effective limits, scoring result, source version snapshot or `VERIFIED` status as authoritative fields. The server derives those values and enforces allowed transitions.

## 14. Domain events and integration

Suggested versioned events:

- `checklist.template.created.v1`
- `checklist.template.version.submitted.v1`
- `checklist.template.version.published.v1`
- `checklist.template.archived.v1`
- `checklist.asset_profile.updated.v1`
- `checklist.execution.started.v1`
- `checklist.execution.submitted.v1`
- `checklist.execution.verified.v1`
- `checklist.execution.sent_back.v1`
- `checklist.execution.item_failed.v1`
- `checklist.execution.out_of_range.v1`
- `checklist.corrective_work_order.requested.v1`

Use the transactional outbox for events committed with database changes. Consumers must be idempotent. The event should include event ID/version, timestamp, correlation ID, asset ID, parent record type/ID, execution instance ID, template/version IDs, failure severity and only the minimum payload required for recipients. Avoid sending all readings/photos in notifications.

### Integration behavior

- **Assets:** resolve class default and effective asset profile.
- **PM Scheduler:** stores selection rules; at WO generation asks Core to resolve the actual checklist version/profile and create the execution instance/attachment.
- **Work Orders:** may require checklist submission/verification as a transition gate according to the workflow.
- **Inspections:** use the same execution engine and result data model.
- **Notifications:** designated reviewers/teams are notified from events and configured recipient rules.
- **Corrective WO:** create through the shared Core engine with a source link to the failed execution item.
- **Reports:** expose immutable results/score/failure/readings via authorized query APIs or read models, not cross-service direct SQL joins.

## 15. Frontend information architecture

The Checklist Library is a maintenance-management area for authorized Manager users; execution remains embedded in a Work Order or Inspection. Organization/system settings and workflow/node design stay in Admin-owned configuration.

### Primary screens

1. **Checklist Library** — tabs/filters for master templates, reusable item library and custom asset checklists; search, asset class, version/status, actions.
2. **Create/Edit Master Checklist** — metadata, asset class, scoring configuration, sections, item builder, validation and publish action.
3. **Reusable Item Library Picker** — browse by source template/section; preview item type/default config/source version; multi-select; duplicate/incompatible warnings.
4. **Asset Checklist Assignment** — inherited master, master version, effective limits, inherited vs overridden labels, update-available warning, custom checklists, rebase flow.
5. **Template Detail and Version History** — immutable published versions, diff view, change summary, approval status and archive controls.
6. **Custom Asset Checklist Builder** — target asset context, import items from multiple masters, sections/order, local overrides and save/publish.
7. **Execution UI (inside WO/Inspection)** — step/section navigation, progress, numeric/unit input, dropdown, photo capture/upload, comment, failure/critical visual state, validation and submit.
8. **Review/Sign-off UI** — failed items, out-of-range readings, required evidence, score/result, comments, verify/send-back controls.

### Execution UI behavior

- Clearly display the asset and parent Work Order/Inspection.
- Show the effective bounds and unit, including asset-specific override indicators.
- Preserve unsaved response state and surface network/validation failures.
- Use mobile-first touch targets and support photo capture from the device.
- Do not allow users to edit frozen prompt/limits during execution.
- “Save” is not the same as “Submit”; “Submit” is not the same as “Verify/Sign off.”
- After verification, display read-only state and provide history/amendment route only to authorized users.

### Suggested frontend folders

```text
web-frontend/src/features/checklists/
├── api/
├── components/
│   ├── ChecklistBuilder.tsx
│   ├── ChecklistSectionEditor.tsx
│   ├── ChecklistItemEditor.tsx
│   ├── ChecklistItemLibraryPicker.tsx
│   ├── NumericItemConfigForm.tsx
│   ├── ScoringConfigForm.tsx
│   ├── AssetOverrideDiff.tsx
│   ├── ChecklistProgress.tsx
│   ├── ChecklistExecutionItem.tsx
│   ├── EvidenceUploader.tsx
│   └── ChecklistReviewPanel.tsx
├── hooks/
├── pages/
├── schemas/             # React Hook Form + Zod schemas
├── types/
└── utils/
```

For mobile, reuse API contracts and shared validation semantics, but create technician-oriented native screens under `mobile-frontend/src/features/checklists/`. Do not attempt to share web DOM components with React Native.

## 16. Backend structure

Checklist stays inside `main-backend` Core domain:

```text
main-backend/app/
├── api/v1/routes/
│   ├── checklist_templates.py
│   ├── checklist_items.py
│   ├── asset_checklists.py
│   └── checklist_executions.py
├── domains/checklists/
│   ├── models/
│   ├── schemas/
│   ├── policies/
│   │   ├── versioning.py
│   │   ├── effective_config.py
│   │   ├── scoring.py
│   │   ├── failure_actions.py
│   │   └── transitions.py
│   ├── services/
│   │   ├── template_service.py
│   │   ├── item_library_service.py
│   │   ├── asset_profile_service.py
│   │   ├── execution_service.py
│   │   ├── validation_service.py
│   │   └── signoff_service.py
│   ├── repositories/
│   ├── events/
│   └── tests/
├── integrations/
│   ├── rabbitmq/
│   └── file_storage/
└── alembic/             # Core's single migration lineage
```

Use SQLAlchemy 2.x, Pydantic v2, Psycopg 3, Alembic, FastAPI/OpenAPI, Pytest/HTTPX. Keep scoring and effective-value resolution as pure domain functions where possible. Database constraints and service validation both protect version immutability and unique default assignments.

## 17. Permissions and security

Use the current RBAC permission catalogue and data-scope checks. Suggested permissions:

- `checklists.view`, `checklists.create_master`, `checklists.update_draft`
- `checklists.submit_for_approval`, `checklists.approve`, `checklists.publish`, `checklists.archive`
- `checklists.manage_item_library`
- `checklists.manage_asset_profiles`, `checklists.override_critical_settings`, `checklists.rebase_asset_profile`
- `checklists.execute`, `checklists.submit_execution`, `checklists.verify_execution`, `checklists.amend_execution`
- `checklists.view_history`, `checklists.create_corrective_work_order`

Permission checks are separate from module entitlements and data scope. A user with execution permission may still be limited to assigned WOs/assets/sites. Manager owns maintenance-domain checklist administration in V1, including creating/maintaining master templates, assigning them to compatible assets, and maintaining custom asset-specific checklists when permitted. Supervisor uses operational checklists and may perform limited asset-specific adjustments only with the relevant permission. Operator/Technician executes assigned checklist instances and cannot configure/publish templates by default. Admin owns organization/system configuration, workflow/node definitions, RBAC configuration and module entitlements, but not routine checklist administration by default. Critical item policies cannot be weakened by an ordinary local override.

Protect attached photos/files through authenticated file APIs; never use public long-lived URLs. Record who submitted, verified or amended every result. Avoid exposing confidential comments/measurements to users who cannot access the parent record.

## 18. Validation and invariants

### Template validation before publication

- Master has name/code, valid asset class, at least one section and at least one answerable item.
- Every item has a supported type and schema-valid type-specific config.
- Numeric items have compatible units and valid min/max/target/tolerance relationships.
- Dropdown has at least one unique option; weights are valid for weighted mode.
- Passing score is provided only/when required by chosen scoring method.
- Every required/critical/safety-related item and failure action is valid.
- Source references and copied snapshots exist and are consistent.
- Master template version is not edited after submission/publish.
- Only one designated default master exists per asset class.
- Asset custom checklist belongs to exactly one valid asset and does not replace the master.

### Asset override validation

- Override profile is based on a published compatible master version.
- Unit changes are either compatible or require explicit migration/conversion confirmation.
- Required/critical/blocking safety requirements cannot be weakened without elevated permission and configured policy.
- Rebase against a newer master requires a diff and deliberate approval.

### Execution validation

- Instance references a supported parent record and asset.
- Parent record is accessible and in a state where execution is allowed.
- Required items, responses and evidence are complete before submit.
- Server validates numeric ranges and computes result/score; the client cannot spoof pass/fail.
- Only allowed status transitions are accepted.
- Verified instances cannot be updated by ordinary endpoints.
- Evidence file IDs must exist and be accessible to the same authorized record scope.
- Corrective WO creation is idempotent and linked to the failed item.

## 19. Acceptance criteria

1. An authorized user can create a master checklist associated with an asset class.
2. A master can have ordered sections, supported item types and validated type-specific settings.
3. Master publication requires approval and preserves historical versions.
4. Only one designated default master is active per asset class.
5. The item picker can reuse items from multiple master templates while preserving source item/template version references.
6. Modifying an imported item in a destination draft does not mutate its source item or master.
7. A custom asset checklist can combine items from multiple masters and coexist with the inherited master.
8. Numeric item defaults (for example 0–7.5 mm/s) can be overridden for one asset without changing the master value.
9. The user can see which values are inherited and which are overridden.
10. When a master changes, uncustomized future assignments can use the new version; a customized profile shows an update/rebase review rather than silently changing.
11. Attaching a checklist to a WO/Inspection creates a frozen execution snapshot of the effective version and item configuration.
12. The execution UI validates required answers, unit/range, comments, photos and signatures as configured.
13. Weighted scoring is deterministic and matches the frozen scoring policy; None mode does not invent a score.
14. Configured failure actions create review/escalation events or an idempotently linked corrective WO through Core.
15. Submission and verification follow the configured parent/workflow gate; verification makes execution records immutable.
16. Evidence access is protected by parent record permissions; file bytes are served through the existing protected file API.
17. All edits, publication, overrides, rebase, submit, verify and amendments have audit records.
18. PM, reactive WOs and Inspections reuse the same execution subsystem rather than implementing different checklist tables/logic.

## 20. Test plan

- Unit: item-type validation, inclusive numeric range evaluation, unit mismatch rejection, weighted score calculation, critical-failure handling, effective value resolution and override policy.
- Versioning: master publish immutability, item-version revisions, source-import snapshots, single default per asset class, rebase diff behavior.
- Execution: required-item gates, photo/comment/signature requirements, out-of-range submission policies, submit/send-back/verify transitions and post-verification immutability.
- Security: permissions, scope enforcement, cross-asset ID tampering, unauthorized file access, forged result/score and unauthorized corrective-WO requests.
- Integration: WO/Inspection attachment, PM generation with pinned checklist, notification event publication, corrective WO idempotency.
- UI E2E: create master → publish → assign to asset → override numeric max → attach to WO → enter out-of-range reading/photo/comment → submit → review/send-back or verify → inspect immutable history.
- Mobile: camera attachment, poor connectivity handling, response draft preservation and conflict behavior.

## 21. Implementation sequence

1. Finalize checklist permission names, approval workflow integration and supported item-type JSON schemas.
2. Implement master/version/item-library tables and draft builder APIs.
3. Add master validation, approval/publish workflow and default master per asset class.
4. Implement asset profile overrides/custom asset checklist builder and rebase/diff UX.
5. Implement frozen execution instances and execution-item snapshots.
6. Add response types, evidence, scoring, submit/review/sign-off and immutable history.
7. Add failure event policy and corrective WO integration.
8. Integrate PM Scheduler, Work Orders and Inspections; build web/mobile execution UI.
9. Add audit, notifications, reports, integration tests and on-prem backup/restore validation.

## 22. Decisions to confirm before migrations

1. **Checklist instance creation timing:** Create at WO/Inspection attachment (recommended, pins requirements early) or on first execution? The selected version/effective snapshot must be pinned at attachment either way.
2. **Default master replacement:** Who may designate the new class default and what approval/audit is required?
3. **Asset override policy:** Which properties can Supervisors override, and which require Manager or critical-setting permission? Baseline recommends restricting critical/required/failure-action changes. Admin retains organization/system configuration authority, not routine checklist administration.
4. **Custom asset checklist publication:** Does it always require review, or only when it includes critical/safety items? Recommendation: use configurable approval policy with mandatory approval when risk/safety policy requires it.
5. **Signature meaning:** Typed acknowledgement, authenticated user/time, touch signature image, or some combination? Define whether legal/regulated e-signature requirements apply.
6. **Conditional item visibility:** Include simple show/hide conditions in V1 or defer? Recommendation: defer complex branching; complete the base item types first.
7. **Photo/file limits:** Max files per item, max file size, accepted content types and retention policy need on-prem deployment defaults.
8. **Failed checklist gating:** Which result blocks checklist submission versus Work Order completion/closure? Configure through Core workflow and approval policy, not universal hard-coded behavior.
9. **Inspection entity model:** Confirm whether Inspections live in Core schema or a later separate service so execution parent foreign keys can be chosen accurately.
10. **Source item update experience:** Whether V1 includes a detailed diff/import tool or only a controlled manual copy into the next draft version.

---

**Baseline rule:** Master templates standardize; reusable items reduce duplication; asset profiles provide controlled local variation; execution instances freeze what was required and preserve what happened. No later template, library, PM schedule or asset override edit may rewrite a completed checklist history.

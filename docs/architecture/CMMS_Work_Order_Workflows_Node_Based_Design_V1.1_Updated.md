# Generic CMMS — Work Order Workflows and Node-Based Design

> **V1.1 role update:** Built-in roles are Admin → Manager → Supervisor → Operator/Technician. Admin owns organization/system configuration; Manager owns day-to-day operations. Permissions do not inherit automatically. V1 uses local email/password only; Google signup/OAuth is out of scope.

## 1. Architecture recommendation

The CMMS should use **one shared Work Order execution engine, multiple ways to initiate a Work Order, and configurable workflow routing**.

This design supports:

- Releasing Core + PM first, then adding CBM and PdM later.
- Manual and automated Work Order creation.
- Organization-specific approval, assignment, execution, and verification routes.
- Custom roles without changing the Core Work Order implementation.

The workflow is configurable; the Core Work Order execution engine remains stable.

### Role responsibility boundary (V1.1)

- **Admin:** organization/system configuration, workflow definitions and nodes, role/permission configuration, security policy, and module entitlements. Admin does not handle routine operational WO creation by default.
- **Manager:** day-to-day maintenance operations and operational records; can create/plan/monitor WOs and PM schedules within permissions. Cannot edit/publish workflow definitions or modify role/permission grants.
- **Supervisor:** team assignment, request triage, execution coordination and verification where authorized.
- **Operator/Technician:** raises requests and performs assigned execution work.

Role hierarchy does not automatically inherit permissions. Workflow nodes route to eligible active users; backend permission and resource-scope checks apply at every action.

## 2. What is a node-based workflow?

A node-based workflow visually represents a process as nodes connected by transitions. Each node represents a task, decision, action, or start/end point; each connection defines where the process goes next.

A strict tree does not naturally represent merging paths or loops. Since maintenance workflows commonly need rejection, retry, and rework paths, the recommended terminology is **Node-Based Workflow Designer**, backed by a directed workflow graph.

```mermaid
flowchart TD
    A([Work Order Created]) --> B[Manager Review]
    B --> C{Approved?}
    C -- Yes --> D[Supervisor Assignment]
    C -- No --> E[Return for Correction]
    E --> B
    D --> F[Operator Execution]
    F --> G[Supervisor Verification]
    G --> H([Close Work Order])
```

## 3. Overall Work Order lifecycle

All initiation paths eventually converge on the same Core Work Order execution lifecycle.

```mermaid
flowchart TD
    A([Work Source]) --> B[Create Work Order]
    B --> C[Resolve Workflow Definition and Version]
    C --> D{Approval Required?}
    D -- Yes --> E[Approval Node]
    E --> F{Approved?}
    F -- No --> G[Return for Changes or Cancel]
    G --> E
    F -- Yes --> H[Assignment Node]
    D -- No --> H
    H --> I[Assign Team and/or Operator]
    I --> J[Work Order Assigned]
    J --> K[Start Work]
    K --> L[Execute Procedure and Checklist]
    L --> M{Work Completed?}
    M -- No --> K
    M -- Yes --> N[Submit Completion]
    N --> O{Verification Required?}
    O -- Yes --> P[Supervisor Verification]
    P --> Q{Verified?}
    Q -- No --> K
    Q -- Yes --> R[Close Work Order]
    O -- No --> R
    R --> S([Work Order Closed])
```

The workflow decides who acts, which step comes next, and which conditions control routing. Core remains responsible for Work Order lifecycle operations, permissions, data validation, execution records, and closure rules.

## 4. Work Order workflows before generation

### 4.1 Manual Work Order created directly

A Manager or permission-authorized Supervisor creates a Work Order directly in the CMMS. Admin configures and publishes workflow definitions, but does not create routine operational Work Orders by default.

```mermaid
flowchart TD
    A[Manager / Authorized Supervisor] --> B[Select Create Work Order]
    B --> C[Enter Asset, Type, Priority and Description]
    C --> D[Choose Procedure, Checklist and Safety Requirements]
    D --> E[Set Assignment and Schedule Defaults]
    E --> F[Validate Required Fields and Permissions]
    F --> G{Valid?}
    G -- No --> H[Show Validation Errors]
    H --> C
    G -- Yes --> I[Create Work Order]
    I --> J[Record Manual Origin]
    J --> K[Start Selected Workflow]
```

Before submission, the user may save a draft if drafts are supported. After successful creation, the Work Order receives its identifier, origin information, required snapshots, and a workflow instance.

The creator does not have to be the assigned operator.

### 4.2 Work Request converted into a Work Order

A Work Request may not initially contain enough information to create a complete maintenance job.

```mermaid
flowchart TD
    A[Operator / Technician Raises Work Request] --> B[Request Saved]
    B --> C[Supervisor Opens Request]
    C --> D[Review Description, Asset and Impact]
    D --> E{Accept Request?}
    E -- No --> F[Reject or Request More Information]
    F --> C
    E -- Yes --> G[Confirm Asset, Priority and Work Type]
    G --> H[Set Procedure, Checklist and Assignment Defaults]
    H --> I[Convert to Work Order]
    I --> J[Link Request to Work Order]
    J --> K[Start Selected Workflow]
```

The Work Request remains as the traceable source record and is not overwritten or deleted when the Work Order is created.

### 4.3 Other manual initiation points

The same Work Order creation API may be invoked from an Asset detail page, a failed inspection, a breakdown record, or another authorized screen. These are different entry points, not separate Work Order engines.

## 5. Automated Work Order generation workflows

### 5.1 Preventive Maintenance (PM)

```mermaid
flowchart TD
    A[PM Schedule] --> B[Evaluate Calendar, Runtime or Cycle Trigger]
    B --> C{Occurrence Due?}
    C -- No --> D[Wait for Next Evaluation]
    D --> B
    C -- Yes --> E[Create PM Occurrence]
    E --> F[Check Duplicate Generation]
    F --> G{Work Order Already Exists?}
    G -- Yes --> H[Reuse Existing Occurrence Link]
    G -- No --> I[Build Work Order from PM Policy]
    I --> J[Snapshot Procedure, Checklist and Defaults]
    J --> K[Create Work Order via Core]
    K --> L[Link PM Occurrence to Work Order]
    L --> M[Start Selected Workflow]
```

PM owns schedule evaluation and due occurrences. Core creates the Work Order. Retried or restarted scheduler jobs must not create duplicate Work Orders for the same PM occurrence.

### 5.2 Condition-Based Maintenance (CBM)

```mermaid
flowchart TD
    A[Sensor Reading] --> B[Store Reading]
    B --> C[Evaluate CBM Rule]
    C --> D{Threshold and Rule Conditions Met?}
    D -- No --> E[Continue Monitoring]
    D -- Yes --> F[Apply Debounce, Hysteresis and Deduplication]
    F --> G[Create or Update Condition Alarm]
    G --> H{Generation Policy}
    H -- Review First --> I[Supervisor Reviews Alarm]
    I --> J{Create Work Order?}
    J -- No --> K[Track Alarm Without Work Order]
    J -- Yes --> L[Request Core Work Order Creation]
    H -- Auto Create --> L
    L --> M[Link Alarm to Work Order]
    M --> N[Start Selected Workflow]
```

CBM should not generate a new Work Order every time a threshold remains breached. Policy must define whether an existing alarm or open Work Order already covers the condition.

### 5.3 Predictive Maintenance (PdM)

```mermaid
flowchart TD
    A[Asset Data and Maintenance History] --> B[PdM Inference]
    B --> C[Create Prediction]
    C --> D[Evaluate Confidence, Risk or RUL]
    D --> E{Policy Threshold Met?}
    E -- No --> F[Store Prediction and Continue Monitoring]
    E -- Yes --> G{Auto-Create or Review First?}
    G -- Review First --> H[Manager / Supervisor Review]
    H --> I{Approved for Work?}
    I -- No --> J[Record Decision and Feedback]
    I -- Yes --> K[Request Core Work Order Creation]
    G -- Auto-Create --> K
    K --> L[Link Prediction to Work Order]
    L --> M[Start Selected Workflow]
```

Support automatic creation and review-first policies only with clearly defined triggers and thresholds. A prediction should not automatically create a Work Order unless the configured policy permits it.

### 5.4 Failed inspection or breakdown

A failed inspection can create a Work Request or directly initiate a Work Order, depending on inspection policy. Emergency breakdowns can create a high-priority Work Order immediately, with appropriate notifications and safety controls.

These paths differ before creation; after creation, they converge on the shared workflow and execution engine.

## 6. Organization-editable, node-based workflows

Only an authorized Admin configures and publishes the allowed steps, nodes, and routing rules through the Workflow Designer in Organization Settings. Manager and Supervisor users operate Work Orders through the published workflow; they cannot edit or publish workflow definitions. The customer configures supported workflow options, not Core Work Order implementation code.

### 6.1 Default workflow example

```mermaid
flowchart TD
    A([WO Created]) --> B[Supervisor Reviews]
    B --> C[Assign Operator]
    C --> D[Operator Executes]
    D --> E[Supervisor Verifies]
    E --> F([Close])
```

### 6.2 Workflow using the built-in Manager role

```mermaid
flowchart TD
    A([WO Created]) --> B[Manager Approval]
    B --> C{Approved?}
    C -- No --> D[Return for Correction]
    D --> B
    C -- Yes --> E[Supervisor Plans and Assigns]
    E --> F[Operator Executes]
    F --> G[Supervisor Verifies]
    G --> H{Verified?}
    H -- No --> F
    H -- Yes --> I([Close])
```

Both workflows use the same Core operations. The second customer adds an approval step rather than creating a different Work Order engine.

### 6.3 Supported node types

| Node type | Purpose | Example |
|---|---|---|
| Start | Begin processing a generated Work Order | Manual, PM, CBM, PdM source |
| Approval | Require a decision before proceeding | Manager approves critical maintenance |
| Assignment | Assign a team, role, or user | Supervisor assigns a technician |
| Condition / Gateway | Route based on configured conditions | Critical priority requires approval |
| Execution | Invoke the Core execution stage | Execute procedure and checklist |
| Verification | Review submitted work and evidence | Supervisor verifies work |
| Notification | Request a notification action | Alert manager about overdue approval |
| End | Finish a route | Work Order closed or process cancelled |

For V1, support sequential routing, conditional branching, and rework loops. Defer complex parallel approvals until there is a confirmed business requirement.

### 6.4 What organizations may configure

- Which eligible roles or teams receive each approval or task; Admin configures and publishes this routing.
- Which Work Order types or sources use each workflow.
- Whether approval is required for certain priorities, asset criticalities, or maintenance risks.
- Due times, escalation rules, and notification settings.
- What happens when a task is rejected, returned, or overdue.
- Which supported steps are mandatory before closure.

The designer should use a controlled set of backend-supported actions. Customers must not upload arbitrary Python code or SQL to define workflow behavior.

## 7. Keep lifecycle status separate from workflow stage

Do not allow workflow nodes to invent arbitrary Work Order status values.

### Work Order lifecycle status — controlled by Core

A stable set may include:

- `DRAFT`
- `OPEN`
- `ASSIGNED`
- `IN_PROGRESS`
- `ON_HOLD`
- `COMPLETED`
- `VERIFIED`
- `CLOSED`
- `CANCELLED`

### Workflow stage — configurable

Examples include:

- `Manager Approval`
- `Supervisor Assignment`
- `Technician Execution`
- `Supervisor Verification`

A Work Order can be in lifecycle status `OPEN` while its workflow stage is `Manager Approval`. The stage describes the pending action; the status remains stable for dashboards, reports, and integrations.

The workflow engine must invoke defined Core operations such as:

- `approve_work_order`
- `assign_work_order`
- `start_work_order`
- `submit_completion`
- `verify_work_order`
- `close_work_order`

Core validates lifecycle transitions, permissions, required data, checklist/procedure execution, inventory consistency, and mandatory closure conditions. A workflow node cannot arbitrarily update the status field.

## 8. Workflow resolution logic

Every new Work Order must select the applicable workflow using deterministic rules.

```mermaid
flowchart TD
    A[Work Order Creation Request] --> B[Identify Source and Work Type]
    B --> C[Read Organization Workflow Configuration]
    C --> D{Matching Specific Workflow?}
    D -- Yes --> E[Select Applicable Published Version]
    D -- No --> F[Use Active Default Workflow]
    F --> G[Validate Workflow Definition]
    E --> G
    G --> H[Create Workflow Instance]
    H --> I[Pin Workflow Version to Work Order]
    I --> J[Execute Start Node]
```

A possible precedence order is:

1. Specific emergency or breakdown workflow.
2. Source-specific workflow, such as PM or CBM.
3. General maintenance workflow.

Reject ambiguous equally specific workflow matches during publication rather than selecting unpredictably at runtime.

Pin the workflow version to each running Work Order. A newly published version applies to newly started Work Orders. Existing instances must not change silently; migrating an in-progress Work Order requires an explicit, audited operation.

## 9. Recommended database structure

| Table | Purpose |
|---|---|
| `workflow_definitions` | Identifies a named workflow and its applicability |
| `workflow_versions` | Stores each published workflow version |
| `workflow_nodes` | Stores node types, configuration, and visual positions |
| `workflow_transitions` | Stores connections, conditions, and target nodes |
| `workflow_instances` | Tracks a workflow running for a Work Order |
| `workflow_tasks` | Tracks pending approvals, assignments, reviews, and other human actions |
| `workflow_task_actions` | Records approvals, rejections, reassignments, and other decisions |
| `work_orders` | Authoritative maintenance record, owned by Core |

### Relationships

```mermaid
erDiagram
    WORKFLOW_DEFINITIONS ||--o{ WORKFLOW_VERSIONS : has
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_NODES : defines
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_TRANSITIONS : connects
    WORKFLOW_VERSIONS ||--o{ WORKFLOW_INSTANCES : starts
    WORKFLOW_INSTANCES ||--o{ WORKFLOW_TASKS : creates
    WORKFLOW_NODES ||--o{ WORKFLOW_TASKS : activates
    WORKFLOW_TASKS ||--o{ WORKFLOW_TASK_ACTIONS : records
    WORK_ORDERS ||--o{ WORKFLOW_INSTANCES : follows
    USERS ||--o{ WORKFLOW_TASK_ACTIONS : performs
```

A node configuration may hold required role, assignment strategy, allowed decisions, due time, notification action, and transition conditions.

Example configuration for an approval node:

```json
{
  "node_type": "APPROVAL",
  "assignee": {
    "type": "ROLE",
    "role_code": "MANAGER"
  },
  "allowed_actions": [
    "APPROVE",
    "REJECT",
    "REQUEST_CHANGES"
  ],
  "due_after_hours": 8
}
```

This is illustrative, not a finalized API schema. `MANAGER` is a built-in role, not a custom role. It must resolve to valid active users with the required permissions and scope. If no eligible manager exists, the workflow should pause with a configuration error or use an explicitly configured fallback. It must not silently skip the approval.

## 10. Custom roles and organizational hierarchy

The built-in responsibility hierarchy is:

```text
Admin (organization/system configuration)
  └── Manager (operational management)
        └── Supervisor (team coordination/review)
              └── Operator/Technician (execution)
```

This represents responsibility, not automatic permission inheritance. Admin manages organization settings and workflow/node configuration; Manager owns day-to-day operational maintenance; Supervisor coordinates/reviews; Operator/Technician executes assigned work. A workflow does not have to pass through every role.

For example, the workflow could be configured as:

| Node | Responsible role | Action |
|---|---|---|
| WO Review | Manager | Approve or return |
| Planning and Assignment | Supervisor | Plan work and assign operator |
| Execution | Operator | Execute procedure and record readings |
| Verification | Supervisor | Verify the work |
| Closure | Core engine / authorized actor | Close when required conditions pass |

The organization may omit Manager approval from routine PM work while keeping it for critical corrective maintenance. Only Admin can change and publish workflow policy; Manager participates in operational approval when the published workflow routes work to that role.

Custom roles should have stable identifiers, and workflow nodes should reference role IDs/codes rather than mutable display names. Renaming a role should not break workflow definitions.

## 11. What is configurable and what must remain controlled?

| Organization can configure | Core must control |
|---|---|
| Approval and assignment sequence | Valid Work Order state transitions |
| Approver role or team | Backend authorization |
| Conditions for workflow branching | Required data validation |
| Notification and escalation policies | Audit history and actor identity |
| Supported rework and rejection routes | Checklist/procedure execution integrity |
| Whether a supported review step is required | Inventory transaction correctness |
| Workflow-specific due times | Mandatory closure prerequisites |

Validate every workflow before publication. Reject definitions with missing nodes, unreachable mandatory stages, invalid role references, missing transition targets, loops without supported exit paths, or routes that cannot reach an allowed end state.

Published workflow versions should be immutable. Editing means creating and publishing a new version.

## 12. Recommended implementation journey

1. **Phase 1 — Fixed Core lifecycle:** Implement Work Order statuses, validation, assignments, execution, verification, closure, and audit history without a visual workflow builder.
2. **Phase 2 — Default workflow definitions:** Represent standard, emergency, PM, and CBM/PdM-related paths as versioned configuration consumed by the same Core operations.
3. **Phase 3 — Node-based routing:** Add approval, assignment, decision, notification, execution, verification, and end nodes; support sequential paths, branches, and rework loops.
4. **Phase 4 — Organization Workflow Designer:** Allow authorized Admins to configure, validate, preview, and publish workflows, and view the active configuration.
5. **Phase 5 — Production hardening:** Test duplicate trigger handling, missing assignees, rejected approvals, interrupted tasks, version changes, unauthorized transitions, and recovery from service restarts.

## 13. Architecture decision to record

> The CMMS will use a single Core Work Order execution engine with multiple manual and automated initiation paths. A versioned, node-based workflow layer will control approval, assignment, review, escalation, and routing. Organizations can configure those paths using their roles and teams, while Core retains ownership of the authoritative Work Order lifecycle, permissions, maintenance execution rules, and closure validations.

**Decision:** The workflow is editable; the Work Order execution engine is not.

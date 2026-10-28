# Generic CMMS — Roles & Permissions Architecture (V1.1)

**Status:** V1.1 role-aligned design baseline
**Backend owner:** `main-backend` → `core` schema  
**Authorization model:** Role-Based Access Control (RBAC) + resource/data-scope checks  
**Built-in roles:** Admin, Manager, Supervisor, Operator/Technician
**Custom roles:** Organization-defined roles such as Maintenance Planner, Inspector, or Reliability Engineer

---

## 1. Final Design Decisions

The CMMS will use **RBAC with resource-level scope checks**, a centrally managed permission catalogue, and organization-defined custom roles.

| Design area | Recommended decision |
|---|---|
| Authorization model | RBAC + resource/data-scope checks |
| Built-in roles | Admin, Manager, Supervisor, Operator/Technician |
| Custom roles | Allowed; e.g. Maintenance Planner, Inspector, Reliability Engineer |
| Permission catalogue | Defined and maintained by the product |
| Permission assignment | Admin assigns catalogue permissions to custom roles, subject to their authority |
| User-role assignment | Many-to-many relationship |
| Role inheritance | No automatic permission inheritance in V1; hierarchy communicates responsibility only |
| Custom role grants | Explicitly granted; no implicit inheritance |
| Data scope | Organization, assigned work, team, department, or site as supported |
| Frontend authorization | Dynamic navigation, routes, buttons, and permission-aware UI |
| Backend authorization | Mandatory authoritative check on every protected operation |
| Permission changes | Audited and reflected in access checks promptly |
| Built-in roles | System-managed; protected from deletion and ordinary editing |
| Custom roles | Organization-specific; editable/deactivatable subject to usage safeguards |

### Built-in role responsibility boundary (V1.1)

| Built-in role | V1 responsibility | Explicit boundary |
|---|---|---|
| **Admin** | Organization/system configuration: organization settings, Workflow Designer and node configuration/publication, module entitlements, security/access configuration, and role/permission definitions. Performs initial setup and provisions the first Manager. | Does not receive routine operational permissions for creating/assigning/executing Work Orders, managing PM operations, stock movement, or other day-to-day maintenance records by default. |
| **Manager** | Day-to-day operational management across enabled modules, including operational users/teams, assets, Work Orders, PM schedules, maintenance checklist content, and inventory master data, subject to explicit permissions and scope. May provision permitted lower-level users. | Cannot change organization-wide settings, workflow definitions/nodes, role-permission grants, security policies, or module entitlements. Cannot assign Admin or Manager to another user. |
| **Supervisor** | Team-level planning and coordination, request triage, assignment, execution review/verification, and approvals where granted. | Cannot change organization/system configuration or role/permission definitions. |
| **Operator/Technician** | Submit Work Requests and execute assigned work, procedures, checklists, and evidence capture. | No organization configuration, role management, or workflow-design rights by default. |

The first Admin is created through the existing one-time setup flow. Admin then provisions the first Manager. Manager may provision Supervisor and Operator/Technician accounts and only other specifically allowed operational roles. The role name itself never grants access; every action remains permission- and scope-checked.

**Important distinction:** The built-in responsibility hierarchy is **Admin → Manager → Supervisor → Operator/Technician**, but it does not automatically inherit permissions. Each role receives an explicit, product-reviewed permission bundle. The Work Order workflow separately defines which eligible role/person acts at each workflow step.

---

## 2. Database Design

Keep the product permission catalogue separate from role-permission assignments.

```mermaid
erDiagram
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : granted_through
    ROLES ||--o{ ROLE_PERMISSIONS : contains
    USERS ||--o{ USER_ROLES : assigned
    ROLES ||--o{ USER_ROLES : assigned_to
    USERS ||--o{ TEAM_MEMBERSHIPS : belongs_to
    TEAMS ||--o{ TEAM_MEMBERSHIPS : includes
    USERS ||--o{ USER_SITE_MEMBERSHIPS : scoped_to
    SITES ||--o{ USER_SITE_MEMBERSHIPS : includes

    USERS {
        uuid id PK
        string user_code UK
        string full_name
        string status
    }

    ROLES {
        uuid id PK
        uuid organization_id FK
        string code
        string name
        string role_type
        boolean is_active
    }

    PERMISSIONS {
        uuid id PK
        string code UK
        string module_code
        string resource_code
        string action_code
        boolean assignable_to_custom_roles
    }

    USER_ROLES {
        uuid user_id PK,FK
        uuid role_id PK,FK
        uuid assigned_by_user_id FK
    }

    ROLE_PERMISSIONS {
        uuid role_id PK,FK
        uuid permission_id PK,FK
        string scope_type PK
    }

    TEAM_MEMBERSHIPS {
        uuid user_id PK,FK
        uuid team_id PK,FK
    }

    USER_SITE_MEMBERSHIPS {
        uuid user_id PK,FK
        uuid site_id PK,FK
    }

    SITES {
        uuid id PK
        string name
    }
```

> The `SITES` and site-membership tables are illustrative. Use the finalized CMMS location hierarchy and scope-assignment model when implementing the ERD.

### Table responsibilities

| Table | Responsibility |
|---|---|
| `core.permissions` | Canonical catalogue of actions recognized by the product |
| `core.roles` | Built-in and organization-specific role definitions |
| `core.role_permissions` | Permissions and allowed data scopes granted to roles |
| `core.user_roles` | User-to-role assignments |
| `core.team_memberships` | User-to-team memberships used for operational scope |
| `core.user_site_memberships` | Optional explicit site-access assignments, if needed |
| `core.audit_logs` | Role creation, permission changes, role assignments, and other sensitive actions |

### Role records

Use a role type such as `SYSTEM` or `CUSTOM`.

Built-in role codes:

- `ADMIN`
- `MANAGER`
- `SUPERVISOR`
- `OPERATOR_TECHNICIAN`

Seed these roles during installation. Protect their stable codes and prevent ordinary users from deleting them.

Custom role examples:

- `MAINTENANCE_PLANNER`
- `INSPECTOR`
- `RELIABILITY_ENGINEER`

Custom roles are associated with the organization. In the V1 single-customer on-premises deployment, built-in roles can be system-scoped while custom roles are organization-scoped.

Protect built-in role permission mappings from ordinary editing. Provide a **Duplicate Role** function so an Admin can create a custom role based on Supervisor and then independently adjust its grants. Product upgrades can maintain the standard role definitions without overwriting customer-created roles.

### Permission catalogue

The permission catalogue is product-managed—not freely created by the organization. Define and seed it through version-controlled migrations or seed data.

Example permissions:

| Permission code | Meaning |
|---|---|
| `assets.read` | View assets |
| `assets.create` | Create assets |
| `assets.update` | Modify assets |
| `work_orders.read` | View Work Orders |
| `work_orders.create` | Create Work Orders |
| `work_orders.assign` | Assign Work Orders |
| `work_orders.approve` | Approve Work Orders |
| `work_orders.start` | Start work |
| `work_orders.complete` | Submit work completion |
| `work_orders.verify` | Verify completed work |
| `work_orders.close` | Close a Work Order |
| `inventory.issue` | Issue inventory to a job |
| `pm.schedules.manage` | Manage PM schedules |
| `cbm.rules.manage` | Manage condition-monitoring rules |
| `users.invite` | Invite users |
| `users.assign_roles` | Assign roles to users |
| `roles.manage` | Manage custom roles and permission grants |

The permission catalogue must distinguish organization/system configuration permissions (for example, `organization.settings.manage`, `workflows.definitions.manage`, `rbac.roles.manage`, `security.policies.manage`, and `module_entitlements.manage`) from operational module permissions (for example, `work_orders.create`, `pm.schedules.manage`, `checklists.templates.manage`, and `inventory.parts.manage`). Default built-in grants must follow the responsibility boundary in Section 1: Admin receives organization/system configuration; Manager receives operational management; Supervisor receives scoped coordination/review; Operator/Technician receives execution/request permissions. Do not grant Admin operational permissions or Manager organization/system configuration permissions by default. A role's position in the hierarchy does not imply grants. The final catalogue should be checked against actual CMMS operations. Include metadata for module, resource, action, and whether a permission can be granted to custom roles. New permissions added during an upgrade must **not** be automatically granted to existing custom roles.

---

## 3. How Role Permissions Work

Suppose an Admin creates the custom role `Maintenance Planner` and grants permissions such as:

```text
Maintenance Planner
├── Assets
│   ├── assets.read
│   └── assets.update
├── Work Orders
│   ├── work_orders.read
│   ├── work_orders.create
│   ├── work_orders.approve
│   ├── work_orders.assign
│   └── work_orders.verify
├── Preventive Maintenance
│   ├── pm.schedules.read
│   └── pm.schedules.manage
└── Reports
    └── reports.read
```

These names are illustrative; finalize the catalogue against the Work Order and PM requirements.

When the Admin saves the role, the system stores:

- One record in `core.roles`.
- One record in `core.role_permissions` for each granted permission/scope combination.
- An audit record identifying who created the role and what changed.

When a user is assigned the role, a row is added to `core.user_roles`.

Use an **additive grant model** in V1: the effective permission set is the union of grants from all assigned roles. Do not introduce undocumented deny-overrides behavior. The backend must still enforce resource scope and business rules, regardless of which permissions are granted.

Because multiple roles can broaden access, the UI should show the effective permissions before saving another role assignment.

---

## 4. Data Scope Is Separate from Action Permission

`work_orders.read` says a user may read Work Orders; it does not by itself define which Work Orders they can read.

| Scope | Example |
|---|---|
| `ORGANIZATION` | View all Work Orders in the organization |
| `ASSIGNED` | View Work Orders assigned to the current user |
| `TEAM` | View Work Orders assigned to an authorized team |
| `DEPARTMENT` | Access Work Orders within the permitted department |
| `SITE` | Access Work Orders at assigned sites |

Only allow scope types applicable to the permission. For example, `work_orders.assign` may support different scopes from `organization.settings.manage`.

The backend must resolve team, department, site, and assignment relationships against actual records. A frontend filter is not a substitute for authorization.

For V1, use a controlled set of supported scopes combined with RBAC; a complex custom policy language is not required.

---

## 5. Complete Role-Creation Flow

```mermaid
flowchart TD
    A[Admin Logs In] --> B[Settings]
    B --> C[Roles and Permissions]
    C --> D[Create Custom Role]
    D --> E[Enter Role Name and Description]
    E --> F[Select Permissions by Module]
    F --> G[Configure Supported Data Scopes]
    G --> H[Preview Effective Permissions]
    H --> I[Backend Validates the Role]
    I --> J{Valid?}
    J -- No --> K[Show Validation Errors]
    K --> F
    J -- Yes --> L[Save Role and Permission Grants]
    L --> M[Record Audit Event]
    M --> N[Invalidate Authorization Cache]
    N --> O[Role Available for User Assignment]
```

Role creation and permission grants must be saved transactionally. Validate that the Admin may manage roles and that requested permissions are assignable to custom roles.

Avoid granting sensitive administrative capabilities—such as changing role permissions, assigning Admin, or changing security policy—to custom roles that could then grant those same capabilities to others. A controlled set of non-delegable permissions helps prevent privilege escalation.

---

## 6. Role-Assignment Flow

```mermaid
flowchart TD
    A[Manager Opens User Management] --> B[Create or Edit Operational User]
    B --> C[Select Role or Roles]
    C --> D[Assign Teams, Department and Site Scope]
    D --> E[Backend Checks Role Assignability]
    E --> F{Authorized?}
    F -- No --> G[Reject Assignment]
    F -- Yes --> H[Save User Role Assignments]
    H --> I[Record Audit Event]
    I --> J[Refresh Effective Authorization]
    J --> K[User Receives Permitted Access]
```

Required safeguards:

- A Manager may assign only Supervisor, Operator/Technician, and specifically permitted non-configuration custom roles. A Manager cannot assign Admin or Manager.
- Only Admin can manage role definitions, permission grants, organization-wide configuration, and workflow definitions/nodes.
- Admin provisions the first Manager; the implementation must preserve a secure bootstrap handoff.
- The system must prevent removal/deactivation of the last active account capable of managing organization configuration/access control.
- A custom role cannot gain privileges because its display name says `Admin` or `Manager`.
- Role and user deactivation must take effect promptly; authorization caching must be invalidated or versioned.

---

## 7. Backend Implementation — FastAPI

Create a dedicated access-control module inside `main-backend`, keeping authorization policy checks centralized.

```text
main-backend/
└── app/
    ├── core/
    │   └── security.py
    ├── modules/
    │   ├── identity/
    │   ├── users/
    │   └── access_control/
    │       ├── models.py
    │       ├── schemas.py
    │       ├── repository.py
    │       ├── service.py
    │       ├── router.py
    │       ├── dependencies.py
    │       ├── policy_engine.py
    │       └── exceptions.py
    └── api/
        └── router.py
```

Responsibilities:

- `models.py`: SQLAlchemy models for roles, permissions, and assignments.
- `schemas.py`: Pydantic request and response schemas.
- `repository.py`: Database queries for role definitions and grants.
- `service.py`: Role creation, permission updates, and assignment operations.
- `dependencies.py`: Reusable FastAPI authorization dependencies.
- `policy_engine.py`: Effective permission calculation and data-scope evaluation.
- `router.py`: HTTP endpoints for role and permission management.

Illustrative FastAPI pseudocode:

```python
@router.post("/work-orders/{work_order_id}/assign")
async def assign_work_order(
    work_order_id: UUID,
    payload: WorkOrderAssignmentRequest,
    user: CurrentUser = Depends(require_permission("work_orders.assign")),
):
    return await work_order_service.assign(
        work_order_id=work_order_id,
        payload=payload,
        actor=user,
    )
```

This is illustrative pseudocode. Implement the `require_permission` dependency and `CurrentUser` type as part of the access-control module.

Authorization should occur at the API/service boundary, and resource access must be checked before the operation runs. The backend must evaluate:

1. The authenticated user's status.
2. The relevant module's entitlement and availability.
3. The requested permission.
4. Resource scope, such as assignment or site access.
5. Business rules, including current Work Order state.
6. Audit requirements for sensitive changes.

Do not check only `user.role == "Admin"`; that would defeat custom-role support.

---

## 8. Frontend Implementation — React + TypeScript

Keep role management inside its feature, while general authorization helpers remain reusable across the application.

```text
web-frontend/
└── src/
    ├── features/
    │   └── access-control/
    │       ├── api/
    │       ├── components/
    │       │   ├── RoleList.tsx
    │       │   ├── RoleForm.tsx
    │       │   ├── PermissionMatrix.tsx
    │       │   └── EffectivePermissionsPreview.tsx
    │       ├── hooks/
    │       ├── pages/
    │       ├── schemas/
    │       └── types/
    ├── lib/
    │   └── authorization/
    │       ├── can.ts
    │       └── useCan.ts
    └── routes/
        └── permission-route.tsx
```

The Roles & Permissions UI should:

- Display built-in roles and custom roles, marking system-managed roles clearly.
- Let an authorized Admin create a custom role or duplicate an existing role.
- Show permissions grouped by module and resource.
- Configure supported data scopes.
- Preview effective permissions before saving.
- Use effective permissions returned by the backend bootstrap endpoint to manage navigation, buttons, and route UX.
- Avoid presenting permission options the current Admin is not authorized to grant.

Example helper:

```typescript
type PermissionCode =
  | "assets.read"
  | "assets.update"
  | "work_orders.read"
  | "work_orders.assign"
  | "work_orders.verify";

function can(
  effectivePermissions: string[],
  required: PermissionCode,
): boolean {
  return effectivePermissions.includes(required);
}
```

Permission types should ideally be generated from or validated against a shared API contract rather than manually duplicated in multiple places.

**Frontend authorization is for user experience only.** API security remains authoritative because users can invoke endpoints directly even if a button or route is hidden.

---

## 9. Integration with the Configurable Work Order Workflow

Roles and workflow stages are separate concepts.

Example configurable workflow:

```mermaid
flowchart TD
    A[Manager Approval] --> B[Supervisor Assignment]
    B --> C[Operator Execution]
    C --> D[Supervisor Verification]
    D --> E[Close Work Order]
```

The workflow engine determines whose action is next. RBAC determines whether a user is allowed to perform the action. The Core Work Order service validates the lifecycle transition.

At workflow publication, validate that referenced roles exist and are active and that required actions have appropriate permissions. At runtime, resolve eligible users and check their authorization before the operation. If a role used by an active workflow is deactivated or its permissions change, handle affected tasks explicitly rather than silently skipping steps.

---

## 10. Recommended Implementation Order

1. **Permission catalogue:** Define stable permission codes and metadata.
2. **Built-in role seeds:** Seed Admin, Manager, Supervisor, and Operator/Technician with reviewed, distinct permission sets matching the responsibility boundary in Section 1.
3. **Database models and migrations:** Implement roles, permissions, role grants, user-role assignments, and required scope relationships.
4. **Central authorization service:** Implement permission evaluation, scope evaluation, and reusable FastAPI dependencies.
5. **Custom role API:** Implement creation, update, duplication, deactivation, and permission assignment.
6. **Frontend Roles & Permissions UI:** Build role list, permission matrix, scope controls, and permission preview.
7. **User assignment UI:** Add role assignment to user create/edit and enforce safeguards.
8. **Workflow integration:** Use stable role identifiers for approval and assignment nodes.
9. **Security and regression tests:** Test protected endpoints, data scope, privilege changes, and cache invalidation.

Test, at minimum, that an Operator cannot assign a Work Order without the permission, a Supervisor cannot modify role grants, a user outside the authorized site cannot access its assets, and deactivated roles/users lose the corresponding access.

---

## 11. Final Architectural Decision

**Lock RBAC + data-scope checks as the authorization foundation.** Ship four built-in roles—Admin, Manager, Supervisor, and Operator/Technician—with product-managed default grants. Admin manages organization/system configuration and role/permission definitions; Manager manages day-to-day operations and lower-level operational users; Supervisor coordinates and reviews; Operator/Technician executes assigned work. There is no automatic permission inheritance. Authorized Admins create custom operational roles and assign permissions from the controlled catalogue. Store definitions and grants in PostgreSQL, use a centralized backend authorization service, and let the frontend consume effective permissions for dynamic navigation and UI behavior.

Keep the following concerns separate:

- **Module entitlements:** What the customer installation is allowed to use.
- **Role permissions:** What actions a user is authorized to perform.
- **Team/user relationships:** Which operational groups a user belongs to.
- **Data scope:** Which records the user can access.
- **Workflow routing:** Which role/person is expected to act at each Work Order step.

That separation keeps the permission module maintainable as the CMMS grows from Core + PM to CBM, PdM, and organization-defined Work Order workflows.

## References

- NIST, Role-Based Access Control: <https://csrc.nist.gov/Projects/role-based-access-control/faqs>
- OWASP, Authorization Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html>

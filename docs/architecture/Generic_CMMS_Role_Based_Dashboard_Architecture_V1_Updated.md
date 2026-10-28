# Generic CMMS — Role-Based Dashboard Architecture (V1)

**Status:** Recommended V1 architecture baseline

**Product:** Generic Industrial Maintenance Platform (CMMS)

**Deployment model:** Independent on-premises deployment per customer

**Frontend:** React + TypeScript (web), React Native + Expo (mobile)

**Backend owner:** `main-backend` / Core Domain Service

**Authorization model:** Role-Based Access Control (RBAC) + data-scope checks

**Dashboard model:** Product-managed widget catalogue + database-backed dashboard profiles

---

## 1. Purpose

This specification defines how Generic CMMS will select, configure, render, and secure dashboards for users with built-in and organization-defined roles.

The platform has four built-in roles following the responsibility hierarchy Admin → Manager → Supervisor → Operator/Technician. Role hierarchy is not implicit permission inheritance; authorization remains based on explicit grants and scope.

- Admin

- Manager

- Supervisor

- Operator/Technician

An organization may create custom roles such as Planner, Inspector, or Reliability Engineer and grant each custom role a set of permissions from the product-managed permission catalogue.

The dashboard system must support those custom roles without requiring a new React dashboard component or a new frontend build for every role. The same frontend codebase serves installations with different enabled modules, including Core, Core + PM, Core + PM + CBM, and future PdM-enabled packages.

## 2. Core design principle

> **Roles select a default dashboard experience. Permissions determine available actions. Module entitlements determine which product capabilities are available. Data scope determines which records the user may access. Dashboard profiles determine widget arrangement and presentation.**

These concerns must remain separate.

| Concept | Responsibility | Example |
|---|---|---|
| Role | Groups permission grants and provides a default dashboard profile | `MANAGER` |
| Permission | Grants a specific action on a resource | `work_orders.approve` |
| Module entitlement | Defines which product modules the installation is allowed to use | Core + PM + CBM |
| Data scope | Limits the records a user can access | Assigned work, team, department, site, or organization |
| Dashboard profile | Defines which supported widgets are arranged in a dashboard | Maintenance Operations |
| Widget catalogue | Defines product-supported widgets and each widget's requirements | `work_orders.pending_approval` |
| User dashboard preference | Optional personal arrangement of an allowed dashboard | A user hides a non-essential widget or rearranges cards |

A dashboard profile never grants permissions. A role name never proves authorization by itself. The built-in Admin is configuration-focused; Manager is the operational management role. Hiding a UI action is not a security control; the backend must enforce authorization on every protected request.

## 3. Locked V1 decisions

1. Implement one shared dashboard framework, not a separate hard-coded dashboard application for every role.

2. Maintain a product-controlled widget catalogue with stable widget keys.

3. Store dashboard profiles and widget layout settings in PostgreSQL.

4. Keep dashboard functionality inside the Core Domain Service for V1; a dedicated dashboard microservice is not required.

5. Built-in roles receive product-managed default dashboard profiles.

6. A custom role can select/reuse an existing dashboard profile or a permitted organization-specific profile.

7. The organization may customize dashboard layout using supported widgets without writing arbitrary code.

8. Widget availability is evaluated against the installed/entitled module, effective user permissions, and supported data scopes.

9. Widget data is requested through protected backend APIs. Dashboard configuration must not contain confidential data or act as an access token.

10. The backend remains authoritative for authentication, module entitlement, permissions, and data scope.

11. If a user has multiple roles, effective permissions are the union of eligible grants, subject to scope and business rules. A deterministic primary-role rule selects the default dashboard profile.

12. Existing dashboards and running workflows must continue to work when a profile changes. Profile and widget catalogue compatibility must be handled explicitly.

13. Any caching of effective permissions must support prompt invalidation or versioning after permission, role, module, or scope changes.

14. Dashboard configuration cannot unlock an unlicensed or unavailable module.

### Built-in role boundaries

| Role | Dashboard purpose | Configuration authority |
|---|---|---|
| Admin | Organization Configuration Overview | Organization settings, workflows/nodes, system/module settings, roles/permissions, and dashboard-profile configuration as explicitly permitted. No automatic operational data access. |
| Manager | Operational Management | Day-to-day Core + PM modules, users/teams and operational planning as granted. Cannot edit organization/workflow/system configuration or role-permission definitions. |
| Supervisor | Team Operations | Team workload, request triage, assignment, verification and approvals only when explicitly permitted and in scope. |
| Operator/Technician | My Work | Assigned work, checklist/procedure execution, evidence and work-request submission. |

The role sequence Admin → Manager → Supervisor → Operator/Technician is an organizational responsibility hierarchy, not an automatic grant of permissions. Every widget and data endpoint still checks explicit permissions, module availability and resource scope.

## 4. Proposed default dashboard profiles

These are initial profile recommendations. The actual widgets displayed are resolved dynamically based on installation capabilities, permissions, and data scope.

### 4.1 Admin Configuration Overview

The Admin profile focuses on organization/system configuration and the health of configuration state, not routine operational execution or maintenance workload.

Potential widgets:

- Organization setup completeness and organization profile
- Workflow definitions, node/transition counts and publication status
- Module/deployment configuration and entitlement status
- Roles, permissions and custom-role configuration summary
- User/account overview needed to provision and maintain Manager access
- Configuration audit activity and recent administrative changes

Operational widgets such as Work Order queues, asset maintenance status, PM due work, CBM alarms or PdM predictions must not appear on the Admin dashboard by default. They may be available only if a deliberate, separately approved permission policy grants the corresponding operational read access. The profile itself never grants data access.

### 4.2 Manager Overview — Maintenance Operations

The Manager dashboard is the primary operational-management workspace for the Core + PM release. It is intended for managing day-to-day maintenance operations, users/teams, planning and workload, without exposing organization/workflow/system configuration editors.

Potential widgets:

- Work Order workload and lifecycle summary
- Unassigned work awaiting assignment
- Work Requests awaiting triage
- Work Orders pending verification/approval within permission scope
- Asset and location overview
- Upcoming, due and overdue PM work
- Team/user workload and operational readiness
- Inventory/CBM/PdM widgets only in future releases when the module is available and the Manager has the necessary permission

The profile does not itself grant operational permissions; widget availability and APIs enforce access independently.

### 4.3 Supervisor Overview — Team Operations

Potential widgets:

- Team Work Order workload

- Unassigned work awaiting assignment

- Work Orders pending approval or verification

- Overdue work within the user's authorized scope

- Asset status overview

- Upcoming PM work, if available

- Active CBM alarms, if available

### 4.4 My Work / Operator-Technician

Potential widgets:

- Work Orders assigned to me

- Work due today or overdue

- Work in progress

- Pending checklists and evidence

- Recent activity on assigned work

- Relevant notifications

The Operator dashboard should emphasize actionable work rather than organization administration. If extra permissions are granted, additional supported capabilities may become available, but the user must still pass all backend checks.

### 4.5 Custom role profiles

Examples:

| Custom role | Candidate default profile | Example extra permissions |
|---|---|---|
| Planner | Manager Overview or a duplicated planning profile | Read assets, manage permitted schedules, view workload |
| Planner | Planning Workspace | Read assets, manage schedules, view workload |
| Inspector | My Work or Inspection Workspace | Run inspections, record findings, read assets |
| Reliability Engineer | Reliability Overview | Read asset history, CBM/PdM access where entitled |

These roles and profiles are configuration examples, not hard-coded role-specific React components.

## 5. End-to-end dashboard resolution flow

```mermaid

flowchart TD

    A[User Logs In] --> B[Validate Identity and Account Status]

    B --> C[Load Assigned Roles]

    C --> D[Resolve Effective Permissions]

    D --> E[Load Module Entitlements]

    E --> F[Resolve Data Scope]

    F --> G[Select Dashboard Profile]

    G --> H[Load Configured Widget Layout]

    H --> I[Filter Widgets by Module and Permissions]

    I --> J[Return Dashboard Configuration]

    J --> K[React Renders Allowed Widgets]

    K --> L[Widget APIs Load Authorized Data]

```

Resolution sequence:

1. Authenticate the user and verify that the account is active.

2. Load assigned roles and calculate effective permission grants.

3. Resolve the installation's module entitlements and deployment capabilities.

4. Resolve data scope, such as assigned Work Orders, team, department, or site.

5. Select the default dashboard profile using the user's primary role, with an organization-level fallback.

6. Load the profile's configured widget layout.

7. Filter out widgets whose required module is unavailable, whose permission requirements are not met, or whose scope requirements cannot be satisfied.

8. Return the safe dashboard layout and supported widget keys.

9. Render the components using an allow-listed frontend widget registry.

10. Fetch each widget's data through protected endpoints that independently enforce authorization and scope.

If the configuration cannot be loaded, the frontend should show a retryable initialization/dashboard error rather than guessing that the user has access to every module.

## 6. How default dashboards and custom roles work

### 6.1 Single-role example

```text

User A → Admin → Admin Configuration Overview

User B → Manager → Manager Overview / Maintenance Operations

User C → Supervisor → Supervisor Overview / Team Operations

User D → Operator/Technician → My Work

User E → Planner (custom) → Planning Workspace

```

A custom role references a dashboard profile; it does not require a new React implementation. The role's permissions decide which actions and widgets are usable, while the profile decides the default layout.

### 6.2 Multiple roles

The product supports multiple role assignments, so V1 needs a deterministic policy:

- **Effective permissions:** combine grants from all active assigned roles, then apply data-scope rules and business policies.

- **Default dashboard:** use the user's explicitly designated primary role's dashboard profile, if set and valid.

- **Fallback:** use the organization's configured default dashboard profile when the primary role/profile is absent or unavailable.

- **Personal layout:** if enabled, apply user layout preferences only to widgets the user remains entitled and authorized to use.

The primary role selects the dashboard. It must not remove permissions granted by other valid role assignments.

V1 may require exactly one primary role for users with role assignments. Enforce this in the database and service logic.

## 7. Module configuration and dashboard availability

The same frontend codebase supports multiple product editions. The dashboard resolver must intersect available features with both entitlements and user access.

| Installation | Dashboard availability |
|---|---|
| Core only | Core widgets that meet permission and scope requirements |
| Core + PM | Core widgets plus eligible PM widgets |
| Core + PM + CBM | Core and PM widgets plus eligible CBM widgets |
| Core + PM + CBM + PdM | Eligible widgets for all enabled modules |

A widget such as `cbm.active_alarms` requires all of the following:

- CBM is entitled and installed/available.

- The widget exists in the product-controlled catalogue and is compatible with the current version.

- The user holds the required CBM permission.

- The user has valid scope for the relevant alarms/assets.

If the module is unavailable, the widget is omitted even if its key exists in a stored dashboard profile. Hiding a widget is not the security boundary; the CBM API must also reject unauthorized access.

Module entitlements, deployment capabilities, ordinary feature flags, and user permissions must not be conflated.

## 8. Dashboard widget catalogue

The widget catalogue is the central product-defined registry of supported widgets. It is not a user-uploaded or organization-authored executable component system.

### 8.1 Example widget catalogue

| Widget key | Module | Example permission requirement | Purpose |
|---|---|---|---|
| `work_orders.summary` | Core | `work_orders.read` | Work Order totals/status summary |
| `work_orders.my_queue` | Core | `work_orders.read` plus assigned-user scope | Current user's work queue |
| `work_orders.pending_approval` | Core | `work_orders.approve` | Items awaiting approval within scope |
| `work_orders.team_workload` | Core | `work_orders.read` plus team scope | Team workload overview |
| `assets.overview` | Core | `assets.read` | Asset summary |
| `inventory.low_stock` | Core | `inventory.read` | Low-stock summary |
| `pm.upcoming_due` | PM | `pm.schedules.read` | Upcoming PM work |
| `cbm.active_alarms` | CBM | `cbm.alarms.read` | Active condition alarms |
| `pdm.high_risk_predictions` | PdM | `pdm.predictions.read` | High-risk predictions |

These keys and permissions are proposed examples. Final identifiers must match the approved permission catalogue and API conventions.

### 8.2 Widget metadata

Each product-managed widget definition should include:

- Stable `widget_key`.

- Display name and description.

- Required module.

- Required permission(s) and scope requirements.

- Frontend component mapping.

- Supported display configuration schema.

- Data/API contract identifier.

- Widget version and compatibility information.

- Optional default size and layout constraints.

The backend may maintain a product-controlled registry, with a corresponding allow-listed frontend component registry. The database stores selected widget keys and safe configuration, not executable React code, arbitrary URLs, SQL queries, or JavaScript.

## 9. Database design (PostgreSQL `core` schema)

Dashboard functionality remains in the Core Domain Service for V1. The following tables are recommended.

### 9.1 `core.dashboard_profiles`

Purpose: define a system or organization dashboard profile.

Suggested columns:

- `id UUID PRIMARY KEY`

- `code VARCHAR(...)`

- `name VARCHAR(...)`

- `description TEXT NULL`

- `scope_type`: `SYSTEM` or `ORGANIZATION`

- `organization_id UUID NULL` — required for organization-owned profiles and null for system profiles

- `is_default BOOLEAN`

- `is_active BOOLEAN`

- `version INTEGER` or a separate profile-version table if full version history is required

- `created_by_user_id UUID NULL`

- `created_at TIMESTAMPTZ`

- `updated_at TIMESTAMPTZ`

Constraints should prevent duplicate codes in the relevant scope and prevent ordinary organization users from editing system-owned profiles directly. System profiles may be duplicated into organization-owned profiles.

### 9.2 `core.dashboard_profile_widgets`

Purpose: define the widget instances and layout for a profile.

Suggested columns:

- `id UUID PRIMARY KEY`

- `dashboard_profile_id UUID REFERENCES core.dashboard_profiles(id)`

- `widget_key VARCHAR(...)` — must exist in the product widget catalogue

- `position_x INTEGER`

- `position_y INTEGER`

- `width INTEGER`

- `height INTEGER`

- `display_config JSONB` — validated against the widget's supported schema

- `display_order INTEGER NULL` if required by the chosen grid model

- `created_at TIMESTAMPTZ`

- `updated_at TIMESTAMPTZ`

Validate dimensions, allowed configuration properties, profile ownership, and layout rules in backend code. Add appropriate indexes and constraints based on the chosen layout strategy.

### 9.3 `core.roles`

Add or maintain a nullable `default_dashboard_profile_id` referencing `core.dashboard_profiles(id)`, if that direct mapping is the chosen V1 design. The referenced profile must be valid for the role's scope. If historical role-to-profile mapping is required, use an assignment table instead.

### 9.4 `core.user_roles`

This existing RBAC table should support selecting the primary role, for example with `is_primary BOOLEAN NOT NULL DEFAULT FALSE`. Enforce at most one primary active role per user through a suitable partial unique index and service validation. A user with multiple roles still receives effective permissions from all eligible role assignments.

### 9.5 `core.user_dashboard_preferences` (optional for V1)

Purpose: store personal display preferences that do not grant privileges.

Suggested columns:

- `user_id UUID PRIMARY KEY REFERENCES core.users(id)`

- `preferred_profile_id UUID NULL REFERENCES core.dashboard_profiles(id)` — if user-level profile selection is allowed

- `layout_overrides JSONB NOT NULL DEFAULT '{}'`

- `updated_at TIMESTAMPTZ NOT NULL`

Personal preferences may hide, reorder, or resize only widgets the user is already permitted to access. For a leaner first release, defer this table and implement only role default profiles plus organization-defined profiles.

### 9.6 Audit records

Use the existing audit framework to record:

- Dashboard profile creation, duplication, modification, activation, and deactivation.

- Role-to-profile assignment changes.

- Changes to widget layout/configuration.

- Sensitive administrative actions and failed attempts where appropriate.

### 9.7 Relationship diagram

```mermaid

erDiagram

    DASHBOARD_PROFILES o|--o{ ROLES : selected_as_default_for

    DASHBOARD_PROFILES ||--o{ DASHBOARD_PROFILE_WIDGETS : contains

    USERS ||--o{ USER_ROLES : assigned

    ROLES ||--o{ USER_ROLES : grants

    USERS ||--o| USER_DASHBOARD_PREFERENCES : personalizes

    DASHBOARD_PROFILES o|--o{ USER_DASHBOARD_PREFERENCES : preferred_by

    ROLES {

        uuid id PK

        string code

        string role_type

        uuid default_dashboard_profile_id FK

    }

    DASHBOARD_PROFILES {

        uuid id PK

        string code

        string scope_type

        uuid organization_id FK

        string name

        boolean is_active

    }

    DASHBOARD_PROFILE_WIDGETS {

        uuid id PK

        uuid profile_id FK

        string widget_key

        int position_x

        int position_y

        int width

        int height

        jsonb display_config

    }

    USER_ROLES {

        uuid user_id PK,FK

        uuid role_id PK,FK

        boolean is_primary

    }

    USER_DASHBOARD_PREFERENCES {

        uuid user_id PK,FK

        uuid preferred_profile_id FK

        jsonb layout_overrides

        timestamptz updated_at

    }

```

This is a conceptual relationship diagram. Validate exact cardinalities, field names, uniqueness, and deletion rules against the final Core ERD before implementing Alembic migrations.

## 10. Backend architecture (FastAPI)

Recommended location inside `main-backend`:

```text

main-backend/

└── app/

    └── modules/

        └── dashboard/

            ├── models.py

            ├── schemas.py

            ├── repository.py

            ├── service.py

            ├── widget_catalog.py

            ├── profile_resolver.py

            ├── access_resolver.py

            ├── router.py

            └── exceptions.py

```

Responsibilities:

- `models.py`: SQLAlchemy dashboard/profile models.

- `schemas.py`: Pydantic input/output contracts.

- `repository.py`: queries for profiles, widget configurations, and preferences.

- `service.py`: profile management and dashboard-resolution business logic.

- `widget_catalog.py`: product-controlled catalogue of widget metadata and requirements.

- `profile_resolver.py`: choose the primary-role profile or approved fallback.

- `access_resolver.py`: filter widgets using entitlements, permissions, capability availability, and scope requirements.

- `router.py`: API endpoints and permission dependencies.

- `exceptions.py`: dashboard-specific domain/API errors.

Do not place large dashboard data aggregation queries in the router. Use services/query handlers and make each widget's data contract explicit. Dashboard summary responses should be optimized to avoid N+1 queries and excessive browser requests.

## 11. Backend API design

Suggested endpoints:

| Method | Endpoint | Responsibility |
|---|---|---|
| `GET` | `/api/v1/bootstrap` | Return current user context, module availability, effective permission metadata, and default dashboard metadata |
| `GET` | `/api/v1/dashboard` | Resolve the effective dashboard profile and permitted widget layout |
| `GET` | `/api/v1/dashboard/widget-catalog` | Return supported widgets currently available to the user |
| `GET` | `/api/v1/dashboard/widgets/work-orders-summary` | Return authorized Work Order summary data |
| `GET` | `/api/v1/dashboard/widgets/my-work-orders` | Return the user's permitted Work Order queue |
| `GET` | `/api/v1/dashboard/widgets/pending-approvals` | Return eligible pending approvals |
| `PUT` | `/api/v1/dashboard/preferences` | Save allowed personal preferences, if enabled |
| `POST` | `/api/v1/dashboard/profiles` | Create an organization-specific profile |
| `PUT` | `/api/v1/dashboard/profiles/{profile_id}` | Update a permitted profile layout/configuration |
| `POST` | `/api/v1/dashboard/profiles/{profile_id}/publish` | Validate and publish a profile version, if explicit publication is modeled |
| `PUT` | `/api/v1/roles/{role_id}/dashboard-profile` | Assign a default profile to a role |

Profile-management endpoints must be restricted to authorized administrators. The backend must validate that a selected profile belongs to an allowed scope and that it is compatible with the role and current installation.

### 11.1 Example resolved dashboard response

```json

{

  "profile": {

    "code": "MAINTENANCE_OPERATIONS",

    "name": "Maintenance Operations",

    "version": 2

  },

  "widgets": [

    {

      "key": "work_orders.summary",

      "position": { "x": 0, "y": 0, "w": 6, "h": 2 }

    },

    {

      "key": "work_orders.pending_approval",

      "position": { "x": 6, "y": 0, "w": 6, "h": 2 }

    }

  ]

}

```

This is illustrative response data. Return only supported widget keys and non-sensitive layout configuration. Do not embed confidential business records in the dashboard configuration response.

### 11.2 Widget data authorization

Widget data should be fetched from its relevant protected endpoint, or a controlled dashboard-data endpoint with equivalent checks. For every request, the backend must independently enforce:

1. Authenticated identity and active account status.

2. Module entitlement and deployment availability.

3. Required permission(s).

4. Data scope for the requested records.

5. Relevant business rules and record state.

6. Audit requirements for sensitive actions.

Never accept a frontend-provided user ID, site ID, permission boolean, or widget key as proof of authorization.

## 12. Frontend architecture (React + TypeScript)

Recommended location:

```text

web-frontend/

└── src/

    ├── app/

    │   ├── providers.tsx

    │   ├── router.tsx

    │   └── module-system/

    │       └── module-resolver.ts

    ├── layouts/

    │   └── AppLayout/

    ├── features/

    │   ├── dashboard/

    │   │   ├── api/

    │   │   │   ├── dashboard.api.ts

    │   │   │   └── dashboard.keys.ts

    │   │   ├── components/

    │   │   │   ├── DashboardGrid.tsx

    │   │   │   ├── DashboardWidget.tsx

    │   │   │   └── WidgetErrorBoundary.tsx

    │   │   ├── hooks/

    │   │   │   ├── useDashboard.ts

    │   │   │   └── useWidgetData.ts

    │   │   ├── registry/

    │   │   │   └── widget-registry.ts

    │   │   ├── pages/

    │   │   │   └── DashboardPage.tsx

    │   │   └── types/

    │   └── dashboard-settings/

    │       ├── pages/

    │       └── components/

    └── lib/

        ├── axios/

        ├── query/

        └── authorization/

```

### 12.1 Frontend responsibilities

- `DashboardPage`: orchestrates loading and rendering of the resolved dashboard.

- `DashboardGrid`: lays out widget instances according to validated configuration.

- `DashboardWidget`: common wrapper for titles, loading states, errors, and widget actions.

- `WidgetErrorBoundary`: isolates a widget render failure so the entire dashboard does not crash.

- `widget-registry.ts`: maps trusted widget keys to known React components.

- `useDashboard`: fetches resolved configuration using TanStack Query.

- `useWidgetData`: handles widget-specific server data fetching and caching.

- `dashboard.api.ts`: uses the shared Axios client and typed API response contracts.

- `dashboard-settings`: provides profile selection and dashboard customization to authorized administrators.

### 12.2 Allow-listed widget registry

Example:

```typescript

const widgetRegistry = {

  "work_orders.summary": WorkOrderSummaryWidget,

  "work_orders.my_queue": MyWorkOrdersWidget,

  "work_orders.pending_approval": PendingApprovalsWidget,

  "assets.overview": AssetOverviewWidget,

  "pm.upcoming_due": PMUpcomingWidget,

  "cbm.active_alarms": CBMAlarmWidget,

} as const;

```

This is illustrative. The backend returns a widget key, and the frontend resolves it using the allow-listed registry. An administrator cannot cause the client to execute arbitrary JavaScript or load arbitrary components by storing a widget key in PostgreSQL.

If a key is unknown or incompatible with the frontend version, skip it safely and log a diagnostic event. Do not crash the entire dashboard.

### 12.3 State management

- **TanStack Query:** dashboard configuration and widget/API data, caching, loading, errors, refetching, and invalidation.

- **Zustand:** temporary local UI state such as edit mode, selected widget, open dialogs, and drag-and-drop interaction.

- Do not duplicate server data in Zustand when TanStack Query already owns it.

- Invalidate relevant queries after role, entitlement, dashboard profile, or user preference changes.

## 13. Dashboard resolution algorithm

```mermaid

flowchart TD

    A[Dashboard Request] --> B[Authenticate User]

    B --> C[Resolve Roles and Permissions]

    C --> D[Resolve Entitlements and Capabilities]

    D --> E[Resolve Data Scope]

    E --> F[Find Primary Role Profile]

    F --> G{Profile Valid and Available?}

    G -- No --> H[Use Organization Default Profile]

    G -- Yes --> I[Load Selected Profile]

    H --> J[Load Widget Layout]

    I --> J

    J --> K[Filter by Widget Catalogue]

    K --> L[Filter by Module, Permission and Scope]

    L --> M[Return Safe Layout]

    M --> N[Frontend Renders Known Components]

    N --> O[Protected Widget Data Requests]

```

Profile selection and widget filtering must be deterministic. If multiple profiles match unexpectedly, reject the ambiguous configuration during validation/publication rather than randomly selecting one.

## 14. Dashboard profile administration workflow

For V1, only Admin users with the dashboard-configuration permission can review built-in profiles, duplicate a profile, edit the layout with supported widgets, assign a default profile to a custom role, preview the result, validate it, and save/publish it. Manager and Supervisor can use the resulting dashboard but cannot change organization-level dashboard configuration by default.

```mermaid

flowchart TD

    A[Admin Opens Settings] --> B[Dashboards]

    B --> C[Choose Existing Profile or Duplicate]

    C --> D[Add, Remove, Rearrange or Resize Supported Widgets]

    D --> E[Validate Widget Keys and Configuration]

    E --> F[Preview with Module and Permission Rules]

    F --> G{Valid?}

    G -- No --> H[Show Validation Issues]

    H --> D

    G -- Yes --> I[Save/Publish Profile Version]

    I --> J[Assign Profile to Role if Authorized]

    J --> K[Record Audit Event]

    K --> L[Invalidate Relevant Dashboard Cache]

```

### V1 scope recommendation

Start with:

- Four product-managed default profiles (Admin, Manager, Supervisor, Operator/Technician).

- Reusing a profile for custom roles.

- Organization-owned duplicated profiles with supported widget layout changes.

- Backend filtering of widgets by role-derived permissions, entitlements and data scope.

Defer full personal drag-and-drop customization, arbitrary widget creation, complex widget formulas, and end-user scripting until requirements justify them.

## 15. Role and permission changes

When an Admin modifies role permissions/dashboard configuration, or an authorized Manager changes an operational user-role assignment, the system must recalculate or invalidate effective authorization and dashboard configuration.

```mermaid

flowchart TD

    A[Admin Updates Role Grants] --> B[Validate Changes]

    B --> C[Persist Role/Permission Changes]

    C --> D[Write Audit Record]

    D --> E[Increment Authorization Version or Invalidate Cache]

    E --> F[Refresh Bootstrap/Dashboard Context]

    F --> G[Resolve Effective Permissions Again]

    G --> H{Required Widget Permission Granted?}

    H -- Yes --> I[Widget May Be Included]

    H -- No --> J[Widget Excluded]

    I --> K[Widget API Checks Permissions and Scope]

```

Changes must take effect promptly. If distributed/browser caching is introduced, use explicit invalidation or version checks. A dashboard should not continue to expose sensitive data just because an old layout is cached.

## 16. Profile versioning and compatibility

Treat published dashboard profiles as versioned configurations. A simple V1 can maintain a monotonically increasing profile version; a more elaborate model can split definitions and versions into separate tables.

Recommended rules:

- System profile definitions are product-managed.

- Organizations duplicate system profiles before customization.

- Published versions are not edited in place; changes produce a new version.

- Existing user preferences must be validated against the new profile and current access.

- A profile may reference only widget keys supported by the current application version.

- Unknown/deprecated widgets are ignored safely or replaced through a documented migration.

- New role permissions are not automatically granted to existing custom roles.

A dashboard profile is a presentation configuration, not an immutable execution record like a Work Order workflow. Nevertheless, versioning helps audit changes and recover from invalid layouts.

## 17. Error handling and loading states

Each dashboard layer should have a defined failure behavior:

| Situation | Expected behavior |
|---|---|
| Bootstrap/configuration unavailable | Show an application initialization error with retry; do not assume full access |
| Dashboard profile unavailable | Use an approved organization fallback when valid; otherwise show a recoverable empty/configuration state |
| Unknown widget key | Skip widget safely and log a compatibility diagnostic |
| One widget data request fails | Show an isolated widget error and retry action; other widgets continue rendering |
| Module not entitled/available | Do not render the widget and reject direct API requests |
| Permission denied | Hide/exclude widget where possible and enforce API denial regardless |
| No records | Show a clear empty state, not an error |
| Stale cached data | Refresh according to query policy; avoid presenting stale authorization as current authority |

## 18. Security requirements

1. Enforce authorization on every protected backend request.

2. Apply module entitlement and capability checks separately from user permissions.

3. Apply resource/data-scope filtering server-side.

4. Do not place confidential data in dashboard-layout APIs.

5. Never execute arbitrary component names, SQL, URLs, or scripts from dashboard configuration.

6. Validate every profile and widget configuration before saving/publishing.

7. Use least privilege for profile-management endpoints.

8. Audit role/profile changes and other sensitive configuration changes.

9. Invalidate relevant caches when permissions, roles, entitlements, or scope change.

10. Avoid logging tokens, credentials, or sensitive dashboard data.

11. Ensure dashboard summaries do not accidentally reveal counts or records outside the user's allowed scope.

12. Test direct endpoint access, not just visible/hidden UI controls.

## 19. Testing strategy

### Backend tests

- Correct role/profile selection for each built-in role.

- Custom roles can reuse organization-authorized profiles.

- Multiple roles produce the expected permission union and deterministic primary-role profile.

- Widgets are filtered when module entitlement is absent.

- Widgets are filtered when permission or scope is absent.

- Dashboard data endpoints deny direct unauthorized requests.

- Profile creation, duplication, validation, publication, and deactivation follow policy.

- Role/profile ownership constraints are enforced.

- Permission changes invalidate or version cached authorization.

- Unknown/deprecated widget keys are safely handled.

- Dashboard aggregations respect scope and avoid data leakage.

### Frontend tests

- Known widget keys map to the correct components.

- Unknown widget keys do not crash the page.

- Each widget has loading, empty, error, and retry states.

- Module-specific navigation/widgets are hidden when unavailable.

- Profile layout is rendered according to validated coordinates/sizes.

- Role/profile changes trigger the appropriate query refresh.

- UI visibility never substitutes for backend authorization tests.

### End-to-end scenarios

1. Admin on Core + PM sees eligible Core and PM widgets, but no CBM/PdM widgets.

2. Supervisor sees the work and approval widgets allowed by their permissions and data scope.

3. Operator sees assigned-work widgets and cannot read team-wide or administrative data without permission.

4. A custom Planner role reuses the appropriate planning profile and can see approval widgets only if explicitly permitted.

5. Removing `work_orders.approve` removes the associated widget and causes the backend to reject direct calls.

6. Enabling CBM makes CBM widgets eligible, but does not automatically grant CBM access to every user.

7. An organization layout containing a disabled module's widget key cannot expose that module.

8. A malformed profile or unsupported widget does not crash the entire dashboard.

## 20. Implementation roadmap

| Phase | Deliverable |
|---|---|
| 1. Authorization foundation | Effective permissions, module entitlements, data-scope resolver |
| 2. Widget catalogue | Stable widget identifiers, requirements and component registry |
| 3. Default profiles | Admin Configuration Overview, Manager Overview, Supervisor Overview, My Work |
| 4. Dashboard APIs | Bootstrap, resolved layout, protected widget data endpoints |
| 5. Frontend renderer | Dynamic grid, loading/empty/error states, widget-level error boundaries |
| 6. Custom-role integration | Role-to-profile mapping and permission-aware widget resolution |
| 7. Organization settings | Duplicate profiles, supported widget layout changes, profile assignment and audit |
| 8. Personalization (optional) | User-level layout preferences |
| 9. Production hardening | Cache invalidation, compatibility, security, regression and scope tests |

## 21. Acceptance criteria for V1

V1 is ready when:

1. Admin, Manager, Supervisor, and Operator/Technician have default dashboard profiles.

2. Custom roles can reuse an existing supported profile without frontend code changes.

3. The dashboard is calculated from effective roles/permissions, module entitlements, deployment capabilities, and data scope.

4. The backend returns only supported and eligible widget keys in dashboard configuration.

5. Each widget's data endpoint independently applies authorization and scope checks.

6. An unavailable module cannot be accessed by editing the frontend or dashboard configuration.

7. The primary-role dashboard-selection rule is deterministic for users with multiple roles.

8. An organization can duplicate and customize a supported profile within V1's allowed layout capabilities.

9. Unknown widget keys and one-widget failures do not bring down the complete dashboard.

10. Role/permission changes refresh or invalidate the relevant authorization and dashboard state.

11. Profile changes and sensitive administrative operations are auditable.

12. Automated tests cover authorization, entitlements, scope, profile resolution, and the primary end-to-end scenarios.

## 22. Final architecture decision

> Generic CMMS V1 will implement a configurable dashboard system with product-managed widget definitions, database-backed dashboard profiles, role-based default profile selection, and permission-aware widget resolution. The backend will resolve module entitlements, effective permissions, and data scope; React will render the resulting supported widgets through an allow-listed component registry. Custom roles may reuse existing dashboard profiles, and authorized organization administrators may customize supported profile layouts without changing the Core authorization model or requiring a separate frontend for every role.

This design provides dynamic role-based dashboards while preserving the separation between what a user sees, what they are allowed to do, which product modules are available, and which records they can access.

## 23. Reference guidance

- NIST — Role-Based Access Control (RBAC): https\://csrc.nist.gov/Projects/role-based-access-control/faqs

- OWASP — Authorization Cheat Sheet: https\://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

These references support the separation of role-based permissions and the requirement to enforce authorization server-side. The proposed CMMS table names, endpoint contracts, widget keys, and profile behavior in this document are architecture recommendations to validate against the final product requirements and ERD.

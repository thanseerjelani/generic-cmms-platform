# Generic CMMS — Users & Teams Specification (V1)

**Status:** Proposed V1 baseline for review before implementation

**Product:** Generic Industrial Maintenance Platform (CMMS)

**Deployment:** Independent on-premises installation per customer

**Owning service:** `main-backend` / Core Domain Service

**Database namespace:** `core` PostgreSQL schema

**Related specifications:** Identity & Organization Setup, Roles & Permissions, Role-Based Dashboards, Work Orders & Work Requests, Assets, Locations, PM Schedules, Notifications

---

## 1. Purpose and scope

This specification defines how the CMMS manages people and operational teams. It covers user records, team membership, role assignments, departments, shifts, site/location scope, skills, certifications, notification preferences, and links to maintenance operations.

The purpose is to keep the user-creation form efficient while maintaining the information needed for safe maintenance assignments and configurable workflows. V1 uses the built-in responsibility hierarchy Admin → Manager → Supervisor → Operator/Technician, with configuration authority deliberately separated from operational management.

### In scope for V1

- Create, invite, activate, edit, suspend, disable, and reactivate user accounts.

- Assign built-in and organization-defined custom RBAC roles.

- Maintain user membership in one or more teams.

- Associate users and teams with departments, shifts, and permitted sites/locations.

- Track skills, expertise, and certifications with expiry dates.

- Maintain user email, in-app, and mobile push notification preferences where channels are configured.

- Identify team leads and escalation teams.

- Connect team/user records to Work Orders, Work Requests, PM schedules, assets, inspections, and notifications.

### Out of scope for V1

- WhatsApp-specific notifications.

- Manually entering a user's Average MTTR; performance metrics are calculated from operational history.

- A large per-user module-permission matrix on the Create User form.

- A separate Operator role and Technician role; V1 uses the combined built-in role **Operator / Technician**.

- A separate Shift Logbook Supervisor feature unless a later logbook module requires it.

- A standalone `Site` table duplicating the Location hierarchy.

- Google OAuth/signup and other external identity-provider integrations; V1 uses local email/password authentication only.

---

## 2. Architecture decisions to lock

1. **User, Role, Permission, Team, Department, Shift, Skill, and Certification are separate concepts.** They must not be combined into a single oversized user record.

2. **Built-in roles:** `ADMIN`, `MANAGER`, `SUPERVISOR`, `OPERATOR_TECHNICIAN`, in the organizational responsibility order Admin → Manager → Supervisor → Operator/Technician.

3. **Custom roles:** Admins with the RBAC configuration permission can create roles such as `PLANNER`, `INSPECTOR`, or `RELIABILITY_ENGINEER` using the controlled permission catalogue. Manager may assign only approved roles they are explicitly authorized to assign; Manager cannot define role permissions.

4. **Role permissions are managed in Roles & Permissions.** The Create User form selects from roles the actor is authorized to assign; it does not reproduce the full permission matrix. Admin defines permission grants, while Manager handles operational assignments within policy.

5. **Approver is a capability, not a fourth built-in role.** It is granted through appropriate permissions (for example, a permission to approve a Work Order) and can be restricted by workflow and resource scope.

6. **One user can belong to multiple teams.** User-to-team membership is many-to-many.

7. **A team can have multiple members but at most one designated team lead in V1.** The team lead is a membership attribute and must not become an alternate source of RBAC permissions.

8. **Department and Team are different.** A Department is an organizational unit; a Team is an operational group for assignment and collaboration.

9. **Shift assignment is separate from team membership.** V1 may support one default shift per user; rostered/multiple shift assignments can be added later if required.

10. **Site assignment uses the shared Location hierarchy.** Do not introduce a duplicate Site entity. The Location module must define which location type represents a site/root for scope validation.

11. **User invitation and account activation reuse the agreed authentication/onboarding model.** Invitation tokens are one-time, expiring, stored hashed, and revocable.

12. **Notification preferences do not imply that a channel is configured.** For example, email preferences only take effect when outbound email is configured.

13. **Profile photographs and certification files follow the agreed PostgreSQL binary-file storage decision.** Store file metadata/reference in the relevant file table; do not duplicate file bytes in the user/team tables.

14. **No operational authorization relies only on frontend hiding.** FastAPI checks permissions, account status, module availability, and resource scope for every protected request.

15. **No `tenant_id` is needed.** Each customer has an independent on-premises installation. `organization_id` is retained only on organization-owned records/relationships where it is useful and consistent with the current schema design.

---

### Built-in role responsibilities and assignment boundary

The responsibility hierarchy is **Admin → Manager → Supervisor → Operator/Technician**. This is not automatic permission inheritance; effective access remains the result of explicit role-permission grants and data-scope rules.

| Built-in role | Responsibilities | Must not do by default |
|---|---|---|
| `ADMIN` | Organization profile/settings, workflow definitions/nodes/transitions, module/system configuration, RBAC role definitions and permission grants, dashboard/configuration policies. May provision/invite the first Manager account(s). | Routine operational management of assets, Work Orders, requests or PM merely because the user is Admin. |
| `MANAGER` | Day-to-day operational administration across enabled modules, including user/team management within allowed role-assignment rules, assets/locations, Work Requests, Work Orders, procedures/checklists and PM schedules as permitted. | Change organization settings, workflow definitions/nodes, module/system settings, or role-permission definitions. Cannot assign Admin or alter grants. |
| `SUPERVISOR` | Team-level coordination, request triage, assignment, review, verification and approval when permitted; bounded by site/team/resource scope. | Organization/workflow/system configuration or role-permission management. |
| `OPERATOR_TECHNICIAN` | Perform assigned maintenance work, complete procedures/checklists, record evidence and submit Work Requests. | User/team/RBAC administration or configuration unless an explicit additional permission is approved. |

The first registered user remains automatically assigned `ADMIN`; the initial registration and two-step organization setup sequence do not change. After setup, Admin provisions the first Manager. Manager then manages day-to-day operational users and teams. Managers can invite Supervisor/Operator-Technician and permitted operational custom roles, but cannot create or modify role definitions and permission grants. Admin retains the configuration authority and a limited provisioning path for additional Managers.

## 3. Concepts and responsibilities

| Concept | Responsibility | Example |
|---|---|---|
| User | Person with an account in the CMMS | A technician or supervisor |
| Role | Set of permissions assigned to a user | Supervisor |
| Permission | An atomic action the product recognizes | `work_orders.assign` |
| Department | Formal organizational unit | Maintenance, Electrical, Production |
| Team | Operational group that can receive work | Mechanical Maintenance Team |
| Team membership | Links a user to a team and may designate the team lead | Technician B belongs to Mechanical |
| Site/location scope | Limits the records a user or team may access | Plant A only |
| Shift | Scheduled working period | Day Shift, Night Shift |
| Skill | Work capability or expertise | Electrical troubleshooting |
| Certification | Formal qualification, usually with validity dates | Electrical safety certificate |
| Notification preference | User choice for supported notification channels | Email enabled, push enabled |
| Team escalation setting | Identifies a team that can receive configured escalation work/alerts | Maintenance Escalation Team |

### Important distinction

A user's role answers **what actions may they perform?** Their team, assignment, and location scope help determine **which records may they act on?** A workflow definition determines **who is expected to act next?** These are independent checks.

---

## 4. User lifecycle

### 4.1 Initial administrator

The first administrator is created through the separately specified one-time Initial Registration and Organization Setup workflow. This specification does not replace that flow. The first user receives `ADMIN` automatically during initial setup. The Admin is configuration-focused and provisions the first Manager after setup completion.

### 4.2 Additional users

After initial setup is completed, public self-registration is disabled. Admin can provision/invite Manager accounts and remains responsible for role/permission definitions. Manager creates or invites day-to-day operational users and selects only roles they are authorized to assign.

```mermaid

flowchart TD

    A[Authorized Manager opens User Management] --> B[Create User / Invite User]

    B --> C[Enter identity and contact details]

    C --> D[Select role or roles]

    D --> E[Assign department, teams, site scope and shift]

    E --> F[Add optional skills and certifications]

    F --> G[Configure supported notification preferences]

    G --> H[Backend validates inviter permissions and input]

    H --> I{Valid and authorized?}

    I -- No --> J[Return field or authorization errors]

    J --> C

    I -- Yes --> K[Create user with INVITED status]

    K --> L[Generate stable User Code]

    L --> M[Create hashed, expiring invitation token]

    M --> N{Outbound email configured?}

    N -- Yes --> O[Send invitation link]

    N -- No --> P[Use controlled local activation process]

    O --> Q[Invitee verifies identity and activates account]

    P --> Q

    Q --> R[Set account ACTIVE and record audit event]

    R --> S[User signs in with assigned permissions]

```

### 4.3 Invitation states

```mermaid

stateDiagram-v2

    [\*] --> PENDING: Admin sends invitation

    PENDING --> ACCEPTED: Valid token consumed

    PENDING --> EXPIRED: Expiry reached

    PENDING --> REVOKED: Admin revokes or reissues

    ACCEPTED --> [\*]

    EXPIRED --> [\*]

    REVOKED --> [\*]

```

User account states and invitation states are separate. Suggested account states: `SETUP_PENDING`, `INVITED`, `ACTIVE`, `SUSPENDED`, `DISABLED`. An invitation can expire or be revoked without deleting the user audit history.

### 4.4 User status management

- `INVITED`: Account has been provisioned but activation is incomplete.

- `ACTIVE`: Account may authenticate; individual requests still require authorization.

- `SUSPENDED`: Temporary access block, with history retained.

- `DISABLED`: Account is no longer permitted to sign in; preserve records referenced by historical maintenance actions.

- `SETUP_PENDING`: Reserved for the first-run setup process, not ordinary user creation.

Do not physically delete a user who is referenced by Work Orders, approvals, inspections, comments, or audit events. Prefer suspension/disablement and controlled anonymization rules if legally required.

---

## 5. User fields — V1 baseline

### 5.1 Create User / Invite User form

| Section | Field | Required | Behavior / notes |
|---|---|---:|---|
| Basic Information | Full Name | Yes | Trim surrounding whitespace; preserve the chosen display name. |
| Basic Information | Email | Yes | Normalize for comparison and enforce installation-level uniqueness. |
| Basic Information | Mobile Number | No | Validate format when supplied; store country code consistently. |
| Basic Information | Employee ID | No | If supplied, enforce uniqueness according to the agreed policy. |
| Basic Information | Profile Photo | No | Store as file content through the platform file-storage module; keep metadata/reference here. |
| Role & Organization | Role(s) | Yes | Select roles the acting user is permitted to assign: Admin provisions Manager; Manager assigns Supervisor, Operator/Technician and approved operational custom roles. |
| Role & Organization | Department | No | Optional reference to `core.departments`. |
| Role & Organization | Team(s) | No | Multi-select; implemented through `core.team_memberships`. |
| Role & Organization | Assigned Site(s) | No / policy-dependent | References site/root records in the shared Location hierarchy. Validate scope on the backend. |
| Role & Organization | Default Shift | No | Optional default shift for V1; not a substitute for a full roster. |
| Skills & Qualifications | Skills / Expertise | No | Multi-select from a controlled skill catalogue; optional proficiency/verification metadata. |
| Skills & Qualifications | Certifications | No | Add certificate type, issuer, certificate number, issue date, expiry date, and file reference where applicable. |
| Notifications | Email Notifications | No | Only operational when outbound email is configured. |
| Notifications | In-App Notifications | No | User preference for in-app notifications. |
| Notifications | Mobile Push Notifications | No | Only effective when the mobile app/device is registered and push delivery is configured. |
| Access & Authority | Approver capability | Not a separate role | Derived from permissions/policies such as `work_orders.approve`; do not store an unrelated boolean that can contradict RBAC. |
| Access & Authority | Permission Profile | Not a separate V1 field | Role assignment determines grants. Manage permissions in Roles & Permissions instead of adding a second, ambiguous permission-profile selector. |
| System-managed | User Code | Auto | Generated by backend; immutable and unique. |
| System-managed | Account Status | Auto/admin-managed | Starts as `INVITED` for normal invited users. |
| System-managed | Member Since / Activated At | Auto | Follow the agreed account activation semantics. |
| System-managed | Last Login | Auto | Updated by authentication flow. |
| System-managed | Average MTTR | Calculated, not entered | Derive from work history if/when a defined analytics metric is implemented. |

### 5.2 Do not include on Create User

- Full module permission matrix.

- WhatsApp notification toggles for V1.

- Manually editable Average MTTR.

- A second “Owner” role; Admin and Manager are distinct built-in roles with separate configuration and operational responsibilities.

- Shift Logbook Supervisor unless a later logbook feature requires it.

- Any user-supplied value that directly establishes an unrestricted authorization grant.

### 5.3 User profile page

Suggested tabs:

- **Profile:** name, email, mobile, employee ID, photo, department, teams, assigned sites, default shift, skills, certifications, User Code, status, member-since date.

- **Security:** change password where a local password exists, session information, session revocation where supported, authentication audit trail.

- **Permissions:** assigned roles and effective permissions (read-only for ordinary users; management actions restricted).

- **Notifications:** supported channel preferences.

- **Activity:** relevant history as permitted; avoid duplicating the central audit log unnecessarily.

V1 accounts use local credentials only, so the Security tab should provide the supported local password-change flow. External identity-provider accounts are out of scope for V1.

---

## 6. Team lifecycle and fields

### 6.1 Team creation flow

```mermaid

flowchart TD

    A[Manager opens Teams] --> B[Create Team]

    B --> C[Enter name, code, description and status]

    C --> D[Choose department and permitted sites]

    D --> E[Select members]

    E --> F[Designate one team lead]

    F --> G[Assign skills / expertise]

    G --> H[Configure escalation behavior if needed]

    H --> I[Backend validates members, scope and team lead]

    I --> J{Valid?}

    J -- No --> K[Show validation errors]

    K --> C

    J -- Yes --> L[Save team and memberships transactionally]

    L --> M[Record audit event]

    M --> N[Team available for assignments]

```

### 6.2 Team form fields

| Section | Field | Required | Behavior / notes |
|---|---|---:|---|
| Team Information | Team Name | Yes | Unique within the organization according to normalized-name policy. |
| Team Information | Team Code | Yes | Unique, human-readable code; generated or editable under a documented rule. |
| Team Information | Description | No | Purpose and scope of the team. |
| Team Information | Status | Yes | `ACTIVE`, `INACTIVE`, or `ARCHIVED`. |
| Team Presentation | Team Color | No | UI label only; no authorization meaning. |
| Structure | Department | No | Optional department association. |
| Structure | Team Lead | No initially; required only if policy says so | Must be a current team member. If set, the member's permissions/role must satisfy any lead-specific policy. |
| Structure | Members | No at creation | A team can be created before membership is complete if policy allows. Members are added through the membership relationship. |
| Scope | Assigned Site(s) | No / policy-dependent | Links to site/root locations in the shared Location hierarchy. |
| Scope | Responsible Locations | No | Optional location scope for operational assignment; not a duplicate location hierarchy. |
| Operational Capability | Skills / Expertise | No | Team-level skills used for assignment suggestions, not as an authorization grant by themselves. |
| Escalation | Escalation Team | No | Flag indicating that this team may receive configured escalation work/alerts. Actual rules live in workflow/notification policy. |
| Notifications | Team Notification Rules | Optional | V1 should keep rules small; detailed event/channel/escalation policies belong to Notification & Escalation configuration. |
| System-managed | Created By / Created At / Updated At | Auto | Audit and support. |

### 6.3 Team detail page

```text

TEAM: Mechanical Maintenance

│

├── Overview

├── Members

├── Team Lead

├── Department & Sites

├── Skills / Expertise

├── Escalation Configuration

├── Assigned Work Orders

├── Related PM Schedules

├── Related Assets / Locations

├── Notification Rules (if configured)

└── Activity / Audit History

```

### 6.4 Team behavior rules

- A team can contain multiple users; a user can belong to multiple teams.

- Team membership does not automatically grant RBAC permissions.

- A Team Lead is a team responsibility, not a separate global role.

- V1 should permit at most one designated lead per team. If the lead must be an active member, enforce it in the service and database transaction.

- Deactivating a team must not delete its past Work Order assignments or history.

- An inactive team should not be selectable for new assignments unless the operation is an authorized historical correction.

- If a team used by an active workflow is deactivated, workflow tasks must be reassigned or handled by an explicit fallback policy; never silently skip the task.

---

## 7. Departments, shifts, sites and user/team scope

### 7.1 Department

A Department is the formal organizational grouping (for example, Maintenance, Electrical, Production). A Department is not a Team and is not a Role.

- Users may have one default department in V1.

- Teams may be associated with one department in V1.

- If cross-department membership becomes a real requirement, add explicit many-to-many association tables rather than silently overloading the default department fields.

### 7.2 Shift

A Shift defines a working period and schedule. V1 can support one default shift per user and an optional department-specific shift definition. For rotating rosters or multiple shift assignments, introduce an effective-dated `user_shift_assignments` table in a later phase.

### 7.3 Assigned sites and locations

Use the shared recursive Location model. Do not create a separate `sites` hierarchy that duplicates Locations. In this specification, `site_location_id` references a Location record designated by the Location module as a site/root location. The Location module must enforce the permitted hierarchy types and root/parent rules.

- A user's site membership defines the sites the user may be allowed to access, subject to permission and policy checks.

- A team's site/location scope helps determine which work can be assigned to that team.

- Resource-level authorization must check the actual record's location/asset relationship; checking only that a user has a site row is not enough when additional restrictions apply.

### 7.4 Asset groups

The source field inventory mentions asset groups. Do not invent a separate `asset_groups` table until that feature has its own agreed specification. For V1, use explicit location/asset scope or the existing asset hierarchy where sufficient. If named reusable asset groups are required, specify and model them separately.

---

## 8. Skills and certifications

### Skills

Use a reusable skill catalogue with user and team associations. Example skills include mechanical maintenance, electrical troubleshooting, lubrication, vibration analysis, and instrument calibration.

- Skills can support assignment recommendations and eligibility checks.

- A skill label by itself must not grant permission to approve, assign, or close Work Orders.

- Proficiency/verification fields should be optional and only implemented if supervisors will maintain them.

### Certifications

Certification records may need:

- Certification type/name.

- Issuing organization.

- Certificate number.

- Issue date and expiry date.

- Verification status and verifier.

- Optional document file reference.

Expired certifications can be surfaced in dashboards and may block selected assignments only when a configured policy requires that qualification. This should be a defined business rule, not an implicit side effect of the presence of a certificate record.

---

## 9. Proposed PostgreSQL schema (logical design)

All tables below belong to the existing `core` schema in the initial on-premises arrangement. The definitions are a proposed logical model, not a final Alembic migration. Align identifiers and common audit columns with the existing Identity/Organization schema before implementation.

### 9.1 `core.users`

| Column | Type (proposed) | Constraints / notes |
|---|---|---|
| `id` | UUID | Primary key. |
| `user_code` | VARCHAR(24) | Required, unique, generated by backend/sequence. |
| `organization_id` | UUID | FK to `core.organizations`; nullable only while the initial account is `SETUP_PENDING` as already specified. |
| `full_name` | VARCHAR(150) | Required. |
| `email` | VARCHAR(320) | Required display/contact value. |
| `normalized_email` | VARCHAR(320) | Required, unique under the installation's identity policy. |
| `mobile_number` | VARCHAR(32) | Optional. |
| `employee_id` | VARCHAR(80) | Optional; uniqueness policy must be defined. |
| `profile_file_id` | UUID | Optional FK to the approved PostgreSQL-backed file metadata table. |
| `department_id` | UUID | Optional FK to `core.departments`. |
| `default_shift_id` | UUID | Optional FK to `core.shifts`. |
| `status` | VARCHAR(24) | `SETUP_PENDING`, `INVITED`, `ACTIVE`, `SUSPENDED`, `DISABLED`. |
| `force_password_change` | BOOLEAN | Default false; true when controlled temporary credentials are used. |
| `email_verified_at` | TIMESTAMPTZ | Nullable. |
| `activated_at` | TIMESTAMPTZ | Nullable until activation. |
| `last_login_at` | TIMESTAMPTZ | Updated by authentication logic. |
| `created_at`, `updated_at` | TIMESTAMPTZ | Audit timestamps. |

The existing `core.auth_identities`, `core.user_sessions`, and password-reset/invitation tables remain part of Identity & Access; do not duplicate credential data in this module.

### 9.2 `core.teams`

| Column | Type (proposed) | Constraints / notes |
|---|---|---|
| `id` | UUID | Primary key. |
| `organization_id` | UUID | FK to `core.organizations`. |
| `team_code` | VARCHAR(40) | Required; unique within organization. |
| `name` | VARCHAR(120) | Required; unique within organization under normalized-name policy. |
| `description` | TEXT | Optional. |
| `color` | VARCHAR(20) | Optional UI color token; validate against allowed palette. |
| `department_id` | UUID | Optional FK to `core.departments`. |
| `is_escalation_team` | BOOLEAN | Default false; does not by itself define escalation behavior. |
| `status` | VARCHAR(20) | `ACTIVE`, `INACTIVE`, `ARCHIVED`. |
| `created_by_user_id` | UUID | FK to `core.users`, nullable only if system-created policy permits. |
| `created_at`, `updated_at` | TIMESTAMPTZ | Audit timestamps. |

**Team lead normalization decision:** In V1, store the team lead as `membership_type = 'LEAD'` in `core.team_memberships`, rather than also duplicating `team_lead_user_id` in `core.teams`. Enforce at most one lead membership per team with a partial unique index. The lead must also be a member. This avoids two competing sources of truth.

### 9.3 `core.team_memberships`

| Column | Type (proposed) | Constraints / notes |
|---|---|---|
| `team_id` | UUID | FK to `core.teams`. |
| `user_id` | UUID | FK to `core.users`. |
| `membership_type` | VARCHAR(20) | `LEAD` or `MEMBER`; this is not an authorization role. |
| `joined_at` | TIMESTAMPTZ | Default current timestamp. |
| `added_by_user_id` | UUID | FK to `core.users`, optional depending on system operation. |
| **Primary key** | (`team_id`, `user_id`) | Prevent duplicate membership. |

Suggested index: a partial unique index on `team_id` where `membership_type = 'LEAD'`, allowing at most one team lead per team.

### 9.4 `core.user_roles` and RBAC tables

Use the existing RBAC design:

- `core.roles`

- `core.permissions`

- `core.role_permissions`

- `core.user_roles`

Do not create a separate permissions matrix under Users or Teams. Role assignment is many-to-many, and effective permissions are calculated from the user's assigned roles plus applicable data-scope and module-entitlement checks. The team module should call the shared authorization service rather than implementing its own permission engine.

### 9.5 `core.user_site_assignments`

| Column | Type (proposed) | Constraints / notes |
|---|---|---|
| `user_id` | UUID | FK to `core.users`. |
| `site_location_id` | UUID | FK to `core.locations`; service validates that the referenced Location is a permitted site/root type. |
| `assigned_by_user_id` | UUID | FK to `core.users`, optional. |
| `assigned_at` | TIMESTAMPTZ | Default current timestamp. |
| **Primary key** | (`user_id`, `site_location_id`) | Prevent duplicates. |

Use the same `core.locations` hierarchy as Assets and Work Orders. Do not create a separate `core.sites` table just for assignments.

### 9.6 Team location/site scope

Use `core.team_location_scopes` to associate a team with one or more location roots/areas for assignment and filtering.

| Column | Type (proposed) | Notes |
|---|---|---|
| `team_id` | UUID | FK to `core.teams`. |
| `location_id` | UUID | FK to `core.locations`. |
| `scope_type` | VARCHAR(20) | For example, `SITE` or `LOCATION`; only support values used by the approved Location model. |
| `created_at` | TIMESTAMPTZ | Audit timestamp. |
| **Primary key** | (`team_id`, `location_id`) | Prevent duplicates. |

### 9.7 Departments and Shifts

Use the existing organization model for:

- `core.departments`: department code, name, description, status, audit fields.

- `core.shifts`: shift code, name, start/end time, crosses-midnight flag, working days, optional department, status.

The Users & Teams module references these records; it must not create alternate department or shift tables.

### 9.8 Skills and certifications

Proposed tables:

- `core.skills`: controlled skill catalogue (`id`, `code`, `name`, `category`, `status`).

- `core.user_skills`: user/skill relationship, proficiency if used, verified by/at, acquired/expiry metadata if applicable.

- `core.team_skills`: team/skill relationship.

- `core.certification_types`: optional reusable catalogue of certification types.

- `core.user_certifications`: user, certificate type/name, issuer, certificate number, issued/expiry dates, verification status, verifier, optional document file ID.

Do not treat a skill or certificate as RBAC permission. If a workflow requires a qualification, Core/workflow validation checks the relevant record and policy.

### 9.9 Notification preferences

Use `core.user_notification_preferences` with one record per user, event category, and channel, or an equivalent normalized preference table. Suggested channels for V1:

- `EMAIL`

- `IN_APP`

- `PUSH`

Suggested columns: `user_id`, `event_category`, `channel_code`, `is_enabled`, `created_at`, `updated_at`. Add a unique constraint on (`user_id`, `event_category`, `channel_code`). The Notification Service still owns delivery attempts, retries, escalation execution, and provider integration. This table stores the user's preference only.

WhatsApp is excluded from V1 unless separately approved.

---

## 10. ER diagrams

### 10.1 Users, Roles, Teams, Departments, Shifts, Skills and Certifications

```mermaid

erDiagram

    ORGANIZATIONS ||--o{ USERS : contains

    DEPARTMENTS o|--o{ USERS : default_department

    SHIFTS o|--o{ USERS : default_shift

    USERS ||--o{ USER_ROLES : assigned

    ROLES ||--o{ USER_ROLES : grants

    ROLES ||--o{ ROLE_PERMISSIONS : contains

    PERMISSIONS ||--o{ ROLE_PERMISSIONS : catalogue

    USERS ||--o{ TEAM_MEMBERSHIPS : joins

    TEAMS ||--o{ TEAM_MEMBERSHIPS : includes

    DEPARTMENTS o|--o{ TEAMS : groups

    ORGANIZATIONS ||--o{ TEAMS : owns

    USERS ||--o{ USER_SITE_ASSIGNMENTS : scoped_to

    LOCATIONS ||--o{ USER_SITE_ASSIGNMENTS : site_scope

    TEAMS ||--o{ TEAM_LOCATION_SCOPES : scoped_to

    LOCATIONS ||--o{ TEAM_LOCATION_SCOPES : location_scope

    USERS ||--o{ USER_SKILLS : has

    SKILLS ||--o{ USER_SKILLS : qualifies

    TEAMS ||--o{ TEAM_SKILLS : has

    SKILLS ||--o{ TEAM_SKILLS : capability

    USERS ||--o{ USER_CERTIFICATIONS : holds

    CERTIFICATION_TYPES o|--o{ USER_CERTIFICATIONS : classifies

    USERS ||--o{ USER_NOTIFICATION_PREFERENCES : configures

    ORGANIZATIONS {

        uuid id PK

        string organization_code UK

        string name

    }

    USERS {

        uuid id PK

        uuid organization_id FK

        string user_code UK

        string full_name

        string normalized_email UK

        string status

    }

    ROLES {

        uuid id PK

        string code UK

        string role_type

        boolean is_active

    }

    PERMISSIONS {

        uuid id PK

        string code UK

        string module_code

        string resource_code

        string action_code

    }

    USER_ROLES {

        uuid user_id PK,FK

        uuid role_id PK,FK

    }

    ROLE_PERMISSIONS {

        uuid role_id PK,FK

        uuid permission_id PK,FK

    }

    TEAMS {

        uuid id PK

        uuid organization_id FK

        uuid department_id FK

        string team_code

        string name

        string status

        boolean is_escalation_team

    }

    TEAM_MEMBERSHIPS {

        uuid team_id PK,FK

        uuid user_id PK,FK

        string membership_type

    }

    DEPARTMENTS {

        uuid id PK

        uuid organization_id FK

        string department_code

        string name

    }

    SHIFTS {

        uuid id PK

        uuid department_id FK

        string shift_code

        time start_time

        time end_time

    }

    LOCATIONS {

        uuid id PK

        uuid parent_location_id FK

        string location_code

        string location_type

    }

    USER_SITE_ASSIGNMENTS {

        uuid user_id PK,FK

        uuid site_location_id PK,FK

    }

    TEAM_LOCATION_SCOPES {

        uuid team_id PK,FK

        uuid location_id PK,FK

    }

    SKILLS {

        uuid id PK

        string code UK

        string name

    }

    USER_SKILLS {

        uuid user_id PK,FK

        uuid skill_id PK,FK

    }

    TEAM_SKILLS {

        uuid team_id PK,FK

        uuid skill_id PK,FK

    }

    CERTIFICATION_TYPES {

        uuid id PK

        string code UK

        string name

    }

    USER_CERTIFICATIONS {

        uuid id PK

        uuid user_id FK

        uuid certification_type_id FK

        date expires_at

        string verification_status

    }

    USER_NOTIFICATION_PREFERENCES {

        uuid id PK

        uuid user_id FK

        string event_category

        string channel_code

        boolean is_enabled

    }

```

The diagram is conceptual; include or omit shared tables according to the approved Organization, RBAC, Location, and file-storage schemas. It intentionally shows no separate `SITES` entity.

### 10.2 Team assignment context for maintenance

```mermaid

flowchart LR

    D[Department] --> T[Team]

    U[User] --> M[Team Membership]

    T --> M

    T --> S[Team Site / Location Scope]

    S --> L[Shared Location Hierarchy]

    T --> WO[Work Order Assignment]

    U --> WO

    T --> PM[PM Schedule Assignment]

    T --> AS[Asset Responsibility]

    T --> N[Notification / Escalation Routing]

```

Work Order Assignment, PM Schedule Assignment, and Asset Responsibility are owned by their respective feature schemas/modules; this diagram illustrates references, not a proposal to store every relationship in the Teams tables.

---

## 11. Backend architecture (FastAPI)

Keep the modules within `main-backend/app/modules/` instead of creating separate microservices for Users or Teams.

```text

main-backend/

└── app/

    ├── core/

    │   ├── config.py

    │   ├── security.py

    │   ├── logging.py

    │   └── exceptions.py

    ├── database/

    │   ├── base.py

    │   ├── session.py

    │   └── transaction.py

    ├── api/

    │   ├── dependencies.py

    │   └── router.py

    ├── modules/

    │   ├── users/

    │   │   ├── models.py

    │   │   ├── schemas.py

    │   │   ├── repository.py

    │   │   ├── service.py

    │   │   ├── router.py

    │   │   ├── dependencies.py

    │   │   ├── events.py

    │   │   └── exceptions.py

    │   ├── teams/

    │   │   ├── models.py

    │   │   ├── schemas.py

    │   │   ├── repository.py

    │   │   ├── service.py

    │   │   ├── router.py

    │   │   ├── policies.py

    │   │   ├── events.py

    │   │   └── exceptions.py

    │   ├── departments/

    │   ├── shifts/

    │   ├── skills/

    │   ├── certifications/

    │   ├── identity/

    │   └── access_control/

    ├── integrations/

    │   ├── notifications/

    │   └── file_storage/

    └── events/

        ├── publisher.py

        └── handlers/

```

### Backend responsibility boundaries

- **Router:** HTTP input/output and dependency wiring; no complicated business rules.

- **Schema:** Pydantic request/response validation.

- **Service:** Business rules, authorization orchestration, and transaction boundaries.

- **Repository:** Database queries and persistence.

- **Policies:** Team lead, membership, scope, and assignment rules specific to the module.

- **Events:** Publish domain events such as `user.invited`, `user.activated`, `user.role_changed`, `team.created`, `team.membership_changed`, and `team.escalation_configuration_changed` using the agreed RabbitMQ/event architecture where asynchronous consumers need them.

- **Access control:** Reuse the shared RBAC and permission evaluation service. Do not create a second permission system for Users/Teams.

### Example user invitation service flow

```mermaid

sequenceDiagram

    actor Initiator as Authorized Admin or Manager

    participant Web as React Frontend

    participant API as FastAPI Core

    participant Auth as RBAC/Auth Service

    participant DB as PostgreSQL

    participant MQ as RabbitMQ

    participant Notify as Notification Service

    Initiator->>Web: Submit invitation and role/team assignments

    Web->>API: POST /api/v1/users/invitations

    API->>Auth: Validate users.invite and users.assign_roles

    Auth-->>API: Authorization result

    API->>DB: Begin transaction; create invited user, role grants, memberships and token hash

    API->>DB: Commit transaction

    API->>MQ: Publish user.invited via outbox/event publisher

    MQ-->>Notify: Deliver invitation event

    Notify-->>Initiator: Invitation dispatch result/notification

    API-->>Web: Return created user code and invitation status

```

Implementation note: use a transactional outbox or an equivalent reliable publication approach so a database commit cannot silently lose the event. The notification service must not receive the raw invitation token unless the delivery design specifically requires it; if it does, protect the secret and avoid logging it. An invitation URL/token must be generated and handled as a one-time secret.

---

## 12. Frontend architecture (React + TypeScript)

User and Team features belong in separate feature folders. Shared role-selection controls, person selectors, team selectors, site/location selectors, and status badges should live in shared/common components when they are genuinely reused.

```text

web-frontend/src/

├── features/

│   ├── users/

│   │   ├── api/

│   │   │   ├── users.api.ts

│   │   │   └── users.keys.ts

│   │   ├── components/

│   │   │   ├── UserForm.tsx

│   │   │   ├── UserRoleSelector.tsx

│   │   │   ├── UserTeamSelector.tsx

│   │   │   ├── UserScopeSelector.tsx

│   │   │   ├── UserStatusBadge.tsx

│   │   │   └── CertificationEditor.tsx

│   │   ├── hooks/

│   │   ├── pages/

│   │   │   ├── UsersListPage.tsx

│   │   │   ├── UserDetailsPage.tsx

│   │   │   └── InviteUserPage.tsx

│   │   ├── schemas/

│   │   ├── types/

│   │   └── utils/

│   ├── teams/

│   │   ├── api/

│   │   ├── components/

│   │   │   ├── TeamForm.tsx

│   │   │   ├── TeamMembersEditor.tsx

│   │   │   ├── TeamLeadSelector.tsx

│   │   │   ├── TeamScopeSelector.tsx

│   │   │   └── TeamEscalationSettings.tsx

│   │   ├── hooks/

│   │   ├── pages/

│   │   ├── schemas/

│   │   └── types/

│   ├── departments/

│   ├── shifts/

│   ├── skills/

│   └── certifications/

├── components/

│   ├── ui/

│   └── common/

│       ├── PersonCombobox.tsx

│       ├── TeamCombobox.tsx

│       ├── DepartmentSelect.tsx

│       ├── LocationTreeSelect.tsx

│       └── EmptyState.tsx

└── lib/

    ├── axios/

    ├── query/

    └── authorization/

```

### Frontend rules

- Use React Hook Form + Zod for user/team forms.

- Use TanStack Query for server data, caching, and invalidation.

- Use Zustand for UI-only state; do not mirror server entities into it unnecessarily.

- Use the central Axios client and common error handling.

- Hide or disable actions based on effective permissions for usability, but rely on backend authorization for security.

- When roles, teams, or permissions change, invalidate affected queries and refresh relevant bootstrap/authorization state.

- Do not show a huge permission matrix on Create User. Link to Roles & Permissions for role management.

- The User Role selector only lists roles the acting user may assign: Admin can provision Manager; Manager can assign Supervisor, Operator/Technician and approved operational custom roles.

- Show a warning before removing a user from a team if it affects active assignments or an active workflow task.

---

## 13. API outline

These are proposed REST endpoints; names should be aligned with the main API naming convention before implementation.

### Users

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/users` | List/filter users by status, role, department, team, and permitted scope. |
| `POST` | `/api/v1/users/invitations` | Provision an invited user and send/create invitation. |
| `GET` | `/api/v1/users/{user_id}` | Retrieve a user within authorized scope. |
| `PATCH` | `/api/v1/users/{user_id}` | Update profile and organizational assignments. |
| `PATCH` | `/api/v1/users/{user_id}/roles` | Update role assignments with authorization checks. |
| `PATCH` | `/api/v1/users/{user_id}/status` | Suspend, disable, or reactivate a permitted user. |
| `POST` | `/api/v1/users/invitations/{invitation_id}/resend` | Reissue an invitation and invalidate the previous token. |
| `POST` | `/api/v1/users/invitations/{invitation_id}/revoke` | Revoke an invitation. |
| `POST` | `/api/v1/invitations/accept` | Accept an invitation using a valid one-time token. |
| `GET` | `/api/v1/users/{user_id}/certifications` | List qualifications within scope. |
| `POST` | `/api/v1/users/{user_id}/certifications` | Add a certification record. |
| `GET` | `/api/v1/users/{user_id}/notification-preferences` | Get supported channel preferences. |
| `PATCH` | `/api/v1/users/{user_id}/notification-preferences` | Update the user's own preferences or an authorized administrator's supported settings. |

### Teams

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/teams` | List/filter teams. |
| `POST` | `/api/v1/teams` | Create a team. |
| `GET` | `/api/v1/teams/{team_id}` | Get team details and permitted memberships. |
| `PATCH` | `/api/v1/teams/{team_id}` | Update team information and scope. |
| `PATCH` | `/api/v1/teams/{team_id}/status` | Activate/deactivate/archive according to policy. |
| `PUT` | `/api/v1/teams/{team_id}/members` | Replace membership set, or use dedicated add/remove endpoints if preferred. |
| `POST` | `/api/v1/teams/{team_id}/members` | Add a member. |
| `DELETE` | `/api/v1/teams/{team_id}/members/{user_id}` | Remove a member subject to active-assignment safeguards. |
| `PUT` | `/api/v1/teams/{team_id}/lead` | Set/replace the team lead; lead must be a member. |
| `PUT` | `/api/v1/teams/{team_id}/skills` | Configure team skills. |
| `PUT` | `/api/v1/teams/{team_id}/location-scopes` | Configure supported location/site scope. |
| `PATCH` | `/api/v1/teams/{team_id}/escalation-settings` | Configure whether/how the team participates in escalation policy. |

### Departments, shifts, roles, and permissions

Use the agreed existing routers for Departments, Shifts, Roles & Permissions, Locations, and file storage. Do not duplicate their APIs inside Users or Teams. All endpoints must use central authentication and permission dependencies.

---

## 14. Authorization and business rules

Every protected request must verify:

1. The caller is authenticated and account status is `ACTIVE`.

2. The required product module is enabled for the installation, where relevant.

3. The caller has the requested permission.

4. The target user/team and supplied references are within the caller's permitted organization/resource scope.

5. Role assignments are assignable by the caller; the caller cannot self-elevate.

6. The operation respects business invariants (for example, a lead must be a member and an inactive team is not used for new assignments).

7. Sensitive actions are audited.

Examples of permissions may include:

- `users.read`, `users.invite`, `users.update`, `users.suspend`, `users.assign_roles`

- `teams.read`, `teams.create`, `teams.update`, `teams.manage_members`, `teams.manage_scope`

- `departments.read`, `departments.manage`

- `shifts.read`, `shifts.manage`

- `skills.read`, `skills.manage`

- `certifications.read`, `certifications.manage`

These codes are illustrative. Final codes must come from the canonical permission catalogue in the Roles & Permissions spec. Do not silently create competing permission naming schemes in each module.

---

## 15. Events and integration points

Publish events when other services need to react to changes. Event consumers must be idempotent.

| Event | Producer | Possible consumers |
|---|---|---|
| `user.invited` | Core Users | Notification Service |
| `user.activated` | Core Users/Identity | Notification Service, audit/analytics handlers |
| `user.status_changed` | Core Users | Notification Service, cache invalidation/authorization consumers |
| `user.role_changed` | Core Users / RBAC | Audit and authorization cache invalidation |
| `user.team_membership_changed` | Core Users/Teams | Assignment selectors, reporting, notifications as needed |
| `team.created` | Core Teams | Audit/notifications when configured |
| `team.updated` | Core Teams | Cache invalidation, audit consumers |
| `team.escalation_configuration_changed` | Core Teams | Notification & Escalation Service |
| `user.certification_expiring` | Scheduled certification monitor | Notification Service |

Use RabbitMQ for asynchronous events as already selected for the platform. For events that must not be lost after a database commit, use a transactional outbox or equivalent reliable publication mechanism. Do not make non-critical notification delivery part of a long database transaction.

### Work Order / PM relationships

- Work Orders may be assigned to an individual, a team, a department, and/or a vendor according to the approved Work Order model.

- PM schedules may store a default responsible team/user. At occurrence generation, the PM service requests a Work Order from Core and passes assignment defaults through the agreed contract.

- Removing a user from a team must not silently remove that user from historical Work Order execution records.

- The workflow engine routes tasks by stable role/team/user references, then checks the active permissions at action time.

- An escalation team is a routing target; the actual escalation timing and behavior remain in Notification & Escalation configuration.

---

## 16. Validation and edge cases

### User creation / invitation

- Reject duplicate normalized email addresses.

- Validate employee ID uniqueness if the installation's chosen policy requires it.

- Reject assigning an inactive/non-assignable role.

- Reject role assignments the acting user cannot grant; Manager must never be able to assign Admin or change role-permission grants.

- Reject site/location assignments outside the actor's permitted scope.

- Invitation tokens must be random, one-time, expiring, stored hashed, and invalidated on resend/revoke.

- Do not store invitation passwords in plaintext; do not log passwords or raw tokens.

- An invitation acceptance must not allow the invitee to select a different role.

- If email delivery is unavailable, use a documented controlled local activation method; never reveal a permanent plaintext password through an insecure channel.

- When suspending/disabling an account, invalidate/revoke relevant sessions or refresh tokens according to the authentication policy.

### Team management

- Team code and normalized name must be unique within the organization.

- A team lead must be a member; at most one lead per team in V1.

- If the team lead is removed from the team, choose a new lead or clear the lead designation in the same transaction.

- A team cannot be selected for new assignments when inactive/archived.

- Do not physically delete a team referenced by historical records; deactivate/archive it instead.

- Before removing members or deactivating a team, surface active Work Orders/workflow tasks that may be affected and require a defined reassignment policy.

- Validate the location type for site assignments using the Location module's published rules.

### Skills and certifications

- Expiry date cannot precede issue date where both are supplied.

- Expired/invalid certification status must be apparent in the UI.

- Certification validity only blocks an assignment when a configured business policy requires that certification.

- Skills/certifications do not grant authorization by themselves.

---

## 17. Audit requirements

Record at least:

- User created/invited, invitation resent/revoked/accepted.

- User activated, suspended, disabled, or reactivated.

- Role assigned or removed.

- Department, team, site scope, or shift changed.

- Team created, updated, deactivated, or archived.

- Team member added/removed and lead changed.

- Escalation settings changed.

- Skills/certifications added, verified, updated, or expired where meaningful.

- Notification preferences changed where the audit policy requires it.

Audit records should include actor, target record, action, timestamp, and applicable request/correlation ID. Do not store passwords, raw invitation tokens, refresh tokens, or other secrets in audit payloads.

---

## 18. Acceptance criteria

### Users

1. An authorized Admin can provision/invite a Manager; an authorized Manager can create invitations for operational users within their assignable-role policy.

2. The system generates a stable unique User Code.

3. The invitee cannot alter the role selected by the inviter during acceptance.

4. Email, in-app, and push preferences are represented separately; unavailable channels do not pretend to deliver.

5. A user can belong to multiple teams without duplicate memberships.

6. Role changes affect effective authorization promptly.

7. Disabled/suspended users cannot perform protected operations, and relevant sessions are revoked according to policy.

8. User historical references remain valid after deactivation.

9. Approver capability is derived from permissions/policies; no separate `Approver` role is required.

10. Average MTTR is not manually entered on the User form.

### Teams

1. An authorized Manager can create, update, activate, deactivate, and archive operational teams within their scope.

2. Team codes and names are unique within the organization according to the selected normalization policy.

3. Team membership is many-to-many.

4. A team has at most one designated lead, and the lead is a member.

5. Team membership alone does not grant new RBAC permissions.

6. Team scope references the shared Location hierarchy.

7. Inactive teams cannot be selected for new assignments, but historical assignments remain viewable within authorized scope.

8. Escalation-team configuration connects to notification/workflow policy rather than acting as a standalone, implicit escalation engine.

### Security and integration

1. APIs enforce permissions and scope server-side.

2. User/role/team changes are auditable.

3. Changes are committed transactionally where multiple related records must remain consistent.

4. Events required by downstream services are reliably published and safely retried.

5. Work Order, PM, Asset, and Notification modules reference these records through defined relationships/contracts rather than duplicating users or teams.

---

## 19. Recommended implementation sequence

1. Align `users`, `roles`, `permissions`, `user_roles`, invitation/session tables with the already approved Identity/RBAC schema.

2. Implement user invitation and activation using the existing authentication lifecycle.

3. Implement user list/detail/edit/status endpoints with backend permission enforcement.

4. Implement Departments and Shifts using the shared organizational tables.

5. Implement Teams and many-to-many team memberships, including lead constraints.

6. Implement user/site and team/location scope assignment using the shared Location hierarchy.

7. Add skills and certification catalogue/assignment if needed for initial Work Order assignment rules; otherwise keep advanced verification for a later increment.

8. Implement notification preferences and integrate invitation/certification events with RabbitMQ/Notification Service.

9. Build User Management and Team Management React screens using React Hook Form + Zod, TanStack Query, and the shared Axios client.

10. Integrate user/team selectors into Work Requests, Work Orders, PM Schedules, Assets, and the configurable Work Order workflow.

11. Add migration, permission, concurrency, invitation-token, assignment, and regression tests.

---

## 20. Decisions to confirm before Alembic migrations

The baseline is recommended, but confirm these details against the remaining module specs before freezing the physical schema:

1. Whether employee IDs are unique for the entire installation or only when supplied within a defined department/site.

2. Whether a user has exactly one default shift in V1 or requires effective-dated shift assignments immediately.

3. Whether a team must always have a lead or may temporarily have none.

4. Whether each user has one default department in V1 or needs multiple department memberships.

5. Which `Location` type represents the site/root referenced by user and team scope.

6. Whether the Asset Group concept has its own V1 entity; do not implement one solely because the reference form mentioned it.

7. Which certification verification and expiry policies must block assignment versus only display warnings.

8. Whether user preferences are per event category/channel at V1 or simpler channel-level toggles are sufficient.

9. Whether profile photo/document references use the generic PostgreSQL-backed file-content model from the technology stack.

10. The final canonical permission codes and which roles are allowed to manage each type of user/role/team.

Until these are confirmed, treat column types/names as a proposed baseline and implement schema changes through Alembic migrations—not ad hoc production SQL.

---

## 21. Final V1 design summary

- User creation is identity + account provisioning + organizational assignment; role permissions remain in the RBAC module.

- Built-in roles are Admin, Manager, Supervisor, and Operator/Technician. Admin manages custom role definitions and permission grants through Roles & Permissions; Manager assigns only authorized operational roles.

- A user can belong to multiple teams. Team membership is operational grouping, not permission inheritance.

- Departments and Shifts are separate shared entities.

- Site and location assignments reuse the Location hierarchy.

- Skills support assignment suitability; certifications can support policy-based qualification checks.

- Notification preferences are stored separately from delivery attempts and escalation execution, which belong to the Notification Service.

- Average MTTR is calculated, not entered.

- Team lead is represented once through membership to avoid inconsistent duplicate fields.

- Historical user/team references are retained; disable/deactivate/archive instead of deleting records used by history.

- The same Core User and Team records are reused across Work Orders, PM Schedules, Assets, Inspections, Notifications, and workflow routing.

**Implementation principle:** Keep Users & Teams as clean Core modules, reuse the existing Identity/RBAC/Organization/Location schemas, and expose stable APIs to the rest of the CMMS. Do not duplicate authentication, permissions, departments, shifts, locations, or notification execution inside these modules.

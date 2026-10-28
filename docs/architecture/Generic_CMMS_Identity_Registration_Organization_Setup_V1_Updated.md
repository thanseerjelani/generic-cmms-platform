# Generic CMMS — Identity, Registration, Organization Setup & User Management

**Status:** Recommended V1 design baseline

**Deployment:** Independent on-premises installation per customer

**Owner module:** main-backend → core schema

**Authentication:** Local email/password credentials only for V1; Google OAuth deferred

**Built-in roles:** Admin, Manager, Supervisor, Operator/Technician

> **Diagrams and SQL:** Workflow diagrams are provided as Mermaid source blocks (rendered by GitHub and other Mermaid-enabled Markdown viewers), with PNG fallbacks in the adjacent `media/` folder. Keep the Markdown file and `media/` folder together. The SQL reference is also available as a separate `.sql` file.

## 1. Decisions to lock

1.  The user account is created **before** the organization, following the desired registration sequence.

2.  During first-run setup, the first registered user is automatically given the built-in Admin role. There is no separate Owner role or Owner designation.

3.  The initial user is temporarily in SETUP_PENDING status and cannot access normal CMMS features.

4.  After registration, the user completes the Organization Setup wizard.

5.  Organization creation, linking the initial user to the organization, activation, and completion of setup happen as one logical transaction.

6.  One installation contains one customer organization in V1. Operational tables do not require a tenant_id.

7.  After setup completes, public self-registration is disabled. An authorized Admin provisions Manager accounts; Managers provision Supervisor, Operator/Technician, and only those operational custom roles they are permitted to assign. Invitees never choose their own roles.

8.  The registration screen may visually retain a Role field to match the reference UX, but during first-run it must be fixed to Admin or display Admin (assigned automatically) and be non-editable. Allowing the first registrant to select Supervisor/Operator would leave nobody authorized to complete organization setup and may create an unsafe bootstrap path.

9.  V1 uses local email/password authentication only. Google sign-up, Google OAuth, and external identity-provider integrations are deferred; no Google sign-in buttons or provider callback endpoints are included in V1.

10.  The built-in responsibility hierarchy is Admin → Manager → Supervisor → Operator/Technician. This is an organizational responsibility hierarchy, not implicit permission inheritance; the backend still evaluates explicit role-permission grants and data scope.

11.  Admin owns organization/system configuration. Manager owns day-to-day operational management. Admin has a narrow provisioning exception to create/invite the first Manager account(s); Manager can manage operational users and teams but cannot change organization/workflow/system configuration or role-permission definitions.

12. IDs used for database relationships are UUIDs. Human-readable Organization Code and User Code are separate, stable, unique display identifiers.

### Built-in role responsibility hierarchy and boundary

The organizational responsibility order is **Admin → Manager → Supervisor → Operator/Technician**. This expresses decision-making responsibility; it does not mean the roles automatically inherit every permission from the role above or below them. All access is implemented with explicit permission grants and resource-scope checks.

| Built-in role | Primary responsibility | Permitted responsibility boundary |
|---|---|---|
| `ADMIN` | Organization and platform configuration | Manage organization profile/settings, workflow definitions/nodes/transitions, configuration policies, module/deployment settings, role definitions and permission grants. May invite/provision the first Manager account(s) so operational management can start. Does not automatically receive routine Work Order, asset, or PM execution permissions. |
| `MANAGER` | Day-to-day operational management | Manage operational users and teams within assignable-role rules; oversee operational modules, assets, locations, requests, Work Orders, procedures, checklists and PM schedules as granted. Cannot edit organization/system configuration, workflow definitions/nodes, module entitlements, or role-permission definitions. |
| `SUPERVISOR` | Team-level maintenance execution and control | Review and triage requests, assign/coordinate work, verify or approve work where explicitly permitted, and operate within team/site/resource scope. Cannot change organization/workflow/system configuration. |
| `OPERATOR_TECHNICIAN` | Front-line execution | Perform assigned work, complete procedures/checklists, record readings/evidence, and submit Work Requests. Cannot manage roles, users, teams, or configuration unless a specific additional permission is intentionally granted. |

Managers may create/invite operational users only for roles they are allowed to assign. Admin is the authority for custom-role definitions and permission grants. The first-run sequence remains unchanged: the first registered user is automatically assigned `ADMIN`, remains setup-pending, and completes organization setup before normal access. The first Manager is provisioned after setup.

## 2. End-to-end first-run flow

Install CMMS and initialize database

↓

Create built-in roles/permissions and installation_setup row

↓

↓

Create Account: collect initial admin identity and credential

↓

Create User (status=SETUP_PENDING, organization_id=NULL)

↓

Generate User Code; assign built-in Admin role automatically

↓

Set installation state to ADMIN_CREATED

↓

Organization Setup — Step 1: Organization Information

↓

Organization Setup — Step 2: Additional Details

↓

Create Organization + initial organization settings

↓

Link first user to organization + activate the user

↓

Mark installation setup COMPLETED and disable bootstrap registration

↓

Normal sign-in → Admin dashboard

### Bootstrap recovery

If the installer or administrator closes the browser after the account is created but before the organization is created, the user remains SETUP_PENDING. A secure setup-resume route must return this account only to the unfinished wizard—not to normal CMMS routes. The initial Admin must authenticate with the local credentials created during registration to resume setup. Do not leave an unauthenticated, indefinitely usable setup endpoint open, and do not allow a second initial admin to race the first.

## 3. Entry screen

**Heading:** Get Started

**Subtitle:** Sign in to your CMMS platform

**Actions:** Sign In and Create Account (only while first-run setup is available).

### State-dependent behavior

- NOT_STARTED: allow only the first-run local registration path.

- ADMIN_CREATED: allow only the setup-pending initial admin to resume Organization Setup. Do not allow another initial account to be registered.

- COMPLETED: Sign In is normal. Create Account must route to an invitation/activation path or be hidden; unrestricted public account creation is disabled for this single-organization on-prem installation.

## 4. Create Account form — first-run

Fields based on the observed registration screen:

| **Field**            | **Required?**        | **Behavior**                                                                                                      |
|----------------------|----------------------|-------------------------------------------------------------------------------------------------------------------|
| Full Name            | Yes                  | Trim whitespace; preserve the person's chosen display name.                                                       |
| Email Address        | Yes                  | Normalize for comparison; enforce uniqueness within this installation.                                            |
| Role                 | UI may display       | Fixed to Admin during first-run. Do not accept a client-supplied alternate role from the API.                     |
| Password             | For V1 local signup     | Validate server-side and store only a password hash (recommended Argon2id).                                       |
| Confirm Password     | Yes for V1 local signup | Client-side equality check plus server-side request validation where applicable. Never store it.                  |
| Remember me          | Optional             | Controls session persistence/duration; it is not a permanent profile attribute.                                   |

### Initial account creation behavior

1.  Verify installation setup is still NOT_STARTED under a database transaction/lock.

2.  Validate the request and verify the email is not already registered.

3.  Create core.users with a generated user_code, organization_id = NULL, status SETUP_PENDING, and no normal-access session.

4.  Create a local auth identity with an Argon2id password hash. V1 does not create external-provider identities.

5.  Assign the built-in ADMIN role in core.user_roles automatically.

6.  Store the initial user ID in core.installation_setup; change state to ADMIN_CREATED.

7.  Issue a restricted setup session or one-time resume token that can access only Organization Setup endpoints.

The role is assigned at initial account creation, even though the organization does not exist yet, because the user-to-role relationship is independent of organization linkage in this single-installation design.

## 5. V1 authentication scope

V1 uses local email/password authentication only. Google OAuth, Google signup, external identity-provider linking, provider callback routes, and Google-only account states are deferred. Do not render Google sign-in buttons or expose OAuth setup/callback endpoints in V1. If an external identity provider is added later, design it as a separate change with reviewed account-linking, verified-email, recovery, and authorization rules.

The local identity stores a password hash only; raw passwords and confirmation values must never be persisted or logged.

## 6. Organization Setup Wizard

### Step 1 — Organization Information

| **Field**         | **Required?** | **Notes**                                                                                           |
|-------------------|---------------|-----------------------------------------------------------------------------------------------------|
| Organization Name | Yes           | Maximum 100 characters.                                                                             |
| Industry          | Yes           | Examples: Manufacturing, Healthcare, Energy, Cement, Automotive, Other. Keep the list configurable. |
| Country           | Yes           | Choose country code from a controlled list.                                                         |
| Organization Type | Yes           | Default Company; other types may be added if justified.                                             |
| Website           | No            | Validate URL if supplied.                                                                           |

Actions: Back / Next Step.

### Step 2 — Additional Details

| **Field**                | **Required?**       | **Notes**                                                                                                                                          |
|--------------------------|---------------------|----------------------------------------------------------------------------------------------------------------------------------------------------|
| Address                  | No                  | Organization postal/site address. Detailed sites/locations are added later under Locations.                                                        |
| Timezone                 | No, but recommended | Default using server/browser configuration as a suggestion, then let the user confirm. Store an IANA name such as Asia/Kolkata, not only GMT+5:30. |
| Currency                 | No, but recommended | ISO 4217 code such as INR. Default from selected country, but allow confirmation.                                                                  |
| Estimated Team Size      | No                  | Suggested ranges such as 1-10, 11-50, 51-200, 201-500, 500+. This is an estimate, not the live user count.                                         |
| Organization Age (Years) | No                  | Non-negative integer; optional.                                                                                                                    |

Action: Create Organization.

### Finalization transaction

When the final button is submitted:

1.  Verify setup is still ADMIN_CREATED and the caller is the designated setup-pending initial Admin.

2.  Create core.organizations and generate organization_code.

3.  Create core.organization_settings with defaults (working days, location rules, work-order defaults, etc.).

4.  Update the initial user's organization_id, status to ACTIVE, and update timestamps.

5.  Store created_by_user_id on the Organization as the initial user.

6.  Add an audit event for organization creation and setup completion.

7.  Update core.installation_setup with organization ID and state COMPLETED.

8.  Commit all changes together. If any critical operation fails, roll back the transaction and keep setup resumable.

9.  Invalidate/consume the setup-only token and require a normal login, or securely upgrade the restricted session to a normal session after setup.

## 7. Generated identifiers

Use UUID primary keys for internal relationships and readable codes for UI display. Code format is a CMMS design proposal, not an assertion about Oxmaint's internal generator.

| **Identifier**    | **Proposed example** | **Rule**                                                                                   |
|-------------------|----------------------|--------------------------------------------------------------------------------------------|
| Organization ID   | UUID                 | Internal primary key, not shown by default.                                                |
| Organization Code | ORG-000001           | Unique, stable display code; generated by database sequence or collision-safe service.     |
| User ID           | UUID                 | Internal primary key.                                                                      |
| User Code         | USR-000001           | Unique, stable display code generated when the user row is created, including invitations. |
| Invitation ID     | UUID                 | Internal ID. Never expose token as the invitation ID.                                      |
| Session ID        | UUID                 | Internal session reference. Store refresh-token hashes, not raw tokens.                    |

Do not reuse codes after deletion. Codes are identifiers, not secrets or authorization credentials.

## 8. Organization page and profile details

### Organization Overview

Suggested display:

- Organization Name and logo

- Status: Active / Suspended

- Organization Code (e.g. ORG-000001)

- Address

- Industry

- Country

- Organization Type

- Website (if supplied)

- Currency

- Timezone

- Created date and Last Updated

- Estimated Team Size (setup estimate)

- Active Member Count (calculated from users; not manually stored as the actual count)

- Enabled Product Modules / License Status (read-only from entitlement/deployment configuration; not editable as a normal preference)

- Organization Audit Trail

Because this is an on-premises product, prefer Product License or Module Entitlements over a SaaS-style Subscription label unless subscriptions are actually part of your commercial model.

### Organization Settings

Use sections/tabs such as:

- General: organization defaults, timezone, currency, working days.

- Module Visibility: show/hide navigation for modules that are installed and entitled; this setting cannot unlock an unlicensed module.

- Maintenance: allowed Work Order types, default priority/duration, approval policies, unassigned-work policy.

- Asset & Location: mandatory site when creating assets, leaf-location selection behavior.

- Departments & Shifts: department CRUD and shift configuration.

- Teams: team records, leads, memberships, expertise and scope.

- Integrations: configured connectors such as OPC-UA/MQTT/email/push, as available.

- Security: organization-wide security policies, accessible only to permitted administrators.

Do not show settings for modules that are not available, except for an explanatory licensing/availability view if needed.

## 9. User Profile — Settings tabs

The referenced profile page has Profile, Security, Permissions, and Watching. Use the following CMMS interpretation.

### Profile tab

### Header summary

- Avatar/initials

- Full name

- Role: Admin

- Account status: Active

- Email

- Department (initially Not assigned until configured)

### Edit Profile fields

- Full Name

- Mobile Number

- Email Address

For V1, email may be read-only in the profile. If email change is later supported, implement a verification workflow and audit it rather than changing the login identifier silently.

### Preferences

- Email Notifications (when outbound email is configured)

- In-app Notifications

- Mobile Push Notifications (when the mobile app/device is registered)

- WhatsApp is out of V1 unless a supported integration is deliberately added.

### Account Information

- Role

- Status

- User Code

- Organization

- Department/team as applicable

- Member Since

- Last Updated

Member Since maps to the account creation/activation policy chosen by the product. Be consistent: for the initial admin, it may use the account creation timestamp; for invited users, use activation timestamp if the field is intended to mean actual membership start.

### Security tab

- Change Password: Current Password, New Password, Confirm New Password.

- Password policy text and server-side validation.

- Last session/last login context when available.

- Active sessions and revoke-session action where supported.

- Authentication audit trail: successful/failed login, password changes/resets, account activation, session revocation.

All V1 accounts use local credentials. A future external-identity integration must add an explicit account-linking and password-management design before it is enabled.

Security baseline: use a maintained Argon2id password-hashing library, rate-limit login/reset endpoints, require re-authentication for sensitive security changes, use one-time expiring hashed reset/activation tokens, and never log passwords or raw tokens. Support long passphrases and block common/compromised passwords; tune policy with the deployment's security requirements.

### Permissions tab

- Current role assignment(s)

- Effective permissions, grouped by module/resource/action

- Approver status, if the user has approval capability

- Scope: permitted site/location/department as supported

Approver status is a capability/permission—not a second role. The initial Admin can be granted the relevant approval permissions by the built-in Admin permission seed if that is the intended business policy.

### Watching tab

- Records the user follows/watches, such as Work Orders or assets (if the feature is implemented).

- Event/notification preferences for watched records.

- Clear/unwatch behavior.

Do not conflate watched-record subscriptions with global notification-channel preferences.

## 10. User provisioning: Admin bootstraps Manager; Manager provisions operational users

Authorized Admin or Manager signs in

↓

User Management → Add User / Invite User

↓

Enter name, email, mobile and employee code (if used)

↓

Role options depend on actor: Admin can provision Manager; Manager can assign Supervisor, Operator/Technician, and allowed operational custom roles

↓

Set department, team memberships, site/location scope, shift, skills/certifications as applicable

↓

Optionally grant approver capability if the actor is authorized and policy permits

↓

Backend checks actor permission, role assignability and all supplied scopes

↓

Create User row with status INVITED and generate User Code

↓

Create invitation with hashed, one-time, expiring token

↓

Email configured? ── Yes → send invitation link

└─ No → use controlled installer/admin activation flow; do not expose permanent plaintext password

↓

Invitee accepts → token validated and consumed → verifies invitation and sets a local password

↓

Set user status ACTIVE; record activation audit event

↓

User signs in and receives only permitted routes/actions

### User creation form

| **Section**         | **Fields**                                                                                 |
|---------------------|--------------------------------------------------------------------------------------------|
| Identity            | Full Name*, Email*, Mobile optional, Employee ID optional                                |
| Role                | Role*; initial user cannot edit their own role in the signup form after setup is complete |
| Organization Scope  | Department, permitted site/location scope where required                                   |
| Teams & Shifts      | Team membership(s), default shift where relevant                                           |
| Operational Profile | Skills, certifications, certification expiry dates where relevant                          |
| Approval            | Approver capability only when policy permits                                               |
| Activation          | Invitation email or controlled local activation; expiry and resend/revoke actions          |

The inviter chooses only from roles they are authorized to assign. Admin can provision Manager as the bootstrap exception. Manager may assign Supervisor, Operator/Technician and permitted operational custom roles, but cannot assign Admin or change role-permission definitions. A public registration request can never choose a role.

### Invitation states

PENDING → ACCEPTED → user ACTIVE; or PENDING → EXPIRED / REVOKED. Reissuing an invitation invalidates its older token. Store only a hash of the token.

## 11. Authorization evaluation order

For every protected backend request:

1.  Authenticate the caller and validate token/session.

2.  Confirm account status is ACTIVE.

3.  Determine whether the requested module is entitled and available for this installation.

4.  Check the user's permission for the requested action.

5.  Check resource scope (site/location/department/team/assignment) where relevant.

6.  Apply business rules and execute the operation.

7.  Audit sensitive actions.

Frontend route guards and hidden navigation are UX controls only. The backend must enforce the same rules for direct API requests.

## 12. Recommended data model

Core tables:

- core.installation_setup

- core.organizations

- core.organization_settings

- core.users

- core.auth_identities

- core.roles

- core.permissions

- core.role_permissions

- core.user_roles

- core.departments

- core.shifts

- core.teams

- core.team_memberships

- core.user_invitations

- core.user_sessions

- core.password_reset_tokens

- core.audit_logs

Relationship sketch:

installation_setup ──references──\\> initial Admin user

installation_setup ──references──\\> organization (after creation)

organizations 1 ── 1 organization_settings

organizations 1 ── many users (users.organization_id)

users many ── many roles (user_roles)

roles many ── many permissions (role_permissions)

users 1 ── many auth_identities

users 1 ── many user_sessions

organizations 1 ── many departments

organizations 1 ── many teams

users many ── many teams (team_memberships)

users 1 ── many user_invitations (for invited accounts)

users 1 ── many audit_logs (as actor)

## 13. API endpoint outline

### First-run setup

- GET /api/v1/setup/status — returns whether first-run setup is needed; no secret data.

- POST /api/v1/setup/register-admin — create the first pending Admin using local credentials.

-

-

- GET /api/v1/setup/organization — read setup wizard state for the setup-pending admin.

- POST /api/v1/setup/organization — create organization and finalize setup transactionally.

### Authentication

- POST /api/v1/auth/login

- POST /api/v1/auth/refresh

- POST /api/v1/auth/logout

- POST /api/v1/auth/password/change

- POST /api/v1/auth/password/forgot (when recovery path is configured)

- POST /api/v1/auth/password/reset

- GET /api/v1/auth/me

- GET /api/v1/bootstrap — current user, effective module availability and navigation/permission metadata.

### Organization and settings

- GET /api/v1/organization

- PATCH /api/v1/organization

- GET /api/v1/organization/settings

- PATCH /api/v1/organization/settings

- GET /api/v1/organization/audit

### Users, roles, teams

- GET /api/v1/users

- POST /api/v1/users/invitations

- POST /api/v1/users/invitations/{invitation_id}/resend

- POST /api/v1/users/invitations/{invitation_id}/revoke

- POST /api/v1/invitations/accept

- GET /api/v1/users/{user_id}

- PATCH /api/v1/users/{user_id}

- PATCH /api/v1/users/{user_id}/roles

- PATCH /api/v1/users/{user_id}/status

- GET /api/v1/roles

- GET /api/v1/permissions

- CRUD endpoints for departments, shifts and teams under their respective routers.

All endpoints must use normal authentication/authorization dependencies after setup. Setup endpoints must have stricter state-specific restrictions.

## 14. Acceptance criteria

1.  First local registration creates exactly one pending user and assigns ADMIN automatically.

2.  The first user cannot call normal CMMS APIs before organization setup completes.

3.  A second concurrent initial registration is rejected.

4.  Completing Organization Setup links and activates the initial Admin and completes installation state in one transaction.

5.  Re-opening setup after completion cannot create a second organization.

6.  Google signup and external identity providers are not available in V1; the local registration flow is the only bootstrap path.

7.  Public self-registration is not available after setup.

8.  A User Code is generated for initial, invited, and other provisioned user rows and remains stable.

9.  Inviter permissions are checked before assigning roles; an invitee cannot choose or elevate their role.

10. Invitation/reset tokens are one-time, expire, are stored hashed, and are revoked after use/reissue.

11. Admin, Manager, Supervisor, and Operator/Technician are built-in role codes; there is no separate Owner role.

12. Profile/account, authorization, and audit information are derived from backend records; the frontend never treats its local state as the authority.

## 15. Files to implement in sequence

1.  Role/permission seed data and installation_setup state handling.

2.  Local email/password registration and automatic Admin role assignment.

3.  Setup-pending restriction and secure wizard resume.

4.  Organization wizard and atomic finalization.

5.  Authentication, session lifecycle and /auth/me.

6.  Organization Overview and Settings.

7.  Profile/Security/Permissions/Watching tabs.

8.  Admin user invitation, activation and role assignment.

9.  Departments, shifts and teams.

10. Security, concurrency, migration, and integration tests.

## Workflow and relationship diagrams

Each diagram below includes editable Mermaid source. A PNG image fallback is kept immediately after each Mermaid block for Markdown viewers that do not render Mermaid.

**Create User → Assign Admin Role → Create Organization → Link User to Organization → Complete Setup.**

### 1. Complete initial registration and organization setup

```mermaid
flowchart TD
    A([CMMS installed at customer premises]) --> B[Initialize database and seed built-in roles and permissions]
    B --> C[Get Started: Sign In / Create Account]
    C --> D[Local registration: enter name, email, password]
    D --> E[Validate registration and lock first-run setup state]
    E --> F{Registration valid and setup NOT_STARTED?}
    F -- No --> C
    F -- Yes --> G[Create initial user]
    G --> H[Generate User Code]
    H --> I[Automatically assign Admin role]
    I --> J[Set status SETUP_PENDING; installation state ADMIN_CREATED]
    J --> K[Issue restricted setup session]
    K --> L[Organization Setup — Step 1: organization information]
    L --> M[Step 2: additional details]
    M --> N[Backend validates organization details and setup state]
    N --> O{Valid?}
    O -- No --> M
    O -- Yes --> P[Create organization and default settings]
    P --> Q[Link initial user to organization]
    Q --> R[Activate Admin and mark setup COMPLETED]
    R --> S[Disable initial registration]
    S --> T([Require normal sign-in / open application])
```

![Initial registration and organization setup workflow diagram](media/image1.png)

### 2. Organization setup and account activation

```mermaid

flowchart TD

    A([Setup-pending Admin]) --> B[Organization Setup — Step 1]

    B --> C[Organization name, industry, country, type, website]

    C --> D[Frontend validation]

    D --> E{Frontend valid?}

    E -- No --> B

    E -- Yes --> F[Step 2: additional details]

    F --> G[Address, timezone, currency, estimated team size, organization age]

    G --> H[Submit organization setup request]

    H --> I[Backend validates fields, setup state and caller]

    I --> J{Backend valid?}

    J -- No --> K[Return structured validation errors]

    K --> F

    J -- Yes --> L[Begin database transaction]

    L --> M[Create organization and organization settings]

    M --> N[Link initial Admin user and activate account]

    N --> O[Mark installation setup COMPLETED and record audit event]

    O --> P{Transaction succeeds?}

    P -- No --> Q[Rollback; keep setup resumable]

    Q --> F

    P -- Yes --> R[Consume setup-only session and finish setup]

```

![Organization setup and account activation workflow diagram]\(media/image2.png)

The organization creation, linking, activation, and completion state should be handled as one carefully controlled operation. If it fails, the application should preserve the pending setup state so you can safely resume rather than leave an unusable installation.

The organization code and user code are generated by the backend—not entered by the administrator.

### 3. Admin bootstraps Manager; Manager provisions operational users

```mermaid

flowchart TD

    A([Admin logs in]) --> B[Configuration / Access Setup]

    B --> C[Create / Invite Manager]

    C --> D[Enter name, email, phone and employee ID]

    D --> E[Assign built-in MANAGER role only]

    E --> F[Assign department, teams, site/location scope, shift and skills as needed]

    F --> G[Backend validates actor permissions and role assignability]

    G --> H{Authorized?}

    H -- No --> I[Reject operation and audit denial]

    H -- Yes --> J[Create user with INVITED status and generate User Code]

    J --> K[Create invitation with hashed, one-time, expiring token]

    K --> L{Email delivery configured?}

    L -- Yes --> M[Send invitation link]

    M --> N[Invitee accepts and verifies identity]

    N --> O[Set password or verify the invite and set a local password]

    L -- No --> P[Use controlled local activation flow]

    P --> Q[Require secure password setup / change]

    O --> R[Activate user and record audit event]

    Q --> R

    R --> S([User accesses only permitted features])

```

![Admin user creation and invitation workflow diagram]\(media/image3.png)

Once the initial setup is complete, the registration page must no longer be able to create another initial Admin account. New users are created through User Management by an authorized Admin.

The Admin can provision Manager accounts; Manager handles routine operational user creation. The backend should validate that the selected role is permitted and that the Admin has authority to assign it. A new user should not automatically receive Admin permissions.

### 4. How login, module configuration, and permissions work together

```mermaid

flowchart TD

    A([User opens CMMS]) --> B[Login]

    B --> C[Validate credentials or access token]

    C --> D{Account status ACTIVE?}

    D -- No --> E[Reject access]

    D -- Yes --> F[Load user and organization context]

    F --> G[Resolve entitled and deployed modules]

    G --> H[Load effective user permissions]

    H --> I[Build navigation and accessible routes]

    I --> J[User requests a feature / API operation]

    J --> K[Backend checks authentication and account status]

    K --> L[Check module entitlement and availability]

    L --> M[Check permission for the action]

    M --> N[Check resource, site, team or department scope]

    N --> O{All checks pass?}

    O -- No --> P[Return appropriate authorization error]

    O -- Yes --> Q[Execute business operation]

    Q --> R[Audit sensitive action]

```

![Login, module configuration, and authorization workflow diagram]\(media/image4.png)

For example, a customer with Core + PM sees the Core and PM navigation. When CBM is enabled, the CBM navigation becomes available to users who also have the relevant permissions. Hiding a menu item is only a UI behavior; the backend must enforce the same access rules.

### 5. User profile, generated codes, and security settings

```mermaid

flowchart TD

    A([User logs in]) --> B[My Account / Settings]

    B --> C[Profile]

    B --> D[Security]

    B --> E[Permissions]

    B --> F[Watching]

    C --> C1[View / edit permitted profile fields]

    C --> C2[View user code, role, status, department and organization]

    D --> D1[Change password]

    D --> D2[View last login and active sessions]

    D --> D3[View authentication audit trail]

    D1 --> D4[Verify current credential and validate new password]

    D4 --> D5[Update password hash and revoke applicable sessions]

    E --> E1[View roles, effective permissions, approver capability and scope]

    F --> F1[Manage watched records and watch preferences]

```

![User profile, security, and permissions settings diagram]\(media/image5.png)

An illustrative profile might display:

| **Field**         | **Example**                          |
|-------------------|--------------------------------------|
| User Code         | USR-000001                           |
| Role              | Admin                                |
| Status            | Active                               |
| Organization      | ABC Manufacturing                    |
| Organization Code | ORG-000001                           |
| Department        | Not assigned                         |
| Member Since      | Generated from account creation time |

These codes are readable identifiers for display and support. Use UUIDs as the underlying primary keys and enforce uniqueness on the generated codes. The actual code format can be finalized before implementation.

The complete journey is now: initial account registration, automatic Admin assignment, organization setup, normal login, dynamic module access, and ongoing user management through the Admin account.

### Database relationship diagram

```mermaid

erDiagram

    INSTALLATION_SETUP }o--o| USERS : initial_admin

    INSTALLATION_SETUP }o--o| ORGANIZATIONS : completed_organization

    ORGANIZATIONS ||--|| ORGANIZATION_SETTINGS : has

    ORGANIZATIONS ||--o{ USERS : contains

    USERS ||--o{ AUTH_IDENTITIES : authenticates_through

    USERS ||--o{ USER_SESSIONS : owns

    USERS ||--o{ USER_ROLES : assigned

    ROLES ||--o{ USER_ROLES : granted_to_users

    ROLES ||--o{ ROLE_PERMISSIONS : includes

    PERMISSIONS ||--o{ ROLE_PERMISSIONS : mapped_to_roles

    ORGANIZATIONS ||--o{ DEPARTMENTS : defines

    DEPARTMENTS o|--o{ SHIFTS : configures

    ORGANIZATIONS ||--o{ TEAMS : defines

    USERS ||--o{ TEAM_MEMBERSHIPS : joins

    TEAMS ||--o{ TEAM_MEMBERSHIPS : includes

    ORGANIZATIONS ||--o{ USER_INVITATIONS : scopes

    USERS ||--o{ USER_INVITATIONS : invited_account

    USERS ||--o{ AUDIT_LOGS : actor

```

![Identity and organization database relationship diagram]\(media/image6.png)

## PostgreSQL schema reference

The reference SQL is included below and also provided separately as [`CMMS_Identity_Organization_Schema_Reference.sql`]\(CMMS_Identity_Organization_Schema_Reference.sql). Review and implement through Alembic migrations before production use.

```sql

-- Generic CMMS Identity & Organization schema reference.

-- Architecture example only: review, adapt and implement via Alembic before production.

-- PostgreSQL 13+ recommended for gen_random_uuid().

CREATE SCHEMA IF NOT EXISTS core;

CREATE SEQUENCE IF NOT EXISTS core.organization_code_seq START WITH 1;

CREATE SEQUENCE IF NOT EXISTS core.user_code_seq START WITH 1;

CREATE TABLE IF NOT EXISTS core.roles (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    code VARCHAR(50) NOT NULL UNIQUE,

    name VARCHAR(100) NOT NULL,

    description TEXT,

    is_system BOOLEAN NOT NULL DEFAULT TRUE,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE TABLE IF NOT EXISTS core.permissions (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    code VARCHAR(120) NOT NULL UNIQUE,

    module_code VARCHAR(50) NOT NULL,

    resource_code VARCHAR(80) NOT NULL,

    action_code VARCHAR(50) NOT NULL,

    description TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE TABLE IF NOT EXISTS core.role_permissions (

    role_id UUID NOT NULL REFERENCES core.roles(id) ON DELETE CASCADE,

    permission_id UUID NOT NULL REFERENCES core.permissions(id) ON DELETE CASCADE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (role_id, permission_id)

);

CREATE TABLE IF NOT EXISTS core.organizations (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_code VARCHAR(24) NOT NULL UNIQUE DEFAULT ('ORG-' || lpad(nextval('core.organization_code_seq')::text, 6, '0')),

    name VARCHAR(100) NOT NULL,

    industry VARCHAR(100) NOT NULL,

    country_code CHAR(2) NOT NULL,

    organization_type VARCHAR(50) NOT NULL DEFAULT 'Company',

    website TEXT,

    address TEXT,

    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',

    currency_code CHAR(3) NOT NULL DEFAULT 'INR',

    estimated_team_size_range VARCHAR(20),

    organization_age_years INTEGER CHECK (organization_age_years IS NULL OR organization_age_years >= 0),

    logo_object_key TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),

    created_by_user_id UUID,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE TABLE IF NOT EXISTS core.users (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_code VARCHAR(24) NOT NULL UNIQUE DEFAULT ('USR-' || lpad(nextval('core.user_code_seq')::text, 6, '0')),

    organization_id UUID REFERENCES core.organizations(id) ON DELETE RESTRICT,

    full_name VARCHAR(150) NOT NULL,

    email VARCHAR(320) NOT NULL,

    normalized_email VARCHAR(320) NOT NULL,

    mobile_number VARCHAR(32),

    employee_id VARCHAR(80),

    department_id UUID,

    status VARCHAR(24) NOT NULL CHECK (status IN ('SETUP_PENDING', 'INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED')),

    force_password_change BOOLEAN NOT NULL DEFAULT FALSE,

    email_verified_at TIMESTAMPTZ,

    last_login_at TIMESTAMPTZ,

    activated_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT users_setup_org_state_ck CHECK (

        (status = 'SETUP_PENDING' AND organization_id IS NULL)

        OR (status <> 'SETUP_PENDING' AND organization_id IS NOT NULL)

    )

);

CREATE UNIQUE INDEX IF NOT EXISTS users_normalized_email_uq ON core.users(normalized_email);

CREATE INDEX IF NOT EXISTS users_org_status_idx ON core.users(organization_id, status);

ALTER TABLE core.organizations

    DROP CONSTRAINT IF EXISTS organizations_created_by_user_fk;

ALTER TABLE core.organizations

    ADD CONSTRAINT organizations_created_by_user_fk

    FOREIGN KEY (created_by_user_id) REFERENCES core.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS core.auth_identities (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,

    provider VARCHAR(20) NOT NULL CHECK (provider IN ('LOCAL')),

    provider_subject VARCHAR(255),

    password_hash TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    last_used_at TIMESTAMPTZ,

    CONSTRAINT auth_identity_provider_fields_ck CHECK (

        (provider = 'LOCAL' AND password_hash IS NOT NULL)

    ),

    UNIQUE (user_id, provider)

);

-- External identity-provider indexes are deferred with OAuth/OIDC support.

CREATE TABLE IF NOT EXISTS core.user_roles (

    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,

    role_id UUID NOT NULL REFERENCES core.roles(id) ON DELETE RESTRICT,

    assigned_by_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,

    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (user_id, role_id)

);

CREATE TABLE IF NOT EXISTS core.organization_settings (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL UNIQUE REFERENCES core.organizations(id) ON DELETE CASCADE,

    mandatory_site_for_assets BOOLEAN NOT NULL DEFAULT FALSE,

    only_allow_leaf_locations BOOLEAN NOT NULL DEFAULT FALSE,

    allow_unassigned_members_to_contribute_to_work_order BOOLEAN NOT NULL DEFAULT FALSE,

    working_days SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],

    default_work_order_priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',

    require_work_order_approval BOOLEAN NOT NULL DEFAULT FALSE,

    settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT org_settings_working_days_ck CHECK (working_days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[])

);

CREATE TABLE IF NOT EXISTS core.installation_setup (

    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton = TRUE),

    state VARCHAR(24) NOT NULL DEFAULT 'NOT_STARTED'

        CHECK (state IN ('NOT_STARTED', 'ADMIN_CREATED', 'COMPLETED')),

    initial_admin_user_id UUID REFERENCES core.users(id) ON DELETE RESTRICT,

    organization_id UUID REFERENCES core.organizations(id) ON DELETE RESTRICT,

    setup_started_at TIMESTAMPTZ,

    completed_at TIMESTAMPTZ,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT installation_state_refs_ck CHECK (

        (state = 'NOT_STARTED' AND initial_admin_user_id IS NULL AND organization_id IS NULL)

        OR (state = 'ADMIN_CREATED' AND initial_admin_user_id IS NOT NULL AND organization_id IS NULL)

        OR (state = 'COMPLETED' AND initial_admin_user_id IS NOT NULL AND organization_id IS NOT NULL)

    )

);

INSERT INTO core.installation_setup(singleton, state)

VALUES (TRUE, 'NOT_STARTED') ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS core.departments (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,

    department_code VARCHAR(40) NOT NULL,

    name VARCHAR(120) NOT NULL,

    description TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (organization_id, department_code),

    UNIQUE (organization_id, name)

);

ALTER TABLE core.users

    DROP CONSTRAINT IF EXISTS users_department_fk;

ALTER TABLE core.users

    ADD CONSTRAINT users_department_fk

    FOREIGN KEY (department_id) REFERENCES core.departments(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS core.shifts (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,

    department_id UUID REFERENCES core.departments(id) ON DELETE SET NULL,

    shift_code VARCHAR(40) NOT NULL,

    name VARCHAR(100) NOT NULL,

    start_time TIME NOT NULL,

    end_time TIME NOT NULL,

    crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,

    working_days SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],

    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),

    CONSTRAINT shifts_working_days_ck CHECK (working_days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (organization_id, shift_code)

);

CREATE TABLE IF NOT EXISTS core.teams (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,

    department_id UUID REFERENCES core.departments(id) ON DELETE SET NULL,

    team_code VARCHAR(40) NOT NULL,

    name VARCHAR(120) NOT NULL,

    description TEXT,

    team_lead_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (organization_id, team_code),

    UNIQUE (organization_id, name)

);

CREATE TABLE IF NOT EXISTS core.team_memberships (

    team_id UUID NOT NULL REFERENCES core.teams(id) ON DELETE CASCADE,

    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,

    membership_role VARCHAR(30) NOT NULL DEFAULT 'MEMBER' CHECK (membership_role IN ('LEAD', 'SUPERVISOR', 'MEMBER')),

    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (team_id, user_id)

);

CREATE TABLE IF NOT EXISTS core.user_invitations (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,

    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,

    invited_by_user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE RESTRICT,

    token_hash TEXT NOT NULL UNIQUE,

    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED')),

    expires_at TIMESTAMPTZ NOT NULL,

    accepted_at TIMESTAMPTZ,

    revoked_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE INDEX IF NOT EXISTS user_invitations_status_expiry_idx ON core.user_invitations(status, expires_at);

CREATE TABLE IF NOT EXISTS core.user_sessions (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,

    refresh_token_hash TEXT NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at TIMESTAMPTZ,

    ip_address INET,

    user_agent TEXT,

    last_seen_at TIMESTAMPTZ

);

CREATE INDEX IF NOT EXISTS user_sessions_user_active_idx ON core.user_sessions(user_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS core.password_reset_tokens (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,

    token_hash TEXT NOT NULL UNIQUE,

    expires_at TIMESTAMPTZ NOT NULL,

    used_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE TABLE IF NOT EXISTS core.audit_logs (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    actor_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,

    event_code VARCHAR(120) NOT NULL,

    target_type VARCHAR(80),

    target_id UUID,

    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    source_ip INET,

    user_agent TEXT,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb

);

CREATE INDEX IF NOT EXISTS audit_logs_occurred_at_idx ON core.audit_logs(occurred_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON core.audit_logs(actor_user_id, occurred_at DESC);

-- Minimal built-in roles. Permission rows and role-permission grants should be seeded

-- from version-controlled application policy data in a separate migration/seed step.

INSERT INTO core.roles(code, name, description, is_system)

VALUES
    ('ADMIN', 'Admin', 'Organization and system configuration; can provision the first Manager.', TRUE),
    ('MANAGER', 'Manager', 'Day-to-day operational management without configuration-policy privileges.', TRUE),
    ('SUPERVISOR', 'Supervisor', 'Supervises maintenance execution and assignments within scope.', TRUE),
    ('OPERATOR_TECHNICIAN', 'Operator/Technician', 'Performs assigned operational and maintenance work.', TRUE)
ON CONFLICT (code) DO NOTHING;

-- Operational cautions:

-- 1. Use Alembic migrations; do not run this reference script unreviewed in production.

-- 2. Initial setup handlers must lock installation_setup row and enforce allowed state transitions.

-- 3. The setup finalization transaction creates organization/settings, links the first user,

--    activates the user and marks setup completed atomically.

-- 4. All invitation/password-reset/refresh tokens are stored as hashes, never raw values.

-- 5. Add tenant-independent authorization checks for module entitlement and resource scope.

```

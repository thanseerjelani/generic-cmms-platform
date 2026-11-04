# Generic CMMS — Development Roadmap V1.3

**Product:** Generic Industrial Maintenance Platform (CMMS)  
**Revision:** V1.3 — Web UI design and Operator/Technician mobile milestone added  
**Revision date:** 2026-10-29  
**Primary implementation tool:** Antigravity  
**Deployment model:** Independent on-premises deployment per customer organization  
**Database:** Existing PostgreSQL database, managed through reviewed migrations  
**Current focus:** M6 — Production-quality web frontend foundation and identity screens

---

## 1. Purpose and roadmap changes

This roadmap preserves the approved Generic CMMS architecture and existing Identity & Access, Core, Inventory and PM sequencing, while clarifying the new web UI requirements and adding a dedicated mobile application milestone for Operators/Technicians.

### Changes in V1.3

1. **M6 is now a design-led web frontend milestone.** It includes the industrial SaaS design system, complete light and dark themes, split-screen registration, login, Organization Setup and recovery, reusable controlled form components, smooth transitions, the authenticated shell, permission-aware navigation, and the frontend for existing user/team/department/shift APIs.
2. **M7 includes frontend identity regression and integration coverage.** Backend security tests already implemented remain in place; add/complete the frontend and cross-flow checks without weakening backend controls.
3. **M8 backend APIs are already implemented.** Users, invitations, teams, departments, shifts and related role operations are exposed by the existing backend. M6 consumes these APIs; it must not reimplement their business logic.
4. **A dedicated Operator/Technician mobile app is added as M14**, after the Core Work Order engine provides the workflows needed by the mobile experience.
5. Inventory & Spare Parts shifts from M14 to **M15**. PM Schedule management, PM occurrence, PM-to-Work-Order integration, and release readiness shift to **M16–M19**.
6. CBM, PdM, Messaging/Collaboration and advanced predictive analytics remain deferred from this development target.

Milestone numbers are retained for completed work and for continuity with existing specifications. Because backend work was completed ahead of the deferred frontend, the actual execution order can differ from the numbered history. Use the status and dependency notes below rather than assuming every higher-numbered milestone is unfinished.

## 2. Goal and implementation approach

Build the system in reviewed milestones. For each active milestone:

1. Inspect the relevant architecture documents, source code and existing tests.
2. Write a concise implementation plan based on the real repository.
3. Implement only the approved scope.
4. Run the relevant tests, lint/type checks and build commands.
5. Review the diff for security, data integrity, regressions and scope creep.
6. Record actual results and remaining gaps before proceeding.

Do not ask Antigravity to generate the entire system in one prompt. Preserve the repository layout and use the latest approved architecture documents as the source of truth. Where specifications conflict, report the conflict rather than silently inventing behavior.

**Current next step:** complete M6 using the merged prompt titled “M6 — Generic CMMS: Production-Quality Frontend Foundation, Authentication, Registration, Organization Setup & Identity Screens”.

---

## 3. Current implementation status

Use this status table as the working baseline; update it only when the result is verified.

| Milestone | Scope | Current status |
|---|---|---|
| M0 | Read-only repository audit and architecture lock | Completed |
| M1 | Backend and migration foundation | Completed |
| M2 | Identity and RBAC schema | Completed |
| M3 | First-run registration and Organization Setup backend | Completed |
| M4 | Authentication lifecycle backend | Completed |
| M5 | Authorization and permission enforcement backend | Completed |
| M6 | Web frontend foundation and identity screens | **Next / in progress only when implementation starts** |
| M7 | Identity security and regression suite | Backend checks completed; frontend/integration coverage to be completed with M6 |
| M8 | Users, Teams and organization-foundation backend APIs | Backend implementation completed; UI is part of M6 |
| M9 | Locations | Pending |
| M10 | Assets | Pending |
| M11 | Procedures and Checklists | Pending |
| M12 | Work Requests | Pending |
| M13 | Core Work Order engine | Pending |
| M14 | Operator/Technician mobile app | **New; pending Core Work Order workflows** |
| M15 | Inventory & Spare Parts V1 | Pending |
| M16 | PM Schedule management | Pending |
| M17 | PM occurrence engine | Pending |
| M18 | PM-to-Work-Order integration | Pending |
| M19 | Integration and release readiness | Pending |

**Important:** endpoint checks in Swagger are useful, but they do not replace frontend integration tests, authorization tests, automated regression tests, or end-to-end tests.

---

## 4. Database preparation and migration rules

The PostgreSQL database already exists. Do not manually create every schema/table in pgAdmin. Use version-controlled Alembic migrations as the source of truth.

| Item | Required handling |
|---|---|
| PostgreSQL | Verify connectivity and active configuration before database operations |
| `core` schema | Managed by `main-backend` migrations |
| Identity and Core tables | Managed by reviewed `main-backend` migrations |
| `inventory` schema | Added through `main-backend` migrations when M15 is implemented |
| Inventory tables | Owned by the Inventory domain module in `main-backend`, not a separate service |
| `pm` schema | Managed by the separate `pm-scheduler` migration history |
| PM tables | Managed by `pm-scheduler` migrations |
| Schema changes | Add a new reviewed migration; never rewrite an applied migration to change history |
| Fresh installation | Apply each service's migrations in documented dependency order |

Preserve SQLAlchemy 2.x, Psycopg 3 and Alembic. Do not use `Base.metadata.create_all()` as the production schema-management strategy. Keep the separate migration configuration/history for `pm-scheduler`.

The target deployment is one independent installation/database per customer. Do not add `tenant_id` to operational tables to simulate shared multi-tenancy.

Before any future migration:

- Confirm the active database name, host, port and connection identity from configuration without printing secrets.
- Confirm the migration user has necessary permissions.
- Keep local secrets in `.env` or the established secret mechanism; `.env.example` contains placeholders only.
- Never commit or print passwords, signing keys, tokens or production connection strings.
- Use a safe development database/backup and review the migration before applying it.
- Do not mutate or reset the working database during M6 UI implementation.

---

## 5. Architecture and technology to preserve

Follow the repository's existing root structure. Do not rename, flatten or recreate it without a concrete reason and approval.

- **`web-frontend`:** React, TypeScript, Vite, React Router, Tailwind CSS v3, shadcn/ui, Lucide React, TanStack Query, Axios, React Hook Form and Zod.
- **`mobile-frontend`:** React Native + Expo; dedicated Operator/Technician app is M14.
- **`main-backend`:** FastAPI modular monolith for Identity & Access and Core Domain, including Inventory as a domain module.
- **`pm-scheduler`:** separate PM scheduling service with its own migration history.
- **PostgreSQL schemas:** `core` for identity/core records; `inventory` for Inventory-owned part, stock and transaction records; `pm` for PM-owned records according to the approved design.
- **RabbitMQ/outbox:** introduce when relevant domain events require it; do not delay early identity/frontend work without a concrete dependency.
- **Tests:** Pytest + HTTPX for backend; Vitest + React Testing Library for frontend; Playwright for important browser flows where practical; Expo-compatible tests for mobile where practical.

Prefer clear layers: routers for HTTP concerns, services for business rules, repositories/query code for persistence, Pydantic schemas for API contracts, centralized authorization dependencies and reusable typed frontend API/form/error/access patterns. Avoid duplicated business logic, route handlers that own complex business rules, and scattered role-name authorization checks.

---

## 6. Roles and authorization baseline

The built-in roles are:

1. `ADMIN`
2. `MANAGER`
3. `SUPERVISOR`
4. `OPERATOR_TECHNICIAN`

The organizational hierarchy is Admin → Manager → Supervisor → Operator/Technician. **This hierarchy does not itself grant inherited permissions.** Effective access depends on explicit grants, account status, module availability, resource scope and business policy.

### Role responsibilities

- **Admin:** organization and system configuration, organization settings, workflow definitions/nodes, RBAC role/permission definitions, and module/deployment configuration where authorized. Admin is not the default day-to-day maintenance operator.
- **Manager:** day-to-day management of enabled maintenance modules, including operational users/teams within granted limits, assets, procedures/checklists, Work Requests, Work Orders, Inventory and PM operations as modules become available.
- **Supervisor:** team coordination, request triage, assignment, operational review/verification and approvals only where explicitly granted and within scope.
- **Operator/Technician:** submit Work Requests and execute assigned maintenance work, procedures and checklists within scope. The mobile app is the primary planned experience for this role.

Admin provisions the first Manager. Managers may manage or provision operational users only within explicit permissions and an allowed-role policy. A Manager cannot create an Admin or redefine role permissions merely because they are higher in the reporting hierarchy.

### Authorization decision order

1. Authenticate the caller and validate session/token.
2. Confirm the account is active and setup is complete where normal application access is requested.
3. Check module/feature availability where relevant.
4. Check the specific permission.
5. Check resource/data scope and relevant business policies.
6. Execute the operation.
7. Audit sensitive actions.

The backend is authoritative. Frontend navigation and action visibility improve usability but are not security boundaries.

---

## 7. Initial registration and authentication decisions

- The first user is created first and automatically receives `ADMIN`.
- The initial user starts in `SETUP_PENDING`, with `organization_id = NULL`, and receives a restricted setup session.
- The user completes the approved two-step Organization Setup flow.
- Organization/settings creation, Admin linkage/activation, audit records and setup completion are finalized transactionally by the backend.
- Bootstrap registration is disabled permanently after setup completion.
- V1 registration/login uses local email and password only. Google signup/OAuth is not part of V1.
- Passwords use Argon2id; the browser uses the approved session/refresh-cookie lifecycle.
- Browser refresh tokens remain in Secure/HttpOnly cookies with required origin/CSRF protections. Never store raw refresh tokens in localStorage/sessionStorage or expose tokens in URLs/logs.
- Never persist plaintext passwords or raw refresh/reset/invitation tokens.
- The approved password policy is minimum 8, maximum 128 characters, no whitespace, no forced character composition and backend rejection of blocklisted passwords. The client must not trim, truncate or normalize password values.

---

## 8. Milestone details

### M0 — Read-only repository audit and architecture lock

**Status: Completed.**

Scope:
- Inspect repository tree, entry points, dependency manifests, `.env` variable names only, Docker files, tests, migrations and database wiring.
- Read the current PRD and updated Identity & Access, RBAC, Dashboard, Users & Teams, Workflow, Work Orders/Requests, PM and Technology Stack specifications.
- Identify stale documents and contradictions, including three-role references, OAuth references and Admin operational permissions.
- Do not modify files, install packages, run migrations or alter the database during the read-only audit.

**Deliverable:** repository map, existing-versus-missing report, conflicts, safe migration recommendation, ordered milestones and proposed file paths.

### M1 — Backend and migration foundation

**Status: Completed.**

Scope:
- Confirm FastAPI entry point and module/folder conventions.
- Configure settings, database engine/session lifecycle, health endpoints, structured logging, centralized exception handling and test configuration.
- Establish `main-backend` Alembic and schema-aware models/migrations for `core`.
- Confirm separate Alembic configuration/history for `pm-scheduler`, without PM business logic at this stage.
- Document and test clean-database initialization and migration commands.

**Deliverable:** repeatable, tested connection and migration workflow; business tables are not created outside reviewed migrations.

### M2 — Identity and RBAC schema

**Status: Completed.**

Scope:
- Migration-backed organizations, installation setup/settings, users, auth identities, roles, permissions, role-permission mappings, user-role mappings, sessions, invitation/password-reset tokens and audit records as defined by approved specifications.
- UUID internal IDs and stable generated User Code/Organization Code display IDs where specified.
- Idempotent seed of `ADMIN`, `MANAGER`, `SUPERVISOR`, `OPERATOR_TECHNICIAN` and the product-controlled permission catalogue.
- No implicit authorization from role names.
- Allow nullable `organization_id` only for the approved `SETUP_PENDING` state and enforce lifecycle constraints in service logic and where practical in the database.

**Deliverable:** migration-backed identity/RBAC schema with repeatable seeds and fresh-database test coverage.

### M3 — First-run registration and Organization Setup backend

**Status: Completed.**

Scope:
- Local email/password only.
- Verify setup is `NOT_STARTED` under suitable transaction/locking before first-user creation.
- Create initial user, generate User Code, assign Admin automatically, set `SETUP_PENDING`, leave organization null and issue a restricted setup session.
- Implement the approved two-step Organization Setup flow.
- In one transaction, create organization/settings, link and activate the initial Admin, record audit events and mark setup `COMPLETED`.
- Prevent competing bootstrap registrations, duplicate Admin bootstrap and normal CMMS access while setup is pending.
- Disable public bootstrap registration after completion.

**Deliverable:** a fresh installation can be initialized without manually inserting an Admin in SQL.

### M4 — Authentication lifecycle backend

**Status: Completed.**

Scope:
- Local login/logout and current-user context.
- Access-token expiry and refresh-token rotation, reuse detection and revocation.
- Password change.
- Invitation acceptance and password reset when the email delivery/configuration path is ready.
- Secure cookie and session handling according to the approved design.

**Deliverable:** a tested authentication lifecycle, not merely a login endpoint.

### M5 — Authorization and permission enforcement backend

**Status: Completed.**

Scope:
- Reusable authentication, permission and resource-scope dependencies.
- Protect reads and mutations server-side.
- Separate RBAC definitions from operational module actions.
- Enforce assignable-role policy; Managers cannot grant Admin or edit role-permission definitions unless a specifically approved policy allows it.
- Apply team/site/location/assignment/resource scope independently from role/permission checks.
- Approval is a permission/capability, not a separate built-in role.
- Audit sensitive changes and invalidate/version effective-permission caches after role/permission changes.

**Deliverable:** server-side authorization that does not depend on frontend button visibility.

### M6 — Production-quality web frontend foundation and identity screens

**Status: Next milestone.**

M6 is a complete web identity/onboarding experience—not just a visual login page. Use the merged M6 implementation prompt alongside this roadmap.

#### A. Industrial web design system

- Create centralized design tokens and consistent typography, spacing, border, radius and feedback patterns.
- Recommended light palette: canvas `#F4F6F8`, surface `#FFFFFF`, text `#17212B`, secondary `#5F6B76`, border `#DCE3E8`, steel blue `#245B78`, focus accent `#3D8CA8`, restrained amber `#D98A1D`.
- Recommended dark palette: canvas `#0E141A`, surface `#151E27`, elevated surface `#1B2631`, text `#E8EDF2`, secondary `#A5B1BC`, border `#2C3945`, blue `#79B4D4`, amber `#F0B34A`.
- Validate contrast and use semantic success/error colors consistently.
- Avoid generic AI-generated UI patterns, excessive gradients, glassmorphism, fabricated statistics, fake customer logos, fake testimonials and ornamental animation.
- Use existing product assets if available; otherwise use restrained typography and an industrial icon.

#### B. Full light/dark theme support

- Implement or extend the theme provider.
- Add accessible theme control to auth/setup screens and the app shell.
- Respect system preference when there is no user preference; persist explicit selection via the existing convention.
- Avoid theme flash where practical.
- Theme all implemented components and error/loading states; respect keyboard navigation and reduced motion.

#### C. Registration page

- Mandatory two-section desktop layout: left product value proposition/identity and right focused Admin registration form.
- Approximately 42:58 or 45:55 composition, responsive to available size.
- Left panel contains credible product copy, three concise value propositions and a subtle engineering/industrial visual.
- Right panel includes only fields accepted by the actual registration API, inline validation, loading/errors and correct action states.
- No unrestricted public self-signup.
- Select the right view from actual setup status; offer resume when setup is in progress and login when setup is completed.

#### D. Login, Organization Setup and recovery

- Login with actual email/password API, accessible password visibility control, validation, loading, non-revealing credential errors and safe redirects.
- Organization Setup follows the actual backend two-step lifecycle and transactional contract.
- Setup status, resume, invalid/expired setup session, server error and completed-setup states must be recoverable.
- Do not display setup tokens or expose secrets.

#### E. Reusable controlled form components

Build a maintainable shared component family, including as needed:
- `FormField`, `TextField`, `NameField`, `EmailField`, `PhoneField`, `PasswordField`, `ConfirmPasswordField`, `SelectField`, `TextareaField`.
- Controlled value support and React Hook Form integration.
- Zod schemas aligned with actual backend rules.
- Stable IDs, labels, autocomplete, helper text, inline errors, disabled/required states and accessible focus handling.
- Password show/hide control with accessible naming.
- Reuse the same field components in registration, login, organization setup and later user forms.
- Do not collect phone/mobile data on a form unless the actual API accepts and stores it.

#### F. Motion and responsiveness

- Use subtle 160–260 ms hover/focus/route/step transitions where appropriate.
- Honor `prefers-reduced-motion`; never block navigation or form submission for decorative animation.
- Desktop split layout, balanced tablet layout and compact mobile single-column layout; no horizontal overflow.
- Keep touch targets and form actions accessible on narrow screens.

#### G. API/session foundation

- Reuse the existing central Axios client, typed API models, TanStack Query, React Hook Form and Zod.
- Implement auth state, session restoration, refresh, logout, protected routes, permission-aware navigation, loading/error/empty states and safe error handling.
- Follow existing Secure/HttpOnly refresh-cookie and CSRF/origin behavior. Do not introduce insecure token storage.
- Read actual `/api/openapi.json`; do not guess routes or data fields.

#### H. Authenticated application shell

- Responsive navigation, app header, organization identity where available, current-user menu, sign out, breadcrumbs/page titles as useful, theme control, loading/error states, access-denied and not-found screens.
- Use actual effective permissions for route/action visibility. Never use role name alone to authorize an action.
- Admin is configuration-focused; Manager is operational management; Supervisor coordinates within permission/scope; Operator/Technician focuses on assigned work.
- Do not show fake operational metrics or pretend future maintenance modules exist.

#### I. Web identity/organization-management UI

Consume the existing backend APIs for supported M8 functionality:
- User directory with supported pagination/search/filters, details/profile editing and account status.
- Invitation create/list/accept/resend/revoke.
- Role assignment/revocation using roles the caller is allowed to assign.
- Teams, membership, team lead and supported status actions.
- Departments and shifts with supported create/edit/archive/deactivation flows.

Respect backend permission and business rules: Managers cannot assign Admin, invitees cannot select a different role during acceptance, last-active-Admin protection is preserved, and the UI must not claim successful email delivery when the backend only logs delivery. Local-only raw invitation-token responses must not become a production feature. Location assignment UI is deferred until M9 scope behavior is implemented.

#### J. M6 tests and acceptance

- Test login, registration, setup branching, setup recovery, session restoration, token expiry/refresh, logout and protected routes.
- Test reusable fields, field validation, password visibility, themes, reduced motion and permission-aware navigation.
- Test user, invitation, role, team/membership/lead, department and shift interactions with API mocks or a designated disposable installation.
- Run actual frontend test, lint, type-check and production-build commands.
- Do not modify/reset the working database and do not test bootstrap endpoints against a completed installation.

**Deliverable:** a coherent, responsive, accessible, polished web experience that completes real onboarding/login and exposes supported identity-management operations through the existing backend. This milestone does not include the full configurable widget dashboard engine or future maintenance modules.

### M7 — Identity security and regression suite

**Status: Backend checks implemented; frontend/cross-flow checks to complete with M6.**

Verify at minimum:
- Competing bootstrap requests and duplicate registration prevention.
- Resume setup and failed/rolled-back setup.
- Invalid credentials and disabled/suspended account behavior.
- Refresh-token reuse, logout/revocation and expired session handling.
- Expired/reused invitation tokens.
- Role assignment restrictions and last-active-Admin safeguards.
- Permission denial and resource-scope denial.
- Audit logging.
- Frontend auth/session edge cases, setup state routing and cross-screen regressions.
- Accessible validation and safe error messaging.

Use test fixtures/mocks or a disposable test installation for destructive first-run workflows. Do not reset the normal working database.

**Deliverable:** reliable Identity & Access regression coverage across backend behavior and web flows before Core maintenance implementation expands.

### M8 — Users, Teams and organization foundations (backend)

**Status: Backend implementation completed; its supported web UI is integrated under M6.**

Backend capability includes:
- User invitation/activation management.
- First Manager provisioning path and role-assignable policies.
- Teams, membership and team lead.
- Departments and shifts.
- Organization foundations and the approved role boundaries.
- Scope links as covered by approved implementation; complete location-scope behavior alongside M9 where required.

Do not reimplement these backend APIs during M6. Use the generated OpenAPI document and source code as authoritative. Fix only genuine API contract defects through a separately reviewed change.

### M9 — Locations

**Status: Pending.**

Scope:
- Implement the approved recursive location hierarchy.
- Validate location/site scope consistently across users, teams, assets, PM and Work Orders.
- Do not create a duplicate Site hierarchy.
- Define supported location assignment and scope-resolution behavior for desktop and future mobile clients.
- Add authorization, hierarchy validation, deletion/archival rules and tests.

**Deliverable:** a consistent location model and server-enforced scope behavior ready for asset and work management.

### M10 — Assets

**Status: Pending.**

Scope:
- Asset registry.
- Asset hierarchy/classification.
- Location association.
- Technical details, status and criticality.
- Relationships to procedures, checklists and maintenance history.
- Permission/scope checks, validation, audit behavior and tests.

**Deliverable:** reliable asset records and hierarchy usable by maintenance workflows.

### M11 — Procedures & Checklists

**Status: Pending.**

Scope:
- Versioned procedures.
- Approved master checklist/reusable item/asset-specific override model.
- Preserve applied versions and execution evidence for each Work Order/checklist instance.
- Validation, authorization, audit history and tests.

**Deliverable:** versioned maintenance instructions/checklists that preserve historical execution context.

### M12 — Work Requests

**Status: Pending.**

Scope:
- Submit → under review → approved/rejected → converted to Work Order.
- Actual permission and scope rules.
- Comments where specified, audit trail, status history and source linkage.
- Ensure operators can submit requests without receiving unauthorized work-order management privileges.

**Deliverable:** an auditable intake and triage flow that can create linked Core Work Orders.

### M13 — Core Work Order engine

**Status: Pending; dependency for M14 mobile and M15 Inventory.**

Scope:
- One shared Work Order engine for manual, Work Request-generated and later PM-generated work.
- Authoritative lifecycle transitions, required fields, safety/parts invariants and audit history in Core.
- Workflow configuration is Admin-owned; operational execution and assignment are Manager/Supervisor-led subject to permission/scope.
- Define an explicit required/optional parts integration contract without creating a competing inventory ledger or putting stock reservation/consumption logic inside Core.
- Define stable API contracts, state transitions, validation errors and lifecycle permissions for web and mobile clients.
- Include checklist/procedure snapshots and evidence fields as specified by the approved design.

**Deliverable:** one authoritative Work Order lifecycle and a reviewed integration boundary for mobile, Inventory and PM.

### M14 — Operator/Technician mobile app (React Native + Expo)

**Status: New milestone; pending M13 Core Work Order APIs.**

**Purpose:** provide Operators/Technicians with a dedicated, mobile-first application for on-site maintenance execution. The web application remains the primary experience for Admin and Manager, with Supervisor access as permitted.

#### A. Mobile foundation

- Use the existing `mobile-frontend/` structure if it exists; inspect before scaffolding.
- React Native + Expo, TypeScript and the project's approved navigation/state/API patterns.
- Establish reusable mobile design tokens and components aligned with the web brand without forcing desktop layouts onto phone screens.
- Create typed API integration using the same backend contracts; do not duplicate business logic in the app.
- Add environment-specific API base URL configuration without committing secrets.
- Provide consistent loading, empty, error, retry and offline/connection status feedback.
- Keep session/token handling appropriate for mobile; use approved secure device storage for sensitive tokens when supported. Do not copy browser cookie assumptions blindly—verify the backend's supported mobile auth flow before implementing it.

#### B. Authentication and session

- Login with existing supported authentication flow.
- Restore valid session and handle expiry/logout safely.
- Respect active/suspended/disabled status and backend authorization.
- Avoid storing plaintext passwords or logging tokens.
- Do not add Google OAuth or a second mobile-specific identity system.

#### C. Operator/Technician workflows

Implement only the workflows supported by the Core APIs that have been completed and verified:
- “My Work” / assigned Work Orders.
- Work Order list, details, status, priority and permitted asset/location context.
- Start and complete assigned work according to backend lifecycle rules.
- Required execution data and validation before completion.
- Procedures and checklists, including saved execution answers and evidence supported by the API.
- Work Request submission and request-status view where supported.
- Relevant work history/activity where returned by the backend.
- Clear empty states when no work is assigned.

The mobile app must not allow operators to bypass state transitions, assign themselves unauthorized work, approve their own work without permission, or access team-wide records outside their scope.

#### D. Camera, QR and attachments

- Add photo capture/attachment only when the API and data model support the corresponding evidence upload/storage workflow.
- Assess QR/barcode scanning as a separately scoped capability tied to real asset identifiers and endpoints; do not invent a scan workflow without a supported lookup contract.
- Ask whether offline execution is a requirement during M14 planning. Do not advertise offline mode unless queueing, conflict handling, idempotency, synchronization and security have been designed and tested.

#### E. UX and accessibility

- Design for one-handed, on-site use and compact screens.
- Use large enough touch targets, clear status labels, concise forms and minimal navigation depth.
- Make critical actions visually distinct but avoid unnecessary color saturation.
- Handle poor connectivity with honest status and safe retries.
- Respect platform accessibility conventions and reduced-motion settings where possible.

#### F. Testing and acceptance

- Test login/session behavior, work queue, record details, permitted status transitions, checklist execution, request submission, error/loading/empty states and permission denials.
- Test that direct API access still enforces all backend permissions and scopes.
- Use mocks or a dedicated test installation for destructive workflow scenarios.
- Test on representative Android devices/emulators; test iOS only where the available environment permits and record the limitation.
- Build the installable Expo development/preview artifact according to the repository's workflow and document how to run it.

**Deliverable:** a usable Operator/Technician mobile app connected to the real Core Work Order workflows. Do not include unbuilt Inventory/PM functionality as if it exists. Extend the mobile app later when Inventory and PM APIs become available.

### M15 — Inventory & Spare Parts V1

**Status: Pending; follows M13 Work Orders and can build on M14 mobile patterns.**

Implement `Generic_CMMS_Inventory_and_Spare_Parts_V1.1_Updated.md` as a domain module inside `main-backend`, using PostgreSQL schema `inventory` and the existing `main-backend` Alembic migration history. Do not create an `inventory-service`.

Scope:
- Part catalogue, controlled part types/categories and unit of measure (UOM).
- Opening stock operation that creates the Part, Stock Balance and opening transaction atomically where specified.
- Stock balances and available quantities by storage location.
- Auditable transaction ledger for receipt, issue, return, transfer, adjustment, reservation, reservation release and consumption, per approved specification.
- Work Order part requirements with quantity/UOM, optional/required designation where specified, location preference, and required, reserved, available, consumed and outstanding quantities.
- Concurrency-safe reservations, approved shortage/partial-reservation behavior, actual consumption, unused reservation release on completion/cancellation and idempotent transaction handling.
- Low-stock/reorder indicators and approved part relationships to compatible assets, teams, vendors, technical data and documents where dependencies exist.
- RBAC, resource scope, auditability and automated tests for ledger integrity and Work Order integration.
- Add web UI; extend mobile part issue/return interactions only if the required mobile user journey and backend APIs are verified.

Core remains authoritative for Work Order status/lifecycle. Inventory must not create a second Work Order lifecycle or directly write Core-owned Work Order state. Stock movement and reservations must use transaction-safe Inventory services.

Explicit exclusions: unit costs, average/last purchase cost, valuation, costing, procurement/purchase-order workflows and accounting integration.

**Deliverable:** tested part catalogue and auditable stock/reservation/consumption workflow integrated with Core Work Orders, without cost-related functionality.

### M16 — PM Schedule management

**Status: Pending.**

Scope:
- Schedule configuration.
- Calendar/runtime/cycle/combined triggers.
- Service baselines and calculated due fields.
- Procedure/checklist version selection.
- Assignment defaults.
- Expected parts and quantities.
- Safety defaults and reminders according to approved specification.
- Pause/archive behavior and audit history.
- Integrate the schedule's expected parts with the shared Work Order/Inventory contract.

When a Work Order is generated, copy applicable schedule part requirements into that Work Order so subsequent schedule edits do not silently rewrite existing work requirements.

**Deliverable:** configurable and auditable PM schedules with explicit due rules and approved dependencies.

### M17 — PM occurrence engine

**Status: Pending.**

Scope:
- Occurrence calculation and history.
- Missed-due behavior.
- Idempotency and duplicate prevention.
- Calendar/runtime/cycle due evaluation.
- Combined trigger behavior: whichever applicable trigger becomes due first triggers the occurrence for that maintenance cycle.
- Correct audit trail, tests and recovery behavior.

**Deliverable:** reliable, deterministic PM occurrence generation without duplicate maintenance cycles.

### M18 — PM-to-Work-Order integration

**Status: Pending.**

Scope:
- PM Scheduler must not own a second Work Order lifecycle or write Core tables directly.
- Request Work Order creation through the approved Core API/event contract.
- Core remains authoritative for Work Order creation and status.
- Preserve PM source/schedule provenance and relevant procedure/checklist versions.
- Copy schedule expected parts and quantities into the generated Work Order through the approved integration contract.
- Inventory remains responsible for stock availability, reservations and consumption.
- Verify idempotency, failures, retries, auditability and duplicate prevention.

**Deliverable:** PM-generated work uses the single authoritative Core Work Order engine.

### M19 — Integration and release readiness

**Status: Pending.**

Run an integrated release review covering:
- Backend/frontend end-to-end tests.
- Web auth/setup and mobile operator journeys.
- Authorization matrix tests for each built-in role.
- Resource/data-scope tests.
- Fresh-database migration tests for `main-backend` and `pm-scheduler`.
- Inventory ledger/balance reconciliation and concurrency tests.
- Work Order lifecycle and PM idempotency tests.
- Session, refresh, invitation and account-status security regression tests.
- Backup/restore checks.
- Security and dependency review.
- Deployment packaging for the web frontend, backend services and mobile app.
- Environment/configuration documentation and secret handling.
- Upgrade, rollback and operational runbooks.
- Known limitations and supported/not-supported functionality clearly documented.

**Deliverable:** a documented, tested release candidate whose implemented modules work together and whose gaps are explicitly recorded.

---

## 9. Explicitly deferred from this development target

Until Core + Inventory + PM are working and verified, defer full implementation of:

- CBM (Condition-Based Maintenance).
- PdM (Predictive Maintenance).
- Messaging/Collaboration.
- Advanced predictive analytics.
- Arbitrary custom dashboard widgets or organization-authored executable components.
- Offline mobile execution unless separately designed and approved, including synchronization/conflict semantics.

Inventory & Spare Parts is **not deferred**; it is M15 because Work Orders and PM-generated work need a consistent part requirement, stock, reservation and consumption integration.

The Operator/Technician mobile application is **not deferred indefinitely**; it is explicitly scheduled as M14 after Core Work Orders and before Inventory/PM. Inventory/PM mobile extensions should be added only after those APIs exist.

Keep integration boundaries sensible for deferred modules, but do not expand the current milestones to implement them prematurely.

---

## 10. Global quality and definition-of-done checklist

Every milestone must follow these common rules:

### Architecture and security
- Backend is authoritative for authentication, permissions, module availability and resource scope.
- No implicit privilege inheritance from role hierarchy.
- Secrets and raw tokens are never committed or logged.
- API contracts and migration history remain explicit and versioned.
- Never use dashboard visibility or hidden buttons as authorization.
- No fake operational data or unsupported success claims.

### Data integrity
- Business invariants enforced in service logic and database constraints where appropriate.
- Transactions, idempotency, audit and concurrency behavior implemented where required.
- Core owns Work Order lifecycle; Inventory owns stock ledger/reservations/consumption; PM owns schedules/occurrences and requests creation through the Core contract.
- Never manually alter working data to force a test to pass.

### Frontend UX
- Reusable, typed components and centralized API/error patterns.
- Loading, empty, validation, network, unauthorized and retryable error states.
- Responsive layout and accessibility checks.
- Light/dark theme behavior where applicable.
- Motion respects `prefers-reduced-motion` and never delays essential work.
- Test behavior at actual viewport sizes and, for mobile, representative devices.

### Testing and reporting
- Run the actual available test, lint, type-check and build commands.
- Report command output and real pass/fail counts.
- Distinguish implemented features from mocks, placeholders and blocked integrations.
- Review the final diff for unused code, regressions, hardcoded secrets, unnecessary dependencies and out-of-scope work.
- Record remaining risks and next steps before starting the following milestone.

---

## 11. Antigravity working method

Use the separate read-only audit prompt when auditing a new or substantially changed repository. For implementation, provide one milestone-specific prompt that names:

- The controlling architecture/specification documents.
- Permitted directories and files.
- Existing APIs and contracts to use.
- Explicitly prohibited changes and out-of-scope modules.
- Acceptance criteria and tests.
- Required final implementation report.

For the current work, use the merged M6 prompt. Have Antigravity inspect the frontend and actual OpenAPI contract first, then implement the industrial web UI and existing identity-management workflows. Review the plan, results, screenshots/browser behavior where available, test output and diff before accepting the milestone.

Do not proceed to M9 maintenance implementation until M6 and relevant M7 frontend/integration checks are complete and the existing M8 backend APIs have been verified through the web UI.

---

## 12. Next actions

1. Run the merged M6 prompt in Antigravity.
2. Review its inspection report and implementation plan before allowing broad changes.
3. Verify the registration split-screen design, login, organization setup, recovery states, dark/light themes and reusable controlled fields in the running frontend.
4. Verify login/session restoration/logout and the user/team/department/shift flows against the real backend.
5. Review accessibility, mobile browser responsiveness, test output, type checks, lint and production build.
6. Finish M7 frontend/identity regression coverage and document the M8 API integration results.
7. Continue with M9 Locations, then M10–M13 Core maintenance and Work Order capabilities.
8. Start M14 Operator/Technician mobile only after the relevant Work Order API contracts and lifecycle are stable.
9. Continue M15 Inventory, M16–M18 PM integration and M19 release readiness.

**Roadmap principle:** build the reliable core workflows first, then give Operators/Technicians a dedicated mobile experience powered by those same APIs and business rules. Do not build a mobile UI around hypothetical Work Order features before the Core engine is ready.

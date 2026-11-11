# Generic CMMS Platform — Comprehensive Technical Audit & Repository Discovery Baseline

> **Audit Date:** 2026-11-06  
> **Auditor:** Senior Software Architect, Principal Full-Stack Engineer, QA & Security Lead (Antigravity)  
> **Audit Type:** Exhaustive Read-Only Repository, Architecture, API, Database, Frontend, Backend, Mobile & Roadmap Audit  
> **Target Repository:** `D:\Thanseer\generic-cmms-platform`  
> **Current Active Roadmap:** Generic CMMS Development Roadmap V1.3 (Updated: 2026-11-06)  
> **Current Database Revision:** `0007_rename_operator_technician_to_technician`  
> **Audit Scope & Classification:** Strictly Read-Only Discovery and System Baseline

---

## 1. Executive Summary

This comprehensive technical audit establishes an authoritative, evidence-backed baseline of the **Generic Industrial Maintenance Platform (Generic CMMS)** repository as of November 6, 2026.

### Key Audit Findings

1. **Active vs Skeleton Services**:
   - The repository contains two actively implemented primary deployables:
     - **`main-backend`**: A modular monolithic FastAPI + SQLAlchemy 2.0 async service powering Identity, Organization Management, Access Control, Users, Teams, Departments, and Shifts.
     - **`web-frontend`**: A React 18 + Vite + TypeScript application implementing authenticated navigation, profile management, team orchestration, user directories, role permissions, and full light/dark industrial themes.
   - Four other services exist in the repository but remain **scaffolded skeletons only**:
     - `pm-scheduler`: Minimal FastAPI app with a single `/health/live` endpoint and empty module stubs.
     - `notification-service`: Skeleton with `/health/live` only.
     - `cbm-service`: Skeleton with `/health/live` only.
     - `pdm-service`: Skeleton with `/health/live` only.
     - `mobile-frontend`: Expo React Native skeleton with route stubs, awaiting M14.

2. **Crucial Roadmap & Milestone Baseline Clarification (M9 vs M10)**:
   - The audit investigated whether Milestone M9 (Locations) is complete and whether Milestone M10 (Assets) is ready to begin.
   - **Critical Finding**: **Milestone M9 (Locations) is NOT IMPLEMENTED.**
     - In `main-backend/app/modules/locations/`, all files (`router.py`, `dependencies.py`, `enums.py`, `events.py`, `exceptions.py`) contain only `# TODO` single-line comments.
     - No database tables exist for locations in the database.
     - No Alembic migrations exist for locations (the latest migration is `0007_rename_operator_technician_to_technician`).
     - In `web-frontend/src/features/locations/`, all subdirectories contain `.gitkeep` files and `index.ts` is an empty export barrel.
   - **Impact on M10 (Assets)**:
     - **M10 CANNOT proceed before M9.** In CMMS domain architecture, Assets strictly require a foreign key to physical Locations (`location_id REFERENCES core.locations(id)`), hierarchical location parentage, and site resolution rules (e.g. `mandatory_site_for_assets` in `core.organization_settings`).
     - Development Roadmap V1.3 correctly schedules **M9 Locations as NEXT**, followed by M10 Assets.

3. **Database Architecture**:
   - Exactly **1 PostgreSQL schema** is active: `core`.
   - Exactly **18 tables** exist in `core` schema, all version-controlled through 7 strictly linear Alembic migrations (`0001` through `0007`).
   - The schemas `inventory` and `pm` are documented for future milestones (M15, M16) but have zero tables created.

4. **API Endpoints**:
   - Exactly **43 distinct URL paths** and **61 HTTP operations** are exposed by `main-backend` across Authentication, Organization Setup, Organization Profile & Settings, Roles & Permissions, Users & Invitations, Teams, Departments, Shifts, and Health.
   - Zero maintenance endpoints exist yet (no Locations, Assets, Work Orders, Checklists, Procedures, Inventory, or PM).

5. **Test & Code Quality Verification**:
   - **Frontend Unit & Integration Tests**: **35 test files passed, 267 tests passed (0 failures)** via Vitest in 22.35s.
   - **Frontend Type Checking**: `tsc --noEmit` passed with **0 errors**.
   - **Frontend Linting**: `eslint .` passed with **0 errors and 0 warnings**.
   - **Frontend Production Build**: Vite production build succeeded cleanly (`dist/assets/index-C7ktv2vb.js` 752 kB, `index-CFikn6sM.css` 46 kB).
   - **Backend Pytest Suite**: **152 tests passed (0 failures)** across API and unit suites in 51.38s.
   - **Backend Static Analysis**: `ruff check app` reported 61 style/formatting issues (primarily E501 line length > 100); `mypy app` reported 23 type errors in 6 files (type annotations in teams, shifts, departments, and users).

---

## 2. Project Overview

Generic CMMS is an industrial-grade Computerized Maintenance Management System engineered for **on-premises single-instance deployments** per customer organization. It delivers a unified maintenance engine spanning Preventive Maintenance (PM), Condition-Based Monitoring (CBM), and Predictive Maintenance (PdM).

### Operational Topology
- **Web Frontend**: High-density desktop and tablet interface for maintenance planners, plant managers, and system administrators.
- **Mobile Frontend**: Ergonomic, touch-first mobile client for shop-floor technicians and operators (scheduled for M14).
- **Core Domain API (`main-backend`)**: Authoritative business rules, transaction lifecycle, relational persistence, and role-based access control.
- **Background Daemons**: Standalone services for autonomous PM occurrence evaluation (`pm-scheduler`), sensor telemetry thresholding (`cbm-service`), anomaly detection (`pdm-service`), and multi-channel notifications (`notification-service`).

---

## 3. Documentation Index

The following authoritative specifications and architecture documents exist under `docs/` and repository root:

| Filename | Version | Purpose / Domain | Precedence & Status |
|:---|:---|:---|:---|
| `docs/architecture/Generic_CMMS_Development_Roadmap_V1.1.md` | V1.3 (2026-11-06) | Authoritative milestone sequence, gating rules, and deliverable targets | **Primary Roadmap Baseline** (Current) |
| `.agents/rules/project-architecture.md` | Permanent | System boundaries, on-premises context, backend module standards | Permanent Engineering Standard |
| `.agents/rules/frontend-architecture.md` | Permanent | Technology stack, TanStack Query rules, page orchestrator guidelines | Permanent Engineering Standard |
| `.agents/rules/design-system.md` | Permanent | Adaptive Telemetry design system, tokens, theme support | Permanent Engineering Standard |
| `.agents/rules/implementation-safety.md` | Permanent | Scope discipline, additive migrations, test requirements | Permanent Engineering Standard |
| `MIGRATIONS_GUIDE.md` | 2026-11-05 | Team database migration standards, linear history, rebase rules | Permanent Team Standard |
| `docs/api/SWAGGER_ENDPOINT_TESTING_GUIDE.md` | Milestones 0–8 | Swagger UI interactive testing guide and authentication workflows | Operational Reference (Current for M0-M8) |
| `docs/adr/ADR-001-service-boundaries.md` | Baseline | Architectural Decision Record on 5 deployables and logical boundaries | Current Architecture Baseline |
| `docs/architecture/Generic_CMMS_Locations_V1.md` | V1 | Recursive location hierarchy, sites, parent-child validation, QR codes | Authoritative for Upcoming M9 |
| `docs/architecture/Generic_CMMS_Assets_V1.md` | V1 | Asset classes, asset levels, hierarchy, technical details, criticality | Authoritative for Upcoming M10 |
| `docs/architecture/Generic_CMMS_Checklists_V1.1_Updated.md` | V1.1 | Procedures, master checklists, execution instances, limits, sign-off | Authoritative for M11 |
| `docs/architecture/Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md` | V1.1 | Work requests, work orders, lifecycle transitions, assignment | Authoritative for M12 & M13 |
| `docs/architecture/CMMS_Work_Order_Workflows_Node_Based_Design_V1.1_Updated.md` | V1.1 | Node-based workflow graphs, transitions, version pinning | Authoritative for M13 |
| `docs/architecture/Generic_CMMS_Inventory_and_Spare_Parts_V1.1_Updated.md` | V1.1 | Parts catalog, stock balances, issues, returns, reservations | Authoritative for M15 |
| `docs/architecture/Generic_CMMS_PM_Schedules_V1.1_Updated.md` | V1.1 | PM schedules, calendar/runtime triggers, meter readings, occurrences | Authoritative for M16–M18 |
| `docs/architecture/Generic_CMMS_Notifications_V1.md` | V1 | Notification preferences, escalation matrices, channels | Architectural Reference |
| `docs/architecture/Generic_CMMS_Messaging_and_Collaboration_V1.md` | V1 | Team messaging, threads, work order comments | Deferred Module Specification |
| `docs/architecture/Generic_CMMS_Roles_and_Permissions_Architecture_V1.1_Updated.md` | V1.1 | Canonical 4 system roles, 34 permissions, RBAC matrix | Authoritative (Superseded by 0007 role rename) |
| `docs/architecture/Generic_CMMS_Users_and_Teams_V1_Updated.md` | V1 | User lifecycle, team hierarchy, team lead rules, invitations | Authoritative (M8 baseline) |
| `docs/architecture/Generic_CMMS_Identity_Registration_Organization_Setup_V1_Updated.md` | V1 | First-run registration, setup wizard, token flows | Authoritative (M3-M4 baseline) |
| `docs/architecture/Generic_CMMS_Role_Based_Dashboard_Architecture_V1_Updated.md` | V1 | Role-tailored dashboard layout and metric cards | Authoritative (M6 baseline) |
| `docs/architecture/Generic_CMMS_Technology_Stack_V1.1_Updated.md` | V1.1 | Stack definitions, versions, libraries | Authoritative Reference |
| `docs/architecture/CMMS_Messaging_and_PostgreSQL_Schema_Architecture.md` | V1 | PostgreSQL schema boundaries (`core`, `inventory`, `pm`) | Authoritative Reference |
| `docs/architecture/CMMS_Identity_Organization_Schema_Reference_V1.1_Updated.sql` | V1.1 | Reference SQL DDL for core tables | Reference Only (Alembic is authoritative) |
| `docs/design/maint_ops_design_system_v2.md` | V2 | Adaptive Telemetry UI component tokens and ergonomics | Reference Design Guide |

---

## 4. Actual Complete Repository Folder Structure

The physical repository root is `D:\Thanseer\generic-cmms-platform`. The actual directory structure and responsibilities are:

```text
generic-cmms-platform/
│
├── .agents/                               # Antigravity agent configuration and permanent rules
│   └── rules/
│       ├── design-system.md               # Adaptive Telemetry UI/UX design tokens
│       ├── frontend-architecture.md       # Frontend architectural and data-fetching rules
│       ├── implementation-safety.md       # Scope discipline, test mandates, database safety
│       └── project-architecture.md        # Modular monolith and service boundary standards
│
├── .github/                               # GitHub Actions workflows and CI automation
│   └── workflows/
│       ├── ci-python.yml                  # Backend lint, typecheck, and pytest automation
│       └── ci-web.yml                     # Frontend lint, typecheck, vitest, and build
│
├── api-contracts/                         # OpenAPI specs and cross-service schema definitions
│   └── openapi/
│       └── core-api.json                  # Exported OpenAPI contract
│
├── deployments/                           # Deployment manifests and Docker Compose stacks
│   ├── docker-compose/
│   │   ├── customer/                      # Production single-node customer on-premises stack
│   │   │   └── docker-compose.yml
│   │   └── local/                         # Local development multi-container stack
│   │       └── docker-compose.yml         # Postgres 16, main-backend, pm-scheduler
│   └── README.md
│
├── docs/                                  # Centralized platform documentation and specifications
│   ├── adr/                               # Architecture Decision Records (ADR-001)
│   ├── api/                               # API documentation (Swagger testing guide)
│   ├── architecture/                      # Domain specifications (PRD, Roadmap, Assets, Locations, PM...)
│   ├── deployment/                        # Deployment runbooks and operations guides
│   ├── design/                            # Industrial design system guides
│   └── erd/                               # Entity Relationship Diagram source and renders
│
├── infrastructure/                        # Infrastructure automation and service configuration
│   ├── database/                          # PostgreSQL and TimescaleDB init scripts
│   ├── monitoring/                        # Prometheus and Grafana dashboards
│   ├── nginx/                             # Nginx reverse proxy configurations
│   └── object-storage/                    # Storage policies and backup scripts
│
├── main-backend/                          # Core Domain & Identity FastAPI Service (PRIMARY ACTIVE BACKEND)
│   ├── app/
│   │   ├── api/
│   │   │   ├── dependencies.py            # Global request dependencies (DbSession)
│   │   │   └── router.py                  # API router aggregation (/api/v1 + health)
│   │   ├── core/
│   │   │   ├── config.py                  # Pydantic Settings and DSN management
│   │   │   ├── exceptions.py              # Domain error taxonomy (AppError, NotFound, etc.)
│   │   │   ├── logging.py                 # Structlog JSON/console formatting
│   │   │   ├── security.py                # Argon2id hashing, JWT access/setup tokens
│   │   │   ├── security_schemes.py        # FastAPI HTTPBearer security schemes
│   │   │   └── validators.py              # Password policy, email normalization, field regex
│   │   ├── database/
│   │   │   ├── all_models.py              # Base.metadata registration registry for Alembic
│   │   │   ├── base.py                    # SQLAlchemy DeclarativeBase
│   │   │   ├── session.py                 # AsyncEngine and async_sessionmaker setup
│   │   │   └── transaction.py             # Transaction helper context managers
│   │   ├── events/                        # Domain event dispatcher and event schemas
│   │   ├── integrations/                  # Outbound integration adapters (storage, notification)
│   │   ├── middleware/
│   │   │   ├── error_handler.py           # Global exception interceptor
│   │   │   └── request_id.py              # X-Request-ID correlation tracking
│   │   ├── modules/                       # Domain Modules
│   │   │   ├── access_control/            # [IMPLEMENTED] Roles, Permissions, Policy Engine, Scopes
│   │   │   │   ├── models.py, repository.py, router.py, schemas.py, service.py, policy_engine.py
│   │   │   ├── identity/                  # [IMPLEMENTED] Setup, Auth, Org Profile, Settings, Shifts, Depts
│   │   │   │   ├── models/__init__.py     # Core tables (14 models)
│   │   │   │   ├── router.py, departments_router.py, shifts_router.py
│   │   │   │   ├── schemas.py, department_schemas.py, service.py, repository.py
│   │   │   ├── teams/                     # [IMPLEMENTED] Teams, Memberships, Team Leads
│   │   │   │   ├── router.py, schemas.py, service.py, repository.py
│   │   │   ├── users/                     # [IMPLEMENTED] Users, Invitations, Email Change, Passwords
│   │   │   │   ├── router.py, schemas.py, service.py, repository.py
│   │   │   ├── assets/                    # [SKELETON ONLY] router.py (TODO), dependencies.py
│   │   │   ├── locations/                 # [SKELETON ONLY] router.py (TODO), dependencies.py
│   │   │   ├── checklists/                # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── procedures/                # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── work_requests/             # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── work_orders/               # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── inventory/                 # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── inspections/               # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── vendors/                   # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── attachments/               # [SKELETON ONLY] router.py (TODO)
│   │   │   ├── audit/                     # [SKELETON ONLY] router.py (TODO)
│   │   │   └── comments/                  # [SKELETON ONLY] router.py (TODO)
│   │   ├── tasks/                         # Celery/background job definitions
│   │   └── main.py                        # FastAPI application factory (create_app)
│   ├── migrations/                        # Alembic migration management
│   │   ├── versions/                      # Strictly sequential revisions (0001 through 0007)
│   │   ├── env.py                         # Migration runtime environment
│   │   └── script.py.mako                 # Migration template
│   ├── tests/                             # Pytest test suite (152 passing tests)
│   │   ├── api/                           # Endpoint integration tests (18 files)
│   │   ├── unit/                          # Unit tests for policy, validators, config (4 files)
│   │   └── conftest.py                    # Mock DB fixtures and test settings
│   ├── alembic.ini                        # Alembic configuration file
│   ├── Dockerfile                         # Container packaging manifest
│   └── pyproject.toml                     # Python dependencies, Ruff, Mypy, Pytest configuration
│
├── web-frontend/                          # React + TypeScript Web Application (PRIMARY ACTIVE FRONTEND)
│   ├── public/                            # Static assets and favicon
│   ├── src/
│   │   ├── app/
│   │   │   ├── App.tsx                    # Root application component
│   │   │   ├── providers.tsx              # QueryClient, ThemeProvider, Router wrapper
│   │   │   ├── query-client.ts            # TanStack Query singleton configuration
│   │   │   └── router.tsx                 # React Router v6 tree (20 registered routes)
│   │   ├── components/
│   │   │   ├── common/                    # ThemeToggle, shared icons
│   │   │   ├── feedback/                  # Alert banners, notifications
│   │   │   ├── forms/                     # Standardized controlled form components
│   │   │   │   ├── FormField.tsx, TextField.tsx, PasswordField.tsx, EmailField.tsx...
│   │   │   ├── layout/                    # SubPageContainer, page wrappers
│   │   │   ├── navigation/                # Breadcrumbs, GlobalHeader, SidebarNavigation, UserProfileMenu
│   │   │   └── ui/                        # Button.tsx, Modal.tsx, ConfirmDialog.tsx
│   │   ├── config/
│   │   │   └── navigation.ts              # Authoritative navigation registry and active/planned flags
│   │   ├── error-boundaries/              # FeatureErrorBoundary, GlobalErrorBoundary
│   │   ├── features/                      # Feature-First Modules
│   │   │   ├── auth/                      # [ACTIVE] Login, Register, Org Setup, Resume, Verify Email
│   │   │   ├── dashboard/                 # [ACTIVE] Overview page and role metric cards
│   │   │   ├── departments/               # [ACTIVE] Department list, create, archive
│   │   │   ├── foundation/                # [ACTIVE] AccessDenied, NotFound, Error states
│   │   │   ├── profile/                   # [ACTIVE] Universal My Profile page
│   │   │   ├── roles/                     # [ACTIVE] Custom roles catalogue, detail, creation
│   │   │   ├── settings/                  # [ACTIVE] Organization settings management
│   │   │   ├── shifts/                    # [ACTIVE] Operational shifts list, create, deactivate
│   │   │   ├── teams/                     # [ACTIVE] Team management, members, lead assignment
│   │   │   ├── users/                     # [ACTIVE] User directory, invitations, user details drawer
│   │   │   ├── assets/                    # [SKELETON] Empty barrel, awaiting M10
│   │   │   ├── locations/                 # [SKELETON] Empty barrel, awaiting M9
│   │   │   ├── checklists/                # [SKELETON] Empty barrel, awaiting M11
│   │   │   ├── condition-monitoring/      # [SKELETON] Empty barrel
│   │   │   ├── inspections/               # [SKELETON] Empty barrel
│   │   │   ├── inventory/                 # [SKELETON] Empty barrel, awaiting M15
│   │   │   ├── notifications/             # [SKELETON] Empty barrel
│   │   │   ├── predictive-maintenance/    # [SKELETON] Empty barrel
│   │   │   ├── preventive-maintenance/    # [SKELETON] Empty barrel, awaiting M16
│   │   │   ├── procedures/                # [SKELETON] Empty barrel, awaiting M11
│   │   │   ├── vendors/                   # [SKELETON] Empty barrel
│   │   │   ├── work-orders/               # [SKELETON] Empty barrel, awaiting M13
│   │   │   └── work-requests/             # [SKELETON] Empty barrel, awaiting M12
│   │   ├── layouts/                       # AppShell.tsx, AuthLayout.tsx
│   │   ├── lib/
│   │   │   ├── api/                       # Domain API services (auth, users, teams, depts, shifts, roles...)
│   │   │   ├── axios/                     # Centralized Axios client, interceptors, refresh queue
│   │   │   └── validation/                # Zod validation schemas
│   │   ├── routes/                        # ProtectedRoute.tsx (permission-guarded routing)
│   │   ├── store/                         # Zustand cross-cutting state (auth.store.ts, ui.store.ts)
│   │   ├── styles/                        # globals.css with Adaptive Telemetry design tokens
│   │   └── types/                         # api.ts (shared domain interfaces and DTOs)
│   ├── tests/                             # Vitest suite (35 test files, 267 passing tests)
│   │   ├── integration/                   # CrossScreenFlows.test.tsx
│   │   └── unit/                          # 34 component and store test files
│   ├── package.json                       # Dependencies and npm scripts
│   ├── tailwind.config.js                 # Theme tokens and responsive breakpoints
│   ├── tsconfig.json                      # Strict TypeScript compiler options
│   └── vite.config.ts                     # Vite build configuration and path aliases
│
├── mobile-frontend/                       # React Native / Expo Technician App [SKELETON AWAITING M14]
│   ├── app/                               # Expo Router file-system routes
│   │   ├── (app)/(tabs)/index.tsx         # Placeholder tab screen
│   │   ├── (auth)/login.tsx               # Placeholder login screen
│   │   └── _layout.tsx                    # Root layout
│   ├── src/                               # Scaffolding features, database (sqlite.ts), secure-store.ts
│   ├── app.json                           # Expo app configuration
│   ├── package.json                       # Minimal dependencies
│   └── tsconfig.json
│
├── pm-scheduler/                          # PM Background Scheduling Daemon [SKELETON AWAITING M16/M17]
│   ├── app/
│   │   ├── main.py                        # Minimal FastAPI with /health/live
│   │   ├── api/, core/, database/, events/, middleware/
│   │   └── modules/                       # occurrences/, preventive_maintenance/, trigger_evaluation/
│   ├── Dockerfile
│   ├── alembic.ini
│   └── pyproject.toml
│
├── notification-service/                  # Event-driven Notification Service [SKELETON ONLY]
│   └── app/main.py                        # Minimal FastAPI with /health/live
│
├── cbm-service/                           # Condition Monitoring Telemetry Analytics [SKELETON ONLY]
│   └── app/main.py                        # Minimal FastAPI with /health/live
│
├── pdm-service/                           # Predictive Anomaly Forecast Daemon [SKELETON ONLY]
│   └── app/main.py                        # Minimal FastAPI with /health/live
│
├── docker-compose.yml                     # Root docker-compose placeholder
├── Makefile                               # Developer automation shortcuts
├── MIGRATIONS_GUIDE.md                    # Permanent Team Database Migration Engineering Guide
├── README.md                              # Repository overview
└── SETUP_GUIDE.md                         # Platform local development onboarding guide
```

---

## 5. Technology Stack and Versions

All installed technology versions have been inspected directly from `package.json`, `pyproject.toml`, and lock manifests:

### Web Frontend Stack
| Category | Technology | Installed Version | Location / Manifest | Role & Status |
|:---|:---|:---|:---|:---|
| Framework | React | `^18.3.1` | `web-frontend/package.json` | View engine |
| Language | TypeScript | `^5.5.4` | `web-frontend/package.json` | Static type safety |
| Build Tool | Vite | `^5.4.3` | `web-frontend/package.json` | Bundler & dev server |
| Routing | React Router DOM | `^6.26.0` | `web-frontend/package.json` | Client-side routing |
| Styling | Tailwind CSS | `^3.4.11` | `web-frontend/package.json` | Utility styling & tokens |
| Component Primitives | Radix UI | `^2.1.0` (Label), `^1.1.0` (Slot, Separator) | `web-frontend/package.json` | Accessible headless controls |
| Iconography | Lucide React | `^0.446.0` | `web-frontend/package.json` | Vector UI icons |
| HTTP Client | Axios | `^1.7.4` | `web-frontend/package.json` | REST communication |
| Server State & Caching | TanStack Query | `^5.56.0` | `web-frontend/package.json` | Asynchronous cache & sync |
| Global Client State | Zustand | `^4.5.5` | `web-frontend/package.json` | In-memory session & UI prefs |
| Form Management | React Hook Form | `^7.53.0` | `web-frontend/package.json` | Controlled forms |
| Schema Validation | Zod | `^3.23.8` | `web-frontend/package.json` | Client input validation |
| Unit Testing | Vitest | `^2.0.5` | `web-frontend/package.json` | Test runner |
| DOM Testing | React Testing Library | `^16.0.1` | `web-frontend/package.json` | Component integration tests |

### Backend Stack (`main-backend`)
| Category | Technology | Installed Version | Location / Manifest | Role & Status |
|:---|:---|:---|:---|:---|
| Language | Python | `>=3.10` (Runtime: `3.10.0`) | `main-backend/pyproject.toml` | Server runtime |
| Web Framework | FastAPI | `>=0.111,<1.0` (v0.115+) | `main-backend/pyproject.toml` | REST API framework |
| ASGI Server | Uvicorn | `>=0.29,<1.0` | `main-backend/pyproject.toml` | High-performance server |
| Relational ORM | SQLAlchemy | `>=2.0.30,<3.0` | `main-backend/pyproject.toml` | Async 2.0 ORM & Core |
| PostgreSQL Driver | Psycopg 3 | `>=3.1,<4.0` (`psycopg[binary]`) | `main-backend/pyproject.toml` | Async DB communication |
| Migrations | Alembic | `>=1.13,<2.0` | `main-backend/pyproject.toml` | Version-controlled DDL |
| Config & Validation | Pydantic / Settings | `>=2.7,<3.0` / `>=2.3,<3.0` | `main-backend/pyproject.toml` | Contract & env management |
| Password Hashing | Argon2id (`argon2-cffi`) | `>=23.1,<25.0` | `main-backend/pyproject.toml` | Secure password hashing |
| JWT Tokens | PyJWT | `>=2.8,<3.0` | `main-backend/pyproject.toml` | Stateless access & setup tokens |
| Structured Logging | Structlog | `>=24.1,<25.0` | `main-backend/pyproject.toml` | JSON structured log streams |
| Testing | Pytest / Pytest-asyncio | `>=8.0,<9.0` / `>=0.23,<1.0` | `main-backend/pyproject.toml` | Async test execution |
| Static Linter | Ruff | `>=0.4,<1.0` | `main-backend/pyproject.toml` | Code formatting & linting |
| Type Checking | Mypy | `>=1.10,<2.0` | `main-backend/pyproject.toml` | Strict static type checks |

---

## 6. Application Entry Points

| Application | Entry Point Path | Startup Mechanism & Lifecycle |
|:---|:---|:---|
| **Web Frontend** | `web-frontend/src/main.tsx` | Mounts React root onto `#root` in `index.html`. Wraps `<App />` in `<React.StrictMode>`. Injects `globals.css`. |
| **Vite Bundler** | `web-frontend/vite.config.ts` | Configures React plugin, `@` path alias mapped to `src/`, and development server port. |
| **React Router** | `web-frontend/src/app/router.tsx` | `createBrowserRouter` registering 20 routes; renders `<AppRouter>` within `<QueryClientProvider>`. |
| **FastAPI Core** | `main-backend/app/main.py` | `create_app()` factory with `lifespan` context manager initializing connection pool, CORS, exception handlers, and `api_router`. |
| **Alembic Engine** | `main-backend/migrations/env.py` | Imports `app.database.all_models`, binds async database engine from `get_settings().async_database_url`. |
| **PM Scheduler** | `pm-scheduler/app/main.py` | Minimal FastAPI entry point exposing `/health/live`. |
| **Mobile App** | `mobile-frontend/app/_layout.tsx` | Expo Router entry wrapping tab and auth slot navigators. |

---

## 7. Overall Architecture

The platform follows a **Modular Monolith** architecture for the Core Domain with isolated satellite background daemons:

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        Web["Web Frontend (React 18 + Vite)"]
        Mobile["Mobile App (React Native / Expo - M14)"]
    end

    subgraph CoreService["Core Domain Monolith (main-backend)"]
        Router["FastAPI Central Router (/api/v1)"]
        AuthMiddleware["Auth & Scope Enforcement"]
        
        subgraph CoreModules["Active Core Modules"]
            IdentityMod["Identity & Setup"]
            AccessControlMod["Access Control & Policy Engine"]
            UsersMod["Users & Invitations"]
            TeamsMod["Teams & Shifts"]
        end
        
        RepoLayer["Repository Layer"]
        ORM["SQLAlchemy 2.0 Async"]
    end

    subgraph Database["Relational Storage (PostgreSQL 16)"]
        CoreSchema[("Schema: core (18 Tables)")]
        InventorySchema[("Schema: inventory (Future M15)")]
        PMSchema[("Schema: pm (Future M16)")]
    end

    subgraph Satellites["Asynchronous Daemon Services"]
        PMScheduler["pm-scheduler (Future M16/17)"]
        NotificationSvc["notification-service (Future)"]
        CBMSvc["cbm-service (Deferred)"]
        PDMSvc["pdm-service (Deferred)"]
    end

    Web -->|HTTP / REST + HttpOnly Cookie| Router
    Mobile -.->|HTTP / REST + Bearer Token| Router
    Router --> AuthMiddleware
    AuthMiddleware --> CoreModules
    CoreModules --> RepoLayer
    RepoLayer --> ORM
    ORM --> CoreSchema
    PMScheduler -.->|Async Scheduling| CoreSchema
    PMScheduler -.-> PMSchema
```

---

## 8. Backend Architecture & Patterns

The `main-backend` service adheres to strict clean architecture principles:

1. **Request Flow**:
   `HTTP Request` → `FastAPI Router` → `Dependencies (Security & DB Session)` → `Service Layer (Business Validation)` → `Repository Layer (Pure Queries)` → `SQLAlchemy 2.0 Async` → `PostgreSQL 16`.
2. **Session Lifecycle**:
   - `DbSession = Annotated[AsyncSession, Depends(get_db)]` supplies a request-scoped async session yielding a transaction commit on success and rollback on exceptions.
3. **Error Taxonomy**:
   - `AppError` base class with subclasses: `NotFoundError`, `ConflictError`, `ValidationError`, `AuthenticationError`, `AuthorizationError`, `LastAdminProtectionError`, `AdminSelfProtectionError`.
   - Handled uniformly by `app_error_handler` returning structured JSON: `{"error_code": "...", "message": "...", "details": {...}}`.

---

## 9. Backend Module Inventory

| Module Name | Purpose | Models | Schemas | Service & Repo | Router | Tests | Status |
|:---|:---|:---|:---|:---|:---|:---|:---|
| **`identity`** | Organization setup, auth sessions, profile, settings, shifts, depts | 14 models | `schemas.py`, `department_schemas.py` | `service.py`, `repository.py` | 3 routers | 4 test files | **IMPLEMENTED** |
| **`access_control`**| Roles, permissions, custom roles, policy engine | 4 models | `schemas.py` | `service.py`, `repository.py`, `policy_engine.py` | `router.py` | 4 test files | **IMPLEMENTED** |
| **`users`** | User management, invitations, profile updates, email change | Shares core models | `schemas.py` | `service.py`, `repository.py` | `router.py` | 6 test files | **IMPLEMENTED** |
| **`teams`** | Operational teams, memberships, team leads | Shares core models | `schemas.py` | `service.py`, `repository.py` | `router.py` | 3 test files | **IMPLEMENTED** |
| **`locations`** | Recursive physical location hierarchy & site scope | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M9 Next)** |
| **`assets`** | Maintainable equipment master & classifications | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M10)** |
| **`checklists`** | Checklists and execution instances | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M11)** |
| **`procedures`** | Standard operating procedures library | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M11)** |
| **`work_requests`**| Maintenance requests & conversion | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M12)** |
| **`work_orders`** | Work order lifecycle and execution engine | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M13)** |
| **`inventory`** | Parts catalog, stock balances, issues | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED (M15)** |
| **`inspections`** | Inspection rounds | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED** |
| **`vendors`** | Supplier & maintenance contractor directory | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED** |
| **`attachments`** | Document and binary attachments | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED** |
| **`audit`** | Historical audit trail viewer | Shares `core.audit_logs` | None | None | TODO stub | 0 tests | **PARTIALLY IMPLEMENTED (DB logs active)** |
| **`comments`** | Work order comment threads | None | None | None | TODO stub | 0 tests | **NOT IMPLEMENTED** |

---

## 10. Complete API Endpoint Catalogue (All 61 Operations)

This exhaustive inventory reflects every active route discovered from FastAPI's OpenAPI runtime:

| Domain | Method | Full URL Path | Operation ID & Summary | Auth Scheme | Permission / Scope | Handler Location |
|:---|:---|:---|:---|:---|:---|:---|
| **Health** | `GET` | `/health/live` | `health_live`: Liveness check | Public | None | `app/api/router.py:34` |
| **Health** | `GET` | `/health/ready` | `health_ready`: Database readiness | Public | None | `app/api/router.py:49` |
| **Setup** | `GET` | `/api/v1/setup/status` | `get_setup_status`: Check installation state | Public | None | `app/modules/identity/router.py:73` |
| **Setup** | `POST` | `/api/v1/setup/register-admin` | `register_admin`: First-run admin registration | Public | State: `NOT_STARTED` | `app/modules/identity/router.py:83` |
| **Setup** | `POST` | `/api/v1/setup/resume` | `resume_setup`: Resume incomplete setup | Public | Valid credentials | `app/modules/identity/router.py:102` |
| **Setup** | `GET` | `/api/v1/setup/organization` | `get_setup_wizard_state`: Wizard metadata | SetupToken | State: `SETUP_PENDING` | `app/modules/identity/router.py:116` |
| **Setup** | `POST` | `/api/v1/setup/organization` | `finalize_organization_setup`: Complete setup | SetupToken | State: `SETUP_PENDING` | `app/modules/identity/router.py:127` |
| **Auth** | `POST` | `/api/v1/auth/login` | `login`: Password authentication | Public | Account active | `app/modules/identity/router.py:161` |
| **Auth** | `POST` | `/api/v1/auth/refresh` | `refresh_token`: Rotate refresh token | RefreshCookie | Valid session | `app/modules/identity/router.py:179` |
| **Auth** | `POST` | `/api/v1/auth/logout` | `logout`: Invalidate session | AccessToken | Current user | `app/modules/identity/router.py:201` |
| **Auth** | `GET` | `/api/v1/auth/me` | `get_current_user_profile`: Auth user info | AccessToken | Current user | `app/modules/identity/router.py:215` |
| **Auth** | `POST` | `/api/v1/auth/password/change` | `change_password`: Change self password | AccessToken | Current user | `app/modules/identity/router.py:226` |
| **Org** | `GET` | `/api/v1/organization` | `get_organization_profile`: Org profile | AccessToken | `organization.profile.read` | `app/modules/identity/router.py:250` |
| **Org** | `PATCH`| `/api/v1/organization` | `update_organization_profile`: Update org | AccessToken | `organization.profile.manage` | `app/modules/identity/router.py:263` |
| **Org** | `GET` | `/api/v1/organization/settings`| `get_organization_settings`: Org settings | AccessToken | `organization.profile.read` | `app/modules/identity/router.py:277` |
| **Org** | `PATCH`| `/api/v1/organization/settings`| `update_organization_settings`: Update settings| AccessToken | `organization.settings.manage`| `app/modules/identity/router.py:294` |
| **Roles** | `GET` | `/api/v1/roles` | `list_roles`: List system and custom roles | AccessToken | `rbac.roles.manage` OR assign | `app/modules/access_control/router.py:32` |
| **Roles** | `POST` | `/api/v1/roles` | `create_role`: Create custom role | AccessToken | `rbac.roles.manage` | `app/modules/access_control/router.py:88` |
| **Roles** | `GET` | `/api/v1/roles/{role_id}` | `get_role`: Role details & permissions | AccessToken | `rbac.roles.manage` | `app/modules/access_control/router.py:77` |
| **Roles** | `PATCH`| `/api/v1/roles/{role_id}` | `update_role`: Update custom role | AccessToken | `rbac.roles.manage` | `app/modules/access_control/router.py:109` |
| **Roles** | `DELETE`| `/api/v1/roles/{role_id}` | `deactivate_role`: Deactivate custom role | AccessToken | `rbac.roles.manage` | `app/modules/access_control/router.py:126` |
| **Permissions**|`GET`| `/api/v1/permissions` | `list_permissions`: Permissions catalogue | AccessToken | Authenticated | `app/modules/access_control/router.py:144` |
| **Users** | `POST` | `/api/v1/invitations/accept` | `accept_invitation`: Accept invite | Public | Valid invite token | `app/modules/users/router.py:40` |
| **Users** | `GET` | `/api/v1/users/invitations` | `list_invitations`: Organization invites | AccessToken | `users.read` / `users.invite` | `app/modules/users/router.py:81` |
| **Users** | `POST` | `/api/v1/users/invitations` | `invite_user`: Send employee invitation | AccessToken | `users.invite` | `app/modules/users/router.py:62` |
| **Users** | `POST` | `/api/v1/users/invitations/{invitation_id}/resend` | `resend_invitation`: Resend invite | AccessToken | `users.invite` | `app/modules/users/router.py:97` |
| **Users** | `POST` | `/api/v1/users/invitations/{invitation_id}/revoke` | `revoke_invitation`: Revoke invite | AccessToken | `users.invite` | `app/modules/users/router.py:115` |
| **Users** | `GET` | `/api/v1/users/me/profile` | `get_my_profile`: Current user self-profile | AccessToken | Authenticated (All roles) | `app/modules/users/router.py:135` |
| **Users** | `PATCH`| `/api/v1/users/me/profile` | `update_my_profile`: Update preferred name | AccessToken | Authenticated (All roles) | `app/modules/users/router.py:150` |
| **Users** | `GET` | `/api/v1/users/me/effective-permissions` | `get_my_effective_permissions`: Self perms | AccessToken | Authenticated | `app/modules/users/router.py:168` |
| **Users** | `GET` | `/api/v1/users` | `list_users`: Paginated user directory | AccessToken | `users.read` | `app/modules/users/router.py:188` |
| **Users** | `POST` | `/api/v1/users/email-change/verify` | `verify_email_change`: Confirm new email | Public | Valid verify token | `app/modules/users/router.py:217` |
| **Users** | `GET` | `/api/v1/users/{user_identifier}` | `get_user`: Specific user details | AccessToken | `users.read` | `app/modules/users/router.py:234` |
| **Users** | `GET` | `/api/v1/users/{user_identifier}/effective-permissions` | `get_user_effective_permissions`: Perms | AccessToken | `users.read` | `app/modules/users/router.py:250` |
| **Users** | `PATCH`| `/api/v1/users/{user_identifier}` | `update_user`: Update user profile | AccessToken | `users.manage_profiles` | `app/modules/users/router.py:266` |
| **Users** | `POST` | `/api/v1/users/{user_identifier}/email-change` | `initiate_email_change`: Start email change | AccessToken | `users.manage_profiles` | `app/modules/users/router.py:285` |
| **Users** | `GET` | `/api/v1/users/{user_identifier}/email-change/pending` | `get_pending_email_change`: Pending change | AccessToken | `users.manage_profiles` | `app/modules/users/router.py:305` |
| **Users** | `POST` | `/api/v1/users/{user_identifier}/email-change/resend` | `resend_email_change`: Resend email link | AccessToken | `users.manage_profiles` | `app/modules/users/router.py:326` |
| **Users** | `DELETE`| `/api/v1/users/{user_identifier}/email-change` | `cancel_email_change`: Cancel email change | AccessToken | `users.manage_profiles` | `app/modules/users/router.py:344` |
| **Users** | `PATCH`| `/api/v1/users/{user_identifier}/status` | `update_user_status`: Suspend / activate | AccessToken | `users.deactivate` | `app/modules/users/router.py:361` |
| **Users** | `POST` | `/api/v1/users/{user_identifier}/roles` | `assign_role`: Assign role to user | AccessToken | `users.assign_roles` | `app/modules/users/router.py:386` |
| **Users** | `DELETE`| `/api/v1/users/{user_identifier}/roles/{role_code}` | `revoke_role`: Revoke role from user | AccessToken | `users.assign_roles` | `app/modules/users/router.py:405` |
| **Users** | `GET` | `/api/v1/users/{user_identifier}/teams` | `list_user_teams`: Teams for user | AccessToken | `users.read` / `teams.read` | `app/modules/users/router.py:424` |
| **Teams** | `GET` | `/api/v1/teams` | `list_teams`: List operational teams | AccessToken | `teams.read` | `app/modules/teams/router.py:27` |
| **Teams** | `POST` | `/api/v1/teams` | `create_team`: Create new team | AccessToken | `teams.create` | `app/modules/teams/router.py:54` |
| **Teams** | `GET` | `/api/v1/teams/{team_id}` | `get_team`: Team details and members | AccessToken | `teams.read` | `app/modules/teams/router.py:73` |
| **Teams** | `PATCH`| `/api/v1/teams/{team_id}` | `update_team`: Update team name/code | AccessToken | `teams.update` | `app/modules/teams/router.py:89` |
| **Teams** | `PATCH`| `/api/v1/teams/{team_id}/status` | `update_team_status`: Activate/deactivate | AccessToken | `teams.update` | `app/modules/teams/router.py:108` |
| **Teams** | `POST` | `/api/v1/teams/{team_id}/members` | `add_team_member`: Add member to team | AccessToken | `teams.manage_members` | `app/modules/teams/router.py:130` |
| **Teams** | `DELETE`| `/api/v1/teams/{team_id}/members/{user_id}` | `remove_team_member`: Remove member | AccessToken | `teams.manage_members` | `app/modules/teams/router.py:153` |
| **Teams** | `PUT` | `/api/v1/teams/{team_id}/lead` | `set_team_lead`: Set or clear team lead | AccessToken | `teams.manage_members` | `app/modules/teams/router.py:173` |
| **Departments**|`GET`| `/api/v1/departments` | `list_departments`: List departments | AccessToken | `departments.read` | `app/modules/identity/departments_router.py:25` |
| **Departments**|`POST`| `/api/v1/departments` | `create_department`: Create department | AccessToken | `departments.manage` | `app/modules/identity/departments_router.py:53` |
| **Departments**|`GET`| `/api/v1/departments/{department_id}` | `get_department`: Department details | AccessToken | `departments.read` | `app/modules/identity/departments_router.py:111` |
| **Departments**|`PATCH`| `/api/v1/departments/{department_id}`| `update_department`: Update department | AccessToken | `departments.manage` | `app/modules/identity/departments_router.py:133` |
| **Departments**|`DELETE`| `/api/v1/departments/{department_id}`| `delete_department`: Archive department | AccessToken | `departments.manage` | `app/modules/identity/departments_router.py:183` |
| **Shifts** | `GET` | `/api/v1/shifts` | `list_shifts`: List operational shifts | AccessToken | `shifts.read` | `app/modules/identity/shifts_router.py:25` |
| **Shifts** | `POST` | `/api/v1/shifts` | `create_shift`: Create shift | AccessToken | `shifts.manage` | `app/modules/identity/shifts_router.py:56` |
| **Shifts** | `GET` | `/api/v1/shifts/{shift_id}` | `get_shift`: Get shift details | AccessToken | `shifts.read` | `app/modules/identity/shifts_router.py:116` |
| **Shifts** | `PATCH`| `/api/v1/shifts/{shift_id}` | `update_shift`: Update shift hours | AccessToken | `shifts.manage` | `app/modules/identity/shifts_router.py:138` |
| **Shifts** | `DELETE`| `/api/v1/shifts/{shift_id}` | `delete_shift`: Deactivate shift | AccessToken | `shifts.manage` | `app/modules/identity/shifts_router.py:195` |

---

## 11. Authentication and API Security Matrix

| Endpoint Group | Auth Type | Minimum Role / Permission | Tenant Boundary Enforcement |
|:---|:---|:---|:---|
| `/health/*` | None (Public) | None | N/A |
| `/api/v1/setup/register-admin`, `/resume`, `/status` | None (Public) | Singleton Setup State validation | Global installation singleton |
| `/api/v1/setup/organization` | SetupToken (Bearer) | Valid unexpired setup token (`scope="setup"`) | Organization row lock & activation |
| `/api/v1/auth/login`, `/invitations/accept`, `/email-change/verify` | None (Public) | Valid credentials or single-use opaque tokens | Scoped by invitation / verification token |
| `/api/v1/auth/refresh` | HTTP-only Cookie | Refresh token hash in `core.user_sessions` | Scoped to active user account |
| `/api/v1/auth/me`, `/password/change`, `/logout` | AccessToken | Authenticated user (`current_user`) | Scoped to user's `organization_id` |
| `/api/v1/organization` (GET/PATCH) | AccessToken | `organization.profile.read` / `.manage` | Enforced by `actor.organization_id` |
| `/api/v1/organization/settings` | AccessToken | `organization.settings.manage` | Enforced by `actor.organization_id` |
| `/api/v1/roles` (GET/POST/PATCH/DELETE) | AccessToken | `rbac.roles.manage` (or assignable roles) | Enforced by `actor.organization_id` + system role immutability |
| `/api/v1/users/me/profile` (GET/PATCH) | AccessToken | Authenticated user (Universal access) | Scoped to `current_user.id` |
| `/api/v1/users` (List/Get) | AccessToken | `users.read` | Enforced by `actor.organization_id` |
| `/api/v1/users/{id}` (Update Profile) | AccessToken | `users.manage_profiles` | Enforced by `actor.organization_id` |
| `/api/v1/users/{id}/status` | AccessToken | `users.deactivate` | Target organization check + Last-Admin protection |
| `/api/v1/users/{id}/roles` (Assign/Revoke) | AccessToken | `users.assign_roles` | Policy Engine hierarchy + Last-Admin protection |
| `/api/v1/teams` (CRUD) | AccessToken | `teams.read`, `teams.create`, `teams.update` | Enforced by `actor.organization_id` |
| `/api/v1/teams/{id}/members`, `/lead` | AccessToken | `teams.manage_members` | Target member must belong to actor's organization |
| `/api/v1/departments` (CRUD) | AccessToken | `departments.read` / `departments.manage` | Enforced by `actor.organization_id` |
| `/api/v1/shifts` (CRUD) | AccessToken | `shifts.read` / `shifts.manage` | Enforced by `actor.organization_id` |

---

## 12. Frontend Routing and Screen Inventory

The frontend registers **20 routes** in `web-frontend/src/app/router.tsx`:

| Route Path | Page Component | Protected? | Required Permission | Feature Area |
|:---|:---|:---|:---|:---|
| `/login` | `LoginPage` | No | Public | Auth |
| `/register` | `RegisterPage` | No | Public (First-run) | Setup |
| `/setup/organization` | `OrganizationSetupPage` | No | SetupToken in store | Setup |
| `/setup/resume` | `SetupResumePage` | No | Public | Setup |
| `/invitations/accept` | `AcceptInvitationPage` | No | Public (Invite Token) | Users |
| `/verify-email` | `VerifyEmailPage` | No | Public (Verify Token) | Users |
| `/` | `DashboardPage` | Yes | Authenticated | Dashboard |
| `/profile` | `ProfilePage` | Yes | Authenticated (All roles) | Profile |
| `/departments` | `DepartmentsPage` | Yes | `departments.read` | Departments |
| `/shifts` | `ShiftsPage` | Yes | `shifts.read` | Shifts |
| `/teams` | `TeamsPage` | Yes | `teams.read` | Teams |
| `/users` | `UsersPage` | Yes | `users.read` | Users |
| `/users/:userIdentifier`| `UserDetailsPage` | Yes | `users.read` | Users |
| `/invitations` | `InvitationsPage` | Yes | `users.read` | Users |
| `/settings` | `SettingsPage` | Yes | `organization.profile.read` | Settings |
| `/settings/roles` | `RolesPage` | Yes | `rbac.roles.manage` | Roles |
| `/settings/roles/create`| `CreateRolePage` | Yes | `rbac.roles.manage` | Roles |
| `/settings/roles/:roleId`| `RoleDetailPage` | Yes | `rbac.roles.manage` | Roles |
| `/access-denied` | `AccessDeniedPage` | Yes | Authenticated | Foundation |
| `*` | `NotFoundPage` | No | Public | Foundation |

---

## 13. Frontend API Integration Map

All 8 API service modules under `web-frontend/src/lib/api/` funnel through the central Axios client (`src/lib/axios/client.ts`):

```mermaid
flowchart LR
    subgraph UIComponents["React UI Pages & Hooks"]
        LoginPage["LoginPage"]
        UsersPage["UsersPage & useUsersData"]
        UserDetailsPage["UserDetailsPage & useUserDetailsActions"]
        TeamsPage["TeamsPage & useTeamsData"]
        RolesPage["RolesPage & useRolesData"]
    end

    subgraph APIServices["src/lib/api/*.api.ts"]
        authApi["auth.api.ts"]
        usersApi["users.api.ts"]
        teamsApi["teams.api.ts"]
        rolesApi["roles.api.ts"]
        deptApi["departments.api.ts"]
        shiftApi["shifts.api.ts"]
    end

    subgraph Client["Central Axios Client"]
        AxiosClient["apiClient (src/lib/axios/client.ts)"]
        ReqInterceptor["Request Interceptor (Bearer Token Injection)"]
        RespInterceptor["Response Interceptor (Silent 401 Cookie Refresh Queue)"]
    end

    LoginPage --> authApi
    UsersPage --> usersApi
    UserDetailsPage --> usersApi
    TeamsPage --> teamsApi
    RolesPage --> rolesApi

    authApi --> AxiosClient
    usersApi --> AxiosClient
    teamsApi --> AxiosClient
    rolesApi --> AxiosClient
    deptApi --> AxiosClient
    shiftApi --> AxiosClient

    AxiosClient --> ReqInterceptor
    ReqInterceptor --> RespInterceptor
```


---

## 14. Database Architecture & Complete Table Catalogue

PostgreSQL 16 relational database with schema management strictly governed by Alembic.

### Active Schemas
- **`core`**: Fully implemented active schema hosting 18 operational tables.
- **`inventory`**: Empty / documented for M15.
- **`pm`**: Empty / documented for M16.

### Complete Table Inventory (18 Tables in Schema `core`)

#### 1. `core.organizations`
- **Purpose**: Multi-site organizational entity for the installation.
- **Columns**: `id` (UUID PK), `organization_code` (VARCHAR(24) UQ), `name` (VARCHAR(100)), `industry` (VARCHAR(100)), `country_code` (CHAR(2)), `organization_type` (VARCHAR(50)), `website` (TEXT), `address` (TEXT), `timezone` (VARCHAR(64)), `currency_code` (CHAR(3)), `estimated_team_size_range` (VARCHAR(20)), `organization_age_years` (INTEGER), `status` (VARCHAR(20)), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `organizations_age_years_ck`, `organizations_status_ck` (`ACTIVE`, `SUSPENDED`, `ARCHIVED`).

#### 2. `core.installation_setup`
- **Purpose**: Singleton lock orchestrating the 2-step first-run bootstrap.
- **Columns**: `singleton` (BOOLEAN PK DEFAULT TRUE), `state` (VARCHAR(24)), `initial_admin_user_id` (UUID FK -> `core.users.id`), `organization_id` (UUID FK -> `core.organizations.id`), `setup_started_at` (TIMESTAMPTZ), `completed_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `installation_singleton_ck` (`singleton = TRUE`), `installation_state_ck` (`NOT_STARTED`, `SETUP_PENDING`, `COMPLETED`).

#### 3. `core.organization_settings`
- **Purpose**: Operational configuration and maintenance policies.
- **Columns**: `id` (UUID PK), `organization_id` (UUID FK -> `core.organizations.id`), `mandatory_site_for_assets` (BOOLEAN), `only_allow_leaf_locations` (BOOLEAN), `allow_unassigned_members_to_contribute_to_work_order` (BOOLEAN), `working_days` (ARRAY), `default_work_start_time` (TIME), `default_work_end_time` (TIME), `fiscal_year_start_month` (SMALLINT), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).

#### 4. `core.users`
- **Purpose**: Authoritative identity record for all personnel.
- **Columns**: `id` (UUID PK), `user_code` (VARCHAR(24) UQ), `organization_id` (UUID FK -> `core.organizations.id`), `full_name` (VARCHAR(150)), `preferred_display_name` (VARCHAR(150) NULL), `email` (VARCHAR(320)), `normalized_email` (VARCHAR(320) UQ), `mobile_number` (VARCHAR(32)), `employee_id` (VARCHAR(80)), `department_id` (UUID FK -> `core.departments.id`), `status` (VARCHAR(24)), `force_password_change` (BOOLEAN), `email_verified_at` (TIMESTAMPTZ), `last_login_at` (TIMESTAMPTZ), `activated_at` (TIMESTAMPTZ), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `users_status_ck` (`PENDING`, `ACTIVE`, `SUSPENDED`, `DISABLED`), `users_setup_org_state_ck`.

#### 5. `core.auth_identities`
- **Purpose**: Local authentication credential repository.
- **Columns**: `id` (UUID PK), `user_id` (UUID FK -> `core.users.id`), `provider` (VARCHAR(20) DEFAULT 'local'), `password_hash` (TEXT), `created_at` (TIMESTAMPTZ), `last_used_at` (TIMESTAMPTZ).
- **Constraints**: `auth_identities_user_provider_uq`, `auth_identity_provider_ck`.

#### 6. `core.user_sessions`
- **Purpose**: Refresh token rotation and active session tracking.
- **Columns**: `id` (UUID PK), `user_id` (UUID FK -> `core.users.id`), `refresh_token_hash` (TEXT UQ), `created_at` (TIMESTAMPTZ), `expires_at` (TIMESTAMPTZ), `revoked_at` (TIMESTAMPTZ), `ip_address` (INET), `user_agent` (TEXT), `last_seen_at` (TIMESTAMPTZ).

#### 7. `core.user_invitations`
- **Purpose**: Employee onboarding invitation lifecycle.
- **Columns**: `id` (UUID PK), `organization_id` (UUID FK -> `core.organizations.id`), `user_id` (UUID FK -> `core.users.id`), `invited_by_user_id` (UUID FK -> `core.users.id`), `token_hash` (TEXT UQ), `status` (VARCHAR(20)), `expires_at` (TIMESTAMPTZ), `accepted_at` (TIMESTAMPTZ), `revoked_at` (TIMESTAMPTZ), `created_at` (TIMESTAMPTZ).
- **Constraints**: `user_invitations_status_ck` (`PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED`).

#### 8. `core.password_reset_tokens`
- **Purpose**: Secure password recovery token tracking.
- **Columns**: `id` (UUID PK), `user_id` (UUID FK -> `core.users.id`), `token_hash` (TEXT UQ), `expires_at` (TIMESTAMPTZ), `used_at` (TIMESTAMPTZ), `created_at` (TIMESTAMPTZ).

#### 9. `core.email_change_verifications`
- **Purpose**: Verified email change lifecycle and cryptographic token tracking.
- **Columns**: `id` (UUID PK), `user_id` (UUID FK -> `core.users.id`), `new_email` (VARCHAR(320)), `new_normalized_email` (VARCHAR(320)), `token_hash` (TEXT UQ), `status` (VARCHAR(24)), `expires_at` (TIMESTAMPTZ), `verified_at` (TIMESTAMPTZ), `created_at` (TIMESTAMPTZ).

#### 10. `core.roles`
- **Purpose**: Built-in system roles and organization-scoped custom roles.
- **Columns**: `id` (UUID PK), `organization_id` (UUID FK -> `core.organizations.id` NULL for system roles), `code` (VARCHAR(50)), `name` (VARCHAR(100)), `description` (TEXT), `is_system` (BOOLEAN), `is_active` (BOOLEAN), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `roles_code_org_uq` UNIQUE (`code`, `organization_id`).

#### 11. `core.permissions`
- **Purpose**: Canonical permissions registry.
- **Columns**: `id` (UUID PK), `code` (VARCHAR(120) UQ), `module_code` (VARCHAR(50)), `resource_code` (VARCHAR(80)), `action_code` (VARCHAR(50)), `description` (TEXT), `assignable_to_custom_roles` (BOOLEAN), `created_at` (TIMESTAMPTZ).

#### 12. `core.role_permissions`
- **Purpose**: Junction table linking roles to permissions.
- **Columns**: `role_id` (UUID PK FK -> `core.roles.id`), `permission_id` (UUID PK FK -> `core.permissions.id`), `created_at` (TIMESTAMPTZ).

#### 13. `core.user_roles`
- **Purpose**: Junction table assigning roles to users with assignment provenance.
- **Columns**: `user_id` (UUID PK FK -> `core.users.id`), `role_id` (UUID PK FK -> `core.roles.id`), `assigned_by_user_id` (UUID FK -> `core.users.id`), `assigned_at` (TIMESTAMPTZ).

#### 14. `core.departments`
- **Purpose**: Organizational functional divisions.
- **Columns**: `id` (UUID PK), `organization_id` (UUID FK -> `core.organizations.id`), `department_code` (VARCHAR(40)), `name` (VARCHAR(120)), `description` (TEXT), `status` (VARCHAR(20)), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `departments_org_code_uq`, `departments_org_name_uq`, `departments_status_ck` (`ACTIVE`, `ARCHIVED`).

#### 15. `core.shifts`
- **Purpose**: Operational working hours and shift timing.
- **Columns**: `id` (UUID PK), `organization_id` (UUID FK -> `core.organizations.id`), `shift_code` (VARCHAR(40)), `name` (VARCHAR(120)), `description` (TEXT), `start_time` (TIME), `end_time` (TIME), `crosses_midnight` (BOOLEAN), `status` (VARCHAR(20)), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `shifts_org_code_uq`, `shifts_status_ck` (`ACTIVE`, `INACTIVE`).

#### 16. `core.teams`
- **Purpose**: Operational maintenance and technician crews.
- **Columns**: `id` (UUID PK), `organization_id` (UUID FK -> `core.organizations.id`), `team_code` (VARCHAR(40)), `name` (VARCHAR(120)), `description` (TEXT), `department_id` (UUID FK -> `core.departments.id`), `team_lead_user_id` (UUID FK -> `core.users.id`), `status` (VARCHAR(20)), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Constraints**: `teams_org_code_uq`, `teams_org_name_uq`, `teams_status_ck` (`ACTIVE`, `INACTIVE`).

#### 17. `core.team_memberships`
- **Purpose**: Team membership roster.
- **Columns**: `team_id` (UUID PK FK -> `core.teams.id`), `user_id` (UUID PK FK -> `core.users.id`), `joined_at` (TIMESTAMPTZ), `is_lead` (BOOLEAN DEFAULT FALSE).

#### 18. `core.audit_logs`
- **Purpose**: Immutable security and administrative audit event trail.
- **Columns**: `id` (UUID PK), `actor_user_id` (UUID FK -> `core.users.id`), `event_code` (VARCHAR(120)), `target_type` (VARCHAR(80)), `target_id` (UUID), `occurred_at` (TIMESTAMPTZ), `source_ip` (INET), `user_agent` (TEXT), `metadata` (JSONB).

---

## 15. Database Entity-Relationship Diagrams

### Diagram 1: Identity, Organization & Setup
```mermaid
erDiagram
    organizations ||--o| installation_setup : "references"
    organizations ||--o| organization_settings : "configures"
    organizations ||--o{ users : "employs"
    organizations ||--o{ departments : "contains"
    organizations ||--o{ shifts : "defines"
    organizations ||--o{ teams : "organizes"
    organizations ||--o{ roles : "scopes custom roles"

    users ||--o{ auth_identities : "authenticates via"
    users ||--o{ user_sessions : "maintains"
    users ||--o{ user_invitations : "receives"
    users ||--o{ password_reset_tokens : "resets via"
    users ||--o{ email_change_verifications : "verifies"
    users ||--o{ audit_logs : "triggers"
```

### Diagram 2: RBAC, Teams & Organization Foundations
```mermaid
erDiagram
    users ||--o{ user_roles : "assigned"
    roles ||--o{ user_roles : "grants"
    roles ||--o{ role_permissions : "includes"
    permissions ||--o{ role_permissions : "granted to"

    departments ||--o{ users : "assigns"
    departments ||--o{ teams : "groups"
    teams ||--o{ team_memberships : "enrolls"
    users ||--o{ team_memberships : "member of"
    users ||--o| teams : "leads"
```

---

## 16. Alembic Migration Audit

The migration chain under `main-backend/migrations/versions/` forms a strictly linear, verified history:

| Revision ID | Description | Down Revision | Schema Changes & Seeds | Downgrade Tested? |
|:---|:---|:---|:---|:---|
| `0001` | `initial_identity_core` | `None` | Creates `core` schema, initial 14 tables, constraints, indexes | Yes |
| `0002` | `seed_roles_permissions` | `0001` | Seeds 4 built-in roles (`ADMIN`, `MANAGER`, `SUPERVISOR`, `OPERATOR_TECHNICIAN`) and initial 24 permissions | Yes |
| `0003` | `milestone8_permissions` | `0002` | Adds 9 permissions for users.update, teams, departments, shifts | Yes |
| `0004` | `team_admin_and_invitation_policy`| `0003` | Team enhancements and invitation authorization policies | Yes |
| `0005` | `custom_roles_and_organization_scoping`| `0004` | Scopes roles to `organization_id`, enables custom role creation | Yes |
| `0006` | `users_manage_profiles_and_preferred_name`| `0005` | Adds `preferred_display_name` column, `core.email_change_verifications` table, seeds `users.manage_profiles` | Yes |
| `0007` | `rename_operator_technician_to_technician`| `0006` | In-place rename of built-in role `OPERATOR_TECHNICIAN` -> `TECHNICIAN` with collision detection | Yes |

---

## 17. RBAC and Permission Catalogue (All 34 Permissions)

| Permission Code | Module | Resource | Action | Description | Assignable to Custom Roles? | Built-in Grants |
|:---|:---|:---|:---|:---|:---|:---|
| `organization.profile.read` | organization | profile | read | View organization profile | False | `ADMIN`, `MANAGER` |
| `organization.profile.manage` | organization | profile | manage | Manage organization profile | False | `ADMIN` |
| `organization.settings.manage` | organization | settings | manage | Manage organization settings | False | `ADMIN` |
| `rbac.roles.manage` | rbac | roles | manage | Define and assign roles | False | `ADMIN` |
| `rbac.permissions.read` | rbac | permissions | read | View permissions catalogue | False | `ADMIN`, `MANAGER` |
| `users.read` | users | users | read | View users in organization | True | `ADMIN`, `MANAGER` |
| `users.invite` | users | users | invite | Invite new users | True | `ADMIN`, `MANAGER` |
| `users.update` | users | users | update | Update user profile and details | True | `ADMIN`, `MANAGER` |
| `users.manage_profiles` | users | users | manage | Update profile & change email | False | `ADMIN` |
| `users.assign_roles` | users | roles | assign | Assign permitted roles to users | False | `ADMIN`, `MANAGER` |
| `users.deactivate` | users | users | deactivate | Deactivate or suspend users | False | `ADMIN`, `MANAGER` |
| `teams.read` | teams | teams | read | View teams & memberships | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `teams.create` | teams | teams | create | Create operational teams | True | `ADMIN`, `MANAGER` |
| `teams.update` | teams | teams | update | Update team details and status | True | `ADMIN`, `MANAGER` |
| `teams.manage_members` | teams | members | manage | Manage team members & leads | True | `ADMIN`, `MANAGER` |
| `departments.read` | organization | departments | read | View departments | True | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `departments.manage` | organization | departments | manage | Create & manage departments | False | `ADMIN` |
| `shifts.read` | organization | shifts | read | View operational shifts | True | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `shifts.manage` | organization | shifts | manage | Create & manage operational shifts | False | `ADMIN` |
| `work_orders.read` | work_orders | work_orders | read | View work orders | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `work_orders.create` | work_orders | work_orders | create | Create work orders | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `work_orders.assign` | work_orders | work_orders | assign | Assign work orders | True | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `work_orders.approve` | work_orders | work_orders | approve | Approve work orders | True | `ADMIN`, `MANAGER` |
| `work_orders.start` | work_orders | work_orders | start | Start work order execution | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `work_orders.complete` | work_orders | work_orders | complete | Mark work order completed | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `work_orders.verify` | work_orders | work_orders | verify | Verify completed work order | True | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `work_orders.close` | work_orders | work_orders | close | Close work order | True | `ADMIN`, `MANAGER` |
| `assets.read` | assets | assets | read | View assets | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `assets.create` | assets | assets | create | Create assets | True | `ADMIN`, `MANAGER` |
| `assets.update` | assets | assets | update | Update assets | True | `ADMIN`, `MANAGER`, `SUPERVISOR` |
| `pm.schedules.read` | pm | schedules | read | View PM schedules | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `pm.schedules.manage` | pm | schedules | manage | Create & manage PM schedules | True | `ADMIN`, `MANAGER` |
| `inventory.read` | inventory | inventory | read | View inventory items | True | `ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN` |
| `inventory.issue` | inventory | inventory | issue | Issue inventory parts | True | `ADMIN`, `MANAGER`, `SUPERVISOR` |

---

## 18. Module-by-Module Product Audit

### A. Identity & Organization (M1–M6) — VERIFIED COMPLETE
- **Backend**: Organization setup, login, logout, silent refresh, self-profile, password management, organization profile, settings.
- **Database**: `core.organizations`, `core.installation_setup`, `core.organization_settings`, `core.users`, `core.auth_identities`, `core.user_sessions`.
- **Frontend**: Full split-screen login, register, 2-step setup wizard, resume flow, profile page, settings page.
- **Verification**: Verified with 152 backend tests and 267 frontend tests passing.

### B. Users, Teams & Organization Foundations (M8) — VERIFIED COMPLETE
- **Backend**: User directory with search/filters, user details, invitation lifecycle, verified email change, team roster, team lead assignment, department CRUD, shift CRUD.
- **Database**: `core.departments`, `core.shifts`, `core.teams`, `core.team_memberships`, `core.user_invitations`, `core.email_change_verifications`.
- **Frontend**: `UsersPage`, `UserDetailsPage` drawer with sleek transition, `InvitationsPage`, `TeamsPage`, `DepartmentsPage`, `ShiftsPage`.
- **Verification**: Fully covered by unit tests, confirmation dialog tests, and cross-screen regression flows.

### C. Locations (M9) — NOT IMPLEMENTED
- **Specification**: `docs/architecture/Generic_CMMS_Locations_V1.md` mandates a recursive parent-child location table in `core.locations`, site/plant ancestry resolution, location type validation, QR code fields, and location scope checks.
- **Backend Implementation**: `main-backend/app/modules/locations/` contains only skeleton `# TODO` stubs.
- **Database Implementation**: Zero tables, zero migrations.
- **Frontend Implementation**: `web-frontend/src/features/locations/` contains only `.gitkeep` files.
- **Status**: **Next Planned Milestone (M9)**. Must be implemented before Assets.

### D. Assets (M10) — NOT IMPLEMENTED (BLOCKED BY M9)
- **Specification**: `docs/architecture/Generic_CMMS_Assets_V1.md` mandates equipment master registry, asset classes, asset levels, parent asset hierarchy, location foreign keys, technical specs, criticality ratings, and QR codes.
- **Backend Implementation**: `main-backend/app/modules/assets/` contains only skeleton `# TODO` stubs.
- **Database Implementation**: Zero tables, zero migrations.
- **Frontend Implementation**: `web-frontend/src/features/assets/` contains only `.gitkeep` files.
- **Status**: **Pending M9 Completion**.

### E. Procedures & Checklists (M11) — NOT IMPLEMENTED
- **Specification**: `docs/architecture/Generic_CMMS_Checklists_V1.1_Updated.md`.
- **Implementation**: Stubs only in `main-backend/app/modules/procedures/` and `checklists/`. Zero tables.

### F. Work Requests (M12) — NOT IMPLEMENTED
- **Specification**: `docs/architecture/Generic_CMMS_Work_Orders_and_Work_Requests_V1.1_Updated.md`.
- **Implementation**: Stubs only in `main-backend/app/modules/work_requests/`. Zero tables.

### G. Core Work Orders (M13) — NOT IMPLEMENTED
- **Specification**: Work Order Engine & Node-Based Workflow.
- **Implementation**: Stubs only in `main-backend/app/modules/work_orders/`. Zero tables.

### H. Mobile Application (M14) — SKELETON ONLY
- **Implementation**: Scaffolded React Native / Expo directory in `mobile-frontend/`. Awaiting M13 Work Order engine.

### I. Inventory & Spare Parts (M15) — NOT IMPLEMENTED
- **Specification**: `docs/architecture/Generic_CMMS_Inventory_and_Spare_Parts_V1.1_Updated.md`. Stubs only.

### J. Preventive Maintenance (M16–M18) — SKELETON ONLY
- **Specification**: `docs/architecture/Generic_CMMS_PM_Schedules_V1.1_Updated.md`. `pm-scheduler` daemon is minimal scaffold with `/health/live`.

---

## 19. Roadmap V1.3 Audit and Milestone Reconciliation

Comparison between the roadmap and physical repository evidence:

| Milestone | Scope | Roadmap Status | Actual Evidence Status | Discrepancy & Analysis |
|:---|:---|:---|:---|:---|
| **M0** | Repository audit & architecture lock | Completed | **VERIFIED COMPLETE** | Architecture docs and boundaries locked |
| **M1** | Backend foundation | Completed | **VERIFIED COMPLETE** | FastAPI factory, async connection pool, Alembic |
| **M2** | Identity and RBAC schema | Completed | **VERIFIED COMPLETE** | Migrations 0001-0002, core models |
| **M3** | Admin registration & Org Setup | Completed | **VERIFIED COMPLETE** | 2-step setup wizard, transactional activation |
| **M4** | Authentication lifecycle | Completed | **VERIFIED COMPLETE** | Argon2id, JWT, refresh cookies, session revocation |
| **M5** | Authorization enforcement | Completed | **VERIFIED COMPLETE** | Policy engine, permissions, Last-Admin protection |
| **M6** | Web frontend foundation & identity | Completed | **VERIFIED COMPLETE** | 20 routes, full industrial dark/light UI |
| **M7** | Identity security regression suite | Completed | **VERIFIED COMPLETE** | M7 backend & frontend test suites (267 web tests) |
| **M8** | Users, Teams, Depts, Shifts | Completed | **VERIFIED COMPLETE** | Backend APIs & full UI integrated |
| **M9** | Locations & Sites | **Next** | **NOT IMPLEMENTED** | Zero code; skeleton stubs only. Correctly scheduled as Next |
| **M10** | Assets | Pending | **NOT IMPLEMENTED** | Blocked by M9 database foreign key dependency |
| **M11** | Procedures & Checklists | Pending | **NOT IMPLEMENTED** | Stubs only |
| **M12** | Work Requests | Pending | **NOT IMPLEMENTED** | Stubs only |
| **M13** | Core Work Order Engine | Pending | **NOT IMPLEMENTED** | Stubs only |
| **M14** | Technician Mobile App | Pending | **SKELETON ONLY** | Minimal Expo scaffold; awaits M13 Work Orders |
| **M15** | Inventory & Spare Parts | Pending | **NOT IMPLEMENTED** | Stubs only |
| **M16** | PM Schedule Management | Pending | **NOT IMPLEMENTED** | Stubs only |
| **M17** | PM Occurrence Engine | Pending | **NOT IMPLEMENTED** | `pm-scheduler` minimal scaffold |
| **M18** | PM-to-Work-Order Integration | Pending | **NOT IMPLEMENTED** | Awaits M13 and M17 |
| **M19** | Integration & Release Readiness | Pending | **NOT IMPLEMENTED** | Awaits core modules |

---

## 20. Architectural and Technical Gap Analysis

### 1. Milestone Sequencing Gaps (CRITICAL)
- **Finding ID**: `GAP-ARCH-01`
- **Severity**: **Critical**
- **Description**: Milestone M10 (Assets) cannot be implemented before Milestone M9 (Locations).
- **Evidence**: `docs/architecture/Generic_CMMS_Assets_V1.md` lines 50–57 specifies that every asset references `location_id` as a foreign key to `core.locations(id)`. In `core.organization_settings`, flags `mandatory_site_for_assets` and `only_allow_leaf_locations` explicitly dictate asset-to-location placement rules.
- **Impact**: Implementing Assets without Locations would require mock location IDs or schema redesigns, violating data integrity rules.
- **Recommendation**: Strictly execute Milestone M9 (Locations) first.

### 2. Backend Type Check Warnings
- **Finding ID**: `GAP-BE-01`
- **Severity**: **Medium**
- **Description**: `mypy app` reports 23 type errors in 6 backend files (`teams/repository.py`, `teams/service.py`, `identity/shifts_router.py`, `identity/departments_router.py`, `users/service.py`, `users/router.py`).
- **Evidence**: Command `mypy app` output shows `Incompatible return value type (got Shift, expected ShiftOut)` and `Argument 2 has incompatible type UUID | None; expected UUID`.
- **Impact**: Runtime execution is unaffected (152 tests pass), but static analysis pipelines will fail strict gates.
- **Recommendation**: Resolve the 23 type annotations in a dedicated non-destructive maintenance pass.

### 3. Backend Code Style (Line Length)
- **Finding ID**: `GAP-BE-02`
- **Severity**: **Low**
- **Description**: `ruff check app` reports 61 errors, primarily E501 (line length > 100 characters) and a few unorganized imports.
- **Evidence**: Command `ruff check app` output.
- **Impact**: Code formatting inconsistency.
- **Recommendation**: Run `ruff check --fix app` and format long docstrings.

### 4. Background Services Scaffolding
- **Finding ID**: `GAP-DEPL-01`
- **Severity**: **Low / Informational**
- **Description**: `pm-scheduler`, `notification-service`, `cbm-service`, and `pdm-service` contain only minimal health endpoints. Root `docker-compose.yml` has empty `services: {}`.
- **Evidence**: `docker-compose.yml` line 4.
- **Impact**: Only `main-backend` and `web-frontend` can be run together today. Local compose setup must use `deployments/docker-compose/local/docker-compose.yml`.
- **Recommendation**: Follow the modular roadmap: maintain service independence until their respective milestones arrive.

---

## 21. Milestone M10 Readiness Assessment

Before considering Milestone M10 (Assets), this audit examined readiness across all layers:

1. **Is M9 (Locations) genuinely complete?**
   - **NO.** Zero database tables, zero migrations, zero routes, and zero UI screens exist for Locations.
2. **Are M10 dependencies ready?**
   - **NO.** M10 depends directly on `core.locations` for asset location placement, site scope resolution, and facility tree navigation.
3. **What backend foundation exists for Assets?**
   - `main-backend/app/modules/assets/` has empty skeleton files (`router.py`, `dependencies.py`, `enums.py`, `events.py`, `exceptions.py`).
   - The permissions `assets.read`, `assets.create`, and `assets.update` are already seeded in `core.permissions` and granted to `ADMIN`, `MANAGER`, `SUPERVISOR`, and `TECHNICIAN`.
4. **What database entities exist for Assets?**
   - Zero tables exist. A new additive migration (`0008_create_locations.py` followed by `0009_create_assets.py`) will be required.
5. **What frontend components can be reused?**
   - `AppShell`, `SidebarNavigation`, `Breadcrumbs`, `ThemeToggle`, `GlobalHeader`.
   - Standard controlled form fields: `TextField`, `SelectField`, `TextareaField`, `NumberField`, `FormField`.
   - Dialog primitives: `Modal.tsx`, `ConfirmDialog.tsx`.
   - UI primitives: `Button.tsx`, `Alert.tsx`.
   - TanStack Query hooks pattern with centralized query key factory.

---

## 22. Recommended Development Sequence

To preserve system integrity, data safety, and the approved architectural roadmap:

```text
Step 1: Execute Milestone M9 (Locations & Sites)
  ├── Alembic Migration 0008: Create core.locations table, constraints, tree indexes
  ├── Backend Module: locations models, repository, schemas, service, router (/api/v1/locations)
  ├── Authorization: Add locations.read, locations.manage permissions & RBAC grants
  ├── Frontend Feature: LocationsPage, tree navigation, location detail drawer, create/edit modal
  └── Verification: Local test cycle (upgrade -> downgrade -> upgrade), API tests, frontend tests

Step 2: Execute Milestone M10 (Assets & Equipment Master)
  ├── Alembic Migration 0009: Create core.assets table with FK -> core.locations.id
  ├── Backend Module: assets models, repository, schemas, service, router (/api/v1/assets)
  ├── Hierarchy & Rules: Equipment hierarchy, asset class/level, site resolution
  ├── Frontend Feature: AssetsPage, asset detail tabs, technical specs, QR code lookup
  └── Verification: Full regression suite, lint, typecheck, build

Step 3: Proceed with M11 (Procedures & Checklists) and M12 (Work Requests)
```

---

## 23. Final Project Status Summary

- **Repository Root**: `D:\Thanseer\generic-cmms-platform`
- **Active Backend Monolith**: `main-backend` (4 active modules, 12 scaffolded)
- **Active Web Application**: `web-frontend` (10 active features, 13 scaffolded)
- **Database Status**: `PostgreSQL 16`, schema `core`, 18 tables, migration head `0007`
- **Total API Operations**: 61 HTTP operations across 43 paths
- **Total Frontend Routes**: 20 registered client routes, 15 complete pages
- **Test Results**:
  - Web Frontend: **267 / 267 tests PASSED** (0 failures)
  - Web Lint & Typecheck: **0 errors, 0 warnings**
  - Web Build: **PASSED (Production bundle ready)**
  - Backend Tests: **152 / 152 tests PASSED** (0 failures)
  - Backend Lint & Types: 61 line-length warnings, 23 type annotation fixes pending
- **Current Milestone Target**: **Milestone M9 (Locations)** is the required next step before Milestone M10 (Assets).

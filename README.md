# Generic Industrial Maintenance Platform (CMMS)

## Purpose

This repository is a **structural scaffold** for the Generic Industrial Maintenance Platform. It establishes a consistent folder convention for the web application, mobile application, and five backend service boundaries. It is not a complete or production-ready implementation; placeholder files and minimal health endpoints exist only to make the structure easy to start from.

## Architecture baseline

- **Deployment model:** independent on-premises installation per customer.
- **Repository style:** monorepo with sibling application/service folders, matching the team's existing project convention.
- **Backend boundaries:** Core Domain, Notification & Escalation, PM Scheduler, CBM, and PdM.
- **Identity & Access:** an isolated module inside `main-backend/`, not a separate deployable service in V1.
- **Core architecture:** modular monolith inside `main-backend/`; specialised processing domains remain separate deployables.
- **Data ownership:** each service owns its data and must not directly write another service's tables. Integrate through APIs and agreed events.
- **Work execution:** PM, CBM, PdM, inspections, and Work Requests converge on the Core Domain Work Order engine.
- **Data stores:** PostgreSQL for transactional data; evaluate TimescaleDB for time-series workloads; select an S3-compatible object store after licensing and operations review.
- **Infrastructure:** Docker/Compose first; Nginx as reverse proxy/TLS endpoint initially. Kubernetes and a dedicated API gateway are deferred until a real requirement exists.

## Root directory guide

| Path | Responsibility | What belongs here |
|---|---|---|
| `web-frontend/` | Browser application | React + TypeScript app, Vite configuration, UI/features, web tests and assets. |
| `mobile-frontend/` | Technician/operator mobile app | React Native + Expo app, Expo Router screens, offline storage/synchronisation, mobile tests and assets. |
| `main-backend/` | Core Domain API | FastAPI application containing identity, master data, Work Requests/Orders, procedures, checklists, inspections, inventory, vendors and audit. |
| `notification-service/` | Notification delivery and escalation | Notification preferences, channel adapters, delivery history, retry handling and escalation processing. |
| `pm-scheduler/` | Preventive-maintenance processing | Schedule rules, trigger evaluation, due occurrences and requests to create PM Work Orders through Core. |
| `cbm-service/` | Condition-based maintenance | Signal ingestion adapters, condition rules, threshold evaluation, alarm lifecycle and alarm-to-Work-Order integration. |
| `pdm-service/` | Predictive maintenance | Feature processing, model registry/loading, inference, prediction history and technician feedback. |
| `api-contracts/` | Cross-application/API contracts | Versioned OpenAPI snapshots, event envelopes and JSON schemas. Do not put ORM models or shared business logic here. |
| `infrastructure/` | Infrastructure configuration | Nginx, database operations, object-storage setup, monitoring config and infrastructure scripts. |
| `deployments/` | Deployment composition | Local/customer deployment bundles and environment-specific Compose overlays. |
| `docs/` | Product and engineering documentation | Architecture, ERD, API conventions, Architecture Decision Records (ADRs), and deployment/runbooks. |
| `scripts/` | Repository-level developer/operations scripts | Lint/test helpers, local setup, release packaging and repository checks. Keep service-specific scripts inside their service where possible. |
| `.github/workflows/` | CI automation | Separate workflows for frontend quality, Python quality, tests, image builds and release checks. |
| `.env.example` | Environment-variable reference | Names and safe examples only. Never add live passwords, tokens, keys or customer secrets. |
| `docker-compose.yml` | Local development entry point | The compose file for local development once service images, ports, health checks and persistent volumes are defined. |
| `Makefile` | Common developer commands | Short aliases for linting, tests, local environment and packaging. |

## Service interaction rules

1. `main-backend/` is the owner of Work Orders. PM/CBM/PdM must request Work Order creation through the Core API or a documented event workflow; they must not insert into Core-owned Work Order tables.
2. A service must not use another service's database tables as its integration API. Cross-service integrations use versioned APIs/events and explicit contracts.
3. Events that trigger side effects must be handled idempotently. Retries must not create duplicate Work Orders, notifications, reservations or predictions.
4. Where reliable event delivery is required, use a transactional outbox/inbox approach rather than assuming a database write and message publish succeed atomically.
5. Keep sensor telemetry separate from normal transactional queries. Avoid placing high-frequency readings in ordinary Work Order tables.
6. Deployments are customer-specific. Configuration and secrets must be supplied by each installation, never committed to this repository.

## Naming and code organisation conventions

- Python packages and modules: `snake_case`; classes: `PascalCase`; functions/variables: `snake_case`.
- TypeScript/React components: `PascalCase.tsx`; hooks start with `use`; utility files use descriptive `kebab-case` or `camelCase` consistently within the frontend.
- Each backend service owns its `pyproject.toml`, `Dockerfile`, tests and migrations, even if the initial deployment uses one PostgreSQL server process.
- Feature code belongs near its feature. Global `components/`, `utils/` and `shared/` must contain genuinely reusable code only.
- Use `README.md` files to document module responsibilities and assumptions. Remove empty template files as implementation grows.
- Use Alembic migrations for schema changes. Never rely on manually editing a production schema.
- Prefer a modular monolith over splitting every table/domain into another deployment.

## Recommended developer workflow

1. Agree on an API/event contract before changing cross-service behavior.
2. Implement business rules in the owning feature/service layer, not directly in HTTP route handlers.
3. Add unit tests for domain rules and integration/API tests for persistence and permissions.
4. Run formatting, linting, type checks and tests before opening a pull request.
5. Update relevant architecture docs/ADRs when service boundaries, data ownership, or security behavior changes.
6. Test backup restoration and upgrade/rollback steps before delivering an on-premises release.

## What's intentionally not implemented

This scaffold does not contain the CMMS domain models, production authentication, migrations, event broker, real integrations, or complete Docker orchestration. `.gitkeep` files preserve empty directories and TODO markers identify the intended contents. Treat all configuration examples as templates, not secure production defaults.

## Suggested first implementation milestone

1. Establish formatting, linting, type checks and test conventions.
2. Implement Core database configuration and Alembic, followed by identity/RBAC and basic asset/location CRUD.
3. Implement Work Requests and the shared Work Order lifecycle.
4. Add versioned procedures/checklists and immutable execution snapshots.
5. Add PM scheduling, notifications, CBM and PdM incrementally behind explicit contracts.
6. Add production deployment, monitoring, backup, restore and upgrade validation.

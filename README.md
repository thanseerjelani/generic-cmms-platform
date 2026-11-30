# MaintOps — Generic Industrial Maintenance Platform (CMMS)

**MaintOps** is an on-premises, modular Computerized Maintenance Management System (CMMS) built for industrial manufacturing and facility operations. It provides role- and permission-based management for organizations, users, teams, departments, shifts, hierarchical locations, and a complete Asset Management suite (Asset Master, categories, recursive asset hierarchy, document attachments, CSV/XLSX/PDF export, and validated bulk upload), with planned modules for procedures/checklists, work requests, work orders, mobile field execution, inventory, and preventive maintenance.

> **Ready to run the project?** Follow the step-by-step instructions in the **[Setup Guide](./SETUP_GUIDE.md)** (covers Docker, Hybrid, and Native local setups) and the **[Migrations Guide](./MIGRATIONS_GUIDE.md)**.

---

## Available Services

| Service / Directory | Stack | Status | Responsibility |
|---|---|---|---|
| `web-frontend/` | React 18, TypeScript, Vite, Tailwind CSS v3, TanStack Query | Active | Primary web application for Admins, Managers, Supervisors, and Technicians. |
| `main-backend/` | FastAPI, SQLAlchemy 2.x, PostgreSQL, Alembic | Active | Core domain modular monolith: Identity & RBAC, Organization Setup, Users/Teams/Departments/Shifts, Locations & Scopes, Asset Management, File Storage, and Transactional Outbox. |
| `notification-service/` | FastAPI, RabbitMQ, SMTP / Mailpit, Alembic | Active | Asynchronous event consumer for email templating, invitation/notification dispatch, retries, and delivery history. |
| `pm-scheduler/` | Python, FastAPI, Alembic | Scaffolded (M16–M18) | Standalone preventive maintenance schedule evaluation and occurrence engine. |
| `mobile-frontend/` | React Native + Expo | Scaffolded (M14) | Dedicated Operator/Technician mobile field execution application. |
| `cbm-service/` | Python | Deferred | Condition-Based Maintenance (sensor telemetry ingestion and threshold alarms). |
| `pdm-service/` | Python | Deferred | Predictive Maintenance (feature processing, model inference, and anomaly forecasting). |

**Supporting Infrastructure (`deployments/` & `infrastructure/`):**
- **PostgreSQL** (`5432`) — Primary relational database (`generic_cmms_v1`) with logical schemas (`core`, `notifications`, etc.).
- **Nginx API Gateway** (`8080`) — Reverse proxy and rate limiter routing requests to backend services.
- **RabbitMQ** (`5672` / Management UI `15672`) — Message broker for transactional outbox event publishing and notification delivery.
- **Mailpit** (`1025` / Web Inbox `8025`) — Local SMTP capture server for testing emails during development.

---

## Quick Start: Clone & Setup

### 1. Clone the repository

```bash
git clone https://github.com/thanseerjelani/generic-cmms-platform.git
cd generic-cmms-platform
```

### 2. Create your `.env` file

Copy the root `.env.example` template to `.env`:

- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env
  ```
- **macOS / Linux:**
  ```bash
  cp .env.example .env
  ```

### 3. Configure the database host & secrets in `.env`

Open `.env` and **update the database host to `172.18.100.80`**:

```env
POSTGRES_HOST=172.18.100.80
NOTIFICATION_POSTGRES_HOST=172.18.100.80
```

Also replace all `change-me-...` placeholders (`POSTGRES_PASSWORD`, `JWT_SECRET`, `INVITATION_HANDOFF_KEY`, `INTERNAL_SERVICE_API_KEY`, `NOTIFICATION_INVITATION_HANDOFF_KEY`, `NOTIFICATION_INTERNAL_SERVICE_API_KEY`, `NOTIFICATION_POSTGRES_PASSWORD`, and `NOTIFICATION_RABBITMQ_PASSWORD`) with your environment's actual values. Never commit `.env` to version control.

### 4. Run the project

Refer to **[SETUP_GUIDE.md](./SETUP_GUIDE.md)** for full instructions on installing dependencies, running database migrations, and starting the platform using:
- **Option 1:** 100% Docker Setup
- **Option 2:** Hybrid Development Setup *(recommended for daily development)*
- **Option 3:** 100% Native Setup (Docker-free)

For database migration commands and conventions, see **[MIGRATIONS_GUIDE.md](./MIGRATIONS_GUIDE.md)**.

---

## Repository Structure

| Path | Purpose |
|---|---|
| `web-frontend/`, `mobile-frontend/` | Browser and mobile client applications. |
| `main-backend/`, `notification-service/`, `pm-scheduler/`, `cbm-service/`, `pdm-service/` | Backend domain services. |
| `api-contracts/` | Versioned OpenAPI snapshots, event envelopes, and JSON schemas. |
| `deployments/`, `infrastructure/` | Docker Compose stacks, Nginx gateway config, and operational scripts. |
| `docs/` | Architecture specifications, development roadmap, ADRs, and implementation reports. |
| `.github/` | CI workflows (`ci-python.yml`, `ci-web.yml`) and repository automation docs. |
| `.env.example` | Complete environment variable template (placeholders only, no real secrets). |
| `SETUP_GUIDE.md` | Complete onboarding and run guide for local development. |
| `MIGRATIONS_GUIDE.md` | Alembic database migration workflow and guidelines. |

---

## Architecture & Service Interaction Rules

1. **On-premises deployment:** Independent single-customer installation per organization (scoped via `organization_id`, not SaaS multi-tenancy).
2. **Modular monolith + specialized workers:** `main-backend` owns Identity, RBAC, Locations, Assets, and the Work Order engine; `notification-service`, `pm-scheduler`, `cbm-service`, and `pdm-service` remain isolated deployables.
3. **Strict data ownership:** Services own their database schemas and integrate via versioned APIs and transactional outbox events rather than cross-service table writes.
4. **Migration-driven schema:** All database changes use versioned, additive Alembic migrations.
5. **Security boundary:** Backend permission codes (`require_permission`) and location/organization scopes are always authoritative; secrets are never committed to version control.

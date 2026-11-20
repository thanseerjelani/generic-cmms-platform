# MaintOps — Pre-Assets Infrastructure & Integration Readiness Audit

**Document ID:** `DOC-ARCH-2026-11-AUDIT-01`  
**Repository:** `D:\Thanseer\generic-cmms-platform`  
**Active Branch:** `main`  
**Execution Mode:** READ-ONLY AUDIT & ARCHITECTURAL BASELINE  
**Audit Date:** November 20, 2026  
**Scope:** Main Backend, PM Scheduler, CBM Service, PDM Service, Notification Service, Web Frontend, Mobile Frontend, API Gateway, SMTP, and RabbitMQ.

---

## Table of Contents
1. [Section A: Executive Summary](#section-a-executive-summary)
2. [Section B: Comprehensive Service Inventory](#section-b-comprehensive-service-inventory)
3. [Section C: API Gateway & Reverse Proxy Audit](#section-c-api-gateway--reverse-proxy-audit)
4. [Section D: Authentication & Authorization Architecture](#section-d-authentication--authorization-architecture)
5. [Section E: Notification Service Audit](#section-e-notification-service-audit)
6. [Section F: SMTP Integration Readiness](#section-f-smtp-integration-readiness)
7. [Section G: RabbitMQ Integration Readiness](#section-g-rabbitmq-integration-readiness)
8. [Section H: Inter-Service Communication & Event Flow Analysis](#section-h-inter-service-communication--event-flow-analysis)
9. [Section I: Deployment & Network Architecture](#section-i-deployment--network-architecture)
10. [Section J: Live Test Results & Operational Verification](#section-j-live-test-results--operational-verification)
11. [Section K: Proposed Target Architecture & System Figures](#section-k-proposed-target-architecture--system-figures)
12. [Section L: Phased Implementation Roadmap](#section-l-phased-implementation-roadmap)
13. [Section M: Risks, Blockers & Classification Matrix](#section-m-risks-blockers--classification-matrix)
14. [Section N: File & Configuration Safety Confirmation](#section-n-file--configuration-safety-confirmation)

---

## Section A: Executive Summary

Before implementing the Assets Management module, this audit was conducted across all backend services, frontend applications, and deployment configurations to establish a factual infrastructure baseline.

### Key Audit Findings
1. **Production-Ready Core Monolith (`main-backend` & `web-frontend`)**:
   - `main-backend` is an operational FastAPI modular monolith running on Python 3.10+ with PostgreSQL 16 (`core` schema). It provides complete domain logic for identity, authentication, session lifecycle, RBAC access control, teams, departments, shifts, and a Plant-first hierarchical locations module (366 passing backend tests, 11 applied Alembic migrations).
   - `web-frontend` is a production-grade React 18 / TypeScript / Vite SPA with comprehensive state management (Zustand), server caching (TanStack Query), form validation (React Hook Form + Zod), and Adaptive Telemetry styling. All 170 Location unit/integration tests pass, TypeScript type checking has zero errors, and production builds complete cleanly.
2. **Scaffolded Microservices (`pm-scheduler`, `cbm-service`, `pdm-service`, `notification-service`)**:
   - `pm-scheduler`: Early scaffold containing configuration and database base files, but zero worker loops, zero business routes, and an empty Alembic migration folder.
   - `cbm-service` & `pdm-service`: Minimal scaffolds consisting only of directory taxonomies, placeholder READMEs, and a 10-line `main.py` exposing `GET /health/live`. Zero telemetry ingestion, zero rule engines, zero ML inference code, and zero database tables exist.
   - `notification-service`: Minimal scaffold with placeholder directories. Zero notification models, zero email delivery adapters, zero templates, and zero event listeners exist.
3. **Uninstalled Mobile Frontend (`mobile-frontend`)**:
   - While the Expo Router directory taxonomy exists, `package.json` contains empty dependencies (`{}`), zero packages are installed in `node_modules`, and no operational screens or API clients exist.
4. **Critical Missing Infrastructure Layers**:
   - **Centralized API Gateway**: **MISSING**. No reverse proxy or API gateway container exists. External clients target `main-backend` directly on port 8000. `infrastructure/nginx/` contains only `.gitkeep` files.
   - **Asynchronous Messaging (RabbitMQ)**: **MISSING**. No AMQP libraries (`aio-pika`, `pika`) are declared in any service. Zero producers, consumers, exchanges, queues, or outbox tables exist.
   - **Email Delivery (SMTP)**: **MISSING**. No SMTP libraries (`aiosmtplib`, `fastapi-mail`) are declared. User invitations currently expose raw tokens on-screen in development because no email delivery channel is operational.

---

## Section B: Comprehensive Service Inventory

### Consolidated Service Matrix

| Component | Language / Framework | Default Port | DB / Storage | Auth / Security | Status |
|---|---|---|---|---|---|
| **`main-backend`** | Python 3.10+ / FastAPI 0.111 / SQLAlchemy 2.0 | `8000` | PostgreSQL 16 (`core` schema) | Bearer JWT (HS256) + HTTP-only Cookie Refresh + Database RBAC | **OPERATIONAL** |
| **`pm-scheduler`** | Python 3.10+ / FastAPI / SQLAlchemy 2.0 | `8000` (mapped `8001:8000`) | PostgreSQL 16 (`pm` schema intended) | None implemented (stub comment) | **SCAFFOLD** |
| **`cbm-service`** | Python 3.11+ / FastAPI / SQLAlchemy 2.0 | `8000` (unmapped) | PostgreSQL / TimescaleDB (intended) | None implemented (stub comment) | **SCAFFOLD** |
| **`pdm-service`** | Python 3.11+ / FastAPI / SQLAlchemy 2.0 | `8000` (unmapped) | PostgreSQL / Object Store (intended) | None implemented (stub comment) | **SCAFFOLD** |
| **`notification-service`** | Python 3.11+ / FastAPI / SQLAlchemy 2.0 | `8000` (unmapped) | PostgreSQL (intended) | None implemented (stub comment) | **SCAFFOLD** |
| **`web-frontend`** | TypeScript / React 18 / Vite 5 / Tailwind v3 | `3000` | Local Browser (in-memory + cookie) | In-memory token storage + silent cookie refresh interceptor | **OPERATIONAL** |
| **`mobile-frontend`** | TypeScript / React Native / Expo Router | `8081` (default Expo) | SQLite + SecureStore (intended) | None implemented (TODO stubs) | **UNINSTALLED SCAFFOLD** |

---

### Detailed Component Audits

#### 1. `main-backend`
- **Folder Location:** `main-backend/`
- **Programming Language:** Python 3.10+
- **Framework & Version:** FastAPI `>=0.111,<1.0`, Uvicorn `>=0.29,<1.0`, Pydantic v2 `>=2.7,<3.0`, Structlog `>=24.1,<25.0`
- **Entry Point:** `app/main.py` (`create_app()` factory returning module-level `app`)
- **Startup Command:** `uvicorn app.main:app --host 0.0.0.0 --port 8000`
- **Default Port:** `8000` (Docker exposes `8000`, mapped to `127.0.0.1:8000:8000` in local Docker Compose)
- **API Base Prefix:** `/api/v1` for feature routes; root `/health` for orchestration probes
- **Health-Check Endpoints:**
  - `GET /health/live`: Unauthenticated process liveness check (`{"status": "ok"}`).
  - `GET /health/ready`: Database connectivity check (`SELECT 1`). Returns HTTP 503 if PostgreSQL is unreachable.
- **Database Technology:** PostgreSQL 16 using `psycopg` (binary v3) with async SQLAlchemy 2.0 connection pooling.
- **ORM & Migration Tooling:** SQLAlchemy 2.0 Declarative models; Alembic migrations under `main-backend/migrations/versions/` (11 linear migrations applied: `0001` through `0011`).
- **Authentication:** HS256 JWT access tokens signed with `JWT_SECRET`; opaque refresh tokens (SHA-256 hashed in `core.auth_sessions`) transmitted via HTTP-only secure cookies with automated rotation and reuse detection.
- **Authorization:** Authoritative database-backed RBAC (`require_permission("...")`). Checks granular permissions against `core.user_roles`, `core.role_permissions`, and `core.permissions`.
- **CORS Configuration:** `CORSMiddleware` in `app/main.py`. Allows `["*"]` when `APP_ENV == "local"`; restricts to `[settings.cmms_public_url]` in non-local environments.
- **Environment Variables:** `APP_ENV`, `LOG_LEVEL`, `CMMS_PUBLIC_URL`, `CORE_API_BASE_URL`, `API_PREFIX`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_POOL_TIMEOUT`, `DB_ECHO`, `JWT_SECRET`, `JWT_ISSUER`, `JWT_ACCESS_TTL_MINUTES`, `JWT_REFRESH_TTL_DAYS`, `SETUP_TOKEN_TTL_MINUTES`, `EXPOSE_INVITATION_TOKENS_IN_DEV`.
- **Dockerfile:** `main-backend/Dockerfile` (Multi-stage build based on `python:3.12-slim`).
- **Internal Service Dependencies:** Autonomous core domain service. Currently does not depend on downstream microservices.
- **Existing Tests:** Comprehensive pytest suite in `main-backend/tests/` (366 passing tests).
- **Implementation Maturity:** **High (Operational Core Monolith)**.

#### 2. `pm-scheduler`
- **Folder Location:** `pm-scheduler/`
- **Programming Language:** Python >=3.10
- **Framework & Version:** FastAPI, Uvicorn, Pydantic-settings, SQLAlchemy >=2.0, Psycopg 3, Alembic (declared in `pyproject.toml`)
- **Entry Point:** `app/main.py`
- **Startup Command:** `uvicorn app.main:app --host 0.0.0.0 --port 8000` (Mapped to host port `8001` in local compose)
- **Default Port:** `8000` internal, `8001` external host
- **API Base Prefix:** None mounted. `app/api/router.py` is empty and not included in `app/main.py`.
- **Health-Check Endpoints:** `GET /health/live` only (static `{"status": "ok"}`).
- **Database Technology:** PostgreSQL (Configured in `app/core/config.py` and `app/database/base.py` with dedicated metadata targeting schema `pm`).
- **ORM & Migration Tooling:** Alembic configured (`alembic.ini`, `migrations/env.py`), but `migrations/versions/` is empty (`.gitkeep` only). Zero tables created.
- **Authentication & Authorization:** **MISSING**. `app/core/security.py` contains only a 2-line comment referencing `main-backend`.
- **CORS Configuration:** None configured.
- **Environment Variables:** `APP_ENV`, `LOG_LEVEL`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_POOL_TIMEOUT`, `DB_ECHO`.
- **Dockerfile:** `pm-scheduler/Dockerfile`.
- **Internal Service Dependencies:** Designed to communicate with `core_domain` and `notification` (subdirectories exist with placeholder READMEs).
- **Existing Tests:** `tests/conftest.py` exists with zero test functions.
- **Implementation Maturity:** **Scaffold Only**.

#### 3. `cbm-service`
- **Folder Location:** `cbm-service/`
- **Programming Language:** Python >=3.11
- **Framework & Version:** FastAPI, Uvicorn, Pydantic-settings, SQLAlchemy >=2.0, Psycopg 3, Alembic (declared in `pyproject.toml`)
- **Entry Point:** `app/main.py`
- **Startup Command:** `uvicorn app.main:app --host 0.0.0.0 --port 8000`
- **Default Port:** `8000` internal (no host port mapped)
- **API Base Prefix:** None mounted.
- **Health-Check Endpoints:** `GET /health/live` only.
- **Database Technology:** Intended PostgreSQL / TimescaleDB. However, `app/core/config.py` is a 2-line `# TODO` stub.
- **ORM & Migration Tooling:** Empty Alembic directory (`.gitkeep`).
- **Authentication & Authorization:** **MISSING**.
- **CORS Configuration:** None.
- **Environment Variables:** None configured.
- **Dockerfile:** `cbm-service/Dockerfile`.
- **Internal Service Dependencies:** Placeholder folders for `modbus`, `mqtt`, `opcua`, `time_series`, and `core_domain`.
- **Existing Tests:** Zero tests.
- **Implementation Maturity:** **Scaffold Only**.

#### 4. `pdm-service`
- **Folder Location:** `pdm-service/`
- **Programming Language:** Python >=3.11
- **Framework & Version:** FastAPI, Uvicorn, Pydantic-settings, SQLAlchemy >=2.0, Psycopg 3, Alembic (declared in `pyproject.toml`)
- **Entry Point:** `app/main.py`
- **Startup Command:** `uvicorn app.main:app --host 0.0.0.0 --port 8000`
- **Default Port:** `8000` internal (no host port mapped)
- **API Base Prefix:** None mounted.
- **Health-Check Endpoints:** `GET /health/live` only.
- **Database Technology:** Intended PostgreSQL / MinIO object storage. `app/core/config.py` is a `# TODO` stub.
- **ORM & Migration Tooling:** Empty Alembic directory (`.gitkeep`).
- **Authentication & Authorization:** **MISSING**.
- **CORS Configuration:** None.
- **Environment Variables:** None configured.
- **Dockerfile:** `pdm-service/Dockerfile`.
- **Internal Service Dependencies:** Placeholder folders for `inference`, `model_registry`, `object_storage`, and `time_series`.
- **Existing Tests:** Zero tests.
- **Implementation Maturity:** **Scaffold Only**.

#### 5. `notification-service`
- **Folder Location:** `notification-service/`
- **Programming Language:** Python >=3.11
- **Framework & Version:** FastAPI, Uvicorn, Pydantic-settings, SQLAlchemy >=2.0, Psycopg 3, Alembic (declared in `pyproject.toml`)
- **Entry Point:** `app/main.py`
- **Startup Command:** `uvicorn app.main:app --host 0.0.0.0 --port 8000`
- **Default Port:** `8000` internal (no host port mapped)
- **API Base Prefix:** None mounted.
- **Health-Check Endpoints:** `GET /health/live` only.
- **Database Technology:** Intended PostgreSQL. `app/core/config.py` is a `# TODO` stub.
- **ORM & Migration Tooling:** Empty Alembic directory (`.gitkeep`).
- **Authentication & Authorization:** **MISSING**.
- **CORS Configuration:** None.
- **Environment Variables:** None configured.
- **Dockerfile:** `notification-service/Dockerfile`.
- **Internal Service Dependencies:** Placeholder folders for `channels`, `consumers`, `integrations/email`, and `integrations/in_app`.
- **Existing Tests:** Zero tests.
- **Implementation Maturity:** **Scaffold Only**.

#### 6. `web-frontend`
- **Folder Location:** `web-frontend/`
- **Framework & Version:** React 18.3, Vite 5.2, TypeScript 5.4, Tailwind CSS v3.4, TanStack Query v5.36, Zustand 4.5, React Hook Form 7.51, Zod 3.23.
- **API Client Implementation:** Centralized Axios singleton at `src/lib/axios/client.ts`.
- **Base URL Configuration:** `import.meta.env.VITE_API_BASE_URL ?? '/api/v1'`. `.env.example` configures `http://localhost/api/v1`.
- **Authentication Token Handling:** In-memory session store (`useAuthStore` in Zustand). Bearer token is dynamically attached to outgoing requests via Axios request interceptor. Setup token (`setupToken`) is attached during bootstrap.
- **Refresh Token Handling:** Automatic Axios response interceptor on HTTP 401. Issues `POST /auth/refresh` with `withCredentials: true` (HTTP-only cookie). Uses a monotonic request queue (`failedQueue`) to prevent duplicate refresh calls during concurrent requests.
- **Endpoint Definitions:** Domain services under `src/lib/api/` (`auth`, `departments`, `locations`, `organization`, `roles`, `setup`, `shifts`, `teams`, `users`).
- **Direct Service Communication:** Communicates **exclusively** with `main-backend`. Zero knowledge of `pm-scheduler`, `cbm-service`, `pdm-service`, or `notification-service`.
- **Existing Proxy Dependencies:** `vite.config.ts` configures development proxy rules forwarding `/api` and `/health` to `http://localhost:8000`.
- **Implementation Maturity:** **High (Operational Web SPA)**.

#### 7. `mobile-frontend`
- **Folder Location:** `mobile-frontend/`
- **Framework & Version:** React Native with Expo (configured via `app.json` with Expo Router and `typedRoutes: true`).
- **Package Manifest:** `package.json` contains **empty dependencies**: `"dependencies": {}`, `"devDependencies": {}`.
- **API Client Implementation:** **MISSING**. Directory `src/lib/api/` contains only `.gitkeep`.
- **Base URL Configuration:** `.env.example` specifies `EXPO_PUBLIC_API_BASE_URL=http://localhost:8000/api/v1`.
- **Auth Token Handling:** `src/lib/storage/secure-store.ts` contains a 3-line `// TODO: Encapsulate Expo SecureStore access` stub.
- **Existing Proxy Dependencies:** Direct communication targeted at `localhost:8000`.
- **Implementation Maturity:** **Uninstalled Project Scaffold**.

---

## Section C: API Gateway & Reverse Proxy Audit

### 1. Existing Gateway & Proxy Inspection
- **API Gateway Status:** **DOES NOT EXIST**.
- **Inspection Evidence:**
  - `infrastructure/nginx/conf.d/` contains only `.gitkeep`.
  - `infrastructure/nginx/tls/` contains only `.gitkeep`.
  - `docker-compose.yml` at repository root is empty (`services: {}`).
  - `deployments/docker-compose/local/docker-compose.yml` defines only `postgres`, `main-backend` (port 8000), and `pm-scheduler` (port 8001). No gateway or reverse proxy container is defined.
  - The only proxy configuration in the entire codebase is the **Vite local development proxy** in `web-frontend/vite.config.ts`, which forwards `/api` and `/health` calls to `localhost:8000`.

### 2. Service Route Inventory & Prefix Analysis

| Service | Accessible Host:Port | API Prefix | Endpoint Groups | Target Consumers | Overlap / Conflict Risk |
|---|---|---|---|---|---|
| **`main-backend`** | `localhost:8000` | `/api/v1` | `/auth`, `/setup`, `/users`, `/roles`, `/permissions`, `/teams`, `/departments`, `/shifts`, `/locations`, `/organizations` | External (Web & Mobile) | None currently (owns entire `/api/v1/*` namespace). |
| **`pm-scheduler`** | `localhost:8001` | None mounted | `/health/live` | Internal Daemon / Monitoring | When business routes are added under `/api/v1`, prefix conflicts with `main-backend` will occur unless namespaced (e.g. `/api/v1/pm/*`). |
| **`cbm-service`** | Container port `8000` | None mounted | `/health/live` | Internal / IoT Ingestion | Will conflict under unified `/api/v1` unless namespaced (e.g. `/api/v1/cbm/*`). |
| **`pdm-service`** | Container port `8000` | None mounted | `/health/live` | Internal / ML Analytics | Will conflict under unified `/api/v1` unless namespaced (e.g. `/api/v1/pdm/*`). |
| **`notification-service`**| Container port `8000` | None mounted | `/health/live` | Internal (MQ) & External (User Preferences) | External user preferences routes will conflict unless namespaced (e.g. `/api/v1/notifications/*`). |

### 3. Gateway Readiness & Capability Gap Matrix

| Gateway Capability | Status | Current Repository Evidence |
|---|:---:|---|
| Single External Entry Point | **MISSING** | No gateway container or proxy running; services bind directly to host ports. |
| Multi-Service Routing | **MISSING** | No routing rules defined. Vite proxy routes only to `main-backend:8000`. |
| Consistent API Prefixes | **PARTIAL** | `main-backend` uses `/api/v1`; other services have no versioned routers registered. |
| Auth Header Propagation | **MISSING** | No gateway proxy in place to forward or enforce `Authorization: Bearer`. |
| Edge CORS Handling | **PARTIAL** | Implemented in `main-backend` Python code; no centralized gateway handling CORS. |
| Request Size Limits | **PARTIAL** | Implemented per-route in `main-backend` (e.g. file import size check); missing at edge. |
| Connection / Request Timeouts | **PARTIAL** | Axios client sets 15s timeout; Uvicorn uses default timeouts; no edge timeout layer. |
| Rate Limiting | **MISSING** | Neither `main-backend` nor infrastructure has rate-limiting middleware configured. |
| Request ID / Correlation ID | **MISSING** | Structlog in `main-backend` logs timestamps and env, but does not propagate correlation IDs. |
| Centralized Access Logging | **MISSING** | Logs are emitted independently to stdout per container. |
| Graceful Downstream Fallbacks | **MISSING** | No circuit breaker or fallback handling when downstream microservices are unreachable. |

---

## Section D: Authentication & Authorization Architecture

### 1. Existing Authentication & Token Lifecycle (`main-backend`)
- **Token Issuer:** `main-backend/app/core/security.py` (`encode_access_token`).
- **Token Format:** JWT signed using symmetric **HS256** with secret key `JWT_SECRET`.
- **Token Claims:** `sub` (User UUID string), `iss` (`settings.jwt_issuer`), `iat` (issued-at timestamp), `exp` (expiry timestamp), `token_type` (`"access"`).
- **Access Token TTL:** Configured via `JWT_ACCESS_TTL_MINUTES` (defaults to 15 minutes).
- **Refresh Token Architecture:**
  - Generated via `secrets.token_urlsafe(32)` (cryptographically secure opaque string).
  - Stored hashed via SHA-256 (`hash_token`) in the `core.auth_sessions` table.
  - Delivered to web clients via HTTP-only, secure, `SameSite=Lax` cookie (`refresh_token`).
  - Refresh rotation enforces **token reuse detection**: if an expired or previously used refresh token is presented, all sessions for that user are invalidated (`core.auth_sessions` revoked).
- **Setup Token Flow:** Dedicated short-lived JWT with claim `scope: "setup:org"` and `token_type: "setup"`, used exclusively during initial organization bootstrap before the admin user is activated.

### 2. Authorization & RBAC Enforcement
- **Permission Location:** Role codes and permissions are **NOT embedded in the JWT payload**.
- **Enforcement Mechanism:** `app/modules/access_control/dependencies.py` (`require_permission("...")`).
- **Evaluation:** When an endpoint dependency runs, it reads `sub` from the JWT, verifies the user is active in `core.users`, and queries `AccessControlRepository.get_effective_permissions(user.id)` to resolve user roles, inherited roles, and active permission codes against `core.permissions`.

### 3. Gateway Integration & Security Analysis
- **Current Token Validation Across Services:**
  - `pm-scheduler`, `cbm-service`, `pdm-service`, and `notification-service` currently have **zero token validation logic**.
  - All four services contain an identical comment in `app/core/security.py`:
    > *"Authentication source of truth lives in main-backend; define service-to-service authentication/authorization and token validation policy before integration."*
- **Security Implications of the Existing Model:**
  1. **Symmetric Secret Sharing Risk**: Because tokens are signed with **HS256**, any service or gateway that validates the signature must possess `JWT_SECRET`. A compromised background service or gateway would compromise token minting authority across the entire platform.
  2. **Database-Coupled Authorization**: Because fine-grained permissions reside in PostgreSQL (`core.permissions`), a standalone gateway **cannot perform edge authorization** without either querying the core database or receiving a token with permissions.
- **Gateway Architectural Policy:**
  - **Edge Gateway Role**: Validates transport, rate limits, terminates TLS, and **forwards the intact `Authorization: Bearer <JWT>` header** to downstream services.
  - **Identity Propagation**: When downstream services (`pm-scheduler`, `cbm-service`) require user context, the gateway or `main-backend` should forward validated identity headers (`X-User-Id`, `X-Organization-Id`) over a strictly isolated internal Docker network, or `main-backend` should issue asymmetric tokens (e.g. RS256/EdDSA) whose public keys can be verified downstream without sharing signing power.
  - **Authoritative Boundary**: Fine-grained RBAC permission checks (`require_permission`) must remain within the domain services where business logic resides.

---

## Section E: Notification Service Audit

### Component-by-Component Status Matrix

| Subsystem / Capability | Status | Concrete Code Findings |
|---|:---:|---|
| Framework & Runtime | **SCAFFOLD** | FastAPI 0.111+ on Python 3.12-slim (`Dockerfile`, `pyproject.toml`). |
| Application Entry Point | **PARTIAL** | `app/main.py`: 10 lines of code mounting only `GET /health/live`. |
| API Route Layer | **MISSING** | `app/api/router.py` is empty; feature routers contain only `# TODO`. |
| Service & Repository Layers | **MISSING** | `app/modules/notifications/services/` and `repositories/` contain only empty `__init__.py` and `.gitkeep` files. |
| Database Models & Tables | **MISSING** | `app/modules/notifications/models/` is empty. `migrations/versions/` contains only `.gitkeep`. |
| Email Sending Abstraction | **MISSING** | `app/channels/` and `app/integrations/email/` contain only README placeholders. |
| Email Templates (HTML/Text) | **MISSING** | No template files, Jinja2 loaders, or rendering engines exist. |
| Recipient Management | **MISSING** | No recipient resolution or user preference storage exists. |
| Notification History & Status | **MISSING** | No history logs, dispatch logs, or delivery status tables exist. |
| Retry & Failure Handling | **MISSING** | No retry queues, dead-letter policies, or backoff algorithms exist. |
| Background Event Consumer | **MISSING** | `app/consumers/` contains only `.gitkeep`. No AMQP/RabbitMQ listener exists. |
| Tests & Coverage | **MISSING** | `tests/conftest.py` has 0 tests. No unit or integration tests exist. |

---

## Section F: SMTP Integration Readiness

### 1. Existing Email & SMTP Implementation Findings
- **SMTP Client Library:** **NONE**. Neither `aiosmtplib`, `fastapi-mail`, nor standard Python `smtplib` wrappers are installed or declared in `pyproject.toml` across any service.
- **SMTP Configuration Variables:** None defined in `notification-service/app/core/config.py` (which is an empty stub).
- **Repository Evidence:**
  - Root `.env.example` contains zero SMTP configuration keys.
  - In `web-frontend/src/features/users/pages/InvitationsPage.tsx`, the UI displays the raw invitation URL on-screen with the note:
    > *"Because this deployment is in local development mode without an SMTP provider, the raw invitation link is shown below."*
  - In `main-backend/app/modules/users/service.py` (lines 145-162), `invite_user()` returns `dev_raw_token` in response payloads when running in dev/local environments because no email service exists.

### 2. Requirements to Operationalize Transactional SMTP
To enable transactional email delivery (user invites, password resets, critical alerts) in `notification-service`:
1. **Library Selection**: Add `aiosmtplib` and `jinja2` to `notification-service/pyproject.toml`.
2. **Configuration Settings**: Define typed settings in `notification-service/app/core/config.py`:
   - `SMTP_HOST`: Hostname of SMTP server / relay.
   - `SMTP_PORT`: Port (e.g. 587 for STARTTLS, 465 for SSL, 1025 for Mailpit in local dev).
   - `SMTP_USER` & `SMTP_PASSWORD`: Credentials (redacted from logs).
   - `SMTP_STARTTLS`: Boolean flag for TLS negotiation.
   - `SMTP_SSL`: Boolean flag for implicit SSL.
   - `SMTP_FROM_EMAIL` & `SMTP_FROM_NAME`: Standard sender identity.
   - `SMTP_TIMEOUT_SECONDS`: Connection and read timeout (recommended 10s).
3. **Email Adapter Layer**: Implement asynchronous email sending in `notification-service/app/integrations/email/smtp_adapter.py`.
4. **Template Engine**: Create HTML and plain-text templates for operational transactions under `notification-service/app/templates/` (e.g. `user_invitation.html`, `work_order_alert.html`).
5. **Local Development Mailcatcher**: Add Mailpit container to `deployments/docker-compose/local/docker-compose.yml` on port 1025 (SMTP) and 8025 (Web UI) for zero-risk local email inspection.

---

## Section G: RabbitMQ Integration Readiness

### 1. Messaging Inventory

| Service | Publisher Implemented? | Consumer Implemented? | Events Handled | Status |
|---|:---:|---|---|:---:|
| **`main-backend`** | **NO** | **NO** | Writes synchronously to `core.audit_logs`. | **MISSING** |
| **`pm-scheduler`** | **NO** | **NO** | `app/events/publisher.py` has only `# TODO`. | **MISSING** |
| **`cbm-service`** | **NO** | **NO** | `app/events/handlers/` has only README. | **MISSING** |
| **`pdm-service`** | **NO** | **NO** | `app/events/handlers/` has only README. | **MISSING** |
| **`notification-service`**| **NO** | **NO** | `app/consumers/` has only `.gitkeep`. | **MISSING** |

### 2. Messaging Library & Infrastructure Audit
- **Client Libraries:** Neither `aio-pika`, `pika`, nor `kombu` are declared in any `pyproject.toml`.
- **Broker Configuration:**
  - `.env.example` contains only a commented line: `# RABBITMQ_URL=amqp://cmms_app:change-me@rabbitmq:5672/cmms`.
  - `deployments/docker-compose/local/docker-compose.yml` has **no RabbitMQ container** configured.
- **Topology Definitions:** Zero exchanges (`topic`), queues (`durable`), bindings, or dead-letter exchanges (DLX) exist in code.
- **Transactional Outbox:** **MISSING**. No `outbox` table exists in PostgreSQL. Current domain mutations in `main-backend` commit to the database without staging events.
- **Dual-Write Hazard Analysis:**
  - Publishing directly to RabbitMQ inside an API endpoint handler introduces a dual-write failure mode: if the database commits but publishing fails, the event is permanently lost; if publishing succeeds but the database transaction aborts, downstream consumers act on phantom state.
  - A dedicated `core.outbox_events` table written atomically within the same PostgreSQL transaction, paired with an asynchronous polling publisher, is required before asynchronous events are deployed.

---

## Section H: Inter-Service Communication & Event Flow Analysis

### 1. Potential Domain Events from Existing Business Operations

| Source Service | Business Operation | Current Mechanism | Proposed RabbitMQ Event | Key Payload Requirements | Target Consumer | Delivery Channel |
|---|---|---|---|---|---|---|
| `main-backend` | Admin invites new user | Sync audit log (`USER_INVITED`) + raw token in dev response | `user.invited.v1` | `invitation_id`, `email`, `token`, `invited_by_user_id`, `expires_at` | `notification-service` | Transactional Email |
| `main-backend` | Invitee accepts invite & activates account | Sync audit log (`auth.login.success`) | `user.activated.v1` | `user_id`, `organization_id`, `email`, `activated_at` | `notification-service` | In-App / Welcome Email |
| `main-backend` | Admin alters user roles / permissions | Sync audit log (`USER_ROLES_MODIFIED`) | `user.role_changed.v1` | `user_id`, `organization_id`, `assigned_roles`, `updated_by` | `notification-service` | In-App / Email Security Notice |
| `main-backend` | Team membership updated | Sync DB commit in `core.team_members` | `team.membership_changed.v1` | `team_id`, `user_id`, `action` (`ADDED`/`REMOVED`) | `notification-service` | In-App Notification |
| `main-backend` | Location deactivated or archived | Sync DB commit in `core.locations` | `location.status_changed.v1` | `location_id`, `old_status`, `new_status`, `actor_user_id` | `pm-scheduler` | Downstream Schedule Pause |

### 2. Candidate Events for Upcoming Modules (Assets & Maintenance)

| Module | Planned Operation | Proposed Event Name | Payload Highlights | Notification Action Required |
|---|---|---|---|---|
| **Assets** | Asset critical threshold breached | `asset.status_changed.v1` | `asset_id`, `location_id`, `criticality`, `status` | Alert maintenance supervisors |
| **Work Orders**| Work order created | `work_order.created.v1` | `wo_id`, `asset_id`, `priority`, `origin` (`PM`/`CBM`/`CM`) | Notify lead technician |
| **Work Orders**| Work order assigned to technician | `work_order.assigned.v1` | `wo_id`, `assignee_user_id`, `due_date`, `sla_target` | Email & push to assignee |
| **PM Scheduler**| Recurring PM schedule trigger reached | `pm.occurrence_due.v1` | `pm_schedule_id`, `asset_id`, `template_id`, `due_date` | Auto-generate work order |
| **CBM Service**| Telemetry crosses upper critical limit | `cbm.threshold_breached.v1`| `signal_id`, `asset_id`, `reading_value`, `unit`, `limit` | High-priority dispatch |

---

## Section I: Deployment & Network Architecture

### 1. Existing Network Exposure & Security Vulnerabilities
1. **Direct Port Exposure**:
   - `postgres` binds to `127.0.0.1:5432` on the host. In production, PostgreSQL must be restricted to an internal Docker network with zero host port mappings.
   - `main-backend` and `pm-scheduler` bind directly to host ports `8000` and `8001`. In production, microservices must reside on private networks (`cmms_internal`), with **only** the reverse proxy / API Gateway exposing port 80/443.
2. **Missing Network Isolation**:
   - Docker Compose currently uses the default bridge network. Services have no network isolation partitions separating database, message broker, internal analytics, and public entry points.
3. **Future Broker & Tooling Exposure Risks**:
   - When RabbitMQ is added, port `5672` (AMQP) must **never** be exposed publicly; only containers on `cmms_internal` should reach it.
   - The RabbitMQ Management UI (`15672`) must not be accessible on public IPs without strict reverse proxy authentication.

---

## Section J: Live Test Results & Operational Verification

Live verification was executed using only non-destructive test commands:

### 1. Backend Authentication & Security Tests
- **Command:** `main-backend/.venv/Scripts/pytest.exe main-backend/tests/api/test_auth.py -v`
- **Output:**
  ```text
  collected 9 items
  tests/api/test_auth.py::test_login_success[asyncio] PASSED [ 11%]
  tests/api/test_auth.py::test_login_invalid_credentials[asyncio] PASSED [ 22%]
  tests/api/test_auth.py::test_login_pending_user_rejected[asyncio] PASSED [ 33%]
  tests/api/test_auth.py::test_token_refresh_rotation[asyncio] PASSED [ 44%]
  tests/api/test_auth.py::test_token_refresh_reuse_detection[asyncio] PASSED [ 55%]
  tests/api/test_auth.py::test_get_me[asyncio] PASSED [ 66%]
  tests/api/test_auth.py::test_change_password_and_session_revocation[asyncio] PASSED [ 77%]
  tests/api/test_auth.py::test_change_password_policy_and_confirmation[asyncio] PASSED [ 88%]
  tests/api/test_auth.py::test_logout[asyncio] PASSED [100%]
  ======================== 9 passed, 7 warnings in 4.81s ========================
  ```
- **Status:** **PASS** (100% pass rate).

### 2. Web Frontend TypeScript Typecheck
- **Command:** `npm --prefix web-frontend run typecheck` (`tsc --noEmit`)
- **Output:** Exited with code `0`, zero type errors.
- **Status:** **PASS**.

### 3. Background Services Test Audit
- **Command:** `Get-ChildItem -Path pm-scheduler/tests, cbm-service/tests, pdm-service/tests, notification-service/tests`
- **Output:** Only `conftest.py` files exist with zero test functions.
- **Status:** **NOT VERIFIED / MISSING TESTS**.

---

## Section K: Proposed Target Architecture & System Figures

### Figure 1: Current As-Is Deployment Topology
```mermaid
flowchart TD
    subgraph Host["Host Machine (Local Dev)"]
        Browser["Web Browser"]
        
        subgraph Vite["Vite Dev Server (Port 3000)"]
            ViteProxy["Vite Proxy (/api, /health)"]
        end
        
        subgraph Compose["Docker Compose (deployments/docker-compose/local)"]
            MainBackend["main-backend (Port 8000)"]
            PMScheduler["pm-scheduler (Port 8001)"]
            PostgreSQL[("PostgreSQL 16 (Port 5432)")]
        end
    end

    Browser -->|Port 3000| Vite
    ViteProxy -->|Proxy HTTP| MainBackend
    Browser -.->|Direct HTTP (Bypassing Proxy)| MainBackend
    MainBackend --> PostgreSQL
    PMScheduler --> PostgreSQL
```

---

### Figure 2: Current Authentication & Session Lifecycle
```mermaid
sequenceDiagram
    autonumber
    actor User as User / Browser
    participant Store as Zustand AuthStore
    participant Client as Axios Interceptor
    participant API as main-backend (/api/v1)
    participant DB as PostgreSQL (core schema)

    User->>API: POST /auth/login (email, password)
    API->>DB: Verify Argon2id hash & status=ACTIVE
    API->>DB: Insert session in core.auth_sessions
    API-->>User: Return access_token (HS256) + Set-Cookie: refresh_token (HttpOnly)
    User->>Store: Store access_token in memory

    Note over User, API: Authenticated API Requests
    User->>Client: Call API (e.g. GET /locations)
    Client->>Client: Inject Authorization: Bearer <access_token>
    Client->>API: GET /locations
    API->>API: Decode JWT (HS256) & verify active user
    API->>DB: Query effective permissions for user_id
    API-->>Client: 200 OK (Data)

    Note over User, API: Token Expiry & Silent Refresh (401 Interception)
    User->>Client: Call API (expired access token)
    Client->>API: GET /locations
    API-->>Client: 401 Unauthorized (Expired signature)
    Client->>Client: Enqueue request in failedQueue
    Client->>API: POST /auth/refresh (Cookie: refresh_token)
    API->>DB: Validate SHA-256 token hash & rotate session
    API-->>Client: 200 OK (new access_token) + Set-Cookie: new refresh_token
    Client->>Store: Update access_token in memory
    Client->>API: Re-try original GET /locations with new Bearer token
    API-->>Client: 200 OK (Data)
```

---

### Figure 3: Dual-Write Hazard vs. Transactional Outbox Pattern
```mermaid
flowchart TD
    subgraph AntiPattern["Dual-Write Hazard (Vulnerable to Lost Events)"]
        direction TB
        AP_Req["Business Request"] --> AP_DB["1. Commit Business Change to DB"]
        AP_DB -->|Network Glitch / Crash| AP_MQ["2. Publish Event to RabbitMQ"]
        style AP_MQ stroke:#ef4444,stroke-width:2px,stroke-dasharray: 5 5
        note1["Hazard: If MQ fails after DB commit, event is lost forever!"]
    end

    subgraph OutboxPattern["Transactional Outbox Pattern (Guaranteed At-Least-Once Delivery)"]
        direction TB
        OB_Req["Business Request"] --> OB_Tx["Atomic DB Transaction"]
        subgraph OB_Tx["Atomic PostgreSQL Transaction"]
            OB_Data["1. Insert/Update Business Record"]
            OB_Event["2. Insert Pending Event into core.outbox_events"]
        end
        OB_Tx --> OB_Worker["Asynchronous Outbox Publisher Worker"]
        OB_Worker -->|Poll & Publish with Confirms| OB_Broker["RabbitMQ Topic Exchange"]
        OB_Broker -->|Ack Received| OB_Worker
        OB_Worker -->|Mark Published| OB_Tx2["Update status='PUBLISHED' in DB"]
    end
```

---

### Figure 4: Proposed Target API Gateway & Microservices Topology
```mermaid
flowchart TD
    subgraph Clients["Client Applications"]
        Web["Web Frontend (Browser)"]
        Mobile["Mobile Frontend (Expo App)"]
    end

    subgraph EdgeLayer["Edge / DMZ (Public Ports 80 & 443)"]
        NginxGateway["Nginx API Gateway & Reverse Proxy<br>• TLS Termination<br>• Buffer Size Limits<br>• Header Propagation<br>• Path Routing"]
    end

    subgraph PrivateNetwork["Private Docker Network (cmms_internal)"]
        direction TB

        subgraph CoreDomain["Core Services"]
            MainBackend["main-backend (Port 8000)<br>• Identity, Auth & RBAC<br>• Locations, Teams, Assets<br>• Work Orders & Inventories<br>• Outbox Publisher Worker"]
        end

        subgraph SpecializedServices["Autonomous Domain Services"]
            PMScheduler["pm-scheduler (Port 8000)<br>• PM Occurrence Engine<br>• Schedule Evaluator"]
            CBMService["cbm-service (Port 8000)<br>• Sensor Signal Ingestion<br>• Threshold Breaches"]
            PDMService["pdm-service (Port 8000)<br>• ML Predictive Engine<br>• Anomaly Detection"]
        end

        subgraph NotificationDomain["Notification Subsystem"]
            NotificationService["notification-service (Port 8000)<br>• RabbitMQ Consumers<br>• Template Rendering<br>• SMTP Dispatch Adapter"]
        end

        subgraph Messaging["Message Broker"]
            RabbitMQ["RabbitMQ 3.13 (AMQP Port 5672)<br>• Exchange: cmms.events (topic)<br>• Durable Event Queues<br>• Dead-Letter Exchange (DLX)"]
        end

        subgraph Storage["Persistence & Local Dev Relay"]
            PostgreSQL[("PostgreSQL 16 Engine<br>• core schema (Identity, Locations, Outbox)<br>• pm schema (Schedules, Occurrences)<br>• notification schema (Logs, Preferences)")]
            Mailpit["Mailpit / MailHog (Local Dev SMTP Port 1025)"]
        end
    end

    subgraph ExternalEgress["External Network (Outbound Only)"]
        CustomerSMTP["Customer Enterprise SMTP Relay"]
    end

    %% Client Ingress
    Web -->|HTTP / HTTPS| NginxGateway
    Mobile -->|HTTP / HTTPS| NginxGateway

    %% Gateway Routing
    NginxGateway -->|/api/v1/*| MainBackend
    NginxGateway -->|/api/v1/pm/*| PMScheduler
    NginxGateway -->|/api/v1/cbm/*| CBMService
    NginxGateway -->|/api/v1/pdm/*| PDMService
    NginxGateway -->|/api/v1/notifications/*| NotificationService

    %% Direct DB Connections
    MainBackend --> PostgreSQL
    PMScheduler --> PostgreSQL
    NotificationService --> PostgreSQL

    %% Event Publishing
    MainBackend -.->|Outbox Worker| RabbitMQ
    PMScheduler -.->|Publish Event| RabbitMQ
    CBMService -.->|Publish Alarm| RabbitMQ
    PDMService -.->|Publish Anomaly| RabbitMQ

    %% Event Consumption & Delivery
    RabbitMQ -->|Consume user.invited, wo.created| NotificationService
    NotificationService -->|SMTP (Dev)| Mailpit
    Mailpit -.->|SMTP (Prod Relay)| CustomerSMTP
```

---

### Figure 5: End-to-End Notification & SMTP Event Flow
```mermaid
sequenceDiagram
    autonumber
    actor Admin as Maintenance Admin
    participant UI as Web Frontend
    participant Gateway as Nginx API Gateway
    participant Main as main-backend
    participant DB as PostgreSQL (core schema)
    participant Outbox as Outbox Publisher Worker
    participant MQ as RabbitMQ (cmms.events)
    participant Notif as notification-service
    participant SMTP as SMTP Relay / Mailpit
    actor Invitee as Invited User

    Admin->>UI: Submit User Invitation (email, roles)
    UI->>Gateway: POST /api/v1/users/invite (Bearer JWT)
    Gateway->>Main: Forward request + Authorization header
    Main->>Main: Validate permission users.invite
    Main->>DB: Begin transaction:
    Main->>DB: 1. Insert invited user in core.users
    Main->>DB: 2. Insert invitation token in core.user_invitations
    Main->>DB: 3. Insert event into core.outbox_events (event: user.invited.v1)
    Main->>DB: Commit transaction
    Main-->>UI: 201 Created (Invitation created)

    Note over DB, Outbox: Asynchronous Reliable Event Publishing
    Outbox->>DB: Poll unpublished events from core.outbox_events
    Outbox->>MQ: Publish user.invited.v1 (Publisher Confirms enabled)
    MQ-->>Outbox: Confirm received
    Outbox->>DB: Mark event status='PUBLISHED' in outbox table

    Note over MQ, Notif: Asynchronous Event Consumption
    MQ->>Notif: Deliver user.invited.v1 to notification.email queue
    Notif->>Notif: Render Jinja2 template (invitation.html)
    Notif->>SMTP: Send email via aiosmtplib (Host, Port, STARTTLS)
    SMTP-->>Notif: 250 Message accepted for delivery
    Notif->>MQ: Send manual consumer acknowledgement (basic_ack)
    SMTP->>Invitee: Deliver email with activation link
```

---

### Figure 6: Phased Implementation Sequence & Dependencies
```mermaid
flowchart TD
    P1["Phase 1: Nginx API Gateway Foundation<br>• Define Nginx reverse proxy in Docker Compose<br>• Configure path routing & buffer limits<br>• Forward Authorization headers"]
    P2["Phase 2: Frontend & Route Alignment<br>• Namespace service routes (/api/v1/pm, /api/v1/notifications)<br>• Direct Web & Mobile clients through Gateway port"]
    P3["Phase 3: RabbitMQ & Transactional Outbox<br>• Add RabbitMQ container to internal Docker network<br>• Create core.outbox_events table in PostgreSQL<br>• Implement asynchronous outbox publisher worker"]
    P4["Phase 4: Notification Service & SMTP<br>• Implement aiosmtplib adapter & Jinja2 templates<br>• Add Mailpit for local email testing<br>• Subscribe to user.invited.v1 & deprecate dev_raw_token"]
    P5["Phase 5: Assets Management Module<br>• Build Assets domain models & APIs in main-backend<br>• Emit asset.created.v1 & asset.threshold_breached.v1<br>• Implement web UI asset explorer & telemetry views"]

    P1 --> P2
    P2 --> P3
    P3 --> P4
    P4 --> P5
```

---

## Section L: Phased Implementation Roadmap

### Phase 1: Nginx API Gateway Foundation
1. Create `infrastructure/nginx/nginx.conf` and `conf.d/default.conf` defining an Nginx reverse-proxy service in `deployments/docker-compose/local/docker-compose.yml`.
2. Configure upstream definitions for `main-backend:8000`.
3. Configure path-based routing: `/api/v1/*` → `main-backend:8000`, `/health/*` → `main-backend:8000`.
4. Enforce client max body sizes (25MB for imports/attachments), timeouts (30s), and `Authorization` header forwarding.

### Phase 2: Route Namespacing & Frontend Alignment
1. Standardize route prefixes across microservices to avoid path collisions:
   - `main-backend`: `/api/v1/*` (Default core domain)
   - `pm-scheduler`: `/api/v1/pm/*`
   - `cbm-service`: `/api/v1/cbm/*`
   - `pdm-service`: `/api/v1/pdm/*`
   - `notification-service`: `/api/v1/notifications/*`
2. Update `web-frontend` configuration so all requests target the gateway port (e.g. `http://localhost:80/api/v1`).
3. Update `mobile-frontend` `.env` to route through the gateway.

### Phase 3: RabbitMQ Broker & Transactional Outbox Foundation
1. Add `rabbitmq:3-management-alpine` container to local Docker Compose on private network `cmms_internal`.
2. Add `aio-pika` to `main-backend/pyproject.toml`.
3. Create `core.outbox_events` table via Alembic migration in `main-backend`.
4. Implement transactional outbox writer and asynchronous publisher worker in `main-backend`.
5. Establish topic exchange `cmms.events` and dead-letter exchange `cmms.dlx`.

### Phase 4: Notification Service & Transactional SMTP
1. Add `aiosmtplib` and `jinja2` to `notification-service/pyproject.toml`.
2. Implement typed settings in `notification-service/app/core/config.py` (`SMTP_HOST`, `SMTP_PORT`, etc.).
3. Add Mailpit container to local Docker Compose for local email testing.
4. Implement `notification-service` consumer subscribing to `user.invited.v1` and sending the invitation email.
5. Deprecate `dev_raw_token` in `main-backend` response payloads.

### Phase 5: Begin Assets Management Module
1. Proceed with Assets Management in `main-backend` with confidence that the API Gateway, event publisher, and notification pipeline are established.

---

## Section M: Risks, Blockers & Classification Matrix

| Risk / Gap | Severity | Impact | Mitigation Strategy |
|---|:---:|---|---|
| **Direct Host Port Exposure** | **HIGH** | Exposing `postgres:5432` and backend services directly on host ports creates network security risks in production. | Remove host port mappings in production; place all backend containers on an internal Docker bridge behind Nginx. |
| **Symmetric JWT Secret Sharing** | **HIGH** | Downstream microservices verifying HS256 tokens require the master `JWT_SECRET`, allowing any compromised service to forge tokens. | Transition to asymmetric **RS256** or let the Gateway forward pre-validated `X-User-Id` headers on the internal network. |
| **Dual-Write Event Loss Hazard** | **HIGH** | If domain services publish directly to RabbitMQ without an outbox, network failures during publish cause lost events. | Implement a **Transactional Outbox** pattern in PostgreSQL for all critical domain events. |
| **Dual Development Proxies** | **MEDIUM** | Web frontend relies on Vite dev proxy (`localhost:3000` → `localhost:8000`), bypassing Docker networking. | Direct Vite proxy through the local Nginx gateway so local dev mirrors production routing. |
| **Mobile Frontend Stalled** | **LOW** | `mobile-frontend` has empty dependencies and cannot be built or run in its current state. | Address in a dedicated mobile milestone; web application covers shop-floor execution in the interim. |

---

## Section N: File & Configuration Safety Confirmation

- **Active Branch:** `main` (inspected without switching).
- **Git Status:** Clean baseline verified prior to documentation write.
- **Environment Variables Inspected:**
  - `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
  - `JWT_SECRET`, `JWT_ISSUER`, `JWT_ACCESS_TTL_MINUTES`, `JWT_REFRESH_TTL_DAYS`, `SETUP_TOKEN_TTL_MINUTES`
  - `VITE_API_BASE_URL`, `EXPO_PUBLIC_API_BASE_URL`
- **Safety Confirmations:**
  - [x] **Zero source code files were modified.**
  - [x] **Zero secrets, tokens, or plaintext credentials were exposed.**
  - [x] **Zero real emails were transmitted.**
  - [x] **Zero RabbitMQ messages or broker connections were attempted.**
  - [x] **Zero database migrations were executed.**
  - [x] **Zero customer or production configurations were altered.**

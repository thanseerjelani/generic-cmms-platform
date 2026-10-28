# Generic Industrial Maintenance Platform (CMMS)

> **V1.1 role update:** Built-in roles are Admin → Manager → Supervisor → Operator/Technician. Admin owns organization/system configuration; Manager owns day-to-day operations. Permissions do not inherit automatically. V1 uses local email/password only; Google signup/OAuth is out of scope.
# Technology Stack — V1.1 Baseline (Role-Aligned)

**Status:** Recommended baseline for development planning and architecture lock  
**Deployment model:** Independent on-premises deployment per customer  
**Repository model:** Monorepo, following the organization's existing project convention  
**Applications:** Web application + mobile application  
**Backend boundaries:** Core Domain, Notification & Escalation, PM Scheduler, CBM, and PdM  
**Primary database:** PostgreSQL  
**Inter-service messaging:** RabbitMQ  
**File/blob storage:** PostgreSQL binary storage; no MinIO or external object storage in V1

---

## 1. Architecture Principles

1. Every customer receives an independent installation, configuration, and database environment.
2. The platform is not a shared SaaS multi-tenant installation. Operational tables do not require a `tenant_id` for cross-customer isolation.
3. The Core Domain service is internally organized as a modular monolith. Specialized capabilities remain separate deployable services:
   - `main-backend` — Core Domain + Identity & Access
   - `notification-service` — Notifications & Escalations
   - `pm-scheduler` — Preventive Maintenance scheduling and occurrences
   - `cbm-service` — Condition-Based Maintenance
   - `pdm-service` — Predictive Maintenance and inference
4. Web and mobile applications use the same versioned Core API and defined service integration contracts.
5. PostgreSQL stores transactional data, service-owned data, metadata, and document/image binary content.
6. RabbitMQ is the primary asynchronous event broker. It is used for service events and, if Celery is used, as the Celery task broker.
7. The Work Order execution engine is owned by Core and shared by manual, PM, CBM, PdM, breakdown, and inspection-driven work.
8. Role permissions, module entitlements, dashboard profiles, and organization-configured workflows remain separate concepts.
9. A customer's enabled product modules determine which services and UI modules are available. The frontend is a single codebase with runtime module configuration.
10. Deployment, backups, upgrades, licensing, observability, and recovery procedures must be suitable for on-premises customer environments.

### High-level system view

```mermaid
flowchart LR
    WEB[React Web Frontend] --> NG[Nginx Reverse Proxy]
    MOB[React Native Mobile App] --> NG
    NG --> CORE[Core Domain API<br/>Identity + CMMS Core]
    CORE <--> PG[(PostgreSQL<br/>Core schema + file content)]
    PM[PM Scheduler] <--> PGPM[(PostgreSQL<br/>PM schema)]
    CBM[CBM Service] <--> PGCBM[(PostgreSQL<br/>CBM schema + telemetry)]
    PDM[PdM Service] <--> PGPDM[(PostgreSQL<br/>PdM schema)]
    NOTIF[Notification Service] <--> PGN[(PostgreSQL<br/>Notifications schema)]
    CORE <--> MQ[RabbitMQ]
    PM <--> MQ
    CBM <--> MQ
    PDM <--> MQ
    MQ <--> NOTIF
```

The diagram expresses logical ownership. For the initial deployment, the schemas can live in one PostgreSQL database per customer. The service boundaries must still be enforced in code, database roles, and integration contracts.

---

## 2. Frontend — Web Application

### Core stack

| Purpose | Technology | Responsibility |
|---|---|---|
| UI framework | React | Web application UI |
| Language | TypeScript | Type-safe frontend code |
| Build tool | Vite | Development server and production build |
| Routing | React Router | Routes, nested layouts, and protected pages |
| Styling | Tailwind CSS v3 | Utility-first styling; use v3, not v4 for this baseline |
| Component library | shadcn/ui | Accessible, reusable web components |
| Icons | Lucide React | Consistent iconography |
| Global client/UI state | Zustand | UI state such as sidebar state, dialogs, local selections, and edit mode |
| Server/API state | TanStack Query | Fetching, caching, retries, invalidation, and query lifecycle |
| HTTP client | Axios | API requests, interceptors, timeouts, and normalized errors |
| Form management | React Hook Form | Form state, field state, and submission handling |
| Validation | Zod | Frontend schemas and validation |
| Form adapter | `@hookform/resolvers` | Connects Zod with React Hook Form |
| Error boundaries | `react-error-boundary` | Global and feature-level error fallback UI |

### Frontend architecture rules

- Use Zustand for client-side/UI state; do not mirror TanStack Query's server data into Zustand without a specific reason.
- Use TanStack Query for API data, loading/error states, cache policies, retries, and invalidation.
- Keep one shared Axios client for the API base URL, timeouts, authorization handling, and consistent errors.
- Use React Hook Form + Zod as the standard form pattern.
- Include a global Error Boundary and feature-level boundaries for areas such as Work Orders, Assets, and Inventory.
- Use TanStack Query error-reset integration where a feature boundary retries failed queries; React Error Boundaries do not catch every asynchronous/API error by themselves.
- Generate or validate TypeScript API types from FastAPI's OpenAPI contract where practical.
- Resolve modules, route visibility, dashboard widgets, and user actions from backend-provided configuration and permissions. Frontend visibility is not the security boundary; the backend remains authoritative.
- Keep feature code feature-oriented rather than placing every page, component, and hook in one global folder.

### Suggested web structure

```text
web-frontend/
├── public/
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── router.tsx
│   │   ├── providers.tsx
│   │   ├── query-client.ts
│   │   └── module-system/
│   ├── assets/
│   ├── components/
│   │   ├── ui/
│   │   ├── common/
│   │   ├── feedback/
│   │   └── data-display/
│   ├── layouts/
│   │   ├── AppLayout/
│   │   ├── AuthLayout/
│   │   └── ErrorLayout/
│   ├── features/
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── access-control/
│   │   ├── users/
│   │   ├── teams/
│   │   ├── locations/
│   │   ├── assets/
│   │   ├── work-requests/
│   │   ├── work-orders/
│   │   ├── procedures/
│   │   ├── checklists/
│   │   ├── inspections/
│   │   ├── inventory/
│   │   ├── vendors/
│   │   ├── preventive-maintenance/
│   │   ├── condition-monitoring/
│   │   ├── predictive-maintenance/
│   │   ├── notifications/
│   │   └── settings/
│   ├── hooks/
│   ├── lib/
│   │   ├── axios/
│   │   ├── query/
│   │   ├── validation/
│   │   └── authorization/
│   ├── store/
│   ├── routes/
│   ├── error-boundaries/
│   ├── constants/
│   ├── config/
│   ├── types/
│   ├── utils/
│   └── styles/
├── tests/
├── package.json
├── tsconfig.json
└── vite.config.ts
```

### Frontend quality tools

- Unit/component tests: Vitest + React Testing Library
- End-to-end tests: Playwright
- Linting and formatting: ESLint + Prettier
- Type checking: TypeScript strict mode

---

## 3. Mobile Application

### Core stack

| Purpose | Technology | Responsibility |
|---|---|---|
| Mobile framework | React Native | Android/iOS application |
| Development/build framework | Expo | Mobile tooling, builds, and native module integration |
| Routing | Expo Router | Mobile screens, navigation, and deep links |
| Component library | React Native Paper | Native mobile components |
| Client/UI state | Zustand | Local UI state |
| Server state | TanStack Query | API data and cache lifecycle |
| HTTP client | Axios | Communication with backend APIs |
| Forms | React Hook Form | Form state and submission |
| Validation | Zod | Validation schemas |
| Secure credential storage | Expo SecureStore | Secure storage for mobile credentials/tokens |
| Local database | Expo SQLite | Persistent offline records and pending synchronization work |
| Media/file handling | Expo ImagePicker / FileSystem | Photos, file selection, and upload queue |
| Camera | Expo Camera | Camera/QR/barcode workflows as required |

### Mobile requirements

- Support assigned Work Orders, execution/checklists, readings, comments, and photo evidence.
- Persist selected work and pending changes locally for offline workflows.
- Maintain a durable queue of pending updates and binary uploads.
- Synchronize when connectivity returns and display sync state to the user.
- Define conflict resolution for records updated locally and remotely.
- Make upload and sync requests idempotent to avoid duplicate records or attachments.
- Upload files to backend APIs; the backend validates and stores binary content in PostgreSQL. Mobile clients must not connect directly to PostgreSQL.

**Platform boundary:** React Router and shadcn/ui are for the web. Expo Router and React Native Paper serve the mobile application.

---

## 4. Backend

### Core backend stack

| Purpose | Technology | Responsibility |
|---|---|---|
| Language | Python | Backend implementation |
| API framework | FastAPI | REST API and business logic |
| ASGI server | Uvicorn | Runs FastAPI |
| Validation | Pydantic v2 | Request/response models and validation |
| Configuration | pydantic-settings | Typed environment-based configuration |
| ORM | SQLAlchemy 2.x | Database entities and access |
| PostgreSQL driver | Psycopg 3 | Database connectivity |
| Migrations | Alembic | Versioned and repeatable schema changes |
| API contract | OpenAPI / Swagger UI | API documentation and type generation source |
| JWT | PyJWT | JWT encoding and validation |
| Password hashing | Argon2id via a maintained Python password-hashing library | Secure password storage |
| RabbitMQ client | A maintained Python AMQP client, e.g. `aio-pika` or Pika where appropriate | Publish/consume service events |
| Background task framework | Celery (if used for scheduled/long-running jobs) | Executes background tasks; RabbitMQ is the broker |

### Backend service boundaries

```text
main-backend/             # Core Domain + Identity & Access
notification-service/     # Delivery, preferences, escalation
pm-scheduler/              # PM schedules, triggers and occurrences
cbm-service/               # Signal processing, condition rules and alarms
pdm-service/               # Inference, predictions and feedback
```

### Core domain modules

- Authentication and Access Control
- Users, Roles, Permissions, and Teams
- Organization Configuration
- Assets and Locations
- Work Requests
- Work Orders and Workflow Instances
- Procedures and Checklists
- Inspections
- Inventory and Spare Parts
- Vendors
- File/Attachment metadata and content access
- Comments, Reporting, and Audit Logs

### Backend architecture rules

- Keep the Core service organized by domain modules. Avoid global folders containing every model, schema, repository, and service from the entire domain.
- Keep API routers thin; place business rules and transaction coordination in service/domain layers.
- Use `/api/v1` for the initial API version.
- Use Alembic for every database schema change; don't make undocumented production schema changes manually.
- Specialized services communicate with Core through versioned APIs and/or defined events. They must not directly mutate Core-owned tables.
- Keep authentication, role/permission checks, module entitlements, and resource-scope checks distinct.

---

## 5. Database and Binary File Storage

### Relational database: PostgreSQL

PostgreSQL is the primary transactional database for:

- Organization profile and settings
- Users, authentication identities/sessions, roles, permissions, teams, and departments
- Assets, asset classes, locations, and asset relationships
- Work Requests and Work Orders
- Workflow definitions, versions, instances, tasks, and audit history
- Procedures, checklist templates/versions, execution records, and inspections
- PM schedules and occurrences
- CBM rules, alarms, and processing metadata
- PdM model metadata, predictions, and feedback
- Parts, stock records, reservations, inventory transactions, vendors, and agreements
- Notification records, delivery attempts, preferences, and escalation state
- File metadata and binary file content

### PostgreSQL schemas

Recommended initial arrangement: one PostgreSQL database per customer installation, with service-owned schemas. Service ownership is logical and must be enforced with distinct database roles and integration contracts.

```text
Database: cmms
├── core             # Main Backend: identity and CMMS core domain
├── notifications    # Notification and escalation records
├── pm               # PM scheduling and occurrence data
├── cbm              # Condition rules and alarm metadata
├── pdm              # Prediction and model metadata
└── telemetry        # Optional schema for time-series data if stored in this database
```

`telemetry` is optional when high-volume time-series data is stored in a separate database. The choice of TimescaleDB is still subject to edition/licensing validation and workload testing.

### Binary file storage: PostgreSQL only for V1

**Decision:** Do not use MinIO, S3, or another external object-storage service in V1. Store approved file content directly in PostgreSQL.

Use PostgreSQL's `BYTEA` binary type for the initial design, subject to the file-size and throughput limits defined below. PostgreSQL's binary-data documentation describes `bytea` as a variable-length binary string type. `BYTEA` is convenient for transactional integration, but is not automatically the best option for extremely large files or very high file traffic. [PostgreSQL binary data types](https://www.postgresql.org/docs/current/datatype-binary.html) · [PostgreSQL binary storage discussion](https://wiki.postgresql.org/wiki/BinaryFilesInDB)

#### Recommended logical table design

```text
core.file_records
    id                  UUID PK
    file_code           VARCHAR UNIQUE
    original_filename   VARCHAR
    content_type        VARCHAR
    size_bytes          BIGINT
    checksum_sha256     VARCHAR
    uploaded_by_user_id UUID FK -> core.users.id
    upload_status       VARCHAR
    created_at          TIMESTAMPTZ
    deleted_at          TIMESTAMPTZ NULL

core.file_contents
    file_id             UUID PK/FK -> core.file_records.id
    content             BYTEA
    created_at          TIMESTAMPTZ

core.file_links
    id                  UUID PK
    file_id             UUID FK -> core.file_records.id
    record_type         VARCHAR
    record_id           UUID
    purpose             VARCHAR
    created_at          TIMESTAMPTZ
```

This is a logical example to be finalized in the ERD and migrations. `file_links` is a generic association and therefore may not be able to use a conventional foreign key to every domain table; enforce supported record types and authorization in the application. Where a strong foreign key is valuable, use explicit association tables for the relevant domain.

#### File storage rules

- Store the binary content in `core.file_contents.content`; keep metadata in `core.file_records` so ordinary queries don't retrieve file bytes unnecessarily.
- Keep file content out of ordinary list/detail API responses. Return metadata and a protected download endpoint instead.
- Stream uploads/downloads through FastAPI where possible. Avoid loading large files into application memory more than necessary.
- Configure and enforce maximum upload size by file type and use case. Determine limits through representative load tests; don't rely on PostgreSQL's theoretical per-value limit as the application upload policy.
- Validate extension, MIME type, actual file signature where appropriate, size, and user permissions. Never trust the browser-supplied MIME type alone.
- Calculate a cryptographic checksum for integrity and duplicate detection if appropriate.
- Enforce access checks on every file download, including access to the linked Work Order/asset/inspection and its site scope.
- Never place binary contents in RabbitMQ messages. Publish `file_id`, related record IDs, and metadata only.
- Define deletion/retention behavior, orphan cleanup, and attachment audit policy.
- PostgreSQL backups and restores must include file contents. Monitor database size, WAL volume, replication lag (if used), backup duration, restore duration, and query performance.
- Test file uploads while the database is under normal Work Order/telemetry load.
- Keep the application storage interface abstracted behind a file service so an external object store could be introduced later without changing business modules if file volume makes database-backed storage unsuitable.

#### Important trade-off

Storing files in PostgreSQL keeps metadata, references, and binary bytes within the database backup/transaction boundary and avoids operating a separate object-storage service. The trade-off is that images, PDFs, and other files increase database size and can increase backup, restore, replication, and I/O costs. Before production, set a supported file-size policy based on expected photo/document volume and benchmark it with realistic data. For very large files or sustained high-volume media traffic, revisit the storage decision instead of assuming a database-only approach will scale indefinitely.

### Time-series data

**Proposed initial choice:** TimescaleDB on PostgreSQL, subject to edition/licensing review and workload testing.

Use it for high-volume timestamped asset readings, condition monitoring telemetry, trends, and aggregates. Keep telemetry logically separate from ordinary transactional Work Order data, use suitable retention/indexing/aggregation policies, and avoid storing high-frequency readings as unbounded JSON blobs in Core tables.

---

## 6. RabbitMQ Messaging and Notifications

### Decision

**RabbitMQ is the primary asynchronous messaging broker for V1.** It carries events between Core, PM, CBM, PdM, and Notification services. Redis is not required in the initial stack; Kafka is deferred until high-volume stream retention/replay requirements justify it.

RabbitMQ supports publisher confirms and consumer acknowledgements. Use both deliberately for important business events; they cover different sides of delivery reliability. [RabbitMQ confirms and acknowledgements](https://www.rabbitmq.com/docs/confirms) · [RabbitMQ reliability guide](https://www.rabbitmq.com/docs/reliability)

### Responsibilities

- **Producers:** Core, PM, CBM, and PdM publish versioned business events.
- **Broker:** RabbitMQ routes events to durable queues using exchanges and routing keys.
- **Consumers:** Notification Service and other subscribers handle the events they need.
- **Notification database:** The Notification Service stores notification records, recipient/channel preferences, delivery attempts, and escalation state in the `notifications` schema.
- **Delivery providers:** Email or mobile push is attempted only when configured and available in the customer deployment. WhatsApp is out of V1 unless deliberately added later.

### Example events

| Event | Producer |
|---|---|
| `work_order.created` | Core Domain |
| `work_order.assigned` | Core Domain |
| `work_order.overdue` | Core or overdue processor |
| `inspection.failed` | Core Domain |
| `inventory.low_stock` | Core Domain |
| `pm.occurrence.due` | PM Scheduler |
| `cbm.alarm.raised` | CBM Service |
| `pdm.prediction.created` | PdM Service |

### Messaging flow

```mermaid
flowchart TD
    CORE[Core Domain] -->|Business events| MQ[RabbitMQ Topic Exchange]
    PM[PM Scheduler] -->|Business events| MQ
    CBM[CBM Service] -->|Business events| MQ
    PDM[PdM Service] -->|Business events| MQ
    MQ --> QN[Notification Durable Queue]
    QN --> NS[Notification Consumer]
    NS --> DB[(notifications schema)]
    NS --> EMAIL[Email Provider if Configured]
    NS --> PUSH[Mobile Push if Configured]
```

### Reliability requirements

1. **Transactional outbox:** Save the business change and its pending event record in the same PostgreSQL transaction. A publisher worker reads pending outbox records and publishes them to RabbitMQ, marking them published after confirmation.
2. **Publisher confirms:** Enable confirm handling and deal with unroutable messages explicitly where required.
3. **Manual consumer acknowledgements:** Acknowledge a message only after the consumer has completed its durable work (for example, saved the notification record and dispatch state).
4. **Durable topology:** Use durable exchanges/queues and persistent messages for important events. Choose queue type and replication policy according to the customer's availability requirements.
5. **Retries and dead-letter queues:** Retry transient errors with bounded backoff; route poison messages to a dead-letter queue for investigation.
6. **Idempotent consumers:** Assume at-least-once delivery and prevent duplicate notifications or duplicate business operations. Use `event_id` and/or an inbox/processed-event table with a uniqueness constraint.
7. **Versioned event contracts:** Include event ID, event type, schema version, occurred-at timestamp, producer, correlation ID, and relevant entity IDs. Avoid publishing secrets, unnecessary personal data, or binary file contents.
8. **Observability:** Monitor queue depth, unacknowledged messages, dead-letter volume, consumer health, publish failures, and retry rates.

### Celery and RabbitMQ

If Celery is used for scheduled/long-running tasks, RabbitMQ will be its task broker as well. Keep Celery task queues and domain event exchanges explicitly named and separated through routing/topology and preferably separate virtual hosts or tightly scoped permissions where appropriate. Do not add Redis as a second broker in V1 without a clear need. Business task state that matters to the CMMS should be stored in PostgreSQL domain tables, not exist only in ephemeral worker memory.

---

## 7. Authentication, Authorization, and Security

| Area | Baseline |
|---|---|
| Authentication | JWT access tokens with defined expiry |
| Refresh | Refresh-token rotation, storage of token hashes, and revocation |
| Passwords | Argon2id hashing using a maintained library |
| Authorization | RBAC with server-side permission checks and resource-scope enforcement |
| Built-in roles | Admin, Manager, Supervisor, Operator/Technician |
| Custom roles | Organization-created roles using the product-managed permission catalogue; e.g. Planner, Inspector, Reliability Engineer (Manager is a built-in role, not a custom role) |
| Responsibility split | Admin: organization/system configuration, workflows/nodes, RBAC/security configuration and module entitlements. Manager: day-to-day operations and operational user/team management. Supervisor: coordination/review. Operator/Technician: assigned execution. No implicit permission inheritance. |
| V1 sign-in options | Local email/password only; Google signup/OAuth is not included in V1. |
| Module access | Installation entitlement and service availability checked independently from RBAC |
| API transport | HTTPS/TLS through Nginx |
| Browser security | Appropriate secure cookie/token handling, CORS configuration, and security headers |
| Secrets | Environment/config injection or a managed secret store; never commit secrets |
| Audit | Traceable records for setup, authentication, role/permission changes, Work Order actions, and other sensitive operations |
| API protection | Request-size limits, rate limiting where appropriate, input validation, and safe errors |

Hiding a button or route in the frontend is not authorization. The backend must check authentication, account status, module entitlement, permission, resource scope, and business rules for every protected operation.

JWT is a token format, not a complete authentication system. Expiry, refresh, logout/revocation, password recovery, secure storage, and authorization must be designed together.

---

## 8. Networking and API Access

### Nginx

Use Nginx as the initial:

- Reverse proxy and web/API routing layer
- TLS termination point
- Static frontend server, if appropriate
- Request-size and rate-limit enforcement point where configured
- Optional load balancer if multiple API instances are deployed

### API Gateway

**V1 decision: No separate API Gateway product.** Nginx is sufficient for the initial deployment's edge routing and reverse-proxy needs. Revisit a dedicated gateway only when a concrete requirement emerges for centralized API management, multiple independently deployed external services, advanced gateway policies, or partner integrations.

### Load balancing

Load balancing is a deployment capability, not a mandatory separate product. Start with a simple deployment appropriate to the customer's availability requirements. Add Nginx balancing or dedicated infrastructure when justified.

---

## 9. Background Jobs and Scheduling

### Baseline

- RabbitMQ: event messaging and Celery broker
- Celery workers, if used: execute retryable background tasks
- PostgreSQL: durable business/task state and outbox records
- Service-specific schedulers: PM occurrence generation, overdue processing, and other domain-owned scheduling logic

Potential background work:

- PM due-date and occurrence processing
- Work Order generation requests
- Notification dispatch and escalation timers
- CBM alarm processing
- PdM inference or model jobs
- Report generation and large exports
- File metadata processing and validation
- Retryable integrations and imports

Use bounded retries, backoff, idempotency keys, timeouts, and dead-letter/failure handling. Scheduled jobs must not create duplicate PM occurrences, Work Orders, or notifications if retried or restarted.

**Redis:** Optional and deferred. Add only if a concrete caching, rate-limiting, or short-lived coordination need appears. Do not use Redis Pub/Sub as the only transport for critical maintenance events.

**Kafka:** Deferred. Revisit if a demonstrated requirement exists for high-throughput telemetry streams, long-term event retention/replay, or multiple independent stream processors.

---

## 10. Testing Strategy

| Area | Recommended tools |
|---|---|
| Backend unit/integration | Pytest |
| API tests | HTTPX with FastAPI test utilities |
| Web component tests | Vitest + React Testing Library |
| Web end-to-end | Playwright |
| Mobile tests | Jest + React Native Testing Library |
| Python lint/format | Ruff |
| Python type checks | mypy where useful |
| Frontend lint/format | ESLint + Prettier |
| Dependency/security checks | Automated package and dependency vulnerability scans |
| Messaging tests | Integration tests with RabbitMQ for routing, retry, acknowledgements, outbox publishing, and idempotency |
| File-storage tests | Upload/download authorization, content integrity, file limits, concurrency, database growth, backup and restore |

Prioritize tests for:

- Authentication, role changes, permission enforcement, and data scope
- Manual Work Order state transitions and configured workflow paths
- PM occurrence generation and duplicate prevention
- CBM alarm deduplication and Work Order generation rules
- Inventory reservations and transactions
- Checklist/procedure version snapshots
- RabbitMQ redelivery, poison messages, duplicate events, and outbox recovery
- File upload/download authorization, checksums, deletion/retention, and restore
- Offline mobile sync and duplicate protection

---

## 11. Deployment and DevOps

### Baseline stack

- Docker — application packaging
- Docker Compose — initial on-premises service orchestration
- Nginx — edge proxy and web/API routing
- RabbitMQ — event broker and optional Celery broker
- PostgreSQL — relational data, metadata, and V1 binary files
- TimescaleDB extension — subject to licensing and workload decision
- GitHub Actions — CI checks, tests, and build pipeline
- Versioned container images and Alembic migrations — repeatable releases

Each customer installation has its own configuration, secrets, database, RabbitMQ configuration, and backup/recovery policy. Store persistent PostgreSQL and RabbitMQ data on appropriately managed volumes. Do not commit customer secrets or production data to Git.

### Production operations

- Automated PostgreSQL backups, including binary content, and tested restoration
- RabbitMQ definitions/configuration backup and operational recovery procedure
- Health/readiness endpoints for APIs, workers, broker, and database
- Structured application logs with correlation IDs
- Database size, disk capacity, WAL, backup duration, and restore duration monitoring
- RabbitMQ queue depth and dead-letter monitoring
- Documented deployment, upgrade, rollback, and disaster-recovery procedures
- Explicit migration and release compatibility policy for Core and specialized services

Kubernetes is not required for V1. Revisit only when customer needs justify the added operational burden.

---

## 12. Monitoring and Observability

Recommended baseline:

- Structured JSON application logs
- Prometheus for application/infrastructure metrics
- Grafana for operational dashboards
- Health checks for API, database, RabbitMQ, and background workers
- Visibility into exceptions, failed jobs, notification delivery, and dead-letter messages
- Alerts for failed backups, low disk space, unavailable services, excessive queue depth, and stalled consumers
- Monitoring for PostgreSQL database growth and file-storage load

Add log aggregation or distributed tracing when the service count and troubleshooting requirements justify it.

---

## 13. Final Recommended Stack Summary

**Web:** React + TypeScript + Vite + React Router + Tailwind CSS v3 + shadcn/ui + Lucide React + Zustand + TanStack Query + Axios + React Hook Form + Zod + `react-error-boundary`

**Mobile:** React Native + Expo + Expo Router + React Native Paper + Zustand + TanStack Query + Axios + React Hook Form + Zod + Expo SecureStore + Expo SQLite + Expo ImagePicker/FileSystem/Camera as required

**Backend:** Python + FastAPI + Uvicorn + Pydantic v2 + pydantic-settings + SQLAlchemy 2.x + Psycopg 3 + Alembic + PyJWT + Argon2id

**Messaging:** RabbitMQ for service events and reliable asynchronous delivery; publisher confirms, manual consumer acknowledgements, durable queues, retries, dead-letter handling, transactional outbox, and idempotent consumers

**Background jobs:** Celery with RabbitMQ as broker if Celery is used; keep durable business state in PostgreSQL

**Data:** PostgreSQL + TimescaleDB extension (subject to license/workload validation) + PostgreSQL `BYTEA` binary content for files in V1

**File storage:** PostgreSQL-only for V1; `core.file_records` metadata plus `core.file_contents` binary payload; no MinIO, S3, or external object storage service

**Security:** JWT access/refresh lifecycle + Argon2id + RBAC + module entitlements + data-scope enforcement + HTTPS/TLS + secure secrets + audit logging

**Networking:** Nginx reverse proxy + TLS termination + optional load balancing; no separate API Gateway in V1

**Testing:** Pytest + HTTPX + Vitest + React Testing Library + Playwright + Jest/React Native Testing Library + RabbitMQ/file-storage integration tests

**Deployment:** Docker + Docker Compose + GitHub Actions

**Monitoring:** Structured logs + Prometheus + Grafana + health checks + RabbitMQ queue monitoring + PostgreSQL size/backup/restore monitoring

---

## 14. Explicitly Deferred

Do not add these to V1 without a concrete requirement:

- Microservices for every Core business module (Assets, Inventory, Work Orders, Checklists, etc.)
- Kubernetes
- A dedicated API Gateway
- Kafka or another large event-streaming platform
- Redis, unless a concrete caching/rate-limiting need appears
- MinIO, S3, or external object storage in V1 (current decision is PostgreSQL binary storage)
- Direct OEM portal integrations
- General-purpose chat platform
- Multiple overlapping state-management libraries
- Arbitrary executable code in organization-defined workflows or dashboard definitions

---

## 15. Decisions to validate before production

The following are selected design baselines but must be validated with realistic tests and customer deployment requirements before a production release:

1. **PostgreSQL binary storage:** Choose a maximum size for photos/documents, benchmark concurrent uploads/downloads, observe database/WAL growth, and test complete backup/restore. For large media or high volume, the storage decision may need revisiting.
2. **TimescaleDB:** Confirm the edition/license and features can be distributed under the intended commercial/on-premises model.
3. **RabbitMQ topology:** Decide durable queue types, virtual hosts, exchange/queue naming, access control, dead-letter policy, and whether the customer's availability requirements justify a replicated broker.
4. **Celery:** Add it only if its scheduling/task abstraction is useful; otherwise small event consumers and service-native workers may be sufficient.
5. **Mobile offline sync:** Define conflict resolution, queued changes, upload retry and idempotency rules before enabling offline completion in production.
6. **Authentication:** Finalize browser/mobile token storage, session revocation, password recovery without configured email, and bootstrap recovery.

## Architecture Rule

Every additional service increases installation, upgrade, monitoring, backup, and support responsibilities for each on-premises customer. Prefer the smallest reliable stack that satisfies tested product requirements. Keep service boundaries and contracts clear, but introduce infrastructure only when it solves a demonstrated problem.

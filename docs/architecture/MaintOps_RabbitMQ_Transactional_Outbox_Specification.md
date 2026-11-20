# MaintOps — RabbitMQ & Transactional Outbox Specification

**Milestone:** Pre-Assets Infrastructure & Integration  
**Phase:** Phase 3 — RabbitMQ & Transactional Outbox Foundation  
**Service:** Main Backend, RabbitMQ Broker, PostgreSQL  
**Document Status:** Complete & Verified

---

## 1. Executive Summary & Architectural Overview

Phase 3 establishes the asynchronous messaging backbone for MaintOps. It bridges synchronous core business transactions with asynchronous event-driven workloads (notifications, preventive maintenance scheduling, telemetry processing) using the **Transactional Outbox Pattern** and **RabbitMQ** with `aio-pika`.

```text
+───────────────────────────────────────────────────────────────────────────────+
|                           MAIN BACKEND SERVICE                                |
|                                                                               |
|  Business Request (e.g. POST /users/invitations)                              |
|         │                                                                     |
|         ▼                                                                     |
|  ┌─────────────────────────────────────────────────────────────────────────┐  |
|  │              Atomic PostgreSQL Transaction (AsyncSession)               │  |
|  │                                                                         │  |
|  │   1. Insert/Update Business Entities (User, Invitation, Audit Log)      │  |
|  │   2. Insert Outbox Event (core.outbox_events, status: PENDING)          │  |
|  │   3. COMMIT (atomicity guarantee: both persist or both rollback)        │  |
|  └─────────────────────────────────────────────────────────────────────────┘  |
+───────────────────────────────────────────────────────────────────────────────+
                                       │
                                       ▼ (PostgreSQL Persistence)
+───────────────────────────────────────────────────────────────────────────────+
|                 OUTBOX PUBLISHER WORKER (Dedicated Process)                   |
|                                                                               |
|  1. Recover expired leases (status='PROCESSING' AND locked_at < cutoff)      |
|  2. Claim batch via SELECT ... FOR UPDATE SKIP LOCKED                         |
|  3. Transition claimed rows to status='PROCESSING' and COMMIT claim txn       |
|  4. Publish to RabbitMQ exchange 'cmms.events' with publisher confirms (conf) |
|  5. On broker confirmation: update status='PUBLISHED' in short DB txn         |
|  6. On failure/unroutable: reschedule with exponential jittered backoff       |
+───────────────────────────────────────────────────────────────────────────────+
                                       │
                                       ▼ (AMQP 0-9-1 / cmms_messaging network)
+───────────────────────────────────────────────────────────────────────────────+
|                       RABBITMQ BROKER (4.4.1-management)                      |
|                                                                               |
|  Exchange: cmms.events (topic, durable)                                       |
|    │                                                                          |
|    ├── user.invited.v1 ───────────────┐                                       |
|    ├── user.welcome.v1 ───────────────┼──> Queue: notification.events (dur)   |
|    └── organization.setup_completed.v1 │          (x-dead-letter-exchange     |
|                                       │           x-dead-letter-routing-key)  |
|                                       │                     │                 |
|                                       │                     ▼ (on rejection)  |
|                                       │    Exchange: cmms.dlx (topic, dur)    |
|                                       │             │                         |
|                                       │             ▼                         |
|                                       └──> Queue: notification.events.dlq     |
+───────────────────────────────────────────────────────────────────────────────+
                                       │
                                       ▼ (Future Phases 4/5)
                      Notification Service & SMTP Dispatch
```

---

## 2. Docker Network Boundaries & Security Isolation

To prevent unauthorized access and network sniffing, the RabbitMQ broker is placed on an isolated internal network:

| Network Name | Purpose | Connected Containers | Isolation Rules |
| :--- | :--- | :--- | :--- |
| **`cmms_app_network`** (default) | Application traffic, web proxying, database access | `postgres`, `main-backend`, `pm-scheduler`, `api-gateway`, `main-backend-outbox-publisher` | Gateway routes client traffic to port 8000. |
| **`cmms_messaging`** | Internal event publishing & consumption | `rabbitmq`, `main-backend`, `main-backend-outbox-publisher` | **Nginx API Gateway does NOT connect to `cmms_messaging`.** AMQP traffic cannot be accessed via Nginx. |

### Port Exposure Rules
- **AMQP (`5672`)**: Exposed only on localhost loopback (`127.0.0.1:5672`) for local host development and debugging. Never bound to `0.0.0.0`.
- **Management UI (`15672`)**: Exposed only on localhost loopback (`127.0.0.1:15672`) for administrative diagnostics.

---

## 3. RabbitMQ Configuration & Pinned Image

- **Image Tag**: `rabbitmq:4.4.1-management-alpine` (official, community-supported 4.4 release line on lightweight Alpine Linux).
- **Persistent Volume**: `rabbitmq_4_4_data` mounted at `/var/lib/rabbitmq` preserving queue state, message stores, and cluster definitions across container restarts. The previous `rabbitmq_data` volume is preserved intact to prevent data loss.
- **Healthcheck**: `rabbitmq-diagnostics -q ping` with 10s interval, 5s timeout, 5 retries, 15s startup grace period.
- **Default Credentials & Vhost**: Configured via environment variables (`RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_VHOST=/`).

---

## 4. RabbitMQ Topology (Idempotent Declarations)

Defined and verified in `app/events/topology.py`:

1. **Primary Exchange**:
   - Name: `cmms.events`
   - Type: `topic`
   - Durability: `durable=True`
2. **Dead-Letter Exchange (DLX)**:
   - Name: `cmms.dlx`
   - Type: `topic`
   - Durability: `durable=True`
3. **Notification Queue**:
   - Name: `notification.events`
   - Durability: `durable=True`
   - Arguments:
     - `x-dead-letter-exchange`: `cmms.dlx`
     - `x-dead-letter-routing-key`: `notification.events.dlq`
   - Bound Routing Keys:
     - `user.invited.v1`
     - `user.welcome.v1`
     - `organization.setup_completed.v1`
4. **Dead-Letter Queue (DLQ)**:
   - Name: `notification.events.dlq`
   - Durability: `durable=True`
   - Bound to `cmms.dlx` with exact routing key:
     - `notification.events.dlq`
     *(No wildcard `#` binding; isolates notification dead letters from future service DLQs).*

---

## 5. PostgreSQL Transactional Outbox Schema

Implemented in Alembic migration `0012_core_outbox_events.py` and mapped by `app.events.models.OutboxEvent`:

```sql
CREATE TABLE core.outbox_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(100) NOT NULL,
    event_version INTEGER NOT NULL DEFAULT 1,
    aggregate_type VARCHAR(100) NOT NULL,
    aggregate_id VARCHAR(100) NOT NULL,
    organization_id UUID REFERENCES core.organizations(id) ON DELETE SET NULL,
    payload JSONB NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    correlation_id VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_at TIMESTAMPTZ,
    locked_by VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ,
    last_error TEXT,
    CONSTRAINT ck_outbox_events_status CHECK (
        status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED')
    )
);
```

### Strategic Indexes
1. `idx_outbox_events_pending`: Partial B-Tree index on `(available_at, created_at)` WHERE `status = 'PENDING'`. Guarantees sub-millisecond polling queries.
2. `idx_outbox_events_processing`: Partial B-Tree index on `(locked_at)` WHERE `status = 'PROCESSING'`. Enables instant identification of expired leases.
3. `idx_outbox_events_correlation`: B-Tree index on `(correlation_id)` for end-to-end tracing.
4. `idx_outbox_events_aggregate`: B-Tree index on `(aggregate_type, aggregate_id)` for entity event history.

---

## 6. Outbox State Lifecycle & Delivery Semantics

```text
    ┌───────────┐
    │  PENDING  │ <────────────────────────────────────┐
    └─────┬─────┘                                      │
          │ (Worker claims with SKIP LOCKED)           │ (Temporary failure or
          ▼                                            │  lease recovery)
    ┌────────────┐                                     │
    │ PROCESSING │ ──[ Publish attempt outside DB ]────┤
    └─────┬──────┘                                     │
          │                                            │
          ├── Broker confirmed ──> ┌───────────┐       │
          │                        │ PUBLISHED │       │
          │                        └───────────┘       │
          │                                            │
          └── Retries exhausted ──> ┌────────┐         │
              (attempts >= max)     │ FAILED │         │
                                    └────────┘         │
```

- **At-Least-Once Delivery**: Network partitions or publisher crashes after broker confirmation but before marking the database row `PUBLISHED` can result in redelivery. Duplicate publications maintain the **identical outbox UUID** as `message_id`. Downstream consumers (Notification Service) are required to implement idempotency using `message_id`.
- **Lease Duration**: 30 seconds default.
- **Backoff & Jitter**: Failed events are rescheduled with exponential backoff: `min(300, (2 ** attempts) + uniform(0.5, 1.5))`.
- **Max Retries**: Default 5 attempts before transitioning to `FAILED`. Failed events are never deleted; they remain in the database for operator inspection and reprocessing.

---

## 7. Versioned Event Envelope & Initial Contracts

Every event published to RabbitMQ conforms to the `EventEnvelope` schema (`app/events/schemas.py`):

```json
{
  "event_id": "77962625-b841-4e92-82fd-f6b55576ceda",
  "event_type": "user.invited.v1",
  "event_version": 1,
  "occurred_at": "2026-11-20T10:14:48.018981Z",
  "producer": "main-backend",
  "aggregate_type": "user_invitation",
  "aggregate_id": "77962625-b841-4e92-82fd-f6b55576ceda",
  "organization_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "correlation_id": "req-1234",
  "payload": {}
}
```

### Initial Event Contracts Implemented:

1. **`user.invited.v1`**:
   - Trigger: `UserService.invite_user()`
   - Payload: `invitation_id`, `invited_user_id`, `recipient_email`, `invited_by_user_id`, `organization_id`, `expires_at`.
   - **Security Exclusion**: Plaintext invitation tokens (`raw_token`, `dev_raw_token`) are strictly excluded from outbox payloads, headers, and metadata.
2. **`organization.setup_completed.v1`**:
   - Trigger: `IdentityService.finalize_org_setup()`
   - Payload: `organization_id`, `organization_name`, `initial_admin_user_id`, `initial_admin_email`, `setup_completed_at`.
3. **`user.welcome.v1`**:
   - Trigger: `IdentityService.finalize_org_setup()` (authoritative first administrator activation).
   - Payload: `user_id`, `organization_id`, `recipient_email`, `display_name`, `activated_at`.

---

## 8. Publisher Worker Process (`app.workers.outbox_publisher`)

- **Runtime Command**: `python -m app.workers.outbox_publisher`
- **Container Service**: `main-backend-outbox-publisher` in `docker-compose.yml`.
- **Publishing Rules**:
  - `delivery_mode=DeliveryMode.PERSISTENT` (survives broker restart).
  - `publisher_confirms=True`: Every publish operation blocks until the broker acknowledges receipt.
  - `mandatory=True`: If RabbitMQ cannot route a message to any queue, it returns `Basic.Return`, causing `UnroutableMessageError` and preventing the event from being marked `PUBLISHED`.
- **Fault-Tolerance**: If RabbitMQ is down, business API endpoints continue operating normally. Events queue up safely in `core.outbox_events`. When RabbitMQ recovers, the publisher reconnects and drains the outbox.

---

## 9. Secure Invitation-Link Handoff Limitation (Future Scope)

- The existing invitation architecture stores one-way cryptographic hashes (`token_hash`) of invitation tokens. The plaintext token cannot be reconstructed from the database.
- For local development, `dev_raw_token` is returned in the API response only when `EXPOSE_INVITATION_TOKENS_IN_DEV=true`.
- In future phases (Notification Service / Phase 4), secure invitation email dispatch will require handing off the raw token securely at the point of invitation creation to a dedicated delivery channel or short-lived token handoff mechanism before hashing.

---

## 10. Operations & Administration Guide

### Local Development Startup Commands

#### 1. Start RabbitMQ and PostgreSQL:
```bash
docker compose -f deployments/docker-compose/local/docker-compose.yml up -d rabbitmq postgres
```

#### 2. Apply Outbox Migration:
```bash
cd main-backend
$env:POSTGRES_DB="cmms_core"; $env:POSTGRES_USER="cmms_app"; $env:POSTGRES_PASSWORD="change-me-before-use"
alembic upgrade head
cd ..
```

#### 3. Run Outbox Publisher on Host (with hot reload / debug):
```bash
cd main-backend
$env:PYTHONPATH="."
.venv\Scripts\python.exe -m app.workers.outbox_publisher
```

#### 4. Run Complete Containerized Stack:
```bash
docker compose -f deployments/docker-compose/local/docker-compose.yml up -d --build
```

### RabbitMQ Management UI
- URL: `http://localhost:15672`
- Username: `cmms_app`
- Password: `change-me-before-use` (or custom `RABBITMQ_PASSWORD` from `.env`)
- Inspect `cmms.events` exchange and `notification.events` message counts.

### Controlled Failed Event Reprocessing
To reprocess events that exhausted retries:
```sql
UPDATE core.outbox_events
SET status = 'PENDING', attempts = 0, available_at = now(), last_error = NULL
WHERE status = 'FAILED' AND id = '<event-uuid>';
```

---

## 11. Architectural Boundary: Phase 3 vs. Phase 4 (Notification Service)

To maintain clean architectural decoupling, responsibility boundaries between Phase 3 and Phase 4 are defined as follows:

| Responsibility | Phase 3 (Current — Outbox & Publisher) | Phase 4 (Future — Notification Service) |
| :--- | :--- | :--- |
| **Event Persistence** | Staged in `core.outbox_events` atomically with business data | Consumed asynchronously from `notification.events` |
| **Publishing Guarantees** | Publisher Confirms, `mandatory=True`, `on_return_raises=True` | Consumer Manual Acknowledgements (`ack()` / `nack()`) |
| **Outbox Claiming** | `FOR UPDATE SKIP LOCKED` with lease recovery | Dedicated consumer prefetch (`basic_qos(prefetch_count=...)`) |
| **Broker Topology Declaration** | Idempotent exchange, queue, and DLX declarations | Read-only consumption from declared queues |
| **Dead-Letter Dispatch** | Unroutable publish raises `UnroutableMessageError` | Rejection on max retry: `reject(requeue=False)` routes to `cmms.dlx` -> `notification.events.dlq` |
| **Email / Notification Dispatch** | Out of scope (No SMTP, no Mailpit) | In scope (Email templates, SMTP clients, delivery status tracking) |
```

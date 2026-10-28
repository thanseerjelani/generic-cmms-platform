# CMMS Messaging and PostgreSQL Schema Architecture

For the Generic CMMS, make these two decisions together: use one primary messaging broker for reliable service-to-service events, and organize PostgreSQL schemas around service ownership rather than creating a schema for every module or table category.

The architecture has five backend services, must support independently deployable customer editions, and needs to run reliably in on-premises environments. Operational simplicity, reliable retries, and clear data ownership are more important than introducing every possible infrastructure technology.

## 1. Notifications: Redis vs RabbitMQ vs Kafka

The leading recommendation is **RabbitMQ for inter-service event messaging**, with Redis remaining optional for caching or other specific needs. Kafka can be reconsidered if telemetry and event-streaming requirements grow substantially.

## 2. Which messaging technology should you lock?

### RabbitMQ — recommended for V1

**Choose this.**

RabbitMQ supports asynchronous messaging between Core, PM, CBM, PdM, and Notification services. Publisher confirms, consumer acknowledgements, and durable messaging patterns help handle important business events reliably.

Reference: [RabbitMQ Reliability Guide](https://www.rabbitmq.com/docs/reliability)

### Redis — optional, not required initially

Redis can be added later for caching, rate limiting, or other short-lived state. Redis Streams can support persistent streams and consumer groups, but Redis Pub/Sub is fire-and-forget and does not persist messages for unavailable subscribers. For critical notifications, RabbitMQ is the preferred choice.

References: [Redis Pub/Sub](https://redis.io/docs/latest/develop/use-cases/pub-sub/), [Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/)

### Kafka — defer until justified

Kafka is worth considering when high-volume event streaming, long-lived event retention, replay, and multiple independent consumers processing continuous streams become important. It can support sensor-data pipelines, but adds operational complexity that the initial notification workflow does not require.

Reference: [Apache Kafka Introduction](https://kafka.apache.org/intro/)

### How RabbitMQ should work in the CMMS

The Notification Service is responsible for creating and delivering notifications. RabbitMQ transports events between services; it does not replace the Notification Service or its database.

```mermaid
flowchart TD
    A[Core Domain] --> R[RabbitMQ]
    B[PM Scheduler] --> R
    C[CBM Service] --> R
    D[PdM Service] --> R
    R --> N[Notification Service]
    N --> DB[(Notification Schema)]
    N --> E[Email / Push / In-App]
```

Example events:

| Event | Produced by |
|---|---|
| `work_order.assigned` | Core Domain |
| `work_order.overdue` | Core Domain or scheduled overdue processor |
| `pm.occurrence.due` | PM |
| `cbm.alarm.raised` | CBM |
| `pdm.prediction.created` | PdM |
| `inspection.failed` | Core Domain |
| `inventory.low_stock` | Core Domain |

Use a RabbitMQ topic exchange, routing keys, and appropriate durable queues. The Notification Service subscribes to the events it needs. Other subscribers can be added later without requiring every producer to call every consumer directly.

For reliability, four things are especially important:

1. **Transactional outbox:** Save the business change and its pending event in the same database transaction; publish the event asynchronously. This addresses the failure case where a database update succeeds but publishing the corresponding event fails. Reference: [Transactional Outbox Pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).
2. **Retries and dead-letter queues:** Retry transient failures with controlled backoff, and retain repeatedly failing messages for investigation.
3. **Idempotent consumers:** An event may be delivered more than once, so a repeated event must not create duplicate notifications or duplicate business actions.
4. **Acknowledgements and publisher confirms:** Use RabbitMQ's delivery confirmation mechanisms appropriately rather than assuming a successful network call guarantees processing. Reference: [RabbitMQ Confirms](https://www.rabbitmq.com/docs/confirms).

**What about Celery?** Do not add it just because asynchronous processing is needed. Start with RabbitMQ consumers if that is sufficient. If Celery is later used for background tasks, RabbitMQ can act as its broker. Avoid operating both Redis and RabbitMQ as competing brokers without a concrete need.

Reference: [Celery Brokers and Backends](https://docs.celeryq.dev/en/latest/getting-started/backends-and-brokers/index.html)

## 3. PostgreSQL: single schema or multiple schemas?

Given the organization's existing approach and the on-premises deployment model, the recommendation is **multiple PostgreSQL schemas organized by service ownership**, inside one PostgreSQL application database per customer as the initial deployment arrangement.

For example:

```text
Customer installation
└── PostgreSQL instance
    └── Database: cmms
        ├── core
        ├── pm
        ├── cbm
        ├── pdm
        ├── notifications
        └── telemetry   (if time-series data uses this database)
```

This is a pragmatic V1 arrangement. It avoids operating several separate database instances for every customer while keeping tables grouped around the service responsible for them.

**Important distinction:** PostgreSQL schemas are namespaces, not complete isolation boundaries. A database role can access objects in other schemas if granted the necessary privileges. PostgreSQL distinguishes schemas from separate databases in this respect.

Reference: [PostgreSQL Schemas](https://www.postgresql.org/docs/current/ddl-schemas.html)

If strict database-level isolation, independent backup/restore, or separate scaling becomes a firm requirement, use a separate database per service on the same PostgreSQL server. The schema-per-service approach is a practical compromise, provided service ownership is enforced and cross-service database coupling is avoided.

## 4. Recommended schemas and what belongs in each

| Schema | Owner | What it should contain |
|---|---|---|
| `core` | Main Backend | Identity, users, roles, permissions, teams, locations, assets, Work Requests, Work Orders, procedures, checklists, inspections, inventory, vendors, and core audit records |
| `pm` | PM Scheduler | PM schedules, schedule triggers, PM occurrences, recurrence state, last-processed state, and PM scheduling history |
| `cbm` | CBM Service | Signal definitions, condition rules, alarm metadata, alarm lifecycle, acknowledgement, and alarm-processing state |
| `pdm` | PdM Service | Model metadata, model versions, prediction records, remaining useful life estimates where supported, and prediction feedback |
| `notifications` | Notification Service | Notification records, delivery attempts, channel preferences, templates, escalation policies, and escalation execution history |
| `telemetry` | CBM/Telemetry data owner | High-frequency sensor readings and time-series tables, if TimescaleDB is installed in the same PostgreSQL database |

### `core` schema

Identity has been merged into Core, so do not create a separate `identity` database schema just because the code has an `identity` module.

Illustrative tables:

```text
core.users
core.roles
core.permissions
core.teams
core.locations
core.asset_classes
core.assets
core.work_requests
core.work_orders
core.procedure_templates
core.checklist_templates
core.checklist_executions
core.inspections
core.parts
core.stock_records
core.inventory_transactions
core.vendors
core.audit_logs
```

These are illustrative names; the actual tables should follow the finalized ERD and naming convention. Organize code by business module inside the Core service, but keep those modules within the `core` schema.

### `pm` schema

```text
pm.schedules
pm.schedule_triggers
pm.occurrences
pm.processing_state
```

An occurrence can store a `work_order_id` that references a Work Order owned by Core. The PM service requests Work Order creation through the Core API or a defined integration contract. It should not directly insert records into `core.work_orders`.

### `cbm` schema

```text
cbm.signal_definitions
cbm.condition_rules
cbm.alarms
cbm.alarm_events
cbm.alarm_processing_state
```

High-frequency readings should be stored in the time-series store, not mixed indiscriminately with transactional Work Order tables.

### `pdm` schema

```text
pdm.models
pdm.model_versions
pdm.predictions
pdm.prediction_feedback
```

Keep model artefact files outside PostgreSQL, in object storage or the appropriate model-artefact directory. Store metadata and references in the database.

### `notifications` schema

```text
notifications.notification_records
notifications.delivery_attempts
notifications.channel_preferences
notifications.templates
notifications.escalation_policies
notifications.escalation_instances
```

Keep delivery history and retry state here. For recipients and related business objects, use stable IDs and service contracts rather than taking ownership of Core's user or Work Order tables.

### `telemetry` schema

Use this only if high-volume time-series data lives in the same PostgreSQL database—for example, using TimescaleDB hypertables.

If a separate time-series database or separate PostgreSQL database is selected, it will have its own database layout; there is no need to create a `telemetry` schema in the main `cmms` database just for naming consistency.

## 5. Three rules to lock before creating the schemas

### Rule 1 — One schema per service, not per business module

Avoid creating separate schemas such as `users`, `assets`, `inventory`, `work_orders`, and `checklists`. Those are Core modules and should stay under `core`. Otherwise, the schema design becomes fragmented and changes spanning Core features become harder to coordinate.

### Rule 2 — Enforce service-specific database access

Create a separate PostgreSQL runtime role for each service—for example, `cmms_core_app`, `cmms_pm_app`, and `cmms_notification_app`. Grant each service access only to its own schema unless there is an explicitly justified exception. Keep migration permissions separate from routine application permissions, and do not use a superuser or database owner as the application login. PostgreSQL schema privileges support this kind of access control.

Reference: [PostgreSQL Schemas and Privileges](https://www.postgresql.org/docs/current/ddl-schemas.html)

### Rule 3 — Do not couple services through foreign keys and direct cross-schema writes

Core tables can have foreign keys to other Core tables. For cross-service references, store stable IDs and use APIs/events to validate or resolve data. Avoid cross-service joins and foreign keys, even though PostgreSQL technically permits them within one database. This makes it easier to move a service into its own database later.

For migrations, each service should own its migrations. Since they will initially target one database, configure distinct Alembic version tables and schema-specific permissions so the services do not overwrite one another's migration tracking.

## 6. Final decisions to record

### Messaging — RabbitMQ

Use one primary broker for asynchronous business events and reliable notification workflows. Redis is optional for future caching; Kafka is deferred until a proven event-streaming requirement emerges.

### Database organization — service-owned schemas

Initially use one PostgreSQL application database per customer, with `core`, `pm`, `cbm`, `pdm`, and `notifications` schemas. Add `telemetry` only if the time-series store shares that database.

### Data ownership — enforced by service boundaries

Each service owns its schema and migrations, while cross-service communication occurs through defined APIs and events. Preserve the ability to migrate to separate service databases later.

This arrangement supports the release journey: deploy Core + PM first, then add CBM and its schema when that module is ready, without redesigning the Core data model or deploying PdM prematurely.

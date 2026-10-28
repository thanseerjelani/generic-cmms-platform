# Generic CMMS — Notifications V1 Specification

**Status:** Proposed V1 baseline  
**Service owner:** `notification-service`  
**Database schema:** `notifications`  
**Messaging:** RabbitMQ  
**Primary channels:** In-App, Push, Email  
**Out of scope for V1:** WhatsApp, user-authored system notifications, arbitrary notification workflows, a general-purpose marketing/broadcast engine

---

## 1. Purpose

Provide one common, event-driven notification capability for the Generic Industrial Maintenance Platform. Domain modules publish events when real business state changes. The Notification Service resolves recipients, applies user preferences and delivery policy, persists in-app notifications, and attempts delivery through the enabled channels.

Notifications are a delivery/read-model feature. They do **not** own or change Work Order, Work Request, PM, CBM, PdM, Inspection, Inventory, or Collaboration business state. The originating module remains authoritative for the event and its domain record.

### V1 functional areas

1. Work Orders
2. Work Requests
3. Preventive Maintenance (PM)
4. Condition-Based Maintenance (CBM)
5. Predictive Maintenance (PdM)
6. Inspections
7. Inventory & Parts
8. Collaboration / Messaging
9. Common approvals, scheduled reports, and platform delivery events where enabled by a V1 module

The supplied baseline says “seven areas” in one place but enumerates eight functional areas. This specification uses the eight enumerated areas above. Parts requests and purchase orders are included only when their Inventory/Procurement capability is implemented; they do not imply that a complete procurement module must ship in Notifications V1.

---

## 2. Locked architectural decisions

- `notification-service` is a separate sibling service in the monorepo.
- Services communicate asynchronously through RabbitMQ domain events. The Notification Service does not query or write another service's database.
- Each customer has an independent on-premises deployment. There is no cross-customer notification delivery or shared SaaS tenant model.
- PostgreSQL stores notification records, preference settings, device registrations, delivery attempts, inbox/idempotency records, and templates/configuration metadata.
- The `notifications` schema is owned by `notification-service`. User and team identity remain owned by Core; foreign references such as `user_id`, `team_id`, and `organization_id` are identifiers, not cross-service database joins.
- In-App, Push, and Email are the supported channel types. WhatsApp is explicitly out of scope for V1.
- Events are emitted by the modules that own the underlying state change. Users do not manually create notifications for routine system events.
- An in-app notification stores a typed target (`entity_type`, `entity_id`) and safe display data. The frontend maps that target to a known route; arbitrary externally supplied URLs are not trusted.
- Delivery is at-least-once, with idempotent event processing and per-channel delivery status. The design must not promise exactly-once delivery across RabbitMQ, PostgreSQL, SMTP, FCM, or APNs.
- Domain services should publish through a transactional outbox so a committed domain change cannot silently lose its event if the broker is temporarily unavailable.

### Ownership correction relative to the Users & Teams draft

The earlier Users & Teams draft mentioned `core.user_notification_preferences`. For the service-boundary model, this Notifications V1 spec places user notification preferences in **`notifications.user_notification_preferences`** instead. Core owns user identity and account status; Notification Service owns notification settings and delivery. Update the earlier draft/schema before migrations so the same preference data is not maintained in two places.

---

## 3. Scope and non-goals

### Included in V1

- Persistent in-app notification center with All, Unread, and Mentions filters.
- Unread count, read/unread state, one-at-a-time mark-read, and mark-all-as-read.
- Typed deep links to the relevant record.
- Event/category/channel preferences, including event-level overrides where configured.
- Pause notifications for a configured period, subject to mandatory-alert policy.
- Email delivery, mobile push delivery, retry, failure tracking, and operator-visible delivery diagnostics.
- Recipient resolution for the event types listed below.
- Scheduled evaluation for time-based reminders: upcoming, due-today, approaching-deadline, and overdue. Time-based notifications must be deduplicated per record, event rule, and reminder window.
- Templates with localized-ready title/body fields and safe interpolation of approved event fields.
- Auditability of preference changes and administrative delivery configuration.

### Not included in V1

- WhatsApp or SMS.
- A full chat/messaging platform; Notifications consumes collaboration events only.
- A general-purpose announcement/marketing system.
- User-created event definitions or arbitrary no-code notification rules.
- Cross-organization delivery, except when a future explicitly designed cross-organization parts workflow is implemented.
- Notification-originated state transitions, approval decisions, or autonomous corrective actions.
- Guaranteed delivery when a customer server has no configured SMTP or no allowed outbound connectivity to push providers.

---

## 4. Notification event catalogue

Event names below are proposed canonical identifiers. Events should use a stable `domain.event_name` convention and include an event version. A module may publish an event even if a particular channel is not enabled for a given customer.

### 4.1 Work Orders

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `work_order.created` | Creator; assigned user/team as applicable; scoped supervisor when policy requires | Normal | Avoid notifying every user in the installation. |
| `work_order.assigned_to_user` | Newly assigned user | High | Include WO code, asset, priority, due date. |
| `work_order.assigned_to_team` | Eligible members of the assigned team; team lead if configured | High | Respect team membership, site scope, and notification policy. |
| `work_order.assignment_changed` | New assignee/team; optionally previous assignee | Normal | Default is new assignee/team; notify removed assignee only if configured. |
| `work_order.upcoming` | Assigned user/team; relevant supervisor | Normal | Scheduled reminder, deduplicated by reminder window. |
| `work_order.due_today` | Assigned user/team; relevant supervisor | High | Avoid duplicate if another reminder policy intentionally supersedes it. |
| `work_order.approaching_deadline` | Assigned user/team; relevant supervisor | Normal/High | Threshold configurable; definition must not conflict with “upcoming”. |
| `work_order.overdue` | Assigned user/team; relevant supervisor | High | Repeat cadence, if any, is configurable and deduplicated. |
| `work_order.started` | Assigned team/user; requester only where relevant | Normal | Notify only roles with a legitimate interest. |
| `work_order.completed` | Requester, supervisor/reviewer, relevant assignees | Normal | Recipient policy depends on WO source and workflow. |
| `work_order.sent_for_verification` | Designated verifier/supervisor | High | Routes to configured reviewer, not all supervisors. |
| `work_order.verified` | Assignee/team and requester where applicable | Normal | Include outcome and record link. |
| `work_order.rejected_or_sent_back` | Responsible assignee/team and submitter | High | Include safe reason/comment summary where available. |
| `work_order.closed` | Requester/assignee or other configured interested parties | Normal | Do not broadcast globally. |
| `work_order.cancelled` | Assignee/team, requester, relevant supervisor | Normal/High | Include cancellation reason if safe. |
| `work_order.comment.created` | Interested participants, subject to thread policy | Normal | Respect mute/participation policy. |
| `work_order.comment.mention` | Mentioned user(s) | High | Mention event should be distinct from generic comment event to avoid duplicate messages. |
| `work_order.comment.reply` | Parent-comment author and other subscribed participants | Normal | Avoid notifying users who are already mentioned for the same event unless product policy wants both. |

### 4.2 Work Requests

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `work_request.submitted` | Supervisors/reviewers scoped to the request's site/location; configured triage team | Normal | New request enters Submitted / Under Review flow. |
| `work_request.requires_review` | Designated reviewer(s) | High | Use when the request is explicitly routed for review/approval. |
| `work_request.assigned_to_team` | Assigned team, team lead if configured | Normal | For triage ownership. |
| `work_request.unassigned` | Scoped supervisor/triage team | Normal/High | A rule-generated reminder; deduplicate until assignment changes. |
| `work_request.approved` | Requester | Normal | State transition remains owned by Core. |
| `work_request.rejected` | Requester | Normal | Include rejection reason when available. |
| `work_request.converted_to_work_order` | Requester; assigned WO recipient(s) | Normal | Include both request and resulting WO references. |
| `work_request.comment.created` | Requester, assigned reviewers, subscribed participants | Normal | Do not include users without access to request. |
| `work_request.comment.mention` | Mentioned users | High | Access-check before resolving/displaying content. |
| `work_request.resulting_work_order.status_changed` | Requester and interested participants | Normal | Subscribe only if request was converted and policy allows status updates. |

Required state relationship: `Submitted → Under Review → Approved / Rejected → Converted to Work Order` (conversion follows approval where the configured process requires approval). Notifications reflect actual committed state transitions and must not create or infer state.

### 4.3 PM (Preventive Maintenance)

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `pm.schedule.upcoming` | Schedule assignees; responsible team; scoped supervisor | Normal | Example: “PM-0042 Compressor-02 Oil Change — due in 3 days.” |
| `pm.schedule.due_today` | Responsible assignees/team; supervisor where configured | High | Based on scheduler's timezone and due-date rules. |
| `pm.schedule.overdue` | Responsible assignees/team; supervisor | High | Deduplicated per schedule occurrence and reminder window. |
| `pm.schedule.paused` | Schedule owner/maintainers; supervisor if configured | Normal | Include reason if provided. |
| `pm.schedule.deactivated` | Schedule owner/maintainers; supervisor if configured | Normal | Use actor and timestamp. |
| `pm.schedule.updated` | Schedule owner/maintainers; assigned team when impact warrants | Normal | Avoid notification on irrelevant metadata edits; event policy can select meaningful changes. |
| `pm.work_order.generated` | Assigned user/team; schedule owner or configured PM coordinator | Normal/High | Fired after Core accepts/persists the generated WO. |
| `pm.work_order.assigned` | Newly assigned user/team | High | May reuse standard Work Order assignment templates; use a single notification policy to avoid duplicates. |
| `pm.work_order.overdue` | Assignees/team and supervisor | High | May be emitted as the shared `work_order.overdue` with `source=PM`; do not emit duplicate PM and generic alerts by default. |

PM is responsible for schedule calculation and occurrence generation. Core remains responsible for the common Work Order record and execution lifecycle. If a PM event maps to an existing generic Work Order event, publish one canonical event with source metadata unless a distinct PM-only audience makes a separate event necessary.

### 4.4 CBM (Condition-Based Maintenance)

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `cbm.alarm.threshold_crossed` | Configured rule recipients; scoped supervisor/team | Based on severity | Include rule, asset, signal, reading, units, threshold, observed-at time. |
| `cbm.alarm.critical` | Critical-alarm recipient group, responsible supervisor and team | Critical | High-priority delivery policy; may require mandatory channel settings once approved. |
| `cbm.alarm.high` | Rule recipients and responsible team | High | Severity from CBM configuration. |
| `cbm.alarm.medium` | Subscribed team/supervisor according to rule | Normal | Avoid sending low-value alerts to all users. |
| `cbm.signal.stale_or_offline` | Instrumentation/maintenance team and configured supervisors | High/Normal | Threshold and stale duration come from CBM configuration. |
| `cbm.alarm.acknowledged` | Alarm owner/assigned group and users who need status context | Normal | Acknowledgement state is owned by CBM. |
| `cbm.alarm.cleared` | Original recipients or subscribed alarm participants | Normal | Include cleared value/time where available. |
| `cbm.work_order.created` | Assigned WO recipient(s); alarm owner/group | High/Normal | Emitted only after successful WO creation. |
| `cbm.work_order.assigned` | Newly assigned user/team | High | May map to the standard assignment event with `source=CBM`. |

Example template:

> **CRITICAL CONDITION — Compressor-01**  
> Vibration: 8.2 mm/s; threshold: 7.5 mm/s.  
> CBM Work Order WO-1023 created.  
> Actions: View Alarm · View Work Order

Actual severity, threshold, hysteresis, and trigger rules are CBM configuration—not hard-coded Notification Service behavior.

### 4.5 PdM (Predictive Maintenance)

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `pdm.prediction.high_risk` | Assigned reliability/maintenance reviewers; scoped supervisor | High | Based on configured risk policy. |
| `pdm.prediction.failure_within_horizon` | Configured asset owner/reliability group | High | Horizon defined by PdM configuration. |
| `pdm.prediction.rul_below_threshold` | Responsible team/reviewer | High | Include RUL, unit, and prediction timestamp. |
| `pdm.prediction.generated` | Subscribers/reviewers as configured | Normal | Not every generated prediction needs to notify every user. |
| `pdm.prediction.requires_review` | Designated reviewer(s) | High | Prefer explicit review queue rather than broad broadcast. |
| `pdm.recommendation.awaiting_review` | Designated reviewer(s) | High | Review required before recommendation is actioned if policy says so. |
| `pdm.work_order.created_from_prediction` | Assigned WO recipients; prediction reviewer/owner | Normal/High | Notification only after Core persists the WO. |
| `pdm.work_order.assigned` | Newly assigned user/team | High | May reuse the generic assignment event. |

Example template:

> **PREDICTIVE ALERT — Compressor-01**  
> Predicted failure: Bearing Failure · RUL: 12 days · Confidence: 92%.  
> Action: Review Prediction

A prediction does not autonomously create or close a WO just because a notification was sent. PdM review and the common Core WO workflow remain authoritative.

### 4.6 Inspections

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `inspection.due` | Assigned inspector/team; relevant supervisor | Normal | Based on inspection plan and due calculation. |
| `inspection.overdue` | Assigned inspector/team; supervisor | High | Deduplicated by inspection occurrence. |
| `inspection.failed` | Supervisor/inspector owner; asset maintenance team | High | Include finding summary and target record. |
| `inspection.reading.out_of_range` | Responsible inspector/team and supervisor as configured | High | Include reading, range, and unit. |
| `inspection.corrective_action.required` | Designated owner/approver; responsible team | High | Use configured approval routing. |
| `inspection.corrective_work_order.created` | Assignee/team and inspection owner | Normal/High | After WO persists. |
| `inspection.requires_supervisor_review` | Designated supervisor/reviewer | High | Must route to eligible reviewer with access. |

### 4.7 Inventory & Parts

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `inventory.low_stock` | Inventory controllers; store/parts team | Normal | Use configured stock threshold. |
| `inventory.reorder_point_reached` | Inventory controllers/procurement recipients | Normal/High | May coincide with low-stock; suppress duplicate notifications by policy. |
| `inventory.stockout` | Inventory controllers; responsible maintenance planner/team when affected | High | Include part, store/location, current available quantity. |
| `inventory.reservation.succeeded` | Requesting WO/technician and parts controller if relevant | Normal | Do not send to broad groups. |
| `inventory.reservation.failed` | Requesting WO assignee/planner and parts controller | High | Include insufficient availability without leaking unrelated stock data. |
| `inventory.action.requires_approval` | Designated approver(s) | High | Only for actions with configured approval policy. |
| `parts_request.requires_approval` | Designated approver(s) | High | Requires Parts Request capability. |
| `parts_request.accepted` | Requester | Normal | Requires Parts Request capability. |
| `parts_request.rejected` | Requester | Normal | Include reason when available. |
| `parts_request.cross_organization` | Explicitly configured external recipient(s) | High | Future/conditional; no cross-organization broadcast in base V1. |
| `purchase_order.created` | Creator/relevant procurement group | Normal | Requires Purchase Order capability. |
| `purchase_order.approved` | Creator/requester and procurement group | Normal | Requires Purchase Order capability. |
| `purchase_order.rejected` | Creator/requester | Normal | Requires Purchase Order capability. |
| `purchase_order.cancelled` | Relevant requester/procurement group | Normal | Requires Purchase Order capability. |

### 4.8 Collaboration / Messaging

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `message.direct.created` | Direct message recipient(s) | Normal | Email is off by default for Messages. |
| `message.team.created` | Team members who are subscribed/eligible | Normal | Do not notify every team member for every message by default; preference and mute rules apply. |
| `message.mention.created` | Mentioned user(s) | High | One mention notification per user/event. |
| `message.thread.reply.created` | Thread participants/subscribers | Normal | Do not notify a user who is author of the new reply. |
| `work_order.comment.created` | Interested WO participants | Normal | Notification may be presented as a collaboration event but follows WO access policy. |
| `work_order.comment.mention` | Mentioned user(s) | High | Mention-specific notification suppresses duplicate generic comment alerts by default. |
| `message.work_order.created` | Message author and relevant participants | Normal | Fired after WO creation succeeds; includes WO link. |

### 4.9 Common approval and report events

| Event | Recipient candidates | Default urgency | Notes |
|---|---|---:|---|
| `approval.required` | Designated approver(s) from workflow/approval context | High | Payload identifies approval type and target. |
| `approval.decision_recorded` | Requester/submitter and current assignee as configured | Normal | Use approved/rejected outcome; the owning module owns the decision. |
| `report.delivery.scheduled` | Report subscribers/recipients configured by an authorized user | Normal | Send only reports the recipient is authorized to access. |

Approval is a capability/permission, not a separate global role. Recipient selection should use the configured workflow's designated approver(s) and permission/scope checks—not simply notify every user with a Supervisor title.

---

## 5. Channels and preference rules

### 5.1 Supported channels

| Channel | V1 | Implementation notes |
|---|---|---|
| In-App | Yes | Persisted notification center. Should function without external network services. |
| Push | Yes | Mobile push via Expo/FCM/APNs as configured. Tokens are device-specific and revocable. |
| Email | Yes | Customer-configured SMTP or approved mail relay; retries and delivery diagnostics required. |
| WhatsApp | No | Defer to a later integration. |

A customer's on-premises installation may not have internet access. In-App still works locally; Email requires configured SMTP/relay, and Push requires permitted outbound connectivity and app/provider setup. Deployment health screens should clearly show an unavailable or unconfigured channel rather than falsely showing messages as delivered.

### 5.2 Preference dimensions

The settings UI should support category and event-level preferences. Categories for V1:

- Work Orders
- Work Requests
- PM
- CBM
- PdM
- Inspections
- Inventory
- Messages
- Approvals / Reports (where the feature is enabled)

Each category has In-App, Push, and Email switches. Event-specific overrides are allowed where needed. User-level pause/snooze is supported. The supplied defaults are:

| Category | In-App | Push | Email |
|---|---:|---:|---:|
| Work Orders | On | On | On |
| Work Requests | On | On | On |
| PM | On | On | On |
| CBM | On | On | On |
| PdM | On | On | On |
| Inspections | On | On | On |
| Inventory | On | On | On |
| Messages | On | On | Off |

These are proposed defaults, not a guarantee that every channel is configured. Organization policy may additionally define mandatory alert classes. Whether users may disable channels for critical CBM alarms or other safety-sensitive events remains a product-policy decision and must be resolved before production rollout.

### 5.3 Preference precedence

Use a deterministic precedence rule:

1. Organization-level mandatory delivery policy, if explicitly configured and approved for that event class.
2. Explicit event-level user preference.
3. Category-level user preference.
4. System default for the category/channel.

Pause/snooze applies after normal preferences, except to any mandatory event/channel defined by organization policy. Do not hard-code all CBM alarms as mandatory; the CBM rule's severity and the organization's alert policy must decide this.

### 5.4 Pause behavior

- User can pause ordinary notifications until a selected timestamp, with options such as 1 hour, 8 hours, or a custom end time.
- Pause never changes domain event state.
- By default, pause prevents Push and Email delivery and optionally suppresses In-App items according to the chosen preference. Recommendation: **pause external delivery but still persist In-App notifications**, with a clear UI indicator showing paused state. This avoids silently hiding operational history.
- Mandatory delivery policy, if configured, overrides pause for listed events/channels.
- Expired pause automatically becomes inactive.

### 5.5 Deduplication and batching

- Idempotency key: event ID + recipient user ID + notification type (and reminder-window key for scheduled reminders).
- Mention notification should suppress the generic comment notification for that same user/event by default.
- A single event that matches multiple recipient rules should create one user-facing notification per recipient, not duplicates.
- Batch low-priority messages can be considered later; V1 should avoid notification floods via event policies, reminder cadence, team recipient rules, and deduplication.

---

## 6. System architecture

```mermaid
flowchart TD
    A[Core / Work Orders / Work Requests] --> O[Transactional Outbox]
    B[PM Scheduler] --> O
    C[CBM Service] --> O
    D[PdM Service] --> O
    E[Inspection and Inventory modules] --> O
    F[Collaboration module] --> O
    O --> R[RabbitMQ domain event exchange]
    R --> N[Notification Service consumer]
    N --> V[Validate event and deduplicate]
    V --> P[Resolve recipients and check policy]
    P --> DB[(PostgreSQL notifications schema)]
    P --> Q[Create channel delivery jobs]
    Q --> IA[In-App inbox]
    Q --> PU[Push adapter]
    Q --> EM[Email adapter]
    IA --> UI[Web Notification Center]
    PU --> MOB[Mobile push]
```

### 6.1 Responsibility boundaries

**Producing module**
- Emits a versioned event only after its domain transaction succeeds.
- Provides stable entity IDs, display-safe facts, event timestamp, source, organization/site context where relevant, and correlation/causation IDs.
- Does not compute user-specific notification preferences or send email/push directly.

**Notification Service**
- Validates event envelope and supported event type.
- Stores processed event/inbox key for idempotency.
- Resolves recipients based on event payload and configured recipient policy.
- Confirms user IDs are active where identity lookup/API support exists; it must not rely on cross-service database reads.
- Applies preferences, pause state, channel readiness, and mandatory-delivery policy.
- Creates an in-app record and channel delivery records.
- Retries transient failures and records permanent failures.
- Exposes REST APIs for notification center, preferences, device registrations, and delivery diagnostics for authorized admins.

**Core and other domain services**
- Own lifecycle transitions, assignment, approval, alarm acknowledgement/clearance, schedule state, inspection outcomes, stock changes, and message creation.
- Must not assume notification delivery means a business action has been accepted or completed.

### 6.2 Delivery model

Use RabbitMQ durable exchanges/queues, publisher confirms, acknowledgements, retry queues with bounded backoff, and dead-letter queues. Consumer handlers must be idempotent. Use transactional outbox in the producer service where domain DB and event publication need consistency. Notification Service should persist delivery intent before acknowledging the event so work is recoverable after restart.

Suggested queue families:

- `notifications.domain-events` — standard event consumption.
- `notifications.retry` — transient failures with bounded retry/backoff.
- `notifications.dead-letter` — messages that fail after configured attempts or are invalid.
- Separate delivery queues or internal worker pools for `email`, `push`, and scheduled reminders if throughput or operational isolation warrants it.

Invalid schema or unknown non-supported event types should be recorded and dead-lettered with sanitized error detail. Do not retry permanent validation errors indefinitely.

### 6.3 Scheduled reminder generation

A scheduler/periodic worker (inside `notification-service` for V1, or a shared scheduler utility) queries its own reminder work list and obtains due records from the owning module through service APIs/events. It must not query `core`, `pm`, `cbm`, or other schemas directly. Prefer domain modules to emit occurrence/reminder-due events when they already own scheduling. In either approach, reminders require a stable reminder key and recorded last-sent window to prevent repeats every polling cycle.

---

## 7. Event contract

All RabbitMQ events should use a common envelope. Example:

```json
{
  "event_id": "uuid",
  "event_type": "cbm.alarm.critical",
  "event_version": 1,
  "occurred_at": "2026-10-27T09:00:00Z",
  "producer": "cbm-service",
  "organization_id": "uuid",
  "correlation_id": "uuid",
  "causation_id": "uuid",
  "subject": {
    "entity_type": "cbm_alarm",
    "entity_id": "uuid",
    "code": "ALM-0012"
  },
  "context": {
    "asset_id": "uuid",
    "asset_code": "Compressor-01",
    "site_id": "uuid",
    "severity": "CRITICAL",
    "signal_name": "Vibration",
    "value": 8.2,
    "unit": "mm/s",
    "threshold": 7.5,
    "work_order_id": "uuid",
    "work_order_code": "WO-1023"
  },
  "recipient_hints": {
    "user_ids": [],
    "team_ids": [],
    "recipient_policy": "CBM_CRITICAL_ALARM"
  }
}
```

Guidelines:

- `event_id` is globally unique within the installation and is the primary event idempotency key.
- `event_type` is a stable canonical name; changes that break semantics require a new version.
- Payload should contain only facts needed to resolve recipients and render safe templates. Do not include passwords, access tokens, sensitive credentials, or entire records.
- `recipient_hints` are hints, not authorization. Notification Service must apply scope and access rules before delivery. Where recipient resolution needs information absent from the event, use the owning service's API or a materialized contract; never join its DB schema directly.
- Use UTC timestamps in the event envelope. Render local time using the organization's configured timezone.
- Notifications should record `source_event_id`, entity type, and entity ID for traceability.

---

## 8. Recipient resolution

Recipient policy is per event type and should be declarative/configurable in service code for V1. It should not be a customer-defined no-code rules engine yet.

| Recipient rule | Typical use |
|---|---|
| Direct user | User assignment, @mention, direct message |
| Team members | Team assignment, inspection team, inventory team |
| Team lead | Optional escalation on assignment or unresolved work |
| Scoped supervisor/reviewer | Work Request review, overdue WOs, inspection review |
| Requester/creator | Approval/rejection/conversion/status updates |
| Workflow-designated approver | `approval.required` and approval decisions |
| Explicit subscribers/participants | Threads, reports, selected alerts |
| Rule-configured recipients | CBM/PdM alert policies and critical events |

Controls:

- Resolve recipients at event processing time unless an event policy explicitly requires a snapshot from event time.
- Remove duplicates after combining all recipient rules.
- Do not send to the event actor for their own action by default (e.g. a user should not receive “you mentioned yourself”); event policy can override for audit-oriented categories.
- Verify active account and applicable organization/site/resource scope before exposing content.
- For mentions, only notify a valid, eligible user who can access the referenced record/thread.
- Team membership is not permission by itself. RBAC and resource/data-scope remain authoritative.
- If no valid recipients resolve, record a no-recipient outcome for diagnostics; do not broadcast to all Admin users as a fallback.

---

## 9. PostgreSQL logical data model

All tables below belong to the `notifications` schema. IDs are UUIDs. Names are logical V1 names; align naming with the repository's existing SQLAlchemy conventions before migrations.

### 9.1 `notifications.notifications`

One row per recipient-facing in-app notification.

| Field | Type | Rules / purpose |
|---|---|---|
| `id` | UUID PK | Notification ID |
| `organization_id` | UUID | Owning installation's organization reference |
| `recipient_user_id` | UUID | Core user reference; no cross-schema FK required |
| `category` | VARCHAR | `WORK_ORDERS`, `WORK_REQUESTS`, `PM`, `CBM`, `PDM`, `INSPECTIONS`, `INVENTORY`, `MESSAGES`, `APPROVALS`, `REPORTS`, `SYSTEM` |
| `event_type` | VARCHAR | Canonical event identifier |
| `priority` | VARCHAR | `LOW`, `NORMAL`, `HIGH`, `CRITICAL` |
| `title` | VARCHAR | Rendered, length-limited title |
| `body` | TEXT | Rendered, length-limited body; no unsafe HTML |
| `entity_type` | VARCHAR nullable | Typed target e.g. `work_order`, `work_request`, `cbm_alarm` |
| `entity_id` | UUID nullable | Target record ID |
| `entity_code` | VARCHAR nullable | Safe display code such as WO-1023 |
| `source_event_id` | UUID | Source event id |
| `source_event_version` | INTEGER | Event version |
| `occurred_at` | TIMESTAMPTZ | Domain event time |
| `created_at` | TIMESTAMPTZ | Notification row creation time |
| `read_at` | TIMESTAMPTZ nullable | `NULL` means unread |
| `is_mention` | BOOLEAN | Drives Mentions filter |
| `dedupe_key` | VARCHAR | Unique per installation/recipient/notification instance |
| `safe_metadata` | JSONB | Allowlisted extra fields only; do not store raw arbitrary payload |

Indexes: `(recipient_user_id, created_at DESC)`, `(recipient_user_id, read_at, created_at DESC)`, `(recipient_user_id, is_mention, created_at DESC)`, `(entity_type, entity_id)`, and a unique index on the appropriate scoped dedupe key. Consider retention/partitioning only after measured volume.

### 9.2 `notifications.user_notification_preferences`

| Field | Type | Rules / purpose |
|---|---|---|
| `id` | UUID PK | Preference row ID |
| `organization_id` | UUID | Organization reference |
| `user_id` | UUID | Core user reference |
| `category` | VARCHAR | Category-level preference, nullable only for system-wide user default if that model is chosen |
| `event_type` | VARCHAR nullable | If present, event-level override |
| `channel` | VARCHAR | `IN_APP`, `PUSH`, `EMAIL` |
| `enabled` | BOOLEAN | Whether this preference enables the channel |
| `updated_at` | TIMESTAMPTZ | Last update |
| `updated_by_user_id` | UUID nullable | Actor/audit reference |

Use a uniqueness rule that distinguishes a category-level row from event-specific rows. In PostgreSQL, use two partial unique indexes (one where `event_type IS NULL`, one where it is not null) or an explicit normalized key. Do not rely on a plain multi-column unique constraint with nullable `event_type`, because PostgreSQL normally permits multiple rows with NULL in unique columns.

Absence of a row means “use category default”; category and event defaults live in versioned application config or a `notification_policy_defaults` table. Do not pre-populate every user/category/channel combination unless that proves operationally useful.

### 9.3 `notifications.user_notification_pauses`

Fields: `id`, `organization_id`, `user_id`, `paused_until`, `pause_external_channels`, `suppress_in_app` (default false), `created_at`, `updated_at`. For V1, one current pause per user is enough; enforce at most one active pause or update the existing row. Preserve history in audit logs if required.

### 9.4 `notifications.notification_deliveries`

One row per notification event/recipient/channel delivery attempt group.

| Field | Type | Rules / purpose |
|---|---|---|
| `id` | UUID PK | Delivery ID |
| `notification_id` | UUID nullable FK | In-app notification where applicable; email/push may exist without visible in-app item if policy later permits |
| `organization_id` | UUID | Organization reference |
| `recipient_user_id` | UUID | Recipient reference |
| `channel` | VARCHAR | `IN_APP`, `PUSH`, `EMAIL` |
| `status` | VARCHAR | `PENDING`, `PROCESSING`, `SENT`, `DELIVERED` when provider confirms, `RETRYING`, `FAILED`, `SKIPPED` |
| `attempt_count` | INTEGER | Non-negative |
| `next_attempt_at` | TIMESTAMPTZ nullable | Retry scheduling |
| `provider_message_id` | VARCHAR nullable | Provider correlation identifier |
| `last_error_code` | VARCHAR nullable | Sanitized error code |
| `last_error_summary` | TEXT nullable | No credentials or secret data |
| `created_at` | TIMESTAMPTZ | Created time |
| `last_attempt_at` | TIMESTAMPTZ nullable | Last send attempt |
| `sent_at` | TIMESTAMPTZ nullable | Accepted by provider/transport |

`SENT` means accepted by a transport/provider, not necessarily seen by a human. Use `DELIVERED` only if the provider supplies a meaningful delivery acknowledgement. For in-app, the row is delivered when persisted and available via the API. Do not use “read” as a channel delivery status; `read_at` belongs to the inbox record.

### 9.5 `notifications.processed_events`

Fields: `event_id` PK (or unique), `event_type`, `event_version`, `producer`, `processed_at`, `outcome`, `error_code`, `correlation_id`. This supports dedupe and diagnosis. The event processing write and creation of recipient notifications/delivery intents should happen in one PostgreSQL transaction where possible.

### 9.6 `notifications.push_devices`

Fields: `id`, `organization_id`, `user_id`, `platform` (`IOS`/`ANDROID`), `provider` (`EXPO`/`FCM`/`APNS` as implementation dictates), `device_token` encrypted or appropriately protected, `device_label` optional, `is_active`, `last_seen_at`, `created_at`, `updated_at`, `revoked_at`. Do not log raw push tokens. Tokens can rotate and a user may have multiple devices. Revoke invalid tokens on provider feedback and on logout where that matches the app's product behavior.

### 9.7 `notifications.notification_templates` (optional V1 table)

If templates are stored in the database: `id`, `event_type`, `channel`, `locale`, `subject_template`, `title_template`, `body_template`, `is_active`, `version`, `updated_at`. Use allowlisted placeholders, HTML escaping for email, and a safe text/limited-markdown policy for in-app. A simpler initial approach is version-controlled templates in service code; do not create a complicated template designer for V1.

### 9.8 Logical ER diagram

```mermaid
erDiagram
    NOTIFICATIONS ||--o{ NOTIFICATION_DELIVERIES : has
    USER_NOTIFICATION_PAUSES }o--|| CORE_USERS : references
    USER_NOTIFICATION_PREFERENCES }o--|| CORE_USERS : references
    PUSH_DEVICES }o--|| CORE_USERS : references
    NOTIFICATIONS }o--|| CORE_USERS : recipient
    NOTIFICATIONS {
      uuid id PK
      uuid recipient_user_id
      string category
      string event_type
      string priority
      string title
      text body
      string entity_type
      uuid entity_id
      uuid source_event_id
      timestamptz read_at
    }
    NOTIFICATION_DELIVERIES {
      uuid id PK
      uuid notification_id FK
      string channel
      string status
      int attempt_count
      timestamptz next_attempt_at
    }
    USER_NOTIFICATION_PREFERENCES {
      uuid id PK
      uuid user_id
      string category
      string event_type
      string channel
      boolean enabled
    }
    USER_NOTIFICATION_PAUSES {
      uuid id PK
      uuid user_id
      timestamptz paused_until
    }
    PUSH_DEVICES {
      uuid id PK
      uuid user_id
      string platform
      string provider
      string device_token
      boolean is_active
    }
    PROCESSED_EVENTS {
      uuid event_id PK
      string event_type
      string outcome
      timestamptz processed_at
    }
```

Note: `CORE_USERS` is an external logical entity in Core; do not create a duplicate user table or cross-service database foreign key that couples service migrations.

---

## 10. API specification outline

Base prefix: `/api/v1/notifications`. All routes require authentication except that transport health checks may be separately exposed behind operational controls. Every request is scoped to the current user's authorized organization/installation. Do not accept arbitrary recipient user IDs from ordinary users.

### 10.1 Notification Center

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/` | List notifications with cursor pagination; filters `filter=all|unread|mentions`, optional category, priority, since/until |
| `GET` | `/unread-count` | Return current user's unread count |
| `GET` | `/{notification_id}` | Read one notification if it belongs to the current user |
| `POST` | `/{notification_id}/read` | Mark a notification as read; idempotent |
| `POST` | `/{notification_id}/unread` | Mark as unread; idempotent |
| `POST` | `/read-all` | Mark all matching current-user notifications as read, optional category/filter |
| `DELETE` | `/{notification_id}` | Optional dismiss/archive behavior; only include if product team confirms deletion semantics |

Example `GET /api/v1/notifications?filter=unread&limit=30&cursor=...` response fields: `items[]` with `id`, `category`, `event_type`, `priority`, `title`, `body`, `occurred_at`, `created_at`, `read_at`, `is_mention`, `entity_type`, `entity_id`, `entity_code`; plus `next_cursor`. Do not construct untrusted deep-link URLs in the backend payload.

### 10.2 Preferences and pause

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/preferences` | Return effective settings with defaults and event-level overrides |
| `PUT` | `/preferences` | Update preference rows for current user; validate category/event/channel catalogue |
| `POST` | `/pause` | Pause until a validated timestamp/duration |
| `DELETE` | `/pause` | Resume normal notifications |
| `GET` | `/pause` | Return pause state and end time |

The API should return both the user's explicit overrides and the calculated effective preference so the UI can distinguish “on by default” from “explicitly enabled”.

### 10.3 Push devices

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/devices` | Register/update a device token for the signed-in user |
| `GET` | `/devices` | List the user's registered devices without exposing raw tokens |
| `DELETE` | `/devices/{device_id}` | Revoke a device registration |

Never expose raw provider credentials or other users' device tokens.

### 10.4 Administrative diagnostics

Admin-only endpoints may be added for channel configuration and delivery health, such as `GET /admin/deliveries`, `GET /admin/channels/health`, and safe retry of a failed delivery. These endpoints must use explicit administrative permissions and audit all manual retries. Do not expose complete raw event payloads to general users.

---

## 11. Web and mobile UX

### 11.1 Web Notification Center

- Bell icon in the global app shell.
- Unread badge/count.
- Tabs/filters: **All**, **Unread**, **Mentions**.
- Optional category/priority filters if the UI remains uncluttered.
- Each row shows category/type icon, title, concise body, relative time, unread indicator, priority where meaningful, and a link/open affordance.
- Mark one read/unread and Mark all as read.
- Clicking a row marks it read and navigates to the mapped record route; preserve current list state where useful.
- If the user lacks access to the underlying record now, show an access-denied/not-available page rather than leaking the target record.
- Empty, loading, offline, and error states are required.

### 11.2 Mobile

- Native push tap opens the app to the relevant entity route after authentication and access validation.
- If logged out, keep the target safely and redirect after login; do not expose record details in an unauthenticated deep-link page.
- App notification center uses the same backend data as web.
- Device registration handles token changes, permission denied, logout/revocation policy, and invalid tokens.
- Push payload should contain only a notification ID or minimal safe routing metadata. Fetch full content from the authenticated API.

### 11.3 Preference Settings UI

Settings page sections:

- Work Orders
- Work Requests
- PM
- CBM
- PdM
- Inspections
- Inventory
- Messages
- Approvals / Reports, when enabled

For each category, show In-App, Push, and Email switches. “More options” can expand event-level preferences where supported. Messages defaults to In-App on, Push on, Email off. Show pause-until information and Resume action. Show helpful connection status if push/email delivery is not configured on this installation; distinguish “preference enabled” from “channel operational”.

---

## 12. Backend code structure

Proposed `notification-service` structure, aligned with the Python/FastAPI stack:

```text
notification-service/
├── app/
│   ├── main.py
│   ├── api/
│   │   └── v1/
│   │       ├── router.py
│   │       └── endpoints/
│   │           ├── notifications.py
│   │           ├── preferences.py
│   │           ├── pause.py
│   │           ├── devices.py
│   │           └── admin_delivery.py
│   ├── core/
│   │   ├── config.py
│   │   ├── security.py
│   │   ├── logging.py
│   │   └── errors.py
│   ├── domain/
│   │   ├── event_catalog.py
│   │   ├── recipient_policies.py
│   │   ├── preference_policy.py
│   │   ├── deduplication.py
│   │   └── templates.py
│   ├── services/
│   │   ├── notification_service.py
│   │   ├── recipient_resolver.py
│   │   ├── preference_service.py
│   │   ├── delivery_service.py
│   │   ├── reminder_service.py
│   │   └── deep_link_policy.py
│   ├── adapters/
│   │   ├── rabbitmq/
│   │   │   ├── consumer.py
│   │   │   ├── publisher.py
│   │   │   └── schemas.py
│   │   ├── email/
│   │   │   └── smtp_adapter.py
│   │   ├── push/
│   │   │   └── push_adapter.py
│   │   └── core_api/
│   │       └── client.py
│   ├── models/
│   ├── repositories/
│   ├── schemas/
│   ├── workers/
│   └── migrations/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── contract/
├── alembic.ini
├── pyproject.toml
├── Dockerfile
└── README.md
```

Use SQLAlchemy 2.x, Psycopg 3, Alembic, FastAPI, Pydantic v2, structured logging, Pytest, HTTPX, and type-safe event schemas. Keep domain policy separate from provider adapters so Email/Push providers can be replaced without changing event handling.

---

## 13. Frontend code structure

### Web (`web-frontend`)

```text
src/
├── app/
│   └── providers/
├── components/
│   └── notifications/
│       ├── NotificationBell.tsx
│       ├── NotificationCenterPopover.tsx
│       ├── NotificationList.tsx
│       ├── NotificationItem.tsx
│       ├── NotificationFilters.tsx
│       └── UnreadBadge.tsx
├── features/
│   └── notification-settings/
│       ├── api.ts
│       ├── hooks.ts
│       ├── schemas.ts
│       ├── components/
│       └── pages/NotificationSettingsPage.tsx
├── lib/
│   ├── notification-routes.ts
│   └── notification-formatters.ts
└── routes/
```

- React + TypeScript + Vite, React Router, Tailwind CSS v3, shadcn/ui, Lucide React, TanStack Query, Axios, React Hook Form, Zod.
- Use TanStack Query for notification lists, unread count, and preferences. Keep server state out of Zustand unless there is a clear UI-only reason.
- V1 can refresh on navigation/focus and use bounded polling for unread count/inbox updates. Add SSE/WebSocket only if low-latency in-app updates are shown to be required.
- Centralize route mapping by entity type; do not trust a URL string supplied by an event.

### Mobile (`mobile-frontend`)

```text
src/
├── app/                         # Expo Router
├── features/
│   └── notifications/
│       ├── api.ts
│       ├── hooks.ts
│       ├── push-registration.ts
│       ├── deep-link-handler.ts
│       └── screens/
└── lib/
    └── notification-routes.ts
```

Use React Native + Expo, Expo Router, TanStack Query, Axios, Zustand for UI state, Expo Notifications / SecureStore as appropriate. Check the exact Expo notification provider setup against the supported deployed Expo SDK at implementation time.

---

## 14. Security, privacy, and reliability

- Authenticate all user APIs and authorize access to each notification by `recipient_user_id`.
- Enforce Core RBAC and resource/data-scope when resolving recipients and when the user opens a target record. Notification visibility must not grant record access.
- Prevent IDOR: a user cannot read, mark read, or delete another user's notification by guessing an ID.
- Validate event schemas and reject/record unsupported versions safely.
- Sanitize and length-limit title/body. Escape HTML in email templates. Never render raw event-provided HTML.
- Minimize sensitive information in push notification bodies because lock screens may be visible to others. Prefer “A critical alarm needs review” plus safe asset code and fetch details after authentication, according to customer policy.
- Store device tokens securely and never log them in plaintext. Keep SMTP credentials and push-provider secrets in deployment secrets, not the database in readable form or source control.
- Rate-limit user-configurable settings/device endpoints. Protect admin retry and channel configuration operations with explicit permission checks and audit logs.
- Retry transient provider/network failures with bounded exponential backoff and jitter. Stop retries for permanent errors and mark delivery failed.
- Track queue depth, oldest queued message, processing failures, retry counts, dead-letter count, channel readiness, and delivery latency.
- Keep notification data retention configurable; define deletion/archive policy and ensure deletion never alters domain source records.
- Backups include the `notifications` schema and delivery metadata. Verify restore in the standard on-prem backup test.

---

## 15. Configuration and operations

Suggested environment/configuration items (use secret management for secret values):

```dotenv
NOTIFICATION_DATABASE_URL=
RABBITMQ_URL=
RABBITMQ_NOTIFICATION_EXCHANGE=domain.events
RABBITMQ_NOTIFICATION_QUEUE=notifications.domain-events
NOTIFICATION_DEFAULT_LOCALE=en
NOTIFICATION_ORG_TIMEZONE=Asia/Kolkata
NOTIFICATION_POLL_INTERVAL_SECONDS=45
NOTIFICATION_RETRY_MAX_ATTEMPTS=8
NOTIFICATION_RETRY_BASE_SECONDS=5
NOTIFICATION_DEAD_LETTER_QUEUE=notifications.dead-letter
SMTP_HOST=
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
SMTP_FROM_ADDRESS=
PUSH_PROVIDER=expo
PUSH_PROVIDER_CREDENTIALS_REF=
```

The values are illustrative. Actual configuration should follow the repository's settings naming and secret-management approach. Do not commit a populated `.env` file.

Operational requirements:

- A health endpoint reports service health and dependency readiness separately.
- Channel health must differentiate `READY`, `NOT_CONFIGURED`, `DEGRADED`, and `FAILED`.
- Admin diagnostics show aggregate counts and sanitized errors, not secret values or raw tokens.
- A dead-letter replay tool must require an operator permission, display event metadata first, and be idempotent.
- Timezone for due/upcoming/overdue reminders must be explicit per organization/site according to the agreed timezone model; avoid using server-local time implicitly.

---

## 16. Testing strategy

### Unit tests

- Event schema and version validation.
- Recipient resolution by direct user, team, mention, requester, supervisor scope, and approval policy.
- Preference precedence and pause behavior.
- Category defaults, especially Messages Email = off.
- Critical/mandatory event policy behavior once confirmed.
- Deduplication across multiple recipient rules and repeated RabbitMQ delivery.
- Safe template rendering, escaping, length limits, and missing optional fields.
- Reminder windows and no-duplicate behavior.

### Integration tests

- Consume RabbitMQ event → persist inbox notification → create channel delivery intents in one reliable processing path.
- Same `event_id` delivered twice does not create duplicate user notifications.
- Failed SMTP/push provider retries and then dead-letters according to configuration.
- Invalid push token deactivates the device where provider response warrants it.
- Preferences and pause suppress or allow channels correctly.
- User cannot access or modify another user's notification.
- Unauthorized user cannot access an underlying entity through a notification deep link.
- Notification is created only after the producer's domain transaction committed (outbox contract test).

### UI tests

- Bell unread count and filters (All, Unread, Mentions).
- Click item routes to the correct mapped entity.
- Read, unread, and mark-all operations update the UI and server state.
- Preferences persist and effective defaults are displayed correctly.
- Mobile push tap opens the correct authenticated route.
- Offline, empty, loading, invalid-channel, and provider-unavailable states.

### Contract tests

Each producer owns its event contract and publishes versioned schemas. CI validates sample events against Notification Service consumers. Breaking contract changes require explicit version handling.

---

## 17. Acceptance criteria

Notifications V1 is acceptable when:

1. Each supported producer can emit a versioned event after a successful domain state change.
2. Notification Service consumes events through RabbitMQ, validates them, records processing outcomes, and handles duplicate deliveries idempotently.
3. In-App notifications are persisted and visible only to the intended recipient.
4. All, Unread, and Mentions filters work with pagination and correct unread count.
5. Mark-read, mark-unread, and mark-all-as-read operations are secure and idempotent.
6. Clicking a notification navigates to the correct supported record route and does not bypass resource permissions.
7. Work Order/Request, PM, CBM, PdM, Inspection, Inventory, Collaboration, and enabled approval/report events have documented recipient policies and templates.
8. Category-level defaults and event-level overrides are applied consistently; Messages Email defaults off.
9. User pause works with the agreed mandatory-alert rules and does not delete source events.
10. Push and email failures are tracked and retried without creating duplicate in-app items.
11. Disabled/unconfigured providers are clearly visible to administrators; the system does not claim delivery success without provider acceptance.
12. Critical event policy, timezone rules, retention, and channel configuration are documented before production rollout.
13. No service writes directly to another service's database schema.
14. Automated tests cover event processing, recipient resolution, preferences, deduplication, authorization, and delivery retries.

---

## 18. Recommended implementation sequence

1. **Catalogue and contract:** agree event names/versioning, event envelope, categories, recipient policies, and default templates for Core Work Orders and Work Requests.
2. **Persistence:** implement notification center, preferences, pause state, device registrations, processed-event table, delivery table, indexes, and Alembic migrations.
3. **In-App path:** RabbitMQ consumer → dedupe → recipient resolution → persist notifications → inbox APIs → web bell and filters.
4. **Preferences:** category defaults, event overrides, pause controls, and audit trail.
5. **Email channel:** SMTP configuration, rendering, retry, failure diagnostics.
6. **Push channel:** token lifecycle, Expo/provider setup, push payload/deep-link handling, invalid-token cleanup.
7. **Time-based reminders:** due/upcoming/overdue events with explicit timezone and reminder dedupe policy.
8. **PM, CBM, PdM, Inspections, Inventory, Collaboration:** add event contracts in the owning modules and recipient/template policy in Notification Service.
9. **Operations and hardening:** dashboards/metrics, dead-letter handling, restore tests, contract tests, security tests, performance checks.

Start with Core Work Orders and Work Requests so the notification pipeline is exercised before adding time-sensitive CBM alerts.

---

## 19. Decisions to confirm before production migrations

1. **Critical notifications:** Which event classes are mandatory, which channels are mandatory, and can users pause or disable those channels? Recommendation: configure mandatory policy by severity/event class rather than hard-code it globally.
2. **Timezone authority:** Is timezone stored at organization level, site/location level, or both? Which takes precedence for reminder evaluation?
3. **PM/WO deduplication:** Should PM-originated WO due/assignment/overdue notifications use only generic Work Order events with a `source=PM` label? Recommendation: yes unless the PM audience or content is materially different.
4. **In-App pause:** The recommended default is to continue persisting in-app notifications while pausing external delivery. Confirm whether the pause UX needs to suppress any In-App categories too.
5. **Retention:** Choose retention period for in-app notifications and delivery logs, including whether read notifications can be archived automatically.
6. **Push infrastructure:** Confirm whether production on-prem installations may call Expo/FCM/APNs, and how each customer's credentials and egress restrictions are handled.
7. **Email infrastructure:** Confirm SMTP configuration ownership, TLS requirements, and whether every installation must provide SMTP or can disable Email.
8. **Report delivery / procurement:** These events are listed for coverage but depend on the corresponding module being implemented; confirm whether they should be omitted from V1 release acceptance if those modules are not yet shipped.
9. **Real-time web updates:** V1 recommendation is REST + bounded polling/focus refresh; add SSE/WebSocket only if required by operational usage.
10. **Team messages:** Decide whether every team message notifies all team members or only mentions/subscribers/active participants. Recommendation: not every member by default to avoid alert fatigue.

---

## 20. Final V1 baseline

- One central `notification-service` for all supported modules.
- Eight product domains: Work Orders, Work Requests, PM, CBM, PdM, Inspections, Inventory, Collaboration, plus common approval/report events where enabled.
- In-App + Push + Email; WhatsApp deferred.
- Central Notification Center with All / Unread / Mentions, unread count, read state, and typed deep links.
- Per-user category preferences plus event-level overrides and pause/snooze.
- RabbitMQ event-driven architecture, transactional outbox at producers, idempotent consumers, delivery retries, and dead-letter handling.
- PostgreSQL `notifications` schema owned by the Notification Service.
- Domain modules—not end users—generate system notifications through committed events.

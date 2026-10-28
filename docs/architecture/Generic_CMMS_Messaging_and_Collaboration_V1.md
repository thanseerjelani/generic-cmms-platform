# Generic CMMS — Messaging & Collaboration V1 Design Specification

**Status:** Design baseline — implementation deferred  
**Version:** 1.0  
**Scope:** Direct messaging, team chat, group chat, contextual comments, message-to-Work-Order conversion, and Work-Order-to-team-chat integration.

---

## 1. Purpose

Define a maintenance-focused collaboration capability for the Generic CMMS. The goal is to make operational communication traceable and available near the maintenance work, without attempting to reproduce a full Slack/Microsoft Teams product in V1.

This document defines the proposed product scope, information architecture, workflows, logical data model, APIs, real-time delivery, integration points, UI structure, permissions, testing, and decisions to confirm before implementation.

## 2. Architecture Decisions

1. **Messaging and contextual comments are separate concepts.** Messages belong to conversations; comments belong to a specific business record.
2. **Keep the existing service topology for V1.** Implement the Collaboration domain as a modular domain inside `main-backend` rather than introducing a new `collaboration-service` immediately.
3. **Use WebSockets for live conversation updates.** Persist messages first, then broadcast. RabbitMQ is for durable asynchronous domain events and downstream notifications, not a replacement for the live WebSocket channel.
4. **Keep notifications centralized.** The existing `notification-service` resolves recipients, preferences, channels and delivery. Collaboration emits domain events; it does not build a second email/push notification engine.
5. **Use shared identity and team membership.** Users, roles, teams and team memberships remain owned by Core. Collaboration reads their authoritative records; it does not duplicate them.
6. **Use existing PostgreSQL-backed file storage.** Attachments reference the shared file metadata/content mechanism; do not add an object-storage product just for messaging.
7. **Comments are embedded in record detail pages.** There is no separate Comments sidebar module.
8. **Use the Core Work Order engine.** Creating a Work Order from a message invokes the existing Work Order creation flow and records the relationship to the originating message.
9. **Team assignment is traceable in team chat.** When a Work Order is assigned to a team, create an idempotent system message in that team's conversation containing a secure link/preview of the Work Order.
10. **Start with operationally useful features.** Organization-wide All Team chat and advanced chat administration are not in V1.

## 3. Scope

### 3.1 V1 included

- Direct one-to-one conversations.
- One canonical conversation for each maintenance team.
- User-created group conversations with selected members.
- Text messages.
- File and photo attachments.
- @Mentions.
- Reply/thread on a specific message.
- Thread replies can be edited and reacted to under the same rules as other messages.
- Message edit and soft-delete for the author, subject to an audit policy.
- Reactions.
- Search across conversations and message text, restricted to content the user is allowed to access.
- Conversation-level mute, pin, hide, mark unread, and notification preference controls, with the initial UI kept lightweight.
- Team-conversation creation/provisioning when a team is created, or safe lazy provisioning if a team chat is first opened.
- Contextual comments on Work Orders, Work Requests and Assets in V1; extendable to Inspection and Purchase Request once those modules' record APIs are defined.
- Create a Work Order from a message, preserving message ↔ Work Order linkage.
- Work Order preview/link in a conversation.
- Automatic system message in a team's chat when a Work Order is assigned to that team.
- Notification Service integration for new direct messages, team/group messages, mentions, thread replies, and record-comment events.
- Web real-time updates and a mobile-friendly conversation experience.

### 3.2 Deferred

- Organization-wide “All Team” conversation.
- Advanced conversation name/icon administration beyond basic group name/avatar.
- Shareable/permalink links outside the authenticated application.
- Complex per-thread follow/unfollow controls. V1 can notify users when mentioned or directly replied to; broader thread-follow preferences can follow later.
- Message forwarding across conversations.
- Voice/video calls and presence indicators.
- Read receipts and typing indicators unless they prove essential during usability testing.
- Message retention policies configurable by each customer, legal hold, export/eDiscovery, and advanced moderation tools.
- Rich formatting, GIF/sticker catalogue, and full-text search across attachment contents.
- WhatsApp notifications.

## 4. Product Concepts

### 4.1 Message vs Comment

| Concept | Purpose | Parent | Typical example |
|---|---|---|---|
| Message | General operational conversation | Conversation | “Can someone check the vibration on CNC-04?” |
| Thread reply | Focused reply to an existing message | Parent message | Reply clarifying a handover item |
| Contextual comment | Discussion tied to a specific record | Work Order, Work Request, Asset, and later other records | “Bearing has excessive wear” on WO-1023 |
| System message | Automated operational event shown in a conversation | Conversation and domain event | “WO-1023 assigned to Mechanical Team” |

A comment must not silently become a message, and a message must not be copied into a record comment unless the user explicitly creates a comment or converts the message to a Work Order with a source link.

### 4.2 Conversation Types

- `DIRECT`: exactly two active members; one canonical direct conversation per user pair.
- `TEAM`: system-associated with one Core team; one canonical conversation per team.
- `GROUP`: created by users with a selected initial member set; membership can change according to permissions/policy.

V1 does not provide a separate organization-wide conversation type.

### 4.3 Message Types

- `TEXT`
- `SYSTEM`
- `WORK_ORDER_LINK` (or an equivalent typed message payload)

Attachments, mentions, reactions and thread relationships are represented as related records rather than requiring one table per message kind.

## 5. Roles and Permissions

Use the existing RBAC permission catalogue, not hard-coded role-name checks. Team membership is not a grant of elevated permissions.

Suggested permission codes:

- `collaboration.conversations.read`
- `collaboration.conversations.create_direct`
- `collaboration.conversations.create_group`
- `collaboration.conversations.manage_members`
- `collaboration.conversations.update_settings`
- `collaboration.messages.create`
- `collaboration.messages.edit_own`
- `collaboration.messages.delete_own`
- `collaboration.messages.react`
- `collaboration.messages.search`
- `collaboration.attachments.upload`
- `collaboration.comments.read`
- `collaboration.comments.create`
- `collaboration.comments.edit_own`
- `collaboration.comments.delete_own`
- `collaboration.work_orders.create_from_message`

Backend authorization must additionally check conversation membership, team scope, record access and record lifecycle rules. A user must not gain access to a Work Order merely because a message link exists. Removing a user from a team conversation must follow the team's membership policy and must not grant access to historical records they otherwise cannot access.

## 6. Primary Workflows

### 6.1 Direct message

```mermaid
sequenceDiagram
    actor A as Sender
    participant API as main-backend
    participant DB as PostgreSQL
    participant WS as WebSocket Manager
    participant NS as notification-service
    actor B as Recipient

    A->>API: Send message
    API->>API: Authenticate + authorize membership
    API->>DB: Persist message, mentions, attachments, outbox event
    DB-->>API: Commit
    API->>WS: Broadcast new-message event
    WS-->>B: Live conversation update
    API-->>A: Message acknowledgement
    API-->>NS: Outbox publishes collaboration.message.created
    NS->>NS: Apply recipient preferences and channel policy
```

The acknowledgement should be returned only after the message is committed. If live broadcast fails, the saved message remains available on reload and the client reconnect flow fetches missed messages.

### 6.2 Team chat provisioning

```mermaid
flowchart TD
    A[Core team created] --> B[Provision canonical TEAM conversation]
    B --> C[Link conversation to team ID]
    C --> D[Sync allowed team members]
    D --> E[Team appears in Messages]
    F[User opens team chat] --> G{Conversation exists?}
    G -- Yes --> E
    G -- No --> B
```

Provisioning must be idempotent. Team membership changes update the conversation membership according to the chosen history-access policy; do not create a new conversation each time membership changes.

### 6.3 Work Order assigned to a team

```mermaid
sequenceDiagram
    participant Core as Core Work Order module
    participant DB as PostgreSQL + outbox
    participant Collab as Collaboration domain
    participant Chat as Team conversation
    participant NS as notification-service

    Core->>DB: Commit team assignment + domain event
    DB-->>Core: Commit successful
    DB-->>Collab: Publish work_order.team_assigned
    Collab->>Chat: Create idempotent system/link message
    Collab-->>DB: Store source event ID and message
    DB-->>NS: Publish event for push/email/in-app policy
```

The team chat system message and the Notification Service notification are separate surfaces: one is a durable conversation entry; the other is a delivery to eligible recipients. Event retries must not create duplicate system messages.

### 6.4 Create Work Order from message

```mermaid
flowchart TD
    A[User opens message actions] --> B[Select Create Work Order]
    B --> C[Open Core Work Order form with prefilled values]
    C --> D[Validate asset, title, description and permissions]
    D --> E{Valid?}
    E -- No --> F[Show validation errors]
    E -- Yes --> G[Create WO through Core API]
    G --> H[Create message-to-WO link]
    H --> I[Show WO preview in conversation]
    I --> J[Open Work Order]
```

Prefill title/description from the message only as a suggestion. The user must confirm required fields such as asset, work type and priority. Attachments may be offered for linking/copying to the Work Order according to file ownership rules; avoid duplicating large file content unnecessarily.

### 6.5 Contextual comment

```mermaid
sequenceDiagram
    actor U as User
    participant UI as Record detail page
    participant API as main-backend
    participant DB as PostgreSQL
    participant NS as notification-service

    U->>UI: Write comment on record
    UI->>API: POST comment with record type and ID
    API->>API: Authorize access to target record
    API->>DB: Persist comment + outbox event
    DB-->>API: Commit
    API-->>UI: Return comment
    API-->>NS: Publish record-comment event
    NS->>NS: Notify eligible record participants by preference
```

## 7. Logical Data Model

Use UUID primary keys unless the existing repository has standardized on another key type. Add organization ownership where required by current Core conventions; installation is single-customer, and this is not SaaS tenant isolation.

### 7.1 `core.conversations`

| Field | Notes |
|---|---|
| `id` | UUID primary key |
| `organization_id` | FK to Core organization |
| `conversation_type` | `DIRECT`, `TEAM`, `GROUP` |
| `display_name` | Required for named groups; computed/derived for direct chats if desired |
| `avatar_file_id` | Optional FK to shared file metadata |
| `team_id` | Nullable; required for `TEAM`; unique non-null association |
| `created_by_user_id` | Creator; system-created team conversations may use a system actor convention |
| `created_at`, `updated_at` | UTC timestamps |
| `archived_at` | Optional lifecycle field; do not hard-delete conversation history casually |

Constraints: `TEAM` must reference exactly one team; non-team conversations must not reference a team. Enforce one canonical team conversation per team. Direct conversation uniqueness should use a normalized user-pair representation or a dedicated `direct_conversation_pairs` table so concurrent creation cannot create duplicates.

### 7.2 `core.conversation_members`

| Field | Notes |
|---|---|
| `id` | UUID primary key |
| `conversation_id` | FK to conversations |
| `user_id` | FK to Core users |
| `membership_role` | `MEMBER` or `GROUP_ADMIN` where needed; not a global RBAC role |
| `joined_at`, `left_at` | Membership history |
| `last_read_message_id` | Cursor for unread calculation; nullable |
| `last_read_at` | Timestamp cursor fallback |
| `is_muted` | Per-user conversation mute |
| `is_pinned` | Per-user pin |
| `is_hidden` | Per-user hide from list; does not delete history |
| `marked_unread_at` | Optional user-specific unread marker |
| `notification_mode` | `DEFAULT`, `ALL`, `MENTIONS_ONLY`, `MUTED` where configuration permits |

Unique active membership: one active membership per `(conversation_id, user_id)`. Whether former members can read history is a policy decision and must be explicit.

### 7.3 `core.messages`

| Field | Notes |
|---|---|
| `id` | UUID primary key |
| `conversation_id` | FK to conversations |
| `sender_user_id` | Nullable only for a carefully controlled system actor pattern; otherwise use `message_type=SYSTEM` plus a service actor |
| `message_type` | `TEXT`, `SYSTEM`, `WORK_ORDER_LINK` |
| `body` | Text; optional for typed system/link messages |
| `thread_parent_message_id` | Nullable self-FK for a reply; null means conversation root |
| `client_message_id` | Client-generated idempotency key for retries |
| `source_event_id` | Nullable unique event reference for generated/system messages |
| `created_at`, `updated_at` | UTC timestamps |
| `edited_at` | Nullable |
| `deleted_at` | Nullable soft-delete timestamp |
| `delete_reason` | Optional internal audit reason; never expose unless authorized |

Recommended indexes: `(conversation_id, created_at DESC, id)`, `(thread_parent_message_id, created_at)`, unique `(sender_user_id, client_message_id)` when sender is non-null, and unique non-null `source_event_id` for idempotent automation.

### 7.4 Message-related tables

- `core.message_attachments`: message ID, shared `file_id`, display name/content type/size snapshot, uploaded-by user, created timestamp. Validate allowed content types, size and access. Use PostgreSQL-backed shared file storage.
- `core.message_mentions`: message ID, mentioned user ID, token offsets or normalized mention metadata, created timestamp. Mentioned users must be eligible conversation members or otherwise explicitly authorized.
- `core.message_reactions`: message ID, user ID, reaction code, created timestamp. Unique `(message_id, user_id, reaction_code)`.
- `core.message_work_order_links`: message ID, work order ID, link type (`CREATED_FROM_MESSAGE`, `REFERENCED`), created-by user, created timestamp. Keep a durable source link even after message edits/deletion.
- Optional `core.message_edit_history`: previous body, editor, edit timestamp. Decide whether full edit history is required before migration.

### 7.5 `core.record_comments`

| Field | Notes |
|---|---|
| `id` | UUID primary key |
| `organization_id` | FK to organization |
| `record_type` | V1 allow-list: `WORK_ORDER`, `WORK_REQUEST`, `ASSET`; extensible for `INSPECTION`, `PURCHASE_REQUEST` |
| `record_id` | UUID of the target record; polymorphic reference validated by Core domain logic |
| `author_user_id` | FK to users |
| `body` | Required comment text, unless attachment-only comments are explicitly supported |
| `thread_parent_comment_id` | Optional, if comment threads are enabled; V1 can start flat |
| `created_at`, `updated_at`, `edited_at`, `deleted_at` | UTC timestamps |

Because `record_id` is polymorphic, a standard database FK cannot validate every target. The API must validate `record_type` and target existence/access, and a registry/interface should make new record types explicit. For strong integrity at scale, consider per-entity link tables later. Comments must be returned only after authorizing access to the target record.

### 7.6 Shared outbox/event model

Reuse the Core transactional outbox pattern. Do not create a separate non-transactional event publisher for messages/comments. Suggested event names:

- `collaboration.message.created`
- `collaboration.message.edited`
- `collaboration.message.deleted`
- `collaboration.message.mentioned`
- `collaboration.message.reaction_changed`
- `collaboration.conversation.member_added`
- `collaboration.conversation.member_removed`
- `collaboration.comment.created`
- `collaboration.comment.edited`
- `collaboration.comment.deleted`
- `collaboration.work_order.created_from_message`
- `work_order.team_assigned` (published by Core Work Order domain)

Every event should include `event_id`, `occurred_at`, `organization_id`, actor/service identity, target identifiers, correlation/trace ID, schema version, and only the minimum content required by consumers. Avoid broadcasting message bodies to unrelated services unless needed.

## 8. API Design (Proposed)

Prefix: `/api/v1`. All endpoints authenticate through the existing identity layer and enforce RBAC plus resource-level checks.

### 8.1 Conversations

- `GET /conversations?type=&cursor=` — list only conversations visible to caller; paginate.
- `POST /conversations/direct` — get-or-create canonical direct conversation with a target user.
- `POST /conversations/groups` — create group conversation and initial members.
- `GET /conversations/{conversation_id}` — details and visible membership.
- `PATCH /conversations/{conversation_id}` — update name/avatar if caller has permission.
- `POST /conversations/{conversation_id}/members` — add member where allowed.
- `DELETE /conversations/{conversation_id}/members/{user_id}` — leave/remove member according to policy.
- `PATCH /conversations/{conversation_id}/preferences` — per-user mute/pin/hide/notification mode.
- `POST /conversations/{conversation_id}/read-cursor` — mark read to a message or timestamp.
- `POST /conversations/{conversation_id}/mark-unread` — set user-specific unread marker.

### 8.2 Messages

- `GET /conversations/{conversation_id}/messages?before=&limit=` — chronological cursor pagination.
- `POST /conversations/{conversation_id}/messages` — create text/system/link message via appropriate authorized flow; client sends idempotency key.
- `PATCH /messages/{message_id}` — edit own message within allowed edit policy.
- `DELETE /messages/{message_id}` — soft-delete own message within allowed policy.
- `POST /messages/{message_id}/reactions` — add reaction.
- `DELETE /messages/{message_id}/reactions/{reaction_code}` — remove caller's reaction.
- `GET /messages/{message_id}/replies?cursor=` — thread replies.
- `POST /messages/{message_id}/replies` — reply to message.
- `GET /messages/search?q=&conversation_id=&cursor=` — searchable messages restricted to caller-visible conversations.
- `POST /messages/{message_id}/create-work-order` — create a WO via Core flow and link it to the originating message.

### 8.3 Attachments and comments

- `POST /conversations/{conversation_id}/attachments` or a shared upload-init endpoint — upload file through existing file storage controls.
- `GET /files/{file_id}` — download only after record/message access validation; exact shared file API may already exist.
- `GET /records/{record_type}/{record_id}/comments?cursor=` — list contextual comments after target-record authorization.
- `POST /records/{record_type}/{record_id}/comments` — create comment.
- `PATCH /comments/{comment_id}` — edit own comment.
- `DELETE /comments/{comment_id}` — soft-delete own comment.

Use consistent error formats for permission failures, invalid members, missing records, unsupported record types, attachment limits, stale edits, duplicate client IDs, and invalid lifecycle transitions.

## 9. Real-Time Delivery

### 9.1 WebSocket

Proposed endpoint: `/ws/collaboration` (or the existing approved WebSocket route). Authenticate with the current session/token approach; avoid putting long-lived bearer tokens in query strings. Subscribe the connection only to conversation IDs the user is authorized to read.

Example server events:

- `message.created`
- `message.updated`
- `message.deleted`
- `message.reaction_changed`
- `conversation.updated`
- `conversation.member_added`
- `conversation.member_removed`
- `read_cursor.updated`

The backend is authoritative. Clients can submit messages through HTTPS APIs first; WebSocket may later support client actions if a strong need emerges. Reconnect should fetch messages after the last known cursor, not assume all WebSocket frames were received.

### 9.2 Multi-process deployments

A process-local WebSocket connection map is acceptable for a single API instance only. If the API is run with multiple workers/replicas, implement a shared fan-out mechanism (e.g. Redis Pub/Sub or another supported broker/channel) or a dedicated WebSocket gateway. Do not quietly depend on in-memory broadcasting across processes. This is a deployment decision to validate with the on-premises target environment; Redis remains optional until required by scaling topology.

## 10. Work Order Integration Details

### 10.1 Work Order created from a message

- Keep the original message in its conversation.
- Store the relationship in `message_work_order_links` and the Work Order source/relationship model where appropriate.
- Use `source = MESSAGE` only if supported by the canonical Work Order source catalogue; otherwise use a typed relationship field while preserving the actual Work Order source rules.
- Populate suggested description from the message body; don't silently infer asset, priority, work type or safety details.
- Enforce existing Work Order create permissions, required fields, workflow selection, validations and audit trail.
- Display a compact WO preview card in the conversation (WO number, title, asset, status, priority, and click-through action, subject to current access).
- If a user loses permission to the WO, the message link should show an access-denied or unavailable state rather than leaking record details.

### 10.2 Work Order assigned to a team

- Core publishes `work_order.team_assigned` only after the transaction commits, through its transactional outbox.
- Collaboration resolves the canonical team conversation and creates one system message per meaningful assignment change.
- Include WO number, short title, asset label if accessible, priority, and an in-app link.
- If assignment is updated repeatedly, each real transition may create a new entry; event retries must not duplicate the same entry.
- Assigning a WO to an individual without a team does not generate a team-chat system message. It can still trigger normal Notification Service alerts.
- Do not automatically add arbitrary people to team chat just because a WO was assigned.

## 11. Contextual Comments Design

### 11.1 Initial locations

- Work Order detail: Comments tab/section, visible alongside activity timeline as the UI design dictates.
- Work Request detail/review: Request discussion, retaining requester/supervisor context.
- Asset detail: Operational observations and record-specific discussion.
- Future: Inspection and Purchase Request when those modules publish stable record-access interfaces.

### 11.2 Behavior

- Comment creation, edit and delete are audited.
- Comment notifications are sent to eligible participants via the Notification Service, respecting preferences and access rights.
- V1 comment threads can remain flat; if replies are needed, enable a parent-comment relationship without making comments equivalent to chat threads.
- Do not permit cross-record comments by supplying arbitrary `record_type`/`record_id`; validate both server-side.
- Use mention parsing and notifications consistently with messaging, but do not expose comments to non-members of the target record's authorized audience.

## 12. Notification Service Integration

The existing `notification-service` remains the single delivery engine for in-app, push and email. Collaboration publishes events; it does not send emails or mobile pushes itself.

| Event | Candidate recipient resolution | Default notification consideration |
|---|---|---|
| New direct message | Other active participant(s) | In-app + push; email off by default or preference-controlled |
| New team message | Team conversation members, excluding sender | In-app; push according to per-conversation and category preference |
| New group message | Other active group members, excluding sender | In-app; push according to preference |
| @Mention | Mentioned user(s) with conversation access | High relevance; in-app + push subject to mute/critical policy |
| Reply to a message | Original author and explicitly mentioned users | In-app + push subject to preference |
| New comment on WO/WR/Asset | Users subscribed to/participating in that record, defined by product rules | In-app; push/email by preferences |
| WO assigned to team | Team members and usual WO assignment recipients | Notification Service handles standard WO assignment alert; Collaboration adds a system message to team chat |

Prevent a duplicate notification storm when a team message and explicit @mention happen together. Define a deduplication key and event bundling policy in the Notification Service. Follow the Notification V1 specification for preferences and channel delivery.

## 13. Frontend Information Architecture

### 13.1 Sidebar

```text
WORK MANAGEMENT
  Work Requests
  Work Orders
  Schedule / Calendar

COLLABORATION
  Messages
```

Comments are embedded in record detail pages and are not a standalone sidebar route.

### 13.2 Messages page

Desktop layout:

```text
┌────────────────────┬────────────────────────────────────┬──────────────────┐
│ Conversations      │ Conversation header                │ Details (optional)│
│ Search              │ Team / group / direct participants │ Members / files   │
│ Pinned              ├────────────────────────────────────┤                  │
│ Direct              │ Message timeline                   │                  │
│ Teams               │ Reply/thread context               │                  │
│ Groups              ├────────────────────────────────────┤                  │
│                     │ Attachment + text composer         │                  │
└────────────────────┴────────────────────────────────────┴──────────────────┘
```

At smaller widths, show one primary pane at a time with navigation back to the conversation list. Do not force the desktop three-column layout onto mobile.

### 13.3 Conversation list item

- Name/avatar and type icon.
- Last message snippet and time.
- Unread state/count.
- Mute/pin indicators.
- For a team, show team name and optional team code.

### 13.4 Message item

- Sender, timestamp, body, attachment previews.
- @mention styling.
- Reply/thread count.
- Reaction picker and existing reactions.
- Context menu: reply, react, edit own, delete own, copy text, create Work Order where authorized.
- Work Order preview card for typed link/system messages.
- Clear edited/deleted/system-message treatments.

### 13.5 Record comments UI

- Display comments in a dedicated section/tab on the record detail page.
- Show author, timestamp, edited indicator, text and attachments.
- Composer with comment text, attachment and mention support as appropriate.
- Keep record activity timeline distinct from comment list but allow chronological integration only if ordering/source is unambiguous.

## 14. Proposed Frontend Structure

```text
web-frontend/src/
├── features/
│   ├── collaboration/
│   │   ├── api/
│   │   │   ├── conversations.api.ts
│   │   │   ├── messages.api.ts
│   │   │   ├── attachments.api.ts
│   │   │   └── comments.api.ts
│   │   ├── components/
│   │   │   ├── ConversationList.tsx
│   │   │   ├── ConversationListItem.tsx
│   │   │   ├── ConversationHeader.tsx
│   │   │   ├── MessageTimeline.tsx
│   │   │   ├── MessageItem.tsx
│   │   │   ├── MessageComposer.tsx
│   │   │   ├── MentionPicker.tsx
│   │   │   ├── ReactionBar.tsx
│   │   │   ├── ThreadPanel.tsx
│   │   │   ├── AttachmentPreview.tsx
│   │   │   ├── WorkOrderMessageCard.tsx
│   │   │   └── CreateWorkOrderFromMessageDialog.tsx
│   │   ├── hooks/
│   │   │   ├── useConversations.ts
│   │   │   ├── useMessages.ts
│   │   │   ├── useCollaborationSocket.ts
│   │   │   └── useConversationPreferences.ts
│   │   ├── pages/
│   │   │   └── MessagesPage.tsx
│   │   ├── state/
│   │   │   └── collaboration-ui.store.ts
│   │   ├── schemas/
│   │   │   └── collaboration.schemas.ts
│   │   └── types/
│   │       └── collaboration.types.ts
│   └── comments/
│       ├── components/RecordComments.tsx
│       ├── hooks/useRecordComments.ts
│       └── api/comments.api.ts
├── shared/
│   └── realtime/
│       └── websocket-client.ts
└── ...
```

Use TanStack Query for server state and cache invalidation; Zustand only for transient UI state such as selected conversation, open thread, or composer draft where appropriate. Do not make Zustand the source of truth for persisted messages. The exact feature directory can follow the repository's established conventions.

## 15. Proposed Backend Structure

```text
main-backend/
└── app/
    ├── modules/
    │   ├── collaboration/
    │   │   ├── domain/
    │   │   │   ├── entities.py
    │   │   │   ├── enums.py
    │   │   │   └── policies.py
    │   │   ├── application/
    │   │   │   ├── conversation_service.py
    │   │   │   ├── message_service.py
    │   │   │   ├── comment_service.py
    │   │   │   ├── mention_service.py
    │   │   │   └── work_order_link_service.py
    │   │   ├── infrastructure/
    │   │   │   ├── models.py
    │   │   │   ├── repositories.py
    │   │   │   ├── event_handlers.py
    │   │   │   └── websocket_manager.py
    │   │   ├── api/
    │   │   │   ├── conversations.py
    │   │   │   ├── messages.py
    │   │   │   ├── comments.py
    │   │   │   └── websocket.py
    │   │   ├── schemas.py
    │   │   └── tests/
    │   └── ...
    ├── shared/
    │   ├── events/
    │   ├── files/
    │   └── authorization/
    └── ...
```

Implementation should preserve domain boundaries even if Collaboration is in `main-backend`. It may call the Core Work Order application service through an internal interface/use case; it should not directly manipulate Work Order database tables from the Collaboration repository.

## 16. Mobile Frontend Structure

```text
mobile-frontend/
└── src/
    └── features/
        ├── collaboration/
        │   ├── api/
        │   ├── components/
        │   ├── hooks/
        │   ├── screens/
        │   │   ├── ConversationListScreen.tsx
        │   │   ├── ConversationScreen.tsx
        │   │   └── ThreadScreen.tsx
        │   ├── state/
        │   └── types/
        └── comments/
```

Use Expo Router, TanStack Query, React Hook Form and Zod according to the existing mobile stack. Use platform-secure token storage and the shared file/upload APIs. V1 should not promise fully offline chat delivery unless a separate offline conflict and queue specification is accepted; queued drafts may be considered separately.

## 17. Security, Privacy and Reliability

- Enforce conversation membership on message list, message detail, attachments, search, reactions and WebSocket subscriptions.
- Enforce target-record permission before reading/commenting on any record.
- Never trust a client-supplied sender ID; derive actor from authenticated identity.
- Sanitize text and render as text, not unsafe HTML. Validate URLs and attachment content types; define size limits and malware-scanning posture for on-premises deployments.
- Rate-limit message creation, mentions, group creation and uploads to reduce abuse and accidental floods.
- Use soft deletion where audit/traceability is needed; define what deleted content looks like to other members.
- Add idempotency for client retries and event-driven system messages.
- Paginate conversation lists, messages, replies and search. Avoid loading all history on open.
- Keep timestamps in UTC; format in the user's configured timezone.
- Log administrative/security actions, but avoid logging private message bodies or attachment content by default.
- Define access and retention behavior for departing users, deactivated accounts, team removals and archived teams before release.
- Do not expose private message contents to unrelated supervisors/admins by default. Any exceptional administrative access must be explicit, authorized and audited.

## 18. Testing Strategy

### Backend

- Direct conversation get-or-create concurrency and canonical uniqueness.
- Team chat creation idempotency and membership synchronization.
- Message create/edit/delete, replies, reactions, mentions and attachment authorization.
- Cross-conversation access denial and search isolation.
- Record-comment target validation and record-level authorization.
- Create Work Order from message through the canonical Core use case.
- Team assignment event produces one system message despite retries.
- Notification event publication is transactional/outbox-backed.
- WebSocket authentication, subscription authorization, reconnect/cursor recovery and multi-worker fan-out behavior.

### Frontend/mobile

- Conversation list and unread/pinned/muted/hidden states.
- Optimistic sending with rollback/reconciliation and idempotency keys.
- Thread and mention interactions; keyboard/accessibility behavior.
- Attachment loading/error/size states.
- Work Order preview and access-denied state.
- Create-WO dialog prefill and validation.
- Record comments in Work Order, Work Request and Asset pages.
- Responsive layout and slow/reconnecting network behavior.

### Suggested tooling

Use the existing project stack: Pytest + HTTPX for backend, Vitest + React Testing Library for web, Playwright for end-to-end browser flows, and Jest/React Native Testing Library for mobile as configured in the repository.

## 19. V1 Acceptance Criteria

1. A user can start or reopen exactly one canonical direct conversation with another eligible user.
2. Each team has one canonical team conversation; team changes do not create duplicate chats.
3. Eligible users can create group conversations and manage members according to defined policy.
4. A message is stored before acknowledged and appears after reconnect even if live delivery was missed.
5. Users can attach approved files/photos, mention eligible members, reply in a thread, react, and edit/delete their own messages under policy.
6. Search never returns messages from conversations the caller cannot access.
7. Work Orders, Work Requests and Assets provide contextual comments without requiring users to navigate to Messages.
8. A user with permission can create a Work Order from a message; the resulting Work Order and source message remain linked.
9. A team assignment results in one traceable system message in the canonical team chat, even when the event is retried.
10. Notification Service consumes collaboration events and applies the user's existing category/channel preferences.
11. WebSocket subscriptions and attachment/download routes enforce the same authorization as REST APIs.
12. No separate Comments sidebar item is introduced.
13. Tests cover permission boundaries, retries, idempotency and core Work Order lifecycle rules.

## 20. Suggested Implementation Sequence (For Later)

1. Confirm outstanding decisions in Section 21.
2. Add schema/migrations and Core permission catalogue entries.
3. Implement conversations and membership, including team-chat provisioning.
4. Implement text messages, cursor pagination, edit/delete, unread and conversation preferences.
5. Implement WebSocket delivery and reconnect recovery.
6. Add attachments, mentions, replies and reactions.
7. Add contextual comments to Work Orders, Work Requests and Assets.
8. Add Create Work Order from Message integration and message/WO relationship.
9. Add team-assignment system message consumer and Notification Service events.
10. Build responsive web UI and mobile screens, then run the security, reliability and acceptance suites.

This is a recommended sequence only; it is not an implementation commitment.

## 21. Decisions to Confirm Before Migrations

1. **Team history access:** When a user joins a team, can they see all historic team messages, only messages after joining, or history based on a configurable retention window? When they leave, do they retain conversation access?
2. **Group ownership:** Can any user create groups? Who can add/remove members, rename groups and change avatars?
3. **Edit/delete policy:** Is there a time limit for editing/deleting a message? Should edits retain full history? Should deleted messages be replaced by a placeholder?
4. **Comment threads:** Keep record comments flat in V1, or support replies to comments?
5. **Record comments scope:** V1 explicitly starts with Work Order, Work Request and Asset. Add Inspection/Purchase Request only after those modules expose stable authorization/read interfaces.
6. **Attachments:** Confirm per-file and per-message limits, allowed types, storage quota and whether malware scanning is required in customer on-prem installations.
7. **Direct-message retention:** Should deactivated users' direct conversations remain readable to the other participant? This should be decided with audit/privacy requirements.
8. **Real-time topology:** Is the first deployment guaranteed to use a single API/WebSocket instance, or must multi-worker fan-out work from day one?
9. **Notification defaults:** Confirm whether email is disabled by default for chat, whether mentions bypass conversation mute, and how push behaves for muted conversations.
10. **Team assignment messages:** Confirm whether reassignment to a different team posts to both the old and new team's chat, and whether a message is posted when the assignee team remains unchanged.
11. **Work Order source semantics:** Confirm whether “Message” is a supported Work Order source value or whether message linkage should remain a separate relationship while the existing source catalogue remains unchanged.
12. **Unread behavior:** Decide if unread is based solely on a read cursor or also supports a manual mark-unread flag that persists until the user revisits the conversation.

---

## Summary

For V1, build a focused Collaboration module inside `main-backend`, with canonical direct/team/group conversations, real-time message delivery, attachments, @mentions, replies, reactions, search, and embedded record comments. Integrate with the existing Core Work Order engine and centralized Notification Service. Keep the architecture extensible but defer advanced chat features and avoid adding another microservice until scaling or ownership needs justify it.

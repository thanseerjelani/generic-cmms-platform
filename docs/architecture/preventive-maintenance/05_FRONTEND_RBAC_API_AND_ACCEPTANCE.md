# Frontend, RBAC, API Outline and Acceptance Criteria

**Version:** 1.2  
**Status:** Proposed V1 frontend and contract baseline

## 1. Sidebar

```text
Preventive Maintenance
  ├── Checklist
  ├── Assignments      (Calendar default)
  └── Submission History
```

Keep the requested top-level structure. Use nested tabs, detail routes, drawers and modals within these three sections rather than adding more permanent sidebar entries in V1.

## 2. Checklist screens

### Checklist library/list

- Search by template name/code and filter by lifecycle state.
- Show version, last updated, published state and number of groups/checkpoints.
- Actions are permission-controlled: create, edit draft, duplicate, publish, retire and compare versions.

### Template builder

- Two-panel or step-based builder: left group navigation, right checkpoint editor.
- Add standard groups from the nine-group catalogue.
- Add selected checkpoint items from the source checkpoint library; permit custom checkpoints only under explicit authoring permission.
- Reorder groups and checkpoints with accessible drag handles and keyboard alternatives.
- Configure each checkpoint response type (`BOOLEAN`, `NUMERIC`, `TEXT`), required flag, instruction and relevant unit/expected-value metadata.
- Show source-page provenance where useful. Do not expose, store or display source frequency notes in the checklist builder.
- Draft preview should resemble the technician execution view.
- Published versions are read-only. “Edit” creates a new draft version.

### Template detail/version view

- Summary of groups/checkpoints, version history, creator/publisher, lifecycle state and assets/schedules currently using that version.
- Make it clear that published versions are immutable and assignments pin an exact version.

## 3. Assignments — Calendar default

### Calendar/planner

- Month/week/agenda views; do not implement scheduling logic in the browser.
- Filters: asset, location/site scope, group/template, team/technician, status, due/overdue, batch.
- Calendar items represent asset-level schedules/occurrences, not abstract unlinked template rows.
- Selecting a batch opens its asset schedule list and generation/WO states.

### Assignment wizard

Suggested steps:

1. Select published Checklist Template Version.
2. Select one or multiple assets.
3. Select primary assignee type: technician/user OR team.
4. Set effective date, first due mode and priority.
5. Configure checkpoint frequencies. Bulk apply a common Time Based interval, then allow per-asset/checkpoint overrides.
6. Preview per-asset next due dates and assignment summary.
7. Validate and activate; show per-asset success/failure.

Do not allow `USAGE_BASED` or `CONDITION_BASED` to be selected in V1. Do not make next due date editable text.

### Schedule/batch detail

- Parent batch summary, selected template version, assignee, status and child-asset result table.
- Per-asset schedule: next due date, checkpoint frequency summary, last qualifying completion, upcoming/overdue status, active PM WO and recent history.
- Actions: pause, resume, archive and adjust baseline where authorized.

## 4. Submission History

- Filter by date range, asset, PM schedule, template/version, group, checkpoint, assigned technician/team, Work Order and execution state.
- Show a table with one row per asset execution/Work Order, expandable into grouped checkpoint responses.
- Show response value, remarks, evidence links, performer and timestamps.
- Preserve the exact template version and checkpoint prompt used at execution time.
- Provide deep links to the Core Work Order and asset detail when authorized.
- Export/report capability is a later bounded enhancement unless already included in the current frontend conventions.

## 5. Technician Web Frontend — first-release scope

The Technician Web experience is **part of this delivery**, not a later optional enhancement. Design it during Phase 0 and implement it alongside the Core Work Order/checklist execution APIs. It should extend the existing MaintOps technician/Work Order frontend and reuse its authentication, navigation, design system and execution lifecycle. Do not create a second technician application unless the Phase 0 audit proves the current architecture requires one.

Checklist execution must be integrated into the existing Core Work Order experience, not a separate PM-only execution lifecycle.

### Technician work list

- Show Work Orders assigned directly to the technician and Work Orders available through their authorized team scope.
- Show Work Order number, PM work-type indicator, status, priority, asset, location and due/scheduled date.
- Reuse current filters and queue conventions for due/overdue and in-progress work where supported.

### Technician Work Order detail

Display the information needed to identify and execute the work, subject to existing MaintOps data availability and permission scope:

- Work Order number, status, priority, due/scheduled date and permitted lifecycle actions.
- PM origin: Assignment Batch, asset PM Schedule/occurrence, checklist name and pinned template version.
- Asset identity: asset tag/code, name, type/model where available, full location path, and status/criticality if already supported.
- Assigned technician/team and relevant planning context.
- Existing work instructions, safety notes, manuals and linked documents where already available and authorized; do not invent new safety fields in this PM workstream.
- Grouped checklist with group headings, ordered checkpoints, instructions, required markers and progress counts.
- Response control matching each checkpoint definition (`BOOLEAN`, `NUMERIC`, `TEXT`), including configured unit/expected value only where the template explicitly defines them.
- Checkpoint remarks and evidence attachments using existing shared file/document capability if supported.
- Clear validation messages, save/resume where supported by the existing execution model, and submit/complete actions governed by the Core Work Order state machine.
- Clear handling of failed/abnormal observations, blocked work and inability to complete. These must follow the approved Work Order exception/corrective-action workflow and must never be silently counted as successful PM completion.

### UX and delivery rules

- Optimize for desktop, tablet and mobile web; the technician should not need planner calendar or template-authoring tools.
- Show the due date and required execution context; technicians do not calculate recurrence or change assignment-time frequency.
- Build the technician screens in parallel with the backend execution contract in Phase 5, not after the entire PM module is finished.
- Preserve the existing Work Order app shell and routes where possible. Phase 0 must identify the actual technician frontend and exact routes/components to extend.
- Offline execution, QR workflows, signatures and new evidence types are not part of V1 unless already supported or separately approved.
- Backend enforcement is authoritative; hiding a button or route in React is not authorization.

See `08_TECHNICIAN_WEB_FRONTEND_DESIGN.md` for the detailed technician screens and execution interactions.

## 6. Role responsibilities

Built-in role labels are not permissions. The backend permission catalogue and resource scope are authoritative.

| Role | Checklist | Assignment/calendar | Execution/history |
|---|---|---|---|
| Admin | Manages RBAC/system configuration; checklist access only via explicit grant | No routine PM scheduling by default; may have explicit grant | No routine execution/review by default |
| Manager | Create/update draft, publish/retire when granted | Create batches, select assets, set frequencies, assign technician/team, activate/pause/archive, view schedules within scope | View scoped history; review/verify only if workflow permission grants |
| Supervisor | View published templates; edit/publish only if specifically granted | Coordinate team schedules and assignments within scope when permissioned | Review/verify submissions and manage operational exceptions when workflow grants |
| Operator/Technician | Read assigned/published checklist version | View own/team assignments; no schedule authoring by default | Execute assigned PM Work Orders, enter responses/remarks/evidence and submit |

No role inherits permissions automatically because it is higher in the hierarchy. An Administrator may receive an explicitly granted operational permission, but do not treat `ADMIN` as a blanket bypass of operational rules.

## 7. Candidate permission families

Confirm exact naming against the current role/permission catalogue; do not invent a parallel permission system.

- `checklists.templates.view`
- `checklists.templates.create`
- `checklists.templates.update_draft`
- `checklists.templates.publish`
- `checklists.templates.retire`
- `checklists.templates.compare_versions`
- `pm.assignments.view`
- `pm.assignments.create`
- `pm.assignments.activate`
- `pm.assignments.pause`
- `pm.assignments.archive`
- `pm.assignments.adjust_baseline`
- `pm.schedules.view`
- `pm.occurrences.view`
- `pm.work_orders.generate` (service-level command policy; not a user-facing privilege unless manual generation exists)
- `checklists.executions.view`
- `checklists.executions.submit`
- `checklists.executions.review`
- `checklists.history.view`
- `checklists.catalogue.manage`

Every endpoint/background command must check authentication, permission, organization/module availability, resource scope (asset/site/team/user), lifecycle state and business validation. UI hiding is usability only, not security.

## 8. API outline

Route prefixes are illustrative; reuse the repository's established API prefix/version conventions.

### Core / `main-backend`

| Method | Resource | Purpose |
|---|---|---|
| GET | `/api/v1/checklist-groups` | List standard group catalogue |
| GET | `/api/v1/checkpoint-library` | Search source checkpoint library |
| GET/POST | `/api/v1/checklist-templates` | List/create templates |
| GET | `/api/v1/checklist-templates/{id}/versions` | List template versions |
| POST | `/api/v1/checklist-templates/{id}/draft-versions` | Create new draft version |
| PUT | `/api/v1/checklist-template-versions/{id}` | Update draft version |
| POST | `/api/v1/checklist-template-versions/{id}/publish` | Publish immutable version |
| POST | `/api/v1/checklist-template-versions/{id}/retire` | Retire version/template per lifecycle policy |
| GET | `/api/v1/checklist-template-versions/{id}/preview` | Preview grouped checklist |
| GET | `/api/v1/checklist-executions/{id}` | Read execution |
| POST | `/api/v1/checklist-executions/{id}/responses` | Save/submit responses using existing WO workflow rules |
| GET | `/api/v1/checklist-history` | Query scoped execution history |

### PM Scheduler

| Method | Resource | Purpose |
|---|---|---|
| GET/POST | `/api/v1/pm/assignment-batches` | List/create parent assignment batches |
| GET | `/api/v1/pm/assignment-batches/{id}` | Batch detail and per-asset outcomes |
| POST | `/api/v1/pm/assignment-batches/{id}/validate` | Validate targets, assignees and checkpoint rules |
| POST | `/api/v1/pm/assignment-batches/{id}/activate` | Activate batch/child schedules |
| POST | `/api/v1/pm/assignment-batches/{id}/pause` | Pause new PM occurrence generation |
| POST | `/api/v1/pm/assignment-batches/{id}/archive` | Archive batch according to policy |
| GET | `/api/v1/pm/schedules` | List/filter asset-level PM schedules |
| GET | `/api/v1/pm/schedules/{id}` | Schedule detail and checkpoint rules |
| GET | `/api/v1/pm/calendar` | Calendar/agenda query |
| GET | `/api/v1/pm/occurrences` | Query occurrences and generation state |
| POST | `/api/v1/pm/schedules/{id}/baseline-adjustments` | Permissioned, audited baseline adjustment |
| POST | `/api/v1/pm/occurrences/{id}/retry-generation` | Audited operational retry |

Execution response endpoints must align with the actual Core Work Order/checklist runtime rather than being duplicated in PM Scheduler.

## 9. Non-functional and UX requirements

- Server-side pagination/filtering for large asset/schedule/history volumes.
- Responsive desktop/tablet/mobile views; technician flow optimized for mobile.
- Keyboard accessibility and screen-reader labels for group navigation, reorder and form fields.
- Consistent loading, empty, validation, permission-denied, stale-data and service-error states.
- Avoid hard-coded role checks; centralize permission-aware route/action guards.
- Use the existing design system, API client, query/cache, form validation, error boundary and table/calendar components where available.
- No fake metrics, demo schedules or seeded “sample” PM Work Orders in production data.

## 10. Acceptance criteria

1. User sees exactly the requested PM sidebar: Checklist, Assignments and Submission History.
2. All nine verified source groups are available with stable IDs/codes and original labels.
3. All 119 source checkpoint rows are searchable in the library with provenance.
4. A user can create a machine-independent draft template using a subset of groups/checkpoints.
5. Publishing produces an immutable version; editing later creates a new draft version.
6. An assignment can target one or many eligible assets and a technician or a team.
7. One child PM Schedule is created per asset; child schedules have independent frequency rules and due dates.
8. Frequency is stored per assigned checkpoint per asset schedule; only Time Based is activatable in V1.
9. Calendar and next-due values come from PM Scheduler APIs, not client-side calculations.
10. Due processing creates one idempotent occurrence per asset evaluation cycle with the exact due checkpoint subset.
11. Core creates standard PM Work Orders through the integration contract; no PM-specific WO table/lifecycle is introduced.
12. One PM Work Order is created per asset occurrence in V1.
13. Core Work Order completion advances only checkpoint rules included in the occurrence and only after the configured milestone.
14. Backend enforces explicit permissions and asset/team/user scope for all reads and writes.
15. Submission history shows immutable prompts/version and response provenance.
16. The Technician Web flow is delivered in the first release and integrated into the existing Core Work Order experience.
17. Tests cover date arithmetic, month-end/leap year, idempotency, multi-asset expansion, partial activation, authorization and event retries.

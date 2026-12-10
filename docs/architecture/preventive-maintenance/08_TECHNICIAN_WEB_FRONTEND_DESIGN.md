# Technician Web Frontend — PM Execution Design

**Version:** 1.0  
**Status:** V1 design baseline; verify the existing implementation during Phase 0  
**Delivery:** First release, developed in parallel with Phase 5 execution backend

## 1. Purpose and delivery decision

The Technician Web experience is part of the first PM Checklist release. Do not postpone it until after the planner screens or treat it as a later enhancement. The technician must be able to discover assigned PM work, understand the asset and task context, complete the grouped checklist, submit the Work Order and see its resulting status.

Extend the existing MaintOps Technician/Work Order web experience and reuse its application shell, authentication, permission checks, Work Order lifecycle, component library, API client and responsive conventions. Do not create a parallel PM execution application or a duplicate Work Order lifecycle. Phase 0 must establish the exact existing routes and recommend precise files to extend.

## 2. Relationship to the PM planner screens

The PM planner experience retains exactly these sidebar sections:

```text
Preventive Maintenance
  ├── Checklist
  ├── Assignments (Calendar default)
  └── Submission History
```

Technicians should normally reach PM execution through their existing **My Work / Work Orders** experience, not through the planner's Checklist builder or Assignments calendar. Their permission and task view should not expose template authoring or schedule-frequency configuration by default.

## 3. Technician work list

### Required information

Each assigned Work Order card/row should show, when available in the existing Work Order and Asset models:

- Work Order number and a clear PM work-type indicator.
- Work Order status and priority.
- Asset tag/code and asset name.
- Asset location path (site/plant/area/building/etc. as represented in MaintOps).
- Planned/scheduled date and due date.
- Assignment to the technician or one of their authorized teams.
- Checklist name or short PM task summary.

### Filters and sorting

Reuse existing Work Order list patterns. At minimum, make it practical to distinguish open, in-progress, due-soon and overdue work where those concepts already exist. Provide search/filter by Work Order number and asset. Do not introduce a second, PM-only task queue if the current Work Order list can be extended with a PM indicator/filter.

## 4. Work Order detail and execution screen

### 4.1 Work Order context

Display:

- Work Order number, work type, lifecycle status and priority.
- Scheduled/planned date and due date.
- Assigned technician/team and any authorized assignment notes.
- PM Assignment Batch reference, asset PM Schedule reference and occurrence reference (display-friendly labels; avoid exposing internal service IDs as the primary UX).
- Checklist template name and pinned version.

### 4.2 Asset context

Display enough information to identify the correct equipment before work begins:

- Asset code/tag and name.
- Asset type/model/manufacturer if present and permitted.
- Full location path.
- Current asset status and criticality if those attributes already exist.
- Existing asset manuals, linked documents or work/safety instructions when available and authorized.

Do not create duplicate asset attributes or new safety fields in this PM workstream. Reuse existing Asset and Work Order details.

### 4.3 Grouped checklist execution

- Render the published checklist version as ordered groups containing ordered checkpoints.
- Each group can expand/collapse and shows progress (answered / total required or total checkpoint count).
- Each checkpoint shows its prompt, instructions, required marker and configured expected value/unit where the template explicitly provides them.
- Render response controls for the supported response type: `BOOLEAN`, `NUMERIC` or `TEXT`.
- Support remarks and evidence/document attachment only through capabilities already supported by Core/file management and authorized for the current role.
- Visually distinguish unanswered, answered, validation error and flagged/abnormal states.
- Show an overall checklist progress indicator without allowing the browser to decide whether the Work Order is complete.

The exact response semantics (e.g. whether a Boolean means “task completed” or “condition acceptable”) must be defined by the checkpoint instruction/response definition. Do not assume all Yes/No responses have the same pass/fail meaning.

### 4.4 Save, resume and submit

- Reuse the existing Work Order draft/save behaviour. If autosave exists, follow its established conventions; otherwise implement explicit save only after the API contract supports it.
- A technician can resume an in-progress execution without losing previously saved responses.
- Required responses are validated on the server before submission or the applicable Work Order transition.
- Submission records the actor and timestamps and preserves the exact template version/checkpoint snapshot.
- Display clear success/failure feedback and the resulting Work Order state.

### 4.5 Abnormal, blocked or incomplete work

- Provide a clear way to record abnormal observations through the approved response/remarks mechanism.
- If work cannot be completed, use the existing Work Order blocked/on-hold/exception path where supported.
- If a failed checkpoint requires corrective work, follow the approved Core Work Order corrective-action process. Do not silently convert a failed or incomplete checklist into a successful PM completion.
- Only the server-side Work Order state machine and approved completion milestone may cause the PM Scheduler to advance the relevant checkpoint recurrence.

## 5. Role and security expectations

- Technician may view Work Orders directly assigned to them and work assigned to their authorized teams according to current RBAC/resource-scope rules.
- Technician may submit responses only where the Work Order is in an executable state and the user has the required permission.
- Technician cannot publish/edit checklist templates or change Assignment Batch schedules/frequencies by default.
- Supervisor/reviewer actions must be controlled by explicit review/verification permissions and existing Work Order transitions.
- Backend validation is mandatory. Hiding a button or route in React is not authorization.
- Do not trust client-supplied technician IDs, team IDs, asset IDs or organization scope without server-side membership and scope validation.

## 6. Responsive and usability requirements

- Desktop: efficient work list and readable grouped execution layout.
- Tablet: comfortable touch targets and grouped checkpoint navigation.
- Mobile web: single-column execution, sticky or easily reachable progress/submit controls, no horizontal table scrolling for the checkpoint form.
- Accessible labels, keyboard navigation, focus management, field-level validation and status text/icons that do not rely on color alone.
- Handle loading, empty list, stale Work Order, unavailable asset, permission denied, offline/network interruption and server validation errors consistently with existing application patterns. Full offline execution is not part of V1 unless already implemented in MaintOps.

## 7. V1 boundaries

Included:

- Technician Work Order list visibility for PM work.
- PM-specific Work Order context.
- Grouped checklist execution with supported response types.
- Required validation, remarks and existing supported evidence references.
- Save/resume where supported by the existing execution architecture.
- Submission and Work Order lifecycle integration.
- Responsive web experience.

Not included unless separately approved:

- A new standalone Technician application.
- A duplicate PM task or Work Order lifecycle.
- Technician authoring of checklist templates or assignment frequencies.
- Offline-first execution, QR scanning, electronic signature or new evidence types.
- Usage Based or Condition Based scheduling.
- Inventory/parts reservations or consumption integration.

## 8. Parallel implementation plan

1. **Phase 0:** Audit current Technician Web routes, Work Order detail components, role guards, API clients, evidence handling and responsive design. Produce exact reuse/file map; no code changes.
2. **Phase 4 contract gate:** Finalize PM Work Order payload, checklist execution snapshot, list/detail response shape, response-save/submit contract and lifecycle events.
3. **Phase 5 backend + frontend in parallel:** Backend implements execution snapshot and response validation while frontend builds the Work Order PM panel using agreed API contracts/mocks or typed fixtures. Do not merge a mock-only implementation as complete.
4. **Phase 5 integration:** Connect real endpoints, test authorization and lifecycle transitions, and close the end-to-end execution path.
5. **Phase 6:** Complete Submission History and deep links from technician Work Orders to manager/supervisor history.

## 9. Acceptance checklist

- [ ] Technician sees PM Work Orders in the existing assigned-work experience.
- [ ] Technician can identify the correct asset and its location before starting.
- [ ] PM source, checklist version and due information are visible.
- [ ] Groups and checkpoints appear in the published order.
- [ ] Correct response control appears for each checkpoint type.
- [ ] Required responses and response validation are enforced server-side.
- [ ] Remarks and supported evidence can be saved with the right scope.
- [ ] Draft progress can be resumed where supported.
- [ ] Blocked/abnormal/failed execution follows the approved Work Order process.
- [ ] Technician cannot edit planner frequencies or template definitions without explicit permission.
- [ ] Work Order completion and PM recurrence advancement follow the actual backend lifecycle event.
- [ ] Desktop/tablet/mobile web states are tested.
- [ ] No duplicate Work Order lifecycle or separate PM execution engine is introduced.

# PM Checklist Module Rework — Implementation Report

**Branch:** `feature/checklist-pm` · **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e` (nothing committed)
**Scope:** Checklist backend + frontend only. No Assignment, Schedule, Work Order or Technician Execution work was started.

## 1. Executive summary

The multi-layer Standard Group → Library → Template → Group → Checkpoint model (with separate Builder pages) was replaced by a flat **Checklist → Version → Checkpoint** model and a single-page Library with 4 modals (Create, Preview, Edit, Add Checkpoint).

- The 9 activity groups are now the 9 initial Checklists, provisioned per organization with all 119 canonical checkpoints.
- Published versions stay immutable. Editing a published Checklist branches a new draft.
- Frequency, interval and machine fields do not exist anywhere in this module.
- **Live browser E2E and screenshots were not performed** (see §13 and §16).

## 2. Starting Git state

Branch `feature/checklist-pm`, HEAD `1218ced`, with 139 uncommitted entries from Phases 1–4 and Stage A at the start. No `reset`, `clean`, `stash` or commit was run. Final status shows 132 entries, lower mainly because obsolete Stage A files were removed.

## 3. Existing architecture findings

- `checklist_template_checkpoints` required a `template_group_id` (NOT NULL), so every checkpoint hung off a group.
- Two downstream consumers read the grouped structure:
  - `checklists/internal_pm_router.py` (`/internal/pm/validate-assignment`)
  - `work_orders/service.py` (PM Work Order checkpoint validation)
- Canonical data: `core.checklist_group_catalog` (9) and `core.checkpoint_library_items` (119, codes `CHKLIB-001`…`CHKLIB-119`).

## 4. Final logical data model

```
Checklist (core.checklist_templates)
  └─ Version (core.checklist_template_versions: DRAFT | PUBLISHED | RETIRED)
        └─ Checkpoint (core.checklist_template_checkpoints.template_version_id)
```

Group tables are retained only as a legacy and compatibility layer. They are not user-facing and not required by any write API.

## 5. How the 9 activity groups became Checklists

Each organization gets 9 `PUBLISHED` Checklists (v1), one per canonical group, with `source_group_catalog_id` set and `is_system_seeded = TRUE`. Names and order are taken from the canonical catalogue.

## 6. Mapping of the 119 checkpoints

Every library item is copied directly under its Checklist's v1 with:

- exact wording, `CHKLIB-xxx` code and sequence preserved
- `source_library_item_id` provenance
- `response_type = BOOLEAN`, `expected_value = 'Yes'`

The seeded counts are 16 / 15 / 16 / 13 / 21 / 9 / 10 / 12 / 7, which sum to 119. Tests assert exact code, wording and order per Checklist.

## 7. Organization ownership strategy

- Canonical tables remain global and read-only over HTTP.
- Each organization owns independent copies, so edits in one organization never affect another or the canonical data.
- Provisioning is idempotent:
  - migration `0035` seeds all existing organizations
  - `IdentityService` seeds new organizations at setup
  - lazy provisioning runs on first list or export, guarded by a transaction-scoped advisory lock and a unique partial index `(organization_id, source_group_catalog_id)`
- Checkpoint codes: canonical codes are preserved; custom codes are validated unique per version (case-insensitive, uppercased), with 409 on duplicates.

## 8. Database migration — `0035` (down_revision `0034`)

Additive only. Historical migrations are unchanged.

- `checklist_templates`: add `source_group_catalog_id` (FK, RESTRICT) and `is_system_seeded`.
- `checklist_template_checkpoints`:
  - add `template_version_id` (backfilled from groups, then NOT NULL, FK CASCADE)
  - make `template_group_id` nullable
  - add a compatibility trigger that fills `template_version_id` for legacy group-only inserts
  - add indexes plus partial unique indexes for flat code and order uniqueness
- Seeds 9 Checklists / 119 checkpoints for each existing organization.
- `downgrade()` removes seeded checklists and flat checkpoints, then restores the schema.

**Verification (`cmms_test` only):** upgrade seeded 2 orgs × (9 checklists, 119 checkpoints). Downgrade to `0034` and re-upgrade succeeded. Alembic metadata comparison for the Core checklist tables showed **0 diffs**.

## 9. API changes and compatibility

| Endpoint | Change |
|---|---|
| `GET /checklist-templates` | search (name, code, checkpoint code/description), `created_from/to`, `sort_by`, `sort_dir`, pagination |
| `GET /checklist-templates/export` | new CSV export of all matching rows (UTF-8 BOM) |
| `POST /checklist-templates` | accepts optional flat `checkpoints[]` |
| `GET /checklist-templates/{id}` | adds `current_version`, `active_draft_version`, `status` |
| `DELETE /checklist-templates/{id}` | new; draft-only org-created Checklists, else 409 |
| `POST/PUT/DELETE /checklist-template-versions/{vid}/checkpoints[...]` | new flat add / update / remove / reorder |
| `PUT /checklist-template-versions/{vid}` | accepts `checkpoints[]` (mutually exclusive with legacy `groups[]`) |
| existing publish / retire / draft-versions / preview / compare | unchanged and flat-aware |

- Expected-value validation by type:
  - BOOLEAN: Yes/No/True/False
  - NUMERIC: number, comparison (`>= 2.0`) or range (`60 - 80`)
  - TEXT: free text
- Unknown write fields (including frequency) are still rejected with 422.
- Legacy group endpoints are retained.
- **PM Scheduler contract:** flat checklists are served through `/internal/pm/validate-assignment` with the same response schema. The version title and `source_group_catalog_id` stand in for the group fields. No `pm-scheduler` code changed.
- **Core Work Orders:** PM command checkpoint validation accepts flat checkpoints.

## 10. Permission changes

None. Existing codes are reused: `view`, `create`, `update_draft`, `publish`, `retire`. Export requires `view`; draft delete requires `retire`. No role grants changed, and the frontend gates actions by permission code, never by role name.

## 11. Frontend routes and components

- Single route `/pm/checklists` → `ChecklistLibraryPage`.
- Table: SL NO, Name, Description, Checkpoints, Created At, Actions.
- Toolbar: search, created range, status filter, Download, Refresh, + New Checklist.
- Server pagination (default 10), sortable columns, loading / empty / error states.
- Modals in `components/dialogs/`: `CreateChecklistModal`, `PreviewChecklistModal`, `EditChecklistModal`, `AddCheckpointModal`.
- Edit and Add auto-branch a draft from a published Checklist, never mutating the published version.
- Explicit Publish is available in the library row and in the Edit modal, behind a confirm dialog.
- Delete is shown for org-created drafts; published or seeded Checklists show Retire. Both use `ConfirmDialog`.
- **Removed:** Stage A pages (Create, Detail, Draft Builder, Preview, Compare), the group navigator, library picker, custom checkpoint modal, diff viewer, and the Stage A tests that targeted them.
- Router and breadcrumbs cleaned. No new dependencies.

## 12. Screenshots

**Not captured.** The browser subagent could not attach to Chrome (missing `DevToolsActivePort`) after an earlier quota failure. Per your instruction, the live browser E2E step was skipped.

## 13. Tests and results (all DB tests on `cmms_test`)

| Command | Result |
|---|---|
| `pytest` Checklist Phase 1 + Rework | **12 passed** |
| `pytest` those + PM internal/permissions + Work Orders Phase 4 + OpenAPI security | **27 passed** |
| `ruff` / `mypy` on touched backend files | clean, 0 errors |
| `vitest` Checklist API contract + Library/Modals | **14 passed** |
| `vitest` NavigationRegistry + RolesAndPermissions | **24 passed** |
| `npm run typecheck` | 0 errors |
| `npm run build` | success (chunk-size warning only) |
| `npm run lint` | 0 errors, 12 warnings, none in checklist code |
| Full `npm test` | **502 passed / 40 failed**, in 15 files |

The 40 failures match the same 15 files as the Stage A baseline (Locations, Assets, Users, Auth, AppShell and others). None are Checklist files and none were modified.

Backend rework tests cover:

- 9 checklists and 119 mapped checkpoints per org, with org isolation
- flat create, validation, ordering, publish, immutability, draft branching, retire, safe draft delete
- RBAC denials
- CSV export respecting filters, full result set and permissions
- PM `validate-assignment` and Work Order consumer compatibility
- migration round-trip and metadata parity

**Test-only edits to existing tests:**

- Phase 1: org-list totals updated from 1 and 0 to 10 and 9, because each org now gets 9 seeded checklists.
- Migration-head assertions in `test_pm_internal_and_permissions_phase2.py` and `test_work_orders_phase4.py` updated from `0034` to the new head.

## 14. Migration verification

See §8. Core head is now `0035`, linear. PM Scheduler head is unchanged at `0005`. No protected database (`generic_cmms`, `generic_cmms_v1`) was modified by migrations or tests.

## 15. Downstream consumer compatibility

- `/internal/pm/validate-assignment` returns 16 snapshot checkpoints for a flat published checklist, with matching `template_checkpoint_id` values.
- The Core PM Work Order consumer ACKs and creates a PM Work Order from a flat published version.
- **Not verified:** the PM Scheduler suite did not run (see §16). No `pm-scheduler` code changed, but treat its regression as unconfirmed.

## 16. Known limitations

1. **No live browser verification or screenshots** (skipped per your instruction).
2. **PM Scheduler suite not confirmed on this run.** 30 passed (unit); 20 integration tests errored with PostgreSQL `too many clients already`. The local server had 93 idle connections on the `generic_cmms_v1` database from the running Docker stack, which also affects `cmms_test` runs.
   - The earlier Phase 4 report recorded 50 passed for this suite before the rework.
   - It should be re-run after stopping the Docker stack or raising `max_connections`.
3. Seeded Checklists default every checkpoint to Yes/No with expected `Yes`. Authors can change the type after editing a draft.
4. `ChecklistTemplateCheckpointOut.template_group_id` is now nullable, which is a minor response-shape change.
5. Local Docker containers that run the old backend image need a rebuild, and `0035` needs applying to non-test databases when you choose.
6. During the abandoned live check I seeded two E2E orgs and planner users in `cmms_test` only. Their emails were changed to `@example.com` after the login API rejected `.test` domains. They are harmless test data.

## 17. Files

**Created (backend):** `migrations/versions/0035_checklist_activity_based_flat_model.py`, `services/provisioning_service.py`, `tests/api/test_checklists_rework_api.py`

**Modified (backend):** `checklists/models/template.py`, `schemas/template.py`, `repositories/template_repository.py`, `services/template_service.py`, `router.py`, `internal_pm_router.py`, `identity/service.py`, `work_orders/service.py`; tests `test_checklists_phase1_api.py`, `test_pm_internal_and_permissions_phase2.py`, `test_work_orders_phase4.py`

**Created or rewritten (frontend):** `types/checklist.types.ts`, `api/checklists.api.ts`, `api/checklists.keys.ts`, `utils/checklist.utils.ts`, `schemas/checklist.schemas.ts`, `hooks/useChecklistsQueries.ts`, `hooks/useChecklistMutations.ts`, `components/TemplateStatusBadge.tsx`, `components/dialogs/{Create,Preview,Edit}ChecklistModal.tsx`, `AddCheckpointModal.tsx`, `pages/ChecklistLibraryPage.tsx`, `index.ts`; tests `ChecklistsApiContract.test.ts`, `ChecklistLibraryAndModals.test.tsx`

**Modified (frontend):** `src/app/router.tsx`, `components/navigation/Breadcrumbs.tsx`

**Removed:** `ChecklistDraftBuilderPage`, `ChecklistTemplateCreatePage`, `ChecklistTemplateDetailPage`, `ChecklistVersionPreviewPage`, `ChecklistVersionComparePage`, `ChecklistPreviewRenderer`, `CheckpointEditorRow`, `CheckpointLibraryPickerModal`, `CustomCheckpointModal`, `GroupNavigatorPanel`, `VersionDiffViewer`, and the Stage A tests `ChecklistsBuilderPreviewAndCompare.test.tsx` and `ChecklistsLibraryAndDetail.test.tsx`.

## 18. Final Git status

132 uncommitted entries on `feature/checklist-pm` at HEAD `1218ced`. Nothing was staged, committed, reset, cleaned or stashed.

## 19. Scope confirmation

No Assignment Backend or Frontend, Schedule, Recurrence, Calendar, Occurrence, Work Order UI or lifecycle, Technician Execution, Submission History or Notification work was started. The only edits outside the Checklist module are the minimal compatibility changes in `work_orders/service.py` (accept flat checkpoints) and the organization-setup provisioning hook in `identity/service.py`.

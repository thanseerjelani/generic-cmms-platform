# MaintOps — Stage S1 Implementation Report
## PM Occurrence Multi-Checklist Provenance and Immutable Source Snapshots

**Repository:** `D:\Thanseer\generic-cmms-platform`  
**Branch:** `feature/checklist-pm`  
**HEAD Commit:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Core Migration Head:** `0035` (untouched)  
**PM Scheduler Migration Head:** `0007` (`0007_pm_occurrence_multi_checklist_snapshots`)  
**Test Database:** `cmms_test` (`generic_cmms` and `generic_cmms_v1` untouched)  

---

## 1. Executive Summary

Stage S1 has been implemented strictly inside `pm-scheduler`:
1. Added PM migration `0007` (`down_revision = "0006"`) extending `pm.schedule_occurrences` with `is_multi_checklist` and `checklist_sources_snapshot`, and extending `pm.occurrence_checkpoint_rules` with the 5 per-checkpoint source Checklist provenance columns (`checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_version_number_snapshot`).
2. Updated `PmEvaluationService.evaluate_schedule_locked` to build a deterministic `checklist_sources_snapshot` strictly from the due `ScheduleCheckpointRule`s included in that occurrence (`is_multi_checklist = len(sources) > 1`) and copy exact source Checklist/version provenance onto every `OccurrenceCheckpointRule`.
3. Updated `PmReconciliationService.reissue_cancelled_occurrence` to preserve `is_multi_checklist`, `checklist_sources_snapshot`, and all 5 per-rule source columns on reissued occurrences.
4. Updated `schemas/occurrence.py` and `occurrence_query_service.py` so occurrence list, occurrence detail, and calendar responses expose `is_multi_checklist`, `checklist_sources_snapshot`, and per-checkpoint source metadata (and calendar `checklist_template_id` filtering matches per-rule provenance).
5. Kept `events.py`, `main-backend`, `web-frontend`, and the `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` activation gate untouched.

---

## 2. Starting and Final Git State

- **Branch:** `feature/checklist-pm`
- **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Starting Working Tree:** `148` uncommitted entries (`54` tracked modified, `94` untracked)
- **Final Working Tree:** `150` uncommitted entries (`54` tracked modified, `96` untracked — adding `0007_pm_occurrence_multi_checklist_snapshots.py`, `test_pm_stage_s1_occurrence_provenance.py`, and this report).

---

## 3. Exact Files Changed

### Created
- `pm-scheduler/migrations/versions/0007_pm_occurrence_multi_checklist_snapshots.py`
- `pm-scheduler/tests/api/test_pm_stage_s1_occurrence_provenance.py`
- `docs/implementation/PM_SCHEDULE_OCCURRENCE_MULTI_CHECKLIST_STAGE_S1_REPORT.md`

### Modified
- `pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py`
- `pm-scheduler/app/modules/preventive_maintenance/schemas/occurrence.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/evaluation_service.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/occurrence_query_service.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/reconciliation_service.py`
- `pm-scheduler/tests/api/test_pm_phase3_occurrences_and_calendar.py` (updated hardcoded migration head assertion `"0006" -> "0007"`)
- `pm-scheduler/tests/api/test_pm_phase4_messaging_and_reconciliation.py` (updated hardcoded migration head assertion `"0005" -> "0007"`)

---

## 4. Migration `0007` Description

- **`pm.schedule_occurrences`:**
  - `is_multi_checklist`: `BOOLEAN NOT NULL DEFAULT FALSE`
  - `checklist_sources_snapshot`: `JSONB NOT NULL DEFAULT '[]'::jsonb`
- **`pm.occurrence_checkpoint_rules`:**
  - `checklist_template_id`: `UUID NOT NULL`
  - `checklist_template_version_id`: `UUID NOT NULL`
  - `checklist_template_code_snapshot`: `VARCHAR(32) NOT NULL`
  - `checklist_template_name_snapshot`: `VARCHAR(160) NOT NULL`
  - `checklist_version_number_snapshot`: `INTEGER NOT NULL` (`CHECK checklist_version_number_snapshot >= 1`)
  - Index `ix_occ_cp_rules_template` on `(organization_id, checklist_template_id)`

---

## 5. Historical Backfill Strategy and Verified Results

- Step 1: Backfills `pm.occurrence_checkpoint_rules` from linked `pm.schedule_checkpoint_rules` (`scr.id = ocr.schedule_checkpoint_rule_id`), with fallback to parent `pm.schedule_occurrences` scalar fields for any orphaned rule references.
- Step 2: Enforces `NOT NULL` on all 5 provenance columns.
- Step 3: Aggregates distinct `(checklist_template_id, checklist_template_version_id)` pairs per occurrence ordered deterministically by `(MIN(display_order), checklist_template_version_id)` into `checklist_sources_snapshot` and sets `is_multi_checklist = (source_count > 1)` (with fallback to parent scalar fields if an occurrence has zero child rows).
- **Verified on `cmms_test` (`test_stage_s1_migration_0007_backfill_roundtrip_and_metadata_parity`):** Legacy `0006` occurrence + membership backfilled to `is_multi_checklist=False`, 1-element `checklist_sources_snapshot`, exact 5 membership columns, and zero `remove_table`/`remove_column` metadata diffs.

---

## 6. Updated Occurrence Data Model

- `ScheduleOccurrence` (`pm-scheduler/app/modules/preventive_maintenance/models/occurrence.py`): retains all existing scalar fields and adds `is_multi_checklist` and `checklist_sources_snapshot`.
- `OccurrenceCheckpointRule`: adds `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, and `checklist_version_number_snapshot`.

---

## 7. Source Snapshot Structure

Each entry in `checklist_sources_snapshot` (`OccurrenceChecklistSourceOut`) contains:
```json
{
  "checklist_template_id": "uuid",
  "checklist_template_version_id": "uuid",
  "checklist_template_code": "CHK-001",
  "checklist_template_name": "Cleaning & Housekeeping",
  "checklist_version_number": 1,
  "display_order": 1
}
```

---

## 8. Occurrence Creation Propagation

- `build_checklist_sources_snapshot(eligible_due_rules)` in `evaluation_service.py` computes the deterministic source list strictly from `eligible_due_rules` (rules actually due in the cycle) and selects `ordered[0]` as the deterministic primary scalar header on `ScheduleOccurrence`.
- If a schedule has 4 Checklist sources and only 2 have due rules at `evaluation_at`, the occurrence's `checklist_sources_snapshot` contains strictly those 2 sources (`Existing test evidence`: `test_stage_s1_multi_checklist_occurrence_provenance_grouping_and_reissue`).

---

## 9. Calendar / Detail / Today Response Changes

- `OccurrenceCheckpointRuleOut`, `ScheduleOccurrenceSummaryOut`, `ScheduleOccurrenceDetailOut`, `CalendarCheckpointPreviewOut`, and `PmCalendarItemOut` expose `is_multi_checklist`, `checklist_sources_snapshot`, and per-checkpoint `checklist_template_*` provenance.
- `PmOccurrenceQueryService.get_calendar` filters occurrence checkpoints by `r.checklist_template_id == checklist_template_id` so multi-Checklist occurrences match filters for any included source Checklist (`Verified in source code` + `Existing test evidence`).

---

## 10. Reissue and Lifecycle Preservation

- `PmReconciliationService.reissue_cancelled_occurrence` copies `is_multi_checklist`, `checklist_sources_snapshot`, and all 5 per-rule source columns onto the replacement `ScheduleOccurrence` and `OccurrenceCheckpointRule` rows (`Existing test evidence`).
- Completion advancement (`advance_rules_for_occurrence_completion`), cancellation, retry, and Option A Skip (`skip_occurrence`) preserve their exact semantics and rule-ID scoping (`Verified in source code`).

---

## 11. Regression Test Commands and Exact Results

- **Ruff (`pm-scheduler`):**
  - `..\main-backend\.venv\Scripts\ruff.exe check app/modules/preventive_maintenance migrations/versions/0007_pm_occurrence_multi_checklist_snapshots.py tests/api/test_pm_stage_s1_occurrence_provenance.py` -> **All checks passed!**
- **Mypy (`pm-scheduler`):**
  - `..\main-backend\.venv\Scripts\mypy.exe app/modules/preventive_maintenance` -> **Success: no issues found in 25 source files**
- **Stage S1 + Unit + Assignment Rework + Phase 3 + Phase 4 Messaging Suites:**
  - `pytest tests/api/test_pm_stage_s1_occurrence_provenance.py tests/api/test_pm_assignment_rework_integration.py tests/api/test_pm_phase3_occurrences_and_calendar.py tests/api/test_pm_phase4_messaging_and_reconciliation.py tests/unit -q` -> **46 passed in 13.52s**
- **Known Date-Sensitive Test Note (`test_pm_phase4_skip_and_closeout.py`):**
  - In an earlier combined run, `test_skip_eligible_states_due_generation_failed_and_cancelled_and_rejects_invalid` failed on `assert summary.occurrences_created == 1` (`actual: 2`) due to wall-clock `skip` advancing a daily rule to `2026-12-11T00:00Z` while the test's hardcoded `eval_time` is `2026-12-11T12:00Z`.

---

## 12. Migration Verification

- Executed on `cmms_test`:
  - `alembic upgrade head` (`0006 -> 0007`)
  - `alembic downgrade 0006` (`0007 -> 0006`)
  - `alembic upgrade head` (`0006 -> 0007`)
  - `alembic current` -> `0007 (head)`
- `test_stage_s1_migration_0007_backfill_roundtrip_and_metadata_parity`: verified zero `remove_table`/`remove_column` diffs via `autogenerate.compare_metadata`.

---

## 13. Confirmation: Event Schemas and Core Work Orders Untouched

`Verified in source code`: Zero changes were made to `pm-scheduler/app/modules/preventive_maintenance/schemas/events.py`, `main-backend/`, or `web-frontend/`.

---

## 14. Confirmation: Assignment Activation Gate Remains Enabled

`Verified in source code`: `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE` in `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py` remains active and blocks multi-Checklist batch activation until Stages S2 and S3 are completed.

---

## 15. Remaining Work for Stage S2

- **Stage S2 (`main-backend`):** Add Core Migration `0036` (`is_multi_checklist`, `checklist_sources_snapshot` on `core.work_order_checklists`), update `WorkOrderChecklist` ORM/schemas, and update `WorkOrderService.create_from_pm_command` to validate multiple source `ChecklistTemplateVersion`s and per-checkpoint source provenance while keeping 1:1 `WorkOrderChecklist` per Work Order.

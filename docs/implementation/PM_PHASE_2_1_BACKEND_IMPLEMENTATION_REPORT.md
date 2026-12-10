# MaintOps — PM Phase 2.1 Backend Implementation & Closeout Report

**Title:** Backend Implementation & Closeout — Compulsory Checkpoint Consistency & Assignment-Level Evidence Policies  
**Project:** MaintOps — Generic CMMS Platform  
**Repository:** `D:\Thanseer\generic-cmms-platform`  
**Branch:** `feature/checklist-pm`  
**Base Commit (`HEAD`):** `1218ced`  
**Phase:** 2.1 (Backend Only)  
**Date:** 2026-12-09  
**Status:** Complete & Verified — Recommended for Phase 2.1 Acceptance (Stop Before Phase 3)

---

## 1. Verified Repository Branch, Commit & Working-Tree State

Verified live against the repository after all closeout corrections and test runs:

| Check | Verified Value |
|---|---|
| Active Git branch | `feature/checklist-pm` |
| Git `HEAD` commit | `1218ced` |
| Pre-existing working tree | Contains uncommitted accepted Phase 1, Phase 1 closeout, Phase 2, and Phase 2 closeout changes (all preserved intact; zero reverts, resets, or discards) |
| Core Alembic head & `cmms_test` current | `0032 (head)` |
| PM Scheduler Alembic head & `cmms_test` current | `0003 (head)` |
| Database used for verification | Isolated `cmms_test` exclusively (`generic_cmms` and `generic_cmms_v1` untouched) |
| Excluded directories check (`web-frontend`, `attachments`, `documents`, `work_orders`, `notification-service`) | 0 changes |

### Git Attribution Limitation (Pre-Existing Uncommitted Phase 1 & Phase 2 Work)

Because accepted Phase 1 and Phase 2 work was already uncommitted in the working tree on top of `HEAD` (`1218ced`), `git status -s` and `git diff --stat` reflect the **cumulative** diff of Phases 1, 2, and 2.1 relative to `1218ced`:
- Files newly introduced in Phases 1 and 2 appear as untracked (`??`) in `git status -s`, so Git alone cannot separate Phase 2.1 edits from earlier Phase 1/2 authoring inside those untracked files.
- `pm-scheduler/app/modules/preventive_maintenance/enums.py` was already tracked at `1218ced` and contains both Phase 2 and Phase 2.1 additions.
- Attribution of the exact Phase 2.1 file inventory in Section 2 is therefore reconciled directly against the verified Phase 2.1 implementation record and live file contents without inventing a clean Git baseline.

### Verbatim `git status -s` Output (Captured Immediately Prior to Writing This Report)

```text
 M deployments/docker-compose/local/docker-compose.yml
 M infrastructure/nginx/conf.d/default.conf
 M main-backend/app/api/router.py
 M main-backend/app/database/all_models.py
 M main-backend/app/modules/checklists/dependencies.py
 M main-backend/app/modules/checklists/enums.py
 M main-backend/app/modules/checklists/exceptions.py
 M main-backend/app/modules/checklists/models/__init__.py
 M main-backend/app/modules/checklists/repositories/__init__.py
 M main-backend/app/modules/checklists/router.py
 M main-backend/app/modules/checklists/schemas/__init__.py
 M main-backend/app/modules/checklists/services/__init__.py
 M main-backend/tests/api/test_inventory_stage_i1.py
 M main-backend/tests/api/test_inventory_stage_i2.py
 M main-backend/tests/api/test_inventory_stage_i3.py
 M main-backend/tests/api/test_inventory_stage_i4.py
 M main-backend/tests/conftest.py
 M pm-scheduler/app/api/router.py
 M pm-scheduler/app/core/config.py
 M pm-scheduler/app/core/exceptions.py
 M pm-scheduler/app/core/logging.py
 M pm-scheduler/app/database/base.py
 M pm-scheduler/app/database/session.py
 M pm-scheduler/app/main.py
 M pm-scheduler/app/modules/preventive_maintenance/dependencies.py
 M pm-scheduler/app/modules/preventive_maintenance/enums.py
 M pm-scheduler/app/modules/preventive_maintenance/exceptions.py
 M pm-scheduler/app/modules/preventive_maintenance/models/__init__.py
 M pm-scheduler/app/modules/preventive_maintenance/repositories/__init__.py
 M pm-scheduler/app/modules/preventive_maintenance/router.py
 M pm-scheduler/app/modules/preventive_maintenance/schemas/__init__.py
 M pm-scheduler/app/modules/preventive_maintenance/services/__init__.py
 M pm-scheduler/migrations/env.py
 M pm-scheduler/pyproject.toml
 M pm-scheduler/tests/conftest.py
?? docs/architecture/preventive-maintenance/
?? docs/implementation/
?? main-backend/app/modules/checklists/catalogue_seed_data.py
?? main-backend/app/modules/checklists/code_generator.py
?? main-backend/app/modules/checklists/internal_pm_router.py
?? main-backend/app/modules/checklists/models/catalogue.py
?? main-backend/app/modules/checklists/models/template.py
?? main-backend/app/modules/checklists/permissions.py
?? main-backend/app/modules/checklists/repositories/catalogue_repository.py
?? main-backend/app/modules/checklists/repositories/template_repository.py
?? main-backend/app/modules/checklists/schemas/catalogue.py
?? main-backend/app/modules/checklists/schemas/template.py
?? main-backend/app/modules/checklists/services/catalogue_service.py
?? main-backend/app/modules/checklists/services/template_service.py
?? main-backend/migrations/versions/0030_checklist_catalogue_and_templates.py
?? main-backend/migrations/versions/0031_pm_assignment_permissions.py
?? main-backend/migrations/versions/0032_pm_scoped_view_permissions.py
?? main-backend/tests/api/test_checklists_phase1_api.py
?? main-backend/tests/api/test_pm_internal_and_permissions_phase2.py
?? main-backend/tests/unit/test_checklists_phase1_catalogue_and_schemas.py
?? pm-scheduler/app/database/alembic_filters.py
?? pm-scheduler/app/database/all_models.py
?? pm-scheduler/app/integrations/core_domain/client.py
?? pm-scheduler/app/modules/preventive_maintenance/code_generator.py
?? pm-scheduler/app/modules/preventive_maintenance/models/assignment.py
?? pm-scheduler/app/modules/preventive_maintenance/repositories/assignment_repository.py
?? pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py
?? pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py
?? pm-scheduler/migrations/versions/0001_pm_assignment_batches_and_schedules.py
?? pm-scheduler/migrations/versions/0002_pm_batch_common_checkpoint_rules.py
?? pm-scheduler/migrations/versions/0003_pm_checkpoint_evidence_policies.py
?? pm-scheduler/tests/api/test_pm_phase2_integration.py
?? pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py
```

### Verbatim `git diff --stat` Output (Cumulative Tracked Files vs. `1218ced`)

```text
 .../docker-compose/local/docker-compose.yml        |  10 +-
 infrastructure/nginx/conf.d/default.conf           |  34 ++
 main-backend/app/api/router.py                     |   4 +
 main-backend/app/database/all_models.py            |   1 +
 .../app/modules/checklists/dependencies.py         |  36 +-
 main-backend/app/modules/checklists/enums.py       |  30 +-
 main-backend/app/modules/checklists/exceptions.py  | 102 +++-
 .../app/modules/checklists/models/__init__.py      |  24 +-
 .../modules/checklists/repositories/__init__.py    |  16 +-
 main-backend/app/modules/checklists/router.py      | 519 ++++++++++++++++++++-
 .../app/modules/checklists/schemas/__init__.py     |  60 ++-
 .../app/modules/checklists/services/__init__.py    |  18 +-
 main-backend/tests/api/test_inventory_stage_i1.py  |   4 +-
 main-backend/tests/api/test_inventory_stage_i2.py  |   4 +-
 main-backend/tests/api/test_inventory_stage_i3.py  |   6 +-
 main-backend/tests/api/test_inventory_stage_i4.py  |   4 +-
 main-backend/tests/conftest.py                     |  59 +++
 pm-scheduler/app/api/router.py                     |  49 +-
 pm-scheduler/app/core/config.py                    |  33 +-
 pm-scheduler/app/core/exceptions.py                | 102 +++-
 pm-scheduler/app/core/logging.py                   |  68 ++-
 pm-scheduler/app/database/base.py                  |   2 +-
 pm-scheduler/app/database/session.py               | 105 ++++-
 pm-scheduler/app/main.py                           |  52 ++-
 .../modules/preventive_maintenance/dependencies.py |  37 +-
 .../app/modules/preventive_maintenance/enums.py    |  90 +++-
 .../modules/preventive_maintenance/exceptions.py   |  42 +-
 .../preventive_maintenance/models/__init__.py      |  20 +-
 .../repositories/__init__.py                       |  10 +-
 .../app/modules/preventive_maintenance/router.py   | 239 +++++++++-
 .../preventive_maintenance/schemas/__init__.py     |  42 +-
 .../preventive_maintenance/services/__init__.py    |  10 +-
 pm-scheduler/migrations/env.py                     |  42 +-
 pm-scheduler/pyproject.toml                        |  22 +-
 pm-scheduler/tests/conftest.py                     | 107 ++++-
 35 files changed, 1938 insertions(+), 65 deletions(-)
```

---

## 2. Exact Phase 2.1 File Inventory (Created, Modified, Deleted)

### Created in Phase 2.1 (2 files)
1. `pm-scheduler/migrations/versions/0003_pm_checkpoint_evidence_policies.py` — Additive PM migration `0003` (`down_revision = "0002"`).
2. `docs/implementation/PM_PHASE_2_1_BACKEND_IMPLEMENTATION_REPORT.md` — Canonical Phase 2.1 backend implementation and closeout report.

### Modified in Phase 2.1 (11 files)
1. `pm-scheduler/app/modules/preventive_maintenance/enums.py` *(tracked at `1218ced`; also holds uncommitted Phase 2 additions)* — Added `EvidencePolicy(str, Enum)` (`DISABLED`, `OPTIONAL`, `REQUIRED`).
2. `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py` *(untracked from uncommitted Phase 2)* — Added `photo_evidence_policy`, `video_evidence_policy`, and `document_evidence_policy` columns (`VARCHAR(16) NOT NULL DEFAULT 'DISABLED'`) plus 3 `CHECK` constraints to both `ScheduleCheckpointRule` and `AssignmentBatchCheckpointRule`.
3. `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py` *(untracked from uncommitted Phase 2)* — Added the 3 evidence policy fields defaulting to `EvidencePolicy.DISABLED` on `CheckpointRuleConfigInput` (`extra="forbid"`), and exposed them on `AssignmentBatchCheckpointRuleOut`, `ScheduleCheckpointRuleOut`, and `CheckpointRuleValidationOut` (plus `is_required_snapshot` on `CheckpointRuleValidationOut`).
4. `pm-scheduler/app/modules/preventive_maintenance/repositories/assignment_repository.py` *(untracked from uncommitted Phase 2; fixed during closeout)* — Added `.noload(AssignmentBatchAsset.pm_schedule)` in `get_batch_by_id` to prevent a `PYTHONHASHSEED`-dependent async `MissingGreenlet` interaction where `batch_assets.pm_schedule` (`lazy="selectin"`) could reload `PmSchedule` without `checkpoint_rules`.
5. `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py` *(untracked from uncommitted Phase 2)* — Added `VALID_EVIDENCE_POLICIES`, 7-field `RuleSignature`, `RULE_SIGNATURE_FIELD_NAMES`, `_rule_signature(...)`, `model_fields_set`-aware `_resolve_checkpoint_rules(...)` (`D1`), uniform 7-field batch-to-asset propagation, and decoupled 7-field consistency comparison + structured `inconsistencies` diagnostics in `_evaluate_batch_against_core(...)` and `activate_assignment_batch(...)`.
6. `main-backend/app/modules/checklists/services/template_service.py` *(untracked from uncommitted Phase 1)* — Added `"is_required": new_cp.is_required` to `add_checkpoint_to_draft_group` audit metadata (`checklists.template_checkpoint.added`).
7. `main-backend/tests/unit/test_checklists_phase1_catalogue_and_schemas.py` *(untracked from uncommitted Phase 1)* — Added `"evidence"` to `FORBIDDEN_FIELD_TOKENS` and verified Core checklist write schemas reject `photo_evidence_policy`, `video_evidence_policy`, and `document_evidence_policy`.
8. `main-backend/tests/api/test_checklists_phase1_api.py` *(untracked from uncommitted Phase 1)* — Added assertions verifying `is_required` (`True` & `False`) survives publish, preview, `create_draft_from_published` clone, and is logged in `core.audit_logs`.
9. `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py` *(untracked from uncommitted Phase 2)* — Added an `is_required=False` checkpoint and verified `POST /internal/pm/validate-assignment` exports both `True` and `False` in `PmCheckpointSnapshotOut`.
10. `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py` *(untracked from uncommitted Phase 2)* — Added `test_evidence_policy_enum_defaults_validation_and_forbid_extra` and `test_seven_field_consistency_evaluator_detects_frequency_type_mismatch`.
11. `pm-scheduler/tests/api/test_pm_phase2_integration.py` *(untracked from uncommitted Phase 2)* — Expanded migration `0003` legacy-data round-trip, single-asset/multi-asset 7-field propagation, `D1` draft-update policy preservation, all 6 persistable drift dimensions (`interval_value`, `interval_unit`, `is_required_snapshot`, `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`), and live PostgreSQL `CHECK`-constraint verification for `frequency_type`.

### Deleted
- **0 baseline or Phase 1/2 files deleted.**
- Temporary draft filename `docs/implementation/PM_PHASE_2_1A_BACKEND_IMPLEMENTATION_REPORT.md` (created earlier within Phase 2.1) was removed and superseded by this canonical report (`docs/implementation/PM_PHASE_2_1_BACKEND_IMPLEMENTATION_REPORT.md`) so no competing final reports remain. The separate read-only audit report (`docs/implementation/PM_PHASE_2_1_READ_ONLY_AUDIT.md`) is preserved intact.

---

## 3. Migration Chain & Current Schema Heads

### Core Backend (`main-backend`, `public.alembic_version`)
- **Linear Chain:** `... -> 0029 -> 0030 -> 0031 -> 0032 (head)`
- **Phase 2.1 Core Migrations Added:** None (zero Core schema changes required).
- **Immutability Confirmed:** Historical migrations `0001`–`0032` (including `0030`, `0031`, and `0032`) are completely unchanged.

### PM Scheduler (`pm-scheduler`, `public.alembic_version_pm`)
- **Linear Chain:** `0001 -> 0002 -> 0003 (head)`
  - `0001_pm_assignment_batches_and_schedules.py` (unchanged)
  - `0002_pm_batch_common_checkpoint_rules.py` (unchanged)
  - `0003_pm_checkpoint_evidence_policies.py` (`revision = "0003"`, `down_revision = "0002"`, new in Phase 2.1)
- **Schema Isolation:** Strictly touches only schema `pm` (`pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules`); zero cross-service foreign keys to `core.*`, `inventory.*`, or `notifications.*`.

---

## 4. Evidence-Policy Model, Schema & API Implementation Status

### Database Columns & Constraints (Migration `0003`)

| Table (`pm` schema) | Column | Type | Nullability | Server Default | Check Constraint (`IN ('DISABLED', 'OPTIONAL', 'REQUIRED')`) |
|---|---|---|---|---|---|
| `pm.assignment_batch_checkpoint_rules` | `photo_evidence_policy` | `VARCHAR(16)` | `NOT NULL` | `'DISABLED'` | `ck_assignment_batch_checkpoint_rules_photo_evidence_policy_valid` |
| `pm.assignment_batch_checkpoint_rules` | `video_evidence_policy` | `VARCHAR(16)` | `NOT NULL` | `'DISABLED'` | `ck_assignment_batch_checkpoint_rules_video_evidence_policy_valid` |
| `pm.assignment_batch_checkpoint_rules` | `document_evidence_policy` | `VARCHAR(16)` | `NOT NULL` | `'DISABLED'` | `ck_assignment_batch_checkpoint_rules_document_evidence_policy_valid` |
| `pm.schedule_checkpoint_rules` | `photo_evidence_policy` | `VARCHAR(16)` | `NOT NULL` | `'DISABLED'` | `ck_schedule_checkpoint_rules_photo_evidence_policy_valid` |
| `pm.schedule_checkpoint_rules` | `video_evidence_policy` | `VARCHAR(16)` | `NOT NULL` | `'DISABLED'` | `ck_schedule_checkpoint_rules_video_evidence_policy_valid` |
| `pm.schedule_checkpoint_rules` | `document_evidence_policy` | `VARCHAR(16)` | `NOT NULL` | `'DISABLED'` | `ck_schedule_checkpoint_rules_document_evidence_policy_valid` |

- Zero evidence-policy columns or fields exist in Core checklist catalogue or reusable checklist template tables/schemas.

### Enum & Pydantic Contracts
- `EvidencePolicy` (`enums.py`): strictly `DISABLED`, `OPTIONAL`, `REQUIRED`.
- `CheckpointRuleConfigInput` (`schemas/assignment.py`, `extra="forbid"`): accepts optional `photo_evidence_policy`, `video_evidence_policy`, and `document_evidence_policy` defaulting to `EvidencePolicy.DISABLED`. Rejects unsupported strings (e.g. `"MANDATORY"`) and unknown extra fields with HTTP `422`.
- `AssignmentBatchCheckpointRuleOut`, `ScheduleCheckpointRuleOut`, and `CheckpointRuleValidationOut` return all three evidence-policy fields; `CheckpointRuleValidationOut` also returns `is_required_snapshot`.
- **Update Preservation (`D1`):** `_resolve_checkpoint_rules(...)` uses `rule_input.model_fields_set` so `POST /api/v1/pm/assignments` and newly added checkpoints default omitted fields to `DISABLED`, whereas `PUT /api/v1/pm/assignments/{batch_id}` preserves existing configured policies on retained checkpoints when omitted while applying explicitly supplied values (including explicit `"DISABLED"`).

---

## 5. Batch-to-Asset Propagation Verification

- **Authoritative Batch Configuration:** `pm.assignment_batch_checkpoint_rules` stores one shared rule per selected checkpoint for the Assignment Batch (`1` primary `TECHNICIAN` or `TEAM`, `N` selected assets).
- **Uniform Per-Asset Expansion:** `create_assignment_batch` and `update_assignment_batch` atomically instantiate/synchronize identical 7-field `pm.schedule_checkpoint_rules` copies onto each asset's independent `pm.pm_schedules` row.
- **No Per-Asset Overrides in V1:** Per-asset frequency or evidence-policy overrides (`assets: [...]`) remain rejected with HTTP `422`.
- **Verified in Integration Tests:**
  - Single-asset batch with omitted evidence fields defaults to `DISABLED` and propagates both `is_required_snapshot = True` and `False`.
  - 3-asset batch with mixed policies creates `3` batch rule rows and `9` identical schedule rule rows (`3` per asset), preserving per-asset IANA timezones independently.
  - Draft `PUT` updates synchronize policy preservation, explicit overrides, explicit `DISABLED` resets, checkpoint add/remove, and asset add/remove atomically with zero duplicate rows; invalid updates roll back cleanly with zero drift.

---

## 6. Seven-Field Activation Consistency Verification

`_evaluate_batch_against_core(...)` compares every child asset schedule's checkpoint rules against the authoritative batch rules using the canonical 7-field `RuleSignature`:

```python
RULE_SIGNATURE_FIELD_NAMES = (
    "frequency_type",
    "interval_value",
    "interval_unit",
    "is_required_snapshot",
    "photo_evidence_policy",
    "video_evidence_policy",
    "document_evidence_policy",
)
```

- Any missing/extra checkpoint or mismatch on **any** of the 7 fields marks the asset inconsistent, sets `can_activate_all = False` and `can_partially_activate = False` on `POST /api/v1/pm/assignments/{batch_id}/validate`, and blocks `POST /api/v1/pm/assignments/{batch_id}/activate` (both default all-or-nothing and `allow_partial_activation = True`) with HTTP `409` (`error = "PM_ASSIGNMENT_RULE_INCONSISTENCY"`).
- Error diagnostics under `detail` report `inconsistent_asset_ids`, `batch_checkpoint_rule_count`, and structured `inconsistencies` (`asset_id`, `template_checkpoint_id`, `checkpoint_code`, `mismatched_fields`) without exposing sensitive data.
- **Preserved Activation Guarantees:** `SELECT ... FOR UPDATE` row locking, Core live revalidation, all-or-nothing activation, approved partial activation for otherwise eligible (non-inconsistent) assets, idempotent reactivation, and atomic transaction/error handling are fully preserved.

---

## 7. Explicit `interval_unit` & `frequency_type` Verification Results

### A. `interval_unit` Mismatch — Verified via Live Persisted-Drift Integration Test
- **Mechanism:** Both `pm.assignment_batch_checkpoint_rules` and `pm.schedule_checkpoint_rules` allow valid values `IN ('DAY', 'WEEK', 'MONTH', 'YEAR')`, so a persisted mismatch between batch and schedule rows is possible if child rows drift directly in storage.
- **Test Added & Executed (`test_pm_phase2_integration.py`):**
  - Batch configured with `interval_value = 7`, `interval_unit = 'DAY'`.
  - Direct SQL drift applied to Machine B's schedule rule: `UPDATE pm.schedule_checkpoint_rules SET interval_unit = 'WEEK' WHERE pm_schedule_id = :sid;`.
  - Verified `POST /api/v1/pm/assignments/{batch_id}/validate` returns `can_activate_all = False` and `can_partially_activate = False`.
  - Verified `POST /api/v1/pm/assignments/{batch_id}/activate` (both default and `allow_partial_activation = True`) returns HTTP `409` with `error = "PM_ASSIGNMENT_RULE_INCONSISTENCY"`, `asset_b` in `detail.inconsistent_asset_ids`, and `detail.inconsistencies[0]` containing `asset_id = asset_b`, `template_checkpoint_id = cp_lube`, and `"interval_unit"` in `mismatched_fields`.
  - Restoring `interval_unit = 'DAY'` clears the inconsistency and allows concurrent activation to succeed.

### B. `frequency_type` Mismatch — Verified via PostgreSQL Constraint Proof AND In-Memory 7-Field Evaluator Unit Test
- **Why a Persisted `frequency_type` Mismatch Cannot Occur in V1:**
  1. **Domain Enum (`enums.py`):** `FrequencyType` defines only `TIME_BASED = "TIME_BASED"`.
  2. **API Schema (`schemas/assignment.py`):** `CheckpointRuleConfigInput.frequency_type` accepts only `FrequencyType.TIME_BASED`; `USAGE_BASED` and `CONDITION_BASED` are rejected with HTTP `422`.
  3. **ORM & PostgreSQL `CHECK` Constraints (Migrations `0001` & `0002`):**
     - `pm.schedule_checkpoint_rules`: `NOT NULL` + `CHECK (frequency_type = 'TIME_BASED')` (defined in `0001_pm_assignment_batches_and_schedules.py` as `ck_schedule_checkpoint_rules_frequency_type_time_based_only`, stored in PostgreSQL under the 63-char truncated constraint identifier).
     - `pm.assignment_batch_checkpoint_rules`: `NOT NULL` + `CHECK (frequency_type = 'TIME_BASED')` (defined in `0002_pm_batch_common_checkpoint_rules.py` as `ck_assignment_batch_cp_rules_frequency_type_time_based_only`).
- **Live PostgreSQL Verification (`test_pm_phase2_integration.py`):**
  - Executed `UPDATE pm.schedule_checkpoint_rules SET frequency_type = 'USAGE_BASED'` and `UPDATE pm.assignment_batch_checkpoint_rules SET frequency_type = 'CONDITION_BASED'` directly against `cmms_test`. Both raised `sqlalchemy.exc.IntegrityError` (`psycopg.errors.CheckViolation: ... violates check constraint`), empirically proving that no persisted `frequency_type` mismatch can exist in V1 without dropping database constraints.
- **Defense-in-Depth 7-Field Evaluator Verification (`test_pm_phase2_schemas_and_isolation.py`):**
  - Preserved `frequency_type` in `RULE_SIGNATURE_FIELD_NAMES` and `_rule_signature(...)` and decoupled the batch-to-schedule signature comparison in `_evaluate_batch_against_core(...)` so `mismatched_fields` is always populated even when a field fails validity checks.
  - Added `test_seven_field_consistency_evaluator_detects_frequency_type_mismatch`, invoking `PmAssignmentService._evaluate_batch_against_core(...)` with an in-memory batch rule (`TIME_BASED`) and schedule rule (`USAGE_BASED`), verifying `reports[0].eligible is False`, `inconsistent_asset_ids == [asset_id]`, and `inconsistent_details[0]["mismatched_fields"] == ["frequency_type"]`.

### Complete 7-Field Coverage Matrix

| # | Signature Field | Verification Type | Result |
|---|---|---|---|
| 1 | `frequency_type` | Live PG `CheckViolation` proof (both tables) + unit test of `_evaluate_batch_against_core` | **PASS** |
| 2 | `interval_value` | Live persisted DB drift -> `validate` + `activate` (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`) | **PASS** |
| 3 | `interval_unit` | Live persisted DB drift (`DAY` vs `WEEK`) -> `validate` + `activate` (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`) | **PASS** |
| 4 | `is_required_snapshot` | Live persisted DB drift (`TRUE` vs `FALSE`) -> `validate` + `activate` (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`) | **PASS** |
| 5 | `photo_evidence_policy` | Live persisted DB drift (`REQUIRED` vs `OPTIONAL`) -> `validate` + `activate` (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`) | **PASS** |
| 6 | `video_evidence_policy` | Live persisted DB drift (`DISABLED` vs `REQUIRED`) -> `validate` + `activate` (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`) | **PASS** |
| 7 | `document_evidence_policy` | Live persisted DB drift (`OPTIONAL` vs `DISABLED`) -> `validate` + `activate` (`409 PM_ASSIGNMENT_RULE_INCONSISTENCY`) | **PASS** |

---

## 8. Fresh Automated Test Execution Summary

All commands below were executed fresh after the final closeout edit against isolated `cmms_test`:

| Suite | Exact Command | Passed | Failed | Skipped | Duration |
|---|---|---:|---:|---:|---:|
| **PM Scheduler (Unit + API + Integration + Migration `0003`)** | `Set-Location 'd:\Thanseer\generic-cmms-platform\pm-scheduler'; $env:PYTHONPATH='.'; $env:POSTGRES_DB='cmms_test'; & 'd:\Thanseer\generic-cmms-platform\main-backend\.venv\Scripts\pytest.exe' tests -v` | **12** | **0** | **0** | **3.25s** |
| **Core Backend (PM Phase 2 Internal/Permissions + Checklist Phase 1 Unit & API + Audit)** | `Set-Location 'd:\Thanseer\generic-cmms-platform\main-backend'; & '.\.venv\Scripts\pytest.exe' tests/api/test_pm_internal_and_permissions_phase2.py tests/unit/test_checklists_phase1_catalogue_and_schemas.py tests/api/test_checklists_phase1_api.py -v` | **29** | **0** | **0** | **14.98s** |
| **Core Backend Regression (Inventory Stages I-1 to I-4)** | `Set-Location 'd:\Thanseer\generic-cmms-platform\main-backend'; & '.\.venv\Scripts\pytest.exe' tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -q` | **24** | **0** | **0** | **29.07s** |
| **Total Fresh Run** | — | **65** | **0** | **0** | **47.30s** |

---

## 9. Migration Upgrade / Downgrade Verification

Verified on `cmms_test` via `test_health_endpoints_and_pm_migration_0003_isolation_roundtrip` and Alembic CLI:
1. **Legacy `0002 -> 0003` Upgrade & Backfill:** Downgraded `0003 -> 0002`, confirmed 0 evidence columns, inserted Phase 2 (rev `0002`) rows into `pm.assignment_batches`, `pm.assignment_batch_checkpoint_rules`, `pm.pm_schedules`, and `pm.schedule_checkpoint_rules`, upgraded `0002 -> 0003`, and confirmed legacy rows survived intact with `('DISABLED', 'DISABLED', 'DISABLED')` on both rule tables.
2. **Full Isolated Round-Trip:** Downgraded `0003 -> 0002 -> 0001 -> base` (verified `pm` schema had `0` tables while Core `public.alembic_version` remained `0032` and `core.checklist_templates` remained intact), upgraded `base -> head` (`0003`, `5` `pm.*` tables, `6` evidence columns), and confirmed `autogenerate.compare_metadata` with `pm`-only filters emitted **zero `remove_table` diffs**.

---

## 10. Static Analysis & OpenAPI Verification Results (Fresh Run)

| Check | Service | Exact Command | Result |
|---|---|---|---|
| **Ruff** | `pm-scheduler` | `ruff check app tests migrations` | `All checks passed!` (0 errors) |
| **Mypy** | `pm-scheduler` | `mypy --follow-imports=silent app` | `Success: no issues found in 61 source files` |
| **Alembic Heads / Current** | `pm-scheduler` | `alembic heads` & `alembic current` (`POSTGRES_DB=cmms_test`) | `0003 (head)` / `0003 (head)` |
| **OpenAPI Contract** | `pm-scheduler` | `create_app().openapi()` contract verification script | `OPENAPI_OK paths= 10`; `EvidencePolicy` (`DISABLED`/`OPTIONAL`/`REQUIRED`) present on `CheckpointRuleConfigInput`, `AssignmentBatchCheckpointRuleOut`, `ScheduleCheckpointRuleOut`, `CheckpointRuleValidationOut`; `is_required_snapshot` present on `CheckpointRuleValidationOut`; zero Phase 3/calendar/occurrence/WO routes |
| **Ruff** | `main-backend` | `ruff check app/modules/checklists app/api/router.py tests/api/test_pm_internal_and_permissions_phase2.py tests/api/test_checklists_phase1_api.py tests/unit/test_checklists_phase1_catalogue_and_schemas.py` | `All checks passed!` (0 errors) |
| **Mypy** | `main-backend` | `mypy --follow-imports=silent app/modules/checklists app/api/router.py` | `Success: no issues found in 23 source files` |
| **Alembic Heads / Current** | `main-backend` | `alembic heads` & `alembic current` (`POSTGRES_DB=cmms_test`) | `0032 (head)` / `0032 (head)` |

---

## 11. Authorization, Backward Compatibility & Data-Integrity Evidence

- **Core-Authoritative Authorization:** Preserved `POST /internal/pm/authorize` and `POST /internal/pm/validate-assignment` (`X-Internal-Service-Key` + forwarded Bearer JWT). Cross-organization access returns `404`, technician assigned/team visibility is enforced (`200`/`404`), technician mutation attempts return `403`, and supervisor location-scoped visibility filters schedules strictly to permitted assets (`200` scoped / `403` out-of-scope).
- **Backward Compatibility:** Callers omitting evidence-policy fields in `checkpoint_rules` continue to succeed (`201`/`200`): new checkpoints default to `DISABLED`, and draft `PUT` updates preserve previously configured policies on retained checkpoints when omitted (`D1`).
- **Data Integrity & Audit:** Enforced across Pydantic (`extra="forbid"`, strict enums), service layer (atomic transactions, 7-field activation consistency guard, `SELECT ... FOR UPDATE`), PostgreSQL (`NOT NULL`, `DEFAULT 'DISABLED'`, `CHECK` constraints), and Core `core.audit_logs` (`"is_required"` recorded on `checklists.template_checkpoint.added`).
- **Async Session Reliability Fix:** Eliminated a latent `PYTHONHASHSEED`-dependent `MissingGreenlet` in `PmAssignmentRepository.get_batch_by_id` via `.noload(AssignmentBatchAsset.pm_schedule)`.

---

## 12. Approved Phase Sequence & Responsibility Boundaries

Under the approved MaintOps PM delivery sequence (superseding older draft sequencing):

| Phase | Approved Scope & Responsibilities |
|---|---|
| **Phase 2.1 (Current)** | **Backend only** — compulsory checkpoint consistency (`is_required_snapshot`), Core audit metadata, and assignment-level Photo/Video/Document evidence policies with uniform batch-to-asset propagation and 7-field activation consistency |
| **Phase 3 (Next)** | **Backend only** — durable Time Based recurrence evaluator and PM occurrences |
| **Phase 4** | **Backend only** — Core Work Order integration |
| **Phase 5** | **Checklist Execution backend + Technician Web frontend** (developed concurrently after API contracts are agreed). Owns runtime `D4` enforcement: compulsory checkpoint answer validation (`BOOLEAN false` and `NUMERIC 0` are valid answers; empty/missing rejected), required Photo/Video/Document evidence enforcement whenever a checkpoint is answered, and no evidence requirement when an optional checkpoint is skipped |
| **Phase 6** | **Planner frontend** — Checklist Builder (including compulsory checkpoint toggle), Assignment Wizard (including batch-level evidence policy configuration), Calendar/Agenda, and Submission History |
| **Phase 7** | **Hardening, observability, and rollout** |

There is **no separate Phase 2.1B frontend phase**. All frontend screens remain cleanly deferred to Phase 5 (Technician Web) and Phase 6 (Planner Frontend).

---

## 13. Deferred Decision `D3` — Video Storage Architecture

- Actual video storage architecture (video MIME types, magic-byte validation, HTTP Range streaming, PostgreSQL `BYTEA` vs. external object storage, and Nginx upload limits) remains explicitly deferred and **must be decided before Phase 5 implementation begins**.
- Existing shared file-storage modules (`attachments/`, `documents/`) were not modified or duplicated in Phase 2.1.

---

## 14. Known Gaps & Unrelated Pre-Existing Failures

1. **Known Unrelated Pre-Existing Core Test Failures (Unchanged, Not Concealed):**
   - `main-backend/tests/api/test_authorization_matrix.py::test_department_authorization_matrix` and `main-backend/tests/api/test_m7_security_regressions.py::test_resource_scope_tenant_isolation` reference `/api/v1/departments`, which was removed prior to Phase 1 in migration `0029`. They remain untouched and out of Phase 2.1 scope.
2. **Benign Alembic Config Warning:**
   - Existing `alembic.ini` files emit `DeprecationWarning: No path_separator found in configuration` during migration round-trip runs; left untouched as out of scope.
3. **Uncommitted Cumulative Branch History:**
   - Phases 1, 2, and 2.1 currently sit together as uncommitted changes on branch `feature/checklist-pm` above `1218ced` pending owner review/commit strategy.

---

## 15. Final Phase 2.1 Acceptance Recommendation

**Recommendation: ACCEPT Phase 2.1 (Backend).**

All Phase 2.1 backend requirements, closeout corrections, and verification gates are satisfied with fresh, green post-edit results:
- All 7 activation-consistency fields (`frequency_type`, `interval_value`, `interval_unit`, `is_required_snapshot`, `photo_evidence_policy`, `video_evidence_policy`, `document_evidence_policy`) are verified end-to-end.
- `65/65` fresh tests pass (`12` PM Scheduler + `29` Core Checklist/PM + `24` Core Inventory regression), `0` Ruff errors, `0` Mypy errors, clean OpenAPI contracts, and verified linear migration heads (`0032` Core, `0003` PM).
- Zero frontend, shared file-storage, Work Order, notification, historical migration, or Phase 3+ files were modified.

**Stop Condition Observed:** Implementation is stopped here for ChatGPT and owner architectural review. **Phase 3 (Durable Time Based evaluator and PM occurrences)** will begin only after Phase 2.1 is explicitly accepted.

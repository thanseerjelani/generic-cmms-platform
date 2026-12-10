# MaintOps — Stage S2 Implementation Report
## Core Work Order Multi-Checklist Snapshot and Source Validation

**Project:** MaintOps — Generic CMMS Platform  
**Branch:** `feature/checklist-pm`  
**Base Commit (`HEAD`):** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`  
**Scope:** `main-backend` — Core Work Orders only  
**Core Migration:** `0036_wo_multi_checklist_sources_snapshot.py` (`0036 (head)` on `cmms_test`; `generic_cmms_v1` untouched at `0035`)  
**PM Scheduler Migration:** `0007` (unchanged in Stage S2)  
**Status:** Complete & Verified — Stopped before Stage S3 for Owner Review

---

## 1. Executive Summary

Stage S2 extends the Core Work Order engine (`main-backend/app/modules/work_orders`) to support **one PM Work Order** containing **checkpoints from multiple published Checklist versions**, while preserving:

- The strict **one Work Order per asset PM occurrence** rule (`work_type = PM`, `source_type = PM_OCCURRENCE`).
- Full backward compatibility for existing single-Checklist Work Orders, historical Work Order snapshots, and the existing Phase 4 RabbitMQ `PmWorkOrderCreateRequestedV1Payload` event contract.
- Strict service boundaries: **zero** changes to `pm-scheduler/`, `web-frontend/`, `main-backend/app/events/schemas.py`, or historical migrations (`0001`–`0035`), and the Assignment multi-Checklist activation gate remains enabled until Stage S3.

---

## 2. Verified Repository & Migration Baseline

- **Branch:** `feature/checklist-pm`
- **HEAD:** `1218cedfce6600fa5d888f91a7520b0fa4167a8e`
- **Core Alembic Head (`cmms_test`):** `0036 (head)` (`down_revision = "0035"`)
- **PM Scheduler Alembic Head (`cmms_test`):** `0007 (head)` (untouched in Stage S2)
- **Protected Databases:** `generic_cmms` and `generic_cmms_v1` were never written to (`main-backend/.env` target remains at `0035`).

---

## 3. Database Schema & Migration `0036`

**File:** `main-backend/migrations/versions/0036_wo_multi_checklist_sources_snapshot.py`  
**Revision:** `0036` (`down_revision = "0035"`)

### Additive Columns on `core.work_order_checklists`
1. `is_multi_checklist` — `BOOLEAN NOT NULL DEFAULT FALSE` (`server_default=text("FALSE")`)
2. `checklist_sources_snapshot` — `JSONB NOT NULL DEFAULT '[]'::jsonb` (`server_default=text("'[]'::jsonb")`)

### Historical Backfill
- Existing `core.work_order_checklists` rows with empty `checklist_sources_snapshot` (`jsonb_array_length(checklist_sources_snapshot) = 0`) are deterministically backfilled on upgrade with a 1-element array built from their existing `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, and `version_number_snapshot`.
- `downgrade()` cleanly drops `checklist_sources_snapshot` and `is_multi_checklist`.
- Verified round-trip (`upgrade head` -> `downgrade 0035` -> `upgrade head`) and Alembic `compare_metadata` parity (0 schema drifts).

---

## 4. ORM, Schemas & Serialization Updates

### 4.1 ORM (`main-backend/app/modules/work_orders/models/work_order.py`)
- Added `is_multi_checklist: Mapped[bool]` and `checklist_sources_snapshot: Mapped[list[dict[str, Any]]]` to `WorkOrderChecklist`.
- Preserved primary/summary `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, and `version_number_snapshot` columns for single-source and primary-source compatibility.

### 4.2 Schemas (`main-backend/app/modules/work_orders/schemas/work_order.py` & `__init__.py`)
- Added `WorkOrderChecklistSourceOut`:
  - `checklist_template_id`, `checklist_template_version_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `version_number_snapshot`, `checkpoint_count`
- Updated `WorkOrderChecklistOut`:
  - Added `is_multi_checklist: bool = False` and `checklist_sources_snapshot: list[WorkOrderChecklistSourceOut] = []`.
  - Added a `@model_validator(mode="after")` fallback so any historical serialized payload without `checklist_sources_snapshot` automatically synthesizes the single-source array from the top-level template/version snapshot fields.
- Added typed Stage S2 normalization contracts (ready for Stage S3 RabbitMQ consumer wiring):
  - `NormalizedChecklistSourceInput`
  - `NormalizedCheckpointRuleInput`
  - `NormalizedPmChecklistInput`
  - `ValidatedPmChecklistSnapshot`

---

## 5. Multi-Checklist Validation & Snapshot Persistence (`WorkOrderService`)

**File:** `main-backend/app/modules/work_orders/service.py`

### 5.1 `validate_and_normalize_pm_checklist_bundle(...)`
Validates a `NormalizedPmChecklistInput` bundle against live Core `core.checklist_templates`, `core.checklist_template_versions`, and `core.checklist_template_checkpoints`:
1. Requires non-empty `sources` and `checkpoint_rules` (`PmWorkOrderGenerationRejectedError` on empty).
2. Rejects duplicate `checklist_template_version_id` entries in `sources` (`DUPLICATE_CHECKLIST_SOURCE`).
3. Loads all referenced `ChecklistTemplateVersion` records with their parent `ChecklistTemplate` and `checkpoints` in a single batch query, enforcing:
   - `organization_id` ownership (`CHECKLIST_VERSION_NOT_FOUND` on missing or cross-org version).
   - `version.state == TemplateVersionState.PUBLISHED.value` (`CHECKLIST_VERSION_NOT_PUBLISHED`).
   - `version.template_id == source.checklist_template_id` (`CHECKLIST_TEMPLATE_VERSION_MISMATCH`).
   - Optional supplied metadata (`checklist_template_code`, `checklist_template_name`, `version_number`) must match authoritative Core records (`CONFLICTING_CHECKLIST_SOURCE_METADATA`).
4. Validates every checkpoint rule:
   - Rejects duplicate checkpoint identity `(checklist_template_version_id, template_checkpoint_id)` (`DUPLICATE_CHECKPOINT_IDENTITY`).
   - Verifies the checkpoint's declared `checklist_template_version_id` is in the bundle `sources` and matches `checklist_template_id` (`CHECKPOINT_SOURCE_NOT_IN_SOURCES`).
   - Verifies `template_checkpoint_id` belongs to that `ChecklistTemplateVersion` (`CHECKPOINT_NOT_FOUND_IN_VERSION`).
   - Verifies `response_type` matches the published checkpoint's `response_type` (`INVALID_RESPONSE_TYPE_SNAPSHOT`).
5. Computes deterministic `is_multi_checklist = len(sources) > 1`, ordered `checklist_sources_snapshot` (with per-source `checkpoint_count`), and enriched `checkpoint_rules_snapshot` carrying per-checkpoint provenance (`checklist_template_id`, `checklist_template_code_snapshot`, `checklist_template_name_snapshot`, `checklist_template_version_id`, `version_number_snapshot`, `template_checkpoint_id`, `checkpoint_code`, `prompt`, `response_type`, `is_required`, `display_order`, `interval_value`, `interval_unit`, `rule_due_at`, and evidence policies).

### 5.2 `create_from_pm_occurrence(...)`
- Accepts an optional `normalized_checklist: NormalizedPmChecklistInput | None = None` parameter alongside the existing `PmWorkOrderCreateRequestedV1Payload`.
- When `normalized_checklist` is omitted (existing Phase 4 single-Checklist caller path), `_bundle_from_legacy_pm_command(payload)` builds a 1-source `NormalizedPmChecklistInput` so both single-source and multi-source paths flow through the same validation and snapshot builder.
- Persists `is_multi_checklist`, `checklist_sources_snapshot`, and `checkpoint_rules_snapshot` on `WorkOrderChecklist`.
- Formats Work Order title cleanly: `PM: {asset.name} — {primary_checklist_name}` for single-Checklist, or `PM: {asset.name} — {primary_checklist_name} (+N more)` for multi-Checklist.

---

## 6. Files Changed / Added in Stage S2

### Core Production Files
- `main-backend/migrations/versions/0036_wo_multi_checklist_sources_snapshot.py` *(new)*
- `main-backend/app/modules/work_orders/models/work_order.py` *(modified)*
- `main-backend/app/modules/work_orders/schemas/work_order.py` *(modified)*
- `main-backend/app/modules/work_orders/schemas/__init__.py` *(modified)*
- `main-backend/app/modules/work_orders/service.py` *(modified)*

### Tests & Documentation
- `main-backend/tests/api/test_work_orders_stage_s2_multi_checklist.py` *(new)*
- `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py` *(modified: updated expected head assertion `0035` -> `0036`)*
- `main-backend/tests/api/test_checklists_rework_api.py` *(modified: updated expected head assertion `0035` -> `0036`)*
- `docs/implementation/CORE_WORK_ORDER_MULTI_CHECKLIST_STAGE_S2_REPORT.md` *(new)*

### Explicitly Untouched Boundaries
- `pm-scheduler/` — zero Stage S2 edits
- `web-frontend/` — zero Stage S2 edits
- `main-backend/app/events/schemas.py` — zero Stage S2 edits
- Historical Core migrations `0001`–`0035` — zero edits

---

## 7. Verification Evidence (All Executed Against `cmms_test`)

1. **Stage S2 + Phase 4 Work Order Tests:**
   - Command:
     `pytest tests\api\test_work_orders_stage_s2_multi_checklist.py tests\api\test_work_orders_phase4.py -k "not test_core_migration_0034_roundtrip_and_metadata_parity" -q`
   - Result: **8 passed, 0 failed** (1 deselected: `test_core_migration_0034_roundtrip_and_metadata_parity`, which checks hardcoded `0034` head; Stage S2 includes `test_stage_s2_core_migration_0036_roundtrip_and_metadata_parity`).
   - Covered in `test_work_orders_stage_s2_multi_checklist.py`:
     - Multi-Checklist Work Order creation spanning 3 published Checklists (`CHK-001`, `CHK-002`, `CHK-003`, 5 checkpoints total), verifying `GET /api/v1/work-orders/{id}` returns `is_multi_checklist=True`, all 3 entries in `checklist_sources_snapshot` with exact `checkpoint_count`s, all 5 checkpoints with per-checkpoint provenance, and immutability of historical WO snapshots after publishing a `v2` Checklist.
     - Rejection tests for `CHECKLIST_VERSION_NOT_PUBLISHED`, `CHECKLIST_VERSION_NOT_FOUND` (cross-org isolation), `CONFLICTING_CHECKLIST_SOURCE_METADATA`, `DUPLICATE_CHECKPOINT_IDENTITY`, and `INVALID_RESPONSE_TYPE_SNAPSHOT`.
     - Migration `0036` round-trip (`upgrade head` -> `downgrade 0035` -> `upgrade head`) + SQLAlchemy metadata parity check (`0` diffs).
2. **PM Permissions & Checklist Regression Suite:**
   - Command:
     `pytest tests\api\test_work_orders_stage_s2_multi_checklist.py tests\api\test_pm_internal_and_permissions_phase2.py tests\api\test_checklists_phase1_api.py tests\api\test_checklists_rework_api.py -q`
   - Result: **18 passed, 0 failed** (after updating stale `0035` head assertions to `0036` in `test_pm_internal_and_permissions_phase2.py` and `test_checklists_rework_api.py`).
3. **Static Analysis & Type Checking:**
   - `ruff check app\modules\work_orders tests\api\test_work_orders_stage_s2_multi_checklist.py tests\api\test_pm_internal_and_permissions_phase2.py tests\api\test_checklists_rework_api.py`: **All checks passed!** (0 errors, 0 warnings)
   - `mypy app\modules\work_orders`: **Success: no issues found in 17 source files**
4. **Alembic Heads (`POSTGRES_DB=cmms_test`):**
   - `main-backend`: `0036 (head)`
   - `pm-scheduler`: `0007 (head)`

---

## 8. Next Step (Awaiting Owner Authorization)

Stage S2 is complete and verified. **Stage S3** (RabbitMQ event contract update, PM outbox producer + Core consumer wiring for multi-Checklist payloads, and lifting `MULTI_CHECKLIST_ACTIVATION_REQUIRES_WO_STAGE`) has **not** been started and awaits owner review and authorization.

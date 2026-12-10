# MaintOps — Phase 2 Implementation Report
## PM Scheduler Infrastructure, Assignment Batches and Asset-Level PM Schedules

- **Date:** 2026-12-08
- **Branch:** `feature/checklist-pm`
- **Services Changed:** `pm-scheduler` + bounded additive changes in `main-backend`, `infrastructure/nginx`, and `deployments/docker-compose/local`
- **Database Ownership:** `pm-scheduler` owns schema `pm` (`public.alembic_version_pm`); `main-backend` owns schema `core` (`public.alembic_version`)
- **Phase Scope:** Phase 2 ONLY (PM Scheduler bootstrap, Core internal authorization/validation contract, Core migration `0031`, PM migration `0001`, Assignment Batches, Asset-Level PM Schedules, Per-Checkpoint Time Based Frequency Rules)

---

## 1. Executive Summary and Verdict

**Verdict:** **COMPLETE & VERIFIED (Phase 2 Only)** — Ready for owner review before authorizing Phase 3.

The central invariant is enforced across the database schema, Pydantic schemas, domain services, and HTTP APIs:

> **One Assignment Batch → One responsible Technician OR Team → N Selected Assets → N Independent Asset-Level PM Schedules → Independent Time Based frequency configuration for every selected checkpoint on every Asset.**

| Deliverable Area | Status | Evidence |
|---|---|---|
| `pm-scheduler` runtime bootstrap (config, async DB engine, structlog, lifespan, `/health/live`, `/health/ready`, error handlers) | **TESTED** | `pm-scheduler/app/main.py`, `core/`, `database/`, `test_health_endpoints_and_pm_migration_0001_isolation_roundtrip` |
| Strict `pm`-schema Alembic isolation (`public.alembic_version_pm`, `include_name`, `include_object`) | **TESTED** | `alembic_filters.py`, `migrations/env.py`, `test_alembic_filters_isolate_schema_pm_exclusively`, `autogenerate.compare_metadata` zero-drop assertion |
| Nginx `/api/v1/pm/` upstream precedence & Docker Compose wiring (without `JWT_SECRET` in `pm-scheduler`) | **IMPLEMENTED** | `infrastructure/nginx/conf.d/default.conf`, `deployments/docker-compose/local/docker-compose.yml` (`docker compose config` exit 0) |
| Core internal PM authorization & assignment validation contract (`/internal/pm/authorize`, `/internal/pm/validate-assignment`) | **TESTED** | `main-backend/app/modules/checklists/internal_pm_router.py`, `test_pm_internal_and_permissions_phase2.py` |
| Core migration `0031` (6 Phase 2 PM permissions + built-in grants, preserving legacy `pm.schedules.*`) | **TESTED** | `main-backend/migrations/versions/0031_pm_assignment_permissions.py`, `test_core_migration_0031_roundtrip_preserves_legacy_pm_permissions` |
| PM migration `0001` (`pm.assignment_batches`, `pm.assignment_batch_assets`, `pm.pm_schedules`, `pm.schedule_checkpoint_rules`, `PMB-`/`PMS-` sequences) | **TESTED** | `pm-scheduler/migrations/versions/0001_pm_assignment_batches_and_schedules.py`, downgrade/upgrade round-trip on `cmms_test` |
| Multi-asset Assignment Batch CRUD, 1:1 asset schedule expansion, independent per-checkpoint Time Based rules | **TESTED** | `assignment_service.py`, `test_multi_asset_batch_independent_checkpoint_frequencies_and_timezones` |
| Validation, all-or-nothing & explicit partial activation, idempotency, concurrency, pause & non-destructive archive | **TESTED** | `test_activation_all_or_nothing_partial_idempotent_concurrent_pause_archive` |
| 3-tier IANA timezone resolution cascade (`ASSET_LOCATION` → `ANCESTOR_LOCATION` → `ORGANIZATION_FALLBACK`) | **TESTED** | `internal_pm_router.py`, `test_internal_pm_validate_assignment_template_assignee_assets_and_timezone_cascade`, `test_multi_asset_batch_independent_checkpoint_frequencies_and_timezones` |
| Phase 3+ due evaluator, `next_due_at`, occurrences, workers, RabbitMQ, Work Orders, execution UI, calendar UI | **NOT IMPLEMENTED** | Intentionally excluded per Phase 2 scope boundaries |

---

## 2. Service Infrastructure Implemented

- **Configuration (`pm-scheduler/app/core/config.py`):** Typed `PmSettings` (`pydantic-settings`) with `postgres_*`, pool settings, `main_backend_internal_url`, `internal_service_api_key` (`repr=False`), `core_http_timeout_seconds`, and credential-free `safe_db_repr()`. Contains **no `jwt_secret`**.
- **Async Database Layer (`pm-scheduler/app/database/session.py`):** SQLAlchemy 2.0 async engine (`postgresql+psycopg`, `prepare_threshold=None`, `expire_on_commit=False`), `init_engine`, `close_engine`, `get_db_context`, and FastAPI `DbSession` dependency.
- **Structured Logging (`pm-scheduler/app/core/logging.py`):** `structlog` JSON logging matching `main-backend` conventions; tokens, keys, and DSNs are never logged.
- **Exception Handling (`pm-scheduler/app/core/exceptions.py`):** Normalized `{error, message, detail}` error hierarchy (`NotFoundError`, `ConflictError`, `ValidationError`, `AuthenticationError`, `AuthorizationError`, `ServiceUnavailableError`) wired in `create_app()`.
- **Lifespan & Health (`pm-scheduler/app/main.py`, `app/api/router.py`):** Startup configures logging and initializes the async DB pool; shutdown disposes it cleanly. `/health/live` returns process liveness; `/health/ready` verifies PostgreSQL reachability (`SELECT 1`) returning `200` or `503`.
- **Dependencies (`pm-scheduler/pyproject.toml`):** Added only `httpx`, `structlog`, and `tzdata` (Windows) plus dev tools (`pytest`, `pytest-asyncio`, `anyio`, `ruff`, `mypy`). No JWT verification library and no RabbitMQ/Celery libraries were added.
- **Nginx Gateway (`infrastructure/nginx/conf.d/default.conf`):** Added `upstream pm_scheduler` (`pm-scheduler:8000`) and `location /api/v1/pm/` (plus `location = /api/v1/pm` → `308`) positioned before `location /api/v1/` so browser/API clients use the single gateway origin with `/api/v1/pm/` routed to `pm-scheduler` and all other `/api/v1/` routes preserved on `main-backend`.
- **Local Docker Compose (`deployments/docker-compose/local/docker-compose.yml`):** Removed `JWT_SECRET` from `pm-scheduler`, configured `MAIN_BACKEND_INTERNAL_URL=http://main-backend:8000` and `INTERNAL_SERVICE_API_KEY`, upgraded `pm-scheduler` healthcheck to `/health/ready`, and added `pm-scheduler` to `api-gateway` `depends_on`. Validated with `docker compose config -q` (exit `0`).

---

## 3. Database Connection and PM Schema Isolation Evidence

- **Schema ownership:** All 4 PM Scheduler SQLAlchemy models declare `{"schema": "pm"}` on `PmBase` (`pm-scheduler/app/database/base.py`), completely independent from `main-backend`'s `Base`.
- **Isolated Alembic version table:** `public.alembic_version_pm` (`version_table="alembic_version_pm"`, `version_table_schema="public"`).
- **Strict reflection filters (`pm-scheduler/app/database/alembic_filters.py` + `migrations/env.py`):**
  - `include_name`: allows schema reflection ONLY for `"pm"` (rejects `"core"`, `"inventory"`, `"notifications"`, `"public"`).
  - `include_object`: allows ONLY objects whose schema is `"pm"` and excludes `alembic_version_pm`.
- **Autogenerate proof (`test_health_endpoints_and_pm_migration_0001_isolation_roundtrip`):** Executed `alembic.autogenerate.compare_metadata` against live `cmms_test` (which contains all Core `0031` and Inventory tables) and verified **zero** `remove_table` diffs against any schema.
- **Isolated PM test cleanup (`pm-scheduler/tests/conftest.py`):** Hard-rejects `generic_cmms` / `generic_cmms_v1` and any DB lacking `"test"` in its name; `clean_pm_db` deletes ONLY from `pm.*` tables.

---

## 4. Alembic Migration IDs and Current Heads

| Service | Version Table | New Migration | Previous Head | Current Linear Head | `cmms_test` Current |
|---|---|---|---|---|---|
| `main-backend` | `public.alembic_version` | `0031_pm_assignment_permissions.py` (`down_revision = "0030"`) | `0030` | **`0031 (head)`** | **`0031`** |
| `pm-scheduler` | `public.alembic_version_pm` | `0001_pm_assignment_batches_and_schedules.py` (`down_revision = None`) | *(none)* | **`0001 (head)`** | **`0001`** |

- Existing Core migrations `0001`–`0030` remain **100% untouched**.
- Neither `generic_cmms` nor `generic_cmms_v1` was touched.

---

## 5. Tables, Constraints, Sequences, and Indexes (Schema `pm`)

- **Sequences & Visible Code Prefixes:**
  - `pm.assignment_batch_code_seq` → `PMB-000001`
  - `pm.schedule_code_seq` → `PMS-000001`
- **Zero cross-service foreign keys:** All Core references (`organization_id`, `asset_id`, `assignee_user_id`, `assignee_team_id`, `checklist_template_id`, `checklist_template_version_id`, `template_group_id`, `template_checkpoint_id`) are opaque UUIDs validated through Core internal APIs.

1. **`pm.assignment_batches`**
   - Constraints: `UNIQUE(batch_code)`, `CHECK(assignee_type IN ('TECHNICIAN','TEAM'))`, strict XOR cardinality `CHECK((assignee_type='TECHNICIAN' AND assignee_user_id IS NOT NULL AND assignee_team_id IS NULL) OR (assignee_type='TEAM' AND assignee_team_id IS NOT NULL AND assignee_user_id IS NULL))`, `CHECK(status IN ('DRAFT','ACTIVE','PARTIALLY_ACTIVE','PAUSED','ARCHIVED'))`, `CHECK(checklist_version_number_snapshot >= 1)`.
   - Indexes: `(organization_id, status)`, `(organization_id, assignee_type, assignee_user_id)`, `(organization_id, assignee_type, assignee_team_id)`, `(checklist_template_version_id)`.
2. **`pm.assignment_batch_assets`**
   - FKs: `assignment_batch_id -> pm.assignment_batches.id (CASCADE)`, `pm_schedule_id -> pm.pm_schedules.id (SET NULL)`.
   - Constraints: `UNIQUE(assignment_batch_id, asset_id)` (prevents duplicate asset in one batch), `CHECK(validation_status IN ('PENDING','VALID','INVALID'))`, `CHECK(activation_status IN ('PENDING','ACTIVE','REJECTED','PAUSED','ARCHIVED'))`.
   - Indexes: `(organization_id, asset_id)`, `(pm_schedule_id)`.
3. **`pm.pm_schedules`**
   - FK: `assignment_batch_id -> pm.assignment_batches.id (CASCADE)`.
   - Constraints: `UNIQUE(schedule_code)`, `UNIQUE(assignment_batch_id, asset_id)` (guarantees 1 independent schedule per asset per batch and blocks concurrent duplicate creation), assignee XOR cardinality check, `CHECK(timezone_source IN ('ASSET_LOCATION','ANCESTOR_LOCATION','ORGANIZATION_FALLBACK'))`, `CHECK(status IN ('DRAFT','ACTIVE','PAUSED','ARCHIVED','REJECTED'))`.
   - Indexes: `(organization_id, status)`, `(organization_id, asset_id)`, `(assignment_batch_id)`, `(organization_id, assignee_type, assignee_user_id)`, `(organization_id, assignee_type, assignee_team_id)`.
4. **`pm.schedule_checkpoint_rules`**
   - FK: `pm_schedule_id -> pm.pm_schedules.id (CASCADE)`.
   - Constraints: `UNIQUE(pm_schedule_id, template_checkpoint_id)`, `CHECK(response_type_snapshot IN ('BOOLEAN','NUMERIC','TEXT'))`, `CHECK(frequency_type = 'TIME_BASED')`, `CHECK(interval_value >= 1 AND interval_value <= 9999)`, `CHECK(interval_unit IN ('DAY','WEEK','MONTH','YEAR'))`, `CHECK(display_order >= 1)`.
   - Index: `(pm_schedule_id, is_active, display_order)`.

---

## 6. Core Internal Endpoints and Authorization Contract

Implemented in `main-backend/app/modules/checklists/internal_pm_router.py`, mounted under `/internal` (`include_in_schema=False`), protected by `verify_internal_service_key` (`X-Internal-Service-Key`):

1. **`POST /internal/pm/authorize`**
   - Accepts `X-User-Authorization: Bearer <jwt>` and `{"required_permission": "..."}`.
   - Verifies JWT signature/expiry via Core `decode_access_token`, checks `User.status == 'ACTIVE'`, `Organization.status == 'ACTIVE'`, live `AccessControlRepository.get_effective_permissions(user.id)`, active `core.team_memberships`, and `LocationRepository.get_scoped_location_ids(user.id)`.
   - Derives `visibility_scope` strictly from permission codes (zero hardcoded role names): `"ORG_SCOPED"` when holding PM management or supervisory view permissions (`pm.assignments.{create,activate,pause,archive}`, `pm.schedules.manage`, `users.read`), else `"ASSIGNED_ONLY"` (personal/team-only view for Technicians).
   - When location-restricted, resolves `accessible_asset_ids` so `pm-scheduler` enforces location scope without querying `core.*` tables.
2. **`POST /internal/pm/validate-assignment`**
   - Performs live caller auth + permission check (`pm.assignments.create` or `pm.assignments.activate`), validates `checklist_template_version_id` (same org, active template, `state == 'PUBLISHED'`, exports immutable checkpoint snapshot), validates primary assignee (`TECHNICIAN` active in org OR `TEAM` active in org with `>= 1` active member), and validates every requested `asset_id` individually (same org, `ACTIVE`, non-archived, within caller's location scope) while resolving the 3-tier IANA timezone cascade (`ASSET_LOCATION` → `ANCESTOR_LOCATION` → `ORGANIZATION_FALLBACK`).

---

## 7. Permission Codes and Built-In Role Grants

Seeded in Core migration `0031` (`module_code = 'pm'`, all `assignable_to_custom_roles = TRUE`). Existing legacy `pm.schedules.read` and `pm.schedules.manage` remain untouched; `pm.occurrences.*` is intentionally omitted until Phase 3 (**TESTED**):

| Permission Code | ADMIN | MANAGER | SUPERVISOR | TECHNICIAN |
|---|:---:|:---:|:---:|:---:|
| `pm.assignments.view` | Yes | Yes | Yes | Yes |
| `pm.assignments.create` | Yes | Yes | No | No |
| `pm.assignments.activate` | Yes | Yes | No | No |
| `pm.assignments.pause` | Yes | Yes | No | No |
| `pm.assignments.archive` | Yes | Yes | No | No |
| `pm.schedules.view` | Yes | Yes | Yes | Yes |
| **Phase 2 Grants Added** | **6** | **6** | **2** | **2** |

---

## 8. Assignment Batch and Asset-Level Schedule Model

- Creating an Assignment Batch with `N` distinct assets transactionally persists `1` `AssignmentBatch`, `N` `AssignmentBatchAsset` rows, `N` independent `PmSchedule` rows (each with its own `PMS-XXXXXX` code and resolved IANA timezone snapshot), and the asset's selected `ScheduleCheckpointRule` rows.
- Updating a `DRAFT` batch replaces draft child assets/schedules atomically while maintaining 1:1 batch-asset-to-schedule consistency.
- `GET /api/v1/pm/schedules/{schedule_id}` returns strictly that asset's schedule and its own `checkpoint_rules` — never checkpoint rules belonging to another asset.

---

## 9. Primary Technician / Team Assignment Behavior

- `assignee_type` discriminator (`TECHNICIAN` | `TEAM`) is enforced in Pydantic, Core validation, and PostgreSQL CHECK constraints so neither both nor neither can ever be set.
- All child `PmSchedule` rows inherit the batch's single primary assignee (`assignee_type`, `assignee_user_id` or `assignee_team_id`, and `assignee_name_snapshot`). No asset-level assignee overrides exist in Phase 2.
- Assigning a `TEAM` requires the team to be `ACTIVE` in the organization AND contain at least one `ACTIVE` member (`TEAM_HAS_NO_ACTIVE_MEMBERS` rejected).
- `TECHNICIAN` callers (`visibility_scope = ASSIGNED_ONLY`) only see batches/schedules assigned directly to them or to an active team they belong to; other batches/schedules return `404`.

---

## 10. Checkpoint-Level Frequency Behavior (Multi-Asset Example Verified in Tests)

- Frequency is stored exclusively on `pm.schedule_checkpoint_rules` (`frequency_type = 'TIME_BASED'`, `interval_value` 1..9999, `interval_unit` in `DAY | WEEK | MONTH | YEAR`).
- Zero frequency columns exist on `pm.assignment_batches`, `pm.pm_schedules`, or any Core checklist table.
- `USAGE_BASED`, `CONDITION_BASED`, zero/negative/`> 9999` intervals, missing units, and invalid units (`HOUR`) are rejected with HTTP `422`.
- Verified multi-asset test (`test_multi_asset_batch_independent_checkpoint_frequencies_and_timezones`) persisted the same published checklist version across 3 assets in one batch with independent checkpoint intervals:

| Checkpoint (`CHKLIB-*`) | Machine A (`America/New_York`, `ASSET_LOCATION`) | Machine B (`Europe/Berlin`, `ANCESTOR_LOCATION`) | Machine C (`Asia/Kolkata`, `ORGANIZATION_FALLBACK`) |
|---|---|---|---|
| `CHKLIB-017` (Lubrication oil level) | Every `1 DAY` | Every `7 DAY` | Every `2 WEEK` |
| `CHKLIB-021` (Guideways & ball screws) | Every `7 DAY` | Every `30 DAY` | *(not selected)* |
| `CHKLIB-064` (Inspect belts) | Every `1 MONTH` | *(not selected)* | Every `1 YEAR` |

---

## 11. Assignment Lifecycle and Activation Semantics

- **States:** `DRAFT`, `ACTIVE`, `PARTIALLY_ACTIVE`, `PAUSED`, `ARCHIVED`.
- **Validate (`POST /assignments/{id}/validate`):** Revalidates live against Core and returns per-asset eligibility, validation status, resolved timezone, selected checkpoint count, per-checkpoint frequency validations, and blocking reasons.
- **Activate (`POST /assignments/{id}/activate`):**
  - Acquires `SELECT ... FOR UPDATE` on `pm.assignment_batches` and revalidates live against Core (`pm.assignments.activate`).
  - Default `allow_partial_activation = false`: **all-or-nothing** — if any asset is invalid, commits refreshed validation errors and returns `409` (`PM_ASSIGNMENT_ACTIVATION_BLOCKED`) with zero schedules activated.
  - Explicit `allow_partial_activation = true`: activates valid assets (`ACTIVE`), marks invalid assets/schedules `REJECTED`, and sets batch to `PARTIALLY_ACTIVE` (rejects with `409` if 0 valid assets).
  - **Idempotent & concurrency-safe:** Retries and concurrent `asyncio.gather` activation requests return `200` without creating duplicate schedules.
- **Pause (`POST /assignments/{id}/pause`):** Allowed from `ACTIVE` / `PARTIALLY_ACTIVE`; sets batch `PAUSED` and propagates `PAUSED` to all `ACTIVE` child schedules (leaving `REJECTED` records `REJECTED`).
- **Archive (`POST /assignments/{id}/archive`):** Transitions batch and non-rejected child schedules to `ARCHIVED` while preserving all historical records read-only (zero hard deletes).

---

## 12. APIs Implemented

### PM Scheduler (`/api/v1/pm/*`, routed via Nginx)
| Method | Path | Core Permission | Purpose |
|---|---|---|---|
| `GET` | `/health/live` | Public | Process liveness |
| `GET` | `/health/ready` | Public | PostgreSQL readiness check |
| `POST` | `/api/v1/pm/assignments` | `pm.assignments.create` | Create `DRAFT` Assignment Batch + N independent asset schedules |
| `GET` | `/api/v1/pm/assignments` | `pm.assignments.view` | List Assignment Batches within caller scope |
| `GET` | `/api/v1/pm/assignments/{batch_id}` | `pm.assignments.view` | Get Assignment Batch detail, child asset states & schedules |
| `PUT` | `/api/v1/pm/assignments/{batch_id}` | `pm.assignments.create` | Update `DRAFT` Assignment Batch & child schedules |
| `POST` | `/api/v1/pm/assignments/{batch_id}/validate` | `pm.assignments.activate` | Live Core & checkpoint validation with per-asset report |
| `POST` | `/api/v1/pm/assignments/{batch_id}/activate` | `pm.assignments.activate` | All-or-nothing (default) or explicit partial activation |
| `POST` | `/api/v1/pm/assignments/{batch_id}/pause` | `pm.assignments.pause` | Pause batch and propagate to active child schedules |
| `POST` | `/api/v1/pm/assignments/{batch_id}/archive` | `pm.assignments.archive` | Archive batch & schedules preserving history |
| `GET` | `/api/v1/pm/schedules` | `pm.schedules.view` | List & filter asset-level PM Schedules within caller scope |
| `GET` | `/api/v1/pm/schedules/{schedule_id}` | `pm.schedules.view` | Get one asset-level PM Schedule & its own checkpoint rules |

### Core Internal (`main-backend`, `/internal/pm/*`, `X-Internal-Service-Key`, excluded from public OpenAPI)
- `POST /internal/pm/authorize`
- `POST /internal/pm/validate-assignment`

---

## 13. Exact Test Commands and Results (Isolated `cmms_test` Only)

1. **PM Scheduler Unit & Integration Suite (10/10 Passed):**
   ```powershell
   cd d:\Thanseer\generic-cmms-platform\pm-scheduler
   $env:PYTHONPATH='.'
   d:\Thanseer\generic-cmms-platform\main-backend\.venv\Scripts\pytest.exe tests -v
   ```
   **Result:** `10 passed, 2 warnings in 2.37s` (exit code `0`).

2. **Core Phase 2 Internal/Migration `0031` + Checklist Phase 1 Regression Suite (26/26 Passed):**
   ```powershell
   cd d:\Thanseer\generic-cmms-platform\main-backend
   .\.venv\Scripts\pytest.exe tests/api/test_pm_internal_and_permissions_phase2.py tests/unit/test_checklists_phase1_catalogue_and_schemas.py tests/api/test_checklists_phase1_api.py -v
   ```
   **Result:** `26 passed, 6 warnings in 14.58s` (exit code `0`).

3. **Inventory Stages I-1 through I-4 Migration & API Regression Suite (24/24 Passed):**
   ```powershell
   cd d:\Thanseer\generic-cmms-platform\main-backend
   .\.venv\Scripts\pytest.exe tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -q
   ```
   **Result:** `24 passed, 14 warnings in 29.25s` (exit code `0`).

4. **Migration & Compose Checks:**
   - Core Alembic head on `cmms_test`: `0031 (head)` (`0030 -> 0031 -> 0030 -> 0031` verified).
   - PM Alembic head on `cmms_test`: `0001 (head)` (`base -> 0001 -> base -> 0001` verified; `CORE_REV=0031 PM_REV=0001`).
   - Docker Compose validation: `docker compose -f deployments/docker-compose/local/docker-compose.yml config -q` → `DOCKER_COMPOSE_CONFIG_EXIT=0`.

---

## 14. Ruff and Mypy Results

- **`pm-scheduler` Ruff:**
  ```powershell
  cd d:\Thanseer\generic-cmms-platform\pm-scheduler
  d:\Thanseer\generic-cmms-platform\main-backend\.venv\Scripts\ruff.exe check app migrations/env.py migrations/versions/0001_pm_assignment_batches_and_schedules.py tests
  ```
  **Result:** `All checks passed!` (`0` errors, `0` warnings).
- **`pm-scheduler` Mypy:**
  ```powershell
  d:\Thanseer\generic-cmms-platform\main-backend\.venv\Scripts\mypy.exe --follow-imports=silent app
  ```
  **Result:** `Success: no issues found in 61 source files`.
- **`main-backend` Ruff:**
  ```powershell
  cd d:\Thanseer\generic-cmms-platform\main-backend
  .\.venv\Scripts\ruff.exe check app/modules/checklists app/api/router.py migrations/versions/0031_pm_assignment_permissions.py tests/api/test_pm_internal_and_permissions_phase2.py tests/api/test_checklists_phase1_api.py
  ```
  **Result:** `All checks passed!` (`0` errors, `0` warnings).
- **`main-backend` Mypy:**
  ```powershell
  .\.venv\Scripts\mypy.exe --follow-imports=silent app/modules/checklists app/api/router.py
  ```
  **Result:** `Success: no issues found in 23 source files`.

---

## 15. Files Created and Modified (Phase 2)

### Created in Phase 2
- `main-backend/migrations/versions/0031_pm_assignment_permissions.py`
- `main-backend/app/modules/checklists/internal_pm_router.py`
- `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py`
- `pm-scheduler/app/database/alembic_filters.py`
- `pm-scheduler/app/database/all_models.py`
- `pm-scheduler/app/integrations/core_domain/client.py`
- `pm-scheduler/app/modules/preventive_maintenance/code_generator.py`
- `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py`
- `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py`
- `pm-scheduler/app/modules/preventive_maintenance/repositories/assignment_repository.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`
- `pm-scheduler/migrations/versions/0001_pm_assignment_batches_and_schedules.py`
- `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py`
- `pm-scheduler/tests/api/test_pm_phase2_integration.py`
- `docs/implementation/PM_PHASE_2_IMPLEMENTATION_REPORT.md`

### Modified in Phase 2
- `main-backend/app/api/router.py` (registered `internal_pm_router` under `/internal`)
- `main-backend/tests/api/test_checklists_phase1_api.py` (replaced hardcoded `"0030"` head assertion with linear `ScriptDirectory.get_current_head()`)
- `infrastructure/nginx/conf.d/default.conf` (added `upstream pm_scheduler` and `/api/v1/pm/` proxy location)
- `deployments/docker-compose/local/docker-compose.yml` (wired `pm-scheduler` to Core internal URL/key, removed `JWT_SECRET`, updated healthcheck & gateway `depends_on`)
- `pm-scheduler/pyproject.toml`, `pm-scheduler/migrations/env.py`, `pm-scheduler/tests/conftest.py`
- `pm-scheduler/app/main.py`, `app/api/router.py`, `app/core/{config,exceptions,logging}.py`, `app/database/{base,session}.py`
- `pm-scheduler/app/modules/preventive_maintenance/{dependencies,enums,exceptions,router}.py` and `{models,repositories,schemas,services}/__init__.py`

---

## 16. Git Status and Diff Summary

- **Active branch:** `feature/checklist-pm`
- **Cumulative modified tracked files (Phase 1 + Phase 2):** 35 files (`1920 insertions(+), 64 deletions(-)`), strictly limited to `main-backend/`, `pm-scheduler/`, `infrastructure/nginx/conf.d/default.conf`, and `deployments/docker-compose/local/docker-compose.yml`.
- **Untracked Phase 1 + Phase 2 files:** New modules/migrations/tests inside `main-backend/` and `pm-scheduler/`, plus `docs/implementation/` reports (and pre-existing `docs/architecture/preventive-maintenance/`).

---

## 17. Known Limitations and Blockers

1. **No standalone `pm-scheduler/.venv` created locally:** Verification ran `pm-scheduler` tests, Alembic, Ruff, and Mypy using `main-backend/.venv` (which contains the exact declared dependencies) to avoid unrequested network installs; `pm-scheduler/pyproject.toml` declares all required runtime & dev packages cleanly for container or venv installation.
2. **Pre-existing legacy Department test failures (`0029`):** As documented in Phase 1, `test_authorization_matrix.py::test_department_authorization_matrix` and `test_m7_security_regressions.py::test_resource_scope_tenant_isolation` still reference `/api/v1/departments` removed prior to Phase 1 in `0029`.
3. **Live Nginx runtime test not executed:** `infrastructure/nginx/conf.d/default.conf` was inspected and `docker compose config` passed with exit `0`, but containers were not started against local development databases (`generic_cmms_v1`).
4. **Development/production databases untouched:** Migrations `0031` (Core) and `0001` (PM) were tested exclusively against `cmms_test`.

---

## 18. Explicit Confirmation That Phase 3 and Excluded Services/Features Were Not Implemented

Confirmed via `git status -s` and OpenAPI/metadata checks:
- `notification-service/`: **0 files changed**
- `web-frontend/`: **0 files changed**
- `mobile-frontend/`: **0 files changed**
- `main-backend/app/modules/work_orders/`: **0 files changed**
- `main-backend/migrations/versions/0001..0030`: **0 files changed**
- Zero Phase 3+ capabilities implemented: no due evaluator, no `next_due_at` calculation, no last-completed recurrence advancement, no scheduler/cron workers, no occurrences, no RabbitMQ/outbox PM events, no PM-to-Work Order generation, no checklist execution instances, no calendar API/UI, no frontend screens, and no `USAGE_BASED`/`CONDITION_BASED`/meter triggers.

---
---

# Phase 2 Correction and Closeout Addendum
## Common Checkpoint Frequencies Per Assignment Batch, Explicit Scoped-View RBAC, and Live Nginx Verification

- **Date:** 2026-12-08
- **Branch:** `feature/checklist-pm`
- **Scope:** Bounded Phase 2 correction and closeout ONLY (zero Phase 3 features added)
- **Additive Migrations Introduced:**
  - `pm-scheduler`: `0002_pm_batch_common_checkpoint_rules.py` (`down_revision = "0001"`) → current head **`0002 (head)`**
  - `main-backend`: `0032_pm_scoped_view_permissions.py` (`down_revision = "0031"`) → current head **`0032 (head)`**
- **Applied Migrations Immutability:** Core `0001`–`0031` and PM `0001` remain **100% unmodified**.

---

## C1. Removal of Per-Machine Frequency Override Behavior

The initial Phase 2 payload accepted an `assets: [{asset_id, checkpoint_rules}]` array that permitted different checkpoint selections and intervals for different machines inside one Assignment Batch. That behavior has been **completely removed** in accordance with the approved MaintOps V1 assignment workflow:

- Removed `AssetAssignmentInput` from `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py` and `schemas/__init__.py`.
- Replaced `assets` on `AssignmentBatchCreateRequest` and `AssignmentBatchUpdateRequest` with:
  - `asset_ids: list[UUID]` (`min_length=1`, duplicate `asset_id` rejected)
  - `checkpoint_rules: list[CheckpointRuleConfigInput]` (`min_length=1`, duplicate `template_checkpoint_id` rejected, strictly `frequency_type = TIME_BASED`, `interval_value` in `1..9999`, `interval_unit` in `DAY | WEEK | MONTH | YEAR`).
- Both request schemas retain `ConfigDict(extra="forbid")`, so any legacy or client payload attempting per-asset overrides (`{"assets": [...]}`) or client-supplied `organization_id` is immediately rejected with HTTP `422`.

---

## C2. Final Batch-Level Common Checkpoint Configuration & PM Migration `0002`

- **Additive Migration (`pm-scheduler/migrations/versions/0002_pm_batch_common_checkpoint_rules.py`):**
  - Creates `pm.assignment_batch_checkpoint_rules` as the single authoritative batch-level source of selected checkpoints and Time Based frequencies.
  - FK: `assignment_batch_id -> pm.assignment_batches.id (ON DELETE CASCADE)` (zero cross-service FKs).
  - Constraints: `UNIQUE(assignment_batch_id, template_checkpoint_id)`, `CHECK(frequency_type = 'TIME_BASED')`, `CHECK(interval_value >= 1 AND interval_value <= 9999)`, `CHECK(interval_unit IN ('DAY','WEEK','MONTH','YEAR'))`, `CHECK(response_type_snapshot IN ('BOOLEAN','NUMERIC','TEXT'))`, `CHECK(display_order >= 1)`.
  - Index: `ix_assignment_batch_cp_rules_batch_order (assignment_batch_id, display_order)`.
  - Round-trip verified on `cmms_test`: `0002 -> 0001 -> base -> head (0002)` plus `autogenerate.compare_metadata` with zero `remove_table` diffs across all 5 `pm.*` tables.
- **API Read Contracts:**
  - `AssignmentBatchSummaryOut` now exposes `checkpoint_rule_count: int`.
  - `AssignmentBatchDetailOut` now exposes authoritative batch-level `checkpoint_rules: list[AssignmentBatchCheckpointRuleOut]` alongside `batch_assets` and `schedules`.

---

## C3. Independent Asset-Level PM Schedule Expansion, Draft Synchronization & Activation Consistency

The approved V1 invariant is now enforced end to end:

> **One Assignment Batch → One primary Technician OR Team → One common batch-level checkpoint & Time Based frequency configuration → N selected Assets → N independent Asset-Level PM Schedules initialized with identical copies of those batch-level checkpoint rules.**

1. **Creation Expansion (`POST /api/v1/pm/assignments`):**
   - Persists `K` authoritative `pm.assignment_batch_checkpoint_rules` rows once on the batch AND expands `N` independent `pm.pm_schedules` rows (preserving distinct per-asset IANA timezones: `ASSET_LOCATION`, `ANCESTOR_LOCATION`, `ORGANIZATION_FALLBACK`) plus `N × K` independent `pm.schedule_checkpoint_rules` rows in one atomic transaction.
   - Verified in `test_multi_asset_batch_common_checkpoint_frequencies_propagation_and_rollback`: 3 machines (`Machine A`, `Machine B`, `Machine C`) × 3 common rules (`CHKLIB-017` every `1 DAY`, `CHKLIB-021` every `7 DAY`, `CHKLIB-064` every `30 DAY`) persisted `3` batch rule rows, `3` independent `PmSchedule` rows, and `9` separate `pm.schedule_checkpoint_rules` rows with identical checkpoint/frequency definitions across all 3 schedules.
2. **Atomic Draft Synchronization & Rollback (`PUT /api/v1/pm/assignments/{batch_id}`):**
   - Validates template, assignee, checkpoint IDs, and asset eligibility against Core **before** mutating any database rows, and wraps all mutations in explicit rollback-on-error.
   - Kept assets preserve their existing `PmSchedule` IDs/codes while atomically synchronizing updated metadata, assignee, timezone, and freshly copied `checkpoint_rules`; newly added assets receive full copies of all batch rules; deselected assets and their draft schedules are cleanly removed.
   - Verified across: (a) frequency interval change, (b) checkpoint removal, (c) checkpoint addition + asset removal, (d) asset re-addition receiving all common rules, and (e) failed update (unknown checkpoint ID → `422`) leaving the draft batch and all child schedules 100% unchanged with zero partial divergence.
3. **Activation Rule-Consistency Guard (`POST /api/v1/pm/assignments/{batch_id}/activate`):**
   - Added `AssignmentRuleInconsistencyError` (`409 Conflict`, error code `PM_ASSIGNMENT_RULE_INCONSISTENCY`).
   - `_evaluate_batch_against_core` and `activate_assignment_batch` verify every child schedule's active `schedule_checkpoint_rules` set matches `batch.checkpoint_rules` exactly.
   - If any child schedule diverges (verified by tampering one child rule row directly in `cmms_test`), `POST /validate` reports `can_activate_all = false` and `can_partially_activate = false`, and `POST /activate` rejects with HTTP `409` (`PM_ASSIGNMENT_RULE_INCONSISTENCY`) for **both** default all-or-nothing and `allow_partial_activation = true`, activating zero schedules until consistency is restored.

---

## C4. Supervisor Scoped-Visibility Authorization Correction & Core Migration `0032`

Removed the temporary `users.read` proxy from `main-backend/app/modules/checklists/internal_pm_router.py` and replaced it with explicit, dedicated PM scoped-visibility permissions:

- **Additive Migration (`main-backend/migrations/versions/0032_pm_scoped_view_permissions.py`, `down_revision = "0031"`):**
  - Seeds `pm.assignments.view_scoped` and `pm.schedules.view_scoped` (`module_code = 'pm'`, `assignable_to_custom_roles = TRUE`).
  - Grants both to built-in `ADMIN`, `MANAGER`, and `SUPERVISOR` (**NOT** `TECHNICIAN`), leaving legacy `pm.schedules.read` and `pm.schedules.manage` untouched.
  - Updated built-in Phase 2 PM permission totals: `ADMIN = 8`, `MANAGER = 8`, `SUPERVISOR = 4`, `TECHNICIAN = 2`.
- **Permission-Based Visibility Derivation (`_derive_pm_visibility_scope` in `internal_pm_router.py`):**
  - Zero hardcoded role names and zero dependency on `users.read`.
  - For `pm.assignments.view`: returns `ORG_SCOPED` when holding `pm.assignments.view_scoped` or any PM assignment management permission (`pm.assignments.{create,activate,pause,archive}`, `pm.schedules.manage`); otherwise `ASSIGNED_ONLY`.
  - For `pm.schedules.view`: returns `ORG_SCOPED` when holding `pm.schedules.view_scoped` or any PM management permission; otherwise `ASSIGNED_ONLY`.
- **Verified in `test_pm_internal_and_permissions_phase2.py` across 4 built-in + 2 custom roles:**
  - `ADMIN` & `MANAGER` → `ORG_SCOPED`, globally scoped.
  - `SUPERVISOR` (location-restricted to Plant Alpha) → `ORG_SCOPED` on both `pm.assignments.view` and `pm.schedules.view`, `accessible_asset_ids` strictly bounded to Plant Alpha (Plant Beta excluded), denied (`403`) on `pm.assignments.create`.
  - `TECHNICIAN` → `ASSIGNED_ONLY` with `team_ids` and location scope, denied (`403`) on `pm.assignments.create`.
  - **Custom Role A (`PM_SCOPED_VIEWER`):** granted ONLY `pm.assignments.view`, `pm.assignments.view_scoped`, `pm.schedules.view`, `pm.schedules.view_scoped` (explicitly **without** `users.read`) → `ORG_SCOPED`, strictly location-bounded.
  - **Custom Role B (`PM_ASSIGNED_ONLY_WITH_USERS_READ`):** granted `pm.assignments.view`, `pm.schedules.view`, AND `users.read` (without `pm.*.view_scoped`) → strictly `ASSIGNED_ONLY` (proving `users.read` coupling is completely eliminated).

---

## C5. Controlled Live Nginx Configuration & Isolated `cmms_test` Gateway Smoke Test

1. **Syntax Validation (`nginx -t` on committed `infrastructure/nginx/nginx.conf` & `conf.d/default.conf`):**
   ```powershell
   docker run --rm --add-host main-backend:127.0.0.1 --add-host pm-scheduler:127.0.0.1 `
     -v d:/Thanseer/generic-cmms-platform/infrastructure/nginx/nginx.conf:/etc/nginx/nginx.conf:ro `
     -v d:/Thanseer/generic-cmms-platform/infrastructure/nginx/conf.d:/etc/nginx/conf.d:ro `
     nginx:1.30.7-alpine nginx -t
   ```
   **Result:**
   - `nginx: the configuration file /etc/nginx/nginx.conf syntax is ok`
   - `nginx: configuration file /etc/nginx/nginx.conf test is successful` (exit code `0`).

2. **Isolated Live End-to-End Gateway Smoke Test (`cmms_test` Only):**
   - Launched ephemeral `main-backend` (`:18000`) and `pm-scheduler` (`:18001`) processes bound strictly to `POSTGRES_DB=cmms_test` behind an ephemeral `nginx:1.30.7-alpine` container (`127.0.0.1:18080`) using the exact committed `nginx.conf` and `default.conf` location/header/rate-limit rules (remapping only the upstream host:ports to the ephemeral local processes), with full container/process/DB cleanup in `finally`:
     - `[PASS] GET /health/gateway -> 200 {'status': 'ok', 'service': 'api-gateway'}`
     - `[PASS] GET /health/live -> 200; GET /health/ready -> 200` (forwarded to `main-backend` on `cmms_test`)
     - `[PASS] GET /api/v1/pm/assignments (unauth) -> 401 error=AUTHENTICATION_REQUIRED` (routed to `pm-scheduler`, `X-Request-ID` propagated)
     - `[PASS] GET /api/v1/pm/assignments (auth) -> 200 total=0` (live `Nginx -> pm-scheduler -> main-backend /internal/pm/authorize -> PostgreSQL cmms_test`)
     - `[PASS] GET /api/v1/pm/schedules (auth) -> 200 total=0`
     - `[PASS] GET /api/v1/checklist-groups (auth) -> 200 groups=9` (routed to `main-backend`)
     - `[PASS] GET /api/v1/pm -> 308 Location=http://127.0.0.1/api/v1/pm/`
     - `[PASS] GET /unknown-route-check -> 404 {'detail': 'Not Found'}`
   - Confirmed zero leftover containers and zero mutations to `generic_cmms` or `generic_cmms_v1`.

---

## C6. Exact Updated Verification Commands and Results

1. **PM Scheduler Unit & Integration Tests (`cmms_test`, 10/10 Passed):**
   ```powershell
   Set-Location d:\Thanseer\generic-cmms-platform\pm-scheduler
   $env:PYTHONPATH='.'
   & d:\Thanseer\generic-cmms-platform\main-backend\.venv\Scripts\pytest.exe tests -v
   ```
   **Output:** `10 passed, 3 warnings in 2.34s` (exit code `0`).

2. **Core Phase 2 Internal/RBAC/Migrations `0031`+`0032` + Checklist Phase 1 Suite (`cmms_test`, 26/26 Passed):**
   ```powershell
   Set-Location d:\Thanseer\generic-cmms-platform\main-backend
   & .\.venv\Scripts\pytest.exe tests/api/test_pm_internal_and_permissions_phase2.py tests/unit/test_checklists_phase1_catalogue_and_schemas.py tests/api/test_checklists_phase1_api.py -v
   ```
   **Output:** `26 passed, 7 warnings in 14.52s` (exit code `0`).

3. **Core Phase 2 + Inventory Stages I-1 through I-4 Regression Suite (`cmms_test`, 27/27 Passed):**
   ```powershell
   Set-Location d:\Thanseer\generic-cmms-platform\main-backend
   & .\.venv\Scripts\pytest.exe tests/api/test_pm_internal_and_permissions_phase2.py tests/api/test_inventory_stage_i1.py tests/api/test_inventory_stage_i2.py tests/api/test_inventory_stage_i3.py tests/api/test_inventory_stage_i4.py -q
   ```
   **Output:** `27 passed, 18 warnings in 33.58s` (exit code `0`).

4. **Migration Heads & Docker Compose Validation:**
   - `pm-scheduler` `alembic heads`: **`0002 (head)`**
   - `main-backend` `alembic heads`: **`0032 (head)`**
   - `docker compose -f deployments/docker-compose/local/docker-compose.yml config -q`: **`COMPOSE_EXIT=0`**

---

## C7. Updated Ruff and Mypy Results

- **`pm-scheduler` Ruff:** `ruff check app tests migrations` → **`All checks passed!`** (`0` errors, `0` warnings).
- **`pm-scheduler` Mypy:** `mypy --follow-imports=silent app` → **`Success: no issues found in 61 source files`**.
- **`main-backend` Ruff:** `ruff check app/modules/checklists app/api/router.py tests/api/test_pm_internal_and_permissions_phase2.py migrations/versions/0032_pm_scoped_view_permissions.py` → **`All checks passed!`** (`0` errors, `0` warnings).
- **`main-backend` Mypy:** `mypy --follow-imports=silent app/modules/checklists app/api/router.py` → **`Success: no issues found in 23 source files`**.

---

## C8. Files Created and Modified in Phase 2 Correction

### Created (Additive Only)
- `pm-scheduler/migrations/versions/0002_pm_batch_common_checkpoint_rules.py`
- `main-backend/migrations/versions/0032_pm_scoped_view_permissions.py`

### Modified
- `pm-scheduler/app/modules/preventive_maintenance/models/assignment.py` & `models/__init__.py`
- `pm-scheduler/app/modules/preventive_maintenance/schemas/assignment.py` & `schemas/__init__.py`
- `pm-scheduler/app/modules/preventive_maintenance/repositories/assignment_repository.py`
- `pm-scheduler/app/modules/preventive_maintenance/services/assignment_service.py`
- `pm-scheduler/app/modules/preventive_maintenance/exceptions.py`
- `pm-scheduler/tests/conftest.py`
- `pm-scheduler/tests/unit/test_pm_phase2_schemas_and_isolation.py`
- `pm-scheduler/tests/api/test_pm_phase2_integration.py`
- `main-backend/app/modules/checklists/internal_pm_router.py`
- `main-backend/tests/api/test_pm_internal_and_permissions_phase2.py`
- `docs/implementation/PM_PHASE_2_IMPLEMENTATION_REPORT.md`

### Git Diff Summary
- Cumulative tracked diff on `feature/checklist-pm`: `35 files changed, 1929 insertions(+), 64 deletions(-)`, plus additive untracked modules/migrations/tests and documentation under `main-backend/`, `pm-scheduler/`, and `docs/`.
- Confirmed via `git diff`: zero changes to `0030`, `0031`, `0001`, `notification-service/`, `web-frontend/`, `mobile-frontend/`, or `main-backend/app/modules/work_orders/`.

---

## C9. Updated Limitations & Closeout Verdict

- **Resolved Limitation:** Live Nginx `nginx -t` and live gateway routing smoke tests (including live cross-service `Nginx → pm-scheduler → main-backend /internal/pm/authorize → cmms_test`) are now **verified and passing**.
- **Remaining Known Limitations (unchanged from initial report):**
  1. Pre-existing legacy `0029` Department test failures (`test_authorization_matrix.py::test_department_authorization_matrix`, `test_m7_security_regressions.py::test_resource_scope_tenant_isolation`) remain untouched outside Phase 2 scope.
  2. Development/production databases (`generic_cmms`, `generic_cmms_v1`) remain untouched; migrations `0032` (Core) and `0002` (PM) were verified exclusively on `cmms_test`.
- **Closeout Verdict:** **PHASE 2 CORRECTION COMPLETE & VERIFIED** — Ready for owner approval before starting Phase 3.

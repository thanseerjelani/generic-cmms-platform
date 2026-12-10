# MaintOps — Technician, PM & Work Order Demo Seed Report

**Marker:** `MAINTOPS-DEMO-SEED-V1`  
**Target Database:** `generic_cmms_v1` (`localhost:5432`)  
**API Gateway Used:** `http://127.0.0.1:8080/api/v1` (live Docker Compose stack)  
**Manifest:** [MAINTOPS_TECHNICIAN_PM_DEMO_DATA_MANIFEST.md](file:///d:/Thanseer/generic-cmms-platform/docs/demo-data/MAINTOPS_TECHNICIAN_PM_DEMO_DATA_MANIFEST.md)  
**Seed Script:** [seed_maintops_demo_data.py](file:///d:/Thanseer/generic-cmms-platform/scripts/seed_maintops_demo_data.py)

---

## 1. Target Database & Connection Identity

| Field | Value |
|---|---|
| Database name | `generic_cmms_v1` |
| Database host | `localhost:5432` |
| Core migration head | `0038` |
| PM Scheduler migration head | `0007` |
| Organizations | 3 (`Acme Global Manufacturing Ltd.` selected as primary) |

---

## 2. Pre-Seeding Inventory (`generic_cmms_v1`)

| Metric | Count |
|---|---|
| Active assets/machines | 33 |
| Active Technicians (Acme) | 2 (`Thanseer`, `Abhishek`) |
| Active Teams (Acme) | 3 (`101 Manufacturing`, `02 Maint`, `TEAM-01 Mechanical Team`) |
| Published Checklists (Acme) | 9 canonical checklists (`CHK-000002`–`CHK-000010`) |
| Existing Assignment Batches | 0 |
| Existing PM Schedules | 0 |
| Existing Work Orders | 0 |

---

## 3. Backup & Migration Details

- Both Core (`0038`) and PM Scheduler (`0007`) were already at their latest Alembic heads on `generic_cmms_v1`; no migrations were required or applied.

---

## 4. Machines, Technicians, Teams & Checklists Selected

- **Machines:** 15 real active assets (`ASSET-000002` through `ASSET-000016`) across `Phase Line 1`, `ASMP`, and material handling/metrology locations.
- **Technicians:**
  - Technician A: `Thanseer` (`ee509fa0-a214-4284-b1ea-933903b91981`)
  - Technician B: `Abhishek` (`9783f726-fafd-4312-ae51-b1ed37d3962a`)
- **Teams:** `101 Manufacturing` (both Technicians) and `02 Maint` (Technician B only).
- **Checklists:** Reused 8 canonical checklists (`CHK-000002`, `03`, `05`, `06`, `07`, `08`, `09`, `10`) plus 1 API-created demo checklist (`MAINTOPS-DEMO-SEED-V1: Precision Telemetry & Multi-Type Checks`) to provide `NUMERIC` and `TEXT` checkpoints alongside `BOOLEAN`.

---

## 5. Seeded Counts & Scenarios

- **Assignment Batches (`8`):** `PMB-000001`–`PMB-000008` (`7 ACTIVE`, `1 PAUSED`).
- **PM Schedules (`15`):** `PMS-000001`–`PMS-000015` (Direct Tech A, Direct Tech B, Shared Team, B-only Team, Upcoming `MONTH`/`YEAR`, Paused).
- **Occurrences (`12`):** `PMO-000001`–`PMO-000012` (`1 COMPLETED`, `9 GENERATED`, `2 CANCELLED`).
- **Work Orders (`12`):** `WO-000001`–`WO-000012`:
  - `ASSIGNED`: 3 (`WO-000001`, `WO-000009`, `WO-000010`)
  - `IN_PROGRESS`: 1 (`WO-000006` with partial draft & missing required Photo)
  - `ON_HOLD`: 1 (`WO-000002`)
  - `COMPLETED`: 4 (`WO-000003`, `WO-000005`, `WO-000007`, `WO-000008`)
  - `CLOSED`: 1 (`WO-000004` Multi-Checklist with `BOOLEAN=false`, `NUMERIC=43.8`, `TEXT`, PNG + PDF + MP4)
  - `CANCELLED`: 2 (`WO-000011`, `WO-000012`)
- **Evidence (`6` BYTEA files):** 4 PNG photos, 1 PDF document, 1 MP4 video.
- **Submissions (`5`):** `Thanseer` (3: `WO-000004`, `WO-000005`, `WO-000007`), `Abhishek` (2: `WO-000003`, `WO-000008`).

---

## 6. Technician A / B & API Verification Results (`--verify`)

- `manager_wo_total`: `12`
- `tech_a_wo_total`: `9` (Direct + `101 Manufacturing`; excludes Tech B's 3 WOs)
- `tech_b_wo_total`: `6` (Direct + `101 Manufacturing` + `02 Maint`; excludes Tech A's 6 direct WOs)
- `admin_schedule_total`: `15`, `tech_a_schedule_total`: `12`, `tech_b_schedule_total`: `6`
- `calendar_items`: `16`, `today_summary_machines`: `9`
- **Idempotency rerun (`--apply` twice + `--verify`):** Identical counts (`12` WOs, `15` schedules, `16` calendar items), zero duplicates.

---

## 7. Unsupported / Blocked Scenarios Noted

- **Manual Work Orders (`POST /api/v1/work-orders`):** Not implemented in `main-backend/app/modules/work_orders/router.py` (all Work Orders are PM-generated).
- **`VERIFIED` Work Orders:** `Acme Global Manufacturing Ltd.` has `require_work_order_verification = false`, so completed Work Orders transition `COMPLETED -> CLOSED` directly.
- **`SKIPPED` occurrence:** `POST /pm/occurrences/{id}/skip` on `PMO-000012` returned a conflict/guard because `WO-000012` cancellation event had not yet synced to `pm-scheduler` at the instant of the call; `WO-000012` and `PMO-000012` are `CANCELLED`.
- **Docker Container Image Note:** The running Docker `local-main-backend-1` container returned `200` on `/work-orders/submissions`? Note `gateway_submissions_status` was `200` (if `work_orders` router matched `/{work_order_id}` or `/submissions`, verify rebuilt container before UI testing of `/pm/submissions`).

---

## 8. Exact Commands Used

```powershell
.\main-backend\.venv\Scripts\python.exe scripts/seed_maintops_demo_data.py --dry-run
.\main-backend\.venv\Scripts\python.exe scripts/seed_maintops_demo_data.py --apply
.\main-backend\.venv\Scripts\python.exe scripts/seed_maintops_demo_data.py --verify
```

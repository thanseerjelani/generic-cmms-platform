# MaintOps — Technician & PM Demo Data Manifest (`MAINTOPS-DEMO-SEED-V1`)

**Target Database:** `generic_cmms_v1` (`localhost:5432`)  
**Seed Marker:** `MAINTOPS-DEMO-SEED-V1`  
**Organization:** `Acme Global Manufacturing Ltd.` (`04b8c97f-b257-4119-bb3d-fe4e77f62d81`, `Asia/Kolkata`)  
**Seed Script:** [seed_maintops_demo_data.py](file:///d:/Thanseer/generic-cmms-platform/scripts/seed_maintops_demo_data.py)

---

## 1. Selected Existing Users (No Passwords Stored)

| Alias | User ID | Full Name | Email | Role(s) | Purpose |
|---|---|---|---|---|---|
| Admin | `d5cce942-fb07-46bd-8063-f0f487453f29` | Harshith | `admin@gmail.com` | Admin | Checklist & PM Batch setup/activation |
| Manager | `40a90b10-d71a-4ce5-a821-f0964a3e9c13` | Marcus Vance | `manager@gmail.com` | Manager | WO approval, close, cancel & scoped verification |
| Technician A | `ee509fa0-a214-4284-b1ea-933903b91981` | Thanseer | `thanseercmti@gmail.com` | Technician | Direct WOs/schedules, Team `101 Manufacturing`, personal history |
| Technician B | `9783f726-fafd-4312-ae51-b1ed37d3962a` | Abhishek | `abhishek@gmail.com` | Technician | Direct WOs/schedules, Team `101 Manufacturing` + `02 Maint`, isolation |

## 2. Selected Existing Teams

| Team ID | Code | Name | Status | Members Used |
|---|---|---|---|---|
| `36e333d3-7f7a-4cef-af6f-994f7068e8ce` | `101` | `Manufacturing` | `ACTIVE` | Includes both `Thanseer` & `Abhishek` |
| `0a0c068c-9cd6-4879-b30f-ffd665eef257` | `02` | `Maint` | `ACTIVE` | Includes `Abhishek` (excludes `Thanseer`) |

## 3. Checklists Used

- **Reused Canonical Published Checklists (Acme):** `CHK-000002`, `CHK-000003`, `CHK-000005`, `CHK-000006`, `CHK-000007`, `CHK-000008`, `CHK-000009`, `CHK-000010`.
- **Demo Multi-Type Checklist (Created via API because canonical checklists are BOOLEAN-only):**
  - `MAINTOPS-DEMO-SEED-V1: Precision Telemetry & Multi-Type Checks` (`BOOLEAN` + `NUMERIC` + `TEXT`, published v1).

## 4. Assignment Batches Created (`pm.assignment_batches`)

| Batch ID | Code | Name | Assignee Type | Assignee | Status | Scenario |
|---|---|---|---|---|---|---|
| `1670c9f3-508b-4b5b-ad71-f3ccc2796d0f` | `PMB-000001` | `MAINTOPS-DEMO-SEED-V1-B1` | `TECHNICIAN` | `Thanseer` | `ACTIVE` | Direct Tech A Multi-Checklist (`IMMEDIATE`, Photo REQUIRED, Doc/Video OPTIONAL) |
| `38189eec-0ac8-4063-af1c-ce26aa48354b` | `PMB-000002` | `MAINTOPS-DEMO-SEED-V1-B2` | `TECHNICIAN` | `Thanseer` | `ACTIVE` | Direct Tech A Lubrication (`IMMEDIATE`, 7 DAY) |
| `fefe342a-8850-4475-90f9-43a9899980df` | `PMB-000003` | `MAINTOPS-DEMO-SEED-V1-B3` | `TEAM` | `Manufacturing` | `ACTIVE` | Shared Team Multi-Checklist (`IMMEDIATE`, 2 WEEK) |
| `c6c66091-03b9-4e16-9808-4a032c914a63` | `PMB-000004` | `MAINTOPS-DEMO-SEED-V1-B4` | `TECHNICIAN` | `Abhishek` | `ACTIVE` | Direct Tech B Electrical (`IMMEDIATE`, 3 DAY) |
| `82a9cfdd-0b9c-4acb-bbfa-8fe6445aca78` | `PMB-000005` | `MAINTOPS-DEMO-SEED-V1-B5` | `TEAM` | `Maint` | `ACTIVE` | Team B-only Filtration (`IMMEDIATE`, 1 WEEK) |
| `e789c5f7-afa6-436a-a17a-3b90c5655b04` | `PMB-000006` | `MAINTOPS-DEMO-SEED-V1-B6` | `TECHNICIAN` | `Thanseer` | `ACTIVE` | Upcoming Tech A (`INTERVAL_AFTER_EFFECTIVE`, 1 MONTH + 1 YEAR) |
| `baf7b942-4c8c-4614-9fcf-c073536c921b` | `PMB-000007` | `MAINTOPS-DEMO-SEED-V1-B7` | `TECHNICIAN` | `Thanseer` | `PAUSED` | Paused Alignment Schedule |
| `e4600558-5f5a-4680-a5f5-706df90709a9` | `PMB-000008` | `MAINTOPS-DEMO-SEED-V1-B8` | `TECHNICIAN` | `Thanseer` | `ACTIVE` | Cancelled WO scenarios |

## 5. Work Orders, Occurrences, Submissions & Evidence

| WO ID | WO # | Asset Code | Status | Assignment | Occurrence | Submitter | Evidence |
|---|---|---|---|---|---|---|---|
| `71f7aa60-553e-47a2-a528-06d8585694b8` | `WO-000001` | `ASSET-000008` | `ASSIGNED` | `TEAM` (`Manufacturing`) | `PMO-000005` (`GENERATED`) | — | — |
| `134f24ac-9ee0-4f25-a097-c048ac8fde25` | `WO-000002` | `ASSET-000005` | `ON_HOLD` | `USER` (`Thanseer`) | `PMO-000003` (`GENERATED`) | — | — |
| `28258c6b-9c7f-47d7-9c1b-9c7a41d12e90` | `WO-000003` | `ASSET-000007` | `COMPLETED` | `TEAM` (`Manufacturing`) | `PMO-000006` (`GENERATED`) | `Abhishek` | `6aea37c6-...` (`PHOTO`, PNG) |
| `f6d87530-ea08-483b-ad50-a2e8e554e1b0` | `WO-000004` | `ASSET-000002` | `CLOSED` | `USER` (`Thanseer`) | `PMO-000002` (`COMPLETED`) | `Thanseer` | `f7747ca3-...` (PNG), `017d42e7-...` (PDF), `06be4c0b-...` (MP4) |
| `a633eb83-4415-4e44-aa6f-91f1097a2a6d` | `WO-000005` | `ASSET-000004` | `COMPLETED` | `USER` (`Thanseer`) | `PMO-000004` (`GENERATED`) | `Thanseer` | `b9973a77-...` (`PHOTO`, PNG) |
| `a8b3da0e-0a01-48e0-99c4-d4180c3dd0aa` | `WO-000006` | `ASSET-000003` | `IN_PROGRESS` | `USER` (`Thanseer`) | `PMO-000001` (`GENERATED`) | — (draft only) | Missing required photo |
| `d311717b-d179-4cec-a6c0-1a3095e8aa36` | `WO-000007` | `ASSET-000006` | `COMPLETED` | `TEAM` (`Manufacturing`) | `PMO-000007` (`GENERATED`) | `Thanseer` | `7bac2a5e-...` (`PHOTO`, PNG) |
| `75bdd0f5-2bdf-4b3e-b130-aa56556d5e90` | `WO-000008` | `ASSET-000009` | `COMPLETED` | `USER` (`Abhishek`) | `PMO-000008` (`GENERATED`) | `Abhishek` | — |
| `d3bd67c7-99ed-4c08-aa2d-41642a0665df` | `WO-000009` | `ASSET-000010` | `ASSIGNED` | `USER` (`Abhishek`) | `PMO-000009` (`GENERATED`) | — | — |
| `eb2386b5-3713-4f0b-84ae-a256802485d4` | `WO-000010` | `ASSET-000011` | `ASSIGNED` | `TEAM` (`Maint`) | `PMO-000010` (`GENERATED`) | — | — |
| `704628bb-388f-4060-8527-afc0943d1bc3` | `WO-000011` | `ASSET-000015` | `CANCELLED` | `USER` (`Thanseer`) | `PMO-000011` (`CANCELLED`) | — | — |
| `0b1b3eae-e813-4e42-9454-de5a048cd563` | `WO-000012` | `ASSET-000016` | `CANCELLED` | `USER` (`Thanseer`) | `PMO-000012` (`CANCELLED`) | — | — |

# MaintOps — Complete End-to-End PM & Work Order Workflow Guide

This guide explains the complete operational flow in **MaintOps**—from selecting checkpoints out of the 9 standard Checklists, creating and activating a PM Assignment, generating a Work Order, executing and submitting the checklist as a Technician, and approving, verifying, and closing the Work Order as Manager/Supervisor.

---

## 1. End-to-End Flow Overview

```text
[Admin / Planner]
  1. Review/Choose Checklists (/pm/checklists)
  2. Create & Activate PM Assignment Batch (/pm/assignments)
         |
         v  (Per-Asset PM Schedules created in pm-scheduler)
  3. PM Due Evaluator checks next_due_at (every 15s)
         |
         v  (Creates Occurrence -> Outbox -> RabbitMQ -> Core Work Order Consumer)
  4. Core Work Order Created (OPEN / ASSIGNED) + Immutable Checklist Snapshot
         |
         v
[Manager / Supervisor]
  5. Approve Work Order (if require_work_order_approval = true)
         |
         v
[Technician (Direct Assignee OR Active Team Member)]
  6. View Assigned Queue on Dashboard (/) or Work Orders (/work-orders)
  7. Start Work -> IN_PROGRESS
  8. Fill Responses (BOOLEAN / NUMERIC / TEXT) + Save Draft
  9. Upload Required/Optional Evidence (PHOTO / VIDEO / DOCUMENT -> PostgreSQL BYTEA)
 10. Submit & Complete -> COMPLETED (Atomic transaction)
         |
         +--> [PM Scheduler] Occurrence -> COMPLETED; checkpoint rule next_due_at advances
         |
         v
[Supervisor / Manager]
 11. Verify Work Order (if require_work_order_verification = true) -> VERIFIED
 12. Close Work Order -> CLOSED
         |
         v
[Audit & History]
 - Lifecycle Status Timeline: /work-orders/:workOrderId
 - Submitted Checklist Responses & Evidence: /pm/submissions (Submission History)
```

---

## 2. Important Terms & Concepts

| Term | Meaning in MaintOps |
|---|---|
| **Checklist** | An activity-based maintenance checklist (the 9 canonical checklists: Cleaning & Housekeeping, Lubrication & Greasing, Fluid Management, Filtration & Strainers, Mechanical Inspection, Alignment & Calibration, Hydraulic & Pneumatic, Electrical & Safety, Functional Checks, plus any custom organization checklists). |
| **Published Version** | An immutable, numbered snapshot (`v1`, `v2`, ...) of a Checklist's checkpoints. Only **Published** checklists can be assigned to machines. |
| **Checkpoint** | A single inspection item (`BOOLEAN` Yes/No, `NUMERIC` reading, or `TEXT` observation). |
| **Compulsory Checkpoint** | Marked at assignment/checklist time; **cannot be skipped** and must have a valid typed response before the Work Order can be submitted. |
| **Evidence Policy** | Per-checkpoint rule for **Photo**, **Video**, and **Document** attachments: `DISABLED` (not allowed), `OPTIONAL` (allowed), or `REQUIRED` (must be uploaded before submission). |
| **Assignment Batch (`PMB-xxxxxx`)** | One planning operation: selects 1+ Published Checklists, 1+ Machines/Assets, **one** responsible **Technician OR Team**, and one uniform checkpoint frequency & evidence configuration applied to all selected assets. |
| **PM Schedule (`PMS-xxxxxx`)** | An independent per-asset schedule created from an Assignment Batch. Each asset tracks its own due dates (`next_due_at`) and completion baseline. |
| **First-Due Mode** | `IMMEDIATE` = due immediately on `effective_start_date` (triggers Work Order generation right away if `<= today`); `INTERVAL_AFTER_EFFECTIVE` = first due date is `effective_start_date + interval`. |
| **PM Occurrence (`PMO-xxxxxx`)** | A durable, asset-specific due cycle created by the background `pm-scheduler` evaluator when one or more checkpoint rules on a schedule become due. |
| **Work Order (`WO-xxxxxx`)** | The authoritative execution record in `main-backend`, containing an **immutable snapshot** of the due checklists, checkpoints, compulsory flags, and evidence policies. |
| **Direct (`USER`) vs `TEAM` Assignment** | Work Orders and PM Schedules can be assigned directly to one Technician (`USER`) or to an active Maintenance Team (`TEAM`). Active members of the assigned Team can view and execute it. |
| **PostgreSQL `BYTEA` Evidence** | Uploaded photos (`.png`, `.jpg`, `.jpeg`), videos (`.mp4`, `.mov`, `.webm`), and documents (`.pdf`, `.docx`, `.xlsx`) are stored in PostgreSQL (`core.file_objects` + `core.file_contents`), never on external object storage. |
| **Submission History (`/pm/submissions`)** | Read-only archive of completed Checklist executions showing actual submitted responses and downloadable evidence. Technicians see **only their own** submissions; Supervisors/Managers see their scoped organization/location submissions. |

---

## 3. All Status Definitions

### 3.1 Assignment Batch Statuses (`pm.assignment_batches`)
- **`DRAFT`**: Batch created/edited; no active scheduling evaluation yet.
- **`ACTIVE`**: Batch validated and activated; per-asset PM Schedules are live and evaluated.
- **`PAUSED`**: Temporarily suspended; excluded from due evaluation until resumed.
- **`ARCHIVED`**: Retired historical batch; no longer evaluated.

### 3.2 PM Schedule Statuses (`pm.pm_schedules`)
- **`DRAFT`**: Initial state before batch activation.
- **`ACTIVE`**: Live schedule evaluated by `pm-scheduler` (remains `ACTIVE` after individual occurrences complete so future cycles continue).
- **`PAUSED`**: Suspended schedule (paused batch or schedule); skipped by evaluator.
- **`ARCHIVED`**: Permanently retired schedule.
- **`REJECTED`**: Asset failed pre-activation validation (e.g., inactive asset).

### 3.3 PM Occurrence Statuses (`pm.schedule_occurrences`)
- **`DUE`**: Due checkpoint rules detected; persisted and staged for Work Order creation.
- **`GENERATION_REQUESTED`**: Command published to RabbitMQ awaiting Core Work Order creation.
- **`GENERATED`**: Core Work Order successfully created and linked (`work_order_id`).
- **`GENERATION_FAILED`**: Core rejected or failed Work Order creation (eligible for planner retry).
- **`COMPLETED`**: Linked Work Order reached terminal completion (`COMPLETED` / `VERIFIED` / `CLOSED`), advancing recurrence on those checkpoint rules.
- **`CANCELLED`**: Linked Work Order was cancelled.
- **`SKIPPED`**: Planner explicitly skipped the cancelled/due cycle (preserving scheduled cadence).

### 3.4 Work Order Statuses (`core.work_orders`)
- **`OPEN`**: Created Work Order awaiting approval (when `require_work_order_approval = true`) or assignment.
- **`ASSIGNED`**: Approved and assigned to a Technician or Team, ready for Technician to click **Start Work**.
- **`IN_PROGRESS`**: Technician has started execution; checkpoint drafts and evidence uploads are unlocked.
- **`ON_HOLD`**: Work temporarily paused (e.g., awaiting spare parts); can be resumed back to `IN_PROGRESS`.
- **`COMPLETED`**: Technician submitted all compulsory checkpoints and required evidence; execution is **locked read-only**.
- **`VERIFIED`**: Supervisor/Manager verified the completed work (when `require_work_order_verification = true`).
- **`CLOSED`**: Final administrative closure of the Work Order.
- **`CANCELLED`**: Work Order cancelled; cannot be executed or completed.

### 3.5 Checkpoint Response Statuses (`core.work_order_checkpoint_responses`)
- **`DRAFT`**: Saved by Technician during `IN_PROGRESS`; editable until submission.
- **`SUBMITTED`**: Atomically locked when `Submit & Complete` succeeds; immutable thereafter.

---

## 4. Role Responsibilities Matrix

| Role | Typical Actions in This Workflow |
|---|---|
| **Admin** | Manages Checklists (`/pm/checklists`), creates & activates PM Assignment Batches (`/pm/assignments`), pauses/resumes batches, manages Teams & Assets. |
| **Manager** | Views all scoped Work Orders (`/work-orders`), **Approves** `OPEN` Work Orders, **Reassigns** Work Orders, **Verifies** (if required), **Closes** or **Cancels** Work Orders, views scoped Submission History (`/pm/submissions`). |
| **Supervisor** | Views location-scoped Work Orders & Submission History, **Approves**, **Verifies**, or **Closes** Work Orders in their scope. Cannot execute or submit Work Orders they are not assigned to. |
| **Technician** | Sees **only** Work Orders and PM Schedules assigned directly to them or to an active Team they belong to. Starts work, saves drafts, uploads evidence, submits execution, and views **only their own** Submission History (`/pm/submissions`). |

---

## 5. Step-by-Step Manual Walkthrough (Acting as Each Role)

### Step 1 — Choose Checklists & Checkpoints (as **Admin**)
1. Sign in as **Admin**.
2. Go to **Preventive Maintenance → Checklist** (`/pm/checklists`).
3. Inspect the 9 canonical checklists (e.g., `Cleaning & Housekeeping`, `Lubrication & Greasing`, `Hydraulic & Pneumatic System Checks`, `Electrical, Controls & Safety Devices`).
4. Confirm each checklist you want to use has a **Published** version and review its checkpoints (`BOOLEAN`, `NUMERIC`, or `TEXT`).
   - *(Optional)* Click **+ New Checklist**, add custom checkpoints, save, and **Publish** if you need custom `NUMERIC`/`TEXT` telemetry checks.

### Step 2 — Create & Activate a PM Assignment Batch (as **Admin**)
1. Go to **Preventive Maintenance → PM Assignments** (`/pm/assignments`).
2. Click **+ New Assignment**.
3. **Select Machines/Assets:** Tick one or more active machines (all selected machines will share the same checklist rules in this batch).
4. **Select Assignee:** Choose **either** one **Technician** (Direct `USER`) **or** one active **Team** (`TEAM`).
5. **Select Checkpoints from Checklists:**
   - Switch between Checklist tabs (you can pick checkpoints from **multiple checklists** in the same batch).
   - Tick the checkpoints you want to schedule.
   - Tick **Compulsory** for checkpoints that cannot be skipped.
   - Set **Frequency** (`Time Based`, interval value + unit `DAY` / `WEEK` / `MONTH` / `YEAR`).
   - Set **Evidence Policies** (`Photo`, `Video`, `Document` as `DISABLED`, `OPTIONAL`, or `REQUIRED`).
6. **Set Schedule Start & First-Due Mode:**
   - Choose `Effective Start Date` = Today.
   - Choose `IMMEDIATE` if you want a Work Order generated right away for testing, or `INTERVAL_AFTER_EFFECTIVE` for a future calendar schedule.
7. Save and **Activate** the batch.
   - **What happens automatically:** `pm-scheduler` creates one independent `ACTIVE` PM Schedule (`PMS-xxxxxx`) per machine. Within ~15 seconds (for `IMMEDIATE` due rules), the PM evaluator creates an Occurrence (`PMO-xxxxxx`), sends the command over RabbitMQ, and `main-backend` creates the Core Work Order (`WO-xxxxxx`).

### Step 3 — Approve the Work Order (as **Manager** or **Supervisor**)
*(Required when organization setting `require_work_order_approval` is enabled, as in Acme Global Manufacturing Ltd.)*
1. Sign in as **Manager** (or **Supervisor**).
2. Go to **Work Orders → All Work Orders** (`/work-orders`).
3. Locate the newly generated Work Order (status **`OPEN`**).
4. Open the Work Order Detail page (`/work-orders/:workOrderId`).
5. Click **Approve** (optional note) → Status transitions from **`OPEN`** to **`ASSIGNED`**.
   - *(Optional)* You can also click **Assign / Reassign** here to move the Work Order between Technicians or Teams; visibility updates dynamically on the next request.

### Step 4 — Execute & Submit the Work Order (as **Technician**)
1. Sign in as the **assigned Technician** (or an active member of the **assigned Team**).
2. On **Dashboard** (`/`), check the **Technician Execution Queue**:
   - You will see only Work Orders assigned directly to you (`Direct`) or to your active Teams (`Team`).
   - Work Orders assigned to other Technicians or Teams you do not belong to will **not** appear.
3. Click **Start Work** on your `ASSIGNED` Work Order (or open `/work-orders/:workOrderId/execute` and click **Start Work**).
   - Status transitions from **`ASSIGNED`** to **`IN_PROGRESS`**.
4. **Fill Checkpoint Responses:**
   - For **`BOOLEAN`**: click **Yes** (`true`) or **No** (`false`).
   - For **`NUMERIC`**: enter the numeric reading.
   - For **`TEXT`**: enter observations.
   - Optionally add **Remarks**.
5. **Save Draft:**
   - Click **Save Draft**. Reload the page if desired to confirm draft persistence (`DRAFT` status).
   - *(Optional)* If you need to pause work, click **Put On Hold** → **`ON_HOLD`**, and later **Resume** → **`IN_PROGRESS`**.
6. **Upload Evidence:**
   - On any checkpoint with `OPTIONAL` or `REQUIRED` Photo/Video/Document policy, upload a valid file (`.png`/`.jpg`, `.mp4`/`.mov`/`.webm`, `.pdf`/`.docx`/`.xlsx`).
   - Notice **Submit & Complete** remains blocked until all **Compulsory** checkpoints and all **REQUIRED** evidence items are satisfied.
7. **Submit & Complete:**
   - Click **Submit & Complete** and confirm.
   - **What happens atomically:**
     - Responses become **`SUBMITTED`** (locked read-only).
     - Work Order transitions to **`COMPLETED`**.
     - `COMPLETED` status history records **you** as the submitting actor (`submitted_by_user_id`) and timestamp (`submitted_at`).
     - An outbox event notifies `pm-scheduler`, which marks the PM Occurrence **`COMPLETED`** and advances `next_due_at` for the included checkpoint rules.

### Step 5 — Verify & Close the Work Order (as **Supervisor** or **Manager**)
1. Sign in as **Supervisor** or **Manager**.
2. Go to **Work Orders → All Work Orders** (`/work-orders`) → **Completed** tab.
3. Open the `COMPLETED` Work Order (`/work-orders/:workOrderId`).
4. Review the **Checklist Snapshot**, **Submitted Responses**, and **Lifecycle Timeline**.
5. **Verify** *(if `require_work_order_verification = true`)*: Click **Verify** → Status transitions to **`VERIFIED`**.
6. **Close:** Click **Close** (add closure notes) → Status transitions to **`CLOSED`**.
   - *(Note: On `OPEN` / `ASSIGNED` / `IN_PROGRESS` / `ON_HOLD` Work Orders, a Manager can also click **Cancel** → **`CANCELLED`**.)*

### Step 6 — Inspect Submission History (as **Technician** vs **Manager/Supervisor**)
1. Go to **Preventive Maintenance → Submission History** (`/pm/submissions`).
   - *(Note: Bookmark `/work-orders/submissions` automatically redirects to `/pm/submissions`.)*
2. **As Technician:**
   - You see **only your own** submitted Work Orders (even on Team-assigned Work Orders, only the Technician who actually clicked **Submit & Complete** sees it in their personal Submission History).
   - Technician and Team filter dropdowns are hidden.
   - Even if you are later removed from the Team or reassigned, you retain **read-only** access to your own historical submissions.
3. **As Manager / Supervisor:**
   - You see all submitted Work Orders within your organization and location scope, with full filters (Search, Status, Direct & Team, Asset, Technician, Team, Checklist, Date Range).
4. Click **View Submission** on any row to open the read-only **Submission Record** modal, inspect grouped multi-checklist responses and remarks, and click any attached evidence file to download it from PostgreSQL `BYTEA`.

# MaintOps — Preventive Maintenance: Assignment, Schedule, Occurrence & Work Order Flow

This document explains how **Checklists**, **PM Assignment Batches (`PMB-*`)**, **PM Schedules (`PMS-*`)**, **PM Occurrences (`PMO-*`)**, **Work Orders (`WO-*`)**, and the **Assignment Calendar** work together in MaintOps.

---

## 1. Core Entities ("What is What")

| Code Prefix | Entity | Owner Service | Purpose |
| :--- | :--- | :--- | :--- |
| **Checklist** | Published Checklist & Checkpoints | `main-backend` (`core`) | Reusable, machine-independent activity checklists (e.g. *Cleaning & Housekeeping*, *Lubrication & Greasing*) containing checkpoints (`CP-*`). |
| **`PMB-XXXXXX`** | **Assignment Batch** (`pm.assignment_batches`) | `pm-scheduler` (`pm`) | The **planner's configuration**. Holds the selected checkpoints (from 1 or more Checklists), each checkpoint's frequency (`DAY` / `WEEK` / `MONTH` / `YEAR`) & evidence policy, the assigned Technician or Team, `effective_start_date`, and the list of target machines. |
| **`PMS-XXXXXX`** | **PM Schedule** (`pm.pm_schedules`) | `pm-scheduler` (`pm`) | An **independent per-machine schedule** (1 `PMS-*` per machine in the batch). Tracks that specific machine's timezone, `next_due_at` per checkpoint rule, and completion/skip history. |
| **`PMO-XXXXXX`** | **PM Occurrence** (`pm.schedule_occurrences`) | `pm-scheduler` (`pm`) | A **single due cycle** for one machine (`PMS-*`). Groups all checkpoints on that machine that are due at the same evaluation cycle and triggers **1 Work Order**. |
| **`WO-XXXXXX`** | **Work Order** (`core.work_orders`) | `main-backend` (`core`) | The **executable job** on the shop floor. Contains an immutable snapshot of the due checkpoints, assignee, and lifecycle (`ASSIGNED` → `IN_PROGRESS` → `COMPLETED` → `VERIFIED` → `CLOSED`). |

---

## 2. End-to-End Flow Diagram

```mermaid
flowchart TD
    A["1. Planner creates Assignment Batch (PMB-*)<br/>Checkpoints + Frequencies + Assignee + Machines + Effective Start Date"] -->|Save Draft| B["Draft PMB-* + Draft PMS-* per Machine"]
    B -->|Activate| C["2. Activation<br/>Each Machine gets independent ACTIVE PMS-*<br/>first_due_at = next_due_at = effective_start_date @ 00:00 local"]
    C --> D["3. PM Calendar Display<br/>Projects recurring dates across Mon-Fri working_days<br/>(Sat/Sun shift to Monday)"]
    C --> E["4. Due Evaluator Worker (Background Daemon)<br/>Polls ACTIVE schedules where next_evaluation_due_at <= now"]
    E -->|Creates 1 PMO-* for all due checkpoints on that machine| F["5. PM Occurrence (PMO-*)<br/>+ Outbox Event (pm.work_order.create.v2)"]
    F -->|RabbitMQ| G["6. Core Work Order Created (WO-*)<br/>Status: ASSIGNED (or OPEN) + Technician Notified"]
    G -->|Technician starts & submits checklist + evidence| H["7. Work Order COMPLETED"]
    H -->|RabbitMQ: work_order.completed.v1| I["8. PM Scheduler Reconciliation<br/>Closes PMO-* + Advances ONLY completed rules:<br/>next_due_at = completed_at + interval"]
    I --> E
```

---

## 3. Step-by-Step: When and What Gets Generated

### Step 1 — Create Assignment Batch (`PMB-*`)
- **Actor:** Admin, Manager, or Supervisor.
- **Where:** *Preventive Maintenance → PM Assignments → + New Assignment*.
- **What is created:**
  - 1 `AssignmentBatch` (`PMB-000014`) in `DRAFT` status.
  - 1 `PmSchedule` (`PMS-*`) per selected machine, also in `DRAFT` (with `next_due_at = NULL`).
  - Assignment Name is optional — if left blank, the system displays the generated `PMB-*` code.

### Step 2 — Activate Assignment Batch
- **What happens:**
  - `pm-scheduler` validates the Checklist version(s), Technician/Team, and Assets with `main-backend`.
  - Every `PmSchedule` (`PMS-*`) becomes `ACTIVE`.
  - Each active checkpoint rule on each machine gets its initial due date:
    - `first_due_at = next_due_at = effective_start_date` at `00:00:00` in that machine's local timezone.
    - If `effective_start_date` is **today** (or earlier), all checkpoints are immediately due.
    - If `effective_start_date` is a **future date** (e.g. tomorrow), all checkpoints start together on that date, and then separate onto their own frequencies (`+1 DAY`, `+1 WEEK`, `+1 MONTH`, etc.) after the first completion.
  - In-app notifications are sent to the assigned Technician/Team and governance roles (Admin, Manager, Supervisor).

### Step 3 — How the Assignment Calendar Works
- **API:** `GET /api/v1/pm/calendar` (and `GET /api/v1/pm/assignments/today-summary` for the right-side panel).
- **What it displays:**
  1. **Persisted Occurrences (`PMO-*`):** Any occurrence already generated in the database (shown as **Red** if `OVERDUE`, **Green** if `COMPLETED`, **Blue** if `DUE` today).
  2. **Projected Upcoming Checkpoints (`SCHEDULED_RULE_DUE`):** Starting from today forward, the calendar projects every active checkpoint rule across the visible date range based on its frequency (`DAY`, `WEEK`, `MONTH`, `YEAR`) — **even if an earlier occurrence is still open or overdue**. These appear in **Neutral Slate** (`UPCOMING`).
  3. **Working Days (`OrganizationSettings.working_days`):**
     - When working days are Mon–Fri (`[1, 2, 3, 4, 5]`), **Saturday and Sunday show `OFF` and display no checkpoints**.
     - Any checkpoint (Daily, Weekly, Monthly, Yearly) whose date falls on Saturday or Sunday shifts forward to **Monday** (deduplicated per rule so the same rule never appears multiple times on Monday).
- **Important:** Future calendar projections are **display-only** — Work Orders are **not** pre-created for future days.

### Step 4 — When Work Orders Are Generated (`PmDueEvaluatorWorker`)
- **Background Worker:** `pm-scheduler-evaluator` runs continuously.
- **When it triggers:** When a machine's `PmSchedule` has at least one active checkpoint rule with `next_due_at <= now` **and** that specific `(schedule, rule, rule_due_at)` cycle does not already have an open occurrence.
- **What it creates:**
  - **1 `ScheduleOccurrence` (`PMO-*`)** per machine for that due cycle, grouping **all** currently due checkpoints on that machine (e.g., if both Daily and Weekly checkpoints are due today, both go into **one** `PMO-*` → **one** `WO-*`, never separate Work Orders per checkpoint).
  - Immediately advances each included rule's `next_due_at` to the next scheduled cycle so **subsequent days generate independently even if today's Work Order is still open or overdue**.
  - Stages a `pm.work_order.create.v2` transactional outbox event.
- **Overdue Tracking, Pop-Up & Notifications (End-of-Day Rule):**
  - A Work Order / occurrence due today (e.g. Dec 14) stays **Due / Assigned** (`DUE` — Blue in Calendar, no `OVERDUE` tag) for the entire day.
  - It becomes **OVERDUE** only **after its due calendar day has completed** (`due_local_date < today_local_date`, i.e. starting `00:00` the next day).
  - Once overdue:
    - Shows a red **`OVERDUE`** badge in the Technician's **Overdue** tab, Work Order Detail page, and Execution page, along with a clear banner (e.g., *"Overdue Work Order: Scheduled for Dec 13, 2026 (yesterday) and still pending completion."*).
    - Pops up in `OverdueWorkOrdersModal` when the Technician logs in, with direct links to complete each overdue Work Order.
    - `main-backend` (`overdue_notifier.py`) emits `work_order.overdue.v1` daily for each overdue Work Order so the assigned Technician/Team receives an in-app notification.

### Step 5 — Core Work Order Creation (`main-backend`)
- `pm-scheduler-outbox-publisher` publishes `pm.work_order.create.v2` to RabbitMQ.
- `main-backend-wo-consumer` consumes the event idempotently (`work_order_origins` prevents duplicates) and creates **1 Core Work Order (`WO-*`)**:
  - Contains an immutable snapshot of all due checkpoints (from 1 or multiple Checklists) and their evidence policies.
  - Status is `ASSIGNED` (with the Technician or Team from the batch).
  - Sends `work_order.created.v1` / assignment notifications.

### Step 6 — Technician Dashboard, Execution & Work Order Lifecycle
- **Technician Dashboard Queue Tabs:** Ordered **Ready to Start** (`OPEN` / `ASSIGNED`) first, followed by **In Progress**, **Overdue**, **On Hold**, **Completed**, and **All Assigned**.
1. **Start Work:** Technician clicks **Start Work** (`ASSIGNED` → `IN_PROGRESS`).
2. **Execute Checklist:** Technician fills `BOOLEAN` / `NUMERIC` / `TEXT` responses, remarks, and uploads `PHOTO` / `VIDEO` / `DOCUMENT` evidence (stored in PostgreSQL `BYTEA`, viewable inline in-app via the lightbox viewer or downloadable).
3. **Submit & Complete:** Technician clicks **Submit & Complete** (`IN_PROGRESS` → `COMPLETED`).
   - Backend validates all compulsory checkpoints and required evidence atomically.
   - Admin, Manager, and Supervisor receive completion notifications (`work_order.completed.v1`).
4. **Verify / Close:** Supervisor/Manager/Admin verifies (if `requires_verification = TRUE`) and closes (`CLOSED`).
   - Assigned Technician/Team and other governance roles receive closure notifications (`work_order.closed.v1`).

### Step 7 — Recurrence Advancement (After Generation, Completion, or Skip)
- **At Occurrence Generation:** `next_due_at` advances to the next scheduled cycle immediately so subsequent days generate independently even if today's Work Order remains open/overdue.
- **When `WO-*` transitions to `COMPLETED`:** `main-backend` emits `work_order.completed.v1` via RabbitMQ and `pm-scheduler-core-consumer` reconciles the linked `PMO-*`:
  - Marks `PMO-*` as `COMPLETED` (`is_open = FALSE`).
  - Updates `last_completed_at` and moves `next_due_at` forward to $\max(\text{next\_due\_at}, \text{completed\_at} + \text{interval})$ so completing an older overdue Work Order never rewinds future cycles.
  - Checkpoint rules on the same machine that were **not** part of this occurrence keep their own independent `next_due_at`.
- **If a Planner Skips an Occurrence (`SKIPPED`):**
  - `last_completed_at` is unchanged, an audit `ScheduleSkippedCycle` record (`PLANNER_SKIPPED`) is saved, and `next_due_at` advances to the next slot on the original scheduled grid.
- **If a Work Order is Cancelled (`CANCELLED`):**
  - The occurrence is reconciled as `CANCELLED` (`is_open = FALSE`), freeing the rule for future evaluation without advancing `last_completed_at`.

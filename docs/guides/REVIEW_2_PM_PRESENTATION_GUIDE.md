# MaintOps — Review 2 Complete Presentation & Walkthrough Guide

This guide explains the complete Preventive Maintenance (PM) system in **plain, non-technical business language**, covers every real-world scenario supported by the software, and gives you a step-by-step script for presenting **Review 2** smoothly.

---

## 1. The Big Picture (30-Second Opening)

Before clicking anything in the software, explain the problem MaintOps solves in 2–3 sentences:

> *"In a factory, machines need regular preventive checks—daily cleaning, weekly lubrication, monthly calibration. Normally this is tracked on paper or spreadsheets, so managers don't know if a check was actually done, if a reading was abnormal, or if an overdue job was missed. MaintOps connects **Planning → Scheduling → Shop-Floor Execution → Verification → Compliance History** in one closed-loop workflow."*

---

## 2. Key Terms (Simple Explanations for Reviewers)

If a reviewer asks what `PMB`, `PMS`, `PMO`, or `WO` means, explain them like this:

| Term | Plain Meaning | Example |
|---|---|---|
| **Checklist** | A reusable inspection template with questions (Yes/No, Number, Text) and proof rules. | *"Daily CNC Cleaning & Oil Check"* |
| **PM Assignment (`PMB-*`)** | The **plan** you create: *"Assign these checklists to these 5 machines, for this Technician or Team, starting Dec 14."* | Assigning 3 CNC machines to Abhishek |
| **PM Schedule (`PMS-*`)** | The **active recurring rulebook** created automatically for each individual machine in a batch. | 1 schedule per machine (`PMS-000001`) |
| **PM Occurrence (`PMO-*`)** | A **single due event** on a specific calendar day generated from the schedule. | *"Dec 14 due check for VMC-01"* |
| **Work Order (`WO-*`)** | The **actual job ticket** the Technician opens, fills out, attaches photos to, and submits. | `WO-000042` |
| **Submission History** | The **compliance calendar matrix** (Machines × Days) showing who completed what, whether readings passed, and any missing days. | Monthly green/amber/red grid |

---

## 3. Roles & Team Structure

### Four Operational Roles
1. **Admin:** Sets up the organization, working days, users, roles, and has full visibility and control across all modules.
2. **Manager:** Full operational authority over PM, Assignments, and Work Orders — can plan, assign, **execute (override)**, complete, verify, and close **any** Work Order (their own, a Technician's, a Supervisor's, or an External Team's).
3. **Supervisor:** Creates PM assignments, monitors team/plant progress, approves/verifies/closes completed Work Orders, and receives notifications. (Cannot override-execute someone else's Work Order.)
4. **Technician:** Sees only Work Orders and PM Schedules assigned to them directly or to their active Internal Team. Executes checklists, uploads evidence, and views their own personal Submission History.

### Internal vs. External Teams
- **Internal Team:** Made up of employees who have MaintOps user accounts. Every active member sees the team's Work Orders and PM Calendar items; when one member completes a job, the team's work is done, and their personal Submission History records who submitted it.
- **External Team:** Made up of outside contractor/vendor technicians entered **by name only** (no login accounts created). You can assign PMs and Work Orders to an External Team just like an Internal Team, and a **Manager** (using execution override) records their checklist completion and closes the Work Order.

---

## 4. End-to-End PM Lifecycle (Step by Step)

### Step 1 — Create Checklists (The Standard)
- Managers/Admins build reusable checklists with:
  - **Yes/No** questions (e.g., *"Is emergency stop working?"* — expected: `Yes`)
  - **Numeric** readings (e.g., *"Spindle temperature °C"* — expected: `<= 65`)
  - **Text** observations (e.g., *"Vibration or noise notes"*)
  - **Compulsory vs. Optional** flags
  - **Evidence policies** per checkpoint: Photo, Video, or Document (`Disabled`, `Optional`, or `Required`)

### Step 2 — Create a PM Assignment Batch (`PM Assignments → + New Assignment`)
- Select one or more **Machines**.
- Choose **Responsible Assignee**: a **Technician**, an **Internal Team**, or an **External Team**.
- Set **Effective Start Date** (when the maintenance cycle begins).
- Pick checkpoints from one or multiple checklists and set **Time-Based Frequencies** (`Every 1 Day`, `Every 1 Week`, `Every 1 Month`, `Every 1 Year`).
- Click **Assign (Activate)** → the system immediately creates one independent **PM Schedule** per machine and notifies the assigned Technician plus Admin/Manager/Supervisor.

### Step 3 — Smart Working-Day Calendar
- Organization Settings define **Working Days** (e.g., Monday–Friday).
- Both the **PM Assignment Calendar** and **Submission History Matrix** automatically respect those working days:
  - Saturday and Sunday appear shaded as **OFF / Non-working days**.
  - Any checkpoint falling on a weekend automatically shifts to the next working day (Monday).
  - Clicking any date on the calendar shows the exact **Assigned Checkpoints** for that day with frequency counts (Daily / Weekly / Monthly) and direct navigation to the Work Order.

### Step 4 — Work Order Generation & Overdue Handling
- On each due working day, the scheduler creates a **PM Occurrence** and **Work Order** (`ASSIGNED` or `OPEN`).
- Every working day generates its own Work Order independently — so even if yesterday's job wasn't finished, today's job is still generated on time.
- If a Work Order is not completed by the end of its due day:
  - It is marked **Overdue** the next day.
  - The Technician receives an **overdue notification** in the bell menu AND sees an **Overdue Work Orders popup modal** upon login so nothing gets forgotten.

### Step 5 — Checklist Execution (`Work Order → Start Work → Execute`)
- **Approval Gate (if enabled in Settings):** A Supervisor/Manager must approve the Work Order before the Technician can click **Start Work**. If disabled, the Technician can start immediately.
- Once **In Progress**, the Technician (or Manager via Override):
  1. Enters **Yes/No**, **Numeric**, and **Text** responses (explicit `No` / `false` is preserved as a real answer, never treated as blank).
  2. Uploads **Photo, Video, or Document** evidence — and anyone authorized can **preview images, videos, and PDFs directly inside the app** without needing to download them.
  3. Can click **Save Draft** at any time (with conflict protection if two people edit at once).
  4. Sees a live **Completeness Summary** (compulsory questions left, required evidence left). Incomplete submissions are blocked automatically.
  5. Clicks **Submit & Complete** → responses lock as read-only, the Work Order moves to `COMPLETED`, and Admin/Manager/Supervisor receive in-app notifications.

### Step 6 — Verification & Closure
- **Verification Gate (if enabled in Settings):** A Supervisor/Manager reviews the submitted answers and evidence, clicks **Verify**, and then **Close**.
- **If Verification is disabled:** Manager/Supervisor clicks **Close** directly.
- Once closed (or verified when verification is required), the PM schedule advances cleanly and everyone involved is notified.

### Step 7 — Submission History Matrix (`Preventive Maintenance → Submission History`)
- Displays a shop-floor **Machines × Days** compliance grid (Day / Month / Year / Custom range):
  - **Green Check:** Fully completed (all checkpoints answered and matching expected values).
  - **Amber Alert (`Partial`):** Submitted, but at least one checkpoint answered `No` or outside expected numeric range.
  - **Red Cross (`Not submitted`):** Expected on a working day, not yet submitted.
  - **Muted Slate (`OFF`):** Organization non-working day (Sat/Sun).
- Clicking any completed cell opens the **Checkpoints & Responses Drill-Down Modal** showing every Work Order submitted on that machine that day, all answers, timestamps, technician name, and clickable **Attachments** with in-app viewer.
- **Privacy / Scope:** Managers/Admins/Supervisors see the entire shop floor; Technicians see only their own submitted work (and cannot download attachments).

---

## 5. Key Scenarios to Mention or Demonstrate in Review 2

| Scenario | How MaintOps Handles It | Why Reviewers Like This |
|---|---|---|
| **1. Normal Happy Path** | Assign → Start → Fill Checklist + Upload Photo → Submit → Close → Green check in Submission History. | Proves full end-to-end loop works. |
| **2. Abnormal Reading / Failed Check** | Technician selects `No` or enters out-of-range number → Submission succeeds, but Submission History flags that cell **Amber (Partial)** and highlights the failed item in red in the drill-down. | Shows quality/conformity tracking, not just "checkbox ticking". |
| **3. Incomplete Submission Blocked** | Try submitting with a missing compulsory question or missing required photo → System blocks submission and points directly to the missing item. | Enforces audit compliance on the backend. |
| **4. Multi-Checklist on One Machine** | A single Work Order combines e.g. *Cleaning* (Daily) + *Lubrication* (Weekly) → Grouped cleanly by Checklist source. | Avoids flooding technicians with 5 separate tickets for 1 machine. |
| **5. Weekend / Off-Day Handling** | Org working days = Mon–Fri → Calendar shifts weekend checkpoints to Monday; Submission History grays out Sat/Sun as `OFF`. | Matches real factory shift calendars. |
| **6. External Contractor Team** | Create an **External** team with contractor names (no logins), assign a machine/WO to them, and Manager executes & closes via **Manager Override**. | Solves real-world vendor maintenance without buying extra user licenses. |
| **7. Overdue Recovery** | Yesterday's unfinished WO triggers an Overdue notification + login popup for the Technician, while today's new WO still generates normally. | Prevents missed maintenance and schedule pile-ups. |

---

## 6. Recommended 6-Minute Live Demo Script for Tomorrow

1. **(0:30) Start on Dashboard / Teams:**
   - Briefly show **Teams** (`Internal` vs `External` badges) and explain that external contractor crews don't need logins.
2. **(1:30) PM Assignments & Calendar:**
   - Open **Preventive Maintenance → PM Assignments**.
   - Point out the shaded weekend **OFF** days, today's **Assigned Checkpoints** panel on the right, and click **+ New Assignment** to show how machines, assignees, start date, and multi-checklist frequencies work.
3. **(2:00) Technician Work Order Execution:**
   - Switch to (or show) a **Technician** Work Order → click **Start Work**.
   - Fill a Yes/No + Numeric answer, upload or preview an attached image/PDF **in-app**, show the **Completeness Bar**, click **Save Draft**, then **Submit & Complete**.
4. **(1:00) Manager Review, Override & Close:**
   - As **Manager**, open the completed Work Order (show notifications in the bell icon!) and click **Close** (also mention Manager can execute & close on behalf of any Technician or External Team).
5. **(1:00) Submission History Matrix:**
   - Open **Preventive Maintenance → Submission History**.
   - Show the **Dec 1–14** matrix: green completed cells, amber partial cells, shaded weekends, and click a cell to open the **Checkpoints & Responses** modal and view an attachment in-app.

---

## 7. Important Things to Say (And What to Avoid)

### Strong Points to Emphasize
- **"Single Source of Truth":** Checklists snapshotted onto Work Orders never break historical records when templates are edited later.
- **"Backend-Enforced Security":** Permissions, organization boundaries, and completion checks are enforced on the server, not just hidden in the UI.
- **"Audit-Ready Evidence":** Every submitted answer and file (photo, video, PDF) is permanently linked to the exact machine, checkpoint, technician, and timestamp.
- **"Built for Real Factory Schedules":** Dynamic working days, multi-checklist batching, internal/external teams, and manager override handle real plant exceptions.

### Questions Reviewers Commonly Ask (With Ready Answers)
- **Q: What happens if a Checklist template is edited after a Work Order is already created?**  
  *A: The Work Order keeps an immutable snapshot of the checklist version active when it was created, so active jobs and historical records remain 100% accurate.*
- **Q: What if an outside contractor/vendor does the maintenance and doesn't have a login?**  
  *A: We create an **External Team** with their member names (no login accounts created), assign the machine or Work Order to that team, and the Manager records completion and closes it using Manager Override.*
- **Q: What if the plant works 6 days a week instead of 5?**  
  *A: Working days are configured dynamically in Organization Settings. Both the PM Assignment Calendar and Submission History automatically adapt—no code changes needed.*
- **Q: Can a Technician edit or delete answers after submitting?**  
  *A: No. Once submitted, responses and evidence become strictly read-only to preserve audit integrity.*

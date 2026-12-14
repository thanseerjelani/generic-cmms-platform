# MaintOps — Review 2 Presentation (5-Slide Deck)

> **How to use this file:** Copy everything below the line and paste it into ChatGPT / PowerPoint Copilot / Google Slides to generate a clean, minimal 5-slide `.pptx` that looks manually crafted.

---

## Prompt for GPT (Copy & Paste)

Create a clean, minimal, 5-slide PowerPoint presentation (`.pptx`) for a software project review (**Review 2: Preventive Maintenance End-to-End Workflow**).
Design style:
- Clean white background, dark navy (`#1E3A8A`) headers, subtle slate (`#475569`) body text, and crisp 1px light-gray cards (`#E2E8F0`).
- **Keep it simple and human-made**: maximum 4–6 short bullets per slide, plenty of whitespace, no heavy gradients, no decorative buzzwords, and simple box-and-arrow diagrams where noted.

---

### Slide 1 — Title & Objective
**Title:** MaintOps CMMS — Preventive Maintenance (PM) Workflow  
**Subtitle:** End-to-End Lifecycle: Assignment Creation to Work Order Closure & Compliance Tracking  
**Footer:** Review 2 · Software Demonstration  

**Bullets:**
- **Goal:** Standardize machine maintenance from planning to verified execution and historical compliance.
- **Core Capabilities Covered Today:**
  1. Role-based governance (Admin, Manager, Supervisor, Technician)
  2. Flexible PM Assignment & Working-Day Calendar
  3. Automated Work Order Generation & Checklist Execution
  4. Evidence Capture, Manager Override & Submission History Matrix

---

### Slide 2 — Roles, Teams & Access Control
**Title:** Who Does What: Roles & Maintenance Teams  

**Two-column layout:**
- **Left Column — Operational Roles:**
  - **Admin:** Full system control, organization setup, users, roles, and oversight.
  - **Manager:** Full PM, Assignment & Work Order authority — can plan, assign, execute (override), complete, verify, and close any Work Order.
  - **Supervisor:** Creates PM assignments, monitors team queues, verifies and closes completed work.
  - **Technician:** Executes assigned machine checklists, uploads evidence, and tracks personal submission history.
- **Right Column — Flexible Team Model:**
  - **Internal Teams:** Organization employees with system logins (see shared team queue).
  - **External Teams:** Outside contractor/vendor crews tracked by member names only (no login accounts needed; assignable to machines and executed/closed via Manager override).

---

### Slide 3 — End-to-End PM Workflow (Flow Diagram)
**Title:** Complete PM Lifecycle: From Assignment to Closure  

**Simple horizontal 5-step flow diagram:**
`1. PM Assignment Batch (PMB)` → `2. PM Schedule (PMS)` → `3. Occurrence & Work Order (PMO → WO)` → `4. Checklist Execution` → `5. Review, Close & History`

**Short explanation below each box:**
- **1. Assign:** Select machines, Technician/Team (Internal or External), Checklists, Start Date, and Daily/Weekly/Monthly rules.
- **2. Schedule:** One active schedule per machine; automatically shifts weekend/off-day tasks to the next working day.
- **3. Generate:** Automatically creates due Work Orders on working days and notifies assignees & supervisors.
- **4. Execute:** Technician (or Manager) starts work, enters Yes/No, Numeric, or Text answers, attaches Photo/Video/PDF proof, and submits.
- **5. Close & Track:** Manager/Supervisor verifies & closes; recurrence advances; Submission History updates in real time.

---

### Slide 4 — Execution, Notifications & Safeguards
**Title:** Shop-Floor Execution & Operational Safeguards  

**4 Clean Cards (2×2 Grid):**
- **Machine-Specific Checklists:** Immutable snapshot captured when the Work Order is generated — editing a template later never corrupts active work.
- **Evidence & In-App Preview:** Configurable Photo, Video, and Document policies (`Disabled`, `Optional`, `Required`) with instant in-app viewing and download.
- **Overdue Tracking & Alerts:** Uncompleted work from previous working days is flagged Overdue with a login alert modal and real-time notifications for Technicians, Supervisors, Managers, and Admins.
- **Approval & Verification Controls:** Organization settings control whether Work Orders require Supervisor/Manager approval before starting or verification before closing.

---

### Slide 5 — Compliance Visibility: Submission History & Live Demo
**Title:** Submission History Matrix & Live Demo Flow  

**Left Side — Submission History Matrix:**
- **Assets × Days Grid:** One-glance shop-floor compliance across Day, Month, Year, or Custom ranges.
- **Clear Visual States:**
  - Green Check: Fully completed (all checkpoints match expected targets)
  - Amber Alert: Partial / non-conforming reading recorded
  - Red Cross: Expected on a working day but not submitted
  - Shaded Slate: Organization non-working / off-day (Sat/Sun)
- **Drill-Down:** Click any cell to inspect all Work Orders, answers, timestamps, and attached evidence files.

**Right Side — Live Demo Sequence:**
1. Create Internal / External Team & PM Assignment
2. View Working-Day Assignment Calendar
3. Execute & Submit Checklist with Evidence (Technician / Manager Override)
4. Verify & Close Work Order
5. Inspect Submission History Matrix & Drill-Down

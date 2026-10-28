# Product Requirements Document (PRD)

*Generic Industrial Maintenance Platform*

Version 1.1 | 27 October 2026 | Updated Draft for Review

## 1. Executive Summary

Maintenance teams need one system of record to plan, execute and prove maintenance work, but their needs vary widely: a small shop with one oven line needs digital checklists and a schedule, while a wind-turbine fleet operator needs live sensor alarms and failure forecasts. Most tools suit only one maturity level or one strategy.

The proposed product is a **generic, sector-agnostic Industrial Maintenance Platform** built on one shared execution core (Asset Registry and Work Order/Execution Engine with checklist, evidence, sign-off and audit trail). Three strategies plug into that core as independently licensable modules: **Preventive Maintenance (PM)**, **Condition-Based Maintenance (CBM)** and **Predictive Maintenance (PdM)**. They differ only in what generates a work order; everything after that is identical. Access is governed by role-based access control (RBAC) with four built-in roles—Admin, Manager, Supervisor and Operator/Technician—plus Admin-defined custom roles. Admin is responsible for organization/system configuration; Manager is responsible for day-to-day operational management.

## 2. Product Vision

A single modular maintenance platform that scales from one machine to a multi-site fleet. The customer enables only the strategies it needs, and every work order, whatever triggered it, follows the same auditable path from trigger to sign-off.

## 3. Problem Statement

Maintenance organizations span very different maturity levels and sectors. PM is the primary strategy for 71% of maintenance professionals, while CBM (18%) and PdM (27%) lead for a smaller but growing group [1]; many operators run PM on standard assets and CBM/PdM on critical ones [4]. One platform must therefore support all three.

- Paper, spreadsheets and messaging apps still act as the system of record, so history is incomplete and hard to produce for audits.
- Single-strategy tools force new products and duplicated execution/audit logic as maturity grows.
- Sensor and prediction signals are worthless unless they become assigned, evidenced, closed work orders [9][11].
- Alarm flooding and false predictions erode technician trust without hysteresis, de-duplication and feedback loops.
- Sector needs (regulated sign-off, multi-site authority) must be met by configuration, not code branches.
- Modules must be addable after go-live without downtime, re-implementation or data migration.
- Access must be tight: operators/technicians execute assigned work, supervisors coordinate and verify within scope, Managers own day-to-day operations, Admins govern organization/system configuration, and external vendors/OEMs see only what is explicitly shared with them.

## 4. Product Goals & Non-Goals

| Goals                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Non-Goals                                                                                                                                                                                                                                                                                                                                                      |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| • One shared execution core for PM, CBM and PdM. Independently configurable modules that can be enabled based on customer requirements.<br>• Scale down (Core + PM, no sensors) and up (multi-site, all modules).<br>• Configurable RBAC with custom roles and scope. Mobile-first, offline-capable execution with evidence. Audit-ready by design.<br>• Sector-agnostic via configuration. Closed feedback loops (technicians confirm or reject predictions). | • Replacing ERP finance, HR/payroll or MES planning.<br>• Direct sensor/PLC/SCADA control (data arrives via gateway or historian).<br>• Autonomous maintenance decisions without human execution and sign-off.<br>• Sector-specific code branches. A general-purpose chat tool. (messaging is scoped to a work order or asset).<br>• Building sensor hardware. |

## 5. Target Industries & Consumers

| **Industry / Sector**                         | **Typical Use**                                           |
| :-------------------------------------------- | :-------------------------------------------------------- |
| **Automotive & Auto Components**              | Vehicle and component manufacturing equipment maintenance |
| **Aerospace & Defence**                       | Maintenance of production equipment and critical assets   |
| **Engineering & Heavy Manufacturing**         | Machinery, equipment and plant maintenance                |
| **Pharmaceutical & Healthcare Manufacturing** | Equipment, utilities and compliance-related maintenance   |
| **Food & Beverage**                           | Production machinery, utilities and facility maintenance  |
| **Chemicals & Petrochemicals**                | Process equipment and critical asset maintenance          |
| **Power & Utilities**                         | Plant equipment and infrastructure maintenance            |
| **Electronics & Semiconductor**               | Production equipment and facility maintenance             |

## 6. Maintenance Strategies Supported

| **Strategy**                  | **What creates a work order**                                                    | **Typical assets**                                  | **Adoption**                                                       |
| :---------------------------- | :------------------------------------------------------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------------- |
| **PM**<br><br>(configurable)  | A calendar, runtime or cycle schedule falls due; a master checklist is executed. | Any asset; no sensors needed.                       | Primary for 71% [1]; 67% of facilities purely calendar-based [2].  |
| **CBM**<br><br>(configurable) | A live sensor reading crosses a threshold (with hysteresis).                     | Pumps, motors, gearboxes, turbines.                 | Primary for 18% [1]; \~40% using and expanding CBM techniques [3]. |
| **PdM**<br><br>(configurable) | A model forecasts failure probability or remaining useful life (RUL).            | High-value assets: oil & gas, aerospace, utilities. | Primary for 27% [1].                                               |
| **Reactive**<br><br>(core)    | Manual entry, work request or failed inspection item.                            | All assets.                                         | Emergency/corrective work uses the same engine.                    |

## 7. Platform Landscape Research

Platforms covering more than one maintenance strategy were reviewed (vendor documentation, September 2026) to validate the design and derive requirements.

| **Platform**                  | **Key finding**                                                                                                                                                                                  | **Informs**                         |
| :---------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| **IBM Maximo** [5]<br><br>[6] | EAM core plus Monitor/Health/Predict; predicted risk raises ordinary work orders; health scores blend sensor, inspection and history data.                                                       | WO-01, AR-06, PD-05                 |
| **MaintainX** [7]             | CBM via meters and automations: warning → request, critical → work order. Pilot on 1–2 assets; re-run interval prevents duplicates; trigger condition written into the work order.               | CB-04, CB-06, CB-10, WO-10          |
| **Fiix** [8]                  | PM by date/meter/event; CBM via separately sold FactoryTalk Optix; Asset Risk Predictor add-on auto-creates work orders.                                                                         | AC-08, AC-09                        |
| **Limble** [9]                | Threshold triggers on higher plans; partner integration auto-creates and auto-closes work orders when the condition normalises.                                                                  | CB-08, MB-05                        |
| **eMaint** [10]               | Rules-based condition/event work orders, Fluke sensor integration, MTBF/MTTR reporting, strong in regulated plants.                                                                              | RA-02, RA-05                        |
| **Tractian** [11]             | CMMS plus own sensors; work orders carry AI diagnosis, severity and recommended action; alerts ranked by severity and asset criticality; 3–6 month baseline while CBM alerts give early value.   | PD-01, PD-04, CB-06                 |
| **UpKeep** [12]               | PM triggers by time, meter or sensor condition; IoT sold as a separate module; AI flags PMs firing too often/rarely; offline checklists with sign-off; free Requester seats.                     | PM-08, MB-01,<br><br>Requester role |
| **OxMaint** [13]              | Sensor data via MQTT or REST webhook; alert/warning/critical levels and multi-condition rules; work order tagged with asset and fault type; stock check for needed parts; false-positive review. | CB-01, CB-03, SP-02, PD-06          |

**Finding:** in every platform PM, CBM and PdM converge on one work-order engine and differ only in trigger, with sensor/predictive depth sold as add-ons or partner features. Vendor claims should be validated in demos.

## 8. Functional Requirements

Priority: Must / Should / Could. Vendor, OEM, inventory, collaboration and floor-plan scope follows common CMMS practice [16].

### 8.1 Asset Registry & Locations (Core)

| **ID** | **Requirement**                                                                                                            | **Priority** |
| :----- | :------------------------------------------------------------------------------------------------------------------------- | :----------- |
| AR-01  | Central asset registry: unique ID, manufacturer, model, serial number, criticality, status, warranty, location.            | Must         |
| AR-02  | Generic recursive hierarchy per ISA-95 (Enterprise → Site → Area → Line → Equipment → Component) [15].                     | Must         |
| AR-03  | Locations as a view over the same hierarchy, with per-location asset lists and QR codes.                                   | Must         |
| AR-04  | Asset classes carrying default master checklists, schedules, condition tags and prediction models.                         | Must         |
| AR-05  | Lifecycle status; assets with history are deactivated, never deleted; history updates automatically on work-order closure. | Must         |
| AR-06  | Asset health indicator (failure frequency, age, downtime), enriched by CBM/PdM when licensed.                              | Should       |
| AR-07  | Attach manuals, drawings and photos; generate and scan QR/barcode labels.                                                  | Must         |
| AR-08  | Interactive floor plans with pinned assets and locations.                                                                  | Could        |

### 8.2 Work Order & Execution Engine (Core)

| **ID** | **Requirement**                                                                                                                                                     | **Priority** |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------- |
| WO-01  | Create work orders from any source (manual, request, PM schedule, CBM alarm, PdM prediction, failed inspection item) as one record with a trigger-source attribute. | Must         |
| WO-02  | Auto-numbered work orders with type, priority, status, asset, location, assignee, planned dates, procedures, parts and estimated labour.                            | Must         |
| WO-03  | Status flow Draft → Open → Assigned → In Progress → Completed → Verified → Closed, plus On Hold and Cancelled (reason required).                                    | Must         |
| WO-04  | Assign to individuals or teams; Operators see and act on assigned work.                                                                                             | Must         |
| WO-05  | Capture evidence: readings, before/after photos, notes, labour hours, parts used and root cause.                                                                    | Must         |
| WO-06  | Flag failed or out-of-range items for review; raise corrective work orders; corrective actions need Supervisor approval.                                            | Must         |
| WO-07  | Supervisor sign-off before closure; block closure while mandatory items or labour hours are missing.                                                                | Must         |
| WO-08  | Emergency path: top priority, approval bypass, immediate notification, mandatory post-completion root cause.                                                        | Must         |
| WO-09  | Work requests (raise by QR scan) with approve/reject-with-reason and one-click conversion to a linked work order.                                                   | Should       |
| WO-10  | Attach trigger context to every generated work order (schedule rule, or signal, reading and threshold, or prediction score and confidence).                         | Must         |
| WO-11  | Versioned procedures (steps, safety warnings, reference documents) attachable to work orders; publication needs approval.                                           | Should       |
| WO-12  | Immutable activity timeline per work order.                                                                                                                         | Must         |

### 8.3 Checklists: Master Checklist Approach (Core)

| **ID** | **Requirement**                                                                                                                                                 | **Priority** |
| :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| CL-01  | One versioned Master Template per asset class; edits create a new version and prior versions are preserved; publication requires approval.                      | Must         |
| CL-02  | Assign the master to individual assets; each asset inherits it and may carry per-asset tolerance overrides and added/removed items without altering the master. | Must         |
| CL-03  | Reusable item library so common items are defined once and reused across templates.                                                                             | Should       |
| CL-04  | Item types: checkbox, yes/no, pass/fail, numeric (min/max), text, dropdown, date, photo, signature, section header.                                             | Must         |
| CL-05  | Categories: pre-op/startup, post-op/shutdown, autonomous operator, safety/LOTO, calibration, quality/poka-yoke.                                                 | Must         |
| CL-06  | Mandatory items, live completion progress; out-of-range values raise an alert and block completion until addressed.                                             | Must         |
| CL-07  | Store each completed checklist with the work order, template version and signatures, immutable after sign-off.                                                  | Must         |
| CL-08  | Master updates apply to future instances; in-progress instances keep the version they started with.                                                             | Should       |

### 8.4 Preventive Maintenance Module (PM)

| **ID** | **Requirement**                                                                                                                         | **Priority** |
| :----- | :-------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| PM-01  | Calendar schedules: daily to yearly, custom intervals and calendar rules (e.g. first Monday).                                           | Must         |
| PM-02  | Runtime-based (e.g. every 500 hours) and cycle-based (e.g. every 10,000 strokes) schedules from meter readings.                         | Must         |
| PM-03  | Combined triggers (whichever comes first) and bulk creation of plans across assets.                                                     | Should       |
| PM-04  | Meter registry with manual or automated readings.                                                                                       | Must         |
| PM-05  | Auto-generate a work order with the asset's master checklist, assignee, parts and due date; schedule the next occurrence on completion. | Must         |
| PM-06  | Advance reminders, overdue escalation, and suspend/deactivate plans without deleting history.                                           | Must         |
| PM-07  | PM compliance = (PM completed on time ÷ PM due) × 100 by asset, site and team.                                                          | Must         |
| PM-08  | Flag PM plans that fire too often or too rarely and suggest interval changes.                                                           | Could        |
| PM-09  | Full operation with no sensor infrastructure; checklist-only use is a first-class mode.                                                 | Must         |

### 8.5 Condition-Based Maintenance Module (CBM)

| **ID** | **Requirement**                                                                                                                                                   | **Priority** |
| :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| CB-01  | Ingest telemetry via edge gateway or historian (OPC-UA, Modbus, MQTT) or REST webhook; no direct sensor connections.                                              | Must         |
| CB-02  | Time-series store separate from transactional data; map tags to asset signals.                                                                                    | Must         |
| CB-03  | Rule engine per asset or class with alert/warning/critical levels and multi-condition logic (e.g. vibration AND temperature).                                     | Must         |
| CB-04  | Hysteresis and a re-trigger interval so a signal staying above threshold does not flood alarms or duplicate work orders (ISA-18.2) [15].                          | Must         |
| CB-05  | Alarm lifecycle: raised → acknowledged → escalated → work order generated → resolved.                                                                             | Must         |
| CB-06  | Severity-based actions (warning → request/notification; critical → work order and optional asset status change); alarms ranked by severity and asset criticality. | Must         |
| CB-07  | Live signal values and trends per asset with alarm markers.                                                                                                       | Must         |
| CB-08  | Auto-clear alarms when the condition normalises; the work order still needs normal sign-off.                                                                      | Should       |
| CB-09  | Accept manually entered readings as a signal source.                                                                                                              | Should       |
| CB-10  | Pilot a rule on selected assets or replay it on history before site-wide use.                                                                                     | Could        |
| CB-11  | Alert on stale or missing signals.                                                                                                                                | Should       |

### 8.6 Predictive Maintenance Module (PdM)

| **ID** | **Requirement**                                                                                                                       | **Priority** |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------ | :----------- |
| PD-01  | Consume the CBM sensor stream (soft dependency); allow a baseline period during which CBM thresholds keep protecting assets.          | Must         |
| PD-02  | Pipeline: cleaning → feature extraction (e.g. RMS, FFT, kurtosis) → model inference → prediction [14].                                | Must         |
| PD-03  | Baseline models (trend regression, anomaly detection) plus a pluggable interface for others.                                          | Must         |
| PD-04  | Output failure probability and/or RUL with confidence, contributing signals, suspected failure mode, severity and recommended action. | Must         |
| PD-05  | Generate work orders above per-asset-class thresholds through the same core flow, checking stock for required parts.                  | Must         |
| PD-06  | Technicians confirm or reject each prediction; feedback is stored for retraining and false-positive review.                           | Must         |
| PD-07  | Model versioning, per-class assignment, enable/disable, and tracking of precision, false-alarm rate and lead time.                    | Should       |
| PD-08  | Store input data window and model version with each prediction; fall back to CBM/PM rules when data is insufficient.                  | Must         |
| PD-09  | Hybrid strategies: PM on standard assets, CBM/PdM on critical ones; list assets predicted to fail before their next PM.               | Should       |

### 8.7 Users, Teams, Access, Licensing & Audit (Core)

| **ID** | **Requirement**                                                                                                                                            | **Priority** |
| :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| AC-01  | Local email/password authentication, MFA/SSO where configured, session timeout, account lockout and password reset. First-run registration uses local credentials; Google-based signup/OAuth is out of scope for V1. | Must |
| AC-02  | Four built-in roles—Admin, Manager, Supervisor and Operator/Technician—plus Admin-defined custom roles and scope (site / asset class / all), per Section 10. | Must |
| AC-03  | Evaluate access from (module, action) permissions only; support multiple roles per user and scope permissions by organization, site, asset class or asset. Role hierarchy does not implicitly grant permissions. | Must |
| AC-04  | User accounts are deactivated, never deleted; store skills and certifications with expiry alerts.                                                          | Should       |
| AC-05  | Teams: create teams with a designated lead; users may belong to several teams; link teams to sites or asset classes.                                       | Must         |
| AC-06  | Assign work orders to a team; the lead allocates to individuals; show team workload and capacity.                                                          | Must         |
| AC-07  | Module configuration shall control which platform capabilities are enabled for the deployment; organization-level and workflow/node configuration is managed by Admin, while day-to-day module operations are managed by Manager and authorized operational roles. | Must |
| AC-08  | Enable or disable supported modules for an existing deployment without changing the core work-order execution workflow.                                    | Must         |
| AC-09  | Immutable audit log of creates, edits, deletes, status changes, logins, approvals and role/configuration changes; 7-year default retention; exportable.    | Must         |
| AC-10  | Electronic signatures for regulated (pharma, defence) sign-off.                                                                                            | Should       |
| AC-11  | First-run registration shall use local email/password only, create the first user as SETUP_PENDING, auto-assign Admin, complete organization setup transactionally, and disable bootstrap registration afterward. Additional users are provisioned by authorized Admin/Manager workflows within role-assignment policy. | Must |

### 8.8 Notifications & Real-Time Collaboration (Core)

| **ID** | **Requirement**                                                                                                                                                                    | **Priority** |
| :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| NC-01  | Deliver in-app, push, email and SMS/instant-message notifications for assignments, status changes, due/overdue, alarms, predictions and low stock.                                 | Must         |
| NC-02  | Per-user routing by channel and event type; emergency notifications cannot be disabled; track acknowledgement.                                                                     | Must         |
| NC-03  | Escalation rules by time and hierarchy (e.g. unacknowledged critical alarm escalates to the Supervisor after N hours).                                                             | Must         |
| NC-04  | Real-time threaded conversation scoped to a work order or asset: comments, photos, files and @mentions delivered instantly and kept permanently (no deletion; edits keep history). | Must         |
| NC-05  | Live updates: status changes and new comments appear for all viewers of a work order or dashboard without refresh; team broadcasts.                                                | Should       |
| NC-06  | Reminders for PM due dates and warranty, contract and certification expiry.                                                                                                        | Should       |

### 8.9 Inventory, Vendor & OEM (Core)

| **ID** | **Requirement**                                                                                                                                             | **Priority** |
| :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| SP-01  | Parts with stock, reorder point, cost and vendor across storerooms; receipt, issue, return, transfer and adjustment update stock in real time.              | Must         |
| SP-02  | Record consumption against work orders; low-stock alerts, reorder triggers and purchase orders with approval; flag shortages when a work order needs parts. | Must         |
| SP-03  | Link parts to assets (BOM), suggest and reserve parts, barcode scanning and cycle counts.                                                                   | Should       |
| SP-04  | Vendor directory: contacts, linked assets/parts, work history, contracts/SLA with expiry alerts.                                                            | Must         |
| SP-05  | Share a specific work order with a vendor under scoped permissions; require a service report before closure; track vendor cost and performance.             | Must         |
| SP-06  | OEM as a distinct external stakeholder with consent-based, scoped external access (health data, PM plans, spare parts).                                     | Should       |
| SP-07  | Track warranty and AMC coverage, flag work orders on warranted assets, import OEM-recommended schedules.                                                    | Should       |

### 8.10 Reporting, Mobile & Platform Services (Core)

| **ID** | **Requirement**                                                                                                                  | **Priority** |
| :----- | :------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| RA-01  | Role-based dashboards (Operator/Technician: assigned tasks; Supervisor: team compliance, overdue work and workload; Manager: operational KPIs and cross-team work; Admin: organization/system configuration status) with authorized drill-down. | Must |
| RA-02  | KPIs: PM compliance, MTTR, MTBF, uptime, planned-vs-reactive ratio, maintenance cost.                                            | Must         |
| RA-03  | Standard reports filterable by date, asset, site, team, type and trigger source; export PDF/Excel/CSV; scheduled email delivery. | Must         |
| RA-04  | Module-aware analytics when licensed: alarm volume and response time (CBM); prediction precision and lead time (PdM).            | Should       |
| RA-05  | Audit-ready evidence pack per asset or work order (checklist, readings, photos, signatures, approvals).                          | Must         |
| MB-01  | Web plus iOS/Android apps with offline-first execution, pending-sync indicator and conflict handling.                            | Must         |
| MB-02  | QR/barcode scan for instant asset context, camera capture and signature capture.                                                 | Must         |
| MB-03  | Settings for numbering, priorities, status names, custom fields and asset classes; sector behaviour by configuration.            | Must         |
| MB-04  | Bulk import of assets, parts and users with a validation report; export of records.                                              | Should       |
| MB-05  | REST APIs, webhooks, and OPC-UA/MQTT and ERP connectors.                                                                         | Must         |

## 9. Non-Functional Requirements

| **Category**             | **Requirement**                                                                                                                                                                  |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Performance              | Page load ≤ 3 s; work-order create/update ≤ 1 s; dashboards ≤ 5 s; 500+ concurrent users per deployment; defined alarm-to-work-order latency target for CBM-enabled deployments. |
| Scalability              | Core + PM runs as a light footprint; CBM/PdM scale independently of the core; up to 100,000 assets per deployment, subject to infrastructure configuration.                      |
| Availability             | 99.5% uptime; RTO ≤ 4 h, RPO ≤ 1 h; mobile execution continues offline during outages.                                                                                           |
| Security                 | TLS 1.2+, AES-256 at rest, MFA/SSO, OWASP Top 10 protection, Organization-level data isolation and access control.                                                               |
| Auditability & usability | Immutable 7-year audit log; e-signature for regulated deployments; key actions in ≤ 3 taps; WCAG 2.1 AA; standards-aligned (ISA-95, ISA-18.2, ISO 13374/13381) [14][15].         |

## 10. User Roles & Permissions

The platform uses RBAC with four built-in internal roles: Admin, Manager, Supervisor and Operator/Technician. Admins can define custom roles using the product-controlled permission catalogue. The business hierarchy is **Admin → Manager → Supervisor → Operator/Technician**, but this hierarchy represents responsibility and escalation—not automatic permission inheritance. Every request is authorized using explicit permission grants, module availability and data/resource scope.

### 10.1 Roles

| **Role** | **Responsibility** |
| :--- | :--- |
| **Admin** | Organization and system configuration authority. Manages organization profile/settings, workflow definitions and nodes, configuration policies, the role/permission catalogue, custom role definitions, and deployment/module configuration. Does not manage day-to-day maintenance operations by default. The first-run account is automatically assigned Admin. |
| **Manager** | Owns day-to-day operational management across enabled modules: operational users and teams at permitted lower role levels, assets and locations, Work Requests, Work Orders, PM schedules, operational review queues, and workload/reporting. Cannot edit organization/system settings, workflow definitions/nodes, module entitlements, or the role/permission catalogue. |
| **Supervisor** | Coordinates one or more authorized teams/sites: triages requests, assigns work within scope, monitors workload and overdue work, reviews execution, verifies work and approves corrective actions when the required permission is granted. Cannot change organization/system configuration or define roles/permissions. |
| **Operator / Technician** | Executes assigned work: opens permitted Work Orders, follows procedures/checklists, captures readings, photos and other evidence, and submits work for review. No organization/system configuration or default approval rights. |
| **Custom roles** | Admin-defined combinations of (module, action) permissions, with applicable scopes. Examples: Quality Inspector, Reliability Engineer, Requester (raise requests only), Store Keeper, or a specialized operational role. |
| **Vendor / OEM (external)** | Scoped external access only: a vendor sees only Work Orders shared with it; an OEM sees equipment data only where the organization explicitly provides access/consent. These are external access profiles, not positions in the internal four-role hierarchy. |

### 10.2 Initial Setup and Role Boundaries

- Initial registration remains a one-time bootstrap flow. The first user registers with local email/password, is created as setup-pending, and is automatically assigned **Admin** before creating the organization. After the two-step organization setup succeeds, the user is activated and bootstrap registration is disabled. Google-based signup/OAuth is not included in V1.
- The initial Admin provisions the first Manager. Afterward, Managers may create/invite operational users such as Supervisors and Operators/Technicians only within the roles and scope they are authorized to assign. Admin remains responsible for creating custom roles and changing the permission catalogue.
- Admin is configuration-focused; Manager is operations-focused. Do not give either role broad access to the other's responsibility area merely because of its place in the hierarchy. If an exceptional cross-duty grant is required, it must be explicit, justified and audit-logged.
- Managers must not grant Admin or Manager role assignments unless a specific permission policy explicitly allows it; the V1 default is that only Admin manages Admin/Manager-level access.

### 10.3 RBAC Rules

- Permissions are (module, action) pairs mapped to roles via a role-permission table; code never checks a role name as the sole authorization rule, only whether the user's roles collectively grant the permission.
- A user may hold several roles (effective permissions are the union); each assignment may carry a scope (site / asset class / all), e.g. sign-off limited to the Supervisor's own facility. Multiple-role grants do not bypass module entitlements, resource scope or business rules.
- System roles can have permission grants edited only through authorized role/permission administration; they cannot be deleted. The last active Admin cannot remove their own Admin rights or leave the installation without an authorized configuration administrator.
- The API/service layer checks RBAC permission and module entitlement for every protected request and re-checks resource scope; frontend hiding is not an authorization boundary.
- A configurable "no self-sign-off" policy prevents signing off one's own work (mandatory for regulated configurations). All role changes and configuration-sensitive access changes are audit-logged.

## 11. Product Architecture & Configuration

| **Layer**      | **Components**                                                                                                                                                            | **Licensing**                                           |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------ |
| Client & API   | Web dashboard, offline-first mobile app, API gateway checking RBAC permission **and** module entitlement on every request.                                                | Always on                                               |
| Core           | Identity & Access, Licensing, Asset Registry (ISA-95 hierarchy/Locations), Work Order & Execution Engine, Notifications, Inventory, Vendor/OEM, Collaboration, Reporting. | Always on                                               |
| PM / CBM / PdM | PM: scheduler and master checklists. CBM: ingestion, rule engine, alarms. PdM: features, inference, feedback.                                                             | configured per deployment; PdM builds on CBM ingestion. |

| Data & integration | Relational DB, time-series DB, OPC-UA/Modbus/MQTT connectors, ERP connector. | Always on |
| :----------------- | :--------------------------------------------------------------------------- | :-------- |

Every work order follows one path: trigger → plan/assign → notify → execute (checklist, evidence) → review → sign-off → close → learn. Admin owns organization/system configuration, including workflow definitions/nodes and module configuration. Manager owns day-to-day operational administration across enabled maintenance modules; Supervisors coordinate and review within scope, and Operators/Technicians execute assigned work. Modules can be activated or deactivated through authorized system configuration without changing the core maintenance workflow.

## 12. Phasing, Scope & Success Metrics

| **Phase (indicative)** | **Content**                                                                                                                                         | **Timeline (Indicative)** |
| :--------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| 1. Core + PM           | Asset Registry, work orders, master checklists, RBAC/teams, licensing, notifications, collaboration, mobile offline, PM scheduler, basic reporting. | Month 1–2                 |
| 2. CBM                 | Ingestion, rule engine, alarm lifecycle, live signals; deeper inventory, vendor and warranty features.                                              | Month 2–4                 |
| 3. PdM & ecosystem     | Feature pipeline, inference and feedback loop, module-aware analytics, OEM integration / OEM information, floor plans.                              | Month 3–5                 |

**Out of scope:** general ledger, HR/payroll, production planning (MES), direct PLC/SCADA control, digital twin, energy management. **Success metrics:** PM compliance ≥ 90%; planned-to-reactive ratio 80:20; 100% digital work orders within 6 months; module activation for an existing deployment on the same day with no downtime; technician confirmation rate of predictions tracked per asset class.

## 13. Risks & Open Decisions

| **Risk / Decision**                                     | **Position**                                                                                                  |
| :------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------ |
| Alarm flooding and duplicate work orders                | Hysteresis, re-trigger interval, pilot on few assets (CB-04, CB-10).                                          |
| Scarce failure history for PdM                          | Start with anomaly detection/trend regression and technician feedback (PD-03, PD-06).                         |
| PdM depends on CBM ingestion                            | Sequence CBM before PdM (PD-01).                                                                              |
| External OEM access differs from normal internal access | No direct OEM access in V1; OEM details, warranty and AMC information will be maintained for asset reference. |
| Open: are Checklist and Scheduler separately sellable?  | This PRD treats PM (scheduler + master checklists) as one module; decision pending.                           |

## 14. References

1. MaintainX, "2025 State of Industrial Maintenance." [https://www.getmaintainx.com/state-of-industrial-maintenance-2025](https://www.getmaintainx.com/state-of-industrial-maintenance-2025)
2. OxMaint, "Preventive vs Predictive Maintenance." [https://oxmaint.com/article/preventive-vs-predictive-maintenance](https://oxmaint.com/article/preventive-vs-predictive-maintenance)
3. ReliaMag, "Predictive Maintenance Adoption Rates." [https://reliamag.com/guides/predictive-maintenance-adoption-rates/](https://reliamag.com/guides/predictive-maintenance-adoption-rates/)
4. Heavy Vehicle Inspection, "Predictive vs Preventive Fleet Maintenance Strategy Guide 2026." [https://heavyvehicleinspection.com/blog/post/predictive-vs-preventive-fleet-maintenance-strategy-2026](https://heavyvehicleinspection.com/blog/post/predictive-vs-preventive-fleet-maintenance-strategy-2026)
5. IBM, "Maximo Asset Performance Management." [https://www.ibm.com/products/maximo/asset-performance-management](https://www.ibm.com/products/maximo/asset-performance-management)
6. IBM Docs, "Maximo Predict overview." [https://www.ibm.com/docs/en/mhmpmh-and-p-u/cd?topic=overview-maximo-predict](https://www.ibm.com/docs/en/mhmpmh-and-p-u/cd?topic=overview-maximo-predict)
7. MaintainX Help Center, "Set Up Condition-Based Maintenance," "About Connected Data," "About Meters." [https://help.getmaintainx.com/set-up-condition-based-maintenance](https://help.getmaintainx.com/set-up-condition-based-maintenance) | [https://help.getmaintainx.com/about-connected-data](https://help.getmaintainx.com/about-connected-data) | [https://help.getmaintainx.com/about-meters](https://help.getmaintainx.com/about-meters)
8. Fiix, "Condition-Based Maintenance with FactoryTalk Optix"; Fiix CMMS and Asset Risk Predictor feature list. [https://fiixsoftware.com/optix/](https://fiixsoftware.com/optix/) | [https://fiixsoftware.com/downloads/Fiix-cmms-and-arp-feature-list.pdf](https://fiixsoftware.com/downloads/Fiix-cmms-and-arp-feature-list.pdf)
9. Limble and VibeCloud integration announcement, PRNewswire, 26 March 2026. [https://www.prnewswire.com/news-releases/limble-and-vibecloud-integrate-predictive-maintenance-insights-with-work-order-execution-302723960.html](https://www.prnewswire.com/news-releases/limble-and-vibecloud-integrate-predictive-maintenance-insights-with-work-order-execution-302723960.html)
10. Limble, "Best Predictive Maintenance Software for Manufacturing" (eMaint profile). [https://limble.com/learn/best-predictive-maintenance-software-manufacturing](https://limble.com/learn/best-predictive-maintenance-software-manufacturing)
11. Tractian, "Top 5 Best Predictive Maintenance Software in 2026"; "Condition Monitoring vs Predictive Maintenance." [https://tractian.com/en/blog/best-predictive-maintenance-software-pm](https://tractian.com/en/blog/best-predictive-maintenance-software-pm) | [https://tractian.com/en/blog/condition-monitoring-vs-predictive-maintenance](https://tractian.com/en/blog/condition-monitoring-vs-predictive-maintenance)
12. UpKeep, "Preventive Maintenance Software"; "CMMS Software." [https://upkeep.com/product/preventive-maintenance](https://upkeep.com/product/preventive-maintenance) | [https://upkeep.com/product/cmms-software/](https://upkeep.com/product/cmms-software/)
13. OxMaint, "IoT Sensor Integration with CMMS"; "Predictive Maintenance for Building Systems"; "Smart Sensors & IoT in Power Plants." [https://oxmaint.com/article/iot-sensor-integration-with-cmms-for-predictive-maintenance](https://oxmaint.com/article/iot-sensor-integration-with-cmms-for-predictive-maintenance) | [https://oxmaint.com/blog/post/predictive-maintenance-building-systems-ai-iot](https://oxmaint.com/blog/post/predictive-maintenance-building-systems-ai-iot) |

[https://oxmaint.com/industries/power-plant/smart-sensors-iot-power-plant-predictive-maintenance](https://oxmaint.com/industries/power-plant/smart-sensors-iot-power-plant-predictive-maintenance)

14. ISO 13381-1 (Prognostics) and ISO 13374-2 (Condition monitoring data processing). [https://www.iso.org/standard/51436.html](https://www.iso.org/standard/51436.html) | [https://standards.globalspec.com/std/1019392/iso-13374-2](https://standards.globalspec.com/std/1019392/iso-13374-2)
15. International Society of Automation, ISA-95 (enterprise–control integration) and ISA-18.2 (alarm management). [https://www.isa.org](https://www.isa.org/)
16. MaintainX, "Vendor Management," "Asset Connect," "Parts Inventory Management," "Collaboration Tools"; UpKeep, "Floor Plans." [https://www.getmaintainx.com/use-cases/vendor-management](https://www.getmaintainx.com/use-cases/vendor-management) | [https://www.getmaintainx.com/asset-connect](https://www.getmaintainx.com/asset-connect) | [https://www.getmaintainx.com/use-cases/parts-inventory-management](https://www.getmaintainx.com/use-cases/parts-inventory-management) | [https://getmaintainx.com/blog/respond-faster-with-new-and-improved-collaboration-tools](https://getmaintainx.com/blog/respond-faster-with-new-and-improved-collaboration-tools) | [https://upkeep.com/features/floor-plan-software](https://upkeep.com/features/floor-plan-software)
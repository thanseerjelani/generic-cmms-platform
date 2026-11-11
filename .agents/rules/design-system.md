---
trigger: always_on
---

# Design System Rules

These permanent principles govern the visual language, design tokens, and user interface standards across all web and mobile modules in Generic CMMS.

## 1. Design Identity: Adaptive Telemetry & Field Ergonomics

Generic CMMS adheres to the **Adaptive Telemetry** design system. The interface bridges two distinct industrial environments: **high-density control room planning (Web)** and **high-clarity shop-floor execution (Mobile/Tablet)**, while natively surfacing Preventive (PM), Condition-Based (CBM), and Predictive (PdM) maintenance intelligence.

Key characteristics:
- **Tone**: Modern industrial, calm, high-contrast, telemetry-driven, and tactile.
- **Zero-Noise Surfaces**: Surfaces and structural chrome remain neutral and understated so that asset health states, CBM threshold breaches, and PdM anomaly alerts command immediate visual attention.
- **Theme Support**: Seamless dual-theme support via CSS variable tokens toggled by the `.dark` class on the root document:
  - **Daylight / High-Glare Mode (Light)**: High-contrast crisp surfaces optimized for bright office environments and outdoor/sunlit field operations.
  - **Low-Light / Plant Floor Mode (Dark)**: Deep slate/carbon surfaces with reduced halation for control rooms and dimly lit mechanical spaces.
- **Typography**:
  - Body & UI Controls: `font-sans` (`Inter`, `Plus Jakarta Sans`, `system-ui`, `sans-serif`) — clean legibility at all sizes.
  - Telemetry, Asset IDs, Work Order Codes, Sensor Readings & Timestamps: `font-mono` (`JetBrains Mono`, `monospace`) with `tabular-nums` enforced for vertical alignment in tables and live gauges.
  - Display & Section Headers: `font-display` (`Space Grotesk` or `Manrope`, `sans-serif`) — tight tracking (`tracking-tight`) for authoritative hierarchy.
- **Context-Aware Density**:
  - **Desktop / Planner View (`lg:` and up)**: Compact, multi-column tabular layouts, split-pane master-detail views, and keyboard-first workflows.
  - **Mobile / Field Technician View (`< lg`)**: Touch-first ergonomics (`min-h-[44px]` interactive targets), progressive disclosure, card-based work queues, and thumb-zone primary actions.

## 2. Semantic Theme Tokens & Styling Rules

All styling must be implemented with Tailwind CSS v3 using defined theme tokens. **Never hardcode hex values (e.g. `#1e293b`), arbitrary RGB values, or raw Tailwind palette classes (e.g. `bg-emerald-500`) when semantic tokens exist.**

### Semantic Color Tokens
- **Canvas & Layered Surfaces**:
  - Base Canvas: `bg-background`, `text-foreground`
  - Elevated Cards & Panels: `bg-card`, `text-card-foreground`, `border-border`
  - Recessed / Telemetry Wells (for charts, sensor logs, code blocks): `bg-muted/50`, `border-border/60`
- **Primary Actions (Work Order Execution & Primary CTA)**: `bg-primary`, `text-primary-foreground`, `hover:bg-primary/90`.
- **Secondary Actions**: `bg-secondary`, `text-secondary-foreground`, `hover:bg-secondary/80`.
- **Muted & Metadata**: `bg-muted`, `text-muted-foreground`, `border-muted`.
- **Destructive / Critical Fault**: `bg-destructive`, `text-destructive-foreground`, `border-destructive/30`.
- **Operational & Maintenance Status Accents**:
  - **Healthy / Operational / PM Completed (`success`)**: `text-success`, `bg-success/10`, `border-success/30`.
  - **CBM Threshold Warning / Due Soon (`warning`)**: `text-warning`, `bg-warning/10`, `border-warning/30`.
  - **Breakdown / Overdue / Critical Alarm (`destructive`)**: `text-destructive`, `bg-destructive/10`, `border-destructive/30`.
  - **Scheduled PM / PdM Insight / Active Work (`info`)**: `text-info`, `bg-info/10`, `border-info/30`.
- **Navigation & Application Shell**: `bg-sidebar-bg`, `text-sidebar-fg`, `border-sidebar-border`, `hover:bg-sidebar-hover`, `bg-sidebar-activeBg`, `text-sidebar-activeFg`.

### Visual Hierarchy, Borders & Elevation
- ** Crisp Structural Framing**: Prefer crisp `1px` borders (`border-border`) with subtle radius (`rounded-md` for inputs/badges, `rounded-lg` for cards/modals) over heavy drop shadows.
- **Elevation Tokens**: Use `shadow-card` for resting panels, `shadow-card-hover` for interactive asset/work-order cards, `shadow-card-elevated` for popovers/modals, and `shadow-glow-sm` sparingly for active telemetry/PdM alerts.
- **Accessibility & Non-Color Redundancy**: Never rely on color alone to communicate maintenance status or priority. Always pair status colors with a distinct icon, geometric indicator (dot/pill/triangle), or explicit `font-mono` status label.

## 3. Maintenance Domain UI Patterns (PM, CBM, PdM & Work Orders)

To unify the shared Work Order engine across preventive, condition-based, and predictive workflows:
1. **Work Order Origin Badges**: Clearly distinguish work order triggers using standardized badge formatting (`PM` = Scheduled, `CBM` = Sensor/Threshold Triggered, `PdM` = AI/Anomaly Forecast, `CM` = Reactive/Corrective).
2. **Telemetry & Sensor Readouts**: Always render numerical readings, units (e.g., `mm/s`, `°C`, `PSI`, `hrs`), and threshold limits in `font-mono tabular-nums` so operators can scan anomalies instantly.
3. **Progressive Disclosure**: Keep primary table rows and mobile cards focused on **Asset, Trigger/Symptom, Priority, Assignee, and SLA/Due State**. Place deep sensor history, PM checklists, and audit logs inside expandable drawers, tabs, or detail views.

## 4. Shared UI Standards & Components

Always reuse existing shared components from `src/components/ui/` and `src/components/feedback/`:

1. **Buttons (`Button.tsx`)**:
   - Always use the shared `Button` component with standard variants:
     `primary` | `secondary` | `destructive` | `outline` | `ghost` | `link` | `warning`
   - Use the `isLoading` prop to display the built-in spinner and disable repeated clicks during pending async operations.
   - Ensure touch-friendly sizing on mobile viewports (`size="lg"` or full-width primary actions in field views).
2. **Modals (`Modal.tsx`)**:
   - Use `Modal.tsx` as the foundational dialog primitive for accessible focus management, Escape key handling, and backdrop dismissal.
3. **Confirmations (`ConfirmDialog.tsx`)**:
   - **Mandatory for confirmations**: Use `ConfirmDialog` for all state-critical or destructive workflows (e.g., closing/canceling Work Orders, overriding CBM/PdM alarms, revoking roles, deactivating assets, archiving records).
   - Supported variants: `destructive`, `warning`, `primary`, `neutral`.
   - Supports async confirmation (`onConfirm: () => Promise<void>`), preventing accidental dismissal or repeat clicks while processing.
   - **Do NOT build custom or inline confirmation modals.**
4. **Form Dialogs**:
   - Use dedicated feature modal components (e.g., `EditUserProfileModal`, `AssignRoleModal`) wrapping `Modal.tsx` for multi-field data entry or selection lists.
5. **Feedback & Alerts (`Alert.tsx`)**:
   - Use `Alert.tsx` for error banners, threshold warnings, and system callouts with semantic variants (`error`, `warning`, `info`, `success`).

## 5. Design Scope & Cross-Module Consistency

- **Application Shell**: All pages must render inside the standardized `AppShell.tsx`, preserving `SidebarNavigation`, `GlobalHeader`, `Breadcrumbs`, and `ThemeToggle`.
- **Unified Platform Experience**: All modules (Assets, Work Orders, PM Schedules, CBM/PdM Rules, Inventory, Users) must share identical badge proportions, table header treatments, filter bar layouts, and action button placements.
- **No Rogue Redesigns**: Do not introduce arbitrary fonts, hardcoded colors, or one-off layout containers. Every screen must look and behave like part of the unified Adaptive Telemetry system.
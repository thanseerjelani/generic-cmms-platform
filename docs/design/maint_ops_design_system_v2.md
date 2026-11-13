# MaintOps Design System

**Version:** 2.0  
**Date:** 2026-11-06  
**Target:** On-Premises CMMS (Web Control Center + Field Mobile)

---

## 1. Philosophy

> *“The Mission-Critical Cockpit”* — Maintenance and telemetry data visualized as a high-reliability industrial instrument. Calm and structured during normal operations; unmistakable when equipment health degrades.

**Core rules:**

- **Micro-Hairline Grid** — Wide operational tables, asset trees, and sensor logs are anchored by crisp `1px` structural borders, preventing horizontal eye-drift across 10+ columns.
- **Zero-Noise Surfaces** — Structural chrome (sidebars, cards, headers) uses desaturated carbon-slate neutrals so live CBM/PdM telemetry and fault states command immediate visual priority.
- **Tabular Precision** — Three-font system with mandatory `tabular-nums` on all monospace metrics, ensuring live sensor values, timestamps, and Work Order IDs align vertically down to the pixel.
- **Dual-Environment Ergonomics** — Crisp `4px–6px` geometry paired with context-aware density: high-density rows for desktop planners and `44px+` touch targets for gloved or mobile field technicians.

---

## 2. Typography

### Font Stack

| Role | Family | Variable / Token | Usage |
|---|---|---|---|
| **Display** | Space Grotesk | `--font-display` (`font-display`) | Page titles, module headers, KPI hero metrics |
| **Body** | Inter | `--font-sans` (`font-sans`) | Controls, descriptions, table cells, navigation |
| **Mono** | JetBrains Mono | `--font-mono` (`font-mono`) | Work Order IDs, Asset tags, CBM/PdM sensor readouts (`mm/s`, `°C`, `PSI`), SLA timers, dates |

**Google Fonts import:**

```css
@import url('https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,400..700;1,14..32,400..700&family=JetBrains+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap');
```

### Type Scale

| Token | Size | Weight | Usage |
|---|---:|---:|---|
| `text-2xl + font-bold tracking-tight` | 24px | 700 | Page titles (H1) |
| `text-lg + font-semibold tracking-tight` | 18px | 600 | Section & drawer headings (H2) |
| `text-base + font-semibold` | 16px | 600 | Card headers, modal titles (H3) |
| `text-sm + font-semibold` | 14px | 600 | Table primary values (Asset Name, WO Title) |
| `text-sm + font-medium` | 14px | 500 | Body text, form inputs, navigation labels |
| `text-xs + font-medium tabular-nums (mono)` | 12px | 500 | Sensor values, Work Order codes, SLA timers |
| `text-[11px] + font-semibold (uppercase)` | 11px | 600 | Table column headers, property grid labels |
| `text-[11px] + font-bold (mono, uppercase)` | 11px | 700 | Status badges, maintenance trigger tags (PM, CBM, PdM) |

---

## 3. Color Palette

### Light Theme — Daylight / High-Glare Field Mode

| Token | Value | Role |
|---|---|---|
| `--color-background` (`bg-background`) | `#f4f6f8` | Page canvas behind cards and tables |
| `--color-card` (`bg-card`) | `#ffffff` | Primary surface for tables, cards, modals |
| `--color-muted` (`bg-muted`) | `#eef1f5` | Table headers, recessed telemetry wells, subtle fills |
| `--color-secondary` (`bg-secondary`) | `#e2e8f0` | Secondary action buttons, filter pills, hover states |
| `--color-border` (`border-border`) | `#dce1e8` | Crisp 1px structural gridlines and dividers |
| `--color-foreground` (`text-foreground`) | `#0f172a` | High-contrast text, primary headings |
| `--color-muted-foreground` (`text-muted-foreground`) | `#475569` | Secondary text, engineering units, icons |
| `--color-primary` (`bg-primary`) | `#1d4ed8` | Brand, primary CTAs (Dispatch, Complete WO), active bars |
| `--color-sidebar-bg` (`bg-sidebar-bg`) | `#0f172a` | High-contrast anchored navigation rail |
| `--color-ring` (`ring-ring`) | `rgba(29,78,216,0.35)` | Accessible keyboard & input focus rings |

### Dark Theme — Control Room / Low-Light Plant Floor Mode

Uses Deep Carbon Slate (`#090d14`) instead of pure `#000000` to prevent OLED scroll smearing and text halation during long shifts.

| Token | Value | Role |
|---|---|---|
| `--color-background` (`bg-background`) | `#090d14` | Page canvas (deep carbon slate) |
| `--color-card` (`bg-card`) | `#111722` | Card, table, and modal surfaces |
| `--color-muted` (`bg-muted`) | `#18202f` | Input backgrounds, table headers, telemetry wells |
| `--color-secondary` (`bg-secondary`) | `#1e293b` | Hover states, secondary buttons, elevated controls |
| `--color-border` (`border-border`) | `#232e42` | Crisp 1px structural borders and cell dividers |
| `--color-foreground` (`text-foreground`) | `#f1f5f9` | High-contrast text, headings |
| `--color-muted-foreground` (`text-muted-foreground`) | `#8b9bb4` | Secondary text, engineering units, inactive icons |
| `--color-primary` (`bg-primary`) | `#3b82f6` | Brand, primary CTAs, active indicators |
| `--color-sidebar-bg` (`bg-sidebar-bg`) | `#06090e` | Recessed sidebar background |
| `--color-ring` (`ring-ring`) | `rgba(59,130,246,0.40)` | Accessible keyboard & input focus rings |

### Semantic Status & Maintenance Colors

| Status / Maintenance State | Background | Text | Border |
|---|---|---|---|
| Healthy / Online / PM Done (success) | `bg-success/10` (`#10b9811a`) | `text-success` (`#10b981`) | `border-success/30` |
| CBM Threshold Warning / Due Soon (warning) | `bg-warning/10` (`#f59e0b1a`) | `text-warning` (`#f59e0b`) | `border-warning/30` |
| Critical Fault / Asset Down / Overdue (destructive) | `bg-destructive/10` (`#ef44441a`) | `text-destructive` (`#ef4444`) | `border-destructive/30` |
| Active Work / PdM Anomaly Forecast (info) | `bg-info/10` (`#0ea5e91a`) | `text-info` (`#38bdf8`) | `border-info/30` |
| Decommissioned / Archived / Offline (muted) | `bg-muted` | `text-muted-foreground` | `border-border` |

---

## 4. Spacing & Sizing Scale

| Element | Desktop Planner (`lg:`) | Mobile Field Tech (`< lg`) |
|---|---|---|
| Page padding | `px-6 py-5` | `px-4 py-3` |
| Section gap | `space-y-4` (16px) | `space-y-3` (12px) |
| Card padding | `p-5` | `p-4` |
| Table header cell | `px-4 py-2.5` | Stacked Card View |
| Table row cell | `px-4 py-2.5` (Fits 16+ rows/screen) | `p-4` (`min-h-[48px]` touch row) |
| Control height (Inputs / Buttons) | `h-9` (36px) | `h-11` (44px) |
| Sidebar width (expanded) | 256px | Off-canvas Drawer |
| Sidebar width (collapsed) | 60px | Bottom Navigation Bar (56px tall) |
| Header height | 52px | 56px |

---

## 5. Border Radius

| Token | Value | Usage |
|---|---:|---|
| `--radius-sm` (`rounded`) | 4px | Buttons, inputs, status badges, PM/CBM/PdM tags |
| `--radius-md` (`rounded-md`) | 6px | Cards, data table containers, alert banners |
| `--radius-lg` (`rounded-lg`) | 8px | Modals (`Modal.tsx`), slide-over drawers, mobile bottom sheets |
| `rounded-full` | 9999px | Live status indicator dots, avatar bubbles only |

---

## 6. Elevation

**Structural Framing First:** Cards, panels, and tables are defined by a crisp 1px border (`border border-border bg-card`) paired with subtle elevation tokens.

**Standard Tokens:**

| Token | Value | Usage |
|---|---|---|
| `shadow-card` | `0 1px 2px 0 rgba(0, 0, 0, 0.05)` | Resting cards and table containers |
| `shadow-card-hover` | `0 4px 12px -2px rgba(0, 0, 0, 0.12)` | Interactive asset/work-order cards |
| `shadow-card-elevated` | `0 12px 24px -4px rgba(0, 0, 0, 0.24)` | Modals (`Modal.tsx`), command palettes, dropdowns |
| `shadow-glow-sm` | `0 0 12px -2px var(--color-destructive)` | Active critical CBM/PdM alarm states only |

---

## 7. Component Conventions

### Buttons (`Button.tsx`)

| Variant | Styling |
|---|---|
| **Primary** | `bg-primary text-primary-foreground hover:bg-primary/90 font-sans text-sm font-semibold px-4 h-9 rounded transition-colors` |
| **Secondary** | `bg-secondary text-secondary-foreground hover:bg-secondary/80 font-sans text-sm font-medium px-4 h-9 rounded` |
| **Outline / Ghost** | `border border-border bg-transparent text-foreground hover:bg-muted font-sans text-sm font-medium px-4 h-9 rounded` |
| **Destructive** | `bg-destructive text-destructive-foreground hover:bg-destructive/90 font-sans text-sm font-semibold px-4 h-9 rounded` |

Always use the `isLoading` prop for async submissions and `ConfirmDialog.tsx` for destructive/state-critical confirmations.

### Status & Telemetry Badges

```tsx
<span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-warning/30 bg-warning/10 font-mono text-[11px] font-bold uppercase tracking-wide text-warning">
  <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
  CBM · 14.8 mm/s
</span>
```

### Table Headers & Rows

- **Header Background:** `bg-muted` (seamlessly adapts to both Light and Dark themes without harsh black banding).
- **Header Text:** `text-muted-foreground font-sans font-semibold uppercase tracking-wider text-[11px]`.
- **Cell Borders:** Horizontal `border-b border-border`; optional subtle vertical divider `border-r border-border/50` for dense telemetry columns.
- **Row Hover:** `hover:bg-muted/50 transition-colors`.

### Input Fields

```css
background: bg-muted/60;
border: border border-border;
height: h-9;
padding: px-3;
border-radius: rounded;
font-size: text-sm;
color: text-foreground;
placeholder: text-muted-foreground;
outline: none;
focus: focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary;
```

### Mono Data Elements

All Work Order IDs (`WO-2026-0891`), Asset hierarchy codes (`PUMP-HX-04`), CBM sensor metrics (`84.2 °C`), SLA countdowns, and timestamps must use `font-mono tabular-nums` (JetBrains Mono).

---

## 8. Icons

**Library:** Lucide React

- **Inline / Table / Badge:** `w-3.5 h-3.5` or `w-4 h-4` (`strokeWidth={1.75}`).
- **Navigation / Toolbar Action buttons:** `w-4 h-4` or `w-5 h-5`.
- **Default color:** `text-muted-foreground` → `text-foreground` or `text-primary` on hover/active.

---

## 9. Animation

**Library:** Framer Motion

| Interaction | Configuration |
|---|---|
| Page / Panel mount | `initial={{ opacity: 0, y: 4 }}` `animate={{ opacity: 1, y: 0 }}` `transition={{ duration: 0.15, ease: "easeOut" }}` |
| Table rows | Zero stagger delay (render immediately so 50+ WorkOrder rows never feel laggy) |
| Inspection Drawer slide | `initial={{ x: "100%" }}` `animate={{ x: 0 }}` `transition={{ type: "tween", duration: 0.18, ease: "easeOut" }}` |
| Sidebar collapse | `animate={{ width: collapsed ? 60 : 256 }}` `transition={{ duration: 0.16, ease: "easeInOut" }}` |

---

## 10. Sidebar Navigation Structure (`AppShell.tsx`)

```text
[Brand & Site Switcher]                 ← 52px, Logo + Active Plant Selector

[Nav Group: Operations]
  • Cockpit Overview
  • Work Orders                           ← Shared Engine (All Triggers)
  • Field Dispatch & Schedule

[Nav Group: Maintenance Intelligence]
  • Preventive (PM)
  • Condition-Based (CBM)                 ← Live Threshold Rules & Sensors
  • Predictive (PdM)                      ← Anomaly Models & RUL Forecasts

[Nav Group: Plant & Logistics]
  • Assets & Hierarchy
  • Parts & Inventory

[Nav Group: Administration]
  • Users & Roles
  • System Configuration

[Collapse Toggle & Offline Sync Status]   ← fixed bottom
```

**Active item:** Left-edge 3px accent bar in `bg-primary`, `bg-sidebar-activeBg text-sidebar-activeFg font-medium`.

**Collapsed (60px):** Centered icons with instant 0ms tooltip labels on hover; group headers replaced by subtle 1px horizontal dividers.

**Mobile (`< lg`):** Collapses into a 56px fixed bottom bar (Work Orders, Scan QR, Assets, Alerts, More).

---

## Next Steps to Wire This Into the Codebase

1. Generate `tailwind.config.js` and `globals.css` variables: create the complete `tailwind.config.js` and `globals.css` (`:root` and `.dark` CSS variables) for the MAINT OPS Design System.
2. Build a sample Work Order + CBM/PdM table in React: create a production-ready React + Tailwind Work Order and CBM/PdM telemetry table component using the MAINT OPS Design System.

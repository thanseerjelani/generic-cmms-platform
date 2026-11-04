---
trigger: always_on
---

# Design System Rules

These permanent principles govern the visual language, design tokens, and user interface standards across all modules in Generic CMMS.

## 1. Design Identity: Industrial Precision

Generic CMMS adheres to the **Industrial Precision** design system. All screens and components must convey reliability, high information density, clear hierarchy, and operational clarity suitable for mission-critical industrial maintenance environments.

Key characteristics:
- **Tone**: Clean, utilitarian, robust, professional engineering aesthetic.
- **Theme Support**: Seamless dual-theme support (Light and Dark) via CSS variable tokens toggled by the `.dark` class on the root document.
- **Typography**:
  - Body & UI: `font-sans` (`Inter`, `system-ui`, `sans-serif`).
  - Identifiers, Codes, Status Badges & Metrics: `font-mono` (`JetBrains Mono`, `monospace`).
  - Display & Page Headings: `font-display` (`Manrope`, `Inter`, `sans-serif`).
- **Information Density**: Balanced compact layouts that prioritize tabular data, structured property grids, status indicators, and quick cockpit actions without unnecessary whitespace bloat.

## 2. Semantic Theme Tokens & Styling Rules

All styling must be implemented with Tailwind CSS v3 using defined theme tokens. **Never hardcode hex values (e.g. `#1e293b`), arbitrary RGB values, or custom color names when semantic tokens exist.**

### Semantic Color Tokens
- **Canvas & Surface**: `bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`, `border-border`.
- **Primary Actions**: `bg-primary`, `text-primary-foreground`, `hover:bg-primary/90`.
- **Secondary Actions**: `bg-secondary`, `text-secondary-foreground`, `hover:bg-secondary/80`.
- **Muted & Neutral**: `bg-muted`, `text-muted-foreground`, `border-muted`.
- **Destructive**: `bg-destructive`, `text-destructive-foreground`, `border-destructive/30`.
- **Status Accents**:
  - Success: `text-success`, `bg-success/10`, `border-success/30`.
  - Warning: `text-warning`, `bg-warning/10`, `border-warning/30`.
  - Destructive/Error: `text-destructive`, `bg-destructive/10`, `border-destructive/30`.
  - Info: `text-info`, `bg-info/10`, `border-info/30`.
- **Navigation & Sidebar**: `bg-sidebar-bg`, `text-sidebar-fg`, `border-sidebar-border`, `hover:bg-sidebar-hover`, `bg-sidebar-activeBg`, `text-sidebar-activeFg`.

### Shadows & Elevation
- Use established elevation tokens: `shadow-card`, `shadow-card-hover`, `shadow-card-elevated`, `shadow-glow-sm`.
- Avoid arbitrary custom shadow strings.

### Theme Compatibility
Every component must be checked in both Light and Dark themes. Text contrast, border visibility, card separation, and interactive focus states (`focus-visible:ring-ring`) must remain sharp in both modes.

## 3. Shared UI Standards & Components

Always reuse existing shared components from `src/components/ui/` and `src/components/feedback/`:

1. **Buttons (`Button.tsx`)**:
   - Always use the shared `Button` component with standard variants:
     `primary` | `secondary` | `destructive` | `outline` | `ghost` | `link` | `warning`
   - Use the `isLoading` prop to display the built-in spinner and disable repeated clicks during pending async operations.
2. **Modals (`Modal.tsx`)**:
   - Use `Modal.tsx` as the foundational dialog primitive. It provides accessible focus management, Escape key handling, and background dismissals.
3. **Confirmations (`ConfirmDialog.tsx`)**:
   - **Mandatory for confirmations**: Use `ConfirmDialog` for all confirmation workflows (e.g., revoking roles, deactivating entities, archiving records, removing memberships, resetting passwords).
   - Supported variants: `destructive`, `warning`, `primary`, `neutral`.
   - Supports async confirmation (`onConfirm: () => Promise<void>`), preventing accidental dismissal or repeat clicks while processing.
   - **Do NOT build custom or inline confirmation modals.**
4. **Form Dialogs**:
   - Use dedicated feature modal components (e.g. `EditUserProfileModal`, `AssignRoleModal`) for actual multi-field data entry or selection lists. Form modals wrap `Modal.tsx` directly.
5. **Feedback & Alerts (`Alert.tsx`)**:
   - Use `Alert.tsx` for error banners, warnings, and informational callouts with semantic variants (`error`, `warning`, `info`, `success`).

## 4. Design Scope & Visual Consistency

- **Application Shell**: All pages must render inside the standardized `AppShell.tsx`, preserving the `SidebarNavigation`, `GlobalHeader`, `Breadcrumbs`, and `ThemeToggle`.
- **Uniformity Across Modules**: All modules (Assets, Users, Work Orders, Inventory, etc.) must feel like part of the same unified software platform. Maintain identical badge styles, table borders, search bar layouts, and action button placements across modules.
- **No Rogue Redesigns**: Do not unilaterally alter colors, font families, base padding, or layout conventions when implementing a feature. Changes must adhere strictly to the established Industrial Precision system.


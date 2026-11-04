---
trigger: always_on
---

# Frontend Architecture Rules

These permanent principles govern all web frontend engineering across all modules in `web-frontend/`.

## 1. Technology Stack Discipline

Preserve the established frontend technology stack:
- **Core Framework**: React 18 with TypeScript.
- **Build Tool**: Vite.
- **Routing**: React Router v6 (using `<BrowserRouter>`, `<Routes>`, `<Route>`, `<Navigate>`).
- **Styling**: Tailwind CSS v3 with PostCSS and Autoprefixer. **Do NOT migrate to Tailwind CSS v4.**
- **UI Components**: shadcn/ui architectural conventions with Radix UI primitives (`@radix-ui/react-label`, `@radix-ui/react-separator`, `@radix-ui/react-slot`).
- **Icons**: Lucide React (`lucide-react`).
- **Data Fetching & Caching**: TanStack Query (`@tanstack/react-query`) and Axios client architecture (`src/lib/api/`).
- **Form Management & Validation**: React Hook Form (`react-hook-form`) with Zod (`zod`) and `@hookform/resolvers/zod`.
- **Global State**: Zustand (`zustand`) for cross-cutting client state (`auth.store.ts`, `ui.store.ts`, `theme.store.ts`).
- **Testing**: Vitest, React Testing Library, and `@testing-library/user-event`.

**No Unauthorized Dependencies**: Do not introduce new third-party libraries or replace existing dependencies without explicit architectural justification and approval.

## 2. Feature-First Module Structure

Organize frontend code under `src/features/<feature>/`. Create only the folders that genuinely serve the module; do not create empty placeholder directories:

```text
src/features/<feature>/
├── pages/          # Top-level page orchestrators mapped to routes
├── components/     # Feature-specific presentation and layout components
│   └── dialogs/    # Feature-specific modal forms and selection dialogs
├── hooks/          # Domain data-fetching, action mutations, and state hooks
├── utils/          # Pure helper and formatting functions for this feature
├── schemas/        # Zod validation schemas owned by this feature
├── types/          # Feature-specific TypeScript interfaces (when not in global types)
└── api/            # Feature-specific API endpoints (when not in src/lib/api/)
```

## 3. Page Component Guidelines (Page Orchestrators)

- **Role**: Page components (`src/features/<feature>/pages/*.tsx`) are **orchestrators**. They coordinate data fetching, permission verification, routing parameters, breadcrumbs, dialog visibility, and child presentation components.
- **Separation**: Do not mix complex JSX markup, direct Axios/API calls, large form implementations, business mutation logic, and dozens of disparate state variables in a single page component.
- **Line-Count Thresholds**:
  - Aim for **150–300 lines** for a page orchestrator.
  - When a page approaches **300–400 lines**, conduct an architectural review to extract distinct sections, modals, or business hooks.
  - **Do not create monolithic 800–1,800-line page components.**
  - Line-count thresholds are operational signals for review, not rigid arbitrary cutoffs.

## 4. Component Extraction Rules

- **When to Extract**: Extract components when they represent cohesive, independently testable responsibilities:
  - Complex visual sections (e.g., identity headers, metrics summaries, permission trees).
  - Tab panels and sub-views.
  - Form dialogs and selection modals.
  - Data tables, filter bars, and search controls.
  - Distinct interactive workflows.
- **Avoid Over-Fragmentation**: Do not create separate component files for trivial 3-line JSX wrappers, single static divs, or isolated labels. Extraction must improve readability, testability, or reusability.

## 5. Hooks and State Management

- **Separate Data Fetching from Mutations**: Follow the established pattern:
  - `use<Feature>Data.ts`: Encapsulates data fetching, loading states, error states, and cache refresh logic.
  - `use<Feature>Actions.ts`: Encapsulates action handlers, modal state toggles, mutation execution, and toast/feedback triggers.
- **Form State Locality**: Form state belongs inside the form or modal component hosting the form, not in the page orchestrator or global store.
- **Derived State**: Compute derived state during render or memoize with `useMemo`. Never duplicate server state in local state when it can be derived.
- **Request Race Conditions & Component Lifecycle**:
  - Guard asynchronous operations against stale out-of-order responses using **monotonic request-generation counters** (`useRef(0)`) and **active route identifier references** (`useRef(id)`).
  - Clean up in `useEffect` by incrementing generation counters (`reqSeqRef.current += 1`).
  - **Never** set route identifier refs to `undefined` in effect cleanup, as this breaks React 18+ StrictMode replay and rapid route transitions.
  - Ensure callbacks used in effects have stable references (`useCallback`) to avoid infinite fetch loops.

## 6. Forms & API Integration

- **Form Standards**: Build forms using React Hook Form controlled with Zod validation schemas (`zodResolver(schema)`).
- **Shared Form Fields**: Reuse standardized input components from `src/components/forms/` (`TextField`, `EmailField`, `PasswordField`, `PhoneField`, `SelectField`, `NumberField`, `TextareaField`, `FormField`).
- **API Services**: Execute network calls through dedicated API service modules (`src/lib/api/<module>.api.ts`).
- **No Direct API in Views**: Presentational components must never trigger direct Axios calls; they receive data and trigger callbacks provided by the orchestrator or custom hooks.
- **Integrity**: Never fabricate mock API responses, hardcode fallback mock entities, or silently suppress network errors in production code paths.

## 7. Shared UI Components (`src/components/ui/`)

Before adding any component to `src/components/ui/`, evaluate these 5 criteria:
1. **Existing Verification**: Does an existing shared component (`Button`, `Modal`, `ConfirmDialog`) already satisfy this need?
2. **True Generality**: Is the component completely domain-agnostic, free of any business logic or entity types?
3. **Multi-Module Reuse**: Is the component needed by at least two distinct modules or across the entire application?
4. **Decoupled Architecture**: Is it strictly a UI primitive without dependencies on feature stores or feature APIs?
5. **Strongly Typed Contract**: Does it export a clean, documented TypeScript props interface with standard variant support?

- **Standard Shared Components**:
  - `Button.tsx`: Base cva button with standard variants (`primary`, `secondary`, `destructive`, `outline`, `ghost`, `link`, `warning`).
  - `Modal.tsx`: Accessible modal wrapper with focus trapping, Escape handling, and backdrop dismissal.
  - `ConfirmDialog.tsx`: Global confirmation modal for destructive, warning, primary, and neutral decisions.
- **Single-Feature UI**: Keep single-feature UI components inside `src/features/<feature>/components/`. Do not create unnecessary wrapper components around existing shared primitives.

## 8. Data-Fetching Architecture: Axios & TanStack Query (Mandatory Standard)

This architecture is **mandatory for all new frontend modules and future feature development**.

### 8.1 Technology Separation of Responsibilities

| Layer / Technology | Core Responsibility |
|:---|:---|
| **Axios (`src/lib/axios/client.ts`)** | HTTP communication, auth headers, interceptors, token refresh queue, network config |
| **API Services (`src/lib/api/*.api.ts`)** | Strongly typed communication with backend endpoints (independent of React/Query) |
| **TanStack Query (`@tanstack/react-query`)** | Server state, caching, loading/error states, background sync, and cache invalidation |
| **Zustand (`src/store/*.store.ts`)** | Global client-side application state (in-memory auth session, UI preferences, sidebar) |
| **React `useState` / `useReducer`** | Ephemeral, local component presentation state (modals, active tabs, dropdowns, input text) |
| **React Hook Form** | Form lifecycle state, field registration, and submission handling |
| **Zod** | Contract validation and schema definition |

*Rule*: **Never use Zustand or component-level `useState` as a replacement for TanStack Query when managing shared server data.**

### 8.2 Centralized Axios Architecture
- All network communication must use the centralized Axios instance at `src/lib/axios/client.ts`.
- Never create independent Axios instances inside feature components, hooks, or pages.
- Never make direct Axios calls from React components or presentational components.
- Preserve existing request/response interceptors: in-memory `Authorization: Bearer` injection, HTTP-only refresh-cookie exchange, silent token refresh, and concurrent `failedQueue`.
- Do not duplicate authentication or token-refresh logic inside TanStack Query hooks.
- API services must remain decoupled from React and TanStack Query.

### 8.3 API Service Conventions
- Maintain domain-specific API services under `src/lib/api/<module>.api.ts`.
- Expose strongly typed request parameters and return typed DTOs (`res.data`).
- Support optional `AbortSignal` parameters for query-driven GET requests (`signal?: AbortSignal`) and pass it to Axios request config (`{ signal }`) without breaking existing callers.
- Keep endpoint URLs and HTTP verb specifications strictly inside the API service layer.

### 8.4 TanStack Query — Mandatory for New Modules
Use the existing QueryClient singleton from `src/app/query-client.ts` (`staleTime: 60s`, `retry: 1`, `refetchOnWindowFocus: false`).
- Use `useQuery` for server-state retrieval.
- Use `useMutation` for server-side state mutations.
- Use `useQueryClient` for cache invalidation and updates.
- Encapsulate server-state orchestration in feature-specific query hooks.
- **Do not manually reproduce fetching, loading, error, and caching logic with `useEffect` and `useState` for new modules.**

**Standard Request Flow**:
`React Page/Component` → `Feature Query Hook` → `TanStack Query (Cache / Deduplication)` → `Domain API Service` → `Central Axios Client (Interceptors / Auth)` → `FastAPI Backend`.

### 8.5 Query Key Factory Convention
Every feature consuming TanStack Query must define a centralized, hierarchical query key factory (e.g. `src/features/<feature>/api/<feature>.keys.ts`):

```typescript
export const featureKeys = {
  all: ['featureName'] as const,
  lists: () => [...featureKeys.all, 'list'] as const,
  list: (filters: FeatureFilters) => [...featureKeys.lists(), filters] as const,
  details: () => [...featureKeys.all, 'detail'] as const,
  detail: (id: string) => [...featureKeys.details(), id] as const,
};
```

- Centralize query keys within the owning feature.
- Include every parameter that affects returned data (IDs, search, filters, pagination, sort).
- Reuse the same query keys across components reading the same resource.
- Forbid hardcoded, duplicated query-key strings throughout the codebase.
- Invalidate only the specific subtree of keys affected by a mutation.

### 8.6 Query & Mutation Hook Organization
Organize hooks under `src/features/<feature>/hooks/`:
- `use<Entities>Query`: Retrieves lists with filters.
- `use<Entity>DetailQuery`: Retrieves single entity by ID.
- `useCreate<Entity>Mutation`, `useUpdate<Entity>Mutation`, `useDelete<Entity>Mutation`.
- Support conditional execution with `enabled: Boolean(...)`.
- Pass TanStack Query's `({ signal })` to API services for automatic request cancellation.
- Keep cache invalidation (`queryClient.invalidateQueries`) inside the mutation's `onSuccess`.

### 8.7 Query Caching, Synchronization & Invalidation
- **Operational Data**: Default 60-second freshness (`staleTime: 60 * 1_000`).
- **Catalog / Reference Data**: Longer freshness periods (e.g., 5–15 minutes) for departments, roles, or permission taxonomies.
- **After Successful Mutations**:
  - Invalidate relevant list and detail query keys.
  - Avoid full-page reloads, manual window events, or ad-hoc refetch chains.
  - Do not implement optimistic updates without clear business need and verified rollback mechanisms.

### 8.8 Error & Retry Handling
- Preserve the existing Axios error structure and centralized 401 handling.
- Expose typed `error` states to UI components and reuse standard `Alert.tsx` or toast feedback.
- Never silently convert failed API requests into empty arrays or fabricated entities.
- **Non-recoverable HTTP statuses** (401, 403, 404, 409, 422) must not be retried automatically.
- Apply bounded retries (`retry: 1`) only for network/transient failures.

### 8.9 Cancellation, Session & Security
- Pass `signal` to enable Axios request abortion when navigating away or changing filters.
- When the authenticated user logs out (`authStore.clearSession()`), clear the TanStack Query cache (`queryClient.clear()`) to prevent sensitive data leakage across sessions.
- Never log or expose auth tokens through query data or debug output.
- Backend authorization is always the authoritative boundary.

### 8.10 State Classification Rules
- **Use React Local State (`useState`) for**: Modal visibility, tab selections, unsubmitted search input strings, dropdown open state, and temporary interaction flags.
- **Use TanStack Query for**: Backend entities (Users, Teams, Locations, Assets, Work Requests, Work Orders, Inventory, Preventive Maintenance, Catalogs).
- **Never mirror server entity data in Zustand or local state** when TanStack Query can provide it via cache.

### 8.11 Incremental Migration Policy for Existing Modules
- **Existing working modules** (`Users`, `Teams`, `Departments`, `Roles`, `Profile`, `Dashboard`, `Shifts`, `Settings`) must **NOT** be forcibly migrated during unrelated feature work.
- Migration occurs **one module at a time**, requiring an explicit implementation plan, test coverage, and staged execution:
  1. Inspect existing module, API services, and tests.
  2. Define query key factory and TanStack Query hooks.
  3. Add `AbortSignal` to relevant API services without breaking callers.
  4. Replace local `useEffect` fetching with query hooks.
  5. Replace manual mutation spinners and refetch chains with `useMutation` + targeted invalidation.
  6. Run focused tests, full regression suite, lint, typecheck, and build.
- Stable existing modules remain unchanged unless migration is explicitly scheduled and approved.


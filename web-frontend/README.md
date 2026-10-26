# Web frontend (React + TypeScript)

## Responsibilities

- `src/app/`: application bootstrap, provider composition, query client setup and router creation.
- `src/features/`: feature-owned pages, API hooks, feature components, schemas, types and utilities.
- `src/components/ui/`: design-system primitives installed/adapted from shadcn/ui. Keep these generic and accessible.
- `src/components/common/`: reusable product-wide components such as PageHeader, ConfirmDialog and SearchInput.
- `src/components/feedback/`: loading, error, empty and retry states.
- `src/components/data-display/`: reusable tables, filters, pagination and data presentation patterns.
- `src/layouts/`: authenticated application shell, auth shell and error shell.
- `src/lib/axios/`: the shared Axios instance, interceptors and error normalization.
- `src/lib/query/`: TanStack Query client, key conventions and query utilities.
- `src/lib/validation/`: shared Zod primitives only; feature-specific schemas stay in their feature.
- `src/store/`: Zustand client/UI state. Do not mirror query data here.
- `src/routes/`: protected route and permission-aware route utilities.
- `src/error-boundaries/`: application and feature boundaries, including query retry integration.
- `src/hooks/`: genuinely cross-feature React hooks; feature-only hooks stay under the feature.
- `src/config/` and `src/constants/`: typed runtime configuration and app-wide constants.
- `tests/`: unit, integration and browser end-to-end tests.

## Feature convention

Each feature follows `api/`, `components/`, `hooks/`, `pages/`, `schemas/`, `types/`, `utils/`, and `index.ts` where applicable. Keep related code together. Only export cross-feature APIs intentionally from `index.ts`; avoid deep imports into another feature's internals.

## State rules

- TanStack Query owns server state and API caching.
- Zustand owns client/UI state such as navigation state, open drawers, table preferences and temporary cross-page UI state.
- React Hook Form manages form state; Zod defines validation.
- Axios performs HTTP requests. Components should normally call feature hooks, not use Axios directly.
- A React Error Boundary catches render/lifecycle errors, not every request failure. Query errors still need explicit query state/retry handling.

## UI conventions

Use React Router for web routing, Tailwind CSS v3 for styling and shadcn/ui for accessible web primitives. Keep responsive layouts and permission handling consistent. Never rely on hidden buttons as the only authorization check; the backend enforces permissions.

## Scaffold status

`package.json` intentionally has empty dependency arrays. Add/approve versions for React, React Router, Zustand, TanStack Query, Axios, React Hook Form, Zod, Tailwind CSS v3, shadcn/ui and test tooling before running the app. This avoids freezing unapproved versions into the scaffold.

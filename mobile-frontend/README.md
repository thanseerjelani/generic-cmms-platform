# Mobile frontend (React Native + Expo)

Use Expo Router for navigation, React Native Paper (or the team's approved native design system) for mobile components, TanStack Query for server state, Zustand for client/UI state, Axios for HTTP, and React Hook Form + Zod for forms.

- `app/`: file-based routes and layouts. Keep route files thin; render screens/components from `src/features/`.
- `src/features/`: mobile-specific screens, hooks, API bindings, schemas and workflow code.
- `src/components/`: reusable native components. Web shadcn/ui components do not directly serve as React Native components.
- `src/lib/storage/`: secure credential storage through Expo SecureStore; never store credentials in plain AsyncStorage or SQLite.
- `src/lib/database/`: SQLite schema and local persistence for approved offline records.
- `src/lib/sync/`: durable sync queue, retry policy, conflict resolution and idempotency.
- `src/lib/query/`: TanStack Query configuration and offline/reconnect behavior.
- `src/store/`: Zustand UI/client state, not a second copy of server data.
- `tests/`: unit and integration tests for screens, offline persistence and synchronisation.

Offline workflows must state which fields can be edited offline, how pending uploads are retried, how concurrent changes are resolved, and how the UI communicates unsynced records. Make sync operations idempotent to avoid duplicate evidence, readings or Work Orders.

## Scaffold status

`package.json` intentionally has empty dependency arrays. Approve compatible versions for Expo/React Native, Expo Router, React Native Paper, TanStack Query, Zustand, Axios, React Hook Form, Zod, SecureStore, SQLite and test tooling before installing packages. Platform-specific setup and native permissions must be completed before production use.

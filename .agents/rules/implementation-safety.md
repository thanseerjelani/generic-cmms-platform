---
trigger: always_on
---

# Implementation Safety Rules

These permanent principles ensure operational safety, code quality, security enforcement, and regression prevention across the Generic CMMS repository.

## 1. Strict Scope Discipline

- **Targeted Scope**: Implement only what was explicitly requested. Do not perform opportunistic refactoring, unsolicited styling overhauls, or tangential code restructuring outside the agreed scope.
- **Preserve Business Logic**: Never modify existing business rules, status transition rules, validation constraints, or authorization requirements without explicit user instructions and approval.
- **Respect Working Implementations**: Do not redesign or alter functioning screens or endpoints during related backend or feature tasks.
- **Impact Assessment**: Before modifying shared code (`src/components/`, `src/lib/`, `src/store/`, `app/core/`, `app/database/`), identify all consuming modules and dependencies to prevent unintended regressions.

## 2. Security & Authorization Integrity

- **Authoritative Backend**: Security and authorization enforcement is exclusively the responsibility of the backend services (`main-backend`).
- **Frontend Role**: Frontend permission checks (`effective_permissions.includes('...')`, `ProtectedRoute`, conditional rendering) serve purely for user experience and interface visibility. They are never a substitute for backend authorization.
- **Permission Codes Over Role Names**: Always authorize using explicit, persisted permission codes (e.g., `users.read`, `users.manage_profiles`, `teams.read`, `roles.manage`). **Never hardcode role-name checks** (such as checking `role === 'ADMIN'`) when a specific permission code exists.
- **Tenant & Entity Scoping**: Always enforce organizational boundaries using `organization_id` and respect resource ownership checks across all query filters and persistence mutations.
- **No Security Downgrades**: Never weaken validation schemas, bypass auth headers, disable CORS safeguards, or mock security tokens to ease local testing.

## 3. Database & Migration Safety

- **Immutability of Applied Migrations**: Existing, committed Alembic migrations under `main-backend/migrations/versions/` are **strictly immutable**. Never edit, rewrite, reorder, or delete an existing migration script.
- **Additive Schema Changes**: All schema modifications (new tables, new columns, altered constraints, index updates) must be introduced through a new, sequentially numbered, additive Alembic migration.
- **PostgreSQL Conventions**: Adhere to existing PostgreSQL naming standards: snake_case for table and column names, explicit foreign key constraints, proper indexing on query keys, and non-null constraints where appropriate.
- **Database Protection**:
  - Run integration tests only against dedicated, verified test database instances.
  - **Never** drop, reset, truncate, or wipe development or production databases during routine test execution or development.
  - Destructive database scripts must never run automatically.

## 4. Testing & Verification Mandate

Every code change must be verified against the following standards before considering the work complete:

1. **Targeted Tests**: Add or update focused unit and integration tests covering the new functionality and edge cases (e.g. error handling, permission denials, race conditions).
2. **Regression Testing**: Execute the relevant module's test suite to ensure existing behavior is preserved.
3. **Static Analysis & Type Checking**:
   - Web frontend: Run `npm run lint` (ESLint: 0 errors, 0 warnings).
   - Web frontend: Run `npm run typecheck` (`tsc --noEmit`: 0 errors).
   - Backend: Run Ruff and Mypy checks where applicable.
4. **Production Build**:
   - Web frontend: Run `npm run build` (`tsc -b && vite build`) to verify packaging integrity.
5. **Honest Reporting**: Never claim or report tests as passed unless they were genuinely executed and verified with zero exit errors. Include exact command outputs when reporting verification.

## 5. Structured Staged Development Workflow

For multi-file features or architectural changes, follow this structured process:
1. **Inspection**: Inspect current source files, existing types, API endpoints, and test coverage before writing code.
2. **Impact & Reuse Analysis**: Identify reusable UI components, hooks, services, and backend utilities. Verify whether any new shared component is genuinely warranted under the 5-point criteria.
3. **Implementation Plan**: Present a clear, phased implementation plan detailing the exact components, files, and contracts to be touched.
4. **Staged Execution**: Implement in focused, manageable stages. Verify each stage with tests before moving to the next.
5. **No Scope Creep**: Do not expand the scope beyond the approved plan without explicit agreement.
6. **Final Audit**: Confirm that lint, types, tests, and builds pass cleanly across the repository.


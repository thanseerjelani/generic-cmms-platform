---
trigger: always_on
---

# Project Architecture Rules

These permanent principles govern the architecture of the Generic CMMS platform across all existing and future modules.

## 1. System Architecture & Separation of Concerns

- **System Boundaries**: Maintain strict separation of responsibilities across the stack:
  - `web-frontend`: Client presentation, UI orchestration, client-side routing, and caching.
  - `main-backend`: Authoritative business logic, authorization, relational persistence, and transactional workflows.
  - `pm-scheduler`: Standalone background daemon for preventive maintenance schedule evaluation and generation.
  - `cbm-service` / `pdm-service`: Specialized services for condition-based and predictive maintenance analytics.
  - `notification-service`: Dedicated event-driven notification dispatch.
  - `database`: PostgreSQL with schema managed exclusively through versioned migrations.
- **Architectural Discipline**: Respect established modular boundaries. Follow the existing modular-monolith architecture in the backend and feature-first architecture in the frontend. Do not introduce microservices, event buses, or competing architectural layers without explicit technical justification and approval.

## 2. On-Premises Single-Instance Context

- **Deployment Model**: Generic CMMS is an independently deployed, on-premises installation for each client organisation.
- **No SaaS Multi-Tenancy**: Do not introduce SaaS multi-tenant assumptions, cross-tenant isolation abstractions, or arbitrary `tenant_id` database columns.
- **Organization Scoping**: Data scoping within the customer's deployment operates under `organization_id` where applicable (e.g., multi-site or organizational entity partitioning within the customer installation). Always preserve existing `organization_id` constraints and scoping rules.
- **Service Independence**: Respect the architectural isolation between `main-backend` and background worker services like `pm-scheduler`. Do not merge distinct services or create uncoordinated database locks across service boundaries.

## 3. Backend Module Organization

- **Bounded Capabilities**: Every backend domain module under `main-backend/app/modules/<module>/` represents a cohesive business capability and must follow the standardized structure:
  - `models/`: SQLAlchemy persistence models owned strictly by this module.
  - `schemas/`: Pydantic request, response, and event contracts.
  - `repositories/`: Dedicated query and persistence methods only (no business logic).
  - `services/`: Core domain business rules, validation, and use case orchestration.
  - `router.py`: FastAPI route handlers (keep endpoints thin, delegating to services).
  - `dependencies.py`: Request-scoped dependency injection wiring (e.g., auth, permissions, DB session).
  - `permissions.py` / `enums.py` / `exceptions.py`: Module-specific constants, permissions, and domain exceptions.
- **Inter-Module Boundaries**: Avoid importing internal persistence models or private functions across modules. Communicate through public service interfaces, dependencies, or domain events.

## 4. Feature Development Principles

- **Inspect First**: Before creating or modifying code, inspect the existing codebase to identify reusable components, hooks, services, models, schemas, and utilities.
- **Feature Ownership**: Keep domain-specific logic inside its owning module (e.g., users, teams, assets, work orders). Promote code to shared infrastructure (`src/components/`, `src/lib/`, `app/core/`, `app/database/`) only when there is genuine, multi-feature reuse.
- **Pragmatic Abstraction**: Avoid speculative abstractions, unnecessary generic layers, and over-engineering. Write code that directly and cleanly addresses the immediate requirements.


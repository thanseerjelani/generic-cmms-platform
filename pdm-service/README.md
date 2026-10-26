# CMMS Predictive Maintenance Service

## Responsibility

Owns feature processing, model inference/registry metadata, prediction records and prediction feedback. It requests Work Order creation through the Core API or an approved event workflow.

## Internal layout

- `app/main.py`: FastAPI application entry point.
- `app/core/`: settings, logging, exceptions and security-related service configuration.
- `app/database/`: connection/session lifecycle and model metadata for this service's owned data.
- `app/api/`: FastAPI dependencies and router aggregation.
- `app/modules/`: domain modules, each grouping models, schemas, repositories, services, routers and events.
- `app/integrations/`: API clients and adapters for external or neighbouring services.
- `app/events/`: event publisher, contracts and handlers.
- `app/tasks/`: scheduled/background work owned by this service.
- `migrations/`: Alembic revisions for this service's data only.
- `tests/`: unit, integration and API tests.
- `Dockerfile` and `pyproject.toml`: build instructions and Python dependencies for this service.

## Design constraints

1. This service owns its domain state and must not write another service's tables.
2. External calls need explicit timeouts, retries where safe, correlation IDs and clear failure behavior.
3. Event handling must be idempotent and observable.
4. Keep route handlers thin; place business rules in `services/` and data access in `repositories/`.
5. The scaffold is not production-ready until configuration, authentication, readiness checks, migrations, monitoring and tests are implemented.

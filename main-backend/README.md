# CMMS Core Domain API

## Responsibility

Owns core CMMS business capabilities and identity/access. It is the authoritative owner of Work Requests and Work Orders.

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


.\.venv\Scripts\python.exe -c "from app.main import app; print('Swagger URL:', app.docs_url); print('ReDoc URL:', app.redoc_url); print('OpenAPI URL:', app.openapi_url); print('Registered routes:'); [print(r.path) for r in app.routes if hasattr(r, 'path')]"

Swagger URL: /api/docs
ReDoc URL: /api/redoc
OpenAPI URL: /api/openapi.json
Registered routes:
/api/openapi.json
/api/docs
/docs/oauth2-redirect
/api/redoc

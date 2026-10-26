# API contracts

This directory contains reviewed, versioned cross-boundary contracts—not domain implementations.

- `openapi/`: generated/reviewed OpenAPI snapshots from FastAPI services. Service code remains the source of truth for its API.
- `events/`: event envelope definitions and event-specific schemas such as `WorkOrderCreated` or `ConditionThresholdBreached`.
- `json-schema/`: language-neutral validation schemas where needed.

Do not put SQLAlchemy models, repositories, service classes, secrets, or unreviewed generated output here. Regenerate frontend API clients from the approved OpenAPI contract rather than manually maintaining duplicated server types.

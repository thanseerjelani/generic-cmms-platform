# Core domain modules

Each folder under `modules/` is a bounded business capability. A typical module contains:

- `models/`: SQLAlchemy persistence models owned by this module.
- `schemas/`: Pydantic input/output/event contracts.
- `repositories/`: database query and persistence methods only.
- `services/`: business rules and use cases.
- `router.py`: HTTP endpoints; keep handlers thin.
- `dependencies.py`: request-scoped dependency wiring.
- `permissions.py` / `enums.py` / `exceptions.py` / `events.py`: include when the module needs them.

Avoid importing private internals of another module. Prefer application/service interfaces and explicit events. Use a transactional boundary for a single business operation; do not assume separate service databases support one atomic transaction.

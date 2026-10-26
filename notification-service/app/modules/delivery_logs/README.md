# Delivery Logs module

Owns this domain capability within `notification-service`. `models/` holds SQLAlchemy persistence models; `schemas/` holds Pydantic API/event schemas; `repositories/` contains persistence queries; `services/` contains business rules/use cases; `router.py` exposes HTTP endpoints; `dependencies.py` wires module dependencies; `events.py` declares/emits domain events. Keep route handlers thin and add only layers this module actually needs.

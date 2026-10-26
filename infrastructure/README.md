# Infrastructure configuration

Contains deployment/infrastructure configuration shared across customer installations, not business logic.

- `nginx/`: reverse proxy, TLS, request-size and routing configuration; configure rate limits and forwarded headers deliberately.
- `database/`: PostgreSQL/TimescaleDB provisioning examples, backup/restore utilities and operational notes. Application schema migrations remain inside the owning service.
- `object-storage/`: selected S3-compatible storage provisioning, bucket policy and backup instructions. Keep provider credentials out of version control.
- `monitoring/`: health/metrics/logging configuration and example dashboards/alerts.
- `scripts/`: infrastructure lifecycle scripts. Make destructive operations explicit and require appropriate confirmation in operational runbooks.

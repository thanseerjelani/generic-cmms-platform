# Deployment Bundles

This directory holds deployment-specific configurations, overlays, and documentation for MaintOps:

- **Local Development (`docker-compose/local/`):** Full Compose stacks for local Docker and hybrid host development. See [Local Compose README](./docker-compose/local/README.md) for step-by-step instructions.
- **Customer Deployments (`docker-compose/customer/`):** Customer and production environment deployment templates.

Customer-specific passwords, tokens, private keys, and licence files must be injected securely at install time and must not be committed to source control.

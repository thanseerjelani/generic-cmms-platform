# Deployment bundles

`docker-compose/` holds deployment-specific Compose files, overlays and documentation. Keep common infrastructure config under `infrastructure/` and service build instructions next to each service's `Dockerfile`. Customer-specific passwords, tokens, private keys and licence files must be injected securely at install time and must not be committed.

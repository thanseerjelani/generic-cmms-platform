# GitHub Automation & CI Workflows

This directory contains GitHub Actions workflows for the **MaintOps (Generic CMMS Platform)** repository.

## Active Workflows (`workflows/`)

- **`ci-python.yml`** — Python linting, type checking, and automated test verification for backend services.
- **`ci-web.yml`** — Web frontend linting, TypeScript type checking, unit tests, and production build checks.

## Guidelines

- Keep frontend and Python quality checks separated by stack/service.
- Recommended checks include frontend lint/type-check/test/build, per-service Python lint/type-check/test, migration validation, dependency/security scanning, and release-image validation.
- **Never place credentials, API keys, or passwords in workflow files.** Always use GitHub Secrets or the deployment environment's secret manager.

For project overview and local onboarding instructions, see the root [README.md](../README.md) and [SETUP_GUIDE.md](../SETUP_GUIDE.md).

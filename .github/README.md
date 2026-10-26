# GitHub automation

Place CI workflows in `workflows/`. Recommended checks include frontend lint/type-check/test/build, per-service Python lint/type-check/test, migration validation, dependency/security scanning and release-image validation. Do not place credentials in workflow files; use the repository/customer deployment's secret mechanism.

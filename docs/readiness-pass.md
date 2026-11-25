# Final readiness pass file map

Behavioral implementation changes:

- `.github/workflows/ci-deploy.yml`: CI stays automatic; case-sensitive admission
  output gates deploy while preserving event, branch, freshness and environment rules.
- `scripts/deployment_policy.py` (new): exact lowercase repository opt-in evaluator.
- `infra/storage_guard.py`: replace quota API with statvfs byte/inode reserve checks.
- `infra/storage.example.json`: default 3 GiB minFreeBytes configuration.
- `infra/ssh_gateway.py`: cleanup and upload reserve check inside the global lock.
- `infra/deploy_static.py`: locked pre-staging reserve check, shared artifact limit
  constants, Python 3.8-compatible path containment; rollback remains available.
- `infra/bootstrap.sh`: remove quota-era prerequisite/message, install default
  reserve policy, check Python 3.8+, normalize shell line endings to LF.
- `infra/tests/test_readiness.py` (new): opt-in, workflow wiring and deterministic
  byte/inode reserve edge cases, activation refusal and healthy deployment.
- `infra/tests/test_corrections.py`: replace obsolete quota test/probes with
  free-space admission refusal while preserving lock/rollback/retention coverage.
- `infra/tests/test_deploy.py`: mock admission checks in unrelated release fixtures.

Updated documentation: `README.md`, `docs/architecture.md`,
`docs/correction-pass.md`, `docs/create-app.md`, `docs/deployment.md`,
`docs/droplet-bootstrap.md`, `docs/security-headers.md`, `docs/storage-policy.md`,
`docs/troubleshooting.md`, `docs/verification.md`, and this new file.
Server/helper source line endings under `infra/` and Python helpers under
`scripts/` were normalized to LF; this includes the existing
`infra/tests/nginx_integration.py` test harness. No frontend application logic,
backup semantics, migrations, sync contract, dependency versions or lockfile
were changed by this pass.

See [verification](verification.md), [storage policy](storage-policy.md), and
[deployment opt-in](deployment.md#explicit-opt-in-for-an-app-repository).

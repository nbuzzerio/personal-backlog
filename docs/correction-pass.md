# Audit correction file map

The implementation preserves static GitHub-hosted builds, generic Nginx routing,
Python-only server deployment tools, Dexie local storage, and deferred sync.

Changed implementation files:

- `src/data/backup.ts`: conflict-only existing-record merge and chunk export API.
- `src/App.tsx`: multi-part backup download controls.
- `.github/workflows/ci-deploy.yml`: current-HEAD guard, activation-derived
  predecessor, conditional rollback, activation/cleanup outcome reporting.
- `scripts/activate_checked.py` (new): CI-only HEAD check and immediate activation.
- `infra/deploy_static.py`: retention, stale cleanup, protected predecessor,
  conditional rollback, committed activation reporting on cleanup failure.
- `infra/ssh_gateway.py`: shared upload lock, inherited receiver lock,
  receiver timeouts, free-space checks, conditional rollback/cleanup allowlist.
- `infra/storage_guard.py` and `infra/storage.example.json` (new): fail-closed
  configurable free-space reserve checks (superseding the original quota gate).
- `infra/bootstrap.sh`: install the guard and default reserve policy;
  no automatic filesystem or existing Nginx modifications.
- `infra/nginx/personal-apps.conf`: mandatory explicit security-header includes.

Changed tests: `tests/data.test.ts`, `tests/e2e/app.spec.ts`,
`infra/tests/test_deploy.py`, `infra/tests/test_corrections.py` (new), and
`infra/tests/nginx_integration.py`.

Updated guides: `README.md`, `docs/backup-restore.md`, `docs/deployment.md`,
`docs/droplet-bootstrap.md`, `docs/troubleshooting.md`, `docs/verification.md`.
New guides: `docs/storage-policy.md`, `docs/security-headers.md`, and this file.

If an earlier bootstrap was already applied, it intentionally refuses to rerun
over existing files. The owner must review and back up installed helpers, replace
only the reviewed helper files, install the new root-owned storage policy in its
default reserve configuration, and create the explicit security-header include before reloading
Nginx. Do not simply rerun bootstrap or overwrite the existing host configuration.
Then review the reserve policy, explicitly opt the app repository into deployment,
and run production smoke tests.

See [verification](verification.md) for executed checks and remaining prerequisites.

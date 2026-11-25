# Troubleshooting and rollback

Start with the **[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)**.
Its [diagnosis table](SELF_SERVICE_DEPLOYMENT.md#21-diagnose-failures-without-weakening-safeguards)
covers onboarding, key formatting (`error in libcrypto`), authentication,
fingerprints, deployment policy, release errors and browser data. Use its
[verified SSH preparation and rollback commands](SELF_SERVICE_DEPLOYMENT.md#20-check-status-and-roll-back-a-retained-release)
for copyable workstation commands. Helper command strings below are sent through
that verified SSH connection, not run as unrestricted server shell commands.

## Check failures

- Toolchain mismatch: use the exact Node and pnpm versions. Do not bypass
  `engine-strict` in CI. Update the lockfile locally only when deliberately
  changing dependencies. `pnpm install --frozen-lockfile` must pass afterward.
- A rejected slug/base is a configuration error: edit `config/app.ts`. Never
  fix it with a one-off Vite `--base` or remote Nginx app block.
- Missing browser: run `pnpm exec playwright install chromium`; Linux CI also
  installs OS dependencies. Docker is required only for the Nginx integration
  test, not for the Droplet.
- Python tests skip POSIX cases on Windows. Run those on Linux/CI; a Windows
  pass alone does not validate server activation/rollback.

## SSH/upload failures

Check the production environment, branch variable, secrets, user, port, and
verified host keys. An SSH host-key change must be investigated and verified by
the owner before updating `DEPLOY_HOST_FINGERPRINT`. Never disable strict checking.
The account has no general shell: `id`, `mkdir`, `bash`, SFTP, scp and arbitrary
commands should fail. Only the documented `rsync -rt --delete` upload command and
deployment operations are supported. Different rsync flags fail closed.

## Activation/status

Send this remote command using the runbook's explicit port and strictly verified
host/key options (replace `SLUG`):

```sh
deploy-static status SLUG
```

The result gives the active release and every retained release ID. A rejected
release has not replaced the current pointer. Inspect logs for checksum, path,
PWA scope, required file, permission, or size failures. Rebuild in GitHub; never
build on the Droplet or patch a published artifact in place. Run a new Actions
attempt for a new immutable release ID. A failure after the atomic switch may
already have activated the new release; always inspect status.

## Roll back an application

Pick a **specific retained release ID** from status, then:

```sh
deploy-static rollback SLUG EXACT_RELEASE_ID
deploy-static status SLUG
```

Rollback revalidates the stored release and atomically switches its symlink.
It needs no upload, build, Nginx change, reload, or PM2 command. Verify the public
`/apps/workout/release.json`, index, settings deep link, and assets. The workflow
automatically attempts this after a failed public health check if a previous
release exists. If SSH/network connectivity is lost, rollback requires restoring
it first. Failures are annotated in Actions and the job summary.

Service-worker clients may continue using a cached release until they connect,
receive the update, and choose **Reload to update**. Rollback does not erase
IndexedDB or downgrade its schema. App/database migrations should remain backward
compatible across the rollback window. If a new version made incompatible data
changes, do not blindly open old code against the new DB: fix forward or use a
verified pre-migration backup in an isolated profile. Keep user backups separate
from server release backups.

## Nginx/404/offline behavior

Confirm the include is in the correct HTTPS server, has no shadowing locations,
and `nginx -t` passes. Check read/traverse permissions on the symlink target.
Unknown apps, invalid slugs and missing assets deliberately return 404.
A published `/apps/workout` without its trailing slash returns 308 to
`/apps/workout/`. Inspect the initial response without following redirects;
see [routing](nginx.md). Valid extensionless deep links return
the app shell. If JavaScript receives HTML, investigate location priority or a
different existing SPA fallback before changing the snippet.

PWAs require HTTPS (localhost is a development exception) and an initial online
load. Wait for service-worker installation before testing offline. Dev mode has
no service worker. Close old dev/preview tabs and unregister stale local service
workers when switching app identities. Confirm scope is `/apps/SLUG/`, never `/`.
Missing static files should not be cached as HTML. Local data does not synchronize
between devices; use export/import.

Deployment is disabled unless the repository variable `ENABLE_DEPLOYMENT` is
exactly lowercase `true`. Uploads and activation additionally require passing
[free-space reserve checks](storage-policy.md). `deploy-static cleanup` removes stale uploads and enforces
five-release retention under the upload/deployment lock. Active and actual previous
releases remain protected. Low free space blocks admission; inspect usage and
run safe cleanup. These checks do not cap an oversized rsync transfer.
Do not manually delete deployment directories while operations are active.
Automatic rollback uses `rollback-if-current SLUG PREVIOUS FAILED_RELEASE` and
skips if an owner rollback or newer deployment changed the current release.
The required Nginx security-header file is described in [security headers](security-headers.md).

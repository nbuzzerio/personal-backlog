# GitHub setup and first deployment

Start with the **[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)**
for the owner sequence and commands. This page is the configuration and release
protocol reference; [GitHub onboarding](github-onboarding.md) explains script
mechanics. No server changes are made by onboarding.

The workflow `.github/workflows/ci-deploy.yml` runs CI on pushes, pull requests
and manual dispatches. Only a push/manual run on the exact production branch can
deploy, after case-sensitive opt-in and all checks. Protect that branch, require
the `check` job, and limit workflow edits to trusted maintainers.

Backlog household sync has a separate backend-first release gate. The static
release check verifies the Backlog artifact. Before enabling hosted sync,
verify the deployed PSS release, authenticated readiness and a Backlog exchange
in an approved test space. [Sync deployment readiness](sync-qualification.md)

## Managed repository variables

| Variable                  | Required value                                                    |
| ------------------------- | ----------------------------------------------------------------- |
| `DEPLOY_HOST`             | Confirmed SSH DNS hostname or IPv4 address, no protocol/user/path |
| `DEPLOY_PORT`             | Confirmed SSH port, explicitly 1..65535; no default               |
| `DEPLOY_USER`             | Exactly `personal-deploy`                                         |
| `DEPLOY_HOST_FINGERPRINT` | Independently established ED25519 `SHA256:...` fingerprint        |
| `PUBLIC_ORIGIN`           | HTTPS origin without trailing slash or path                       |
| `PRODUCTION_BRANCH`       | Exact production branch; workflow defaults to `main` if absent    |
| `ENABLE_DEPLOYMENT`       | Setup writes `false`; separate explicit opt-in writes `true`      |

`DEPLOY_SSH_KEY` is the **only deployment secret**, manually added to the
**production environment** by the owner. No private key is ever supplied to the
onboarding script. No stored known_hosts secret is used. The workflow discovers
the public ED25519 key, validates its encoding and unambiguous identity, and
checks the pinned fingerprint before writing `known_hosts`. Discovery alone
never establishes trust. All SSH operations retain `StrictHostKeyChecking=yes`
and use only the verified file and ED25519 algorithm. Host/port/pin mismatches or
missing/malformed keys fail before upload. IPv6 literals are unsupported; use DNS.

## Deployment admission

Missing, empty, `false`, `True`, `TRUE`, whitespace or other opt-in values disable
deployment. Rerunning setup disables even a previously enabled configuration;
it does not cancel jobs already running. Keep the template disabled. The Python
policy is case-sensitive because GitHub string equality is case-insensitive.
Neither enabling nor workflow dispatch bypasses CI, exact-ref validation,
environment protections or remote branch freshness.

## Release protocol

Release IDs combine commit SHA, run ID, and run attempt. `release.json` contains
format version, app ID, base path, release ID, and SHA-256 hashes for every other
artifact. This is integrity checking over authenticated SSH, not code signing.
The deployment key and trusted GitHub workflow authorize the content.

The workflow uploads only `dist/` using `rsync -rt --delete` to
`/srv/personal-apps/incoming/SLUG/RELEASE/`. The gateway accepts only that protocol.
`deploy-static activate SLUG RELEASE` checks identity, path, inventory, hashes,
HTML asset prefix, and PWA scope. It rejects symlinks/special files/dotfiles,
releases over 100 MiB, and inventories over 10,000 files. It snapshots the upload,
validates again, publishes to `releases/SLUG/RELEASE/`, and atomically switches
`apps/SLUG`. The staging upload is removed only after success. Existing release
IDs cannot be overwritten; retrying Actions creates a new ID.

Actions serializes deployments per repository without cancellation; the helper
also takes a global `flock` to serialize all server activations and rollbacks.
Different repositories must use distinct slugs. Immediately before activation,
inside the serialized deployment job, CI queries the remote production branch HEAD
and requires it to equal the run SHA. Old runs and ordinary reruns fail closed
if the branch has advanced. API errors also prevent activation. Explicit manual
rollback remains available through the helper; workflow dispatch is not a bypass. Branch protection and
review policies belong to the owner.

The public health check reads `release.json` via HTTPS and compares the exact app
and release. If it fails after activation, Actions attempts rollback to the
previous release returned by activation and fails the run with an annotation and
summary. The helper compares the current release with the failing release under
the server lock; if another deployment or owner rollback intervened, automatic
rollback is skipped and its JSON result is reported. With no
previous release, it leaves the first release active for diagnosis. An SSH
disconnect during activation can leave its outcome uncertain: inspect `status`
before rerunning or rolling back. An unavailable Droplet/SSH prevents automatic
rollback; use the troubleshooting guide after restoring connectivity.

Retention defaults to five releases per app, protecting active and actual previous
releases. Uploads, cleanup and activation share a global lock. The guard requires
current free space above the configured reserve (default 3 GiB) plus conservative
operation headroom. It does not enforce a quota or strictly bound upload bytes.
See [storage policy](storage-policy.md) for calculations, limitations and recovery.
The helper never builds, executes app JavaScript, starts app processes, reloads
Nginx, or invokes sudo.

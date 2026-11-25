# Final pre-commit verification - November 13, 2026

Historical snapshot of that pass. The owner has since confirmed successful
Workout hosted CI and production deployment. Use the
[self-service runbook](SELF_SERVICE_DEPLOYMENT.md) and [current V1 results](v1-finalization.md)
for current instructions/assessment; the dated observations below are retained
as history, not current claims about unverified production readiness.

No live Droplet access, remote GitHub changes, filesystem/mount changes, staging,
commits, merges or pushes occurred. No other application repositories were edited.

Passed checks:

| Check                                | Result                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                         | Lint, typecheck, 10 data/config tests, portable infrastructure tests and production Vite/PWA build passed                                   |
| Local Linux WSL infrastructure suite | 25 tests passed, no skips                                                                                                                   |
| Chromium Playwright                  | 3 tests passed: persistence, backup/restore, offline behavior, tombstones and all numbered backup downloads                                 |
| Real Nginx integration               | Passed using an unpacked Nginx 1.24 binary and isolated temporary prefix; built release was validated and activated through the real helper |
| Bootstrap shell syntax               | `bash -n infra/bootstrap.sh` passed after LF normalization                                                                                  |
| Python compatibility                 | Server sources parse with Python 3.8 grammar; actual runtime tests used Python 3.11/3.12                                                    |

New deterministic regressions cover missing/incorrect/case-mismatched deployment
opt-in, allowed events and production branch restrictions, actual workflow wiring,
insufficient upload and activation space, healthy space, configurable reserve,
inode shortage, invalid/legacy policy rejection, and admission before rsync/staging.
Disk-space edge cases use mocks; no real disk was exhausted. Existing regressions
still cover stale commit/rerun refusal, conditional rollback interleavings, active
and predecessor retention, stale cleanup, receiver lock inheritance, independent
backup conflict handling, and complete multi-part restoration of 40,001 records.

The Nginx test verifies existing-site preservation, SPA deep links, invalid paths,
missing assets, symlink publication, asset MIME types, and CSP/HSTS/frame/referrer
headers. Docker is unavailable locally; the separate hosted-CI Docker Nginx 1.28
path was not executed here. Nginx 1.18 compatibility uses existing supported
syntax and explicit header includes; that exact binary and the actual host's
configuration were not tested. Owner `nginx -t` and endpoint smoke checks remain
mandatory before applying/reloading the real host configuration.

Storage now uses a 3 GiB reserve plus conservative operation headroom, not quotas.
It does NOT strictly bound received bytes or protect against malicious oversized
rsync transfers. That limitation is explicitly accepted for trusted personal
repositories. No quota support, mount changes or quota utilities are prerequisites.

First deployment still requires owner-approved bootstrap, the required explicit
security-header include, verified SSH keys/host keys, production environment
secrets and branch protection, PUBLIC_ORIGIN, live space checks, and the repository
variable ENABLE_DEPLOYMENT set to exactly lowercase true. The template is safe to
push with the variable absent and no deployment credentials.

Assessment: ready for the initial owner-controlled commit. No known repository
blocker remains for the agreed trusted-repository design. Actual production
activation remains conditional on the owner-run host and GitHub setup; hosted
Actions and live integration have not been verified. The existing documented
low-severity build-only dependency advisory remains in docs/dependencies.md;
dependencies and lockfile were not changed in this pass.

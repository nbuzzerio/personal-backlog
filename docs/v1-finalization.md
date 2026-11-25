# Personal App Template V1 finalization

Assessment: **READY for an owner-controlled V1 finalization commit**, with the
new real Nginx regressions still requiring the hosted CI runtime before any
deployment. All source changes remain unstaged/uncommitted. This pass modifies
only the template; Workout Companion is read-only reference material.

## Production context and scope

The owner reports successful Workout hosted CI, PowerShell onboarding, explicit
enablement, restricted SSH authentication, atomic release activation, HTTPS
identity verification, generic Nginx routing and correctly scoped PWA hosting.
The owner also reports the working `/apps/workout` 308 redirect was already
installed manually in production and a malformed private-key secret was replaced
to resolve the initial `error in libcrypto`. Those are owner-confirmed production
observations, not live checks performed during this pass.

The template reference now includes the generic slashless redirect before the
existing app regex, guards published index existence and the existing maximum
slug length, and leaves app routing/fallback/static/security directives intact.
The actual Nginx harness now inspects the initial 308 without auto-following,
accepts same-origin absolute or relative Location, checks exact target/query
confinement, and covers known/unknown/invalid/overlong apps, assets and existing
site routes. No workflow, SSH protocol, release helper, app or database behavior
was changed.

The primary owner entry point is
**[docs/SELF_SERVICE_DEPLOYMENT.md](SELF_SERVICE_DEPLOYMENT.md)**. Its 24 numbered
steps cover new/existing apps, GitHub and Git owner actions, temporary token
permissions, disabled setup, manual key validation/paste, separate enablement,
deployment, public/PWA/data/site checks, status/rollback, diagnosis and manual
credential cleanup. Technical references remain linked; older verification
snapshots are explicitly historical.

## Verification in this pass

| Check                                              | Result                                                                                                                                                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                       | Passed: lint, typecheck, 10 frontend/data/config tests, Windows infrastructure suite and production Vite/PWA build                                                                                       |
| Local artifact validation with `Releases.validate` | Passed: app/base identity, manifest inventory/hashes, required files and PWA scope                                                                                                                       |
| `pnpm test:e2e`                                    | Passed: all 3 Chromium scenarios, including persistence, offline behavior, tombstones, backup/import and multi-part export                                                                               |
| Windows PowerShell onboarding suite                | Passed: 14 offline test groups, no GitHub writes or SSH key access                                                                                                                                       |
| Windows Python infrastructure suite                | 33 discovered: 21 passed, 12 explicit POSIX skips                                                                                                                                                        |
| Local Ubuntu Python infrastructure suite           | 33 discovered: 31 passed, 2 explicit PowerShell-only skips; actual local rsync, locking, activation, rollback and storage behavior exercised                                                             |
| Real Nginx/Docker integration                      | **Unavailable locally; not passed.** Neither Docker nor a local Nginx binary is installed in the inspected Windows/Ubuntu test environment. New regressions remain in the required hosted CI Nginx step. |

The production server, public production endpoints and GitHub settings/secrets
were not accessed. No deployment was enabled/dispatched; no private key was
read, copied, validated or deleted by this pass. No cleanup, bootstrap, Nginx
reload, API backend, synchronization, Git staging/commit/push/merge, or Workout
file change was performed.

The local Chromium runner reported all three scenarios passed, then waited on
its Vite preview process during Windows teardown. After inspecting the process
identity, only that test-created preview was stopped; Playwright exited cleanly
with `3 passed`. No app code or test configuration was changed to bypass a check.

## Remaining owner actions and limits

Documentation QA also passed: links/anchors in 13 documentation files, all 24
ordered steps, parse-only checks for 22 PowerShell examples and the Bash cleanup
example, Python 3.8 syntax for the changed Nginx harness, formatting and Git
whitespace review. Credential-pattern review found no private-key material,
temporary API token or personal-record content in the changes. This is source
review, not execution of the owner examples or a guarantee from a secret-scanning
service.

1. Review the diff and this guide, stage/commit only as the owner, and require a
   passing hosted CI run, particularly the new actual Nginx regression cases.
2. Do not reapply the already-working live redirect or rerun bootstrap. Any future
   host configuration maintenance needs its own review and `nginx -t` first.
3. Perform only the [manual credential cleanup checklist](SELF_SERVICE_DEPLOYMENT.md#23-review-credential-cleanup-then-remove-only-temporary-copies)
   after checking the correct production secret, successful authenticated release,
   all remaining deployment/recovery clients, and that the API token is no longer
   needed. Revoke the temporary API token; remove only explicitly identified
   unneeded private-key copies. Preserve authorized_keys entries and server keys.
4. Keep the accepted V1 boundaries: shared-origin/account trust, a storage admission
   reserve rather than a strict upload quota, compatible data across rollback,
   browser/profile/origin-local IndexedDB, and no cross-device synchronization.

No known source blocker remains for the finalization commit. This assessment is
not a claim that the new Nginx tests or changed reference have been run against
production, or permission to deploy without the normal hosted checks.

## Exact changed files

Modified:

```text
README.md
docs/create-app.md
docs/deployment.md
docs/droplet-bootstrap.md
docs/github-onboarding.md
docs/onboarding-verification.md
docs/security-headers.md
docs/storage-policy.md
docs/troubleshooting.md
docs/verification.md
infra/nginx/personal-apps.conf
infra/tests/nginx_integration.py
```

Created:

```text
docs/SELF_SERVICE_DEPLOYMENT.md
docs/nginx.md
docs/v1-finalization.md
```

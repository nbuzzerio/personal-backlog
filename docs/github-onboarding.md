# GitHub onboarding technical reference

Follow the **[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)** for
the complete owner sequence, temporary token permissions, copyable commands,
manual key entry, separate enablement and credential cleanup. This reference
describes implementation behavior; it is not a second onboarding process.
Do not rerun disabled setup on the already-deployed Workout app as a V1 check.

## Script interface

`scripts/Initialize-GitHubDeployment.ps1` uses built-in Windows PowerShell 5.1
and GitHub REST. It needs no mandatory GitHub CLI, Git, Node, Python or OpenSSH
installation for onboarding. Development and optional manual SSH recovery have
their own prerequisites in the runbook.

| Parameter                  | Meaning                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `Repository`               | Required `OWNER/NAME`; exact intended remote identity is verified                                    |
| `AppSlug`                  | Required validated app ID, matching literal `config/app.ts` ID and base path                         |
| `DeployHost`, `DeployPort` | Required confirmed DNS/IPv4 SSH endpoint and port 1..65535; no SSH defaults                          |
| `HostFingerprint`          | Required independently verified server ED25519 `SHA256:...` pin, not the client key fingerprint      |
| `PublicOrigin`             | Required HTTPS origin without path/trailing slash                                                    |
| `ProductionBranch`         | Exact literal branch; defaults to `main`; patterns/invalid Git refs are rejected                     |
| `DeployUser`               | Must be `personal-deploy`                                                                            |
| `AppDirectory`             | Checkout containing `config/app.ts`; defaults to the script's repository root                        |
| `CreateRepository`         | Explicitly create a missing empty repository; never upload source or alter existing visibility       |
| `Visibility`               | `private` by default, or `public`, for optional creation                                             |
| `EnableDeployment`         | Separate invocation that verifies existing setup before writing `true`; cannot combine with creation |

There is no SSH private-key or plaintext API-token command-line parameter. The
script does not change app source or database identity, create Git commits,
push, connect to the Droplet, call the secrets API, or dispatch a workflow.

## Temporary authentication

The script prompts for a GitHub API token with a masked SecureString, converts
it only for each HTTPS header, clears the header/unmanaged buffer, and disposes
the SecureString at exit. It never persists it in a file, environment variable
or credential store. TLS 1.2, fixed `https://api.github.com`, no redirects, bounded
requests and sanitized errors are used. The owner must choose a short expiry
and revoke the token after use; process disposal is not token revocation.

The single permissions table and token navigation are in
[runbook steps 7–8](SELF_SERVICE_DEPLOYMENT.md#7-create-temporary-github-api-authentication).
Creating the repository in GitHub first permits narrow repository selection.
Optional API creation needs a token authorized to create/access new repositories
under the chosen owner. GitHub plan/organization restrictions still apply; see
the [environment API](https://docs.github.com/en/rest/deployments/environments),
[branch-policy API](https://docs.github.com/en/rest/deployments/branch-policies),
and [Actions variable API](https://docs.github.com/en/rest/actions/variables).

## Protection and failure behavior

Normal setup disables `ENABLE_DEPLOYMENT` first and reads back managed values.
Rerunning identical disabled setup makes no duplicate resources or unnecessary
writes. Rerunning setup on an enabled app deliberately disables it. This does not
cancel already-admitted deployments. Writes are not transactional: after an API
failure, inspect the reported state and rerun; if disabling failed, verify the
flag manually before proceeding.

The script creates `production` if missing, selects custom deployment policies,
and reconciles them to exactly one literal **branch** rule. Extra branch patterns,
duplicates and tag rules are removed, including paginated results. Existing
custom-policy environments are not rewritten with an environment PUT. Reviewers,
timers, custom protection rules, branch protection/rulesets, unrelated variables,
existing visibility and secrets are not overwritten. Environments are never
deleted/recreated.

Protected-branch-only mode, or an unrestricted existing environment with unrelated
protections, stops after disabling: the owner must select **Selected branches and
tags** in GitHub while retaining/reviewing the existing protections, then rerun.
The script does not silently replace a stronger policy. Environment variables
with managed names also require manual removal, because they could shadow the
repository values. Missing/malformed API data, inaccessible repositories, lack of
admin access, redirects, readback mismatches and network failures abort.

Enable mode verifies every saved variable, exact branch policy, remote branch and
app identity, plus matching locally reviewed workflow, fingerprint verifier,
policy and activation helper (allowing CRLF/LF changes). It does not repair drift,
inspect the key, or dispatch deployment. If an enable write/readback is uncertain,
it attempts to restore/verify `false`; if that cannot be verified, its error tells
the owner to disable manually and inspect already-admitted jobs.

## Workflow host authentication and policy

`DEPLOY_SSH_KEY` is the only deployment secret; the owner manually adds it to the
production environment. The seven repository variables and release protocol are
listed in [deployment](deployment.md). The server's host fingerprint is public
configuration, distinct from the client deployment key fingerprint.

At deployment time `verify_host_key.py` discovers only public ED25519 keys using
bounded `ssh-keyscan`. It validates canonical SSH wire/base64 encoding, host/port
tokens and the pinned SHA256 hash, and requires exactly one distinct key before
atomically writing known_hosts. Identical duplicate entries are harmless; missing,
malformed, different or ambiguous keys fail closed. Discovery alone establishes
no trust. SSH, rsync, activation and rollback retain strict checking, ED25519-only
host authentication and the verified file with global trust files disabled.

Only exact lowercase `true` enables deployment. The independent case-sensitive
Python policy additionally requires a push/manual event and the exact production
ref. PRs, tags, different branches and inexact flag values cannot deploy. Opt-in
does not bypass CI, environment review, serialized deployment or remote branch
freshness. The Windows offline PowerShell suite gates the Ubuntu check job; see
[current verification](v1-finalization.md).

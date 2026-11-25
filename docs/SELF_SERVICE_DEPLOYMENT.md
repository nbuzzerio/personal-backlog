# Personal App Template V1: self-service deployment

This is the primary owner guide for creating or integrating a static application,
configuring GitHub, deploying, verifying, recovering, and maintaining it. Commands
are **owner actions**, not actions performed by writing this guide. Replace every
placeholder; never paste a private key or API token into a command, chat, source
file, issue, log, screenshot, or test fixture.

Workout Companion has successfully exercised hosted CI, PowerShell onboarding,
explicit enablement, restricted SSH, atomic activation, HTTPS release checks,
generic routing and subpath PWA hosting at
`https://www.nickbuzzerio.com/apps/workout/`, as reported by the owner. Its
production `/apps/workout` redirect is already installed. Do not rerun bootstrap
or reconfigure that working app to follow this guide for a different app.

## 1. Check prerequisites and the existing host

For application development, use Git for Windows, the Node version in
`.node-version`, the pnpm version in `package.json`, and Python 3.8+ for tests.
Chromium is installed through Playwright below. Linux/WSL with rsync is needed for
POSIX infrastructure tests; Docker or a local Nginx binary is needed for actual
Nginx integration. **GitHub onboarding alone** needs only Windows PowerShell 5.1
and internet access, without GitHub CLI, Python, Git or OpenSSH installed.

The existing Droplet must already have HTTPS Nginx, the generic app include and
reviewed security-header include, OpenSSH/rsync/Python, `personal-deploy`, the
forced-command gateway, release directories, and the storage policy. The deploy
account has no interactive shell or sudo. The server never builds frontend code.
Do not reinstall or modify that infrastructure for each app. A genuinely new host
needs a separate owner review using [bootstrap](droplet-bootstrap.md),
[security headers](security-headers.md), and [storage policy](storage-policy.md).

Confirm the production hostname, an unused slug, and who administers the shared
host. For an existing repository, inspect its current deployment automation and
set repository `ENABLE_DEPLOYMENT=false` before introducing these workflows;
wait for any already-admitted deployment to finish. Do not cancel or replace an
unrelated release mechanism without reviewing it first. Keep the template itself
disabled.

Install the pinned Node release with the owner's usual Windows installer/version
manager, then install pnpm if needed: `npm install --global pnpm@11.9.0`. This is
toolchain installation; app dependencies remain managed exclusively by pnpm.

## 2. Prepare the local app: choose A or B

**A — New application.** Export the owner's finalized, committed template source
into a new empty directory. This avoids copying `.git`, dependencies, build
outputs, ignored credentials, and local reports. Uncommitted template changes
are not included, so finalize/review the template first.

```powershell
$template = 'C:\Users\nickb\Code\Repositories\_Templates\personal-app-template'
$appDirectory = 'C:\PATH\TO\NEW-APP'
$archive = Join-Path $env:TEMP ('personal-app-template-' + [guid]::NewGuid() + '.zip')
if (Test-Path -LiteralPath $appDirectory) { throw 'Choose a new empty app directory.' }
git -C $template archive --format=zip --output $archive HEAD
if ($LASTEXITCODE -ne 0) { throw 'Template export failed.' }
Expand-Archive -LiteralPath $archive -DestinationPath $appDirectory
Remove-Item -LiteralPath $archive
Set-Location -LiteralPath $appDirectory
```

**B — Existing application.** Start from a clean, owner-backed-up Git checkout.
Commit or securely preserve existing work before integrating. Keep its screens,
domain model, storage implementation, database versions, drafts, data and tests.
Do not replace the app with the template sample, copy the sample Dexie database,
reset IndexedDB, or overwrite `package.json`, Vite configuration or the lockfile.

This V1 integration is for a static React/TypeScript/Vite app compatible with the
pinned toolchain. Reconcile these files from the template, copying missing files
and **reviewing/merging existing files individually**:

| Files                                                                                                            | Integration work                                                                                             |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `.github/workflows/ci-deploy.yml`, `.node-version`, `.nvmrc`                                                     | Reviewed workflow and pinned Node; retain required existing checks                                           |
| `scripts/GitHubDeployment.psm1`, `scripts/Initialize-GitHubDeployment.ps1`, `scripts/tests/onboarding.tests.ps1` | GitHub onboarding and its offline tests                                                                      |
| `scripts/verify_host_key.py`, `scripts/deployment_policy.py`, `scripts/activate_checked.py`                      | Host authentication, opt-in and current-branch checks                                                        |
| `scripts/config.ts`, `scripts/release.ts`, `config/app.ts`                                                       | Shared validated app declaration and release inventory; preserve existing database identity                  |
| `infra/`                                                                                                         | Deployment protocol references and Python/Nginx tests; copying them does **not** authorize running bootstrap |
| `vite.config.ts`, `playwright.config.ts`, `tests/e2e/`, `public/icon-192.png`, `public/icon-512.png`             | Adapt subpath/PWA configuration and tests to the real app; retain appropriate existing icons                 |
| `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`                                                          | Merge required scripts/dependencies with pnpm; never replace the existing app wholesale                      |

Also merge the PWA registration/update wiring from `src/main.tsx` and the update
UI behavior in `src/App.tsx` into the existing app's entry point/components,
without replacing its UI or storage. Vite uses `injectRegister: false`, so merely
adding the PWA build plugin does not register the worker. Keep `registerSW` from
`virtual:pwa-register`, handle refresh-ready notifications, and apply a waiting
worker only after the app's existing save/draft/unsaved-work safeguards allow it.
Keep development registration disabled and router basename derived from
`appConfig.basePath`. Merge the needed `vite-plugin-pwa/client` TypeScript types
in the existing `tsconfig` rather than replacing its compiler setup. Adapt
Playwright assertions to the app's real storage and screens; do not copy sample
journal tests verbatim and claim the existing app is preserved.

An existing app that lacks the template's aggregate `check` command can retain
its own aggregate verification script, but must run the same individual contract
checks below and in CI. For a clean template-based app, `pnpm check` already does so.

For example, compare a file before merging, and copy a missing file explicitly:

```powershell
$template = 'C:\Users\nickb\Code\Repositories\_Templates\personal-app-template'
$appDirectory = 'C:\PATH\TO\EXISTING-APP'
Set-Location -LiteralPath $appDirectory
git status --short
git diff --no-index -- "$template\vite.config.ts" '.\vite.config.ts'
# A diff exit code of 1 means differences exist, not a failed integration.
# Example only after reviewing the destination:
if (-not (Test-Path -LiteralPath '.\scripts\release.ts')) {
    New-Item -ItemType Directory -Path '.\scripts' -Force | Out-Null
    Copy-Item -LiteralPath "$template\scripts\release.ts" -Destination '.\scripts\release.ts'
}
```

Match the workflow's script contract: `lint`, `typecheck`, `test`, `test:infra`,
`app:config`, `build`, `preview`, and `test:e2e`. Build must produce `dist/`,
generate the scoped PWA and icons, and finally run `node scripts/release.ts`.
Keep frozen pnpm installs, Windows onboarding tests, Linux protocol tests,
Chromium and Nginx checks. Keep the fingerprint, enablement, exact-ref, branch
freshness and conditional-rollback gates intact. An existing app must demonstrate
that pre-integration records reopen unchanged; test fixtures must be synthetic.
See [architecture](architecture.md) and [release protocol](deployment.md#release-protocol).

For both paths, edit the literal declaration in `config/app.ts`:

```typescript
export const appConfig = appConfigSchema.parse({
  id: 'reading',
  displayName: 'Reading journal',
  basePath: '/apps/reading/',
  databaseName: 'personal-reading',
  sync: { enabled: false },
});
```

Replace these example values together. Slugs start with a lowercase ASCII letter,
use lowercase letters/digits separated by single hyphens, and have at most 48
characters. An existing app keeps its current database name/version and storage
keys. Database names isolate ordinary app behavior, not hostile same-origin code.
All apps hosted on one origin must be mutually trusted. Production origin is a
GitHub variable, not a secret embedded in Vite. Do not use Vite CLI base overrides.

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm --silent app:config
pnpm check
pnpm exec playwright install chromium
pnpm test:e2e
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File .\scripts\tests\onboarding.tests.ps1
python -c "import sys; sys.path.insert(0, 'infra'); from deploy_static import Releases; from pathlib import Path; import json; p=Path('dist'); m=json.loads((p/'release.json').read_text()); Releases().validate(p, m['appId'], m['release']); print('Artifact identity, hashes and PWA scope validated')"
```

If dependencies were intentionally changed during integration, use `pnpm install`
to update the lockfile, review it, then repeat the frozen install and checks.
The Python validation command only reads the local artifact, not the server.
Run Linux `python3 -m unittest discover -s infra/tests -v` and, where available,
`python3 infra/tests/nginx_integration.py` (Docker), or
`python3 infra/tests/nginx_integration.py --nginx /ABSOLUTE/PATH/TO/nginx`.
Unavailable local checks must pass in hosted CI before deployment.

## 3. Create or select the GitHub repository

At **GitHub > + > New repository** (<https://github.com/new>), select the intended
owner, name, and **Public** or **Private**. For a local source tree, leave README,
license and `.gitignore` initialization unchecked so the remote is empty. Public
exposes source; neither visibility is permission to commit credentials or records.
Private environment/branch restrictions require a supporting GitHub plan; check
the [environment availability rules](https://docs.github.com/en/rest/deployments/environments).
Do not weaken environment protection to work around a plan limitation.

If the repository already exists, verify its exact owner/name and existing
history/automation; do not recreate it. Prefer creating the empty repository in
the browser so the onboarding token can be limited to this repository. Optional
REST creation is covered in step 9, with the altered order made explicit there.

Set nonsecret values in a normal PowerShell session (no transcript/tracing):

```powershell
$repository = 'OWNER/REPOSITORY'
$slug = 'reading'
$productionBranch = 'main'
$publicOrigin = 'https://YOUR-PRODUCTION-HOST'
$repoUrl = "https://github.com/$repository"
```

## 4. Connect the local Git repository

From the app directory, for a **new** source checkout only:

```powershell
git init -b $productionBranch
git remote add origin "https://github.com/$repository.git"
```

For an existing local Git repository, inspect first:

```powershell
git status --short
git branch --show-current
git remote get-url origin
```

If origin is absent, run `git remote add origin` as above. If it targets another
repository, stop and review; do not blindly overwrite it or discard remote
history. Work on the intended production branch, following the repository's
existing review/PR policy. HTTPS Git authentication uses the owner's normal Git
credential manager; SSH Git authentication may use a separate owner key. Do not
embed the temporary onboarding PAT in a remote URL or command.

## 5. Review, commit and push as the owner

For an existing repository, confirm repository \*\*Settings > Secrets and variables

> Actions > Variables > Repository variables > ENABLE_DEPLOYMENT\*\* is `false`
> before the first integration push. For a new repository, absent means disabled.

```powershell
git status --short
git diff --check
git diff
git ls-files --others --exclude-standard
# Inspect every new source file as well; git diff does not display untracked content.
git add --all
git diff --cached --check
git diff --cached
git commit -m "Configure static app deployment"
git push -u origin $productionBranch
```

These are owner-controlled writes. Stop if staging shows keys, tokens, `.env`
credentials, exported personal records, build outputs or unrelated files. Do not
force-push an existing repository. Protected repositories use their normal PR
merge path instead of bypassing protection.

## 6. Require a successful first hosted CI run

Open **Repository > Actions > Check and deploy static app > latest production
branch run**. Verify the exact branch and commit SHA. The Windows `onboarding`
job and Ubuntu `check` job must pass, including actual Nginx routing, unit and
infrastructure tests, Chromium and artifact creation. `deploy` should be skipped
while disabled. Download failure reports if necessary; do not proceed on red CI.

Under **Settings > Rules > Rulesets** (or the repository's existing branch
protection settings), require `check` and preserve reviews/protections appropriate
to the app. Only trusted maintainers should edit workflows or deployment settings.
This guide does not automate branch rules or remove existing rules.

## 7. Create temporary GitHub API authentication

Open **Avatar > Settings > Developer settings > Personal access tokens >
Fine-grained tokens > Generate new token**, or
<https://github.com/settings/personal-access-tokens/new>. Choose a descriptive
one-time name, the correct resource owner, the shortest practical expiration
(for example one day), and **Only select repositories > this repository**.
Organization approval may be required. The account needs repository admin access.

Copy the token only into the script's masked prompt. Do not put it in a shell
variable, command argument, file, environment variable, Git URL or transcript.
Disable clipboard history/cloud sync before copying credentials. Revoke it in
step 22. The script's in-memory session is temporary; its expiry/revocation is
still the owner's responsibility. See [GitHub token management](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

## 8. Grant exactly the onboarding permissions

Under the fine-grained token's **Repository permissions**, select:

| Permission     | Access               | Why                                                           |
| -------------- | -------------------- | ------------------------------------------------------------- |
| Administration | Read and write       | Production environment and exact branch policies              |
| Variables      | Read and write       | Repository Actions variables                                  |
| Actions        | Read-only            | Environment/policy inspection                                 |
| Environments   | Read-only            | Detect environment variables that shadow repository variables |
| Contents       | Read-only            | Verify production branch and reviewed source before enabling  |
| Metadata       | Read-only, automatic | Repository identity/access inspection                         |

No **Secrets**, **Workflows write**, **Contents write** or organization-wide
permissions are needed for configuring an existing repository. The script never
calls the secrets API. These permissions follow GitHub's
[environment](https://docs.github.com/en/rest/deployments/environments),
[branch-policy](https://docs.github.com/en/rest/deployments/branch-policies) and
[variable](https://docs.github.com/en/rest/actions/variables) APIs. Missing access
or unsupported plan features stop setup; there is no weaker fallback.

## 9. Prepare the onboarding command

If local execution policy blocks reviewed scripts, open a temporary shell:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass
```

This changes policy for that process only. Follow organizational signing policy
if it prohibits this. Return to the app directory and recreate step 3's variables
in the new shell. Collect the following values, then confirm them in step 10
**before executing onboarding**:

```powershell
$sshHost = Read-Host 'Confirmed SSH hostname or IPv4 from PuTTY'
$sshPort = [int](Read-Host 'Confirmed SSH port from PuTTY')
$hostFingerprint = Read-Host 'Independently verified SERVER ED25519 SHA256 fingerprint'
$onboarding = @{
    Repository = $repository
    AppSlug = $slug
    DeployHost = $sshHost
    DeployPort = $sshPort
    DeployUser = 'personal-deploy'
    HostFingerprint = $hostFingerprint
    PublicOrigin = $publicOrigin
    ProductionBranch = $productionBranch
}
```

Optional **new repository via API**: instead of browser creation in step 3, use
the same parameters with `-CreateRepository -Visibility private` (or `public`)
in step 11. Skip steps 4–6 until creation succeeds, then immediately return to
connect/push and pass CI before step 14. Creation produces an empty repository;
it does not upload source. The token must be allowed to create/access new
repositories for the selected owner; a selected-existing-repository token cannot
do that. A temporarily broader resource-owner repository selection may be needed,
which is why browser creation plus a narrow token is preferred. Existing
repositories are reused without changing visibility. Creation and enablement
cannot be combined.

## 10. Confirm SSH host/port and the server fingerprint from PuTTY

Load the known-good PuTTY saved session. Under **Session**, inspect **Host Name
(or IP address)** and **Port**, and confirm the connection type is SSH. Do not
assume port 22 or infer SSH routing from the public website URL. If the host field
contains `user@host`, supply only `host` to onboarding. If it is a saved-session
alias, proxy or tunnel, confirm the actual endpoint is reachable directly from
GitHub-hosted runners; a workstation-only tunnel is not a deployment endpoint.
See the [PuTTY Session reference](https://the.earth.li/~sgtatham/putty/latest/htmldoc/Chapter4.html#config-hostname).

Through the owner's already trusted administrative session or provider console,
read only the **public** ED25519 host key and its fingerprint:

```sh
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256
awk '{print $1 " " $2}' /etc/ssh/ssh_host_ed25519_key.pub
```

Compare the first command's `SHA256:...` with the independently established
server pin and `$hostFingerprint`. The second prints a public key for optional
manual SSH operations in step 20. Never read `/etc/ssh/ssh_host_ed25519_key`
(without `.pub`). A newly fetched `ssh-keyscan` result alone is not evidence of
identity. Do not blindly accept a new PuTTY host-key warning.

| Credential                                   | Identifies/authorizes                          | Location and lifetime                                                                                                               |
| -------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Server ED25519 host key / SHA256 fingerprint | The SSH server to its clients                  | Server private host key stays on the server; public fingerprint is repository variable `DEPLOY_HOST_FINGERPRINT`                    |
| Dedicated Actions deployment key             | The CI client to the restricted server account | Public half has the forced-command restriction in `authorized_keys`; private half is production environment secret `DEPLOY_SSH_KEY` |
| Temporary GitHub REST token                  | The owner configuring GitHub                   | Short-lived masked onboarding input, revoked after setup                                                                            |

**The server host fingerprint is NOT the deployment key fingerprint.** Both can
be ED25519 and show `SHA256:...`; they serve different directions of SSH trust.
The GitHub API token is unrelated to both SSH keys.

Optional preparation for Windows OpenSSH administrative transfer or later manual
status/rollback: create a separate known_hosts file from that trusted **public**
two-field key. Do this only if those manual operations are needed; onboarding
does not require it. Keep the file outside the repository and verify the pin
before using it for any connection:

```powershell
$knownHosts = Read-Host 'Absolute path for a NEW owner-managed public known_hosts file'
if (Test-Path -LiteralPath $knownHosts) { throw 'Choose a new file; do not overwrite existing host trust.' }
$publicHostKey = Read-Host 'Verified server PUBLIC key: ssh-ed25519 followed by its base64 value'
if ($publicHostKey -cnotmatch '^ssh-ed25519 [A-Za-z0-9+/]+={0,2}$') { throw 'Expected exactly two public-key fields.' }
$hostToken = if ($sshPort -eq 22) { $sshHost } else { "[${sshHost}]:$sshPort" }
Set-Content -LiteralPath $knownHosts -Encoding Ascii -Value "$hostToken $publicHostKey"
$hostKeyDescription = ssh-keygen -lf $knownHosts -E sha256
if ($LASTEXITCODE -ne 0 -or ($hostKeyDescription -split '\s+')[1] -cne $hostFingerprint) {
    throw 'Server host fingerprint mismatch. Do not connect.'
}
```

Stop after any mismatch; do not reuse a failed/unverified file just because it
exists. This never overwrites the owner's global known_hosts file.

## 11. Run disabled onboarding and check its summary

From the app checkout after confirming step 10:

```powershell
& .\scripts\Initialize-GitHubDeployment.ps1 @onboarding
if ($LASTEXITCODE -ne 0) { throw 'Onboarding failed; inspect its error before continuing.' }
```

For the optional new-repository path only, replace that invocation with:

```powershell
& .\scripts\Initialize-GitHubDeployment.ps1 @onboarding -CreateRepository -Visibility private
```

Expect repository owner/name and ID verification, environment `production`, one
literal branch policy for the production branch with no tags, and all seven
managed repository variables. The summary must show your host, explicit port,
`personal-deploy`, server fingerprint, origin, branch, app URL, and:

```text
ENABLE_DEPLOYMENT=false
```

Check **Settings > Secrets and variables > Actions > Variables > Repository
variables**. Check **Settings > Environments > production > Deployment branches
and tags** allows exactly the production branch. Existing reviewers, timers and
custom rules must remain. A protected-branch-only environment requires owner
review to change policy mode while retaining other protections; rerun after
review. Conflicting environment variables with managed names must be removed
manually, not left to override repository settings. See
[onboarding mechanics](github-onboarding.md#protection-and-failure-behavior).

Setup is idempotent but **every normal setup rerun disables deployment**, even
for an enabled app. It does not cancel already-running jobs. Do not rerun it
casually against a working deployment.

## 12. Add the single deployment secret manually

Open **Repository > Settings > Environments > production > Environment secrets >
Add environment secret**. Use the exact name **DEPLOY_SSH_KEY**. For replacement,
use the existing secret's update action. Prepare the value in step 13, paste it
directly into GitHub, and save. It belongs to the production environment, not a
Vite variable, repository variable, or source file.

All other deployment inputs are repository variables. Old `DEPLOY_HOST`,
`DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_KNOWN_HOSTS` secrets are unused by this
workflow; remove obsolete ones manually after review, preserving unrelated
secrets. Neither onboarding nor tests read any private key or GitHub secret.

## 13. Copy and validate the complete OpenSSH private key safely

Use the dedicated restricted **deployment** key, never an admin or server host
key. Prefer the owner's secure local original. If you have a PuTTY `.ppk`, load
it in PuTTYgen and use **Conversions > Export OpenSSH key** (Ed25519 uses the
OpenSSH native format), not the public-key text box or a renamed `.ppk`. Save
outside every repository and synced/shared directory. See
[PuTTYgen format conversion](https://the.earth.li/~sgtatham/putty/latest/htmldoc/Chapter8.html#puttygen-conversions).

The existing unattended workflow has no passphrase-unlock mechanism. Use its
dedicated CI key provisioned for this purpose; do not remove a passphrase from
an unrelated personal key. New/replacement public keys require separate owner
provisioning under the same gateway restriction, not a bypass of it.

If the only copy is an already-existing temporary file on the Droplet, use the
owner's verified administrative file-transfer session to download the exact
file without terminal wrapping or encoding conversion. The restricted
`personal-deploy` account intentionally cannot download it. Do not print a
private key with `cat`, copy it from terminal scrollback, or create a new
server-side copy merely for this guide. After step 10's verified known_hosts
preparation, an owner with administrative SSH access may use:

```powershell
$adminUser = Read-Host 'Existing administrative SSH user (not personal-deploy)'
$deployKey = Read-Host 'Absolute secure LOCAL destination for the temporary key copy'
if (Test-Path -LiteralPath $deployKey) { throw 'Do not overwrite an existing local key.' }
scp -P $sshPort -o StrictHostKeyChecking=yes -o HostKeyAlgorithms=ssh-ed25519 -o GlobalKnownHostsFile=NUL -o "UserKnownHostsFile=$knownHosts" "${adminUser}@${sshHost}:/ABSOLUTE/KNOWN/TEMP/DEPLOYMENT_PRIVATE_KEY" $deployKey
if ($LASTEXITCODE -ne 0) { throw 'Verified administrative transfer failed.' }
```

This optional command is for the owner only; it is never run by onboarding. Do
not overwrite an existing local key. Maintain the owner's admin authentication
policy; this does not grant administrative access to the deployment key.

If Windows OpenSSH `ssh-keygen` is available, validate parsing without displaying
the derived public key or private contents:

```powershell
$deployKey = Read-Host 'Absolute path to the dedicated LOCAL OpenSSH private key'
ssh-keygen -y -f $deployKey > $null
if ($LASTEXITCODE -ne 0) { throw 'Private key did not parse. Do not paste it into GitHub.' }
```

If it requests a passphrase, this key is not ready for the unattended workflow.
Stop and use the intended CI key. `-y` reads a private file and outputs only its
public half; redirecting that output avoids logging it. See the
[OpenSSH manual](https://man.openbsd.org/ssh-keygen). This is an owner validation
command, never part of automated onboarding/tests.

In a trusted local editor, verify the complete `BEGIN OPENSSH PRIVATE KEY` and
`END OPENSSH PRIVATE KEY` delimiter lines, every intervening line, and a newline
after the ending delimiter. Keep the exported file's plain ASCII/UTF-8 encoding
and line breaks. Do not save as UTF-16, add quotes, paste literal `\n`, insert
spaces/indentation, or truncate the final line. Do not include Markdown fences.
The successful Workout deployment initially failed with `error in libcrypto`
until the owner replaced a malformed pasted secret; a new key was not required.

With clipboard history/cloud sync disabled, copy the complete file without
printing it, then paste only into the GitHub environment-secret value field:

```powershell
Set-Clipboard -Value ([IO.File]::ReadAllText($deployKey))
# Paste into GitHub, save, then clear the current clipboard:
Set-Clipboard -Value ''
```

Do not run this under transcription/debugging or in a shared session. Clearing
the current clipboard does not remove old clipboard history or cloud copies;
delete any such copies through Windows clipboard settings. Keep the local file
protected by owner-only permissions; the script never takes custody of it.

Sharing one deployment key across app repositories is a deliberate V1 trust
tradeoff: a compromised repository can use that key against every app allowed
by the shared account. Per-repository restricted keys improve attribution and
independent revocation, and must each retain
`restrict,command="/usr/local/lib/personal-apps/ssh_gateway.py"`. The current
gateway still permits all validated slugs for that account; separate keys alone
do not provide per-app authorization. Stronger isolation requires a separately
reviewed account/gateway design, not extra V1 infrastructure here.

## 14. Review, then enable in a separate invocation

Confirm the first hosted CI passed, the reviewed source is on the exact branch,
the environment secret is saved, and every variable/protection is correct. Ensure
no concurrent production push is underway. If local reviewed deployment files
changed, commit/push them and pass CI while still disabled before enabling.

```powershell
& .\scripts\Initialize-GitHubDeployment.ps1 @onboarding -EnableDeployment
if ($LASTEXITCODE -ne 0) { throw 'Enablement failed; verify the flag in GitHub.' }
```

Expect `ENABLE_DEPLOYMENT=true`. Enable mode verifies saved values, exact branch
policy, remote app identity and matching security-critical deployment source;
it does not repair mismatches or read the key. It does not dispatch a workflow,
but a concurrent production push/manual run can now deploy. On an uncertain
enable write it attempts to restore/verify `false`; if that cannot be verified,
set repository `ENABLE_DEPLOYMENT=false` manually and inspect admitted jobs.

## 15. Run the first deployment through GitHub Actions

Open **Repository > Actions > Check and deploy static app > Run workflow**.
Select the exact production branch and run it once. A production-branch push
also triggers deployment. Do not use a different branch, tag or PR as a bypass.
Approve required production environment reviews if configured. Wait for
`onboarding`, `check` and `deploy` to finish; inspect the deploy job summary.

Only the exact checked artifact is uploaded. The job verifies the server pin,
uploads with the restricted rsync protocol, requires current production branch
HEAD, activates atomically and compares public release identity over HTTPS.
Failures may trigger conditional rollback. Do not manually rebuild on the server.

## 16. Confirm the exact production release

Record the app/release from the successful Actions summary. In the same owner
PowerShell session:

```powershell
$appUrl = "$publicOrigin/apps/$slug/"
$expectedRelease = Read-Host 'Exact release ID from the successful Actions summary'
$served = Invoke-RestMethod -Uri "${appUrl}release.json?release=$expectedRelease" -Headers @{ 'Cache-Control' = 'no-cache' }
if ($served.appId -cne $slug -or $served.basePath -cne "/apps/$slug/" -or $served.release -cne $expectedRelease) {
    throw 'Public app/release identity does not match Actions.'
}
$served | Select-Object appId, basePath, release
```

Use the configured HTTPS origin and normal certificate validation. A generic
HTTP 200, a green build alone or an old offline PWA is not release verification.
Keep the run URL, commit and release ID in the owner's deployment record.

## 17. Check both trailing-slash URL forms

With Windows `curl.exe` (if available), do not follow the first response:

```powershell
curl.exe --silent --show-error --dump-header - --output NUL "$publicOrigin/apps/$slug"
curl.exe --fail --silent --show-error --dump-header - --output NUL "$publicOrigin/apps/$slug/"
curl.exe --fail --silent --show-error --dump-header - --output NUL "$publicOrigin/apps/$slug/settings"
curl.exe --silent --show-error --dump-header - --output NUL "$publicOrigin/apps/missing-$slug"
curl.exe --silent --show-error --dump-header - --output NUL "${appUrl}assets/missing.js"
```

Expect **308** to `/apps/SLUG/` for a published app without its trailing slash,
then **200** for the root and valid extensionless SPA deep links. The `Location`
may be an absolute same-origin URL or the relative app path. Unknown apps,
invalid slugs and missing assets must be **404**, never the main site's app shell
or an external redirect. The root/deep-link example uses the template's SPA
behavior; test the real app's meaningful routes too. Browser DevTools Network
with Preserve log is an alternative when curl is unavailable.

The generic redirect is already live on the established Droplet. Its reference
is [personal-apps.conf](../infra/nginx/personal-apps.conf); do not add a per-app
location, replace the server block, reinstall bootstrap or reload working Nginx
for another app.

## 18. Check PWA, offline operation and browser persistence

Visit online once, verify manifest `start_url` and service-worker scope are
`/apps/SLUG/`, then wait for registration/installation. Install using the browser's
available install UI; availability differs by browser. Save a synthetic test
record, reload, close/reopen the app, and verify it remains. Test a deep link
offline and save/reopen according to the app's capabilities. Return online and
test the app's update/reload flow only after saving unsaved work. Development
mode intentionally has no service worker; use the production build for PWA QA.

**Server-side static releases do not contain browser IndexedDB records.** They
contain code/assets and a release manifest. IndexedDB is specific to origin,
browser/profile and device. Localhost records do not automatically appear in
production; another browser, private profile or device starts with separate
storage. Cross-device synchronization is **not implemented**. The sample app
has explicit backup/import, but an integrated app may not. Use only that app's
verified export/import process; never promise automatic data movement or copy
the sample storage implementation into a different app. Browser clearing,
eviction or device loss can remove records. Keep user backups separately from
release backups, outside Git and deployment artifacts.

## 19. Smoke-test the existing website

Open the existing site root, its normal pages/deep links, CSS/JS/media, forms and
any established unrelated functionality. Compare security and cache headers on
existing pages and app responses. Check a sibling deployed app if one exists.
The shared include must preserve TLS, existing server routes and reviewed
security policy. Never remove parent security policy to make a new app work.
Report a regression before deploying more apps; app release rollback does not
undo a manual Nginx configuration change.

## 20. Check status and roll back a retained release

Optional owner workstation recovery requires an existing authorized deployment
key and OpenSSH, plus a known_hosts file authenticated against the server pin.
Do not extract a private key from GitHub. A trusted PuTTY/Plink session configured
with the same verified host and restricted key is also suitable for sending the
documented helper commands without an interactive shell.

For Windows OpenSSH, prepare the independently verified public known_hosts file
using step 10 if not already done. Keep the same confirmed endpoint/pin, then:

```powershell
$hostKeyDescription = ssh-keygen -lf $knownHosts -E sha256
if ($LASTEXITCODE -ne 0 -or ($hostKeyDescription -split '\s+')[1] -cne $hostFingerprint) {
    throw 'Server host fingerprint mismatch. Do not connect.'
}
$deployKey = Read-Host 'Absolute path to the existing authorized LOCAL deployment key'
$sshOptions = @('-i', $deployKey, '-p', "$sshPort", '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'HostKeyAlgorithms=ssh-ed25519',
    '-o', 'GlobalKnownHostsFile=NUL', '-o', "UserKnownHostsFile=$knownHosts")
ssh @sshOptions "personal-deploy@$sshHost" "deploy-static status $slug"
```

Use this block only in Windows OpenSSH; POSIX clients use `/dev/null` instead of
`NUL`. It does not change the global known_hosts file. Do not continue after a
fingerprint mismatch even if the file now exists. Re-verify the public key before
reusing the options in another session. Unknown-host automatic acceptance and
`StrictHostKeyChecking=no` are not recovery methods.

Before rollback, set repository `ENABLE_DEPLOYMENT=false`, allow admitted runs
to finish, and inspect status again so a queued deployment cannot undo recovery.
Copy a specific ID from the retained `releases` list; do not guess `previous`:

```powershell
$rollbackRelease = Read-Host 'Exact retained release ID from status'
ssh @sshOptions "personal-deploy@$sshHost" "deploy-static rollback $slug $rollbackRelease"
ssh @sshOptions "personal-deploy@$sshHost" "deploy-static status $slug"
```

Rollback revalidates and atomically selects an existing release, without a build,
upload or Nginx reload. Repeat steps 16–19 with that release as expected identity.
It does not erase or roll back browser records or downgrade an IndexedDB schema.
If stored data is incompatible with older code, fix forward or use an app-specific
verified backup in an isolated profile. Keep releases/data formats compatible
through the rollback window. Resume deployment only by the deliberate step 14
review, with a corrected production branch.

## 21. Diagnose failures without weakening safeguards

Start at the failing Actions job/step and its summary, confirming branch, commit,
app ID and release. Keep credentials and personal data out of shared logs.

| Symptom                                                   | Diagnosis and safe recovery                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub CI fails                                           | Run step 2's checks locally; match pinned Node/pnpm and frozen lockfile. Inspect Windows onboarding, Python, Chromium and Nginx logs/reports. Fix the app/test/config and push normally; do not skip required checks.                                                                                                                                                                                                          |
| Deployment skipped / wrong opt-in                         | Inspect repository `ENABLE_DEPLOYMENT`: only exact lowercase `true` qualifies; `True`, `TRUE`, spaces, empty and `false` disable it. Confirm push/manual event and the exact production ref. PRs/tags never deploy. Setup reruns reset the flag to `false`; use step 14 after review.                                                                                                                                          |
| Production environment rejects or waits                   | Inspect **Settings > Environments > production** for exact literal branch rule, no tag/wildcard rules, required reviewers, timers and custom rules. Approve legitimate waits; retain protections. Protected-branch-only mode needs owner review, not automatic replacement.                                                                                                                                                    |
| Token permission, 401, 403 or 404 error                   | Recheck owner/repository selection, expiry, organization approval, admin access and all six step 8 permissions. Private repository plan support matters; GitHub may return 404 for inaccessible resources. Create a new narrow temporary token if needed and revoke the obsolete one. Never grant broad scopes or remove protections just to suppress the error.                                                               |
| `Load key ... error in libcrypto` / invalid key format    | Usually malformed pasted data, wrong format, encoding, truncated delimiter or missing final newline. Repeat step 13's local `ssh-keygen -y -f $deployKey > $null` validation. Re-export the dedicated key if necessary; copy the complete file and replace production `DEPLOY_SSH_KEY`. A local parse pass validates the local file, not what was pasted into GitHub. Never echo the GitHub secret to debug it.                |
| `Permission denied (publickey)`                           | Verify `personal-deploy`, confirmed host/port and the intended dedicated key pair. A `.pub`, `.ppk`, admin key or passphrase-protected key is not the workflow secret. Owner admin checks public-key authorization and permissions/logs without printing private contents. Do not enable password auth or remove the forced command.                                                                                           |
| Host fingerprint mismatch                                 | Stop. Reconfirm endpoint and the server ED25519 **public host** fingerprint through the trusted admin channel. Investigate rotation, wrong endpoint or interception. Update the pin only after independent verification; never trust scan output merely because the workflow printed an error.                                                                                                                                 |
| Restricted SSH command rejected                           | `id`, `mkdir`, shell, SFTP, scp and arbitrary commands are intentionally rejected for this account. Use the documented `deploy-static` forms. Verify rsync/helper versions and the exact protocol in [deployment](deployment.md); never replace the gateway with a shell or strip `restrict`.                                                                                                                                  |
| rsync failure                                             | Check host reachability, authentication, space and the prior error. Upload must use the workflow's `rsync -rt --delete` to `incoming/SLUG/RELEASE/`. Review version/protocol compatibility in a test environment; do not add options or upload directly into the active symlink. After a fix, a fresh run gets a new release ID.                                                                                               |
| Disk-space/inode guard failure                            | Owner checks `df -h /srv/personal-apps` and `df -i /srv/personal-apps` in the admin session. The restricted `deploy-static cleanup` command applies existing stale-upload/retention rules. Inspect unrelated usage; never delete active/previous releases, run broad recursive cleanup or lower the reserve blindly. See [storage policy](storage-policy.md).                                                                  |
| Missing/invalid `release.json`                            | Check that build ends with `scripts/release.ts`, app/base/release IDs match, and inventory hashes/PWA files validate. Rebuild in CI from reviewed source. Do not edit a published manifest, bypass validation or execute a build on the Droplet.                                                                                                                                                                               |
| Branch freshness rejection                                | The branch advanced after this run's artifact was built. Do not retry the old SHA as a bypass. Run/dispatch current production HEAD; if intentionally reverting, create an owner-reviewed source revert or use a specific retained release for recovery.                                                                                                                                                                       |
| Public health check fails                                 | Inspect the activation result and status first: activation may have succeeded even if HTTPS failed. Verify exact public `release.json`, origin, DNS/TLS, permissions, cache and Nginx routes. Conditional rollback may restore the prior release, skip after an intervening change, or have no prior release. Use step 20; never assume a failed job means no activation occurred.                                             |
| Nginx configuration trouble                               | Owner uses `sudo nginx -t` and reviews the relevant server/include and error logs in the existing admin session. Check regex precedence (`^~ /apps/` or earlier regexes), root/symlink traversal and the required header include. Do not reinstall/reload blindly, replace unrelated locations or remove security headers. Configuration maintenance is a separate owner action; this runbook does not automatically apply it. |
| `/apps/slug` fails without slash                          | A published app should return 308 to the same-origin `/apps/slug/`. Unknown/invalid apps return 404. Check the generic redirect is before the app regex and the intended HTTPS server includes the reviewed snippet. It is already installed on the established host; do not create per-app redirects. A 200 caused by a client silently following redirects is not proof of the first status.                                 |
| App shell loads but assets 404                            | Inspect browser Network and built HTML/manifest URLs: prefix must be `/apps/SLUG/`, not `/` or another slug. Validate `config/app.ts` and Vite/PWA integration, then rebuild. Missing assets must remain 404; never turn them into SPA HTML to hide a bad base path.                                                                                                                                                           |
| Stale service worker / old UI after release               | Compare network `release.json` with Actions; save unsaved work, return online and use the app's controlled update flow, then reopen. Inspect worker scope/cache in DevTools. Before any targeted worker/cache removal, preserve records/backups; do not choose browser-wide Clear site data or delete IndexedDB as a first fix. Installed/offline clients can remain on old code until updated.                                |
| IndexedDB records absent on another device/profile/origin | Expected separation, not a deployment-transfer failure. No cross-device sync exists. Return to the original browser/profile/origin and use the app's supported export/import if available. Static release rollback or redeployment cannot retrieve browser-only records.                                                                                                                                                       |

For the space example, after reviewing current activity the owner can use existing
verified options, without changing the server policy:

```powershell
ssh @sshOptions "personal-deploy@$sshHost" 'deploy-static cleanup'
```

Do not weaken host checking, the gateway, release validation, branch freshness,
storage reserve or CI gates to make a failing run green.

## 22. Revoke the temporary GitHub REST token

After configuration, reviewed enablement and at least one successful authenticated
deployment, confirm the token is no longer needed by this onboarding session or
another client. Open **Avatar > Settings > Developer settings > Personal access
tokens > Fine-grained tokens**, select this temporary token, and **Delete/Revoke**.
Clear clipboard/history as described above and close the temporary PowerShell
session. Do not remove the deployment secret or server public-key authorization.
Future deployments use the Actions token and SSH environment secret; they do not
need this onboarding PAT. A later configuration change gets a new temporary token.

## 23. Review credential cleanup, then remove only temporary copies

Cleanup is manual and separate from deployment. Before deleting any temporary
private-key copy, the owner must check all of the following:

- GitHub production has the correct `DEPLOY_SSH_KEY`; it was not confused with
  the server host key or an API token.
- At least one authenticated Actions deployment using that secret succeeded,
  and the exact public release was verified.
- No other deployment/backup/recovery client requires the original file, and
  any intentionally retained recovery key is protected under the owner's policy.
- The temporary API token is no longer needed and has been revoked.
- The absolute file path is known, it is a temporary deployment **private-key
  copy**, and its deletion will not remove the only required recovery copy.

In the **existing administrative session on the Droplet**, the owner may remove
one explicitly identified temporary file. These commands do not read its content
and are not executed by onboarding:

```bash
temporary_key='/ABSOLUTE/KNOWN/TEMP/DEPLOYMENT_PRIVATE_KEY_COPY'
resolved_key=$(realpath -e -- "$temporary_key") || exit 1
[[ "$resolved_key" = "$temporary_key" ]] || { printf '%s\n' 'Use the exact canonical path; no parent symlinks or dot segments.'; exit 1; }
case "$temporary_key" in
  /etc/ssh/*|*/authorized_keys|*/authorized_keys2|*/known_hosts|*/.ssh/config|/srv/personal-apps/*|/usr/local/*)
    printf '%s\n' 'Protected path: stop.'; exit 1 ;;
esac
[[ "$temporary_key" = /* && -f "$temporary_key" && ! -L "$temporary_key" ]] || { printf '%s\n' 'Expected one known regular file, not a symlink.'; exit 1; }
read -r -p 'Type the exact full temporary-file path to confirm deletion: ' confirmed_path
[[ "$confirmed_path" = "$temporary_key" ]] || { printf '%s\n' 'Cancelled.'; exit 1; }
rm -- "$temporary_key"
test ! -e "$temporary_key" && printf '%s\n' 'Temporary file removed.'
```

Do not delete `authorized_keys` entries, server host keys, accounts, releases or
infrastructure. Do not run recursive deletion, wildcard cleanup or a broad
`shred` command. File deletion does not guarantee erasure from snapshots,
backups, SSDs or clipboard history. Suspected exposure requires separately
reviewed credential rotation; deleting a temporary copy alone is not revocation.

For an explicitly identified unneeded **local temporary copy**, outside all
repositories, owner-only deletion is similarly literal and non-recursive:

```powershell
$temporaryLocalKeyCopy = Read-Host 'Exact absolute path of the unneeded LOCAL temporary key copy'
if (-not [IO.Path]::IsPathRooted($temporaryLocalKeyCopy) -or -not (Test-Path -LiteralPath $temporaryLocalKeyCopy -PathType Leaf)) { throw 'Expected one absolute file path.' }
if ((Get-Item -LiteralPath $temporaryLocalKeyCopy).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Do not delete through a link.' }
if ((Read-Host 'Type that exact path again to confirm deletion') -cne $temporaryLocalKeyCopy) { throw 'Cancelled.' }
Remove-Item -LiteralPath $temporaryLocalKeyCopy
```

Never point that command at the retained owner recovery key, a directory,
authorized_keys, a server host key or any unrelated credential. No private-key
copy is needed on the Droplet for GitHub Actions to connect inbound.

## 24. Maintain future deployments

Normal owner-reviewed pushes/merges to the production branch automatically run
CI and deploy when the exact flag is `true`. Feature branches/PRs run CI only.
Keep dependencies pinned and update source/lockfile together, preserve backward
data compatibility through rollback windows, monitor storage and retained
releases, and verify the public release after changes. API onboarding and Nginx
edits are not per-release tasks. Changing a slug, database identity, origin, SSH
endpoint or branch is a separate deliberate migration/configuration review.

For maintenance pauses, set repository `ENABLE_DEPLOYMENT=false` and let admitted
jobs finish; resume through step 14 after review. Never assume the flag cancels
running jobs. Keep temporary credential cleanup separate from public-key
authorization and production availability.

Technical references: [GitHub onboarding](github-onboarding.md),
[deployment/release protocol](deployment.md), [Nginx reference](../infra/nginx/personal-apps.conf),
[security headers](security-headers.md), [storage policy](storage-policy.md),
[troubleshooting/rollback](troubleshooting.md), [backup/restore](backup-restore.md),
[architecture](architecture.md), and [V1 verification](v1-finalization.md).

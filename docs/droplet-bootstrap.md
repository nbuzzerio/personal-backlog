# One-time Droplet bootstrap

For applications on the already provisioned host, start with the
**[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)** and do not rerun
bootstrap. This reference is only for a separately reviewed new-host installation.

These commands are **instructions for the owner**. This template does not contact
or alter a Droplet. Target: an existing Ubuntu/Debian host with working HTTPS
Nginx and OpenSSH, Python 3.8+, rsync 3.2.x+, and standard GNU utilities. No Node,
pnpm, app process manager, database server, or container runtime is needed there.
Keep your current SSH session open until the restricted key has been tested.

## Review before applying

1. Snapshot the Droplet and save `sudo nginx -T`, `sudo sshd -T`, the relevant
   server-block file, and a copy of `/etc/nginx` outside its configuration directory.
   Inspect current server locations: a higher-priority `^~ /apps/` or earlier
   regex must not shadow the new route. Select an existing HTTPS hostname whose
   `/apps/` prefix is unused. Existing content and upstreams remain intact.
2. Verify `python3 --version` (3.8+), `rsync --version`, `nginx -v` (the known
   host uses 1.18), and OpenSSH. Install only missing prerequisites through
   separately reviewed owner maintenance. Do not blindly upgrade or reinstall
   existing Nginx, and do not install Node/pnpm or quota utilities. Review **all** `infra/` source, including the allowed forced commands,
   Nginx snippet, validation limits, and tests. Copy `infra/` to a temporary owner
   directory on the Droplet using your existing admin connection.
3. From that copy, run `sudo bash infra/bootstrap.sh --check`. This makes no
   changes; it checks prerequisites/configuration and refuses preexisting account
   or destination paths. Also run `bash -n infra/bootstrap.sh`. It deliberately
   does not merge or rerun over an earlier installation.
4. Run `sudo bash infra/bootstrap.sh --apply` only after review. It creates:

   ```text
   /srv/personal-apps/apps/                 # active per-app symlinks
   /srv/personal-apps/releases/SLUG/ID/      # retained published artifacts
   /srv/personal-apps/incoming/SLUG/ID/      # restricted upload staging
   /usr/local/lib/personal-apps/            # root-owned helpers
   /usr/local/bin/deploy-static            # reusable helper symlink
   /etc/nginx/snippets/personal-apps.conf   # new snippet only
   /home/personal-deploy/.ssh/authorized_keys
   ```

The account has a locked password, no sudo, a root-owned home/key file, and a
shell solely so sshd can launch the forced gateway. The incoming directory is
0700; published files are 0644 and directories 0755 so Nginx can read them.
No existing Nginx file changes and no service reloads occur during the script.
Review the default 3 GiB [free-space reserve](storage-policy.md). No quota packages
or filesystem changes are needed. GitHub deployment stays off until explicitly opted in.
Partial bootstrap failures require inspection of the paths created before
retrying; the script refuses to clobber them.

## Restrict the deployment key

Generate a dedicated Ed25519 key on a trusted owner machine:

```sh
ssh-keygen -t ed25519 -f personal-apps-deploy -C personal-apps-actions
```

Use a dedicated CI key with no interactive passphrase. Protect the private key in
GitHub's **production environment secret**, never in the repository. As root,
append exactly one line to the root-owned authorized_keys (substitute the actual
public-key contents, with no line wrapping):

```text
restrict,command="/usr/local/lib/personal-apps/ssh_gateway.py" ssh-ed25519 AAAA... personal-apps-actions
```

`restrict` disables PTY, port/agent/X11 forwarding and user rc execution. The
gateway never evaluates command text in a shell. It accepts only a validated
rsync receiver target under `incoming/SLUG/RELEASE/` and `deploy-static`
`activate`, `rollback`, or `status`. It rejects downloads, interactive shells,
arbitrary commands, path traversal, symlink uploads, and option injection. Keep
this exact key restriction on every key added to this account. Check effective
sshd settings for the account (including any `Match` blocks); do not enable
password or other authentication for it. If your SSH policy rejects locked users,
adjust that policy deliberately while preserving public-key-only access.

Verify using the dedicated key, host key checking enabled:

```sh
ssh -i personal-apps-deploy personal-deploy@HOST 'deploy-static status workout'
# Returns active: null, releases: [] before the first deployment.
ssh -i personal-apps-deploy personal-deploy@HOST id
# Must fail: only deployment commands are accepted.
ssh -i personal-apps-deploy personal-deploy@HOST
# Must fail: no interactive shell.
```

The gateway deliberately pins the standard rsync `-rt --delete` receiver argv.
An incompatible rsync version fails closed. CI tests the real client protocol;
if the owner upgrades rsync, validate both endpoints and update the allowlist
only after reviewing the new arguments. Never replace it with a general shell.

## Activate the generic Nginx route once

First create the required [host security-header include](security-headers.md).
Then create a dated backup of the **specific existing server-block file**. Manually
add this one line **inside its existing HTTPS `server {}` block**, before other
regex locations that could match `/apps/`:

```nginx
include /etc/nginx/snippets/personal-apps.conf;
```

Do not replace the server, TLS configuration, or unrelated locations. The generic
route serves symlinks under `/srv/personal-apps/apps/`, supports extensionless SPA
deep links, and returns 404 for unknown apps, invalid slugs, dotfiles, and missing
static assets. A published app's slashless root redirects with 308:
`/apps/workout` becomes `/apps/workout/`; unknown/invalid apps remain 404. See the
[Nginx reference](nginx.md). Paths whose final component has an extension are reserved for
static files, so do not design SPA routes such as `/reports/2026.11`.

Run `sudo nginx -t` before `sudo systemctl reload nginx`. Smoke-test existing
sites, `/apps/`, `/apps/unknown/settings`, invalid slugs, and, after deployment,
`/apps/workout/`, `/apps/workout/settings`, assets, and `sw.js`. Unknown apps must
be 404, not the existing site's SPA shell. The snippet sets its own cache and
nosniff headers; both app locations explicitly include the owner-created security
header file so parent policy is not silently lost.
Do not enable `disable_symlinks on` for this route: activation uses symlinks.

## Bootstrap rollback

1. Remove only the include line you added (or restore the exact server-block
   backup). Run `sudo nginx -t`, then reload. Confirm existing sites still work.
2. Revoke the dedicated key by removing its authorized_keys line and deleting
   the GitHub secret. Do not revoke your administrative key/session.
3. Archive `/srv/personal-apps` if releases should be preserved. Only after
   verifying the archive and the absolute paths, remove the new snippet, the
   `/usr/local/bin/deploy-static` symlink, and `/usr/local/lib/personal-apps`.
4. Remove the dedicated account and, if intentionally desired, its home and the
   `/srv/personal-apps` tree using your OS tools. Never remove existing web roots,
   shared users, or files that predated this bootstrap.

Removing server files does not clear browser caches or IndexedDB. Export local
data before changing origin or app identity. Existing installed PWAs may still
open their cached version until the owner clears that app's service worker/cache.

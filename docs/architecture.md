# Architecture and verification

```text
config/app.ts ─── Vite base + router basename + PWA scope + release metadata
       └──────── Actions reads validated slug/base

React ── typed repository ── Dexie/IndexedDB
                         └─ versioned JSON export/merge

GitHub-hosted checks → build dist/ → artifact → SSH/rsync incoming/
                                           → Python validation + snapshot
                                           → releases/slug/id/
                                           → atomic apps/slug symlink
Existing HTTPS Nginx → one generic /apps/slug/ route → static files / SPA
```

The example UI has no server dependency and uses system fonts and bundled assets.
No remote font/image requests or data sync requests are needed. Workbox precaches
only this build's files, uses an app-specific cache prefix, scopes navigation to
the app path, and has no runtime caching or background sync. Updates wait for user
acceptance; old caches are cleaned for this app after update. HTTP revalidation
headers prevent a browser's ordinary HTTP cache from pinning old entry files.

Known limits: static assets referenced by an already-open old tab may disappear
from the active URL after activation, even though the old release remains on
disk. The PWA precache covers bundled assets, but future lazy assets need an
explicit compatibility/cache strategy. The template does not promise that every
open tab updates immediately or that a rolled-back UI can open a newer DB schema.
Offline installation is not guaranteed on all browsers/storage conditions.

## Verification map

| Requirement                                                                                | Check                                               |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| UUID CRUD, reopening IDB, timestamps/revisions, durable deletes                            | `pnpm test`                                         |
| v1→v2 actual Dexie migration, transactional concurrent edits                               | `pnpm test`                                         |
| Export/import round trip, stale/equal revision safety, malformed/oversized backups         | `pnpm test`                                         |
| Config slug and base path rejection                                                        | `pnpm test`                                         |
| Release hashes/identity/scope, artifact and forced-command path validation                 | `pnpm test:infra`                                   |
| Atomic activation, previous release retention, rollback, failed release isolation          | Linux `pnpm test:infra`                             |
| Actual rsync client passes forced gateway, symlink escapes fail                            | Linux `pnpm test:infra`                             |
| Real production PWA, persistence/reload, download/import, app scope, offline create/reload | `pnpm build && pnpm test:e2e`                       |
| Existing site preserved, deep links, assets, invalid/unknown apps, missing assets          | `python3 infra/tests/nginx_integration.py` (Docker) |
| Build correctness                                                                          | `pnpm lint`, `pnpm typecheck`, `pnpm build`         |

CI runs the full matrix before making a deployable artifact. The Docker test uses
the actual Nginx snippet and built distribution, not a simulated fallback server.
The browser test uses Vite preview for production service-worker behavior; the
separate real Nginx test verifies deployment routing. No tests access a live
Droplet or create/modify a GitHub repository.

The actual host's Nginx location precedence, permissions, SSH policy, key/secrets,
DNS/TLS, outbound GitHub-to-Droplet networking, host rsync compatibility, and
Actions environment policies require owner verification during first deployment.
The local tests cannot certify those external integration points.

## Deployment admission

The template is CI-only until a case-sensitive repository opt-in admits the deploy
job. Only `ENABLE_DEPLOYMENT=true`, the configured production branch, and a push
or manual-dispatch event qualify. The serialized job still checks the current
remote branch HEAD immediately before activation. Production secrets stay in the
protected deploy job.

Host admission uses `statvfs` and a default 3 GiB free-space reserve plus upload/
staging headroom, not filesystem quotas. The same global lock coordinates uploads,
activation and cleanup; five-release retention protects active and previous
versions. This is conservative availability protection for trusted repositories,
not strict upload storage bounding. See [storage policy](storage-policy.md).
The explicit security-header include uses syntax compatible with Nginx 1.18;
no per-app Nginx edits are needed after the one-time reviewed bootstrap.

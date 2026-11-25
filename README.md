# Backlog

Backlog is a local-first React, Vite and TypeScript PWA. Home, Sample journal and Data & backups use the template theme and navigation. The journal is the template’s runnable example for persistence, deletion and backup checks. Task management and development backlog features are reserved for Sotré Studio pathways.

`config/app.ts` defines the application ID `backlog`, IndexedDB database `personal-backlog` and base path `/apps/backlog/`. Backups carry the `backlog` application ID. The installed app and service worker are scoped to `/apps/backlog/`, with `backlog` as the Workbox cache prefix. Sync is disabled.

## Native Windows development

Use Node 24.18.0, pnpm 11.9.0 and Python 3 for infrastructure checks. Run these commands from the repository root in PowerShell.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd dev
```

Open `http://127.0.0.1:5173/apps/backlog/`. To exercise installation or offline behavior, build the service worker and start the production preview.

```powershell
pnpm.cmd build
pnpm.cmd preview
```

Open `http://127.0.0.1:4173/apps/backlog/`. **Data & backups** exports and restores the local database. [Backup format and restore rules](docs/backup-restore.md)

## Sotré Studio registration

After the initial commit, register `C:\Users\nickb\Code\Repositories\personal-backlog` as **Backlog** in **Projects** with destination branch `main`. In **Projects → Verification**, enable the following checks and mark each mandatory. Use the repository root as the working directory. Build before running Playwright so each managed worktree tests its own production bundle.

| Check                  | Executable | Arguments               | Timeout |
| ---------------------- | ---------- | ----------------------- | ------- |
| Lint                   | `pnpm`     | `["run", "lint"]`       | 120 s   |
| TypeScript             | `pnpm`     | `["run", "typecheck"]`  | 120 s   |
| Unit tests             | `pnpm`     | `["run", "test"]`       | 180 s   |
| Infrastructure tests   | `pnpm`     | `["run", "test:infra"]` | 180 s   |
| Production PWA build   | `pnpm`     | `["run", "build"]`      | 180 s   |
| Chromium browser tests | `pnpm`     | `["run", "test:e2e"]`   | 300 s   |

Run the same suite locally with the commands below. The Playwright install prepares Chromium for the current Windows user. The browser tests start a dedicated preview on an available loopback port.

```powershell
pnpm.cmd check
pnpm.cmd exec playwright install chromium
pnpm.cmd test:e2e
```

The template CI also exercises Linux-specific infrastructure behavior and routing with a temporary Nginx server. The original template guides and historical verification reports are in `docs/`. The starting snapshot was `personal-app-template` commit `0ef03a8d261eaa8bf35f67028b34767db43d5c51`.

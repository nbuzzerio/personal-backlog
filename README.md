# Backlog

Backlog is a local-first React, Vite and TypeScript PWA. On **Home**, select **Add Project**. Enter a **Task title** and select **Add task**, or open **Details** to set a description, type, priority or status. Use **Edit** to update a task or move it to another project. Check a task to complete it and turn off **Hide Done** to see completed tasks.

**Search** matches project names, task titles and descriptions. Narrow the results with **Status**, **Priority** and **Type**, and use **Sort by** to order tasks within each project. On narrow screens, open **Filter & sort** to find these controls. Select a project name to collapse or expand it. **Project settings** lets you rename or archive a project, and **Archived projects** opens the archive, where you can restore projects and access their tasks. Project expansion, sorting and **Hide Done** are saved on this device. **Sample journal** opens existing workout entries, and **Data & backups** exports and restores local records.

`config/app.ts` defines the application ID `backlog`, IndexedDB database `personal-backlog` and base path `/apps/backlog/`. Backups carry the `backlog` application ID. The installed app and service worker are scoped to `/apps/backlog/`, with `backlog` as the Workbox cache prefix.

Backlog starts as device-only. Where household sync is enabled, open **Household sync**, sign in with the household password, choose a sync space and select **Connect & sync**. The panel shows pending changes and the last successful sync. Backlog syncs on startup, after edits, when you return and after reconnecting. You can keep working offline. [PSS engine and client contract](docs/sync-contract.md)

Hosted Backlog builds keep household sync disabled. The separate Personal Sync Service rollout must be healthy and compatible before Backlog enables sync. [Deployment readiness and PC-to-phone QA](docs/sync-qualification.md)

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

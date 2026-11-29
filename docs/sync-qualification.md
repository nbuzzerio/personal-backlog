# Backlog sync qualification and release gate

The qualification runs the real Personal Sync Service from commit
`22e507442c744a1f0df7de519049482118bf8cc2` on an isolated loopback port. Each
case creates a temporary SQLite database with a synthetic owner and the shared
**Backlog QA Household** space. Migration 003 registers `backlog`. The suite
checks an authenticated exchange against that catalog before connecting either
device, then uses the service's household authentication and exchange routes.

The PC and emulated Pixel 7 have distinct browser contexts, cookies and
IndexedDB stores. The suite covers these paths.

- Upgrade from the Backlog build at `cbf67cf` with the actual PWA update prompt.
  Keep the old records through the IndexedDB upgrade, then merge with the phone's
  separate local data at first sync. Verify the recovery copies and desktop and
  mobile layouts.
- Create and edit records across devices, rename, archive and restore a project,
  and delete a task. Check both the logical tombstone and the native PSS delete.
- Save while offline, reload, and reconnect. Check that a stale concurrent
  edit lands in review with both copies preserved and that the separate offline
  addition still uploads. The candidate surfaces the review status in
  **Household sync**. Conflict resolution remains available through the engine.
- Drop a write before it reaches PSS and drop a second response after the
  same operation commits. Confirm all retries use the same operation and PSS
  records one revision. Expire the phone's session in SQLite and verify that
  reauthentication sends the pending edit.

## Run the qualification

Use Node 24.18.0 and pnpm 11.9.0. In a disposable Studio scratch directory,
build the pinned PSS commit in `pss/` with its lockfile and working SQLite
native binding. Build Backlog commit `cbf67cf` in `previous/`. From the candidate
worktree, run `pnpm.cmd build`, then use the Studio Playwright adapter with
`test:sync:browser`, a fresh run name, `tests/sync-browser/cross-device.spec.ts`,
and `--backend` followed by the absolute path to the scratch
`pss/dist/src` directory. The fixture uses `previous/dist` for the old
release and chooses a free loopback port unless `--port` is supplied.

## Backend-first deployment

The owner confirmed migration 003, Backlog registration, authenticated
readiness and the production exchange smoke test. The frontend candidate sets
`sync.enabled: true`. Each device still requires an explicit space connection
before its first exchange.

1. For backend-first qualification, keep hosted sync disabled until the
   production backend has passed the checks below.
2. Have the backend owner review and deploy a compatible PSS release with
   Backlog enrolled. Confirm it accepts protocol 1 for the `backlog` app ID
   and the `project`, `task` and `workout` record kinds described in the
   [sync contract](sync-contract.md). Test the approved backend release and
   enrollment together before rollout.
3. On the deployed backend, verify liveness at `/healthz`, authenticated
   readiness at `/api/v1/readyz` and a successful authenticated Backlog
   exchange over the canonical HTTPS origin in a separately approved test
   space. Confirm household sign-in and cross-device writes and reads there
   before approving the hosted Backlog flag change.
4. After backend acceptance, approve a separate client release that updates
   both the config schema and `sync.enabled` through the existing workflow.
   If compatibility or health regresses, keep hosted sync disabled or roll
   back to the sync-disabled frontend release. Local IndexedDB data remains
   available.

## Human QA

Use two independent browsers on **Home** in the same synthetic QA environment.
Have **Website refresh** visible on both with **Backlog QA Household (shared)**
connected and **Synced** showing.

1. On PC, enter `QA phone handoff` in **Task title** under **Website refresh**
   and select **Add task**. Wait for **Synced**.
2. On phone, select **Sync** and find **QA phone handoff** under **Website refresh**.
3. On phone, select **Edit** beside **QA phone handoff**, change **Task title**
   to `QA phone handoff reviewed`, and select **Save task**. Wait for **Synced**.
4. On PC, select **Sync**. Check that the edited title replaces the original
   in **Website refresh**.

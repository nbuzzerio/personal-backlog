# Backlog synchronization

Backlog's engine uses Personal Sync Service protocol 1. The supplied PSS
checkout was inspected at commit `3c8cb7f514b94218ce981deafe0362e3c4c6dedb`.
That commit implements the generic exchange and seeds Workout, Family Calendar,
and Recipes. It has no Backlog-specific contract or registration. A service
using that seed returns `APP_NOT_FOUND` for Backlog until it enrolls the app ID
`backlog`. The following record mapping is the client contract for that enrollment.

## Records and storage

Each record uses its existing UUID and kind (`project`, `task`, or `workout`).
Puts carry the complete Backlog JSON record as schema version 1. A task's
`projectId` is its existing project UUID. Feature requests and bugs are task
types. Project archives and restores are puts. New records have no People
associations, and edits carry forward associations from the preceding server
version.

Task and journal deletions first put the complete local tombstone as a
version-checked record. Backlog hides this record immediately. The engine then
sends a native PSS delete against the acknowledged version. The first operation
preserves the final values, timestamps and relationships in PSS's change
history. A receiving client can reconstruct the full local tombstone after PSS
sets the current value to null. If a native delete from another client lacks a
logical tombstone, Backlog derives one from the preceding payload. A native
project deletion is represented locally as an archive to keep task
relationships intact.

IndexedDB version 5 adds the sync stores to `personal-backlog`. Existing
tables and keys stay in place. Local changes and backup imports write pending
state in the same transaction as the domain record. The engine durably records
the exact operation before dispatch, retries with the original operation UUID
and body, and uses PSS server versions independently of domain revisions.
Page application, acknowledgements and cursor movement share one IndexedDB
transaction. Tasks wait to upload until the target project is available on the
server. Shared tasks whose parent has yet to arrive are held locally until it
can be installed.

## Household connection

From **Home**, open **Household sync**. Use the same household password as
Workout Companion, Family Calendar and Countertop. Backlog restores a valid
Personal Sync Service session from the same-origin HttpOnly cookie. The CSRF
token stays in memory, and the password field clears on submission.

Choose an active **Sync space** and select **Connect & sync** to allow the
exchange of Backlog records. Sign-in alone leaves an unconnected device local.
The connection is pinned to the original household owner and space. **Sign out**
ends the browser’s shared PSS session while preserving the binding and local
data. Sign in again with the same household to resume.

The panel shows connection state, pending changes and the last completed
exchange. **Sync** runs an exchange on demand. Backlog also syncs at startup,
after committed edits and restores, when the app returns to the foreground,
and when the network returns. Temporary failures retry with backoff. An
expired session pauses exchanges until authentication is restored.

The client uses the same-origin `/api/v1/`. Hosted builds start the sync
client only when `sync.enabled` is true. Loopback builds expose **Household
sync** for local testing. The standard browser suite mocks PSS. The focused
qualification suite uses the real service with a disposable SQLite database.
[Deployment readiness and qualification](sync-qualification.md)

## Engine and recovery

The web app stays local until a space is connected. The client creates a `SyncEngine` with
`AppDatabase`, call `connect({ principalId, spaceId })` with the selected PSS
scope, then call `run(createPssTransport(session), signal)` to exchange changes.
The transport uses the same-origin PSS endpoint, the existing session cookie,
and an in-memory CSRF token. The scope is pinned to the first owner and space.
Web Locks serialize passes and resolution across browser tabs. A run is
bounded. If it returns `needsAnotherPass`, the caller can continue from the
durable cursor. If a run fails, the caller can retry the pass with the original
pending operations still in place.

First connection stages a complete read-only server snapshot. Before merging,
the same transaction saves a recoverable copy of the original local data and
the staged shared records. Equal records attach to their server versions.
Local-only records are queued and remote-only records are installed. Divergent
copies remain available for review, with the local copy still visible.

A cursor reset starts a new read-only staging pass. Pending and uncertain
operations stay on the device and are held for review if the server history
has changed. `status()` provides the binding, pending count, deferred tasks,
and both sides of each conflict. `resolveConflict(key, token, choice)`
requires a current comparison token and an explicit local or server choice.
Keeping a local edit uses a new operation UUID and the reviewed server
version. If that choice restores an active record deleted on the server, the
new put carries PSS's explicit resurrection flag. Choosing the server copy
when it is absent uses a local tombstone or project archive, so dependent
records keep their existing project UUID.

`recoveryCopies()` returns the preserved sync evidence and `backupParts`.
Each part is a compatible Backlog JSON document that can be imported through
**Data & backups**. Exported domain backup files still use schema 4 and carry
only domain records.

# Future Express/SQLite sync integration contract

There is **no sync implementation** in this template. `sync.enabled` is a literal
false validated at startup/build, and `src/data/sync.ts` defines a type boundary
only. No polling, background sync, fetch, API request, or credentials are created.
PWA requests fetch static app files only.

A future separately deployed Express service may use SQLite. Keep its lifecycle,
authentication, database backups, routing, and process management outside this
static deployment mechanism. An optional API reverse proxy would be a separate
infrastructure change; do not send API paths into the SPA fallback.

## Required client changes before enabling sync

Add new IndexedDB versions for a stable device UUID, an outbox of immutable UUID
operation IDs, server versions per record, and an opaque server cursor. Each
repository edit and outbox insertion must commit in the **same local
transaction**. Tombstones enter the outbox just like edits. Existing revisions
are per-record local counters; they are not global cursors or authoritative
cross-device conflict resolution. Backups must remain independent of credentials
and transport state. Add an explicit UI for sync consent, state, and conflicts.

`SyncAdapter.exchange` takes app/device identity, cursor, and changes containing
`operationId`, `baseServerVersion`, and the full record. Its response includes
accepted operation IDs, server-versioned changes, conflicts, and the next cursor.
The client must validate responses before applying changes, apply accepted changes
and cursor atomically, and retain unacknowledged outbox entries for retry. Retry
bounded batches with exponential backoff/jitter; support offline operation and
abort on logout. Do not log payloads or auth tokens.

## Suggested HTTP boundary

`POST /api/v1/apps/:appId/exchange` over HTTPS, authenticated separately from the
public frontend. Body and response follow `SyncAdapter` in `src/data/sync.ts`.
Reject unauthenticated/unauthorized app access, invalid IDs/versions/records,
unknown schema versions, oversized bodies, and excessive batch sizes. Use strict
origin allowlists and CSRF protection for cookie-based authentication; never put
private API secrets in Vite variables or local backups. Send no auth information
to a different endpoint on redirect. Implement rate limits and request timeouts.

SQLite should maintain records keyed by `(owner_id, app_id, record_id)`, a
monotonic server change log/cursor, record server versions, and an operation-ID
deduplication table scoped to owner/app/device. Validate authorization on every
query. Use transactions, foreign keys, WAL as appropriate, bounded pagination,
and tested server database backup/restore procedures.

For each operation, compare `baseServerVersion` with the current version in one
transaction. Matching versions apply and advance the server version/change log.
Already accepted operation IDs return the same acknowledgement without another
write. Mismatches return a structured conflict containing the current server
record/version. Never resolve conflicts silently by wall-clock timestamps.
Concurrent edits, offline deletes, clock drift, cursor expiry, and retries must
all have integration tests. Cursor pagination must not skip concurrent changes.

Durable tombstones replicate as records. Do not prune them until every supported
client is guaranteed to have observed them, or provide a full-resnapshot protocol
for expired cursors. An expired cursor should return a documented reset-required
response (for example HTTP 410); reconcile a snapshot and pending local outbox
without discarding unsent edits. Explicit user resolution is required before
resurrecting deleted identities. The backup merge algorithm is not a substitute
for this protocol.

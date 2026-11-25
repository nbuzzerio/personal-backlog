# Backup and restore

Open **Data & backups** and select **Download JSON backup**. Keep the downloaded
file (or every numbered part) outside the browser/device, preferably in encrypted storage. Backups are
plain JSON and include deleted record payloads and IDs. They contain personal
data and must be protected accordingly. Export before changing origin, database
name, browsers, or schema, and on a regular schedule appropriate to your data.

To restore, open the same app on the destination profile/device, choose the JSON
file under **Restore a backup**, and read the result. This merges; it never clears
the database. To start with an entirely empty database, export first and use your
browser's site-data controls carefully: clearing an origin can affect every app
on that origin. There is no destructive reset button in the template.

The backup envelope is:

```json
{
  "formatVersion": 1,
  "appId": "backlog",
  "schemaVersion": 2,
  "exportedAt": "2026-11-13T12:00:00.000Z",
  "records": []
}
```

Records contain a UUID `id`, `title`, `minutes`, `createdAt`, `updatedAt`, nullable
`deletedAt`, and positive integer `revision`. Validation rejects unknown fields,
wrong application/format/schema, malformed timestamps/UUIDs, invalid ranges,
duplicate IDs, documents over 10 MiB, and more than 20,000 records. A tombstone's
`deletedAt` must equal its `updatedAt`. Rejection writes nothing.

The entire validated merge runs in one IDB transaction:

- Unknown UUID: insert, including tombstones.
- Identical record: skip (repeat restore is idempotent).
- Any differing existing record: retain local and report a conflict, regardless
  of revision or timestamp. This includes incoming deletions and local tombstones.
  The template has no ancestry proof or automatic overwrite authorization.

Missing records in a backup are not deletions. Tombstones are never purged
automatically. A backup cannot intentionally undelete an entry; create a new
entry with a new UUID. This merge preserves existing local content and is
not multi-device synchronization. For a conflict, preserve both original backup
files and export local state, compare records by ID, then re-enter the desired
content through the app/repository as a new local edit. The template reports IDs
and does not include an automatic conflict resolver.

Schema version 1 to 2 migration fills local revision and deletion fields. Backup
format 1 intentionally accepts only schema 2; future format upgrades must add
explicit, validated conversion functions and tests before importing old backups.
Do not silently coerce unknown future formats. Metadata is used for merge
decisions, not cryptographic authenticity; import only trusted backups.

## Large backups

Exports use a single consistent IndexedDB snapshot and split it into independently
restorable format-1 JSON documents: at most 20,000 records and 10 MiB of UTF-8
JSON each. The limits apply to each document, not the whole database. No record
or tombstone is dropped. Multi-part exports show one explicit download button
per part to avoid browser automatic-download restrictions. Download every part
from the same export and keep the numbered filenames together. Restore each part
individually on the destination; repeat imports are safe. Missing parts mean
missing records on a fresh device, so check that all numbered parts are present.
`exportBackupChunks` is the full export API; `exportBackup` remains a convenience
for callers explicitly requiring one document and rejects multi-part datasets.

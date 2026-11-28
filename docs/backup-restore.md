# Backup and restore

Open **Data & backups** and select **Download JSON backup**. Keep the downloaded
file (or every numbered part) outside the browser/device, preferably in encrypted
storage. Backups are plain JSON and include active and archived projects, their
tasks at every status, journal entries, and deletion markers for tasks and
journal entries. Dashboard display preferences are stored in the browser.
Backups contain personal data and must be protected accordingly.
Export before changing origin, database name,
browsers, or schema, and on a regular schedule appropriate to your data.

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
  "schemaVersion": 4,
  "exportedAt": "2026-11-13T12:00:00.000Z",
  "records": [],
  "projects": [],
  "tasks": []
}
```

Journal records contain a UUID `id`, `title`, `minutes`, `createdAt`, `updatedAt`,
nullable `deletedAt`, and positive integer `revision`. A journal tombstone's
`deletedAt` must equal its `updatedAt`. Projects contain a UUID `id`, `name`,
`createdAt`, `updatedAt`, nullable `archivedAt`, and positive integer `revision`.
An archive timestamp must fall between creation and last update.

Tasks contain UUIDs `id` and `projectId`, `title`, `description` (which can be
empty), `type` (Feature or Bug), `priority` (Low, Medium or High), `status`
(To Do, In Progress or Done), `createdAt`, `updatedAt`, nullable `deletedAt`,
and positive integer `revision`. For a deleted task, `deletedAt` equals
`updatedAt`. The backup document must include the project each task references.

Validation rejects unknown fields, unsupported application/format/schema,
malformed timestamps or UUIDs, invalid ranges, duplicate IDs within each record
type, documents over 10 MiB, and more than 20,000 combined records. Rejection
writes nothing.

The entire validated merge runs in one IDB transaction:

- Unknown UUID within that record type: insert, including tombstones and archives.
- Identical record: skip (repeat restore is idempotent).
- Any differing existing record: retain local and report a conflict, regardless
  of revision or timestamp. This includes differences in deletion or archive state
  and in a task's project assignment.

Missing records in a backup have no effect on local records. Tombstones are
retained. Use **Restore** under **Archived projects** to reactivate a local project.
For a conflict, preserve both original backup files and export local state.
Compare records by ID, then re-enter the desired content through the app as a
local edit.

The local database upgrade from schema 1 to 2 fills revision and deletion fields.
Schema 3 adds a project store, schema 4 adds a task store, and schema 5 adds
sync metadata and recovery stores. Format 1 accepts
schema 2 backups containing journal records, schema 3 backups containing journal
records and projects, and schema 4 backups containing all three record types.
Import only trusted backups.

## Large backups

Exports use a single consistent IndexedDB snapshot and split it into independently
restorable format-1 JSON documents with at most 20,000 combined records and
10 MiB of UTF-8 JSON each. Each part includes the project records needed by its
tasks, so a project may appear in more than one part. Multi-part exports show one explicit download button
per part to avoid browser automatic-download restrictions. Download every part
from the same export and keep the numbered filenames together. Restore each part
individually on the destination; repeat imports are safe. Missing parts mean
missing records on a fresh device, so check that all numbered parts are present.
`exportBackupChunks` is the full export API; `exportBackup` remains a convenience
for callers explicitly requiring one document and rejects multi-part datasets.

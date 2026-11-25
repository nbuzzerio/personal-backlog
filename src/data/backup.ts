import { z } from 'zod';
import { appConfig } from '../../config/app';
import type { AppDatabase } from './database';
import { timestampSchema, workoutSchema, type Workout } from './model';

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const backupSchema = z
  .object({
    formatVersion: z.literal(1),
    appId: z.literal(appConfig.id),
    schemaVersion: z.literal(2),
    exportedAt: timestampSchema,
    records: z.array(workoutSchema).max(20000),
  })
  .strict();
export type Backup = z.infer<typeof backupSchema>;
export async function exportBackupChunks(db: AppDatabase): Promise<string[]> {
  // One consistent IDB snapshot, including tombstones. Each document uses format 1.
  const records = await db.transaction('r', db.workouts, () =>
    db.workouts.toArray(),
  );
  const envelope = {
    formatVersion: 1,
    appId: appConfig.id,
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    records: [],
  };
  const empty = JSON.stringify(envelope);
  const encoder = new TextEncoder();
  const overhead = encoder.encode(empty).length;
  const chunks: string[] = [];
  let entries: string[] = [],
    bytes = overhead;
  const flush = () => {
    chunks.push(
      empty.replace('"records":[]', `"records":[${entries.join(',')}]`),
    );
    entries = [];
    bytes = overhead;
  };
  for (const record of records) {
    const entry = JSON.stringify(workoutSchema.parse(record));
    const size = encoder.encode(entry).length;
    if (overhead + size > MAX_BACKUP_BYTES)
      throw new Error('A record exceeds the backup document limit');
    if (
      entries.length === 20000 ||
      bytes + size + (entries.length ? 1 : 0) > MAX_BACKUP_BYTES
    )
      flush();
    bytes += size + (entries.length ? 1 : 0);
    entries.push(entry);
  }
  if (entries.length || !chunks.length) flush();
  return chunks;
}
// Compatibility convenience for callers that explicitly require one document.
export async function exportBackup(db: AppDatabase): Promise<string> {
  const chunks = await exportBackupChunks(db);
  if (chunks.length !== 1)
    throw new Error('Multiple backup parts required; use exportBackupChunks');
  return chunks[0];
}
export function parseBackup(json: string): Backup {
  if (new TextEncoder().encode(json).length > MAX_BACKUP_BYTES)
    throw new Error('Backup exceeds 10 MiB');
  const backup = backupSchema.parse(JSON.parse(json));
  if (
    new Set(backup.records.map((record) => record.id)).size !==
    backup.records.length
  )
    throw new Error('Duplicate record IDs');
  return backup;
}
const sameRecord = (a: Workout, b: Workout) =>
  a.id === b.id &&
  a.title === b.title &&
  a.minutes === b.minutes &&
  a.createdAt === b.createdAt &&
  a.updatedAt === b.updatedAt &&
  a.deletedAt === b.deletedAt &&
  a.revision === b.revision;

export async function restoreBackup(db: AppDatabase, json: string) {
  const backup = parseBackup(json); // Complete validation before opening the write transaction.
  return db.transaction('rw', db.workouts, async () => {
    const result = {
      inserted: 0,
      updated: 0,
      skipped: 0,
      conflicts: [] as string[],
    };
    for (const incoming of backup.records) {
      const local = await db.workouts.get(incoming.id);
      if (!local) {
        await db.workouts.add(incoming);
        result.inserted++;
        continue;
      }
      if (sameRecord(local, incoming)) {
        result.skipped++;
        continue;
      }
      // Local revisions/timestamps cannot establish ancestry. Never replace a
      // differing existing record (including either direction of a deletion).
      result.conflicts.push(incoming.id);
    }
    return result;
  });
}
